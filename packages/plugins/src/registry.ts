import { WhatsAppClient } from "./connectors/whatsapp.js";
import type { ConnectorDefinition } from "@lila/protocol";

export class ConnectorRegistry {
  readonly whatsapp = new WhatsAppClient();
  private readonly connectors = new Map<string, ConnectorDefinition>();

  register(connector: ConnectorDefinition): void {
    if (this.connectors.has(connector.id)) {
      throw new Error(`Duplicate connector id: ${connector.id}`);
    }
    this.connectors.set(connector.id, connector);
  }

  get(id: string): ConnectorDefinition | undefined {
    return this.connectors.get(id);
  }

  list(): ConnectorDefinition[] {
    return Array.from(this.connectors.values());
  }
}
