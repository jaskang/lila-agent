import { randomBytes, timingSafeEqual } from "node:crypto";
import { chmodSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import type { IncomingMessage } from "node:http";
import type { ConnectorRegistry } from "@lila/plugins";
import {
  ClientCommandSchema,
  PROTOCOL_VERSION,
  type ClientCommand,
  type ServerEvent,
  type ServerResponse,
} from "@lila/protocol";
import { WebSocket, WebSocketServer } from "ws";
import type { SpaceRepository } from "../storage/spaces.js";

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

export interface CoreServerOptions {
  port: number;
  token: string;
  spaces: SpaceRepository;
  connectors: ConnectorRegistry;
}

export class CoreWsServer {
  private readonly wss: WebSocketServer;
  private readonly readyPromise: Promise<number>;
  private readonly startedAt = Date.now();
  private readonly spaces: SpaceRepository;
  private readonly connectors: ConnectorRegistry;

  constructor(options: CoreServerOptions) {
    this.spaces = options.spaces;
    this.connectors = options.connectors;

    this.wss = new WebSocketServer({
      host: "127.0.0.1",
      port: options.port,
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
      verifyClient(info, done) {
        if (!isAllowedOrigin(info.origin)) {
          done(false, 403, "Forbidden origin");
          return;
        }
        const candidate = extractProtocolToken(info.req);
        if (!candidate || !tokensEqual(candidate, options.token)) {
          done(false, 401, "Unauthorized");
          return;
        }
        done(true);
      },
    });

    this.readyPromise = new Promise<number>((resolve, reject) => {
      this.wss.once("listening", () => {
        try {
          resolve(this.getPort());
        } catch (err) {
          reject(err);
        }
      });
      this.wss.once("error", reject);
    });

    this.wss.on("connection", (ws) => {
      this.handleConnection(ws);
    });
  }

  ready(): Promise<number> {
    return this.readyPromise;
  }

  getPort(): number {
    const addr = this.wss.address();
    if (!addr || typeof addr === "string") {
      throw new Error("CoreWsServer is not bound to a TCP port");
    }
    return addr.port;
  }

  async close(): Promise<void> {
    await new Promise<void>((resolve, reject) => {
      this.wss.close((err) => (err ? reject(err) : resolve()));
    });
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
      this.handleRawMessage(ws, String(raw));
    });
  }

  private handleRawMessage(ws: WebSocket, raw: string): void {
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

    this.dispatchCommand(ws, parsed.data);
  }

  private dispatchCommand(ws: WebSocket, cmd: ClientCommand): void {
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
        this.send(ws, {
          kind: "response",
          reqId: cmd.reqId,
          ok: true,
          data: { space },
        });
        this.broadcast({ kind: "event", type: "space.updated", space });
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

      case "message.send":
      case "pending.resolve":
        this.send(ws, {
          kind: "response",
          reqId: cmd.reqId,
          ok: false,
          error: {
            code: "NOT_IMPLEMENTED",
            message: `Command "${cmd.type}" will be implemented in M1/M2`,
          },
        });
        return;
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
