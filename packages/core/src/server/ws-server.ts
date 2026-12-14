import { randomBytes, timingSafeEqual } from "node:crypto";
import { chmodSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import {
  createServer,
  type IncomingMessage,
  type Server as HttpServer,
  type ServerResponse as HttpServerResponse,
} from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ConnectorRegistry } from "@lila/plugins";
import {
  ClientCommandSchema,
  PROTOCOL_VERSION,
  type ClientCommand,
  type CodingExecutorKind,
  type ModelProviderModelsResult,
  type ModelProviderKind,
  type ModelProviderTestResult,
  type ServerEvent,
  type ServerResponse,
} from "@lila/protocol";

import { WebSocket, WebSocketServer } from "ws";
import { LeadChatService, type LeadStreamRunner } from "../chat/lead-chat.js";
import { CodexAppServerExecutor } from "../coding/codex-app-server-executor.js";
import { readChatGptAccount } from "../model/chatgpt.js";
import { CodexQuotaReader } from "../model/codex-quota.js";
import type { CodingExecutor } from "../coding/executor.js";
import { CodingExecutorRegistry } from "../coding/registry.js";
import { SpaceReadOnlyMcpServer } from "../coding/space-readonly-mcp.js";
import {
  ContextEngine,
  type CompactionTextRunner,
  type ContextEngineConfig,
} from "../context/context-engine.js";
import {
  buildLanguageModel,
  generateModelText,
  sameModelTarget,
  describeModelError,
  defaultModelIdForKind,
  fetchProviderBalance,
  fetchProviderModels,
  type ModelGateway,
} from "../model/gateway.js";
import { SpaceOrchestrator } from "../orchestrator/space-orchestrator.js";
import { PluginHost } from "../plugins/plugin-host.js";
import { WhatsAppWorkerManager } from "../plugins/whatsapp-manager.js";
import { ScheduleService } from "../schedules/schedule-service.js";
import type { SecretStore } from "../secrets/secret-store.js";
import {
  isInlineSafeMediaType,
  MAX_ATTACHMENT_BYTES,
  toPublicAttachment,
  type AttachmentRepository,
} from "../storage/attachments.js";
import type { ModelSettingsRepository } from "../storage/model-settings.js";
import {
  createEmptyUsageSummary,
  type ModelUsageRepository,
} from "../storage/model-usage.js";
import type { PluginRepository } from "../storage/plugins.js";
import type { SpaceRepository } from "../storage/spaces.js";
import type { TaskRepository } from "../storage/tasks.js";

const SUBPROTOCOL_PREFIX = "lila.";

export function loadOrCreateCoreToken(tokenPath: string): string {
  if (existsSync(tokenPath)) {
    const existing = readFileSync(tokenPath, "utf8").trim();
    if (existing.length >= 32) {
      return existing;
    }
  }
  const token = randomBytes(24).toString("hex");
  writeFileSync(tokenPath, `${token}\n`, { mode: 0o600 });
  try {
    chmodSync(tokenPath, 0o600);
  } catch {
    // Ignore on platforms without POSIX chmod semantics.
  }
  return token;
}

function isAllowedOrigin(origin: string | undefined): boolean {
  if (!origin) return true;
  return (
    origin.startsWith("http://localhost:") ||
    origin.startsWith("http://127.0.0.1:") ||
    origin.startsWith("file://") ||
    origin === "null"
  );
}

function extractProtocolToken(req: IncomingMessage): string | null {
  const header = req.headers["sec-websocket-protocol"];
  if (!header) return null;
  const parts = (Array.isArray(header) ? header.join(",") : header)
    .split(",")
    .map((item) => item.trim());
  for (const part of parts) {
    if (part.startsWith(SUBPROTOCOL_PREFIX)) {
      return part.slice(SUBPROTOCOL_PREFIX.length);
    }
  }
  return null;
}

function tokensEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

export type ProviderTester = (params: {
  kind: ModelProviderKind;
  name: string;
  baseUrl?: string;
  apiKey: string;
  modelId: string;
}) => Promise<ModelProviderTestResult>;

async function defaultProviderTester(params: {
  kind: ModelProviderKind;
  name: string;
  baseUrl?: string;
  apiKey: string;
  modelId: string;
}): Promise<ModelProviderTestResult> {
  const startedAt = Date.now();
  try {
    const model = buildLanguageModel(params);
    const result = await generateModelText(params.kind, {
      model,
      prompt: "Reply with OK only.",
      maxOutputTokens: params.kind === "chatgpt" ? 256 : 8,
    });
    return {
      ok: true,
      latencyMs: Date.now() - startedAt,
      modelId: params.modelId,
      replyPreview: result.text.trim().slice(0, 60) || "OK",
    };
  } catch (err) {
    return {
      ok: false,
      latencyMs: Date.now() - startedAt,
      modelId: params.modelId,
      error: describeModelError(err).message,
    };
  }
}

export interface CoreServerOptions {
  port: number;
  token: string;
  spaces: SpaceRepository;
  attachments?: AttachmentRepository;
  tasks?: TaskRepository;
  plugins?: PluginRepository;
  connectors: ConnectorRegistry;
  modelSettings: ModelSettingsRepository;
  modelUsage?: ModelUsageRepository;
  gateway: ModelGateway;
  secrets: SecretStore;
  dataDir?: string;
  artifactsDir?: string;
  workspacesDir?: string;
  enableBackgroundTimers?: boolean;
  streamRunner?: LeadStreamRunner;
  providerTester?: ProviderTester;
  contextConfig?: Partial<ContextEngineConfig>;
  compactionTextRunner?: CompactionTextRunner;
  executorOverrides?: Partial<Record<CodingExecutorKind, CodingExecutor>>;
}

export class CoreWsServer {
  private readonly httpServer: HttpServer;
  private readonly wss: WebSocketServer;
  private readonly readyPromise: Promise<number>;
  private readonly startedAt = Date.now();
  private readonly token: string;
  private readonly spaces: SpaceRepository;
  private readonly attachments?: AttachmentRepository;
  private readonly plugins?: PluginRepository;
  private readonly connectors: ConnectorRegistry;
  private readonly modelSettings: ModelSettingsRepository;
  private readonly modelUsage?: ModelUsageRepository;
  private readonly quota = new CodexQuotaReader();
  private readonly gateway: ModelGateway;
  private readonly secrets: SecretStore;
  private readonly executors: CodingExecutorRegistry;
  private readonly spaceMcpServer?: SpaceReadOnlyMcpServer;
  private readonly orchestrator?: SpaceOrchestrator;
  private readonly pluginHost?: PluginHost;
  private readonly whatsappManager?: WhatsAppWorkerManager;
  private readonly scheduleService?: ScheduleService;
  private readonly contextEngine: ContextEngine;
  private readonly leadChat: LeadChatService;
  private readonly providerTester: ProviderTester;

  constructor(options: CoreServerOptions) {
    this.token = options.token;
    this.spaces = options.spaces;
    this.attachments = options.attachments;
    this.plugins = options.plugins;
    this.connectors = options.connectors;
    this.modelSettings = options.modelSettings;
    this.modelUsage = options.modelUsage;
    this.gateway = options.gateway;
    if (this.modelUsage) {
      const usageRepo = this.modelUsage;
      this.gateway.setUsageRecorder((event) => {
        usageRepo.record(event);
        this.broadcast({ kind: "event", type: "model.usage.recorded" });
      });
    }
    this.secrets = options.secrets;
    this.providerTester = options.providerTester ?? defaultProviderTester;
    this.executors = new CodingExecutorRegistry(
      options.gateway,
      {
        codex_app_server: new CodexAppServerExecutor(() => {
          this.quota.invalidate();
          this.broadcast({ kind: "event", type: "model.chatgpt.quota.changed" });
        }),
        ...options.executorOverrides,
      },
    );
    if (options.plugins && options.tasks) {
      this.pluginHost = new PluginHost({
        connectors: options.connectors,
        plugins: options.plugins,
        spaces: options.spaces,
        tasks: options.tasks,
        secrets: options.secrets,
        emitEvent: (event) => this.broadcast(event),
      });
      this.whatsappManager = new WhatsAppWorkerManager({
        dataDir: options.dataDir ?? join(tmpdir(), "lila-data"),
        plugins: options.plugins,
        pluginHost: this.pluginHost,
        secrets: options.secrets,
        emitEvent: (event) => this.broadcast(event),
      });
      this.scheduleService = new ScheduleService({
        spaces: options.spaces,
        plugins: options.plugins,
        pluginHost: this.pluginHost,
        gateway: options.gateway,
        emitEvent: (event) => this.broadcast(event),
        enableCronTimers: options.enableBackgroundTimers !== false,
      });
      this.scheduleService.start();
      if (options.enableBackgroundTimers !== false) {
        this.pluginHost.startPollingLoop();
        this.whatsappManager.startSavedAccounts();
      }
    }
    if (options.tasks) {
      this.spaceMcpServer = new SpaceReadOnlyMcpServer({
        spaces: options.spaces,
        plugins: options.plugins,
        pluginHost: this.pluginHost,
        connectors: options.connectors,
      });
      this.orchestrator = new SpaceOrchestrator({
        spaces: options.spaces,
        tasks: options.tasks,
        gateway: options.gateway,
        executors: this.executors,
        artifactsDir: options.artifactsDir ?? join(tmpdir(), "lila-artifacts"),
        workspacesDir:
          options.workspacesDir ??
          join(options.dataDir ?? join(tmpdir(), "lila-data"), "bot-workspaces"),
        spaceMcpServer: this.spaceMcpServer,
        emitEvent: (event) => this.broadcast(event),
      });
      this.orchestrator.recoverInterruptedOnBoot();
    }
    this.contextEngine = new ContextEngine({
      spaces: options.spaces,
      attachments: options.attachments,
      gateway: options.gateway,
      connectors: options.connectors,
      plugins: options.plugins,
      emitEvent: (event) => this.broadcast(event),
      config: options.contextConfig,
      compactionTextRunner: options.compactionTextRunner,
    });
    this.leadChat = new LeadChatService({
      spaces: options.spaces,
      attachments: options.attachments,
      gateway: options.gateway,
      contextEngine: this.contextEngine,
      orchestrator: this.orchestrator,
      connectors: options.connectors,
      plugins: options.plugins,
      pluginHost: this.pluginHost,
      emitEvent: (event) => this.broadcast(event),
      streamRunner: options.streamRunner,
    });

    this.wss = new WebSocketServer({
      noServer: true,
      handleProtocols(protocols) {
        for (const protocol of protocols) {
          if (protocol.startsWith(SUBPROTOCOL_PREFIX)) {
            const candidate = protocol.slice(SUBPROTOCOL_PREFIX.length);
            if (tokensEqual(candidate, options.token)) {
              return protocol;
            }
          }
        }
        return false;
      },
    });

    this.httpServer = createServer((req, res) => {
      void this.handleHttpRequest(req, res);
    });

    this.httpServer.on("upgrade", (req, socket, head) => {
      if (!isAllowedOrigin(req.headers.origin)) {
        socket.write("HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n");
        socket.destroy();
        return;
      }
      const candidate = extractProtocolToken(req);
      if (!candidate || !tokensEqual(candidate, options.token)) {
        socket.write("HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n");
        socket.destroy();
        return;
      }
      this.wss.handleUpgrade(req, socket, head, (ws) => {
        this.wss.emit("connection", ws, req);
      });
    });

    this.readyPromise = new Promise<number>((resolve, reject) => {
      this.httpServer.once("listening", () => {
        try {
          resolve(this.getPort());
        } catch (err) {
          reject(err);
        }
      });
      this.httpServer.once("error", reject);
    });

    this.httpServer.listen(options.port, "127.0.0.1");

    this.wss.on("connection", (ws) => {
      this.handleConnection(ws);
    });
  }

  ready(): Promise<number> {
    return this.readyPromise;
  }

  getPort(): number {
    const addr = this.httpServer.address();
    if (!addr || typeof addr === "string") {
      throw new Error("CoreWsServer is not bound to a TCP port");
    }
    return addr.port;
  }

  async waitForIdle(): Promise<void> {
    await this.leadChat.waitForIdle();
    await this.orchestrator?.waitForAllTasks();
  }

  getContextEngine(): ContextEngine {
    return this.contextEngine;
  }

  getOrchestrator(): SpaceOrchestrator | undefined {
    return this.orchestrator;
  }

  async close(): Promise<void> {
    this.quota.close();
    this.gateway.chatgpt.close();
    this.pluginHost?.stopPollingLoop();
    this.scheduleService?.stop();
    await this.whatsappManager?.stopAll();
    await this.spaceMcpServer?.close();
    for (const client of this.wss.clients) client.terminate();
    await new Promise<void>((resolve, reject) => {
      this.wss.close((err) => (err ? reject(err) : resolve()));
    });
    this.httpServer.closeAllConnections?.();
    await new Promise<void>((resolve, reject) => {
      this.httpServer.close((err) => (err ? reject(err) : resolve()));
    });
  }

  private applyCorsHeaders(
    req: IncomingMessage,
    res: HttpServerResponse,
  ): boolean {
    const origin = req.headers.origin;
    if (!isAllowedOrigin(origin)) {
      res.writeHead(403, { "Content-Type": "application/json; charset=utf-8" });
      res.end(JSON.stringify({ ok: false, error: "Forbidden origin" }));
      return false;
    }
    if (origin) {
      res.setHeader("Access-Control-Allow-Origin", origin);
      res.setHeader("Vary", "Origin");
    }
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, DELETE, OPTIONS");
    res.setHeader(
      "Access-Control-Allow-Headers",
      "Authorization, Content-Type, X-File-Name",
    );
    return true;
  }

  private extractHttpToken(
    req: IncomingMessage,
    url: URL,
    allowQueryToken: boolean,
  ): string | null {
    const auth = req.headers.authorization;
    if (typeof auth === "string" && auth.startsWith("Bearer ")) {
      return auth.slice("Bearer ".length).trim();
    }
    if (allowQueryToken) {
      const q = url.searchParams.get("token");
      if (q) return q;
    }
    return null;
  }

  private async readRequestBody(
    req: IncomingMessage,
    maxBytes: number,
  ): Promise<Buffer> {
    const chunks: Buffer[] = [];
    let total = 0;
    for await (const chunk of req) {
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      total += buf.length;
      if (total > maxBytes) {
        throw new Error("PAYLOAD_TOO_LARGE");
      }
      chunks.push(buf);
    }
    return Buffer.concat(chunks);
  }

  private async handleHttpRequest(
    req: IncomingMessage,
    res: HttpServerResponse,
  ): Promise<void> {
    if (!this.applyCorsHeaders(req, res)) {
      return;
    }
    if (req.method === "OPTIONS") {
      res.writeHead(204);
      res.end();
      return;
    }

    const url = new URL(req.url ?? "/", "http://127.0.0.1");
    const pathname = url.pathname;

    // POST /api/spaces/:spaceId/attachments
    const uploadMatch = pathname.match(/^\/api\/spaces\/([^/]+)\/attachments$/);
    if (uploadMatch && req.method === "POST") {
      const token = this.extractHttpToken(req, url, false);
      if (!token || !tokensEqual(token, this.token)) {
        res.writeHead(401, { "Content-Type": "application/json; charset=utf-8" });
        res.end(JSON.stringify({ ok: false, error: "Unauthorized" }));
        return;
      }
      if (!this.attachments) {
        res.writeHead(501, { "Content-Type": "application/json; charset=utf-8" });
        res.end(JSON.stringify({ ok: false, error: "Attachment storage unavailable" }));
        return;
      }
      const spaceId = decodeURIComponent(uploadMatch[1]!);
      if (!this.spaces.get(spaceId)) {
        res.writeHead(404, { "Content-Type": "application/json; charset=utf-8" });
        res.end(JSON.stringify({ ok: false, error: `Space not found: ${spaceId}` }));
        return;
      }
      const rawNameHeader = req.headers["x-file-name"];
      const encodedName = Array.isArray(rawNameHeader)
        ? rawNameHeader[0]
        : rawNameHeader;
      let fileName = "attachment";
      if (encodedName) {
        try {
          fileName = decodeURIComponent(encodedName);
        } catch {
          fileName = encodedName;
        }
      }
      const contentTypeHeader = req.headers["content-type"];
      const mediaType = Array.isArray(contentTypeHeader)
        ? contentTypeHeader[0]
        : contentTypeHeader;

      try {
        const body = await this.readRequestBody(req, MAX_ATTACHMENT_BYTES);
        const saved = this.attachments.save({
          spaceId,
          name: fileName,
          mediaType,
          data: body,
        });
        res.writeHead(201, { "Content-Type": "application/json; charset=utf-8" });
        res.end(JSON.stringify({ ok: true, attachment: toPublicAttachment(saved) }));
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        const status = msg === "PAYLOAD_TOO_LARGE" ? 413 : 400;
        const userMsg =
          msg === "PAYLOAD_TOO_LARGE"
            ? `单个附件不能超过 ${Math.round(MAX_ATTACHMENT_BYTES / (1024 * 1024))} MB`
            : msg;
        res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
        res.end(JSON.stringify({ ok: false, error: userMsg }));
      }
      return;
    }

    // GET or DELETE /api/attachments/:id
    const attMatch = pathname.match(/^\/api\/attachments\/([^/]+)$/);
    if (attMatch && (req.method === "GET" || req.method === "DELETE")) {
      const allowQueryToken = req.method === "GET";
      const token = this.extractHttpToken(req, url, allowQueryToken);
      if (!token || !tokensEqual(token, this.token)) {
        res.writeHead(401, { "Content-Type": "application/json; charset=utf-8" });
        res.end(JSON.stringify({ ok: false, error: "Unauthorized" }));
        return;
      }
      if (!this.attachments) {
        res.writeHead(501, { "Content-Type": "application/json; charset=utf-8" });
        res.end(JSON.stringify({ ok: false, error: "Attachment storage unavailable" }));
        return;
      }
      const attachmentId = decodeURIComponent(attMatch[1]!);

      if (req.method === "DELETE") {
        const deleted = this.attachments.deleteUnbound(attachmentId);
        res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
        res.end(JSON.stringify({ ok: true, deleted }));
        return;
      }

      const record = this.attachments.get(attachmentId);
      if (!record) {
        res.writeHead(404, { "Content-Type": "application/json; charset=utf-8" });
        res.end(JSON.stringify({ ok: false, error: "Attachment not found" }));
        return;
      }
      const data = this.attachments.readBytes(record);
      if (!data) {
        res.writeHead(404, { "Content-Type": "application/json; charset=utf-8" });
        res.end(JSON.stringify({ ok: false, error: "Attachment file missing" }));
        return;
      }
      const forceDownload = url.searchParams.get("download") === "1";
      const dispositionType =
        !forceDownload && isInlineSafeMediaType(record.mediaType)
          ? "inline"
          : "attachment";
      const safeHeaderName = encodeURIComponent(record.name);
      res.writeHead(200, {
        "Content-Type": record.mediaType,
        "Content-Length": String(data.length),
        "Content-Disposition": `${dispositionType}; filename*=UTF-8''${safeHeaderName}`,
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "private, max-age=31536000, immutable",
      });
      res.end(data);
      return;
    }

    res.writeHead(404, { "Content-Type": "application/json; charset=utf-8" });
    res.end(JSON.stringify({ ok: false, error: "Not found" }));
  }

  private handleConnection(ws: WebSocket): void {
    const hello: ServerEvent = {
      kind: "event",
      type: "core.hello",
      protocolVersion: PROTOCOL_VERSION,
      connectors: this.connectors.list().map((c) => ({
        id: c.id,
        displayName: c.displayName,
        authMode: c.authMode,
        ingestMode: c.ingestMode,
      })),
    };
    this.send(ws, hello);

    ws.on("message", (raw) => {
      void this.handleRawMessage(ws, String(raw));
    });
  }

  private async handleRawMessage(ws: WebSocket, raw: string): Promise<void> {
    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(raw);
    } catch {
      this.send(ws, {
        kind: "response",
        reqId: "unknown",
        ok: false,
        error: { code: "INVALID_JSON", message: "Payload must be valid JSON" },
      });
      return;
    }

    const parsed = ClientCommandSchema.safeParse(parsedJson);
    if (!parsed.success) {
      const reqId =
        typeof parsedJson === "object" &&
        parsedJson !== null &&
        "reqId" in parsedJson &&
        typeof parsedJson.reqId === "string"
          ? parsedJson.reqId
          : "unknown";
      this.send(ws, {
        kind: "response",
        reqId,
        ok: false,
        error: { code: "INVALID_COMMAND", message: parsed.error.message },
      });
      return;
    }

    try {
      await this.dispatchCommand(ws, parsed.data);
    } catch (err) {
      this.send(ws, {
        kind: "response",
        reqId: parsed.data.reqId,
        ok: false,
        error: {
          code: "INTERNAL_ERROR",
          message: err instanceof Error ? err.message : String(err),
        },
      });
    }
  }

  private async dispatchCommand(ws: WebSocket, cmd: ClientCommand): Promise<void> {
    switch (cmd.type) {
      case "health.ping":
        this.send(ws, {
          kind: "response",
          reqId: cmd.reqId,
          ok: true,
          data: {
            status: "ok",
            protocolVersion: PROTOCOL_VERSION,
            uptimeMs: Date.now() - this.startedAt,
          },
        });
        return;

      case "space.list":
        this.send(ws, {
          kind: "response",
          reqId: cmd.reqId,
          ok: true,
          data: { spaces: this.spaces.list() },
        });
        return;

      case "space.create": {
        const space = this.spaces.create({
          name: cmd.name,
          templateId: cmd.templateId,
          description: cmd.description,
        });
        if (this.plugins) {
          const defaults = this.plugins.ensureDefaultSchedules(space.id);
          for (const sched of defaults) {
            this.scheduleService?.syncScheduleTimer(sched);
          }
        }
        this.send(ws, {
          kind: "response",
          reqId: cmd.reqId,
          ok: true,
          data: { space },
        });
        this.broadcast({ kind: "event", type: "space.updated", space });
        return;
      }

      case "space.update": {
        const updated = this.spaces.update(cmd.spaceId, {
          name: cmd.name,
          description: cmd.description,
        });
        if (!updated) {
          this.send(ws, {
            kind: "response",
            reqId: cmd.reqId,
            ok: false,
            error: { code: "NOT_FOUND", message: `Space not found: ${cmd.spaceId}` },
          });
          return;
        }
        this.send(ws, {
          kind: "response",
          reqId: cmd.reqId,
          ok: true,
          data: { space: updated },
        });
        this.broadcast({ kind: "event", type: "space.updated", space: updated });
        return;
      }

      case "space.archive": {
        const archived = this.spaces.archiveSpace(cmd.spaceId);
        if (!archived) {
          this.send(ws, {
            kind: "response",
            reqId: cmd.reqId,
            ok: false,
            error: { code: "NOT_FOUND", message: `Space not found: ${cmd.spaceId}` },
          });
          return;
        }
        this.send(ws, {
          kind: "response",
          reqId: cmd.reqId,
          ok: true,
          data: { spaceId: cmd.spaceId, archived: true },
        });
        this.broadcast({
          kind: "event",
          type: "space.archived",
          spaceId: cmd.spaceId,
        });
        return;
      }

      case "space.open": {
        const snapshot = this.spaces.openSnapshot(cmd.spaceId);
        if (!snapshot) {
          this.send(ws, {
            kind: "response",
            reqId: cmd.reqId,
            ok: false,
            error: { code: "NOT_FOUND", message: `Space not found: ${cmd.spaceId}` },
          });
          return;
        }
        this.send(ws, {
          kind: "response",
          reqId: cmd.reqId,
          ok: true,
          data: snapshot,
        });
        return;
      }

      case "space.search_history": {
        if (!this.spaces.get(cmd.spaceId)) {
          this.send(ws, {
            kind: "response",
            reqId: cmd.reqId,
            ok: false,
            error: { code: "NOT_FOUND", message: `Space not found: ${cmd.spaceId}` },
          });
          return;
        }
        const limit = cmd.limit ?? 20;
        const messages = this.spaces.searchMessages(cmd.spaceId, cmd.query, limit);
        const memories = this.spaces.searchMemories(cmd.spaceId, cmd.query, limit);
        const events =
          this.plugins?.searchEvents(cmd.spaceId, cmd.query, {
            limit: Math.min(limit, 12),
          }) ?? [];
        this.send(ws, {
          kind: "response",
          reqId: cmd.reqId,
          ok: true,
          data: { messages, memories, events },
        });
        return;
      }

      case "space.message.get": {
        if (!this.spaces.get(cmd.spaceId)) {
          this.send(ws, {
            kind: "response",
            reqId: cmd.reqId,
            ok: false,
            error: { code: "NOT_FOUND", message: `Space not found: ${cmd.spaceId}` },
          });
          return;
        }
        const result = this.spaces.getMessageWithContext(
          cmd.spaceId,
          cmd.messageId,
          cmd.contextCount ?? 2,
        );
        if (!result) {
          this.send(ws, {
            kind: "response",
            reqId: cmd.reqId,
            ok: false,
            error: { code: "NOT_FOUND", message: `Message not found: ${cmd.messageId}` },
          });
          return;
        }
        this.send(ws, {
          kind: "response",
          reqId: cmd.reqId,
          ok: true,
          data: result,
        });
        return;
      }

      case "topic.upsert": {
        if (!this.spaces.get(cmd.spaceId)) {
          this.send(ws, {
            kind: "response",
            reqId: cmd.reqId,
            ok: false,
            error: { code: "NOT_FOUND", message: `Space not found: ${cmd.spaceId}` },
          });
          return;
        }
        const topic = this.spaces.upsertTopic({
          spaceId: cmd.spaceId,
          id: cmd.id,
          name: cmd.name,
          color: cmd.color,
          description: cmd.description,
        });
        this.send(ws, {
          kind: "response",
          reqId: cmd.reqId,
          ok: true,
          data: { topic },
        });
        this.broadcast({
          kind: "event",
          type: "topic.updated",
          spaceId: cmd.spaceId,
          topic,
        });
        return;
      }

      case "topic.archive": {
        const archived = this.spaces.archiveTopic(cmd.spaceId, cmd.topicId);
        if (!archived) {
          this.send(ws, {
            kind: "response",
            reqId: cmd.reqId,
            ok: false,
            error: { code: "NOT_FOUND", message: `Topic not found: ${cmd.topicId}` },
          });
          return;
        }
        this.send(ws, {
          kind: "response",
          reqId: cmd.reqId,
          ok: true,
          data: { topicId: cmd.topicId },
        });
        this.broadcast({
          kind: "event",
          type: "topic.archived",
          spaceId: cmd.spaceId,
          topicId: cmd.topicId,
        });
        return;
      }

      case "memory.upsert": {
        if (!this.spaces.get(cmd.spaceId)) {
          this.send(ws, {
            kind: "response",
            reqId: cmd.reqId,
            ok: false,
            error: { code: "NOT_FOUND", message: `Space not found: ${cmd.spaceId}` },
          });
          return;
        }
        const memory = this.spaces.upsertMemory({
          spaceId: cmd.spaceId,
          id: cmd.id,
          topicId: cmd.topicId,
          category: cmd.category,
          title: cmd.title,
          content: cmd.content,
          pinned: cmd.pinned,
          updatedBy: "user",
        });
        this.send(ws, {
          kind: "response",
          reqId: cmd.reqId,
          ok: true,
          data: { memory },
        });
        this.broadcast({
          kind: "event",
          type: "memory.updated",
          spaceId: cmd.spaceId,
          memory,
        });
        return;
      }

      case "memory.delete": {
        const deleted = this.spaces.deleteMemory(cmd.spaceId, cmd.memoryId);
        if (!deleted) {
          this.send(ws, {
            kind: "response",
            reqId: cmd.reqId,
            ok: false,
            error: { code: "NOT_FOUND", message: `Memory not found: ${cmd.memoryId}` },
          });
          return;
        }
        this.send(ws, {
          kind: "response",
          reqId: cmd.reqId,
          ok: true,
          data: { memoryId: cmd.memoryId },
        });
        this.broadcast({
          kind: "event",
          type: "memory.deleted",
          spaceId: cmd.spaceId,
          memoryId: cmd.memoryId,
        });
        return;
      }

      case "message.send": {
        const space = this.spaces.get(cmd.spaceId);
        if (!space) {
          this.send(ws, {
            kind: "response",
            reqId: cmd.reqId,
            ok: false,
            error: { code: "NOT_FOUND", message: `Space not found: ${cmd.spaceId}` },
          });
          return;
        }
        // Queue retries reuse the same user-message ID across lost replies and restarts.
        const existing = cmd.clientMessageId && this.spaces.getMessage(cmd.clientMessageId);
        if (existing) {
          const same =
            existing.spaceId === cmd.spaceId &&
            existing.senderType === "user" &&
            existing.content === cmd.content &&
            JSON.stringify(existing.attachments?.map((a) => a.id) ?? []) ===
              JSON.stringify(cmd.attachmentIds ?? []);
          if (!same) {
            this.send(ws, {
              kind: "response",
              reqId: cmd.reqId,
              ok: false,
              error: { code: "CONFLICT", message: "消息标识重复，请核对原记录" },
            });
          } else {
            this.send(ws, {
              kind: "response",
              reqId: cmd.reqId,
              ok: true,
              data: { userMessage: existing, alreadyReceived: true },
            });
          }
          return;
        }
        const result = this.leadChat.sendUserMessage({
          clientMessageId: cmd.clientMessageId,
          spaceId: cmd.spaceId,
          topicId: cmd.topicId ?? null,
          content: cmd.content,
          attachmentIds: cmd.attachmentIds,
        });
        this.send(ws, {
          kind: "response",
          reqId: cmd.reqId,
          ok: true,
          data: result,
        });
        return;
      }

      case "message.abort": {
        const aborted = this.leadChat.abortTurn(cmd.spaceId, cmd.messageId);
        this.send(ws, {
          kind: "response",
          reqId: cmd.reqId,
          ok: true,
          data: { aborted },
        });
        return;
      }

      case "message.retry": {
        const message = this.leadChat.retryAssistantMessage(
          cmd.spaceId,
          cmd.messageId,
        );
        this.send(ws, {
          kind: "response",
          reqId: cmd.reqId,
          ok: true,
          data: { message },
        });
        return;
      }

      case "message.update_topic": {
        const updated = this.spaces.updateMessageTopic(
          cmd.spaceId,
          cmd.messageId,
          cmd.topicId,
        );
        if (!updated) {
          this.send(ws, {
            kind: "response",
            reqId: cmd.reqId,
            ok: false,
            error: { code: "NOT_FOUND", message: `Message not found: ${cmd.messageId}` },
          });
          return;
        }
        this.send(ws, {
          kind: "response",
          reqId: cmd.reqId,
          ok: true,
          data: { message: updated },
        });
        this.broadcast({
          kind: "event",
          type: "message.updated",
          spaceId: cmd.spaceId,
          message: updated,
        });
        return;
      }

      case "model.settings.get": {
        const settings = await this.modelSettings.getSnapshot(this.secrets);
        this.send(ws, {
          kind: "response",
          reqId: cmd.reqId,
          ok: true,
          data: settings,
        });
        return;
      }

      case "model.chatgpt.quota": {
        const provider = this.modelSettings.getProvider(cmd.providerId);
        if (provider?.kind !== "chatgpt") throw new Error("请选择 ChatGPT 账号。");
        const account = await readChatGptAccount(this.secrets, provider.secretRef);
        if (!account?.session) throw new Error("请先登录 ChatGPT。");
        const data = await this.quota.read(account.email, account.workspaceId, {
          force: cmd.force,
        });
        this.send(ws, { kind: "response", reqId: cmd.reqId, ok: true, data });
        return;
      }
      case "model.usage.summary": {
        const data = this.modelUsage
          ? this.modelUsage.getSummary(cmd.range)
          : createEmptyUsageSummary(cmd.range);
        this.send(ws, { kind: "response", reqId: cmd.reqId, ok: true, data });
        return;
      }
      case "model.provider.balance": {
        const provider = this.modelSettings.getProvider(cmd.providerId);
        if (!provider) throw new Error("找不到所选模型服务商。");
        const apiKey = await this.gateway.resolveApiKey(provider);
        const data = await fetchProviderBalance({
          kind: provider.kind,
          baseUrl: provider.baseUrl,
          apiKey,
        });
        this.send(ws, { kind: "response", reqId: cmd.reqId, ok: true, data });
        return;
      }
      case "model.chatgpt.start": {
        const provider = cmd.providerId ? this.modelSettings.getProvider(cmd.providerId) : undefined;
        if (provider === null) throw new Error("找不到所选 ChatGPT 账号。");
        const data = await this.gateway.chatgpt.start(provider);
        this.send(ws, { kind: "response", reqId: cmd.reqId, ok: true, data });
        return;
      }
      case "model.chatgpt.cancel": {
        this.gateway.chatgpt.cancel(cmd.attempt);
        this.send(ws, { kind: "response", reqId: cmd.reqId, ok: true, data: {} });
        return;
      }
      case "model.chatgpt.finish": {
        const cancel = () => this.gateway.chatgpt.cancel(cmd.attempt);
        ws.once("close", cancel);
        try {
          const provider = await this.gateway.chatgpt.finish(cmd.attempt);
          this.modelSettings.saveChatGptProvider(provider, this.gateway);
          const settings = await this.modelSettings.getSnapshot(this.secrets);
          this.send(ws, { kind: "response", reqId: cmd.reqId, ok: true,
            data: { settings, providerId: provider.id } });
          this.broadcast({ kind: "event", type: "model.settings.updated", settings });
        } finally { ws.off("close", cancel); }
        return;
      }
      case "model.chatgpt.logout": {
        const provider = this.modelSettings.getProvider(cmd.providerId);
        if (!provider) throw new Error("找不到所选 ChatGPT 账号。");
        const revoked = await this.gateway.chatgpt.logout(provider);
        const settings = await this.modelSettings.getSnapshot(this.secrets);
        this.send(ws, { kind: "response", reqId: cmd.reqId, ok: true, data: { settings, revoked } });
        this.broadcast({ kind: "event", type: "model.settings.updated", settings });
        return;
      }
      case "model.provider.upsert": {
        if (cmd.kind === "openai_compatible" && !cmd.baseUrl?.trim()) {
          this.send(ws, {
            kind: "response",
            reqId: cmd.reqId,
            ok: false,
            error: {
              code: "INVALID_PARAMS",
              message: "OpenAI 兼容端点必须填写 Base URL",
            },
          });
          return;
        }
        const { provider, settings } = await this.modelSettings.upsertProvider(
          {
            id: cmd.id,
            kind: cmd.kind,
            name: cmd.name,
            baseUrl: cmd.baseUrl,
            apiKey: cmd.apiKey,
          },
          this.secrets,
          this.gateway,
        );
        this.send(ws, {
          kind: "response",
          reqId: cmd.reqId,
          ok: true,
          data: { providerId: provider.id, settings },
        });
        this.broadcast({
          kind: "event",
          type: "model.settings.updated",
          settings,
        });
        return;
      }

      case "model.provider.delete": {
        const settings = await this.modelSettings.deleteProvider(
          cmd.providerId,
          this.secrets,
          this.gateway,
        );
        this.send(ws, {
          kind: "response",
          reqId: cmd.reqId,
          ok: true,
          data: settings,
        });
        this.broadcast({
          kind: "event",
          type: "model.settings.updated",
          settings,
        });
        return;
      }

      case "model.provider.test": {
        const storedProvider = cmd.providerId
          ? this.modelSettings.getProvider(cmd.providerId)
          : null;
        const kind = cmd.kind ?? storedProvider?.kind;
        const name = cmd.name?.trim() || storedProvider?.name || "Custom";
        const baseUrl =
          cmd.baseUrl !== undefined ? cmd.baseUrl : storedProvider?.baseUrl;

        if (!kind) {
          this.send(ws, {
            kind: "response",
            reqId: cmd.reqId,
            ok: false,
            error: { code: "INVALID_PARAMS", message: "请指定要测试的模型服务商类型" },
          });
          return;
        }

        if ((kind === "chatgpt" || storedProvider?.kind === "chatgpt") &&
            (storedProvider?.kind !== "chatgpt" || kind !== "chatgpt" || cmd.apiKey || baseUrl)) {
          throw new Error("ChatGPT 订阅仅支持已授权的账号和官方服务地址。");
        }
        let apiKey = cmd.apiKey?.trim() || null;
        if (!apiKey && storedProvider && sameModelTarget(storedProvider, kind, baseUrl)) {
          apiKey = await this.gateway.resolveApiKey(storedProvider);
        }

        if (!apiKey) {
          this.send(ws, {
            kind: "response",
            reqId: cmd.reqId,
            ok: true,
            data: {
              ok: false,
              error: "尚未提供 API Key，请填写后再测试连接。",
            } satisfies ModelProviderTestResult,
          });
          return;
        }

        const boundProfile = storedProvider
          ? this.modelSettings
              .listProfiles()
              .find((p) => p.providerId === storedProvider.id)
          : undefined;
        let modelId = cmd.modelId?.trim() || boundProfile?.modelId || "";
        if (!modelId) {
          const discovered = await fetchProviderModels({
            kind,
            baseUrl,
            apiKey,
            timeoutMs: 5000,
          });
          if (kind === "chatgpt" && !discovered.models.length) throw new Error(discovered.error || "请先选择 ChatGPT 模型。");
          modelId = discovered.models[0]?.id || defaultModelIdForKind(kind);
        }

        const result = await this.providerTester({
          kind,
          name,
          baseUrl,
          apiKey,
          modelId,
        });

        this.send(ws, {
          kind: "response",
          reqId: cmd.reqId,
          ok: true,
          data: result,
        });
        return;
      }

      case "model.provider.models": {
        const storedProvider = cmd.providerId
          ? this.modelSettings.getProvider(cmd.providerId)
          : null;
        const kind = cmd.kind ?? storedProvider?.kind;
        const baseUrl =
          cmd.baseUrl !== undefined ? cmd.baseUrl : storedProvider?.baseUrl;

        if (!kind) {
          this.send(ws, {
            kind: "response",
            reqId: cmd.reqId,
            ok: false,
            error: {
              code: "INVALID_PARAMS",
              message: "请指定要查询的模型服务商类型",
            },
          });
          return;
        }

        if ((kind === "chatgpt" || storedProvider?.kind === "chatgpt") &&
            (storedProvider?.kind !== "chatgpt" || kind !== "chatgpt" || cmd.apiKey || baseUrl)) {
          throw new Error("ChatGPT 订阅仅支持已授权的账号和官方服务地址。");
        }
        let apiKey = cmd.apiKey?.trim() || null;
        if (!apiKey && storedProvider && sameModelTarget(storedProvider, kind, baseUrl)) {
          apiKey = await this.gateway.resolveApiKey(storedProvider);
        }

        if (!apiKey) {
          this.send(ws, { kind: "response", reqId: cmd.reqId, ok: true,
            data: { models: [], error: "请提供当前服务地址的 API Key" } });
          return;
        }
        const result: ModelProviderModelsResult = await fetchProviderModels({
          kind,
          baseUrl,
          apiKey,
        });

        this.send(ws, {
          kind: "response",
          reqId: cmd.reqId,
          ok: true,
          data: result,
        });
        return;
      }

      case "model.profile.update": {
        const settings = await this.modelSettings.updateProfile(
          {
            profile: cmd.profile,
            providerId: cmd.providerId,
            modelId: cmd.modelId,
            temperature: cmd.temperature,
            reasoningEffort: cmd.reasoningEffort,
          },
          this.secrets,
          this.gateway,
        );
        this.send(ws, {
          kind: "response",
          reqId: cmd.reqId,
          ok: true,
          data: settings,
        });
        this.broadcast({
          kind: "event",
          type: "model.settings.updated",
          settings,
        });
        return;
      }

      case "bot.upsert": {
        if (!this.spaces.get(cmd.spaceId)) {
          this.send(ws, {
            kind: "response",
            reqId: cmd.reqId,
            ok: false,
            error: { code: "NOT_FOUND", message: `Space not found: ${cmd.spaceId}` },
          });
          return;
        }
        const bot = this.spaces.upsertBot({
          spaceId: cmd.spaceId,
          id: cmd.id,
          roleKey: cmd.roleKey,
          name: cmd.name,
          systemPrompt: cmd.systemPrompt,
          modelProfile: cmd.modelProfile,
          executorKind: cmd.executorKind,
          executorConfig: cmd.executorConfig,
        });
        this.send(ws, {
          kind: "response",
          reqId: cmd.reqId,
          ok: true,
          data: { bot },
        });
        this.broadcast({
          kind: "event",
          type: "bot.updated",
          spaceId: cmd.spaceId,
          bot,
        });
        return;
      }

      case "bot.delete": {
        const deleted = this.spaces.deleteBot(cmd.spaceId, cmd.botId);
        if (!deleted) {
          this.send(ws, {
            kind: "response",
            reqId: cmd.reqId,
            ok: false,
            error: { code: "NOT_FOUND", message: `Bot not found: ${cmd.botId}` },
          });
          return;
        }
        this.send(ws, {
          kind: "response",
          reqId: cmd.reqId,
          ok: true,
          data: { botId: cmd.botId },
        });
        this.broadcast({
          kind: "event",
          type: "bot.deleted",
          spaceId: cmd.spaceId,
          botId: cmd.botId,
        });
        return;
      }

      case "executor.status": {
        const executors = await this.executors.checkAllAvailability();
        this.send(ws, {
          kind: "response",
          reqId: cmd.reqId,
          ok: true,
          data: { executors },
        });
        return;
      }

      case "workspace.scope.bind": {
        if (!this.spaces.get(cmd.spaceId)) {
          this.send(ws, {
            kind: "response",
            reqId: cmd.reqId,
            ok: false,
            error: { code: "NOT_FOUND", message: `Space not found: ${cmd.spaceId}` },
          });
          return;
        }
        const scope = this.spaces.bindLocalWorkspaceScope({
          spaceId: cmd.spaceId,
          directoryPath: cmd.directoryPath,
          name: cmd.name,
          topicId: cmd.topicId,
        });
        this.send(ws, {
          kind: "response",
          reqId: cmd.reqId,
          ok: true,
          data: { scope },
        });
        this.broadcast({
          kind: "event",
          type: "scope.updated",
          spaceId: cmd.spaceId,
          scope,
        });
        // Trigger initial background sync right after binding a new external scope
        void this.pluginHost?.syncSpace(cmd.spaceId).catch(() => undefined);
        return;
      }

      case "workspace.scope.toggle": {
        const scope = this.spaces.toggleScope(
          cmd.spaceId,
          cmd.scopeId,
          cmd.enabled,
        );
        if (!scope) {
          this.send(ws, {
            kind: "response",
            reqId: cmd.reqId,
            ok: false,
            error: { code: "NOT_FOUND", message: `Scope not found: ${cmd.scopeId}` },
          });
          return;
        }
        this.send(ws, {
          kind: "response",
          reqId: cmd.reqId,
          ok: true,
          data: { scope },
        });
        this.broadcast({
          kind: "event",
          type: "scope.updated",
          spaceId: cmd.spaceId,
          scope,
        });
        // Trigger initial background sync right after binding a new external scope
        void this.pluginHost?.syncSpace(cmd.spaceId).catch(() => undefined);
        return;
      }

      case "workspace.scope.remove": {
        const removed = this.spaces.removeScope(cmd.spaceId, cmd.scopeId);
        if (!removed) {
          this.send(ws, {
            kind: "response",
            reqId: cmd.reqId,
            ok: false,
            error: { code: "NOT_FOUND", message: `Scope not found: ${cmd.scopeId}` },
          });
          return;
        }
        this.send(ws, {
          kind: "response",
          reqId: cmd.reqId,
          ok: true,
          data: { scopeId: cmd.scopeId },
        });
        this.broadcast({
          kind: "event",
          type: "scope.removed",
          spaceId: cmd.spaceId,
          scopeId: cmd.scopeId,
        });
        return;
      }

      case "event.get": {
        const record = this.plugins?.listEvents(cmd.spaceId, { eventId: cmd.eventId, limit: 1 })[0];
        this.send(ws, {
          kind: "response",
          reqId: cmd.reqId,
          ok: true,
          data: { event: record ?? null },
        });
        return;
      }
      case "task.list": {
        const tasks = this.spaces.listTasks(cmd.spaceId, cmd.beforeTaskId, 51);
        this.send(ws, {
          kind: "response",
          reqId: cmd.reqId,
          ok: true,
          data: { tasks: tasks.slice(0, 50), hasMore: tasks.length > 50 },
        });
        return;
      }
      case "task.inspect": {
        const detail = this.orchestrator?.inspectTask(cmd.taskId);
        if (!detail) {
          this.send(ws, {
            kind: "response",
            reqId: cmd.reqId,
            ok: false,
            error: { code: "NOT_FOUND", message: `Task not found: ${cmd.taskId}` },
          });
          return;
        }
        this.send(ws, {
          kind: "response",
          reqId: cmd.reqId,
          ok: true,
          data: detail,
        });
        return;
      }

      case "task.steer": {
        if (!this.orchestrator) {
          this.send(ws, {
            kind: "response",
            reqId: cmd.reqId,
            ok: false,
            error: { code: "UNAVAILABLE", message: "Orchestrator not initialized" },
          });
          return;
        }
        const step = await this.orchestrator.steerTask(
          cmd.taskId,
          cmd.instruction,
        );
        this.send(ws, {
          kind: "response",
          reqId: cmd.reqId,
          ok: true,
          data: { step },
        });
        return;
      }

      case "task.cancel": {
        if (!this.orchestrator) {
          this.send(ws, {
            kind: "response",
            reqId: cmd.reqId,
            ok: false,
            error: { code: "UNAVAILABLE", message: "Orchestrator not initialized" },
          });
          return;
        }
        const task = this.orchestrator.cancelTask(cmd.taskId);
        this.send(ws, {
          kind: "response",
          reqId: cmd.reqId,
          ok: true,
          data: { task },
        });
        return;
      }

      case "task.resume": {
        if (!this.orchestrator) {
          this.send(ws, {
            kind: "response",
            reqId: cmd.reqId,
            ok: false,
            error: { code: "UNAVAILABLE", message: "Orchestrator not initialized" },
          });
          return;
        }
        const task = this.orchestrator.resumeTask(cmd.taskId);
        this.send(ws, {
          kind: "response",
          reqId: cmd.reqId,
          ok: true,
          data: { task },
        });
        return;
      }

      case "pending.resolve": {
        if (this.pluginHost?.isConnectorActionPending(cmd.pendingId)) {
          const result = await this.pluginHost.resolveConnectorPending(
            cmd.pendingId,
            cmd.decision,
            cmd.response,
          );
          this.send(ws, {
            kind: "response",
            reqId: cmd.reqId,
            ok: true,
            data: result,
          });
          return;
        }
        if (!this.orchestrator) {
          this.send(ws, {
            kind: "response",
            reqId: cmd.reqId,
            ok: false,
            error: { code: "UNAVAILABLE", message: "Orchestrator not initialized" },
          });
          return;
        }
        const item = this.orchestrator.resolvePending(
          cmd.pendingId,
          cmd.decision,
          cmd.response,
        );
        this.send(ws, {
          kind: "response",
          reqId: cmd.reqId,
          ok: true,
          data: { item },
        });
        return;
      }

      case "connector.accounts.list": {
        const accounts = this.pluginHost?.listAccounts() ?? [];
        this.send(ws, {
          kind: "response",
          reqId: cmd.reqId,
          ok: true,
          data: { accounts },
        });
        return;
      }

      case "connector.auth.start": {
        if (!this.pluginHost) {
          this.send(ws, {
            kind: "response",
            reqId: cmd.reqId,
            ok: false,
            error: { code: "UNAVAILABLE", message: "PluginHost not initialized" },
          });
          return;
        }
        const result = await this.pluginHost.startAuth({
          connectorId: cmd.connectorId,
          accountId: cmd.accountId,
          displayName: cmd.displayName,
          params: cmd.params,
        });
        this.send(ws, {
          kind: "response",
          reqId: cmd.reqId,
          ok: true,
          data: result,
        });
        return;
      }

      case "connector.auth.cancel": {
        const result = this.pluginHost?.cancelAuth(cmd.connectorId) ?? {
          cancelled: 0,
        };
        this.send(ws, {
          kind: "response",
          reqId: cmd.reqId,
          ok: true,
          data: result,
        });
        return;
      }

      case "connector.account.delete": {
        if (!this.pluginHost) {
          this.send(ws, {
            kind: "response",
            reqId: cmd.reqId,
            ok: false,
            error: { code: "UNAVAILABLE", message: "PluginHost not initialized" },
          });
          return;
        }
        await this.whatsappManager?.disconnect(cmd.accountId, true).catch(() => undefined);
        const accounts = await this.pluginHost.deleteAccount(cmd.accountId);
        this.send(ws, {
          kind: "response",
          reqId: cmd.reqId,
          ok: true,
          data: { accounts },
        });
        return;
      }

      case "connector.contact.alias": {
        if (!this.plugins) {
          this.send(ws, {
            kind: "response",
            reqId: cmd.reqId,
            ok: false,
            error: { code: "UNAVAILABLE", message: "PluginRepository not initialized" },
          });
          return;
        }
        const accounts = this.plugins.listAccountViews();
        const target = cmd.accountId
          ? this.plugins.getAccount(cmd.accountId)
          : (() => {
              const wa = accounts.find((a) => a.connectorId === "whatsapp");
              return wa ? this.plugins.getAccount(wa.id) : null;
            })();
        if (!target) {
          this.send(ws, {
            kind: "response",
            reqId: cmd.reqId,
            ok: false,
            error: { code: "NOT_FOUND", message: "未找到已连接的 WhatsApp 账号" },
          });
          return;
        }
        const bareKey = cmd.contactId.replace(/^\+/, "").trim();
        const displayName = cmd.displayName.trim();
        const prevMap =
          target.meta &&
          typeof target.meta.contactNames === "object" &&
          target.meta.contactNames !== null
            ? { ...(target.meta.contactNames as Record<string, string>) }
            : {};
        prevMap[bareKey] = displayName;
        // Also propagate alias to any entry currently pointing to the same phone fallback
        const phoneFallback = `+${bareKey}`;
        for (const [k, v] of Object.entries(prevMap)) {
          if (v === phoneFallback || v === bareKey) {
            prevMap[k] = displayName;
          }
        }
        this.plugins.upsertAccount({
          id: target.id,
          connectorId: target.connectorId,
          displayName: target.displayName,
          authState: target.authState,
          meta: {
            ...target.meta,
            contactNames: prevMap,
          },
        });
        this.plugins.rewriteWhatsAppEventNames(target.id, prevMap);
        const updatedAccounts = this.plugins.listAccountViews();
        this.broadcast({
          kind: "event",
          type: "connector.accounts.updated",
          accounts: updatedAccounts,
        });
        this.send(ws, {
          kind: "response",
          reqId: cmd.reqId,
          ok: true,
          data: { accounts: updatedAccounts },
        });
        return;
      }

      case "connector.scopes.list": {
        if (!this.pluginHost) {
          this.send(ws, {
            kind: "response",
            reqId: cmd.reqId,
            ok: false,
            error: { code: "UNAVAILABLE", message: "PluginHost not initialized" },
          });
          return;
        }
        const result = await this.pluginHost.listAccountScopes(cmd.accountId);
        this.send(ws, {
          kind: "response",
          reqId: cmd.reqId,
          ok: true,
          data: result,
        });
        return;
      }

      case "space.scope.bind": {
        if (!this.plugins || !this.spaces.get(cmd.spaceId)) {
          this.send(ws, {
            kind: "response",
            reqId: cmd.reqId,
            ok: false,
            error: { code: "NOT_FOUND", message: `Space not found: ${cmd.spaceId}` },
          });
          return;
        }
        const scope = this.plugins.bindScope({
          spaceId: cmd.spaceId,
          accountId: cmd.accountId,
          scopeExternalId: cmd.scopeExternalId,
          scopeName: cmd.scopeName,
          scopeType: cmd.scopeType,
          topicId: cmd.topicId ?? null,
          urgentRules: {
            keywords: cmd.urgentKeywords,
            authors: cmd.urgentAuthors,
          },
        });
        this.send(ws, {
          kind: "response",
          reqId: cmd.reqId,
          ok: true,
          data: { scope },
        });
        this.broadcast({
          kind: "event",
          type: "scope.updated",
          spaceId: cmd.spaceId,
          scope,
        });
        // Trigger initial background sync right after binding a new external scope
        void this.pluginHost?.syncSpace(cmd.spaceId).catch(() => undefined);
        return;
      }

      case "space.scope.update": {
        const scope = this.spaces.updateScope(cmd.spaceId, cmd.scopeId, {
          topicId: cmd.topicId,
          urgentKeywords: cmd.urgentKeywords,
          urgentAuthors: cmd.urgentAuthors,
        });
        if (!scope) {
          this.send(ws, {
            kind: "response",
            reqId: cmd.reqId,
            ok: false,
            error: { code: "NOT_FOUND", message: `Scope not found: ${cmd.scopeId}` },
          });
          return;
        }
        this.send(ws, {
          kind: "response",
          reqId: cmd.reqId,
          ok: true,
          data: { scope },
        });
        this.broadcast({
          kind: "event",
          type: "scope.updated",
          spaceId: cmd.spaceId,
          scope,
        });
        return;
      }

      case "space.sync.now": {
        if (!this.pluginHost) {
          this.send(ws, {
            kind: "response",
            reqId: cmd.reqId,
            ok: false,
            error: { code: "UNAVAILABLE", message: "PluginHost not initialized" },
          });
          return;
        }
        const result = await this.pluginHost.syncSpace(cmd.spaceId);
        this.send(ws, {
          kind: "response",
          reqId: cmd.reqId,
          ok: true,
          data: result,
        });
        return;
      }

      case "schedule.upsert": {
        if (!this.plugins || !this.spaces.get(cmd.spaceId)) {
          this.send(ws, {
            kind: "response",
            reqId: cmd.reqId,
            ok: false,
            error: { code: "NOT_FOUND", message: `Space not found: ${cmd.spaceId}` },
          });
          return;
        }
        this.scheduleService?.validateCronExpr(
          cmd.cronExpr,
          cmd.timezone ?? "Asia/Shanghai",
        );
        const schedule = this.plugins.upsertSchedule({
          spaceId: cmd.spaceId,
          id: cmd.id,
          name: cmd.name,
          cronExpr: cmd.cronExpr,
          timezone: cmd.timezone,
          kind: cmd.kind,
          promptTemplate: cmd.promptTemplate,
          enabled: cmd.enabled,
        });
        this.scheduleService?.syncScheduleTimer(schedule);
        this.send(ws, {
          kind: "response",
          reqId: cmd.reqId,
          ok: true,
          data: { schedule },
        });
        this.broadcast({
          kind: "event",
          type: "schedule.updated",
          spaceId: cmd.spaceId,
          schedule,
        });
        return;
      }

      case "schedule.toggle": {
        if (!this.plugins) {
          this.send(ws, {
            kind: "response",
            reqId: cmd.reqId,
            ok: false,
            error: { code: "UNAVAILABLE", message: "PluginRepository not initialized" },
          });
          return;
        }
        const schedule = this.plugins.toggleSchedule(
          cmd.spaceId,
          cmd.scheduleId,
          cmd.enabled,
        );
        if (!schedule) {
          this.send(ws, {
            kind: "response",
            reqId: cmd.reqId,
            ok: false,
            error: { code: "NOT_FOUND", message: `Schedule not found: ${cmd.scheduleId}` },
          });
          return;
        }
        this.scheduleService?.syncScheduleTimer(schedule);
        this.send(ws, {
          kind: "response",
          reqId: cmd.reqId,
          ok: true,
          data: { schedule },
        });
        this.broadcast({
          kind: "event",
          type: "schedule.updated",
          spaceId: cmd.spaceId,
          schedule,
        });
        return;
      }

      case "schedule.delete": {
        if (!this.plugins) {
          this.send(ws, {
            kind: "response",
            reqId: cmd.reqId,
            ok: false,
            error: { code: "UNAVAILABLE", message: "PluginRepository not initialized" },
          });
          return;
        }
        const deleted = this.plugins.deleteSchedule(cmd.spaceId, cmd.scheduleId);
        if (!deleted) {
          this.send(ws, {
            kind: "response",
            reqId: cmd.reqId,
            ok: false,
            error: { code: "NOT_FOUND", message: `Schedule not found: ${cmd.scheduleId}` },
          });
          return;
        }
        this.scheduleService?.removeJob(cmd.scheduleId);
        this.send(ws, {
          kind: "response",
          reqId: cmd.reqId,
          ok: true,
          data: { scheduleId: cmd.scheduleId },
        });
        this.broadcast({
          kind: "event",
          type: "schedule.deleted",
          spaceId: cmd.spaceId,
          scheduleId: cmd.scheduleId,
        });
        return;
      }

      case "schedule.run_now": {
        if (!this.scheduleService) {
          this.send(ws, {
            kind: "response",
            reqId: cmd.reqId,
            ok: false,
            error: { code: "UNAVAILABLE", message: "ScheduleService not initialized" },
          });
          return;
        }
        const result = await this.scheduleService.runDigestNow(
          cmd.spaceId,
          cmd.scheduleId,
        );
        this.send(ws, {
          kind: "response",
          reqId: cmd.reqId,
          ok: true,
          data: result,
        });
        return;
      }

      case "whatsapp.connect": {
        if (!this.whatsappManager) {
          this.send(ws, {
            kind: "response",
            reqId: cmd.reqId,
            ok: false,
            error: {
              code: "UNAVAILABLE",
              message: "WhatsAppWorkerManager not initialized",
            },
          });
          return;
        }
        const result = await this.whatsappManager.connect({
          accountId: cmd.accountId,
          resetAuth: cmd.resetAuth,
        });
        this.send(ws, {
          kind: "response",
          reqId: cmd.reqId,
          ok: true,
          data: result,
        });
        return;
      }

      case "whatsapp.disconnect": {
        if (!this.whatsappManager) {
          this.send(ws, {
            kind: "response",
            reqId: cmd.reqId,
            ok: false,
            error: {
              code: "UNAVAILABLE",
              message: "WhatsAppWorkerManager not initialized",
            },
          });
          return;
        }
        await this.whatsappManager.disconnect(cmd.accountId, cmd.logout);
        this.send(ws, {
          kind: "response",
          reqId: cmd.reqId,
          ok: true,
          data: { disconnected: true },
        });
        return;
      }
    }
  }

  private broadcast(event: ServerEvent): void {
    const encoded = JSON.stringify(event);
    for (const client of this.wss.clients) {
      if (client.readyState === WebSocket.OPEN) {
        client.send(encoded);
      }
    }
  }

  private send(ws: WebSocket, frame: ServerResponse | ServerEvent): void {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(frame));
    }
  }
}
