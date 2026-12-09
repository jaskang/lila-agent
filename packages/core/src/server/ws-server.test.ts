import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createDefaultConnectorRegistry } from "@lila/plugins";
import type {
  ModelProviderTestResult,
  ModelSettingsSnapshot,
  ServerEvent,
  ServerFrame,
  ServerResponse,
  SpaceSnapshot,
} from "@lila/protocol";
import { afterEach, describe, expect, it } from "vitest";
import { WebSocket } from "ws";
import { ModelGateway } from "../model/gateway.js";
import { CoreSecretStore } from "../secrets/secret-store.js";
import { openCoreDatabase } from "../storage/db.js";
import { ModelSettingsRepository } from "../storage/model-settings.js";
import { SpaceRepository } from "../storage/spaces.js";
import { CoreWsServer, loadOrCreateCoreToken } from "./ws-server.js";

class TestWsClient {
  private readonly ws: WebSocket;
  readonly events: ServerEvent[] = [];
  private readonly pending = new Map<
    string,
    (res: ServerResponse) => void
  >();
  private readonly waiters: Array<() => void> = [];
  private seq = 0;

  private constructor(ws: WebSocket) {
    this.ws = ws;
    ws.on("message", (raw) => {
      const frame = JSON.parse(String(raw)) as ServerFrame;
      if (frame.kind === "response") {
        const resolver = this.pending.get(frame.reqId);
        if (resolver) {
          this.pending.delete(frame.reqId);
          resolver(frame);
        }
      } else {
        this.events.push(frame);
        for (const wake of this.waiters.splice(0)) {
          wake();
        }
      }
    });
  }

  static connect(port: number, token: string): Promise<TestWsClient> {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(`ws://127.0.0.1:${port}`, [`lila.${token}`]);
      ws.once("open", () => resolve(new TestWsClient(ws)));
      ws.once("error", reject);
    });
  }

  async command<T = unknown>(payload: Record<string, unknown>): Promise<T> {
    const reqId = `t-${++this.seq}`;
    const response = await new Promise<ServerResponse>((resolve) => {
      this.pending.set(reqId, resolve);
      this.ws.send(JSON.stringify({ ...payload, reqId }));
    });
    if (!response.ok) {
      throw new Error(`${response.error.code}: ${response.error.message}`);
    }
    return response.data as T;
  }

  async waitForEvent(
    predicate: (event: ServerEvent) => boolean,
    timeoutMs = 3000,
  ): Promise<ServerEvent> {
    const existing = this.events.find(predicate);
    if (existing) return existing;

    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        reject(new Error("Timed out waiting for server event"));
      }, timeoutMs);

      const check = () => {
        const found = this.events.find(predicate);
        if (found) {
          clearTimeout(timer);
          resolve(found);
        } else {
          this.waiters.push(check);
        }
      };
      this.waiters.push(check);
    });
  }

  close(): Promise<void> {
    return new Promise((resolve) => {
      if (this.ws.readyState === WebSocket.CLOSED) {
        resolve();
        return;
      }
      this.ws.once("close", () => resolve());
      this.ws.close();
    });
  }
}

describe("Core M0 end-to-end flow", () => {
  const cleanups: Array<() => Promise<void> | void> = [];

  afterEach(async () => {
    while (cleanups.length > 0) {
      const fn = cleanups.pop();
      if (fn) await fn();
    }
  });

  function setupCore(options?: {
    streamChunks?: string[];
  }) {
    const dir = mkdtempSync(join(tmpdir(), "lila-core-m0-"));
    const db = openCoreDatabase(join(dir, "lila-v2.db"));
    const token = loadOrCreateCoreToken(join(dir, "core-token"));
    const spaces = new SpaceRepository(db);
    const modelSettings = new ModelSettingsRepository(db);
    const secrets = new CoreSecretStore({ dataDir: dir, preferKeychain: false });
    const gateway = new ModelGateway(secrets);
    const connectors = createDefaultConnectorRegistry();

    modelSettings.ensureDefaults();
    modelSettings.syncGateway(gateway);
    const defaultSpace = spaces.create({
      name: "工作",
      templateId: "work-default",
    });

    const server = new CoreWsServer({
      port: 0,
      token,
      spaces,
      connectors,
      modelSettings,
      gateway,
      secrets,
      streamRunner: async function* () {
        for (const chunk of options?.streamChunks ?? ["你好，", "我是 Lila。"]) {
          yield chunk;
        }
      },
      providerTester: async (params) => ({
        ok: true,
        latencyMs: 42,
        modelId: params.modelId,
        replyPreview: "OK",
      }),
    });

    cleanups.push(async () => {
      await server.close();
      db.close();
      rmSync(dir, { recursive: true, force: true });
    });

    return { dir, db, token, spaces, server, defaultSpace };
  }

  it("encrypts API keys, persists model profiles, and streams chat responses to SQLite + FTS5", async () => {
    const { dir, token, spaces, server, defaultSpace } = setupCore({
      streamChunks: ["收到，", "已为你记录。"],
    });
    const port = await server.ready();
    const client = await TestWsClient.connect(port, token);
    cleanups.push(() => client.close());

    // 1. Default provider exists without secret
    const initialSettings = await client.command<ModelSettingsSnapshot>({
      type: "model.settings.get",
    });
    expect(initialSettings.providers.some((p) => p.id === "deepseek")).toBe(true);

    // 2. Save DeepSeek API key and verify it is NOT stored in plaintext on disk
    const secretKey = "sk-deepseek-super-secret-value-12345";
    const upsertRes = await client.command<{
      providerId: string;
      settings: ModelSettingsSnapshot;
    }>({
      type: "model.provider.upsert",
      id: "deepseek",
      kind: "deepseek",
      name: "DeepSeek",
      baseUrl: "https://api.deepseek.com",
      apiKey: secretKey,
    });
    const deepseekView = upsertRes.settings.providers.find(
      (p) => p.id === "deepseek",
    );
    expect(deepseekView?.hasSecret).toBe(true);
    const encFileRaw = readFileSync(join(dir, "secrets.enc.json"), "utf8");
    expect(encFileRaw).not.toContain(secretKey);

    // 3. Test provider connectivity
    const testRes = await client.command<ModelProviderTestResult>({
      type: "model.provider.test",
      providerId: "deepseek",
    });
    expect(testRes.ok).toBe(true);
    expect(testRes.modelId).toBe("deepseek-chat");

    // 4. Send message and receive streaming deltas + completion
    const sendRes = await client.command<{
      userMessage: { id: string };
      assistantMessageId: string;
    }>({
      type: "message.send",
      spaceId: defaultSpace.id,
      content: "帮我记住周五下午发布版本",
    });

    const completedEvent = await client.waitForEvent(
      (e) =>
        e.type === "message.completed" &&
        e.message.id === sendRes.assistantMessageId,
    );
    expect(completedEvent.type).toBe("message.completed");
    if (completedEvent.type === "message.completed") {
      expect(completedEvent.message.content).toBe("收到，已为你记录。");
    }

    const deltas = client.events
      .filter(
        (e): e is Extract<ServerEvent, { type: "message.delta" }> =>
          e.type === "message.delta" &&
          e.messageId === sendRes.assistantMessageId,
      )
      .map((e) => e.delta);
    expect(deltas).toEqual(["收到，", "已为你记录。"]);

    // 5. Re-open space snapshot restores persisted messages and FTS5 index is populated
    const snapshot = await client.command<SpaceSnapshot>({
      type: "space.open",
      spaceId: defaultSpace.id,
    });
    expect(snapshot.messages.map((m) => m.content)).toEqual([
      "帮我记住周五下午发布版本",
      "收到，已为你记录。",
    ]);

    const ftsMatches = spaces.searchMessages(defaultSpace.id, "发布版本");
    expect(ftsMatches).toHaveLength(1);
    expect(ftsMatches[0]?.content).toBe("帮我记住周五下午发布版本");
  });

  it("emits MISSING_API_KEY failure when sending a message before configuring a key", async () => {
    const prevDeepSeek = process.env.DEEPSEEK_API_KEY;
    delete process.env.DEEPSEEK_API_KEY;
    cleanups.push(() => {
      if (prevDeepSeek !== undefined) process.env.DEEPSEEK_API_KEY = prevDeepSeek;
    });

    const { token, server, defaultSpace } = setupCore();
    const port = await server.ready();
    const client = await TestWsClient.connect(port, token);
    cleanups.push(() => client.close());

    const sendRes = await client.command<{ assistantMessageId: string }>({
      type: "message.send",
      spaceId: defaultSpace.id,
      content: "你好",
    });

    const failedEvent = await client.waitForEvent(
      (e) =>
        e.type === "message.failed" &&
        e.messageId === sendRes.assistantMessageId,
    );
    expect(failedEvent.type).toBe("message.failed");
    if (failedEvent.type === "message.failed") {
      expect(failedEvent.code).toBe("MISSING_API_KEY");
    }

    // Configure key and retry the failed assistant message in place
    await client.command({
      type: "model.provider.upsert",
      id: "deepseek",
      kind: "deepseek",
      name: "DeepSeek",
      baseUrl: "https://api.deepseek.com",
      apiKey: "sk-retry-test-key",
    });

    await client.command({
      type: "message.retry",
      spaceId: defaultSpace.id,
      messageId: sendRes.assistantMessageId,
    });

    const retried = await client.waitForEvent(
      (e) =>
        e.type === "message.completed" &&
        e.message.id === sendRes.assistantMessageId,
    );
    expect(retried.type).toBe("message.completed");
    if (retried.type === "message.completed") {
      expect(retried.message.content).toBe("你好，我是 Lila。");
    }

    // Update message topic
    const topicRes = await client.command<{ topic: { id: string } }>({
      type: "topic.upsert",
      spaceId: defaultSpace.id,
      name: "项目A",
    });
    const topicUpdated = await client.command<{ message: { topicId: string | null } }>({
      type: "message.update_topic",
      spaceId: defaultSpace.id,
      messageId: sendRes.assistantMessageId,
      topicId: topicRes.topic.id,
    });
    expect(topicUpdated.message.topicId).toBe(topicRes.topic.id);

    // Space archive guard: cannot archive the only active space, can archive once another exists
    await expect(
      client.command({ type: "space.archive", spaceId: defaultSpace.id }),
    ).rejects.toThrow("至少需要保留一个活跃空间");

    const second = await client.command<{ space: { id: string } }>({
      type: "space.create",
      name: "临时攻坚",
      templateId: "deep-tech",
    });
    const archived = await client.command<{ archived: boolean }>({
      type: "space.archive",
      spaceId: second.space.id,
    });
    expect(archived.archived).toBe(true);
  });
});
