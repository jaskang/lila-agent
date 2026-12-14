import { homedir } from "node:os";
import type { ChatGptQuota, ChatGptQuotaWindow } from "@lila/protocol";
import { z } from "zod";
import { JsonRpcStdioClient } from "../coding/json-rpc-stdio.js";

const personalPlans = new Set(["free", "go", "plus", "pro", "prolite", "promax"]);
const identitySchema = z.object({
  account: z
    .object({
      type: z.string(),
      email: z.string().nullish(),
      planType: z.string().optional(),
    })
    .nullish(),
  workspaceRouting: z.object({ chatgptAccountId: z.string() }).nullish(),
});

const windowSchema = z.object({
  usedPercent: z.number().nonnegative(),
  windowDurationMins: z.number().int().positive(),
  resetsAt: z.number().int().positive().max(8640000000000).nullish(),
});
const snapshotSchema = z.object({
  limitId: z.string().nullish(),
  planType: z.string().nullish(),
  primary: z.unknown().optional(),
  secondary: z.unknown().optional(),
});
const responseSchema = z.object({
  accountId: z.string().nullish(),
  rateLimitsByLimitId: z.object({ codex: snapshotSchema.nullish() }).nullish(),
  rateLimits: snapshotSchema.nullish(),
});

function createClient() {
  // Finder launches often omit the Homebrew and npm binary directories.
  const env =
    process.platform === "darwin"
      ? {
          ...process.env,
          PATH: [process.env.PATH, "/opt/homebrew/bin", "/usr/local/bin"].filter(Boolean).join(":"),
        }
      : process.env;
  return new JsonRpcStdioClient({ command: "codex", args: ["app-server"], cwd: homedir(), env });
}

type Client = Pick<JsonRpcStdioClient, "request" | "notify" | "close">;

const QUOTA_CACHE_TTL_MS = 60_000;

export class CodexQuotaReader {
  private readonly clients = new Set<Client>();
  private readonly pending = new Map<string, Promise<ChatGptQuota>>();
  private readonly cache = new Map<string, { data: ChatGptQuota; fetchedAt: number }>();

  constructor(private readonly connect: () => Client = createClient) {}

  close() {
    for (const client of this.clients) client.close();
  }

  invalidate() {
    this.cache.clear();
  }

  async read(
    email?: string,
    workspaceId?: string,
    options?: { force?: boolean },
  ): Promise<ChatGptQuota> {
    if (!email?.trim()) return { status: "mismatch" };
    const normalized = email.trim().toLowerCase();
    const key = JSON.stringify([normalized, workspaceId]);
    if (!options?.force) {
      const cached = this.cache.get(key);
      if (cached && cached.data.status === "ok") {
        const now = Date.now();
        const expired = now - cached.fetchedAt > QUOTA_CACHE_TTL_MS;
        const resetPassed = cached.data.windows.some(
          (w) => w.resetsAt !== undefined && now >= w.resetsAt,
        );
        if (!expired && !resetPassed) {
          return cached.data;
        }
      }
    }
    const active = this.pending.get(key);
    if (active) return active;
    const request = this.query(normalized, workspaceId)
      .then((res) => {
        if (res.status === "ok") {
          this.cache.set(key, { data: res, fetchedAt: Date.now() });
        }
        return res;
      })
      .finally(() => this.pending.delete(key));
    this.pending.set(key, request);
    return request;
  }

  private async query(email: string, workspaceId?: string): Promise<ChatGptQuota> {
    let rpc: Client | undefined;
    try {
      rpc = this.connect();
      this.clients.add(rpc);
      await rpc.request(
        "initialize",
        {
          clientInfo: { name: "lila-core", version: "0.2.0" },
          capabilities: { experimentalApi: false },
        },
        5000,
      );
      rpc.notify("initialized");
      const { account, workspaceRouting } = identitySchema.parse(
        await rpc.request("account/read", { refreshToken: false }, 5000),
      );
      if (account?.type !== "chatgpt") return { status: "login" };
      if (account.email?.trim().toLowerCase() !== email) return { status: "mismatch" };
      // SIWC often provides no workspace ID. Never infer an organization from an email.
      const plan = account.planType ?? "unknown";
      const routingId = workspaceRouting?.chatgptAccountId;
      if (
        (!workspaceId && !personalPlans.has(plan)) ||
        (workspaceId && routingId && workspaceId !== routingId)
      )
        return { status: "workspace" };

      const result = responseSchema.parse(await rpc.request("account/rateLimits/read", {}, 10000));
      if (
        (workspaceId && workspaceId !== (result.accountId ?? routingId)) ||
        (result.accountId && routingId && result.accountId !== routingId)
      ) {
        return { status: "workspace" };
      }
      const limits = result.rateLimitsByLimitId?.codex ?? result.rateLimits;
      if (!limits || (limits.limitId && limits.limitId !== "codex")) return { status: "empty" };
      if (limits.planType && limits.planType !== plan) return { status: "workspace" };

      const updatedAt = Date.now();
      const windows: ChatGptQuotaWindow[] = [];
      for (const raw of [limits.primary, limits.secondary]) {
        const parsed = windowSchema.safeParse(raw);
        if (!parsed.success) continue;
        const { usedPercent, windowDurationMins, resetsAt } = parsed.data;
        if (resetsAt && resetsAt * 1000 <= updatedAt) continue;
        windows.push({
          minutes: windowDurationMins,
          remainingPercent: Math.max(0, 100 - usedPercent),
          resetsAt: resetsAt ? resetsAt * 1000 : undefined,
        });
      }
      return windows.length ? { status: "ok", plan, windows, updatedAt } : { status: "empty" };
    } catch (error) {
      // Never relay CLI stderr or account details to the renderer.
      return {
        status: (error as NodeJS.ErrnoException)?.code === "ENOENT" ? "missing_cli" : "unavailable",
      };
    } finally {
      if (rpc) {
        this.clients.delete(rpc);
        rpc.close();
      }
    }
  }
}
