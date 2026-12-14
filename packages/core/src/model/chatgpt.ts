import { randomBytes, randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { generatePkcePair, startLoopbackCallbackServer } from "@lila/plugins";
import type { ModelProviderConfig } from "@lila/protocol";
import { createRemoteJWKSet, jwtVerify } from "jose";
import { z } from "zod";
import type { SecretStore } from "../secrets/secret-store.js";

// https://developers.openai.com/siwc/token-sharing-open-source/sign-in
const issuer = "https://auth.openai.com";
const resource = "https://api.openai.com/v1";
const registration = "dynamic_agent_client";
const permission = "chatgpt.tokens.use.direct";
const keys = createRemoteJWKSet(new URL("/.well-known/jwks.json", issuer));
const tokenResponse = z.object({
  access_token: z.string().min(1),
  refresh_token: z.string().min(1).optional(),
  expires_in: z.number().positive(),
  id_token: z.string().optional(),
  scope: z.string().optional(),
});
const accountSchema = z.object({
  clientId: z.string(),
  subject: z.string(),
  email: z.string().optional(),
  workspaceId: z.string().optional(),
  session: z
    .object({
      access: z.string(),
      refresh: z.string(),
      expiresAt: z.number(),
      scope: z.string(),
    })
    .optional(),
});
type Account = z.infer<typeof accountSchema>;
type Session = NonNullable<Account["session"]>;
type Listener = Awaited<ReturnType<typeof startLoopbackCallbackServer>>;
interface Attempt {
  listener: Listener;
  controller: AbortController;
  timer: NodeJS.Timeout;
  pkce: ReturnType<typeof generatePkcePair>;
  nonce: string;
  previous?: Account;
  provider?: ModelProviderConfig;
  finishing?: boolean;
}

export async function readChatGptAccount(secrets: SecretStore, ref: string) {
  const value = await secrets.resolve(ref);
  return value ? accountSchema.parse(JSON.parse(value)) : undefined;
}

function parseSession(tokens: z.infer<typeof tokenResponse>, previous?: Session): Session {
  const scope = tokens.scope ?? previous?.scope;
  if (!scope?.split(/\s+/).includes(permission)) {
    throw new Error("尚未允许 Lila 使用 ChatGPT 套餐，请重新登录并授权使用套餐。");
  }
  const refresh = tokens.refresh_token ?? previous?.refresh;
  if (!refresh) throw new Error("未获得持续访问权限，请重新连接 ChatGPT。");
  return {
    access: tokens.access_token,
    refresh,
    scope,
    expiresAt: Date.now() + tokens.expires_in * 1000,
  };
}

function isPreConnectNetworkError(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  const cause = (err as { cause?: { code?: unknown; message?: unknown } }).cause;
  const code = typeof cause?.code === "string" ? cause.code : "";
  const message = typeof cause?.message === "string" ? cause.message : "";
  return (
    code === "UND_ERR_CONNECT_TIMEOUT" ||
    /before secure TLS connection was established/i.test(message)
  );
}

async function exchange(params: Record<string, string>, signal?: AbortSignal) {
  let response: Response | undefined;
  for (let attempt = 0; attempt < 2; attempt++) {
    if (attempt > 0) await delay(350);
    const timeout = AbortSignal.timeout(15000);
    try {
      response = await fetch(issuer + "/api/accounts/oauth/token", {
        method: "POST",
        redirect: "error",
        body: new URLSearchParams({ ...params, resource }),
        signal: signal ? AbortSignal.any([timeout, signal]) : timeout,
      });
      break;
    } catch (err) {
      if (signal?.aborted) throw err;
      if (attempt === 0 && isPreConnectNetworkError(err)) continue;
      const cause = (err as { cause?: { code?: unknown; message?: unknown } })?.cause;
      const detail =
        typeof cause?.code === "string"
          ? cause.code
          : typeof cause?.message === "string"
            ? cause.message
            : err instanceof Error
              ? err.message
              : String(err);
      throw new Error(`无法连接 ChatGPT 认证服务（${detail}），请检查网络或代理设置后重试。`);
    }
  }
  if (!response || !response.ok) {
    throw new Error(
      response && response.status >= 500
        ? "ChatGPT 暂时无法连接，请稍后重试。"
        : "ChatGPT 授权已失效，请重新登录。",
    );
  }
  const parsed = tokenResponse.safeParse(await response.json());
  if (!parsed.success) throw new Error("ChatGPT 未返回有效凭据，请重新登录。");
  return parsed.data;
}

export class ChatGptAuth {
  private readonly attempts = new Map<string, Attempt>();
  private readonly locks = new Map<string, Promise<void>>();
  constructor(private readonly secrets: SecretStore) {}

  // Serialize refresh, reauthorization and logout for each rotating credential.
  private async locked<T>(ref: string, fn: () => Promise<T>): Promise<T> {
    const task = (this.locks.get(ref) ?? Promise.resolve()).then(fn);
    const done = task.then(
      () => {},
      () => {},
    );
    this.locks.set(ref, done);
    try {
      return await task;
    } finally {
      if (this.locks.get(ref) === done) this.locks.delete(ref);
    }
  }

  async start(provider?: ModelProviderConfig) {
    if (provider && provider.kind !== "chatgpt") throw new Error("请选择 ChatGPT 账号。");
    const previous = provider && (await readChatGptAccount(this.secrets, provider.secretRef));
    if (provider && !previous) throw new Error("未找到原账号，请重新添加 ChatGPT。");
    const hostId = await this.locked("chatgpt:host", async () => {
      const saved = await this.secrets.resolve("chatgpt:host");
      if (saved) return saved;
      const id = "urn:uuid:" + randomUUID();
      await this.secrets.set("chatgpt:host", id);
      return id;
    });
    const pkce = generatePkcePair();
    const nonce = randomBytes(32).toString("base64url");
    const listener = await startLoopbackCallbackServer({
      callbackPath: "/auth/callback",
      expectedState: pkce.state,
    });
    const url = new URL("/api/accounts/authorize", issuer);
    url.search = new URLSearchParams({
      response_type: "code",
      redirect_uri: listener.redirectUri,
      client_id: previous?.clientId ?? registration,
      ...(previous
        ? previous.email
          ? { login_hint: previous.email }
          : {}
        : { agent_name_hint: "Lila" }),
      scope: "openid profile email offline_access resource.invoke " + permission,
      resource,
      ext_agent_host_id: hostId,
      nonce,
      state: pkce.state,
      code_challenge_method: "S256",
      code_challenge: pkce.challenge,
    }).toString();
    const attempt = randomUUID();
    const timer = setTimeout(() => this.cancel(attempt), 180000);
    this.attempts.set(attempt, {
      listener,
      controller: new AbortController(),
      timer,
      pkce,
      nonce,
      previous,
      provider,
    });
    return { attempt, url: url.href };
  }

  cancel(id: string) {
    const pending = this.attempts.get(id);
    if (!pending) return;
    this.attempts.delete(id);
    clearTimeout(pending.timer);
    pending.controller.abort();
    void pending.listener.close();
  }

  close() {
    for (const id of this.attempts.keys()) this.cancel(id);
  }

  async finish(id: string): Promise<ModelProviderConfig> {
    const pending = this.attempts.get(id);
    if (!pending || pending.finishing) throw new Error("登录请求已结束，请重新登录。");
    pending.finishing = true;
    const {
      listener,
      pkce,
      nonce,
      previous,
      provider,
      controller: { signal },
    } = pending;
    try {
      const callback = await listener.waitForCallback(150000, signal).catch((error: Error) => {
        if (error.message.includes("access_denied"))
          throw new Error("未授权使用 ChatGPT 套餐，可重新登录或选择其他服务商。");
        if (error.message.startsWith("OAuth")) throw new Error("ChatGPT 未完成授权，请重试。");
        throw error;
      });
      const clientId = callback.clientId ?? previous?.clientId;
      if (
        callback.state !== pkce.state ||
        !clientId ||
        clientId === registration ||
        (previous && previous.clientId !== clientId)
      )
        throw new Error("ChatGPT 授权与当前账号不匹配。");
      const tokens = await exchange(
        {
          grant_type: "authorization_code",
          client_id: clientId,
          code: callback.code,
          code_verifier: pkce.verifier,
          redirect_uri: listener.redirectUri,
        },
        signal,
      );
      const session = parseSession(tokens);
      const { payload } = await jwtVerify(tokens.id_token ?? "", keys, {
        algorithms: ["RS256"],
        issuer,
        audience: clientId,
        requiredClaims: ["exp", "sub", "nonce"],
      }).catch(() => {
        throw new Error("无法验证 ChatGPT 身份，请重新登录。");
      });
      if (
        !payload.sub ||
        payload.nonce !== nonce ||
        (previous && payload.sub !== previous.subject)
      ) {
        throw new Error("ChatGPT 登录身份不匹配，原账号未更改。");
      }
      const email = typeof payload.email === "string" ? payload.email : undefined;
      const claims = z.object({ chatgpt_account_id: z.string().min(1) })
        .safeParse(payload["https://api.openai.com/auth"]);
      const account: Account = {
        clientId, subject: payload.sub, email, session,
        workspaceId: claims.success ? claims.data.chatgpt_account_id : undefined,
      };
      const providerId = provider?.id ?? "chatgpt-" + randomUUID();
      const secretRef = provider?.secretRef ?? "chatgpt:" + randomUUID();
      await this.locked(secretRef, async () => {
        signal.throwIfAborted();
        await this.secrets.set(secretRef, JSON.stringify(account));
      });
      return {
        id: providerId,
        kind: "chatgpt",
        secretRef,
        name: `ChatGPT · ${email ?? "账号"} · ${providerId.slice(-5)}`,
      };
    } finally {
      this.cancel(id);
    }
  }

  async access(ref: string): Promise<string> {
    return this.locked(ref, async () => {
      const account = await readChatGptAccount(this.secrets, ref);
      if (!account?.session) throw new Error("请先登录 ChatGPT 并授权使用套餐。");
      if (account.session.expiresAt <= Date.now() + 60000) {
        const tokens = await exchange({
          grant_type: "refresh_token",
          client_id: account.clientId,
          refresh_token: account.session.refresh,
        });
        account.session = parseSession(tokens, account.session);
        await this.secrets.set(ref, JSON.stringify(account));
      }
      return account.session.access;
    });
  }

  async logout(provider: ModelProviderConfig) {
    if (provider.kind !== "chatgpt") throw new Error("请选择 ChatGPT 账号。");
    for (const [id, pending] of this.attempts) {
      if (pending.provider?.id === provider.id) this.cancel(id);
    }
    const ref = provider.secretRef;
    return this.locked(ref, async () => {
      const account = await readChatGptAccount(this.secrets, ref);
      if (!account?.session) return true;
      let revoked = false;
      for (let i = 0; i < 2; i++) {
        if (i) await delay(500);
        const response = await fetch(issuer + "/api/accounts/oauth/revoke", {
          method: "POST",
          redirect: "error",
          signal: AbortSignal.timeout(5000),
          body: new URLSearchParams({
            token: account.session.refresh,
            token_type_hint: "refresh_token",
            client_id: account.clientId,
          }),
        }).catch(() => null);
        if (response && response.status < 500) {
          revoked = response.status === 200;
          break;
        }
      }
      delete account.session;
      await this.secrets.set(ref, JSON.stringify(account));
      return revoked;
    });
  }
}
