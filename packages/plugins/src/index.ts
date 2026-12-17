export {
  generatePkcePair,
  refreshOAuthSecretIfNeeded,
  runOAuthPkceFlow,
  startLoopbackCallbackServer,
} from "./auth/oauth-helper.js";
export { builtinConnectors } from "./builtins.js";
export { asanaConnector } from "./connectors/asana.js";
export { EMAIL_PROVIDER_PRESETS, emailConnector } from "./connectors/email.js";
export { githubConnector } from "./connectors/github.js";
export {
  MCP_OAUTH_PRESETS,
  mcpBridgeConnector,
  type McpOAuthPreset,
} from "./connectors/mcp-bridge.js";
export {
  createWhatsAppConnector,
  WhatsAppClient,
  WHATSAPP_ACCOUNT,
  type WhatsAppMessage,
} from "./connectors/whatsapp.js";
export { ConnectorRegistry } from "./registry.js";
import { createWhatsAppConnector } from "./connectors/whatsapp.js";
import { builtinConnectors } from "./builtins.js";
import { ConnectorRegistry } from "./registry.js";

export function createDefaultConnectorRegistry(): ConnectorRegistry {
  const registry = new ConnectorRegistry();
  for (const connector of builtinConnectors) {
    registry.register(connector);
  }
  registry.register(createWhatsAppConnector(registry.whatsapp));
  return registry;
}
