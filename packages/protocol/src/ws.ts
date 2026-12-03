import { z } from "zod";
import type {
  BotStatus,
  Group,
  GroupMemory,
  GroupMessage,
  GroupSnapshot,
  PendingItem,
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
    type: z.literal("group.list"),
  }),
  z.object({
    reqId: z.string().min(1),
    type: z.literal("group.create"),
    name: z.string().min(1).max(80),
    templateId: z.string().optional(),
    description: z.string().max(400).optional(),
  }),
  z.object({
    reqId: z.string().min(1),
    type: z.literal("group.open"),
    groupId: z.string().min(1),
  }),
  z.object({
    reqId: z.string().min(1),
    type: z.literal("message.send"),
    groupId: z.string().min(1),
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
      type: "group.updated";
      group: Group;
    }
  | {
      kind: "event";
      type: "message.created";
      groupId: string;
      message: GroupMessage;
    }
  | {
      kind: "event";
      type: "message.delta";
      groupId: string;
      messageId: string;
      delta: string;
    }
  | {
      kind: "event";
      type: "bot.status_changed";
      groupId: string;
      botId: string;
      status: BotStatus;
    }
  | {
      kind: "event";
      type: "task.updated";
      groupId: string;
      task: Task;
    }
  | {
      kind: "event";
      type: "pending.updated";
      groupId: string;
      item: PendingItem;
    }
  | {
      kind: "event";
      type: "memory.updated";
      groupId: string;
      memory: GroupMemory;
    };

export type ServerFrame = ServerResponse | ServerEvent;

export interface HealthPingResult {
  status: "ok";
  protocolVersion: number;
  uptimeMs: number;
}

export interface GroupListResult {
  groups: Group[];
}

export type GroupOpenResult = GroupSnapshot;
