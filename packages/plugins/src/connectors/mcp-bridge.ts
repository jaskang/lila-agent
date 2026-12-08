import type {
  ConnectorDefinition,
  DecryptedSecret,
  ScopeDescriptor,
} from "@lila/protocol";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { z } from "zod";
import { defineConnectorAction } from "./action-helper.js";

function parseStringArray(raw: unknown): string[] {
  if (Array.isArray(raw)) {
    return raw.map((x) => String(x)).filter(Boolean);
  }
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (!trimmed) return [];
    if (trimmed.startsWith("[")) {
      try {
        const parsed = JSON.parse(trimmed) as unknown;
        if (Array.isArray(parsed)) {
          return parsed.map((x) => String(x)).filter(Boolean);
        }
      } catch {
        // Fall through to whitespace split
      }
    }
    return trimmed.split(/\s+/).filter(Boolean);
  }
  return [];
}

function parseJsonRecord(raw: unknown): Record<string, string> {
  if (raw && typeof raw === "object" && !Array.isArray(raw)) {
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
      if (v !== undefined && v !== null) out[k] = String(v);
    }
    return out;
  }
  if (typeof raw === "string" && raw.trim()) {
    try {
      const parsed = JSON.parse(raw.trim()) as unknown;
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        return parseJsonRecord(parsed);
      }
    } catch {
      // ignore invalid JSON
    }
  }
  return {};
}

function parseReadOnlySet(secret: DecryptedSecret): Set<string> {
  const raw = secret.readOnlyTools ?? "";
  return new Set(
    raw
      .split(/[,，\n]/)
      .map((s) => s.trim())
      .filter(Boolean),
  );
}

async function withMcpClient<T>(
  secret: DecryptedSecret,
  fn: (client: Client) => Promise<T>,
): Promise<T> {
  const transportKind = secret.transport === "http" ? "http" : "stdio";
  const client = new Client(
    { name: "lila-mcp-bridge", version: "0.2.0" },
    { capabilities: {} },
  );

  let transport: StdioClientTransport | StreamableHTTPClientTransport;

  if (transportKind === "http") {
    const urlStr = secret.url?.trim();
    if (!urlStr) {
      throw new Error("MCP HTTP 模式必须填写 Server URL");
    }
    const headers = parseJsonRecord(secret.headersJson);
    transport = new StreamableHTTPClientTransport(new URL(urlStr), {
      requestInit: Object.keys(headers).length > 0 ? { headers } : undefined,
    });
  } else {
    const command = secret.command?.trim();
    if (!command) {
      throw new Error("MCP stdio 模式必须填写启动命令（command）");
    }
    const args = parseStringArray(secret.argsJson);
    const extraEnv = parseJsonRecord(secret.envJson);
    const mergedEnv: Record<string, string> = {};
    for (const [k, v] of Object.entries(process.env)) {
      if (v !== undefined) mergedEnv[k] = v;
    }
    Object.assign(mergedEnv, extraEnv);
    transport = new StdioClientTransport({
      command,
      args,
      env: mergedEnv,
      stderr: "pipe",
    });
  }

  await client.connect(transport);
  try {
    return await fn(client);
  } finally {
    await client.close().catch(() => undefined);
  }
}

function resolveArgsPayload(rawArgs: unknown): Record<string, unknown> {
  if (rawArgs && typeof rawArgs === "object" && !Array.isArray(rawArgs)) {
    return rawArgs as Record<string, unknown>;
  }
  if (typeof rawArgs === "string" && rawArgs.trim()) {
    const parsed = JSON.parse(rawArgs.trim()) as unknown;
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  }
  return {};
}

export const mcpBridgeConnector: ConnectorDefinition = {
  id: "mcp-bridge",
  displayName: "MCP 桥接",
  description:
    "接入任意社区或企业标准 MCP Server（stdio / Streamable HTTP），按空间精选工具并统一纳入风险审批闸门。",
  authMode: "credentials",
  ingestMode: "none",
  promptHint:
    "调用 MCP 工具前须确保工具已绑定到当前空间；仅明确标记为只读的工具可直接通过 call_read_tool 调用，其余未知或写工具必须通过 call_tool 生成待拍板卡片经用户确认后执行。",

  auth: {
    async startAuth(params, emit) {
      const transport =
        params.transport === "http" ? "http" : "stdio";
      const serverName =
        typeof params.name === "string" ? params.name.trim() : "";
      const command =
        typeof params.command === "string" ? params.command.trim() : "";
      const args = parseStringArray(params.args);
      const url = typeof params.url === "string" ? params.url.trim() : "";
      const headers = parseJsonRecord(params.headers);
      const env = parseJsonRecord(params.env);
      const readOnlyTools =
        typeof params.readOnlyTools === "string"
          ? params.readOnlyTools.trim()
          : Array.isArray(params.readOnlyTools)
            ? params.readOnlyTools.map(String).join(",")
            : "";

      const secret: DecryptedSecret = {
        transport,
        ...(command ? { command } : {}),
        ...(args.length > 0 ? { argsJson: JSON.stringify(args) } : {}),
        ...(url ? { url } : {}),
        ...(Object.keys(headers).length > 0
          ? { headersJson: JSON.stringify(headers) }
          : {}),
        ...(Object.keys(env).length > 0 ? { envJson: JSON.stringify(env) } : {}),
        ...(readOnlyTools ? { readOnlyTools } : {}),
      };

      emit({
        type: "status",
        payload: { message: "正在握手连接 MCP Server 并探测工具列表…" },
      });

      const tools = await withMcpClient(secret, async (client) => {
        const res = await client.listTools();
        return res.tools;
      });

      const label =
        serverName ||
        (transport === "http" ? new URL(url).host : command);

      return {
        displayName: `MCP · ${label}`,
        secret,
        meta: {
          transport,
          endpoint: transport === "http" ? url : `${command} ${args.join(" ")}`.trim(),
          toolCount: tools.length,
        },
      };
    },

    async testConnection(secret) {
      try {
        const tools = await withMcpClient(secret, async (client) => {
          const res = await client.listTools();
          return res.tools;
        });
        return {
          ok: true,
          displayName: `MCP（${tools.length} 个工具可用）`,
        };
      } catch (err) {
        return {
          ok: false,
          error: err instanceof Error ? err.message : String(err),
        };
      }
    },
  },

  async listScopes(secret): Promise<ScopeDescriptor[]> {
    const readOnlySet = parseReadOnlySet(secret);
    const tools = await withMcpClient(secret, async (client) => {
      const res = await client.listTools();
      return res.tools;
    });

    return tools.map((t) => {
      const isReadOnly =
        readOnlySet.has(t.name) || t.annotations?.readOnlyHint === true;
      return {
        externalId: t.name,
        name: `${t.name}${isReadOnly ? " (只读)" : " (需审批)"}`,
        scopeType: "mcp_tool",
        meta: {
          description: t.description ?? "",
          readOnly: isReadOnly,
        },
      };
    });
  },

  actions: [
    defineConnectorAction({
      name: "list_tools",
      description: "查看当前空间已绑定开放的 MCP 工具与输入参数说明",
      riskLevel: "read",
      inputSchema: z.object({}),
      async execute(_input, ctx) {
        const boundSet = new Set(ctx.boundScopes.map((s) => s.externalId));
        const readOnlySet = parseReadOnlySet(ctx.secret);
        const tools = await withMcpClient(ctx.secret, async (client) => {
          const res = await client.listTools();
          return res.tools;
        });
        return tools
          .filter((t) => boundSet.has(t.name))
          .map((t) => ({
            name: t.name,
            description: t.description ?? "",
            readOnly:
              readOnlySet.has(t.name) || t.annotations?.readOnlyHint === true,
            inputSchema: t.inputSchema,
          }));
      },
    }),

    defineConnectorAction({
      name: "call_read_tool",
      description:
        "调用已被明确标注为只读且绑定到当前空间的 MCP 工具（非只读或未知工具将被拒绝并要求改用 call_tool 审批）",
      riskLevel: "read",
      inputSchema: z.object({
        toolName: z.string().min(1),
        arguments: z.record(z.string(), z.unknown()).optional().default({}),
      }),
      async execute(input, ctx) {
        const boundSet = new Set(ctx.boundScopes.map((s) => s.externalId));
        if (!boundSet.has(input.toolName)) {
          throw new Error(
            `MCP 工具「${input.toolName}」未绑定到当前空间，禁止调用。`,
          );
        }

        const readOnlySet = parseReadOnlySet(ctx.secret);
        return withMcpClient(ctx.secret, async (client) => {
          if (!readOnlySet.has(input.toolName)) {
            const { tools } = await client.listTools();
            const found = tools.find((t) => t.name === input.toolName);
            if (!found || found.annotations?.readOnlyHint !== true) {
              throw new Error(
                `MCP 工具「${input.toolName}」未标注为只读，请通过 propose_action 调用 call_tool 生成确认卡片后执行。`,
              );
            }
          }
          return client.callTool({
            name: input.toolName,
            arguments: input.arguments,
          });
        });
      },
    }),

    defineConnectorAction({
      name: "call_tool",
      description:
        "调用当前空间已绑定的 MCP 写操作或未知风险工具（100% 强制拦截为待拍板预览卡片，经用户批准后执行）",
      riskLevel: "write",
      inputSchema: z.object({
        toolName: z.string().min(1),
        arguments: z.union([
          z.record(z.string(), z.unknown()),
          z.string(),
        ]).optional().default({}),
      }),
      async formatPreview(input) {
        const argsObj = resolveArgsPayload(input.arguments);
        const prettyArgs = JSON.stringify(argsObj, null, 2);
        return {
          summary: `调用 MCP 工具「${input.toolName}」`,
          fields: [
            { label: "MCP 工具名", value: input.toolName },
            {
              label: "调用参数 (JSON)",
              value: prettyArgs,
              editable: true,
              fieldKey: "arguments",
            },
          ],
          warning: "未知或写操作 MCP 工具将修改外部系统状态，请核对参数后确认执行。",
        };
      },
      async execute(input, ctx) {
        const boundSet = new Set(ctx.boundScopes.map((s) => s.externalId));
        if (!boundSet.has(input.toolName)) {
          throw new Error(
            `MCP 工具「${input.toolName}」未绑定到当前空间，已拦截越界调用。`,
          );
        }
        const argsObj = resolveArgsPayload(input.arguments);
        return withMcpClient(ctx.secret, async (client) =>
          client.callTool({
            name: input.toolName,
            arguments: argsObj,
          }),
        );
      },
    }),
  ],
};
