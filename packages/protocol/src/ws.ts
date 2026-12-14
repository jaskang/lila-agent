import { z } from "zod";
import type {
  Bot,
  BotStatus,
  CodingExecutorStatus,
  ConnectorAccountView,
  ExternalEventRecord,
  MessageSummary,
  ModelProviderModelsResult,
  ModelProviderTestResult,
  ModelSettingsSnapshot,
  PendingItem,
  Space,
  SpaceArtifact,
  SpaceMemory,
  SpaceMessage,
  SpaceScheduleRecord,
  SpaceScope,
  SpaceSnapshot,
  SpaceTopic,
  Task,
  TaskStep,
} from "./domain.js";
import type { ScopeDescriptor } from "./connector.js";

export const PROTOCOL_VERSION = 4;
export const NAME_LIMITS = { topic: 60, schedule: 80, cron: 80 } as const;
export const MEMORY_LIMITS = { title: 120, content: 4000 } as const;

export const MemoryCategorySchema = z.enum([
  "fact",
  "decision",
  "contact",
  "preference",
  "rule",
]);

export const ModelProviderKindSchema = z.enum([
  "chatgpt",
  "deepseek",
  "openai_compatible",
  "openai",
  "anthropic",
  "google",
]);

export const ModelProfileKeySchema = z.enum([
  "lead",
  "worker_reasoning",
  "worker_coding",
  "utility",
]);

export const BotExecutorKindSchema = z.enum([
  "builtin",
  "pi_coding",
  "agy_acp",
  "codex_app_server",
]);

export const ModelReasoningEffortSchema = z.enum([
  "none",
  "low",
  "medium",
  "high",
  "xhigh",
]);

export const BotModelOverrideSchema = z.object({
  providerId: z.string().min(1),
  modelId: z.string().min(1),
  reasoningEffort: ModelReasoningEffortSchema.optional(),
});

export const BotExecutorConfigSchema = z
  .object({
    binaryPath: z.string().optional(),
    model: z.string().optional(),
    reasoningEffort: z.string().optional(),
    mode: z.enum(["default", "accept-edits", "auto", "plan"]).optional(),
    sandboxMode: z.enum(["read-only", "workspace-write"]).optional(),
    extraArgs: z.array(z.string()).optional(),
    modelOverride: BotModelOverrideSchema.nullable().optional(),
  })
  .nullable()
  .optional();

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
    type: z.literal("space.update"),
    spaceId: z.string().min(1),
    name: z.string().min(1).max(80).optional(),
    description: z.string().max(400).nullable().optional(),
  }),
  z.object({
    reqId: z.string().min(1),
    type: z.literal("space.archive"),
    spaceId: z.string().min(1),
  }),
  z.object({
    reqId: z.string().min(1),
    type: z.literal("space.open"),
    spaceId: z.string().min(1),
  }),
  z.object({
    reqId: z.string().min(1),
    type: z.literal("space.search_history"),
    spaceId: z.string().min(1),
    query: z.string().min(1).max(200),
    limit: z.number().int().min(1).max(50).optional(),
  }),
  z.object({
    reqId: z.string().min(1),
    type: z.literal("space.message.get"),
    spaceId: z.string().min(1),
    messageId: z.string().min(1),
    contextCount: z.number().int().min(0).max(10).optional(),
  }),
  z.object({
    reqId: z.string().min(1),
    type: z.literal("topic.upsert"),
    spaceId: z.string().min(1),
    id: z.string().min(1).optional(),
    name: z.string().min(1).max(NAME_LIMITS.topic),
    color: z.string().max(32).optional(),
    description: z.string().max(300).nullable().optional(),
  }),
  z.object({
    reqId: z.string().min(1),
    type: z.literal("topic.archive"),
    spaceId: z.string().min(1),
    topicId: z.string().min(1),
  }),
  z.object({
    reqId: z.string().min(1),
    type: z.literal("memory.upsert"),
    spaceId: z.string().min(1),
    id: z.string().min(1).optional(),
    topicId: z.string().nullable().optional(),
    category: MemoryCategorySchema,
    title: z.string().min(1).max(MEMORY_LIMITS.title),
    content: z.string().min(1).max(MEMORY_LIMITS.content),
    pinned: z.boolean().optional(),
  }),
  z.object({
    reqId: z.string().min(1),
    type: z.literal("memory.delete"),
    spaceId: z.string().min(1),
    memoryId: z.string().min(1),
  }),
  z.object({
    reqId: z.string().min(1),
    type: z.literal("message.send"),
    clientMessageId: z.string().uuid().optional(),
    spaceId: z.string().min(1),
    topicId: z.string().nullable().optional(),
    content: z.string(),
    attachmentIds: z.array(z.string().min(1)).max(10).optional(),
  }),
  z.object({
    reqId: z.string().min(1),
    type: z.literal("message.abort"),
    spaceId: z.string().min(1),
    messageId: z.string().min(1).optional(),
  }),
  z.object({
    reqId: z.string().min(1),
    type: z.literal("message.retry"),
    spaceId: z.string().min(1),
    messageId: z.string().min(1),
  }),
  z.object({
    reqId: z.string().min(1),
    type: z.literal("message.update_topic"),
    spaceId: z.string().min(1),
    messageId: z.string().min(1),
    topicId: z.string().nullable(),
  }),
  z.object({
    reqId: z.string().min(1),
    type: z.literal("pending.resolve"),
    pendingId: z.string().min(1),
    decision: z.enum(["approved", "edited_approved", "rejected", "answered"]),
    response: z.record(z.string(), z.unknown()).optional(),
  }),
  z.object({
    reqId: z.string().min(1),
    type: z.literal("bot.upsert"),
    spaceId: z.string().min(1),
    id: z.string().min(1).optional(),
    roleKey: z.string().min(1).max(40),
    name: z.string().min(1).max(60),
    systemPrompt: z.string().max(4000).optional(),
    modelProfile: ModelProfileKeySchema.optional(),
    executorKind: BotExecutorKindSchema.optional(),
    executorConfig: BotExecutorConfigSchema,
  }),
  z.object({
    reqId: z.string().min(1),
    type: z.literal("bot.delete"),
    spaceId: z.string().min(1),
    botId: z.string().min(1),
  }),
  z.object({
    reqId: z.string().min(1),
    type: z.literal("executor.status"),
  }),
  z.object({
    reqId: z.string().min(1),
    type: z.literal("workspace.scope.bind"),
    spaceId: z.string().min(1),
    directoryPath: z.string().min(1),
    name: z.string().max(120).optional(),
    topicId: z.string().nullable().optional(),
  }),
  z.object({
    reqId: z.string().min(1),
    type: z.literal("workspace.scope.toggle"),
    spaceId: z.string().min(1),
    scopeId: z.string().min(1),
    enabled: z.boolean(),
  }),
  z.object({
    reqId: z.string().min(1),
    type: z.literal("workspace.scope.remove"),
    spaceId: z.string().min(1),
    scopeId: z.string().min(1),
  }),
  z.object({
    reqId: z.string().min(1),
    type: z.literal("event.get"),
    spaceId: z.string().min(1),
    eventId: z.string().min(1),
  }),
  z.object({
    reqId: z.string().min(1),
    type: z.literal("task.list"),
    spaceId: z.string().min(1),
    beforeTaskId: z.string().min(1),
  }),
  z.object({
    reqId: z.string().min(1),
    type: z.literal("task.inspect"),
    taskId: z.string().min(1),
  }),
  z.object({
    reqId: z.string().min(1),
    type: z.literal("task.steer"),
    taskId: z.string().min(1),
    instruction: z.string().min(1).max(4000),
  }),
  z.object({
    reqId: z.string().min(1),
    type: z.literal("task.cancel"),
    taskId: z.string().min(1),
  }),
  z.object({
    reqId: z.string().min(1),
    type: z.literal("task.resume"),
    taskId: z.string().min(1),
  }),
  z.object({
    reqId: z.string().min(1),
    type: z.literal("connector.accounts.list"),
  }),
  z.object({
    reqId: z.string().min(1),
    type: z.literal("connector.auth.start"),
    connectorId: z.string().min(1),
    accountId: z.string().min(1).optional(),
    displayName: z.string().max(120).optional(),
    params: z.record(z.string(), z.unknown()),
  }),
  z.object({
    reqId: z.string().min(1),
    type: z.literal("connector.auth.cancel"),
    connectorId: z.string().min(1).optional(),
  }),
  z.object({
    reqId: z.string().min(1),
    type: z.literal("connector.account.delete"),
    accountId: z.string().min(1),
  }),
  z.object({
    reqId: z.string().min(1),
    type: z.literal("connector.contact.alias"),
    accountId: z.string().min(1).optional(),
    contactId: z.string().min(1).max(80),
    displayName: z.string().min(1).max(80),
  }),
  z.object({
    reqId: z.string().min(1),
    type: z.literal("connector.scopes.list"),
    accountId: z.string().min(1),
  }),
  z.object({
    reqId: z.string().min(1),
    type: z.literal("space.scope.bind"),
    spaceId: z.string().min(1),
    accountId: z.string().min(1),
    scopeExternalId: z.string().min(1),
    scopeName: z.string().min(1).max(200),
    scopeType: z.string().min(1).max(60),
    topicId: z.string().nullable().optional(),
    urgentKeywords: z.array(z.string()).optional(),
    urgentAuthors: z.array(z.string()).optional(),
  }),
  z.object({
    reqId: z.string().min(1),
    type: z.literal("space.scope.update"),
    spaceId: z.string().min(1),
    scopeId: z.string().min(1),
    topicId: z.string().nullable().optional(),
    urgentKeywords: z.array(z.string()).optional(),
    urgentAuthors: z.array(z.string()).optional(),
  }),
  z.object({
    reqId: z.string().min(1),
    type: z.literal("space.sync.now"),
    spaceId: z.string().min(1),
  }),
  z.object({
    reqId: z.string().min(1),
    type: z.literal("schedule.upsert"),
    spaceId: z.string().min(1),
    id: z.string().min(1).optional(),
    name: z.string().min(1).max(NAME_LIMITS.schedule),
    cronExpr: z.string().min(1).max(NAME_LIMITS.cron),
    timezone: z.string().min(1).max(80).optional(),
    kind: z.enum(["digest", "custom_prompt"]).optional(),
    promptTemplate: z.string().max(2000).optional(),
    enabled: z.boolean().optional(),
  }),
  z.object({
    reqId: z.string().min(1),
    type: z.literal("schedule.toggle"),
    spaceId: z.string().min(1),
    scheduleId: z.string().min(1),
    enabled: z.boolean(),
  }),
  z.object({
    reqId: z.string().min(1),
    type: z.literal("schedule.delete"),
    spaceId: z.string().min(1),
    scheduleId: z.string().min(1),
  }),
  z.object({
    reqId: z.string().min(1),
    type: z.literal("schedule.run_now"),
    spaceId: z.string().min(1),
    scheduleId: z.string().min(1).optional(),
  }),
  z.object({
    reqId: z.string().min(1),
    type: z.literal("whatsapp.connect"),
    accountId: z.string().min(1).optional(),
    resetAuth: z.boolean().optional(),
  }),
  z.object({
    reqId: z.string().min(1),
    type: z.literal("whatsapp.disconnect"),
    accountId: z.string().min(1),
    logout: z.boolean().optional(),
  }),
  z.object({
    reqId: z.string().min(1),
    type: z.literal("model.settings.get"),
  }),
  z.object({
    reqId: z.string().min(1),
    type: z.literal("model.chatgpt.start"),
    providerId: z.string().min(1).optional(),
  }),
  z.object({
    type: z.literal("model.chatgpt.finish"),
    reqId: z.string().min(1),
    attempt: z.string().uuid(),
  }),
  z.object({
    type: z.literal("model.chatgpt.cancel"),
    reqId: z.string().min(1),
    attempt: z.string().uuid(),
  }),
  z.object({
    type: z.literal("model.chatgpt.quota"),
    reqId: z.string().min(1),
    providerId: z.string().min(1),
    force: z.boolean().optional(),
  }),
  z.object({
    reqId: z.string().min(1),
    type: z.literal("model.usage.summary"),
    range: z.enum(["today", "7d", "30d"]).default("7d"),
  }),
  z.object({
    reqId: z.string().min(1),
    type: z.literal("model.provider.balance"),
    providerId: z.string().min(1),
  }),
  z.object({
    type: z.literal("model.chatgpt.logout"),
    reqId: z.string().min(1),
    providerId: z.string().min(1),
  }),
  z.object({
    reqId: z.string().min(1),
    type: z.literal("model.provider.upsert"),
    id: z.string().min(1).max(64).optional(),
    kind: ModelProviderKindSchema,
    name: z.string().min(1).max(80),
    baseUrl: z.string().trim().optional(),
    apiKey: z.string().optional(),
  }),
  z.object({
    reqId: z.string().min(1),
    type: z.literal("model.provider.delete"),
    providerId: z.string().min(1),
  }),
  z.object({
    reqId: z.string().min(1),
    type: z.literal("model.provider.test"),
    providerId: z.string().min(1).optional(),
    kind: ModelProviderKindSchema.optional(),
    name: z.string().optional(),
    baseUrl: z.string().trim().optional(),
    apiKey: z.string().optional(),
    modelId: z.string().min(1).optional(),
  }),
  z.object({
    reqId: z.string().min(1),
    type: z.literal("model.provider.models"),
    providerId: z.string().min(1).optional(),
    kind: ModelProviderKindSchema.optional(),
    baseUrl: z.string().trim().optional(),
    apiKey: z.string().optional(),
  }),
  z.object({
    reqId: z.string().min(1),
    type: z.literal("model.profile.update"),
    profile: ModelProfileKeySchema,
    providerId: z.string().min(1),
    modelId: z.string().min(1).max(120),
    temperature: z.number().min(0).max(2).optional(),
    reasoningEffort: ModelReasoningEffortSchema.nullable().optional(),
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
      type: "space.archived";
      spaceId: string;
    }
  | {
      kind: "event";
      type: "message.created";
      spaceId: string;
      message: SpaceMessage;
    }
  | {
      kind: "event";
      type: "message.updated";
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
      type: "message.completed";
      spaceId: string;
      message: SpaceMessage;
    }
  | {
      kind: "event";
      type: "message.failed";
      spaceId: string;
      messageId: string;
      error: string;
      code?: string;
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
      type: "bot.updated";
      spaceId: string;
      bot: Bot;
    }
  | {
      kind: "event";
      type: "bot.deleted";
      spaceId: string;
      botId: string;
    }
  | {
      kind: "event";
      type: "scope.updated";
      spaceId: string;
      scope: SpaceScope;
    }
  | {
      kind: "event";
      type: "scope.removed";
      spaceId: string;
      scopeId: string;
    }
  | {
      kind: "event";
      type: "task.updated";
      spaceId: string;
      task: Task;
    }
  | {
      kind: "event";
      type: "task.step_appended";
      spaceId: string;
      taskId: string;
      step: TaskStep;
    }
  | {
      kind: "event";
      type: "artifact.created";
      spaceId: string;
      artifact: SpaceArtifact;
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
    }
  | {
      kind: "event";
      type: "memory.deleted";
      spaceId: string;
      memoryId: string;
    }
  | {
      kind: "event";
      type: "topic.updated";
      spaceId: string;
      topic: SpaceTopic;
    }
  | {
      kind: "event";
      type: "topic.archived";
      spaceId: string;
      topicId: string;
    }
  | {
      kind: "event";
      type: "summary.created";
      spaceId: string;
      summary: MessageSummary;
    }
  | {
      kind: "event";
      type: "model.chatgpt.quota.changed";
    }
  | {
      kind: "event";
      type: "model.usage.recorded";
    }
  | {
      kind: "event";
      type: "model.settings.updated";
      settings: ModelSettingsSnapshot;
    }
  | {
      kind: "event";
      type: "connector.accounts.updated";
      accounts: ConnectorAccountView[];
    }
  | {
      kind: "event";
      type: "connector.auth_event";
      connectorId: string;
      accountId: string;
      eventType: "qr" | "status" | "oauth_url" | "device_code" | "connected" | "error";
      payload: {
        qrDataUrl?: string;
        qrText?: string;
        status?: string;
        message?: string;
        displayName?: string;
        url?: string;
        userCode?: string;
        expiresIn?: number;
        redirectUri?: string;
      };
    }
  | {
      kind: "event";
      type: "connector.status_changed";
      accountId: string;
      connectorId: string;
      authState: "connected" | "reconnecting" | "reauth_required" | "error";
      detail?: string;
    }
  | {
      kind: "event";
      type: "event.ingested";
      spaceId: string;
      events: ExternalEventRecord[];
    }
  | {
      kind: "event";
      type: "schedule.updated";
      spaceId: string;
      schedule: SpaceScheduleRecord;
    }
  | {
      kind: "event";
      type: "schedule.deleted";
      spaceId: string;
      scheduleId: string;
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

export interface MessageSendResult {
  userMessage: SpaceMessage;
  assistantMessageId: string;
}

export type ModelSettingsResult = ModelSettingsSnapshot;

export interface ModelProviderUpsertResult {
  providerId: string;
  settings: ModelSettingsSnapshot;
}

export type ModelProviderTestCommandResult = ModelProviderTestResult;

export type ModelProviderModelsCommandResult = ModelProviderModelsResult;

export interface SpaceHistorySearchResult {
  messages: SpaceMessage[];
  memories: SpaceMemory[];
  events?: ExternalEventRecord[];
}

export interface TaskInspectResult {
  task: Task;
  steps: TaskStep[];
  artifacts: SpaceArtifact[];
  pendingItems: PendingItem[];
}

export interface ExecutorStatusResult {
  executors: CodingExecutorStatus[];
}

export interface ConnectorAccountsListResult {
  accounts: ConnectorAccountView[];
}

export interface ConnectorScopesListResult {
  accountId: string;
  connectorId: string;
  scopes: ScopeDescriptor[];
}

export interface SpaceSyncNowResult {
  checkedAccounts: number;
  ingestedCount: number;
  urgentCount: number;
  errors: string[];
}
