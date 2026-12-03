import { builtinConnectors } from "./builtins.js";
import { ConnectorRegistry } from "./registry.js";

export { builtinConnectors } from "./builtins.js";
export { ConnectorRegistry } from "./registry.js";

export function createDefaultConnectorRegistry(): ConnectorRegistry {
  const registry = new ConnectorRegistry();
  for (const connector of builtinConnectors) {
    registry.register(connector);
  }
  return registry;
}
