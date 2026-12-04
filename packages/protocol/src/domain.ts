export type ModelProfileKey = "lead" | "worker_reasoning" | "worker_coding" | "utility";

export type ModelProviderKind =
  | "deepseek"
  | "openai_compatible"
  | "openai"
  | "anthropic"
  | "google";

export interface ModelProviderConfig {
  id: string;
  kind: ModelProviderKind;
  name: string;
  baseUrl?: string;
  secretRef: string;
}

export interface ModelProfileBinding {
  profile: ModelProfileKey;
  providerId: string;
  modelId: string;
  temperature?: number;
}

export interface Space {
  id: string;
  name: string;
  templateId: string | null;
  description: string | null;
  archivedAt: string | null;
  createdAt: string;
}

export interface SpaceTopic {
  id: string;
  spaceId: string;
  name: string;
  color: string;
  description: string | null;
  status: "active" | "archived";
}

export type BotStatus = "idle" | "busy";

export type CodingExecutorKind = "pi_coding" | "agy_acp" | "codex_app_server";
export type BotExecutorKind = "builtin" | CodingExecutorKind;

export interface BotExecutorConfig {
  binaryPath?: string;
  model?: string;
  reasoningEffort?: string;
  sandboxMode?: "read-only" | "workspace-write";
  extraArgs?: string[];
}

export interface Bot {
  id: string;
  spaceId: string;
  roleKey: string;
  name: string;
  isLead: boolean;
  systemPrompt: string;
  modelProfile: ModelProfileKey;
  executorKind: BotExecutorKind;
  executorConfig: BotExecutorConfig | null;
  status: BotStatus;
}

export type MessageSenderType = "user" | "lead" | "worker" | "system";
export type MessageKind = "chat" | "digest" | "task_report" | "pending_notice";

export interface SpaceMessage {
  id: string;
  spaceId: string;
  topicId: string | null;
  senderType: MessageSenderType;
  senderBotId: string | null;
  kind: MessageKind;
  content: string;
  meta: Record<string, unknown> | null;
  archivedInSummaryId: string | null;
  createdAt: string;
}

export type MemoryCategory = "fact" | "decision" | "contact" | "preference" | "rule";

export interface SpaceMemory {
  id: string;
  spaceId: string;
  topicId: string | null;
  category: MemoryCategory;
  title: string;
  content: string;
  pinned: boolean;
  sourceMessageId: string | null;
  updatedBy: "ai" | "user";
  updatedAt: string;
}

export type TaskStatus =
  | "queued"
  | "running"
  | "waiting_user"
  | "completed"
  | "failed"
  | "cancelled"
  | "interrupted";

export interface Task {
  id: string;
  spaceId: string;
  topicId: string | null;
  botId: string;
  title: string;
  externalSessionId: string | null;
  status: TaskStatus;
  progressText: string | null;
  resultSummary: string | null;
  errorText: string | null;
  createdAt: string;
  finishedAt: string | null;
}

export type PendingKind = "question" | "action_approval";
export type PendingStatus = "pending" | "approved" | "edited_approved" | "rejected" | "expired";

export interface PendingItem {
  id: string;
  spaceId: string;
  topicId: string | null;
  taskId: string | null;
  botId: string;
  kind: PendingKind;
  title: string;
  preview: Record<string, unknown>;
  status: PendingStatus;
  createdAt: string;
}

export interface SpaceSnapshot {
  space: Space;
  topics: SpaceTopic[];
  bots: Bot[];
  messages: SpaceMessage[];
  tasks: Task[];
  pendingItems: PendingItem[];
  memories: SpaceMemory[];
}
