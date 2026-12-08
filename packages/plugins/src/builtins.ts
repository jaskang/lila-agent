import type { AuthMode, ConnectorDefinition, IngestMode } from "@lila/protocol";
import { asanaConnector } from "./connectors/asana.js";
import { emailConnector } from "./connectors/email.js";
import { githubConnector } from "./connectors/github.js";

function createPlannedConnector(spec: {
  id: string;
  displayName: string;
  description: string;
  authMode: AuthMode;
  ingestMode: IngestMode;
  isolatedWorker?: boolean;
}): ConnectorDefinition {
  return {
    ...spec,
    auth: {
      async startAuth() {
        throw new Error(`Connector "${spec.id}" auth flow is scheduled in Phase 1 milestones.`);
      },
      async testConnection() {
        return { ok: false, error: `Connector "${spec.id}" not yet implemented.` };
      },
    },
    async listScopes() {
      return [];
    },
    actions: [],
  };
}

export const builtinConnectors: ConnectorDefinition[] = [
  createPlannedConnector({
    id: "local-workspace",
    displayName: "本地工作区",
    description: "挂载本地代码仓库与办公文档目录，供工程师 Bot 与总管按空间边界访问。",
    authMode: "local_path",
    ingestMode: "none",
  }),
  githubConnector,
  asanaConnector,
  emailConnector,
  createPlannedConnector({
    id: "whatsapp",
    displayName: "WhatsApp（个人号）",
    description: "基于 Baileys 独立隔离长连接扫码接入，默认静默入库、高优提醒、外发必审。",
    authMode: "qr_code",
    ingestMode: "stream",
    isolatedWorker: true,
  }),
  createPlannedConnector({
    id: "mcp-bridge",
    displayName: "MCP 桥接",
    description: "接入社区或企业内部标准 MCP Server，复用同一套 Scope 与写操作确认网关。",
    authMode: "credentials",
    ingestMode: "none",
  }),
];
