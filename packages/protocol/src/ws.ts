import { z } from "zod";
import type {
  BotStatus,
  PendingItem,
  Space,
  SpaceMemory,
  SpaceMessage,
  SpaceSnapshot,
  Task,
} from "./domain.js";

export const PROTOCOL_VERSION = 1;

export const ClientCommandSchema = z.discriminatedUnion("type", [
  z.object({
    reqId: z.string().min(1),
    type: z.literal("health.ping"),
  }),
  z.object({
    reqId: z.string().min(1),
    type: z.literal("space.list"),
  }),
  z.object({
    reqId: z.string().min(1),
    type: z.literal("space.create"),
    name: z.string().min(1).max(80),
    templateId: z.string().optional(),
    description: z.string().max(400).optional(),
  }),
  z.object({
    reqId: z.string().min(1),
    type: z.literal("space.open"),
    spaceId: z.string().min(1),
  }),
  z.object({
    reqId: z.string().min(1),
    type: z.literal("message.send"),
    spaceId: z.string().min(1),
    topicId: z.string().nullable().optional(),
    content: z.string().min(1),
  }),
  z.object({
    reqId: z.string().min(1),
    type: z.literal("pending.resolve"),
    pendingId: z.string().min(1),
    decision: z.enum(["approved", "edited_approved", "rejected", "answered"]),
    response: z.record(z.string(), z.unknown()).optional(),
  }),
]);

export type ClientCommand = z.infer<typeof ClientCommandSchema>;

export interface ServerOkResponse<T = unknown> {
  kind: "response";
  reqId: string;
  ok: true;
  data: T;
}

export interface ServerErrorResponse {
  kind: "response";
  reqId: string;
  ok: false;
  error: {
    code: string;
    message: string;
  };
}

export type ServerResponse<T = unknown> = ServerOkResponse<T> | ServerErrorResponse;

export type ServerEvent =
  | {
      kind: "event";
      type: "core.hello";
      protocolVersion: number;
      connectors: Array<{ id: string; displayName: string; authMode: string; ingestMode: string }>;
    }
  | {
      kind: "event";
      type: "space.updated";
      space: Space;
    }
  | {
      kind: "event";
      type: "message.created";
      spaceId: string;
      message: SpaceMessage;
    }
  | {
      kind: "event";
      type: "message.delta";
      spaceId: string;
      messageId: string;
      delta: string;
    }
  | {
      kind: "event";
      type: "bot.status_changed";
      spaceId: string;
      botId: string;
      status: BotStatus;
    }
  | {
      kind: "event";
      type: "task.updated";
      spaceId: string;
      task: Task;
    }
  | {
      kind: "event";
      type: "pending.updated";
      spaceId: string;
      item: PendingItem;
    }
  | {
      kind: "event";
      type: "memory.updated";
      spaceId: string;
      memory: SpaceMemory;
    };

export type ServerFrame = ServerResponse | ServerEvent;

export interface HealthPingResult {
  status: "ok";
  protocolVersion: number;
  uptimeMs: number;
}

export interface SpaceListResult {
  spaces: Space[];
}

export type SpaceOpenResult = SpaceSnapshot;
