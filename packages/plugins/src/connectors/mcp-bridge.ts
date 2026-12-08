import type {
  AuthAbortSignal,
  AuthProgressEvent,
  ConnectorDefinition,
  DecryptedSecret,
  ScopeDescriptor,
} from "@lila/protocol";
import {
  UnauthorizedError,
  type OAuthClientProvider,
  type OAuthDiscoveryState,
} from "@modelcontextprotocol/sdk/client/auth.js";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import type {
  OAuthClientInformationMixed,
  OAuthClientMetadata,
  OAuthTokens,
} from "@modelcontextprotocol/sdk/shared/auth.js";
import { z } from "zod";
import { startLoopbackCallbackServer } from "../auth/oauth-helper.js";
import { defineConnectorAction } from "./action-helper.js";

export interface McpOAuthPreset {
  id: string;
  name: string;
  url: string;
  description: string;
}

export const MCP_OAUTH_PRESETS: McpOAuthPreset[] = [
  {
    id: "asana-mcp",
    name: "Asana 官方 MCP",
    url: "https://mcp.asana.com/v2/mcp",
    description: "浏览器 OAuth 2.1 一键登录，免手动配置 Token",
  },
  {
    id: "linear-mcp",
    name: "Linear 官方 MCP",
    url: "https://mcp.linear.app/mcp",
    description: "浏览器 OAuth 2.1 一键连接 Linear Issues 与项目",
  },
  {
    id: "notion-mcp",
    name: "Notion 官方 MCP",
    url: "https://mcp.notion.com/mcp",
    description: "浏览器 OAuth 2.1 一键检索与协作 Notion 页面",
  },
];

function safeParseJson<T>(raw: string | undefined): T | undefined {
  if (!raw?.trim()) return undefined;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return undefined;
  }
}

function createSecretMcpOAuthProvider(
  secret: DecryptedSecret,
  options?: {
    redirectUrl?: string;
    onRedirect?: (url: URL) => void;
    staticClientId?: string;
    staticClientSecret?: string;
  },
): OAuthClientProvider {
  const redirectUrl =
    options?.redirectUrl ||
    secret.oauthRedirectUri ||
    "http://127.0.0.1:3335/oauth/callback";
  const clientMetadata: OAuthClientMetadata = {
    client_name: "Lila Desktop",
    redirect_uris: [redirectUrl],
    grant_types: ["authorization_code", "refresh_token"],
    response_types: ["code"],
    token_endpoint_auth_method: options?.staticClientSecret
      ? "client_secret_post"
      : "none",
  };

  return {
    get redirectUrl() {
      return redirectUrl;
    },
    get clientMetadata() {
      return clientMetadata;
    },
    clientInformation(): OAuthClientInformationMixed | undefined {
      const saved = safeParseJson<OAuthClientInformationMixed>(
        secret.oauthClientInfoJson,
      );
      if (saved) return saved;
      if (options?.staticClientId) {
        return {
          client_id: options.staticClientId,
          ...(options.staticClientSecret
            ? { client_secret: options.staticClientSecret }
            : {}),
        };
      }
      return undefined;
    },
    saveClientInformation(info: OAuthClientInformationMixed): void {
      secret.oauthClientInfoJson = JSON.stringify(info);
    },
    tokens(): OAuthTokens | undefined {
      return safeParseJson<OAuthTokens>(secret.oauthTokensJson);
    },
    saveTokens(tokens: OAuthTokens): void {
      secret.oauthTokensJson = JSON.stringify(tokens);
    },
    redirectToAuthorization(authorizationUrl: URL): void {
      if (options?.onRedirect) {
        options.onRedirect(authorizationUrl);
        return;
      }
      throw new Error(
        "MCP OAuth 访问凭据已过期且无法自动续期，请在「应用设置 → 连接账号」重新点击授权。",
      );
    },
    saveCodeVerifier(codeVerifier: string): void {
      secret.oauthCodeVerifier = codeVerifier;
    },
    codeVerifier(): string {
      if (!secret.oauthCodeVerifier) {
        throw new Error("缺少 MCP OAuth PKCE code_verifier");
      }
      return secret.oauthCodeVerifier;
    },
    saveDiscoveryState(state: OAuthDiscoveryState): void {
      secret.oauthDiscoveryJson = JSON.stringify(state);
    },
    discoveryState(): OAuthDiscoveryState | undefined {
      return safeParseJson<OAuthDiscoveryState>(secret.oauthDiscoveryJson);
    },
    invalidateCredentials(scope): void {
      if (scope === "all" || scope === "tokens") delete secret.oauthTokensJson;
      if (scope === "all" || scope === "client") {
        delete secret.oauthClientInfoJson;
      }
      if (scope === "all" || scope === "verifier") {
        delete secret.oauthCodeVerifier;
      }
      if (scope === "all" || scope === "discovery") {
        delete secret.oauthDiscoveryJson;
      }
    },
  };
}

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
    const useOAuth =
      secret.httpAuthMode === "oauth" || Boolean(secret.oauthTokensJson);
    const authProvider = useOAuth
      ? createSecretMcpOAuthProvider(secret)
      : undefined;
    transport = new StreamableHTTPClientTransport(new URL(urlStr), {
      ...(authProvider ? { authProvider } : {}),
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

async function connectHttpMcpWithInteractiveOAuth(
  secret: DecryptedSecret,
  emit: (event: AuthProgressEvent) => void,
  options?: { clientId?: string; clientSecret?: string; signal?: AuthAbortSignal },
) {
  const urlStr = secret.url?.trim();
  if (!urlStr) {
    throw new Error("MCP HTTP 模式必须填写 Server URL");
  }
  const serverUrl = new URL(urlStr);
  const headers = parseJsonRecord(secret.headersJson);
  const callbackServer = await startLoopbackCallbackServer({
    host: "127.0.0.1",
    callbackPath: "/oauth/callback",
  });
  secret.oauthRedirectUri = callbackServer.redirectUri;

  let redirected = false;
  const authProvider = createSecretMcpOAuthProvider(secret, {
    redirectUrl: callbackServer.redirectUri,
    staticClientId: options?.clientId,
    staticClientSecret: options?.clientSecret,
    onRedirect: (authUrl) => {
      redirected = true;
      emit({
        type: "oauth_url",
        payload: {
          url: authUrl.toString(),
          redirectUri: callbackServer.redirectUri,
          message: `已打开 ${serverUrl.host} 授权页面，请在浏览器中完成确认…`,
        },
      });
    },
  });

  try {
    const firstClient = new Client(
      { name: "lila-mcp-bridge", version: "0.2.0" },
      { capabilities: {} },
    );
    const firstTransport = new StreamableHTTPClientTransport(serverUrl, {
      authProvider,
      requestInit: Object.keys(headers).length > 0 ? { headers } : undefined,
    });

    try {
      await firstClient.connect(firstTransport);
      try {
        const res = await firstClient.listTools();
        return res.tools;
      } finally {
        await firstClient.close().catch(() => undefined);
      }
    } catch (err) {
      const isUnauthorized =
        err instanceof UnauthorizedError ||
        (err instanceof Error && err.name === "UnauthorizedError");
      if (!isUnauthorized || !redirected) {
        await firstClient.close().catch(() => undefined);
        throw err;
      }

      const callback = await callbackServer.waitForCallback(
        150_000,
        options?.signal,
      );
      emit({
        type: "status",
        payload: { message: "已收到浏览器授权回调，正在换取 MCP 访问凭据…" },
      });
      await firstTransport.finishAuth(callback.code);
      await firstClient.close().catch(() => undefined);

      // Reconnect with the newly issued OAuth tokens
      const authedClient = new Client(
        { name: "lila-mcp-bridge", version: "0.2.0" },
        { capabilities: {} },
      );
      const authedTransport = new StreamableHTTPClientTransport(serverUrl, {
        authProvider,
        requestInit: Object.keys(headers).length > 0 ? { headers } : undefined,
      });
      await authedClient.connect(authedTransport);
      try {
        const res = await authedClient.listTools();
        return res.tools;
      } finally {
        await authedClient.close().catch(() => undefined);
      }
    }
  } finally {
    delete secret.oauthCodeVerifier;
    await callbackServer.close();
  }
}

export const mcpBridgeConnector: ConnectorDefinition = {
  id: "mcp-bridge",
  displayName: "MCP 桥接",
  description:
    "接入任意社区或企业标准 MCP Server（stdio / Streamable HTTP / OAuth 2.1 一键浏览器授权），按空间精选工具并统一纳入风险审批闸门。",
  authMode: "oauth",
  ingestMode: "none",
  promptHint:
    "调用 MCP 工具前须确保工具已绑定到当前空间；仅明确标记为只读的工具可直接通过 call_read_tool 调用，其余未知或写工具必须通过 call_tool 生成待拍板卡片经用户确认后执行。",

  auth: {
    async startAuth(params, emit, signal) {
      const transport =
        params.transport === "http" ? "http" : "stdio";
      const httpAuthMode =
        transport === "http" && params.authMode === "oauth"
          ? "oauth"
          : "headers";
      const serverName =
        typeof params.name === "string" ? params.name.trim() : "";
      const command =
        typeof params.command === "string" ? params.command.trim() : "";
      const args = parseStringArray(params.args);
      const url = typeof params.url === "string" ? params.url.trim() : "";
      const headers = parseJsonRecord(params.headers);
      const env = parseJsonRecord(params.env);
      const clientId =
        typeof params.clientId === "string" ? params.clientId.trim() : "";
      const clientSecret =
        typeof params.clientSecret === "string"
          ? params.clientSecret.trim()
          : "";
      const readOnlyTools =
        typeof params.readOnlyTools === "string"
          ? params.readOnlyTools.trim()
          : Array.isArray(params.readOnlyTools)
            ? params.readOnlyTools.map(String).join(",")
            : "";

      const secret: DecryptedSecret = {
        transport,
        ...(transport === "http" ? { httpAuthMode } : {}),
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
        payload: {
          message:
            httpAuthMode === "oauth"
              ? "正在发现 MCP OAuth 2.1 授权端点…"
              : "正在握手连接 MCP Server 并探测工具列表…",
        },
      });

      const tools =
        transport === "http" && httpAuthMode === "oauth"
          ? await connectHttpMcpWithInteractiveOAuth(secret, emit, {
              clientId: clientId || undefined,
              clientSecret: clientSecret || undefined,
              signal,
            })
          : await withMcpClient(secret, async (client) => {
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
          authSource: transport === "http" ? httpAuthMode : "stdio",
          endpoint:
            transport === "http"
              ? url
              : `${command} ${args.join(" ")}`.trim(),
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
