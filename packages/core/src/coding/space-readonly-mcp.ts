import { randomBytes, timingSafeEqual } from "node:crypto";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { ConnectorRegistry } from "@lila/plugins";
import type { PluginHost } from "../plugins/plugin-host.js";
import type { PluginRepository } from "../storage/plugins.js";
import type { SpaceRepository } from "../storage/spaces.js";
import type { ExecutorHttpMcpServer } from "./executor.js";

interface ScopedMcpSession {
  spaceId: string;
  botId: string;
  taskId: string;
  createdAt: number;
}

interface McpJsonRpcRequest {
  jsonrpc?: string;
  id?: string | number | null;
  method?: string;
  params?: Record<string, unknown>;
}

interface McpToolDef {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
}

export interface SpaceReadOnlyMcpServerOptions {
  spaces: SpaceRepository;
  plugins?: PluginRepository;
  pluginHost?: PluginHost;
  connectors?: ConnectorRegistry;
}

const MAX_BODY_BYTES = 512 * 1024;

function safeTokenMatch(a: string, b: string): boolean {
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

function writeJson(
  res: ServerResponse,
  statusCode: number,
  body: unknown,
): void {
  const payload = JSON.stringify(body);
  res.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(payload, "utf8"),
  });
  res.end(payload);
}

function readRequestBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let total = 0;
    req.on("data", (chunk: Buffer) => {
      total += chunk.length;
      if (total > MAX_BODY_BYTES) {
        reject(new Error("Request body too large"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

/**
 * Localhost-only, per-task Bearer-token authenticated Read-Only MCP Server.
 * Exposes strictly read-only space context, memories, FTS5 history, external
 * events, and read-only connector actions to external worker executors (e.g. agy acp).
 */
export class SpaceReadOnlyMcpServer {
  private readonly spaces: SpaceRepository;
  private readonly plugins?: PluginRepository;
  private readonly pluginHost?: PluginHost;
  private readonly connectors?: ConnectorRegistry;

  private server: Server | null = null;
  private port: number | null = null;
  private startPromise: Promise<number> | null = null;
  private readonly tokens = new Map<string, ScopedMcpSession>();

  constructor(options: SpaceReadOnlyMcpServerOptions) {
    this.spaces = options.spaces;
    this.plugins = options.plugins;
    this.pluginHost = options.pluginHost;
    this.connectors = options.connectors;
  }

  async ensureStarted(): Promise<number> {
    if (this.port !== null) return this.port;
    if (this.startPromise) return this.startPromise;

    this.startPromise = new Promise<number>((resolve, reject) => {
      const server = createServer((req, res) => {
        void this.handleHttpRequest(req, res);
      });
      server.once("error", (err) => {
        this.startPromise = null;
        reject(err);
      });
      server.listen(0, "127.0.0.1", () => {
        const addr = server.address();
        if (!addr || typeof addr === "string") {
          this.startPromise = null;
          reject(new Error("Failed to bind SpaceReadOnlyMcpServer port"));
          return;
        }
        this.server = server;
        this.port = addr.port;
        resolve(addr.port);
      });
    });

    return this.startPromise;
  }

  async issueTaskAccess(params: {
    spaceId: string;
    botId: string;
    taskId: string;
  }): Promise<{
    mcpServer: ExecutorHttpMcpServer;
    revoke: () => void;
  }> {
    const port = await this.ensureStarted();
    const token = randomBytes(24).toString("hex");
    this.tokens.set(token, {
      spaceId: params.spaceId,
      botId: params.botId,
      taskId: params.taskId,
      createdAt: Date.now(),
    });

    return {
      mcpServer: {
        type: "http",
        name: "lila-space",
        url: `http://127.0.0.1:${port}/mcp`,
        headers: [{ name: "Authorization", value: `Bearer ${token}` }],
      },
      revoke: () => {
        this.tokens.delete(token);
      },
    };
  }

  async close(): Promise<void> {
    this.tokens.clear();
    const srv = this.server;
    this.server = null;
    this.port = null;
    this.startPromise = null;
    if (!srv) return;
    await new Promise<void>((resolve) => {
      srv.close(() => resolve());
    });
  }

  private authenticate(req: IncomingMessage): ScopedMcpSession | null {
    const auth = req.headers.authorization;
    if (!auth || !auth.startsWith("Bearer ")) return null;
    const candidate = auth.slice("Bearer ".length).trim();
    if (!candidate) return null;

    for (const [storedToken, session] of this.tokens.entries()) {
      if (safeTokenMatch(storedToken, candidate)) {
        return session;
      }
    }
    return null;
  }

  private async handleHttpRequest(
    req: IncomingMessage,
    res: ServerResponse,
  ): Promise<void> {
    const urlPath = (req.url ?? "/").split("?")[0];
    if (urlPath !== "/mcp") {
      res.writeHead(404);
      res.end();
      return;
    }

    if (req.method !== "POST") {
      res.writeHead(405, { Allow: "POST" });
      res.end();
      return;
    }

    const session = this.authenticate(req);
    if (!session) {
      writeJson(res, 401, {
        jsonrpc: "2.0",
        id: null,
        error: { code: -32001, message: "Unauthorized" },
      });
      return;
    }

    let rpc: McpJsonRpcRequest;
    try {
      const raw = await readRequestBody(req);
      rpc = JSON.parse(raw) as McpJsonRpcRequest;
    } catch {
      writeJson(res, 400, {
        jsonrpc: "2.0",
        id: null,
        error: { code: -32700, message: "Invalid JSON payload" },
      });
      return;
    }

    // Notifications (no id) get 202 Accepted
    if (rpc.id === undefined) {
      res.writeHead(202);
      res.end();
      return;
    }

    const id = rpc.id;
    const method = rpc.method ?? "";
    const params = rpc.params ?? {};

    if (method === "initialize") {
      const clientProto =
        typeof params.protocolVersion === "string"
          ? params.protocolVersion
          : "2025-03-26";
      writeJson(res, 200, {
        jsonrpc: "2.0",
        id,
        result: {
          protocolVersion: clientProto,
          capabilities: { tools: {} },
          serverInfo: {
            name: "lila-space",
            version: "0.2.0",
          },
        },
      });
      return;
    }

    if (method === "ping") {
      writeJson(res, 200, { jsonrpc: "2.0", id, result: {} });
      return;
    }

    if (method === "tools/list") {
      writeJson(res, 200, {
        jsonrpc: "2.0",
        id,
        result: { tools: this.getToolDefinitions() },
      });
      return;
    }

    if (method === "tools/call") {
      const toolName = typeof params.name === "string" ? params.name : "";
      const args =
        params.arguments && typeof params.arguments === "object"
          ? (params.arguments as Record<string, unknown>)
          : {};
      try {
        const output = await this.executeTool(session, toolName, args);
        writeJson(res, 200, {
          jsonrpc: "2.0",
          id,
          result: {
            content: [
              {
                type: "text",
                text: JSON.stringify(output, null, 2),
              },
            ],
          },
        });
      } catch (err) {
        writeJson(res, 200, {
          jsonrpc: "2.0",
          id,
          result: {
            isError: true,
            content: [
              {
                type: "text",
                text: err instanceof Error ? err.message : String(err),
              },
            ],
          },
        });
      }
      return;
    }

    writeJson(res, 200, {
      jsonrpc: "2.0",
      id,
      error: {
        code: -32601,
        message: `Method not found: ${method}`,
      },
    });
  }

  private getToolDefinitions(): McpToolDef[] {
    const defs: McpToolDef[] = [
      {
        name: "get_space_context",
        description:
          "获取当前 Lila 空间的元信息、主题（Topics）清单、已绑定的外部数据源范围（Scopes）及团队成员列表（只读）。",
        inputSchema: {
          type: "object",
          properties: {},
          additionalProperties: false,
        },
      },
      {
        name: "list_space_memories",
        description:
          "读取当前空间的 L3 长期记忆（事实、决策、联系人、偏好、规则），支持按分类或主题筛选（只读）。",
        inputSchema: {
          type: "object",
          properties: {
            category: {
              type: "string",
              enum: ["fact", "decision", "contact", "preference", "rule"],
              description: "可选，按记忆分类过滤",
            },
            topicId: {
              type: "string",
              description: "可选，按主题 ID 过滤",
            },
            limit: {
              type: "integer",
              minimum: 1,
              maximum: 60,
              description: "返回条数上限，默认 30",
            },
          },
          additionalProperties: false,
        },
      },
      {
        name: "search_space_history",
        description:
          "在当前空间的永续对话历史（含已压缩归档的原话）中按关键词做全文检索，或拉取最近的历史摘要（只读）。",
        inputSchema: {
          type: "object",
          properties: {
            query: {
              type: "string",
              description: "检索关键词或短语；留空时返回最近对话消息",
            },
            limit: {
              type: "integer",
              minimum: 1,
              maximum: 30,
              description: "返回条数上限，默认 10",
            },
            includeSummaries: {
              type: "boolean",
              description: "是否附带最近的滚动历史摘要（L2）",
            },
          },
          additionalProperties: false,
        },
      },
    ];

    if (this.plugins) {
      defs.push({
        name: "query_space_events",
        description:
          "查询当前空间已采集入库的外部动态事件（GitHub / Asana / Email / WhatsApp，支持关键词与来源筛选，只读）。",
        inputSchema: {
          type: "object",
          properties: {
            query: {
              type: "string",
              description: "可选检索关键词",
            },
            connectorId: {
              type: "string",
              enum: ["github", "asana", "email", "whatsapp"],
              description: "可选来源过滤",
            },
            onlyUrgent: {
              type: "boolean",
              description: "是否仅看高优事件",
            },
            limit: {
              type: "integer",
              minimum: 1,
              maximum: 50,
              description: "返回条数上限，默认 20",
            },
          },
          additionalProperties: false,
        },
      });
    }

    if (this.pluginHost && this.connectors) {
      defs.push({
        name: "read_plugin_detail",
        description:
          "调用当前空间已绑定连接器的实时只读动作（例如 github:list_issues / github:get_pr_diff / asana:list_tasks / asana:get_task / email:search_emails / whatsapp:get_messages / whatsapp:search_messages）。仅允许只读动作，写操作一律拒绝。",
        inputSchema: {
          type: "object",
          properties: {
            connectorId: {
              type: "string",
              description: "连接器 ID，如 github / asana / email / whatsapp / mcp-bridge",
            },
            actionName: {
              type: "string",
              description: "只读动作名称",
            },
            input: {
              type: "object",
              description: "传给只读动作的参数对象",
            },
          },
          required: ["connectorId", "actionName"],
          additionalProperties: false,
        },
      });
    }

    return defs;
  }

  private async executeTool(
    session: ScopedMcpSession,
    name: string,
    args: Record<string, unknown>,
  ): Promise<unknown> {
    const { spaceId, botId } = session;

    switch (name) {
      case "get_space_context": {
        const space = this.spaces.get(spaceId);
        if (!space) throw new Error(`Space not found: ${spaceId}`);
        const topics = this.spaces.listTopics(spaceId);
        const scopes = this.spaces
          .listScopes(spaceId)
          .filter((s) => s.enabled)
          .map((s) => ({
            id: s.id,
            connectorId: s.connectorId,
            scopeName: s.scopeName,
            scopeType: s.scopeType,
            topicId: s.topicId,
          }));
        const bots = this.spaces.listBots(spaceId).map((b) => ({
          id: b.id,
          name: b.name,
          roleKey: b.roleKey,
          isLead: b.isLead,
          executorKind: b.executorKind,
        }));
        return {
          space: {
            id: space.id,
            name: space.name,
            description: space.description,
          },
          topics: topics.map((t) => ({
            id: t.id,
            name: t.name,
            description: t.description,
          })),
          scopes,
          bots,
        };
      }

      case "list_space_memories": {
        const category =
          typeof args.category === "string" ? args.category : undefined;
        const topicId =
          typeof args.topicId === "string" ? args.topicId : undefined;
        const limit = Math.min(
          60,
          Math.max(1, Number(args.limit) || 30),
        );
        const topicNameById = new Map(
          this.spaces.listTopics(spaceId).map((t) => [t.id, t.name]),
        );
        let memories = this.spaces.listMemories(spaceId);
        if (category) {
          memories = memories.filter((m) => m.category === category);
        }
        if (topicId) {
          memories = memories.filter((m) => m.topicId === topicId);
        }
        const sliced = memories.slice(0, limit);
        return {
          total: memories.length,
          memories: sliced.map((m) => ({
            id: m.id,
            category: m.category,
            title: m.title,
            content: m.content,
            topic: m.topicId ? topicNameById.get(m.topicId) ?? m.topicId : null,
            pinned: m.pinned,
            updatedAt: m.updatedAt,
          })),
        };
      }

      case "search_space_history": {
        const query =
          typeof args.query === "string" ? args.query.trim() : "";
        const limit = Math.min(
          30,
          Math.max(1, Number(args.limit) || 10),
        );
        const includeSummaries = args.includeSummaries === true;
        const topicNameById = new Map(
          this.spaces.listTopics(spaceId).map((t) => [t.id, t.name]),
        );
        const messages = query
          ? this.spaces.searchMessages(spaceId, query, limit)
          : this.spaces.listRecentMessages(spaceId, limit);

        const result: Record<string, unknown> = {
          total: messages.length,
          messages: messages.map((m) => ({
            id: m.id,
            createdAt: m.createdAt,
            sender: m.senderType,
            kind: m.kind,
            topic: m.topicId ? topicNameById.get(m.topicId) ?? null : null,
            archived: Boolean(m.archivedInSummaryId),
            content: m.content.slice(0, 1200),
          })),
        };
        if (includeSummaries) {
          result.summaries = this.spaces.listSummaries(spaceId, 8).map((s) => ({
            id: s.id,
            topics: s.topicIds.map((tid) => topicNameById.get(tid) ?? tid),
            summaryText: s.summaryText,
            createdAt: s.createdAt,
          }));
        }
        return result;
      }

      case "query_space_events": {
        if (!this.plugins) {
          throw new Error("当前运行环境未启用外部连接器事件库");
        }
        const query =
          typeof args.query === "string" ? args.query.trim() : "";
        const connectorId =
          typeof args.connectorId === "string" ? args.connectorId : undefined;
        const onlyUrgent = args.onlyUrgent === true;
        const limit = Math.min(
          50,
          Math.max(1, Number(args.limit) || 20),
        );

        const events = query
          ? this.plugins.searchEvents(spaceId, query, { connectorId, limit })
          : this.plugins.listEvents(spaceId, {
              connectorId,
              onlyUrgent,
              limit,
            });
        return {
          total: events.length,
          events: events.map((e) => ({
            id: e.id,
            source: e.connectorId,
            type: e.eventType,
            author: e.author,
            title: e.title,
            body: e.body.slice(0, 500),
            occurredAt: e.occurredAt,
            urgent: e.isUrgent,
            url: e.rawUrl,
          })),
        };
      }

      case "read_plugin_detail": {
        if (!this.pluginHost || !this.connectors) {
          throw new Error("当前运行环境未启用连接器实时只读查询");
        }
        const connectorId =
          typeof args.connectorId === "string" ? args.connectorId.trim() : "";
        const actionName =
          typeof args.actionName === "string" ? args.actionName.trim() : "";
        if (!connectorId || !actionName) {
          throw new Error("必须提供 connectorId 和 actionName");
        }
        const connector = this.connectors.get(connectorId);
        if (!connector) {
          throw new Error(`未知连接器：${connectorId}`);
        }
        const action = connector.actions.find((a) => a.name === actionName);
        if (!action) {
          const readActions = connector.actions
            .filter((a) => a.riskLevel === "read")
            .map((a) => a.name)
            .join(", ");
          throw new Error(
            `连接器 ${connector.displayName} 不存在动作「${actionName}」。可用只读动作：${readActions || "无"}`,
          );
        }
        if (action.riskLevel !== "read") {
          throw new Error(
            `安全限制：MCP 只读接口禁止执行非只读动作「${connectorId}:${actionName}」（风险级别：${action.riskLevel}）`,
          );
        }
        const input =
          args.input && typeof args.input === "object"
            ? (args.input as Record<string, unknown>)
            : {};
        const res = await this.pluginHost.invokeAction({
          spaceId,
          botId,
          connectorId,
          actionName,
          input,
        });
        return res.output ?? { ok: true };
      }

      default:
        throw new Error(`未知只读工具：${name}`);
    }
  }
}
