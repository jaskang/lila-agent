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
import type { ModelMessage } from "ai";
import { WebSocket } from "ws";
import { ModelGateway } from "../model/gateway.js";
import { CoreSecretStore } from "../secrets/secret-store.js";
import { AttachmentRepository } from "../storage/attachments.js";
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
    onStreamMessages?: (messages: ModelMessage[]) => void;
  }) {
    const dir = mkdtempSync(join(tmpdir(), "lila-core-m0-"));
    const db = openCoreDatabase(join(dir, "lila-v2.db"));
    const token = loadOrCreateCoreToken(join(dir, "core-token"));
    const spaces = new SpaceRepository(db);
    const attachments = new AttachmentRepository(db, join(dir, "attachments"));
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
      attachments,
      connectors,
      modelSettings,
      gateway,
      secrets,
      streamRunner: async function* (params) {
        options?.onStreamMessages?.(params.messages);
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

  it("requires new credentials for tests, model lookup and saves after changing the endpoint", async () => {
    const { server, token } = setupCore();
    const client = await TestWsClient.connect(await server.ready(), token);
    cleanups.push(() => client.close());
    const provider = {
      type: "model.provider.upsert",
      id: "deepseek",
      kind: "deepseek",
      name: "DeepSeek",
      baseUrl: "https://api.deepseek.com",
    };
    await client.command({ ...provider, apiKey: "fake-local-key" });
    const target = { providerId: provider.id, baseUrl: "http://127.0.0.1:1/v1" };
    await expect(client.command({ type: "model.provider.test", ...target }))
      .resolves.toMatchObject({ ok: false, error: expect.stringContaining("API Key") });
    await expect(client.command({ type: "model.provider.models", ...target }))
      .resolves.toMatchObject({ models: [], error: expect.stringContaining("API Key") });
    await expect(client.command({ ...provider, baseUrl: target.baseUrl }))
      .rejects.toThrow(/重新填写 API Key/);
    await expect(client.command({ type: "model.provider.test", providerId: provider.id }))
      .resolves.toMatchObject({ ok: true });
  });

  it("records a retried queued message once even when its first receipt was lost", async () => {
    const { server, token, defaultSpace, spaces } = setupCore();
    const client = await TestWsClient.connect(await server.ready(), token);
    cleanups.push(() => client.close());
    const spaceId = defaultSpace.id;
    const clientMessageId = crypto.randomUUID();
    const command = { type: "message.send", spaceId, content: "只核对一次周报", clientMessageId };
    await client.command(command);
    await client.waitForEvent((event) => event.type === "message.failed");
    expect(await client.command({
      type: "space.message.get", spaceId, messageId: clientMessageId, contextCount: 0,
    })).toMatchObject({ message: { id: clientMessageId, content: command.content } });
    expect(await client.command(command)).toMatchObject({ alreadyReceived: true });
    await expect(client.command({ ...command, content: "不同的请求" })).rejects.toThrow("CONFLICT");
    const messages = spaces.listRecentMessages(spaceId, 20);
    expect(messages.filter((m) => m.senderType === "user")).toHaveLength(1);
    expect(messages.filter((m) => m.senderType === "lead")).toHaveLength(1);
  });

  it("reports an empty model stream as a failure instead of a successful reply", async () => {
    const { server, token, defaultSpace } = setupCore({ streamChunks: [] });
    const client = await TestWsClient.connect(await server.ready(), token);
    cleanups.push(() => client.close());
    await client.command({
      type: "model.provider.upsert", id: "deepseek", kind: "deepseek", name: "DeepSeek",
      baseUrl: "https://api.deepseek.com", apiKey: "fake-local-key",
    });
    await client.command({ type: "message.send", spaceId: defaultSpace.id, content: "你好" });
    const failure = await client.waitForEvent((e) => e.type === "message.failed");
    expect(failure).toMatchObject({ error: expect.stringContaining("没有返回正文") });
    expect(client.events.some((e) => e.type === "message.completed")).toBe(false);
  });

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

  it.each([
    { kind: "openai", modelId: "gpt-4o", supportsImages: true },
    { kind: "deepseek", modelId: "deepseek-flash", supportsImages: true },
    { kind: "deepseek", modelId: "deepseek-v4-pro", supportsImages: false },
  ])("uploads and serves attachments, and forwards supported content to $modelId", async ({ kind, modelId, supportsImages }) => {
    let capturedMessages: ModelMessage[] = [];
    const { token, server, defaultSpace } = setupCore({
      streamChunks: ["已看到截图与配置。"],
      onStreamMessages: (msgs) => {
        capturedMessages = msgs;
      },
    });
    const port = await server.ready();
    const baseUrl = `http://127.0.0.1:${port}`;
    const client = await TestWsClient.connect(port, token);
    cleanups.push(() => client.close());

    // Bind the lead profile to the model under test
    await client.command({
      type: "model.provider.upsert",
      id: kind,
      kind,
      name: kind,
      apiKey: "sk-attachment-test",
    });
    await client.command({
      type: "model.profile.update",
      profile: "lead",
      providerId: kind,
      modelId,
    });

    // Reject unauthenticated upload
    const unauthRes = await fetch(
      `${baseUrl}/api/spaces/${defaultSpace.id}/attachments`,
      { method: "POST", body: Buffer.from("nope") },
    );
    expect(unauthRes.status).toBe(401);

    // Upload a tiny valid PNG and a markdown file
    const pngBytes = Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2dIAAAAASUVORK5CYII=",
      "base64",
    );
    const imgUpload = await fetch(
      `${baseUrl}/api/spaces/${defaultSpace.id}/attachments`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "image/png",
          "X-File-Name": encodeURIComponent("ui-截图.png"),
        },
        body: pngBytes,
      },
    );
    expect(imgUpload.status).toBe(201);
    const imgPayload = (await imgUpload.json()) as {
      ok: boolean;
      attachment: { id: string; name: string; kind: string; mediaType: string };
    };
    expect(imgPayload.ok).toBe(true);
    expect(imgPayload.attachment.kind).toBe("image");
    expect(imgPayload.attachment.name).toBe("ui-截图.png");

    const mdContent = "# 发布清单\n- 检查数据库迁移\n";
    const fileUpload = await fetch(
      `${baseUrl}/api/spaces/${defaultSpace.id}/attachments`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/octet-stream",
          "X-File-Name": encodeURIComponent("release.md"),
        },
        body: Buffer.from(mdContent, "utf8"),
      },
    );
    expect(fileUpload.status).toBe(201);
    const filePayload = (await fileUpload.json()) as {
      ok: boolean;
      attachment: { id: string; name: string; kind: string; mediaType: string };
    };
    expect(filePayload.attachment.kind).toBe("file");
    expect(filePayload.attachment.mediaType).toBe("text/markdown");

    // Upload and delete an unbound attachment
    const tempUpload = await fetch(
      `${baseUrl}/api/spaces/${defaultSpace.id}/attachments`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "text/plain",
          "X-File-Name": "temp.txt",
        },
        body: Buffer.from("temporary", "utf8"),
      },
    );
    const tempPayload = (await tempUpload.json()) as {
      attachment: { id: string };
    };
    const delRes = await fetch(
      `${baseUrl}/api/attachments/${tempPayload.attachment.id}`,
      {
        method: "DELETE",
        headers: { Authorization: `Bearer ${token}` },
      },
    );
    expect(delRes.status).toBe(200);
    const afterDelGet = await fetch(
      `${baseUrl}/api/attachments/${tempPayload.attachment.id}?token=${token}`,
    );
    expect(afterDelGet.status).toBe(404);

    // Send a pure-attachment message (empty text content)
    const sendRes = await client.command<{ assistantMessageId: string }>({
      type: "message.send",
      spaceId: defaultSpace.id,
      content: "",
      attachmentIds: [imgPayload.attachment.id, filePayload.attachment.id],
    });
    await client.waitForEvent(
      (e) =>
        e.type === "message.completed" &&
        e.message.id === sendRes.assistantMessageId,
    );

    // Verify multimodal content sent to the model
    const userModelMsg = capturedMessages.find((m) => m.role === "user");
    if (supportsImages) {
      expect(userModelMsg?.content).toEqual([
        { type: "text", text: expect.stringContaining("检查数据库迁移") },
        { type: "image", image: pngBytes, mediaType: "image/png" },
      ]);
    } else {
      expect(userModelMsg?.content).toContain(`当前所选模型 (${modelId}) 不支持直接看图`);
      expect(userModelMsg?.content).toContain("检查数据库迁移");
    }

    // Verify space snapshot restores attachments & HTTP GET serves image inline
    const snapshot = await client.command<SpaceSnapshot>({
      type: "space.open",
      spaceId: defaultSpace.id,
    });
    const userMsg = snapshot.messages.find((m) => m.senderType === "user");
    expect(userMsg?.attachments).toHaveLength(2);
    expect(userMsg?.attachments?.map((a) => a.name)).toEqual([
      "ui-截图.png",
      "release.md",
    ]);

    const imgGet = await fetch(
      `${baseUrl}/api/attachments/${imgPayload.attachment.id}?token=${token}`,
    );
    expect(imgGet.status).toBe(200);
    expect(imgGet.headers.get("content-type")).toBe("image/png");
    expect(imgGet.headers.get("content-disposition")).toContain("inline");
    const fetchedBuf = Buffer.from(await imgGet.arrayBuffer());
    expect(fetchedBuf.equals(pngBytes)).toBe(true);
  });
});
