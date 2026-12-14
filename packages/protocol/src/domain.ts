export type ModelProfileKey = "lead" | "worker_reasoning" | "worker_coding" | "utility";

export type ModelReasoningEffort = "none" | "low" | "medium" | "high" | "xhigh";

export type ModelProviderKind =
  | "chatgpt"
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

export interface ModelProviderView {
  id: string;
  kind: ModelProviderKind;
  name: string;
  baseUrl?: string;
  hasSecret: boolean;
  secretSource?: "keychain" | "encrypted_file" | "env" | "none";
}

export interface ModelProfileBinding {
  profile: ModelProfileKey;
  providerId: string;
  modelId: string;
  temperature?: number;
  reasoningEffort?: ModelReasoningEffort;
}

export interface ModelSettingsSnapshot {
  providers: ModelProviderView[];
  profiles: ModelProfileBinding[];
}

export interface ChatGptQuotaWindow {
  minutes: number;
  remainingPercent: number;
  /** Unix time in milliseconds. */
  resetsAt?: number;
}

export type ChatGptQuota =
  | { status: "ok"; windows: ChatGptQuotaWindow[]; updatedAt: number; plan: string }
  | { status: "missing_cli" | "login" | "mismatch" | "workspace" | "unavailable" | "empty" };

export type ModelUsageRange = "today" | "7d" | "30d";

export interface ModelUsageTotals {
  inputTokens: number;
  outputTokens: number;
  cachedInputTokens: number;
  totalTokens: number;
  requests: number;
  avgLatencyMs: number;
}

export interface ModelUsageDailyPoint {
  /** YYYY-MM-DD in local timezone of core */
  date: string;
  inputTokens: number;
  outputTokens: number;
  cachedInputTokens: number;
  totalTokens: number;
  requests: number;
}

export interface ModelUsageByProvider extends ModelUsageTotals {
  providerId: string;
  providerName: string;
  providerKind: ModelProviderKind;
  modelId: string;
}

export interface ModelUsageByProfile extends ModelUsageTotals {
  profile: ModelProfileKey;
}

export interface ModelUsageSummary {
  range: ModelUsageRange;
  since: string;
  updatedAt: number;
  totals: ModelUsageTotals;
  daily: ModelUsageDailyPoint[];
  byProvider: ModelUsageByProvider[];
  byProfile: ModelUsageByProfile[];
}

export interface ProviderBalanceEntry {
  currency: string;
  totalBalance: string;
  grantedBalance?: string;
  toppedUpBalance?: string;
}

export type ProviderBalanceResult =
  | {
      status: "ok";
      isAvailable: boolean;
      balances: ProviderBalanceEntry[];
      updatedAt: number;
    }
  | {
      status: "unsupported" | "missing_key" | "unavailable";
      error?: string;
    };

export interface ModelProviderTestResult {
  ok: boolean;
  latencyMs?: number;
  modelId?: string;
  replyPreview?: string;
  error?: string;
}

export interface ModelOption {
  id: string;
  label?: string;
}

export interface ModelProviderModelsResult {
  models: ModelOption[];
  error?: string;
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

export type AgyAcpMode = "default" | "accept-edits" | "auto" | "plan";

export interface BotModelOverride {
  providerId: string;
  modelId: string;
  reasoningEffort?: ModelReasoningEffort;
}

export interface BotExecutorConfig {
  binaryPath?: string;
  model?: string;
  reasoningEffort?: string;
  mode?: AgyAcpMode;
  sandboxMode?: "read-only" | "workspace-write";
  extraArgs?: string[];
  modelOverride?: BotModelOverride | null;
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

export type MessageAttachmentKind = "image" | "file";

export interface MessageAttachment {
  id: string;
  name: string;
  mediaType: string;
  size: number;
  kind: MessageAttachmentKind;
}

export interface SpaceMessage {
  id: string;
  spaceId: string;
  topicId: string | null;
  senderType: MessageSenderType;
  senderBotId: string | null;
  kind: MessageKind;
  content: string;
  attachments?: MessageAttachment[];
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
export type PendingExecutionStatus = "executing" | "succeeded" | "failed";

export interface PendingExecutionResult {
  status: PendingExecutionStatus;
  ok?: boolean;
  output?: unknown;
  error?: string;
  updatedAt?: string;
}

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
  executionResult?: PendingExecutionResult | null;
  createdAt: string;
}

export interface MessageSummary {
  id: string;
  spaceId: string;
  topicIds: string[];
  firstMessageId: string;
  lastMessageId: string;
  summaryText: string;
  keyDecisions: string[];
  relatedTaskIds: string[];
  createdAt: string;
}

export type TaskStepType =
  | "thought"
  | "tool_call"
  | "tool_result"
  | "steer"
  | "artifact";

export interface TaskStep {
  id: string;
  taskId: string;
  seq: number;
  stepType: TaskStepType;
  payload: Record<string, unknown>;
  createdAt: string;
}

export interface SpaceScope {
  id: string;
  spaceId: string;
  accountId: string;
  connectorId: string;
  topicId: string | null;
  scopeExternalId: string;
  scopeName: string;
  scopeType: string;
  enabled: boolean;
  urgentKeywords?: string[];
  urgentAuthors?: string[];
}

export interface SpaceArtifact {
  id: string;
  spaceId: string;
  topicId: string | null;
  taskId: string | null;
  kind: "markdown" | "git_diff" | "file";
  title: string;
  filePath: string;
  meta: Record<string, unknown>;
  createdAt: string;
}

export interface ExecutorOptionItem {
  id: string;
  name: string;
  description?: string;
}

export interface CodingExecutorStatus {
  kind: CodingExecutorKind;
  available: boolean;
  authenticated?: boolean;
  version?: string;
  binaryPath?: string;
  reason?: string;
  ghCliAvailable?: boolean;
  availableModels?: ExecutorOptionItem[];
  availableModes?: ExecutorOptionItem[];
  availableThoughtLevels?: ExecutorOptionItem[];
}

export interface ConnectorAccountView {
  id: string;
  connectorId: string;
  displayName: string;
  authState: "connected" | "reauth_required" | "error";
  meta: Record<string, unknown>;
  updatedAt: string;
}

export interface ExternalEventRecord {
  id: string;
  accountId: string;
  spaceId: string;
  scopeId: string;
  topicId: string | null;
  connectorId: string;
  externalId: string;
  eventType: string;
  author: string;
  title: string | null;
  body: string;
  rawUrl: string | null;
  occurredAt: string;
  ingestedAt: string;
  isUrgent: boolean;
  digestedAt: string | null;
}

export interface SpaceScheduleRecord {
  id: string;
  spaceId: string;
  name: string;
  cronExpr: string;
  timezone: string;
  kind: "digest" | "custom_prompt";
  promptTemplate: string;
  enabled: boolean;
  lastRunAt: string | null;
  nextRunAt: string | null;
}

export interface SpaceSnapshot {
  space: Space;
  topics: SpaceTopic[];
  bots: Bot[];
  scopes: SpaceScope[];
  messages: SpaceMessage[];
  summaries: MessageSummary[];
  tasks: Task[];
  pendingItems: PendingItem[];
  memories: SpaceMemory[];
  artifacts: SpaceArtifact[];
  events: ExternalEventRecord[];
  schedules: SpaceScheduleRecord[];
}
