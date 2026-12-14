import { MEMORY_LIMITS } from "@lila/protocol";
import type {
  Bot as CoreBot,
  BotExecutorConfig,
  BotExecutorKind,
  CodingExecutorStatus,
  ConnectorAccountsListResult,
  ConnectorAccountView,
  ConnectorScopesListResult,
  ExecutorStatusResult,
  ExternalEventRecord,
  MemoryCategory,
  MessageAttachment,
  MessageSummary as CoreMessageSummary,
  ModelProfileKey,
  ModelProviderKind,
  ModelProviderModelsResult,
  ModelProviderTestResult,
  ModelReasoningEffort,
  ModelSettingsSnapshot,
  PendingExecutionStatus,
  PendingItem as CorePendingItem,
  ScopeDescriptor,
  ServerEvent,
  Space as CoreSpace,
  SpaceArtifact as CoreSpaceArtifact,
  SpaceHistorySearchResult,
  SpaceMemory as CoreSpaceMemory,
  SpaceMessage as CoreSpaceMessage,
  SpaceScheduleRecord,
  SpaceScope as CoreSpaceScope,
  SpaceSnapshot,
  SpaceSyncNowResult,
  SpaceTopic as CoreSpaceTopic,
  Task as CoreTask,
  TaskInspectResult,
} from "@lila/protocol";
import { create } from "zustand";
export { formatQuotedMessageContent } from "./outbox";
import {
  formatQuotedMessageContent,
  readStoredDrafts,
  readStoredQuotes,
  persistDrafts,
  persistQuotes,
  loadQueue,
  pauseQueue,
  writeQueue,
  loadPreference,
  savePreference,
} from "./outbox";
import { toast } from "@/components/ui/toast";
import { coreClient, type CoreConnectionState } from "@/lib/core-client";
import {
  DEMO_ACCOUNTS,
  INITIAL_CONNECTORS,
  INITIAL_DRAWER_STEPS,
  INITIAL_SPACES,
  previewSpaces,
  MODEL_PROFILES,
} from "./demo-data";
import {
  buildPendingResolvePayload,
  connectorIdToIcon,
  mapCorePendingToUiPending,
  mergePendingDraft,
  resolveSuccessLabel,
} from "./pending-mapper";

export type ViewMode =
  | "chat"
  | "feed"
  | "memories"
  | "scopes"
  | "space-settings";

export type SpaceSettingsTab = "team" | "schedules" | "general";
export type AppSettingsTab = "accounts" | "tools" | "models" | "usage" | "appearance";
export type ThemeMode = "system" | "light" | "dark";
export type Tone = "success" | "warning" | "info" | "destructive" | "muted";
export type ChannelIcon = "whatsapp" | "github" | "asana" | "mail" | "folder" | "plug";
export type SpaceIconKind = "space" | "user";

export interface SpaceTopic {
  id: string;
  name: string;
  dot: Tone;
}

export interface SpaceScope {
  id: string;
  accountId?: string;
  connectorId?: string;
  scopeType?: string;
  topicId?: string | null;
  icon: ChannelIcon;
  name: string;
  detail: string;
  dot: Tone;
  enabled: boolean;
  urgentKeywords?: string[];
  urgentAuthors?: string[];
}

export interface SpaceEvent {
  accountId?: string;
  id: string;
  externalId?: string;
  connectorId?: string;
  scopeId?: string;
  eventType?: string;
  occurredAt?: string;
  source: string;
  icon: ChannelIcon;
  time: string;
  author: string;
  urgent: boolean;
  topicId?: string | null;
  topicName: string;
  title: string;
  body: string;
  rawUrl?: string | null;
  digested?: boolean;
}

export interface SpaceSchedule {
  kind?: SpaceScheduleRecord["kind"];
  id: string;
  name: string;
  cron: string;
  timezone?: string;
  nextRunAt?: string | null;
  lastRunAt?: string | null;
  desc: string;
  enabled: boolean;
}

export interface SpaceBot {
  id: string;
  name: string;
  role: string;
  roleKey?: string;
  modelProfile?: ModelProfileKey;
  executorKind?: BotExecutorKind;
  executorConfig?: BotExecutorConfig | null;
  status: string;
  tone: Tone;
  busy: boolean;
  isLead?: boolean;
  avatar: string;
  taskId?: string;
  taskTitle?: string;
  taskDesc?: string;
  taskStartedAt?: string;
  progress: number | null;
}

export interface ComposerQuote {
  label: string;
  snippet: string;
  fullText?: string;
  sourceId?: string;
  sourceKind?: "message" | "event" | "memory";
}

export interface ComposerAttachment {
  localId: string;
  attachmentId?: string;
  name: string;
  mediaType: string;
  size: number;
  kind: "image" | "file";
  previewUrl?: string;
  status: "waiting" | "uploading" | "ready" | "error";
  error?: string;
  file?: File;
}

export interface QueuedMessageItem {
  clientMessageId?: string;
  id: string;
  text: string;
  quote?: ComposerQuote | null;
  attachments?: MessageAttachment[];
  topicId: string | null;
  topicName?: string;
  createdAt: string;
  parked?: boolean;
  paused?: boolean;
  uncertain?: boolean;
  sending?: boolean;
  error?: string;
}

export interface InspectedMessageState {
  spaceId: string;
  messageId: string;
  loading: boolean;
  error?: string;
  message?: CoreSpaceMessage;
  before: CoreSpaceMessage[];
  after: CoreSpaceMessage[];
}

export interface PendingPreviewField {
  label: string;
  value: string;
  editable?: boolean;
  fieldKey?: string;
}

export interface SpaceArtifact {
  id: string;
  topic: string;
  taskId?: string | null;
  title: string;
  meta?: string;
  diffAdd?: number;
  diffDel?: number;
  diffText?: string;
  action: "sheet" | `jump:${string}`;
}

export interface DigestSource {
  icon: ChannelIcon;
  label: string;
  count: number;
}

export interface DigestItem {
  icon: ChannelIcon;
  label: string;
  urgent?: boolean;
  lead?: string;
  code?: string;
  text: string;
  afterCode?: string;
  rawUrl?: string;
}

export interface DigestSection {
  topic: string;
  topicName: string;
  items: DigestItem[];
}

export type ThreadMessage = { createdAt?: string } & (
  | {
      id: string;
      topic: string;
      kind: "digest";
      author: string;
      tag: string;
      time: string;
      summary?: string;
      sources: DigestSource[];
      sections: DigestSection[];
      archivedCount: number;
      totalCount?: number;
    }
  | {
      id: string;
      topic: string;
      kind: "user";
      time: string;
      content: string;
      attachments?: MessageAttachment[];
    }
  | {
      id: string;
      topic: string;
      kind: "lead";
      author: string;
      tag: string;
      time: string;
      content?: string;
      paragraphs: string[];
      streaming?: boolean;
      aborted?: boolean;
      error?: string;
      errorCode?: string;
      modelLabel?: string;
      trace?: {
        taskId?: string;
        bot: string;
        title: string;
        desc: string;
        tone: Tone;
      };
      memoryNote?: {
        memoryId: string;
        text: string;
      };
    }
  | {
      id: string;
      topic: string;
      kind: "approval";
      pendingId: string;
    }
);

export interface PendingItem {
  id: string;
  topic: string;
  taskId?: string | null;
  kind: "message" | "pr" | "command" | "question";
  icon: ChannelIcon;
  channel: string;
  title: string;
  shortTitle: string;
  shortMeta: string;
  target: string;
  branch?: string;
  baseBranch?: string;
  prTitle?: string;
  command?: string;
  options?: string[];
  draft: string;
  fields?: PendingPreviewField[];
  edited?: boolean;
  fieldEdits?: Record<string, string>;
  actionName?: string;
  confirmLabel?: string;
  diffFile?: string;
  diffAdd?: number;
  diffDel?: number;
  diffTests?: string;
  warning: string;
  status: "pending" | "approved" | "rejected";
  executionTime?: string;
  executionStatus?: PendingExecutionStatus;
  executionOutput?: unknown;
  executionError?: string;
  receiptUrl?: string;
  receiptLabel?: string;
  hasDiff?: boolean;
  connectorId?: string;
  accountId?: string;
  accountDisplayName?: string;
  workspaceDir?: string;
  createdAt?: string;
}

export interface SpaceMemory {
  id: string;
  topic: string;
  category?: MemoryCategory;
  catLabel: string;
  tone: "info" | "muted";
  title: string;
  content: string;
  pinned: boolean;
  sourceMessageId?: string | null;
  updatedBy?: "ai" | "user";
  updatedAt?: string;
}

export interface WorkspaceSpace {
  id: string;
  name: string;
  icon: SpaceIconKind;
  description: string;
  hydrated?: boolean;
  lastSyncedAt?: string;
  syncErrors?: string[];
  summaryCount?: number;
  summaries?: CoreMessageSummary[];
  tasks?: CoreTask[];
  topics: SpaceTopic[];
  scopes: SpaceScope[];
  events: SpaceEvent[];
  schedules: SpaceSchedule[];
  bots: SpaceBot[];
  artifacts: SpaceArtifact[];
  messages: ThreadMessage[];
  pendingItems: PendingItem[];
  memories: SpaceMemory[];
}

export interface DrawerStep {
  done: boolean;
  text: string;
}

export interface GlobalConnector {
  id: string;
  name: string;
  icon: ChannelIcon;
  tone: "success" | "info" | "muted";
  statusLabel: string;
  mode: string;
  scopes: string;
}

export interface ModelProfile {
  label: string;
  model: string;
  desc: string;
}

export type ActiveDialog = null | "cmd" | "add-bot" | "new-space" | "qr";

const PROFILE_META: Record<
  ModelProfileKey,
  { label: string; desc: string }
> = {
  lead: {
    label: "Lila 主对话",
    desc: "日常对话、轻查询直办与任务调度",
  },
  worker_reasoning: {
    label: "深度分析（Reasoning）",
    desc: "跨项目排期分析与复杂文档梳理",
  },
  worker_coding: {
    label: "工程师（Coding）",
    desc: "本地仓库排查、编辑与沙箱测试",
  },
  utility: {
    label: "后台归档（Utility）",
    desc: "滚动摘要压缩与定时早报初筛",
  },
};

function formatClockTime(iso: string, includeDate = true): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "刚刚";
  const now = new Date();
  const hh = String(date.getHours()).padStart(2, "0");
  const mm = String(date.getMinutes()).padStart(2, "0");
  const sameDay =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate();
  if (sameDay || !includeDate) return `${hh}:${mm}`;
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${month}-${day} ${hh}:${mm}`;
}

function splitParagraphs(content: string): string[] {
  if (!content) return [];
  return content.split(/\n{2,}/);
}

const MEMORY_CATEGORY_LABELS: Record<MemoryCategory, string> = {
  fact: "事实",
  decision: "关键决策",
  contact: "联系人",
  preference: "偏好",
  rule: "规则",
};

function mapCoreMemoryToSpaceMemory(m: CoreSpaceMemory): SpaceMemory {
  return {
    id: m.id,
    topic: m.topicId ?? "all",
    category: m.category,
    catLabel: MEMORY_CATEGORY_LABELS[m.category] ?? m.category,
    tone: m.pinned || m.category === "decision" ? "info" : "muted",
    title: m.title,
    content: m.content,
    pinned: m.pinned,
    sourceMessageId: m.sourceMessageId,
    updatedBy: m.updatedBy,
    updatedAt: m.updatedAt,
  };
}

function mapCoreTopicToSpaceTopic(t: CoreSpaceTopic): SpaceTopic {
  return {
    id: t.id,
    name: t.name,
    dot:
      t.color === "#f59e0b"
        ? "warning"
        : t.color === "#10b981"
          ? "success"
          : t.color === "#ef4444"
            ? "destructive"
            : "info",
  };
}

const EXECUTOR_LABELS: Record<BotExecutorKind, string> = {
  builtin: "Lila 内置模型",
  pi_coding: "Lila 内置编码",
  agy_acp: "Antigravity (agy)",
  codex_app_server: "Codex CLI",
};

function mapCoreScopeToSpaceScope(sc: CoreSpaceScope): SpaceScope {
  const icon: ChannelIcon =
    sc.connectorId === "local-workspace"
      ? "folder"
      : sc.connectorId === "github"
        ? "github"
        : sc.connectorId === "whatsapp"
          ? "whatsapp"
          : sc.connectorId === "asana"
            ? "asana"
            : sc.connectorId === "email"
              ? "mail"
              : "plug";
  return {
    id: sc.id,
    accountId: sc.accountId,
    connectorId: sc.connectorId,
    scopeType: sc.scopeType,
    topicId: sc.topicId,
    icon,
    name:
      sc.connectorId === "local-workspace"
        ? `本地工作区 · ${sc.scopeName}`
        : sc.scopeName,
    detail: sc.scopeExternalId,
    dot: sc.enabled ? "success" : "muted",
    enabled: sc.enabled,
    urgentKeywords: sc.urgentKeywords,
    urgentAuthors: sc.urgentAuthors,
  };
}

function mapCoreArtifactToSpaceArtifact(art: CoreSpaceArtifact): SpaceArtifact {
  const diffAdd =
    typeof art.meta.diffAdd === "number" ? art.meta.diffAdd : undefined;
  const diffDel =
    typeof art.meta.diffDel === "number" ? art.meta.diffDel : undefined;
  const diffText =
    typeof art.meta.diffText === "string" ? art.meta.diffText : undefined;
  return {
    id: art.id,
    topic: art.topicId ?? "all",
    taskId: art.taskId,
    title: art.title,
    meta: formatClockTime(art.createdAt),
    diffAdd,
    diffDel,
    diffText,
    action: "sheet",
  };
}

function connectorIdToLabel(connectorId: string): string {
  if (connectorId === "github") return "GitHub";
  if (connectorId === "asana") return "Asana";
  if (connectorId === "email") return "Email";
  if (connectorId === "whatsapp") return "WhatsApp";
  if (connectorId === "local-workspace") return "本地工作区";
  return connectorId;
}

function mapCoreEventToSpaceEvent(
  ev: ExternalEventRecord,
  topicNameById: Map<string, string>,
): SpaceEvent {
  return {
    id: ev.id,
    externalId: ev.externalId,
    accountId: ev.accountId,
    connectorId: ev.connectorId,
    scopeId: ev.scopeId,
    eventType: ev.eventType,
    occurredAt: ev.occurredAt,
    source: connectorIdToLabel(ev.connectorId),
    icon: connectorIdToIcon(ev.connectorId),
    time: formatClockTime(ev.occurredAt),
    author: ev.author,
    urgent: ev.isUrgent,
    topicId: ev.topicId,
    topicName:
      (ev.topicId ? topicNameById.get(ev.topicId) : null) ?? "日常通用",
    title: ev.title ?? ev.body.slice(0, 60),
    body: ev.body,
    rawUrl: ev.rawUrl,
    digested: Boolean(ev.digestedAt),
  };
}

function mapCoreScheduleToSpaceSchedule(sc: SpaceScheduleRecord): SpaceSchedule {
  return {
    id: sc.id,
    name: sc.name,
    cron: sc.cronExpr,
    kind: sc.kind,
    timezone: sc.timezone,
    nextRunAt: sc.nextRunAt,
    lastRunAt: sc.lastRunAt,
    desc: sc.promptTemplate,
    enabled: sc.enabled,
  };
}

function mapCoreMessageToThread(
  msg: CoreSpaceMessage,
  bots: CoreBot[],
): ThreadMessage {
  const topic = msg.topicId ?? "all";
  const time = formatClockTime(msg.createdAt, false);
  const meta = msg.meta ?? {};

  if (msg.kind === "digest" && Array.isArray(meta.sections)) {
    const bot = bots.find((b) => b.id === msg.senderBotId);
    return {
      id: msg.id,
      createdAt: msg.createdAt,
      topic: "all",
      kind: "digest",
      author: bot?.name ?? "Lila",
      tag: typeof meta.tag === "string" ? meta.tag : "定时简报",
      time,
      summary: msg.content?.trim() || undefined,
      sources: Array.isArray(meta.sources)
        ? (meta.sources as DigestSource[])
        : [],
      sections: meta.sections as DigestSection[],
      archivedCount:
        typeof meta.archivedCount === "number" ? meta.archivedCount : 0,
      totalCount:
        typeof meta.totalCount === "number" ? meta.totalCount : undefined,
    };
  }

  if (msg.kind === "pending_notice" && typeof meta.pendingId === "string") {
    return {
      id: msg.id,
      createdAt: msg.createdAt,
      topic,
      kind: "approval",
      pendingId: meta.pendingId,
    };
  }

  if (msg.senderType === "user") {
    const rawAttachments = Array.isArray(msg.attachments)
      ? msg.attachments
      : Array.isArray(meta.attachments)
        ? (meta.attachments as MessageAttachment[])
        : undefined;
    const attachments =
      rawAttachments && rawAttachments.length > 0 ? rawAttachments : undefined;
    return {
      id: msg.id,
      createdAt: msg.createdAt,
      topic,
      kind: "user",
      time,
      content: msg.content,
      ...(attachments ? { attachments } : {}),
    };
  }

  const bot = bots.find((b) => b.id === msg.senderBotId);
  const isStreaming = meta.streaming === true;
  const errorText = typeof meta.error === "string" ? meta.error : undefined;
  const errorCode =
    typeof meta.errorCode === "string" ? meta.errorCode : undefined;
  const modelId = typeof meta.modelId === "string" ? meta.modelId : undefined;
  const providerName =
    typeof meta.providerName === "string" ? meta.providerName : undefined;
  const modelLabel =
    providerName && modelId
      ? `${providerName} · ${modelId}`
      : modelId ?? undefined;
  const rawMemoryNote = meta.memoryNote;
  const memoryNote =
    rawMemoryNote &&
    typeof rawMemoryNote === "object" &&
    "memoryId" in rawMemoryNote &&
    "text" in rawMemoryNote &&
    typeof rawMemoryNote.memoryId === "string" &&
    typeof rawMemoryNote.text === "string"
      ? { memoryId: rawMemoryNote.memoryId, text: rawMemoryNote.text }
      : undefined;

  const rawTrace = meta.trace;
  const trace =
    rawTrace &&
    typeof rawTrace === "object" &&
    "bot" in rawTrace &&
    "title" in rawTrace &&
    typeof rawTrace.bot === "string" &&
    typeof rawTrace.title === "string"
      ? {
          taskId:
            "taskId" in rawTrace && typeof rawTrace.taskId === "string"
              ? rawTrace.taskId
              : undefined,
          bot: rawTrace.bot,
          title: rawTrace.title,
          desc:
            "desc" in rawTrace && typeof rawTrace.desc === "string"
              ? rawTrace.desc
              : "点击查看后台执行轨迹",
          tone: "info" as Tone,
        }
      : msg.kind === "task_report" && typeof meta.taskId === "string"
        ? {
            taskId: meta.taskId,
            bot: typeof meta.botName === "string" ? meta.botName : "成员",
            title: "查看任务轨迹与代码变更",
            desc: meta.failed ? "任务执行失败" : "任务已完成",
            tone: (meta.failed ? "destructive" : "success") as Tone,
          }
        : undefined;

  const isAborted = meta.aborted === true;

  return {
    id: msg.id,
    createdAt: msg.createdAt,
    topic,
    kind: "lead",
    author: bot?.name ?? "Lila",
    tag: errorText
      ? "调用失败"
      : isAborted
        ? "已停止"
        : msg.kind === "task_report"
          ? "任务汇报"
          : isStreaming
            ? "生成中"
            : "回复",
    time,
    content: msg.content,
    paragraphs: splitParagraphs(msg.content),
    streaming: isStreaming,
    aborted: isAborted,
    error: errorText,
    errorCode,
    modelLabel,
    trace,
    memoryNote,
  };
}

function mapCoreBotToSpaceBot(
  bot: CoreBot,
  modelSettings: ModelSettingsSnapshot | null,
  tasks: CoreTask[] = [],
): SpaceBot {
  const binding = modelSettings?.profiles.find(
    (p) => p.profile === bot.modelProfile,
  );
  const provider = modelSettings?.providers.find(
    (p) => p.id === binding?.providerId,
  );
  const modelHint = binding
    ? `${provider?.name ?? binding.providerId} · ${binding.modelId}`
    : bot.modelProfile;

  const latestTask = tasks.find((t) => t.botId === bot.id);
  const activeTask =
    tasks.find(
      (t) =>
        t.botId === bot.id &&
        (t.status === "running" ||
          t.status === "queued" ||
          t.status === "waiting_user" ||
          t.status === "interrupted"),
    ) ?? latestTask;

  const isBusy =
    bot.status === "busy" ||
    activeTask?.status === "running" ||
    activeTask?.status === "queued";

  const statusText =
    activeTask?.status === "waiting_user"
      ? "待拍板"
      : activeTask?.status === "interrupted"
        ? "已中断"
        : isBusy
          ? "执行中"
          : activeTask?.status === "completed"
            ? "已完成"
            : bot.isLead
              ? "在线"
              : "空闲";

  const tone: Tone =
    activeTask?.status === "waiting_user" || activeTask?.status === "interrupted"
      ? "warning"
      : isBusy
        ? "info"
        : activeTask?.status === "completed" || bot.isLead
          ? "success"
          : "muted";

  const overrideModel = bot.executorConfig?.modelOverride?.modelId;
  const effectiveModelHint = overrideModel || modelHint;

  return {
    id: bot.id,
    name: bot.name,
    role: bot.isLead
      ? `总管 · ${effectiveModelHint}`
      : bot.executorKind === "agy_acp"
        ? bot.executorConfig?.model
          ? `Antigravity · ${bot.executorConfig.model}`
          : "外部 Agent · Antigravity"
        : bot.executorKind === "codex_app_server"
          ? bot.executorConfig?.model
            ? `Codex CLI · ${bot.executorConfig.model}`
            : "外部 Agent · Codex CLI"
          : bot.executorKind === "pi_coding"
            ? `内置编码 · ${effectiveModelHint}`
            : `${bot.roleKey} · ${effectiveModelHint}`,
    roleKey: bot.roleKey,
    modelProfile: bot.modelProfile,
    executorKind: bot.executorKind,
    executorConfig: bot.executorConfig ?? null,
    status: statusText,
    tone,
    busy: isBusy,
    isLead: bot.isLead,
    avatar: bot.name.slice(0, 1).toUpperCase() || "L",
    taskId: activeTask?.id,
    taskTitle: activeTask?.title,
    taskDesc: activeTask?.progressText ?? undefined,
    taskStartedAt: activeTask?.createdAt,
    progress: isBusy ? null : activeTask?.status === "completed" ? 100 : null,
  };
}

function createSkeletonSpace(coreSpace: CoreSpace): WorkspaceSpace {
  return {
    id: coreSpace.id,
    name: coreSpace.name,
    icon: coreSpace.templateId === "personal" ? "user" : "space",
    description: coreSpace.description ?? "",
    hydrated: false,
    summaryCount: 0,
    topics: [{ id: "all", name: "全部主题", dot: "muted" }],
    scopes: [],
    events: [],
    schedules: [],
    bots: [
      {
        id: `lead-${coreSpace.id}`,
        name: "Lila",
        role: "主助手",
        status: "在线",
        tone: "success",
        busy: false,
        isLead: true,
        avatar: "L",
        progress: null,
      },
    ],
    artifacts: [],
    messages: [],
    pendingItems: [],
    memories: [],
  };
}

function mapSnapshotToWorkspaceSpace(
  snapshot: SpaceSnapshot,
  modelSettings: ModelSettingsSnapshot | null,
  previous?: WorkspaceSpace,
): WorkspaceSpace {
  const topics: SpaceTopic[] = [
    { id: "all", name: "全部主题", dot: "muted" },
    ...snapshot.topics.map(mapCoreTopicToSpaceTopic),
  ];

  const bots: SpaceBot[] = snapshot.bots.map((b) =>
    mapCoreBotToSpaceBot(b, modelSettings, snapshot.tasks),
  );

  const scopes: SpaceScope[] = (snapshot.scopes ?? []).map(
    mapCoreScopeToSpaceScope,
  );

  const artifacts: SpaceArtifact[] = (snapshot.artifacts ?? []).map(
    mapCoreArtifactToSpaceArtifact,
  );

  const edits = new Map(previous?.pendingItems.filter((p) => p.edited).map((p) => [p.id, p]));
  const pendingItems = snapshot.pendingItems.map((item) =>
    mergePendingDraft(mapCorePendingToUiPending(item), edits.get(item.id)),
  );

  const messages: ThreadMessage[] = snapshot.messages.map((m) =>
    mapCoreMessageToThread(m, snapshot.bots),
  );

  const memories: SpaceMemory[] = snapshot.memories.map(
    mapCoreMemoryToSpaceMemory,
  );

  const topicNameById = new Map(snapshot.topics.map((t) => [t.id, t.name]));
  const events: SpaceEvent[] = (snapshot.events ?? []).map((ev) =>
    mapCoreEventToSpaceEvent(ev, topicNameById),
  );
  const schedules: SpaceSchedule[] = (snapshot.schedules ?? []).map(
    mapCoreScheduleToSpaceSchedule,
  );

  return {
    id: snapshot.space.id,
    name: snapshot.space.name,
    icon: snapshot.space.templateId === "personal" ? "user" : "space",
    description: snapshot.space.description ?? "",
    hydrated: true,
    lastSyncedAt: previous?.lastSyncedAt,
    syncErrors: previous?.syncErrors,

    summaryCount: snapshot.summaries?.length ?? 0,
    summaries: snapshot.summaries ?? [],
    tasks: snapshot.tasks ?? [],
    topics,
    scopes,
    events,
    schedules,
    bots:
      bots.length > 0
        ? bots
        : [
            {
              id: `lead-${snapshot.space.id}`,
              name: "Lila",
              role: "主助手",
              status: "在线",
              tone: "success",
              busy: false,
              isLead: true,
              avatar: "L",
              progress: null,
            },
          ],
    artifacts,
    messages,
    pendingItems,
    memories,
  };
}

function deriveModelProfiles(settings: ModelSettingsSnapshot): ModelProfile[] {
  return settings.profiles.map((binding) => {
    const meta = PROFILE_META[binding.profile];
    const provider = settings.providers.find((p) => p.id === binding.providerId);
    return {
      label: meta.label,
      model: provider ? `${provider.name} (${binding.modelId})` : binding.modelId,
      desc: meta.desc,
    };
  });
}

const THEME_STORAGE_KEY = "lila:theme-mode";
export const PANE = { min: 228, max: 360, default: 256 } as const;
const RIGHT_PANE_WIDTH_KEY = "lila:right-pane-width";
const INITIAL_DRAFTS = readStoredDrafts();
const INITIAL_QUOTES = readStoredQuotes();

function readInitialRightPaneWidth(): number {
  if (typeof window === "undefined") return PANE.default;
  try {
    const raw = window.localStorage.getItem(RIGHT_PANE_WIDTH_KEY);
    const parsed = raw ? Number(raw) : NaN;
    if (Number.isFinite(parsed)) {
      return Math.min(PANE.max, Math.max(PANE.min, Math.round(parsed)));
    }
  } catch {
    // ignore
  }
  return PANE.default;
}

const INITIAL_RIGHT_PANE_WIDTH = readInitialRightPaneWidth();
let highlightClearTimer: number | null = null;

function readInitialThemeMode(): ThemeMode {
  if (typeof window === "undefined") return "system";
  try {
    const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (saved === "light" || saved === "dark" || saved === "system") {
      return saved;
    }
  } catch {
    // ignore storage errors
  }
  return "system";
}

function resolveDark(mode: ThemeMode): boolean {
  if (mode === "dark") return true;
  if (mode === "light") return false;
  if (typeof window !== "undefined" && window.matchMedia) {
    return window.matchMedia("(prefers-color-scheme: dark)").matches;
  }
  return false;
}

function applyThemeToDom(mode: ThemeMode): boolean {
  const isDark = resolveDark(mode);
  if (typeof document !== "undefined") {
    document.documentElement.classList.toggle("dark", isDark);
  }
  if (typeof window !== "undefined") {
    window.lila?.setThemeSource?.(mode);
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, mode);
    } catch {
      // ignore storage errors
    }
  }
  return isDark;
}

function syncDesktopBadge(spaces: WorkspaceSpace[]): void {
  if (typeof window === "undefined") return;
  const totalPending = spaces.reduce(
    (sum, sp) =>
      sum + sp.pendingItems.filter((p) => p.status === "pending").length,
    0,
  );
  window.lila?.setBadgeCount?.(totalPending);
}

const INITIAL_THEME_MODE = readInitialThemeMode();
const INITIAL_DARK = applyThemeToDom(INITIAL_THEME_MODE);

export interface WorkspaceStore {
  themeMode: ThemeMode;
  dark: boolean;
  view: ViewMode;
  spaceSettingsTab: SpaceSettingsTab;
  appSettingsOpen: boolean;
  appSettingsTab: AppSettingsTab;
  scopeTarget?: { spaceId: string; accountId: string; connectorId: string };
  feedFilter: string;
  eventTargetId?: string;
  returnToFeed?: string;
  returnToFeedContext?: {
    spaceId: string;
    label?: string;
    actionHint?: string;
  };
  coreReconnectNonce: number;
  activeSpaceId: string;
  activeTopic: string;
  leftClosed: boolean;
  compactLayout: boolean;
  statusOpen: boolean;
  rightClosed: boolean;
  rightClosedUserOverride: boolean;
  rightPaneWidth: number;
  lastViewBySpace: Partial<Record<string, ViewMode>>;
  lastTopicBySpace: Partial<Record<string, string>>;
  lastFeedFilterBySpace: Partial<Record<string, string>>;
  highlightedElementId: string | null;
  detachedReceiptId?: string;
  inspectedMessage: InspectedMessageState | null;
  sheetOpen: boolean;
  loadingTaskDetail: boolean;
  taskDetailError: string | null;
  activeDialog: ActiveDialog;
  searchTrigger: HTMLElement | null;
  draftsBySpace: Partial<Record<string, string>>;
  draftTopics: Partial<Record<string, string>>;
  setDraftTopic: (topic: string) => void;
  quoteBySpace: Partial<Record<string, ComposerQuote | null>>;
  attachmentsBySpace: Partial<Record<string, ComposerAttachment[]>>;
  queuedMessagesBySpace: Partial<Record<string, QueuedMessageItem[]>>;
  sendingBySpace: Partial<Record<string, boolean>>;
  resolvingPendingIds: Partial<Record<string, boolean>>;
  memoryEditors?: Record<
    string,
    { draftMemory: WorkspaceStore["draftMemory"]; editingMemoryId: string | null }
  >;
  draftMemory: { topicId: string | null } | null;
  composerFocusNonce: number;
  editingMemoryId: string | null;
  memorySearch: string;
  coreStatus: CoreConnectionState;
  coreUrl: string;
  coreSynced: boolean;
  hasHydratedOnce: boolean;
  lastCoreSyncAt: string | null;
  spaces: WorkspaceSpace[];
  drawerSteps: DrawerStep[];
  connectors: GlobalConnector[];
  modelProfiles: ModelProfile[];
  modelSettings: ModelSettingsSnapshot | null;
  leadVerification: "verified" | "untested" | "failed" | null;
  executorStatuses: CodingExecutorStatus[];
  connectorAccounts: ConnectorAccountView[];
  whatsappAuth: {
    accountId: string | null;
    status:
      | "idle"
      | "connecting"
      | "qr"
      | "connected"
      | "reconnecting"
      | "reauth_required"
      | "error";
    qrDataUrl: string | null;
    message: string;
    displayName?: string;
  };
  connectorAuthProgress: {
    connectorId: string;
    eventType: "status" | "oauth_url" | "device_code" | "error";
    message: string;
    url?: string;
    userCode?: string;
    redirectUri?: string;
  } | null;
  remoteScopesCacheByAccount: Record<
    string,
    { scopes: ScopeDescriptor[]; fetchedAt: number }
  >;
  activeTaskId: string | null;
  activeTaskDetail: TaskInspectResult | null;

  setDark: (dark?: boolean) => void;
  setThemeMode: (mode: ThemeMode) => void;
  syncSystemTheme: (prefersDark: boolean) => void;
  setView: (view: ViewMode) => void;
  setSpaceSettingsTab: (tab: SpaceSettingsTab) => void;
  setAppSettingsOpen: (open: boolean) => void;
  setAppSettingsTab: (tab: AppSettingsTab) => void;
  setFeedFilter: (src: string) => void;
  setActiveSpace: (id: string) => void;
  setActiveTopic: (topicId: string) => void;
  toggleLeft: () => void;
  toggleRight: () => void;
  setRightPaneWidth: (width: number) => void;
  jumpToElement: (
    elementId: string,
    options?: { spaceId?: string; clearTopic?: boolean },
  ) => void;
  openSourceMessage: (
    messageId: string,
    options?: { spaceId?: string },
  ) => Promise<void>;
  closeInspectedMessage: () => void;
  queueMessage: (text: string, park?: boolean) => void;
  addComposerFiles: (files: File[]) => void;
  removeComposerAttachment: (localId: string) => void;
  retryComposerAttachment: (localId: string, spaceId?: string) => void;
  removeQueuedMessage: (id: string) => void;
  clearQueuedMessage: () => void;
  popQueuedMessageToDraft: (id?: string) => void;
  checkQueuedMessage: (id: string) => Promise<boolean>;
  retryQueuedMessage: (id: string, spaceId?: string) => void;
  setSheetOpen: (open: boolean) => void;
  openTaskSheet: (taskId?: string | null) => void;
  cancelActiveTask: () => void;
  resumeActiveTask: () => Promise<void>;
  refreshExecutorStatuses: () => Promise<void>;
  startConnectorAuth: (input: {
    connectorId: string;
    displayName?: string;
    params: Record<string, unknown>;
  }) => Promise<ConnectorAccountView | null>;
  autoBindDefaultScopes: (account: ConnectorAccountView) => Promise<number>;
  quickSetupModelProvider: (input: {
    kind: ModelProviderKind;
    name: string;
    baseUrl?: string;
    apiKey: string;
    modelId: string;
    skipTest?: boolean;
  }) => Promise<{
    ok: boolean;
    tested?: boolean;
    failedProfiles?: ModelProfileKey[];
    error?: string;
  }>;
  cancelConnectorAuth: (connectorId?: string) => Promise<void>;
  clearConnectorAuthProgress: () => void;
  connectWhatsApp: (resetAuth?: boolean) => Promise<void>;
  disconnectWhatsApp: (accountId: string, logout?: boolean) => Promise<void>;
  deleteConnectorAccount: (accountId: string) => Promise<void>;
  setWhatsAppContactAlias: (contactId: string, displayName: string) => Promise<boolean>;
  listConnectorAccountScopes: (
    accountId: string,
    options?: { force?: boolean },
  ) => Promise<ScopeDescriptor[]>;
  bindExternalScope: (input: {
    accountId: string;
    scopeExternalId: string;
    scopeName: string;
    scopeType: string;
    topicId?: string | null;
    urgentKeywords?: string[];
    urgentAuthors?: string[];
    silent?: boolean;
  }) => Promise<boolean>;
  syncActiveSpaceNow: (options?: {
    silent?: boolean;
  }) => Promise<SpaceSyncNowResult | null>;
  upsertSchedule: (input: {
    id?: string;
    timezone?: string;
    name: string;
    cronExpr: string;
    promptTemplate?: string;
  }) => Promise<boolean>;
  deleteSchedule: (scheduleId: string) => void;
  runScheduleNow: (scheduleId?: string) => Promise<void>;
  bindLocalWorkspace: (directoryPath: string, topicId?: string | null) => Promise<boolean>;
  removeScope: (scopeId: string) => void;
  updateBotExecutor: (
    botId: string,
    executorKind: BotExecutorKind,
    executorConfig?: BotExecutorConfig | null,
  ) => void;
  setActiveDialog: (dialog: ActiveDialog) => void;
  setComposerText: (text: string) => void;
  setComposerQuote: (
    quote: ComposerQuote | null,
    options?: { returnContext?: { label?: string; actionHint?: string } },
  ) => void;
  clearComposerQuote: () => void;
  fillComposer: (
    text: string,
    options?: {
      mode?: "append" | "replace";
      returnContext?: { label?: string; actionHint?: string };
    },
  ) => void;
  focusComposer: () => void;
  requestCoreReconnect: () => void;
  mentionMember: (name: string) => void;
  setEditingMemoryId: (id: string | null) => void;
  setMemorySearch: (q: string) => void;
  setCoreStatus: (status: CoreConnectionState) => void;
  setCoreUrl: (url: string) => void;
  bootstrapFromCore: () => Promise<boolean>;
  openSpaceFromCore: (spaceId: string) => Promise<void>;
  handleCoreEvent: (event: ServerEvent) => void;
  loginChatGpt: (signal: AbortSignal, providerId?: string) => Promise<string>;
  logoutChatGpt: (providerId: string) => Promise<void>;
  upsertModelProvider: (input: {
    id?: string;
    kind: ModelProviderKind;
    name: string;
    baseUrl?: string;
    apiKey?: string;
  }) => Promise<string | null>;
  deleteModelProvider: (providerId: string) => Promise<boolean>;
  testModelProvider: (input: {
    providerId?: string;
    kind?: ModelProviderKind;
    name?: string;
    baseUrl?: string;
    apiKey?: string;
    modelId?: string;
  }) => Promise<ModelProviderTestResult>;
  listModelProviderModels: (input: {
    providerId?: string;
    kind?: ModelProviderKind;
    baseUrl?: string;
    apiKey?: string;
  }) => Promise<ModelProviderModelsResult>;
  updateModelProfile: (input: {
    profile: ModelProfileKey;
    providerId: string;
    modelId: string;
    reasoningEffort?: ModelReasoningEffort | null;
  }) => Promise<boolean>;
  openSpaceSettings: (tab?: SpaceSettingsTab) => void;
  openAppSettings: (tab?: AppSettingsTab) => void;
  openMemoriesView: (editMemId?: string | null) => void;

  sendMessage: () => void;
  abortStreaming: () => void;
  retryMessage: (messageId: string) => void;
  updateMessageTopic: (messageId: string, topicId: string | null) => void;
  updatePendingDraft: (pid: string, draft: string) => void;
  updatePendingPrTitle: (pid: string, prTitle: string) => void;
  updatePendingField: (pid: string, fieldKey: string, value: string) => void;
  resolvePending: (
    pid: string,
    decision: "approved" | "rejected" | "answered",
    extra?: { answer?: string; note?: string },
  ) => void;
  addSteerStep: (text: string) => Promise<boolean>;
  toggleScope: (
    scopeId: string,
    options?: { silent?: boolean; enabled?: boolean },
  ) => void;
  updateSpaceScope: (
    scopeId: string,
    patch: { topicId?: string | null; urgentKeywords?: string[] },
  ) => Promise<boolean>;
  toggleSchedule: (schedId: string) => void;
  updateSpaceName: (name: string) => void;
  updateSpaceDescription: (description: string) => void;
  archiveSpace: (spaceId: string) => Promise<boolean>;
  addTopic: (name: string) => Promise<boolean>;
  archiveTopic: (topicId: string) => void;
  addBot: (tpl: {
    name: string;
    avatar: string;
    role: string;
    roleKey?: string;
    executorKind?: BotExecutorKind;
    executorConfig?: BotExecutorConfig | null;
    modelProfile?: ModelProfileKey;
  }) => void;
  removeBot: (botId: string) => void;
  createSpace: (templateName: string, templateId?: string) => void;
  addMemory: (topic?: string) => void;
  cancelDraftMemory: () => void;
  upsertMemory: (input: {
    id?: string;
    topicId?: string | null;
    category: MemoryCategory;
    title: string;
    content: string;
    pinned?: boolean;
  }, options?: { quick?: boolean }) => Promise<string | null>;
  saveMemory: (memId: string, content: string) => void;
  togglePinMemory: (memId: string) => void;
  deleteMemory: (memId: string) => void;
  searchSpaceHistory: (spaceId: string, query: string) => Promise<SpaceHistorySearchResult>;
}

function updateActiveSpace(
  spaces: WorkspaceSpace[],
  activeSpaceId: string,
  updater: (space: WorkspaceSpace) => WorkspaceSpace,
): WorkspaceSpace[] {
  return spaces.map((s) => (s.id === activeSpaceId ? updater(s) : s));
}

// A settings mutation returns a snapshot and then broadcasts it again.
function leadConfiguration(settings: ModelSettingsSnapshot | null) {
  const binding = settings?.profiles.find((p) => p.profile === "lead");
  const provider = settings?.providers.find((p) => p.id === binding?.providerId);
  return JSON.stringify([binding?.modelId, provider?.id, provider?.kind, provider?.baseUrl, provider?.hasSecret, provider?.secretSource]);
}

function applyModelSettings(state: WorkspaceStore, settings: ModelSettingsSnapshot) {
  return {
    modelSettings: settings,
    modelProfiles: deriveModelProfiles(settings),
    leadVerification: leadConfiguration(state.modelSettings) === leadConfiguration(settings)
      ? state.leadVerification : null,
  };
}

// Only the browser preview may simulate successful writes.
function parkRequest(
  s: WorkspaceStore,
  text: string,
  quote?: ComposerQuote,
  returnContext?: { label?: string; actionHint?: string },
): Partial<WorkspaceStore> {
  const spaceId = s.activeSpaceId;
  const topicId = s.activeTopic === "all" ? null : s.activeTopic;
  const parked: QueuedMessageItem = {
    id: crypto.randomUUID(),
    text,
    quote,
    topicId,
    topicName: s.spaces.find((sp) => sp.id === spaceId)?.topics.find((t) => t.id === topicId)?.name,
    createdAt: new Date().toISOString(),
    paused: true,
    parked: true,
  };
  return {
    view: "chat",
    appSettingsOpen: false,
    composerFocusNonce: s.composerFocusNonce + 1,
    returnToFeed: s.view === "feed" ? spaceId : s.returnToFeed,
    returnToFeedContext:
      s.view === "feed"
        ? { spaceId, ...returnContext }
        : s.returnToFeedContext,
    queuedMessagesBySpace: {
      ...s.queuedMessagesBySpace,
      [spaceId]: [...(s.queuedMessagesBySpace[spaceId] ?? []), parked],
    },
  };
}

const previewScene =
  import.meta.env.DEV && typeof window !== "undefined" && !window.lila
    ? new URLSearchParams(window.location.search).get("scene")
    : null;
export const offlinePreview = previewScene === "offline";

export function isDesktopOffline(s: Pick<WorkspaceStore, "coreStatus" | "coreSynced">) {
  return (
    offlinePreview ||
    (typeof window !== "undefined" &&
      Boolean(window.lila) &&
      (s.coreStatus !== "connected" || !s.coreSynced))
  );
}

function blockOfflineWrite(state: WorkspaceStore) {
  if (!isDesktopOffline(state)) return false;
  toast.add({ title: "尚未提交，请在重新连接后重试", type: "warning" });
  return true;
}

export const useWorkspaceStore = create<WorkspaceStore>((set, get) => ({
  themeMode: INITIAL_THEME_MODE,
  dark: INITIAL_DARK,
  view: "chat",
  spaceSettingsTab: "team",
  appSettingsOpen: false,
  appSettingsTab: "accounts",
  feedFilter: "all",
  activeSpaceId: "work",
  activeTopic: "all",
  leftClosed: false,
  compactLayout: false,
  statusOpen: false,
  rightClosed: loadPreference("right-closed", false),
  rightClosedUserOverride: loadPreference("right-closed", null) !== null,
  rightPaneWidth: INITIAL_RIGHT_PANE_WIDTH,
  lastViewBySpace: {},
  lastTopicBySpace: {},
  lastFeedFilterBySpace: {},
  highlightedElementId: null,
  inspectedMessage: null,
  sheetOpen: false,
  loadingTaskDetail: false,
  taskDetailError: null,
  activeDialog: null,
  searchTrigger: null,
  draftsBySpace: INITIAL_DRAFTS,
  draftTopics: loadPreference("draft-topics", {}),
  setDraftTopic: (topic) => set((s) => ({
    draftTopics: { ...s.draftTopics, [s.activeSpaceId]: topic },
  })),
  quoteBySpace: INITIAL_QUOTES,
  attachmentsBySpace: {},
  queuedMessagesBySpace: loadQueue(),
  sendingBySpace: {},
  resolvingPendingIds: {},
  draftMemory: null,
  composerFocusNonce: 0,
  editingMemoryId: null,
  memorySearch: "",
  coreStatus: typeof window !== "undefined" && window.lila ? "connecting" : "standalone",
  coreUrl: "ws://127.0.0.1:47890",
  coreReconnectNonce: 0,
  coreSynced: false,
  hasHydratedOnce: false,
  lastCoreSyncAt: null,
  spaces: previewScene ? previewSpaces(previewScene) : INITIAL_SPACES,
  drawerSteps: INITIAL_DRAWER_STEPS,
  connectors: INITIAL_CONNECTORS,
  modelProfiles: MODEL_PROFILES,
  modelSettings: null,
  leadVerification: null,
  executorStatuses: [],
  connectorAccounts:
    typeof window !== "undefined" && !window.lila && previewScene !== "empty"
      ? DEMO_ACCOUNTS.map((account) =>
          previewScene === "partial" && account.connectorId === "github"
            ? { ...account, authState: "reauth_required" as const }
            : account,
        )
      : [],
  whatsappAuth: {
    accountId: null,
    status: "idle",
    qrDataUrl: null,
    message: "",
  },
  connectorAuthProgress: null,
  remoteScopesCacheByAccount: {},
  activeTaskId: null,
  activeTaskDetail: null,

  setDark: (forceDark) =>
    set((state) => {
      const next = forceDark !== undefined ? forceDark : !state.dark;
      const mode: ThemeMode = next ? "dark" : "light";
      applyThemeToDom(mode);
      return { dark: next, themeMode: mode };
    }),

  setThemeMode: (mode) =>
    set(() => {
      const dark = applyThemeToDom(mode);
      return { themeMode: mode, dark };
    }),

  syncSystemTheme: (prefersDark) =>
    set((state) => {
      if (state.themeMode !== "system") return {};
      if (typeof document !== "undefined") {
        document.documentElement.classList.toggle("dark", prefersDark);
      }
      return { dark: prefersDark };
    }),

  setView: (view) =>
    set((s) => ({
      view,
      eventTargetId: undefined,
      returnToFeed: undefined,
      returnToFeedContext: undefined,
      appSettingsOpen: false,
      lastViewBySpace: { ...s.lastViewBySpace, [s.activeSpaceId]: view },
    })),
  setSpaceSettingsTab: (spaceSettingsTab) => set({ spaceSettingsTab }),
  setAppSettingsOpen: (appSettingsOpen) => set({ appSettingsOpen }),
  setAppSettingsTab: (appSettingsTab) => set({ appSettingsTab }),
  setFeedFilter: (feedFilter) =>
    set((s) => ({
      feedFilter,
      lastFeedFilterBySpace: {
        ...s.lastFeedFilterBySpace,
        [s.activeSpaceId]: feedFilter,
      },
    })),
  setActiveSpace: (activeSpaceId) => {
    const state = get();
    const sameSpace = state.activeSpaceId === activeSpaceId;
    const rememberedView = sameSpace
      ? state.appSettingsOpen
        ? state.view
        : "chat"
      : (state.lastViewBySpace[activeSpaceId] ?? "chat");
    const targetSpace = state.spaces.find((sp) => sp.id === activeSpaceId);
    const savedTopic = state.lastTopicBySpace[activeSpaceId] ?? "all";
    const validTopic =
      savedTopic === "all" ||
      targetSpace?.topics.some((t) => t.id === savedTopic)
        ? savedTopic
        : "all";
    const savedFeedFilter = state.lastFeedFilterBySpace[activeSpaceId] ?? "all";

    set((s) => ({
      activeSpaceId,
      statusOpen: false,
      detachedReceiptId: undefined,
      eventTargetId: undefined,
      returnToFeed: undefined,
      returnToFeedContext: undefined,
      activeTopic: sameSpace ? s.activeTopic : validTopic,
      view: rememberedView,
      appSettingsOpen: false,
      feedFilter: sameSpace ? s.feedFilter : savedFeedFilter,
      memoryEditors: {
        ...s.memoryEditors,
        [s.activeSpaceId]: { draftMemory: s.draftMemory, editingMemoryId: s.editingMemoryId },
      },
      draftMemory: sameSpace
        ? s.draftMemory
        : (s.memoryEditors?.[activeSpaceId]?.draftMemory ?? null),
      editingMemoryId: sameSpace
        ? s.editingMemoryId
        : (s.memoryEditors?.[activeSpaceId]?.editingMemoryId ?? null),
      memorySearch: "",
      activeDialog: null,
      sheetOpen: false,
      activeTaskId: null,
      activeTaskDetail: null,
      lastTopicBySpace: {
        ...s.lastTopicBySpace,
        [state.activeSpaceId]: state.activeTopic,
      },
      lastFeedFilterBySpace: {
        ...s.lastFeedFilterBySpace,
        [state.activeSpaceId]: state.feedFilter,
      },
    }));
    if (get().coreStatus === "connected") {
      void get().openSpaceFromCore(activeSpaceId);
    }
  },
  setActiveTopic: (activeTopic) =>
    set((s) => ({
      activeTopic,
      lastTopicBySpace: {
        ...s.lastTopicBySpace,
        [s.activeSpaceId]: activeTopic,
      },
    })),
  toggleLeft: () => set((s) => ({ leftClosed: !s.leftClosed })),
  toggleRight: () =>
    set((s) =>
      s.compactLayout
        ? { statusOpen: !s.statusOpen }
        : {
            rightClosed: !s.rightClosed,
            rightClosedUserOverride: true,
          },
    ),
  setRightPaneWidth: (width) => {
    const clamped = Math.min(PANE.max, Math.max(PANE.min, Math.round(width)));
    set({ rightPaneWidth: clamped });
    if (typeof window !== "undefined") {
      try {
        window.localStorage.setItem(RIGHT_PANE_WIDTH_KEY, String(clamped));
      } catch {
        // ignore
      }
    }
  },
  jumpToElement: (elementId, options) => {
    const state = get();
    const targetSpaceId = options?.spaceId ?? state.activeSpaceId;
    if (targetSpaceId !== state.activeSpaceId) {
      state.setActiveSpace(targetSpaceId);
    }
    set((s) => ({
      view: "chat",
      appSettingsOpen: false,
      statusOpen: false,
      detachedReceiptId: elementId.startsWith("card-") ? elementId.slice(5) : undefined,
      ...(options?.clearTopic
        ? {
            activeTopic: "all",
            lastTopicBySpace: { ...s.lastTopicBySpace, [targetSpaceId]: "all" },
          }
        : {}),
      lastViewBySpace: { ...s.lastViewBySpace, [targetSpaceId]: "chat" },
    }));

    const origin = document.activeElement;
    const scrollAndPulse = (attempt = 0) => {
      if (get().activeSpaceId !== targetSpaceId || get().view !== "chat") return;
      const el = document.getElementById(elementId);
      if (!el) {
        if (attempt < 25) window.setTimeout(() => scrollAndPulse(attempt + 1), 80);
        else toast.add({ title: "未找到对应内容，请刷新空间后再试", type: "warning" });
        return;
      }
      if (!el.closest("[data-thread-id]") || get().highlightedElementId === elementId) {
        el.scrollIntoView({ behavior: "instant", block: "center" });
      }
      if (elementId.startsWith("card-")) {
        el.focus({ preventScroll: true });
        if (origin instanceof HTMLElement && origin.isConnected && !el.contains(origin)) {
          const back = (e: KeyboardEvent) => {
            if (e.key === "Escape" && !e.isComposing && !e.defaultPrevented) {
              e.preventDefault();
              origin.focus();
            }
          };
          el.addEventListener("keydown", back);
          el.addEventListener("focusout", function leave(e) {
            if (!(e.relatedTarget instanceof Node && el.contains(e.relatedTarget))) {
              el.removeEventListener("keydown", back);
              el.removeEventListener("focusout", leave);
            }
          });
        }
      }
      set({ highlightedElementId: elementId });
      if (highlightClearTimer !== null) {
        window.clearTimeout(highlightClearTimer);
      }
      highlightClearTimer = window.setTimeout(() => {
        set((s) =>
          s.highlightedElementId === elementId
            ? { highlightedElementId: null }
            : {},
        );
      }, 1450);
    };

    window.setTimeout(scrollAndPulse, options?.clearTopic || state.view !== "chat" ? 90 : 16);
  },
  openSourceMessage: async (messageId, options) => {
    const state = get();
    const targetSpaceId = options?.spaceId ?? state.activeSpaceId;
    const targetSpace = state.spaces.find((sp) => sp.id === targetSpaceId);
    const loadedInView = targetSpace?.messages.some((m) => m.id === messageId);

    if (loadedInView) {
      state.jumpToElement(`msg-${messageId}`, {
        spaceId: targetSpaceId,
        clearTopic: true,
      });
      return;
    }

    if (state.coreStatus !== "connected") {
      set({
        inspectedMessage: {
          spaceId: targetSpaceId,
          messageId,
          loading: false,
          error: "当前未连接本地 Core，无法读取更早的历史原文。",
          before: [],
          after: [],
        },
      });
      return;
    }

    set({
      inspectedMessage: {
        spaceId: targetSpaceId,
        messageId,
        loading: true,
        before: [],
        after: [],
      },
    });

    try {
      const data = await coreClient.request<{
        message: CoreSpaceMessage;
        before: CoreSpaceMessage[];
        after: CoreSpaceMessage[];
      }>({
        type: "space.message.get",
        spaceId: targetSpaceId,
        messageId,
        contextCount: 2,
      });
      set({
        inspectedMessage: {
          spaceId: targetSpaceId,
          messageId,
          loading: false,
          message: data.message,
          before: data.before,
          after: data.after,
        },
      });
    } catch (err) {
      set({
        inspectedMessage: {
          spaceId: targetSpaceId,
          messageId,
          loading: false,
          error:
            err instanceof Error
              ? `未能获取该条历史原文：${err.message}`
              : "未能找到该条历史原文，可能已被清理。",
          before: [],
          after: [],
        },
      });
    }
  },
  closeInspectedMessage: () => set({ inspectedMessage: null }),
  addComposerFiles: (rawFiles) => {
    const state = get();
    const spaceId = state.activeSpaceId;
    const existing = state.attachmentsBySpace[spaceId] ?? [];
    const maxCount = 10;
    const maxBytes = 25 * 1024 * 1024;
    const remainingSlots = Math.max(0, maxCount - existing.length);
    if (remainingSlots === 0) {
      toast.add({
        title: "最多同时添加 10 个附件",
        type: "warning",
      });
      return;
    }

    const accepted: File[] = [];
    for (const file of rawFiles) {
      if (accepted.length >= remainingSlots) {
        toast.add({
          title: `单条消息最多 10 个附件，已忽略超出部分`,
          type: "warning",
        });
        break;
      }
      if (file.size === 0) {
        toast.add({
          title: `无法添加空文件「${file.name}」`,
          type: "warning",
        });
        continue;
      }
      if (file.size > maxBytes) {
        toast.add({
          title: `「${file.name}」超过 25 MB 上限`,
          type: "error",
        });
        continue;
      }
      accepted.push(file);
    }
    if (accepted.length === 0) return;

    const preview = !window.lila;
    const imageMimes = new Set([
      "image/png",
      "image/jpeg",
      "image/webp",
      "image/gif",
    ]);

    const newEntries: ComposerAttachment[] = accepted.map((file) => {
      const localId = `att-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const mediaType = file.type || "application/octet-stream";
      const kind: "image" | "file" = imageMimes.has(mediaType.toLowerCase())
        ? "image"
        : "file";
      const previewUrl =
        kind === "image" && typeof URL !== "undefined"
          ? URL.createObjectURL(file)
          : undefined;
      return {
        localId,
        ...(preview ? { attachmentId: localId } : {}),
        name: file.name || (kind === "image" ? `图片-${Date.now()}.png` : "附件"),
        mediaType,
        size: file.size,
        kind,
        previewUrl,
        status: preview ? "ready" : "waiting",
        file,
      };
    });

    set((s) => ({
      attachmentsBySpace: {
        ...s.attachmentsBySpace,
        [spaceId]: [...(s.attachmentsBySpace[spaceId] ?? []), ...newEntries],
      },
    }));

    if (!preview && !isDesktopOffline(state)) {
      for (const entry of newEntries) get().retryComposerAttachment(entry.localId, spaceId);
    }
  },
  removeComposerAttachment: (localId) => {
    const state = get();
    const spaceId = state.activeSpaceId;
    const list = state.attachmentsBySpace[spaceId] ?? [];
    const target = list.find((a) => a.localId === localId);
    if (!target) return;
    if (target.previewUrl && target.previewUrl.startsWith("blob:")) {
      URL.revokeObjectURL(target.previewUrl);
    }
    if (target.attachmentId && state.coreStatus === "connected") {
      void coreClient.deleteAttachment(target.attachmentId);
    }
    set((s) => {
      const nextList = (s.attachmentsBySpace[spaceId] ?? []).filter(
        (a) => a.localId !== localId,
      );
      const nextMap = { ...s.attachmentsBySpace };
      if (nextList.length === 0) delete nextMap[spaceId];
      else nextMap[spaceId] = nextList;
      return { attachmentsBySpace: nextMap };
    });
  },
  retryComposerAttachment: (localId, spaceId = get().activeSpaceId) => {
    const state = get();
    const target = (state.attachmentsBySpace[spaceId] ?? []).find(
      (a) => a.localId === localId,
    );
    if (!target || !target.file || target.status === "uploading" || isDesktopOffline(state) || state.coreStatus !== "connected") return;

    set((s) => ({
      attachmentsBySpace: {
        ...s.attachmentsBySpace,
        [spaceId]: (s.attachmentsBySpace[spaceId] ?? []).map((a) =>
          a.localId === localId
            ? { ...a, status: "uploading", error: undefined }
            : a,
        ),
      },
    }));

    void coreClient
      .uploadAttachment(spaceId, target.file)
      .then((uploaded) => {
        set((s) => {
          const list = s.attachmentsBySpace[spaceId] ?? [];
          if (!list.some((a) => a.localId === localId)) {
            void coreClient.deleteAttachment(uploaded.id);
            return {};
          }
          return {
            attachmentsBySpace: {
              ...s.attachmentsBySpace,
              [spaceId]: list.map((a) =>
                a.localId === localId
                  ? {
                      ...a,
                      attachmentId: uploaded.id,
                      name: uploaded.name,
                      mediaType: uploaded.mediaType,
                      size: uploaded.size,
                      kind: uploaded.kind,
                      status: "ready",
                      error: undefined,
                    }
                  : a,
              ),
            },
          };
        });
      })
      .catch((err) => {
        const msg = err instanceof Error ? err.message : String(err);
        set((s) => ({
          attachmentsBySpace: {
            ...s.attachmentsBySpace,
            [spaceId]: (s.attachmentsBySpace[spaceId] ?? []).map((a) =>
              a.localId === localId
                ? { ...a, status: "error", error: msg }
                : a,
            ),
          },
        }));
      });
  },
  queueMessage: (text, park = false) => {
    const trimmed = text.trim();
    const state = get();
    if (!park && blockOfflineWrite(state)) return;
    const spaceId = state.activeSpaceId;
    const quote = state.quoteBySpace[spaceId] ?? null;
    const composerAttachments = state.attachmentsBySpace[spaceId] ?? [];
    if (composerAttachments.some((a) => a.status !== "ready" || !a.attachmentId)) {
      toast.add({ title: "请先完成附件上传，或移除失败的附件", type: "warning" });
      return;
    }
    const readyAttachments: MessageAttachment[] = composerAttachments
      .filter((a) => a.status === "ready" && a.attachmentId)
      .map((a) => ({
        id: a.attachmentId!,
        name: a.name,
        mediaType: a.mediaType,
        size: a.size,
        kind: a.kind,
      }));
    if (!trimmed && !quote && readyAttachments.length === 0) return;

    for (const a of composerAttachments) {
      if (a.previewUrl && a.previewUrl.startsWith("blob:")) {
        URL.revokeObjectURL(a.previewUrl);
      }
    }

    const currentSpace = state.spaces.find((sp) => sp.id === spaceId);
    const topicId = composerTopicId(state);
    const topicName =
      topicId && currentSpace
        ? currentSpace.topics.find((t) => t.id === topicId)?.name
        : undefined;

    const item: QueuedMessageItem = {
      id: `q-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      text: park ? text : trimmed,
      ...(park ? { parked: true, paused: true } : {}),
      quote,
      ...(readyAttachments.length > 0 ? { attachments: readyAttachments } : {}),
      topicId,
      topicName,
      createdAt: new Date().toISOString(),
    };

    set((s) => {
      const nextDrafts = { ...s.draftsBySpace, [spaceId]: "" };
      const nextQuotes = { ...s.quoteBySpace, [spaceId]: null };
      const nextAttachments = { ...s.attachmentsBySpace };
      delete nextAttachments[spaceId];
      persistDrafts(nextDrafts);
      persistQuotes(nextQuotes);
      return {
        queuedMessagesBySpace: {
          ...s.queuedMessagesBySpace,
          [spaceId]: [...(s.queuedMessagesBySpace[spaceId] ?? []), item],
        },
        draftsBySpace: nextDrafts,
        quoteBySpace: nextQuotes,
        attachmentsBySpace: nextAttachments,
      };
    });
  },
  removeQueuedMessage: (id) =>
    set((s) => {
      const spaceId = s.activeSpaceId;
      const removed = (s.queuedMessagesBySpace[spaceId] ?? []).find(
        (item) => item.id === id,
      );
      if (removed?.attachments && !removed.uncertain && s.coreStatus === "connected") {
        for (const att of removed.attachments) {
          void coreClient.deleteAttachment(att.id);
        }
      }
      const list = (s.queuedMessagesBySpace[spaceId] ?? []).filter(
        (item) => item.id !== id,
      );
      const next = { ...s.queuedMessagesBySpace };
      if (list.length === 0) {
        delete next[spaceId];
      } else {
        next[spaceId] = list;
      }
      return { queuedMessagesBySpace: next };
    }),
  clearQueuedMessage: () =>
    set((s) => {
      const spaceId = s.activeSpaceId;
      if (s.coreStatus === "connected") {
        for (const item of s.queuedMessagesBySpace[spaceId] ?? []) {
          if (item.uncertain || item.sending) continue;
          for (const att of item.attachments ?? []) {
            void coreClient.deleteAttachment(att.id);
          }
        }
      }
      const next = { ...s.queuedMessagesBySpace };
      delete next[spaceId];
      return { queuedMessagesBySpace: next };
    }),
  popQueuedMessageToDraft: (id) =>
    set((s) => {
      const spaceId = s.activeSpaceId;
      const list = s.queuedMessagesBySpace[spaceId] ?? [];
      if (list.length === 0) return {};
      const target = id ? list.find((item) => item.id === id) : list[0];
      if (!target || target.sending) return {};
      if ((s.draftsBySpace[spaceId] ?? "").trim() || s.quoteBySpace[spaceId] || s.attachmentsBySpace[spaceId]?.length) {
        toast.add({ title: "请先处理输入框中的草稿，再编辑待发消息", type: "info" });
        return {};
      }
      const remaining = list.filter((item) => item.id !== target.id);
      const nextQueue = { ...s.queuedMessagesBySpace };
      if (remaining.length === 0) {
        delete nextQueue[spaceId];
      } else {
        nextQueue[spaceId] = remaining;
      }
      const nextDrafts = { ...s.draftsBySpace, [spaceId]: target.text };
      const nextQuotes = {
        ...s.quoteBySpace,
        [spaceId]: target.quote ?? s.quoteBySpace[spaceId] ?? null,
      };
      const restoredAttachments: ComposerAttachment[] = (
        target.attachments ?? []
      ).map((att) => ({
        localId: `restored-${att.id}`,
        attachmentId: att.id,
        name: att.name,
        mediaType: att.mediaType,
        size: att.size,
        kind: att.kind,
        previewUrl:
          att.kind === "image"
            ? (coreClient.getAttachmentUrl(att.id) ?? undefined)
            : undefined,
        status: "ready",
      }));
      const nextAttachments =
        restoredAttachments.length > 0
          ? {
              ...s.attachmentsBySpace,
              [spaceId]: [
                ...(s.attachmentsBySpace[spaceId] ?? []),
                ...restoredAttachments,
              ],
            }
          : s.attachmentsBySpace;
      persistDrafts(nextDrafts);
      persistQuotes(nextQuotes);
      return {
        queuedMessagesBySpace: nextQueue,
        draftTopics: { ...s.draftTopics, [spaceId]: target.topicId ?? "all" },
        draftsBySpace: nextDrafts,
        quoteBySpace: nextQuotes,
        attachmentsBySpace: nextAttachments,
        composerFocusNonce: s.composerFocusNonce + 1,
      };
    }),
  checkQueuedMessage: async (id) => {
    const state = get();
    const spaceId = state.activeSpaceId;
    const item = state.queuedMessagesBySpace[spaceId]?.find((q) => q.id === id);
    if (!item?.uncertain || !item.clientMessageId || state.coreStatus !== "connected") return false;
    try {
      const { message } = await coreClient.request<{ message: CoreSpaceMessage }>({
        type: "space.message.get",
        spaceId,
        messageId: item.clientMessageId,
        contextCount: 0,
      });
      if (
        message.id !== item.clientMessageId ||
        message.spaceId !== spaceId ||
        message.senderType !== "user"
      )
        return false;
      set((s) => {
        const next = { ...s.queuedMessagesBySpace };
        const remaining = next[spaceId]?.filter((q) => q.id !== id || !q.uncertain || q.sending);
        if (remaining?.length) next[spaceId] = remaining;
        else delete next[spaceId];
        return { queuedMessagesBySpace: next };
      });
      toast.add({ title: "已核对原消息，Core 已收到，无需重发", type: "success" });
      return true;
    } catch {
      return false;
    }
  },
  retryQueuedMessage: (id, spaceId = get().activeSpaceId) => {
    const state = get();
    if (isDesktopOffline(state) || state.sendingBySpace[spaceId] ||
        state.queuedMessagesBySpace[spaceId]?.some((q) => q.sending) ||
        state.spaces.find((sp) => sp.id === spaceId)?.messages.some((m) => m.kind === "lead" && m.streaming)) return;
    const target = (state.queuedMessagesBySpace[spaceId] ?? []).find(
      (item) => item.id === id,
    );
    if (!target || target.parked || target.sending || state.coreStatus !== "connected") return;
    const clientMessageId = target.clientMessageId ?? crypto.randomUUID();
    const space = state.spaces.find((sp) => sp.id === spaceId);
    if (target.topicId && !space?.topics.some((topic) => topic.id === target.topicId)) {
      toast.add({ title: "原主题不可用，请编辑待发消息并重新选择主题", type: "warning" });
      return;
    }

    set((s) => ({
      queuedMessagesBySpace: {
        ...s.queuedMessagesBySpace,
        [spaceId]: (s.queuedMessagesBySpace[spaceId] ?? []).map((q) =>
          q.id === id
            ? { ...q, clientMessageId, paused: false, sending: true, error: undefined }
            : q,
        ),
      },
    }));

    const content = formatQuotedMessageContent(target.quote, target.text);
    const attachmentIds = target.attachments?.map((a) => a.id);
    void coreClient
      .request({
        type: "message.send",
        clientMessageId,
        spaceId,
        topicId: target.topicId,
        content,
        ...(attachmentIds && attachmentIds.length > 0 ? { attachmentIds } : {}),
      })
      .then(() => {
        set((s) => {
          const remaining = (s.queuedMessagesBySpace[spaceId] ?? []).filter(
            (q) => q.id !== id,
          );
          const nextQueue = { ...s.queuedMessagesBySpace };
          if (remaining.length === 0) delete nextQueue[spaceId];
          else nextQueue[spaceId] = remaining;
          return { queuedMessagesBySpace: nextQueue };
        });
      })
      .catch((err) => {
        const uncertain = isDesktopOffline(get()) || /timeout|超时|断开|disconnect/i.test(String(err));
        const msg = uncertain ? "结果未知，请先核对历史消息" : "发送失败";
        set((s) => ({
          queuedMessagesBySpace: {
            ...s.queuedMessagesBySpace,
            [spaceId]: (s.queuedMessagesBySpace[spaceId] ?? []).map((q) =>
              q.id === id ? { ...q, sending: false, paused: true, uncertain, error: msg } : { ...q, paused: true },
            ),
          },
        }));
        toast.add({
          title: uncertain ? "尚未收到回执，已暂停队列" : "发送失败，已保留在队列中",
          description: msg,
          type: "error",
        });
      });
  },
  setSheetOpen: (sheetOpen) =>
    set(() => ({
      sheetOpen,
      ...(sheetOpen
        ? {}
        : {
            activeTaskId: null,
            activeTaskDetail: null,
            loadingTaskDetail: false,
            taskDetailError: null,
          }),
    })),

  openTaskSheet: (taskId) => {
    const prevTaskId = get().activeTaskId;
    const isConnected = get().coreStatus === "connected";
    const switching = Boolean(taskId && (taskId !== prevTaskId || !get().activeTaskDetail));
    set({
      sheetOpen: true,
      statusOpen: false,
      activeTaskId: taskId ?? null,
      taskDetailError: null,
      ...(switching
        ? { activeTaskDetail: null, loadingTaskDetail: isConnected }
        : {}),
    });
    if (isConnected && taskId) {
      void coreClient
        .request<TaskInspectResult>({ type: "task.inspect", taskId })
        .then((detail) => {
          if (get().activeTaskId === taskId) {
            set({
              activeTaskDetail: detail,
              loadingTaskDetail: false,
              taskDetailError: null,
            });
          }
        })
        .catch((err) => {
          if (get().activeTaskId === taskId) {
            set({
              loadingTaskDetail: false,
              taskDetailError:
                err instanceof Error ? err.message : "加载任务详情失败，请重试",
            });
          }
        });
    }
  },

  cancelActiveTask: () => {
    const taskId = get().activeTaskId;
    if (!taskId || get().coreStatus !== "connected") return;
    void coreClient
      .request({ type: "task.cancel", taskId })
      .then(() => {
        toast.add({ title: "已取消该后台任务", type: "info" });
        if (get().activeTaskId === taskId) get().openTaskSheet(taskId);
      })
      .catch((err) => {
        toast.add({
          title: `取消失败：${err instanceof Error ? err.message : String(err)}`,
          type: "error",
        });
      });
  },

  resumeActiveTask: async () => {
    const taskId = get().activeTaskId;
    if (!taskId || get().coreStatus !== "connected") return;
    await coreClient
      .request({ type: "task.resume", taskId })
      .then(() => {
        toast.add({ title: "已恢复后台任务继续执行", type: "success" });
        if (get().activeTaskId === taskId) get().openTaskSheet(taskId);
      })
      .catch((err) => {
        toast.add({
          title: `恢复失败：${err instanceof Error ? err.message : String(err)}`,
          type: "error",
        });
      });
  },

  refreshExecutorStatuses: async () => {
    if (get().coreStatus !== "connected") return;
    try {
      const res = await coreClient.request<ExecutorStatusResult>({
        type: "executor.status",
      });
      set({ executorStatuses: res.executors });
    } catch {
      // ignore probe errors
    }
  },

  clearConnectorAuthProgress: () => set({ connectorAuthProgress: null }),

  cancelConnectorAuth: async (connectorId) => {
    set({ connectorAuthProgress: null });
    if (get().coreStatus !== "connected") return;
    await coreClient
      .request(
        {
          type: "connector.auth.cancel",
          ...(connectorId ? { connectorId } : {}),
        },
        5000,
      )
      .catch(() => undefined);
  },

  startConnectorAuth: async (input) => {
    if (get().coreStatus !== "connected") return null;
    set({
      connectorAuthProgress: {
        connectorId: input.connectorId,
        eventType: "status",
        message: "正在发起授权连接…",
      },
    });
    try {
      const res = await coreClient.request<{
        account: ConnectorAccountView;
        accounts: ConnectorAccountView[];
      }>(
        {
          type: "connector.auth.start",
          ...input,
        },
        180_000,
      );
      set({ connectorAccounts: res.accounts, connectorAuthProgress: null });

      // Auto-enable zero-config connectors (Email INBOX / MCP all tools) in the active space
      if (
        res.account.connectorId === "email" ||
        res.account.connectorId === "mcp-bridge"
      ) {
        const autoCount = await get().autoBindDefaultScopes(res.account);
        if (autoCount > 0) {
          toast.add({
            title:
              res.account.connectorId === "email"
                ? `已连接「${res.account.displayName}」，并自动开启收件箱同步`
                : `已连接「${res.account.displayName}」，并自动启用 ${autoCount} 个工具`,
            type: "success",
          });
          return res.account;
        }
      }

      toast.add({
        title: `已连接「${res.account.displayName}」`,
        type: "success",
      });
      return res.account;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      if (message.includes("授权已取消")) {
        set({ connectorAuthProgress: null });
        return null;
      }
      set({
        connectorAuthProgress: {
          connectorId: input.connectorId,
          eventType: "error",
          message,
        },
      });
      toast.add({
        title: `授权失败：${message}`,
        type: "error",
      });
      return null;
    }
  },

  autoBindDefaultScopes: async (account) => {
    const state = get();
    if (state.coreStatus !== "connected") return 0;
    try {
      const scopes = await get().listConnectorAccountScopes(account.id);
      if (scopes.length === 0) return 0;

      let targets: ScopeDescriptor[] = [];
      if (account.connectorId === "email") {
        targets = [
          {
            externalId: "*",
            name: "全部邮件",
            scopeType: "account",
          },
        ];
      } else if (account.connectorId === "mcp-bridge") {
        targets = scopes;
      }

      let bound = 0;
      for (const sc of targets) {
        try {
          await coreClient.request({
            type: "space.scope.bind",
            spaceId: get().activeSpaceId,
            accountId: account.id,
            scopeExternalId: sc.externalId,
            scopeName: sc.name,
            scopeType: sc.scopeType,
            topicId: null,
          });
          bound += 1;
        } catch {
          // ignore individual bind failure
        }
      }
      return bound;
    } catch {
      return 0;
    }
  },

  quickSetupModelProvider: async (input) => {
    const state = get();
    if (state.coreStatus !== "connected") {
      return { ok: false, error: "本地服务尚未连接" };
    }

    const existing = state.modelSettings?.providers.find(
      (p) => p.kind === input.kind && (p.baseUrl ?? "") === (input.baseUrl ?? ""),
    );
    const providerId = existing?.id;

    if (!input.skipTest) {
      const testRes = await get().testModelProvider({
        providerId,
        kind: input.kind,
        name: input.name,
        baseUrl: input.baseUrl,
        apiKey: input.apiKey,
        modelId: input.modelId,
      });
      if (!testRes.ok) {
        return { ok: false, error: testRes.error || "API Key 连通性测试未通过，请检查后重试" };
      }
    }

    try {
      const upsertRes = await coreClient.request<{
        providerId: string;
        settings: ModelSettingsSnapshot;
      }>({
        type: "model.provider.upsert",
        id: providerId,
        kind: input.kind,
        name: input.name,
        baseUrl: input.baseUrl || undefined,
        apiKey: input.apiKey,
      });

      const finalProviderId = upsertRes.providerId;
      let latestSettings = upsertRes.settings;

      // Bind all 4 profiles to this provider so first-time users never hit missing-key errors on any task
      const profiles: ModelProfileKey[] = [
        "lead",
        "worker_reasoning",
        "worker_coding",
        "utility",
      ];
      const failedProfiles: ModelProfileKey[] = [];
      for (const profile of profiles) {
        try {
          latestSettings = await coreClient.request<ModelSettingsSnapshot>({
            type: "model.profile.update",
            profile,
            providerId: finalProviderId,
            modelId: input.modelId,
          });
        } catch {
          failedProfiles.push(profile);
        }
      }

      set({
        modelSettings: latestSettings,
        leadVerification: failedProfiles.includes("lead") ? null : input.skipTest ? "untested" : "verified",
        modelProfiles: deriveModelProfiles(latestSettings),
      });

      const tested = !input.skipTest;
      if (failedProfiles.length > 0) {
        const failedLabels = failedProfiles
          .map((p) => PROFILE_META[p]?.label ?? p)
          .join("、");
        toast.add({
          title: tested
            ? `已保存 ${input.name}，但部分模型用途配置失败`
            : `已保存 ${input.name} 凭据（未测试连通性），部分用途配置失败`,
          description: `以下用途未绑定成功：${failedLabels}。请前往「高级模型设置」检查。`,
          type: "warning",
        });
      } else if (tested) {
        toast.add({
          title: `${input.name} 连通性测试通过，可以开始对话了`,
          type: "success",
        });
      } else {
        toast.add({
          title: `已保存 ${input.name} 凭据（未测试连通性）`,
          description: "若首条对话失败，可随时在「模型设置」中重新测试连接。",
          type: "info",
        });
      }
      return {
        ok: true,
        tested,
        ...(failedProfiles.length > 0 ? { failedProfiles } : {}),
      };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  },

  connectWhatsApp: async (resetAuth = false) => {
    if (get().coreStatus !== "connected") return;
    set({
      whatsappAuth: {
        accountId: get().whatsappAuth.accountId,
        status: "connecting",
        qrDataUrl: null,
        message: "正在启动独立 WhatsApp 子进程并拉取二维码…",
      },
    });
    try {
      const res = await coreClient.request<{
        account: ConnectorAccountView;
        accounts: ConnectorAccountView[];
      }>({
        type: "whatsapp.connect",
        resetAuth,
      });
      set((s) => ({
        connectorAccounts: res.accounts,
        whatsappAuth: {
          ...s.whatsappAuth,
          accountId: res.account.id,
        },
      }));
    } catch (err) {
      set({
        whatsappAuth: {
          accountId: null,
          status: "error",
          qrDataUrl: null,
          message: err instanceof Error ? err.message : String(err),
        },
      });
    }
  },

  disconnectWhatsApp: async (accountId, logout = false) => {
    if (get().coreStatus !== "connected") return;
    try {
      await coreClient.request({
        type: "whatsapp.disconnect",
        accountId,
        logout,
      });
      toast.add({
        title: logout ? "已退出个人 WhatsApp 登录" : "已断开 WhatsApp 长连接",
        type: "info",
      });
    } catch (err) {
      toast.add({
        title: `操作失败：${err instanceof Error ? err.message : String(err)}`,
        type: "error",
      });
    }
  },

  deleteConnectorAccount: async (accountId) => {
    if (get().coreStatus !== "connected") return;
    try {
      const res = await coreClient.request<{ accounts: ConnectorAccountView[] }>({
        type: "connector.account.delete",
        accountId,
      });
      set({ connectorAccounts: res.accounts });
      toast.add({ title: "已移除该外部账号授权", type: "info" });
    } catch (err) {
      toast.add({
        title: `移除失败：${err instanceof Error ? err.message : String(err)}`,
        type: "error",
      });
    }
  },

  setWhatsAppContactAlias: async (contactId, displayName) => {
    const cleanName = displayName.trim();
    const cleanId = contactId.replace(/^\+/, "").trim();
    if (!cleanName || !cleanId || get().coreStatus !== "connected") return false;
    try {
      const res = await coreClient.request<{ accounts: ConnectorAccountView[] }>({
        type: "connector.contact.alias",
        contactId: cleanId,
        displayName: cleanName,
      });
      set({ connectorAccounts: res.accounts });
      await get().openSpaceFromCore(get().activeSpaceId);
      toast.add({ title: `已备注为「${cleanName}」`, type: "success" });
      return true;
    } catch (err) {
      toast.add({
        title: `备注失败：${err instanceof Error ? err.message : String(err)}`,
        type: "error",
      });
      return false;
    }
  },

  listConnectorAccountScopes: async (accountId, options) => {
    const state = get();
    if (state.coreStatus !== "connected") return [];
    const cached = state.remoteScopesCacheByAccount[accountId];
    const cacheFresh =
      !options?.force && cached && Date.now() - cached.fetchedAt < 120_000;
    if (cacheFresh) {
      return cached.scopes;
    }
    const res = await coreClient.request<ConnectorScopesListResult>(
      {
        type: "connector.scopes.list",
        accountId,
      },
      20000,
    );
    set((s) => ({
      remoteScopesCacheByAccount: {
        ...s.remoteScopesCacheByAccount,
        [accountId]: { scopes: res.scopes, fetchedAt: Date.now() },
      },
    }));
    return res.scopes;
  },

  bindExternalScope: async (input) => {
    const state = get();
    if (state.coreStatus !== "connected") return false;
    const { silent, ...payload } = input;
    try {
      await coreClient.request({
        type: "space.scope.bind",
        spaceId: state.activeSpaceId,
        ...payload,
      });
      if (!silent) {
        toast.add({ title: `${input.scopeName} 已启用`, type: "success" });
      }
      return true;
    } catch (err) {
      toast.add({
        title: `启用失败：${err instanceof Error ? err.message : String(err)}`,
        type: "error",
      });
      return false;
    }
  },

  syncActiveSpaceNow: async (options) => {
    const state = get();
    if (state.coreStatus !== "connected") return null;
    try {
      const res = await coreClient.request<SpaceSyncNowResult>(
        {
          type: "space.sync.now",
          spaceId: state.activeSpaceId,
        },
        30000,
      );
      const nowIso = new Date().toISOString();
      set((s) => ({
        spaces: updateActiveSpace(s.spaces, state.activeSpaceId, (sp) => ({
          ...sp,
          syncErrors: res.errors,
          lastSyncedAt: res.errors.length || !res.checkedAccounts ? sp.lastSyncedAt : nowIso,
        })),
      }));
      if (!options?.silent) {
        if (!res.checkedAccounts || res.errors.length > 0) {
          toast.add({
            title: res.errors.length ? "部分来源未能同步" : "请先连接外部动态来源",
            description: res.errors[0],
            type: "warning",
          });
        } else {
          toast.add({
            title:
              res.ingestedCount > 0
                ? `已同步 ${res.ingestedCount} 条最新动态`
                : "已是最新，暂无新增外部动态",
            type: "success",
          });
        }
      }
      return res;
    } catch (err) {
      if (!options?.silent) {
        toast.add({
          title: `同步失败：${err instanceof Error ? err.message : String(err)}`,
          type: "error",
        });
      }
      return null;
    }
  },

  upsertSchedule: async (input) => {
    const state = get();
    if (state.coreStatus !== "connected" || blockOfflineWrite(state)) return false;
    const original = state.spaces
      .find((s) => s.id === state.activeSpaceId)
      ?.schedules.find((sc) => sc.id === input.id);
    if (input.id && !original) return false;
    try {
      await coreClient.request({
        type: "schedule.upsert",
        spaceId: state.activeSpaceId,
        ...input,
        promptTemplate: input.promptTemplate ?? original?.desc,
        timezone: original?.timezone ?? input.timezone,
        kind: original?.kind ?? "digest",
        enabled: original?.enabled ?? true,
      });
      toast.add({
        title: `已${original ? "更新" : "添加"}定时汇报「${input.name}」`,
        type: "success",
      });
      return true;
    } catch (err) {
      toast.add({
        title: `保存定时汇报失败：${err instanceof Error ? err.message : String(err)}`,
        type: "error",
      });
      return false;
    }
  },

  deleteSchedule: (scheduleId) => {
    const state = get();
    if (state.coreStatus !== "connected") return;
    void coreClient
      .request({
        type: "schedule.delete",
        spaceId: state.activeSpaceId,
        scheduleId,
      })
      .then(() => {
        toast.add({ title: "已删除该定时汇报", type: "info" });
      })
      .catch((err) => {
        toast.add({
          title: `删除失败：${err instanceof Error ? err.message : String(err)}`,
          type: "error",
        });
      });
  },

  runScheduleNow: async (scheduleId) => {
    const state = get();
    if (blockOfflineWrite(state)) return;
    if (state.coreStatus !== "connected") {
      state.fillComposer("汇总最近未读的外部动态");
      return;
    }
    try {
      const res = await coreClient.request<{
        eventCount: number;
        remaining?: number;
        errors?: string[];
      }>(
        {
          type: "schedule.run_now",
          spaceId: state.activeSpaceId,
          scheduleId,
        },
        120000,
      );
      set((s) => ({
        ...(s.activeSpaceId === state.activeSpaceId && s.view === state.view
          ? { view: "chat" as const, activeTopic: "all" }
          : {}),
        spaces: updateActiveSpace(s.spaces, state.activeSpaceId, (sp) => ({
          ...sp,
          syncErrors: res.errors,
          lastSyncedAt: res.errors?.length ? sp.lastSyncedAt : new Date().toISOString(),
        })),
      }));
      if (res.errors?.length) {
        toast.add({ title: "简报仅覆盖已采集的动态", description: res.errors[0], type: "warning" });
        return;
      }
      toast.add({
        title:
          res.eventCount > 0
            ? `已生成简报（汇总 ${res.eventCount} 条动态${res.remaining ? `，还有 ${res.remaining} 条未汇总` : ""}）`
            : "已推送最新状态简报（暂无未读外部动态）",
        type: "success",
      });
    } catch (err) {
      toast.add({
        title: `生成简报失败：${err instanceof Error ? err.message : String(err)}`,
        type: "error",
      });
    }
  },

  bindLocalWorkspace: async (directoryPath, topicId = null) => {
    const state = get();
    if (blockOfflineWrite(state)) return false;
    const trimmed = directoryPath.trim();
    if (!trimmed) return false;
    if (state.coreStatus === "connected") {
      try {
        await coreClient.request({
          type: "workspace.scope.bind",
          spaceId: state.activeSpaceId,
          directoryPath: trimmed,
          topicId,
        });
        toast.add({ title: `已绑定本地工作区：${trimmed}`, type: "success" });
        return true;
      } catch (err) {
        toast.add({
          title: `绑定失败：${err instanceof Error ? err.message : String(err)}`,
          type: "error",
        });
        return false;
      }
    }
    set((s) => ({
      spaces: updateActiveSpace(s.spaces, s.activeSpaceId, (sp) => ({
        ...sp,
        scopes: [
          ...sp.scopes,
          {
            id: `sc-${Date.now()}`,
            icon: "folder",
            name: `本地工作区 · ${trimmed.split("/").pop() || trimmed}`,
            detail: trimmed,
            dot: "success",
            enabled: true,
          },
        ],
      })),
    }));
    toast.add({ title: `已绑定本地工作区：${trimmed}`, type: "success" });
    return true;
  },

  removeScope: (scopeId) => {
    const state = get();
    if (blockOfflineWrite(state)) return;
    if (state.coreStatus === "connected") {
      void coreClient
        .request({
          type: "workspace.scope.remove",
          spaceId: state.activeSpaceId,
          scopeId,
        })
        .then(() => {
          toast.add({ title: "已解绑该数据源", type: "info" });
        })
        .catch((err) => {
          toast.add({
            title: `解绑失败：${err instanceof Error ? err.message : String(err)}`,
            type: "error",
          });
        });
      return;
    }
    set((s) => ({
      spaces: updateActiveSpace(s.spaces, s.activeSpaceId, (sp) => ({
        ...sp,
        scopes: sp.scopes.filter((sc) => sc.id !== scopeId),
      })),
    }));
  },

  updateBotExecutor: (botId, executorKind, executorConfig) => {
    const state = get();
    if (blockOfflineWrite(state)) return;
    const space = state.spaces.find((s) => s.id === state.activeSpaceId);
    const bot = space?.bots.find((b) => b.id === botId);
    if (!bot) return;
    const nextConfig =
      executorConfig !== undefined ? executorConfig : (bot.executorConfig ?? null);
    const kindChanged = bot.executorKind !== executorKind;

    if (state.coreStatus === "connected") {
      void coreClient
        .request({
          type: "bot.upsert",
          spaceId: state.activeSpaceId,
          id: bot.id,
          roleKey: bot.roleKey ?? "engineer",
          name: bot.name,
          executorKind,
          executorConfig: nextConfig,
        })
        .then(() => {
          toast.add({
            title: kindChanged
              ? `已切换「${bot.name}」驱动为 ${EXECUTOR_LABELS[executorKind]}`
              : `已更新「${bot.name}」驱动配置`,
            type: "success",
          });
        })
        .catch((err) => {
          toast.add({
            title: `更新执行配置失败：${err instanceof Error ? err.message : String(err)}`,
            type: "error",
          });
        });
      return;
    }
    set((s) => ({
      spaces: updateActiveSpace(s.spaces, s.activeSpaceId, (sp) => ({
        ...sp,
        bots: sp.bots.map((b) =>
          b.id === botId
            ? {
                ...b,
                executorKind,
                executorConfig: nextConfig,
                role:
                  executorKind === "agy_acp"
                    ? nextConfig?.model
                      ? `Antigravity · ${nextConfig.model}`
                      : "外部 Agent · Antigravity"
                    : executorKind === "codex_app_server"
                      ? nextConfig?.model
                        ? `Codex CLI · ${nextConfig.model}`
                        : "外部 Agent · Codex CLI"
                      : nextConfig?.modelOverride?.modelId
                        ? `${bot.isLead ? "总管" : EXECUTOR_LABELS[executorKind]} · ${nextConfig.modelOverride.modelId}`
                        : EXECUTOR_LABELS[executorKind],
              }
            : b,
        ),
      })),
    }));
  },
  setActiveDialog: (activeDialog) =>
    set((s) => ({
      activeDialog,
      ...(activeDialog === "cmd" && s.activeDialog !== "cmd"
        ? { searchTrigger: document.activeElement instanceof HTMLElement ? document.activeElement : null }
        : {}),
    })),
  setComposerText: (text) =>
    set((s) => {
      const nextDrafts = { ...s.draftsBySpace, [s.activeSpaceId]: text };
      persistDrafts(nextDrafts);
      return { draftsBySpace: nextDrafts };
    }),
  setComposerQuote: (quote, options) =>
    set((s) => {
      if (quote && s.quoteBySpace[s.activeSpaceId]) {
        toast.add({
          title: "当前输入框已有引用，新请求已暂存在输入框上方",
          type: "info",
        });
        return parkRequest(s, "", quote, options?.returnContext);
      }
      const nextQuotes = { ...s.quoteBySpace, [s.activeSpaceId]: quote };
      persistQuotes(nextQuotes);
      return {
        view: "chat",
        appSettingsOpen: false,
        returnToFeed: s.view === "feed" ? s.activeSpaceId : s.returnToFeed,
        returnToFeedContext:
          s.view === "feed"
            ? { spaceId: s.activeSpaceId, ...options?.returnContext }
            : s.returnToFeedContext,
        quoteBySpace: nextQuotes,
        composerFocusNonce: s.composerFocusNonce + 1,
      };
    }),
  clearComposerQuote: () =>
    set((s) => {
      const nextQuotes = { ...s.quoteBySpace, [s.activeSpaceId]: null };
      persistQuotes(nextQuotes);
      return { quoteBySpace: nextQuotes };
    }),
  fillComposer: (text, options) =>
    set((s) => {
      const spaceId = s.activeSpaceId;
      const existing = s.draftsBySpace[spaceId] ?? "";
      if (
        !options?.mode &&
        (existing.trim() || s.quoteBySpace[spaceId] || s.attachmentsBySpace[spaceId]?.length)
      ) {
        toast.add({
          title: "已保留当前草稿，新请求已暂存在输入框上方",
          type: "info",
        });
        return parkRequest(s, text, undefined, options?.returnContext);
      }
      const nextText =
        options?.mode === "replace" || !existing.trim()
          ? text
          : `${existing.trimEnd()}\n${text}`;
      const nextDrafts = { ...s.draftsBySpace, [s.activeSpaceId]: nextText };
      persistDrafts(nextDrafts);
      return {
        view: "chat",
        appSettingsOpen: false,
        returnToFeed: s.view === "feed" ? spaceId : s.returnToFeed,
        returnToFeedContext:
          s.view === "feed"
            ? { spaceId, ...options?.returnContext }
            : s.returnToFeedContext,
        draftsBySpace: nextDrafts,
        composerFocusNonce: s.composerFocusNonce + 1,
      };
    }),
  focusComposer: () =>
    set((s) => ({
      view: "chat",
      appSettingsOpen: false,
      composerFocusNonce: s.composerFocusNonce + 1,
    })),
  requestCoreReconnect: () =>
    set((s) => ({ coreReconnectNonce: s.coreReconnectNonce + 1 })),
  mentionMember: (name) =>
    set((s) => {
      const draft = s.draftsBySpace[s.activeSpaceId] ?? "";
      const nextText =
        name !== "Lila"
          ? `@${name} ${draft.replace(/^@\S+\s*/, "")}`
          : draft;
      const nextDrafts = { ...s.draftsBySpace, [s.activeSpaceId]: nextText };
      persistDrafts(nextDrafts);
      return {
        view: "chat",
        draftsBySpace: nextDrafts,
        composerFocusNonce: s.composerFocusNonce + 1,
      };
    }),
  setEditingMemoryId: (editingMemoryId) => set({ editingMemoryId }),
  setMemorySearch: (memorySearch) => set({ memorySearch }),
  setCoreStatus: (coreStatus) =>
    set((s) => ({
      coreStatus,
      coreSynced: coreStatus === "connected" && s.coreSynced,
      queuedMessagesBySpace: coreStatus === "connected" ? s.queuedMessagesBySpace : pauseQueue(s.queuedMessagesBySpace),
    })),
  setCoreUrl: (coreUrl) => set({ coreUrl }),

  bootstrapFromCore: async () => {
    try {
      const [spaceListRes, modelSettings, execStatusRes, accountsRes] =
        await Promise.all([
          coreClient.request<{ spaces: CoreSpace[] }>({ type: "space.list" }),
          coreClient.request<ModelSettingsSnapshot>({ type: "model.settings.get" }),
          coreClient
            .request<ExecutorStatusResult>({ type: "executor.status" })
            .catch(() => ({ executors: [] })),
          coreClient
            .request<ConnectorAccountsListResult>({
              type: "connector.accounts.list",
            })
            .catch(() => ({ accounts: [] })),
        ]);

      const coreSpaces = spaceListRes.spaces;
      const currentActiveId = get().activeSpaceId;
      const targetId =
        coreSpaces.find((s) => s.id === currentActiveId)?.id ??
        coreSpaces[0]?.id;

      if (!targetId) throw new Error("未找到可用空间");
      const previousSpaces = get().spaces;
      const finalSpaces = await Promise.all(coreSpaces.map(async (space) => {
        const previous = previousSpaces.find((sp) => sp.id === space.id);
        // Refresh any open approvals too, so reconnecting never leaves a stale action enabled.
        if (space.id !== targetId && !previous?.pendingItems.some((p) => p.status === "pending")) {
          return createSkeletonSpace(space);
        }
        const snapshot = await coreClient.request<SpaceSnapshot>({
          type: "space.open",
          spaceId: space.id,
        });
        return mapSnapshotToWorkspaceSpace(
          snapshot, modelSettings, get().spaces.find((sp) => sp.id === space.id),
        );
      }));
      if (get().coreStatus !== "connected") return false;
      const activeSpace = finalSpaces.find((sp) => sp.id === targetId);
      const isRightPaneEmpty =
        activeSpace !== undefined &&
        activeSpace.bots.length <= 1 &&
        activeSpace.pendingItems.filter((p) => p.status === "pending").length === 0 &&
        activeSpace.artifacts.length === 0 &&
        (activeSpace.tasks?.length ?? 0) === 0;

      set((s) => ({
        coreSynced: true,
        hasHydratedOnce: true,
        lastCoreSyncAt: new Date().toISOString(),
        ...applyModelSettings(s, modelSettings),
        executorStatuses: execStatusRes.executors,
        connectorAccounts: accountsRes.accounts,
        spaces: finalSpaces,
        activeSpaceId: targetId,
        ...(s.rightClosedUserOverride ? {} : { rightClosed: isRightPaneEmpty }),
      }));
      for (const [spaceId, entries] of Object.entries(get().attachmentsBySpace)) {
        if (!coreSpaces.some((sp) => sp.id === spaceId)) continue;
        for (const entry of entries ?? []) {
          if (entry.status === "waiting") get().retryComposerAttachment(entry.localId, spaceId);
        }
      }
      syncDesktopBadge(finalSpaces);
      return true;
    } catch (err) {
      toast.add({
        title: `同步本地 Core 失败：${err instanceof Error ? err.message : String(err)}`,
        type: "error",
      });
      return false;
    }
  },

  openSpaceFromCore: async (spaceId) => {
    try {
      const snapshot = await coreClient.request<SpaceSnapshot>({
        type: "space.open",
        spaceId,
      });
      const previous = get().spaces.find((sp) => sp.id === spaceId);
      const hydrated = mapSnapshotToWorkspaceSpace(snapshot, get().modelSettings, previous);
      set((s) => {
        const exists = s.spaces.some((sp) => sp.id === spaceId);
        const nextSpaces = exists
          ? s.spaces.map((sp) => (sp.id === spaceId ? hydrated : sp))
          : [...s.spaces, hydrated];
        syncDesktopBadge(nextSpaces);
        const rememberedTopic = s.lastTopicBySpace[spaceId];
        const shouldResetTopic =
          s.activeSpaceId === spaceId &&
          s.activeTopic !== "all" &&
          !hydrated.topics.some((t) => t.id === s.activeTopic);
        return {
          spaces: nextSpaces,
          lastCoreSyncAt: new Date().toISOString(),
          ...(shouldResetTopic
            ? {
                activeTopic: "all",
                lastTopicBySpace: {
                  ...s.lastTopicBySpace,
                  [spaceId]: rememberedTopic && hydrated.topics.some((t) => t.id === rememberedTopic) ? rememberedTopic : "all",
                },
              }
            : {}),
        };
      });
    } catch (err) {
      toast.add({
        title: `加载空间失败：${err instanceof Error ? err.message : String(err)}`,
        type: "error",
      });
    }
  },

  handleCoreEvent: (event) => {
    switch (event.type) {
      case "space.updated":
        set((s) => {
          const exists = s.spaces.some((sp) => sp.id === event.space.id);
          return {
            spaces: exists
              ? s.spaces.map((sp) =>
                  sp.id === event.space.id
                    ? {
                        ...sp,
                        name: event.space.name,
                        description: event.space.description ?? "",
                      }
                    : sp,
                )
              : [...s.spaces, createSkeletonSpace(event.space)],
          };
        });
        return;

      case "space.archived":
        set((s) => {
          const remaining = s.spaces.filter((sp) => sp.id !== event.spaceId);
          if (remaining.length === 0) return {};
          const nextActiveId =
            s.activeSpaceId === event.spaceId ? remaining[0]!.id : s.activeSpaceId;
          syncDesktopBadge(remaining);
          return {
            spaces: remaining,
            activeSpaceId: nextActiveId,
            activeTopic: s.activeSpaceId === event.spaceId ? "all" : s.activeTopic,
            view: s.activeSpaceId === event.spaceId ? "chat" : s.view,
          };
        });
        return;

      case "message.created":
        set((s) => ({
          spaces: updateActiveSpace(s.spaces, event.spaceId, (sp) => {
            if (sp.messages.some((m) => m.id === event.message.id)) {
              return sp;
            }
            const threadMsg = mapCoreMessageToThread(event.message, []);
            const covered = event.message.meta?.digestedEventIds;
            const ids = new Set(Array.isArray(covered) ? covered : []);
            return {
              ...sp,
              ...(threadMsg.kind === "digest" && ids.size
                ? {
                    events: sp.events.map((ev) =>
                      ids.has(ev.id) ? { ...ev, digested: true } : ev,
                    ),
                  }
                : {}),
              messages: [...sp.messages, threadMsg],
            };
          }),
        }));
        return;

      case "message.updated":
        set((s) => ({
          spaces: updateActiveSpace(s.spaces, event.spaceId, (sp) => {
            const nextMsg = mapCoreMessageToThread(event.message, []);
            const exists = sp.messages.some((m) => m.id === event.message.id);
            return {
              ...sp,
              messages: exists
                ? sp.messages.map((m) => (m.id === event.message.id ? nextMsg : m))
                : [...sp.messages, nextMsg],
            };
          }),
        }));
        return;

      case "message.delta":
        set((s) => ({
          spaces: updateActiveSpace(s.spaces, event.spaceId, (sp) => ({
            ...sp,
            messages: sp.messages.map((m) => {
              if (m.id !== event.messageId || m.kind !== "lead") return m;
              const prevText = m.content ?? m.paragraphs.join("\n\n");
              const nextText = prevText + event.delta;
              return {
                ...m,
                tag: "生成中",
                streaming: true,
                content: nextText,
                paragraphs: splitParagraphs(nextText),
              };
            }),
          })),
        }));
        return;

      case "message.completed": {
        set((s) => ({
          spaces: updateActiveSpace(s.spaces, event.spaceId, (sp) => {
            const nextMsg = mapCoreMessageToThread(event.message, []);
            const exists = sp.messages.some((m) => m.id === event.message.id);
            return {
              ...sp,
              messages: exists
                ? sp.messages.map((m) => (m.id === event.message.id ? nextMsg : m))
                : [...sp.messages, nextMsg],
            };
          }),
        }));
        const lead = get().modelSettings?.profiles.find((p) => p.profile === "lead");
        if (lead && event.message.kind === "chat" && !event.message.meta?.aborted &&
            event.message.meta?.modelId === lead.modelId && event.message.meta.providerId === lead.providerId) {
          set({ leadVerification: "verified" });
        }
        const queue = get().queuedMessagesBySpace[event.spaceId]?.filter((item) => !item.parked);
        if (queue?.length && event.message.meta?.aborted) {
          set((s) => ({ queuedMessagesBySpace: pauseQueue(s.queuedMessagesBySpace, event.spaceId) }));
        } else if (queue?.[0] && !queue[0].paused && !queue[0].error &&
                   event.message.senderType === "lead" && event.message.kind === "chat") {
          get().retryQueuedMessage(queue[0].id, event.spaceId);
        }
        return;
      }

      case "message.failed":
        set((s) => ({
          ...(event.code === "MODEL_AUTH" || event.code === "MODEL_NETWORK" ? { leadVerification: "failed" as const } : {}),
          queuedMessagesBySpace: pauseQueue(s.queuedMessagesBySpace, event.spaceId),
          spaces: updateActiveSpace(s.spaces, event.spaceId, (sp) => ({
            ...sp,
            messages: sp.messages.map((m) => {
              if (m.id !== event.messageId || m.kind !== "lead") return m;
              return {
                ...m,
                tag: "调用失败",
                streaming: false,
                error: event.error,
                errorCode: event.code,
                content:
                  m.content && m.content.length > 0 ? m.content : event.error,
                paragraphs:
                  m.paragraphs.length > 0 ? m.paragraphs : [event.error],
              };
            }),
          })),
        }));
        return;

      case "bot.status_changed":
        set((s) => ({
          spaces: updateActiveSpace(s.spaces, event.spaceId, (sp) => ({
            ...sp,
            bots: sp.bots.map((b) =>
              b.id === event.botId
                ? {
                    ...b,
                    busy: event.status === "busy",
                    status: event.status === "busy" ? "思考中" : "在线",
                    tone: event.status === "busy" ? "info" : "success",
                  }
                : b,
            ),
          })),
        }));
        return;

      case "model.settings.updated":
        set((s) => applyModelSettings(s, event.settings));
        return;

      case "topic.updated":
        set((s) => ({
          spaces: updateActiveSpace(s.spaces, event.spaceId, (sp) => {
            const mapped = mapCoreTopicToSpaceTopic(event.topic);
            const exists = sp.topics.some((t) => t.id === mapped.id);
            return {
              ...sp,
              topics: exists
                ? sp.topics.map((t) => (t.id === mapped.id ? mapped : t))
                : [...sp.topics, mapped],
            };
          }),
        }));
        return;

      case "topic.archived":
        set((s) => ({
          activeTopic:
            s.activeSpaceId === event.spaceId && s.activeTopic === event.topicId
              ? "all"
              : s.activeTopic,
          spaces: updateActiveSpace(s.spaces, event.spaceId, (sp) => ({
            ...sp,
            topics: sp.topics.filter((t) => t.id !== event.topicId),
          })),
        }));
        return;

      case "memory.updated":
        set((s) => ({
          spaces: updateActiveSpace(s.spaces, event.spaceId, (sp) => {
            const mapped = mapCoreMemoryToSpaceMemory(event.memory);
            const exists = sp.memories.some((m) => m.id === mapped.id);
            const nextList = exists
              ? sp.memories.map((m) => (m.id === mapped.id ? mapped : m))
              : [mapped, ...sp.memories];
            nextList.sort((a, b) => Number(b.pinned) - Number(a.pinned));
            return { ...sp, memories: nextList };
          }),
        }));
        return;

      case "memory.deleted":
        set((s) => ({
          spaces: updateActiveSpace(s.spaces, event.spaceId, (sp) => ({
            ...sp,
            memories: sp.memories.filter((m) => m.id !== event.memoryId),
          })),
        }));
        return;

      case "summary.created":
        set((s) => ({
          spaces: updateActiveSpace(s.spaces, event.spaceId, (sp) => {
            const existing = sp.summaries ?? [];
            if (existing.some((sum) => sum.id === event.summary.id)) return sp;
            return {
              ...sp,
              summaryCount: (sp.summaryCount ?? existing.length) + 1,
              summaries: [event.summary, ...existing],
            };
          }),
        }));
        return;

      case "bot.updated":
        set((s) => ({
          spaces: updateActiveSpace(s.spaces, event.spaceId, (sp) => {
            const mapped = mapCoreBotToSpaceBot(event.bot, s.modelSettings);
            const exists = sp.bots.some((b) => b.id === mapped.id);
            return {
              ...sp,
              bots: exists
                ? sp.bots.map((b) =>
                    b.id === mapped.id
                      ? {
                          ...mapped,
                          taskId: b.taskId,
                          taskTitle: b.taskTitle,
                          taskDesc: b.taskDesc,
                        }
                      : b,
                  )
                : [...sp.bots, mapped],
            };
          }),
        }));
        return;

      case "bot.deleted":
        set((s) => ({
          spaces: updateActiveSpace(s.spaces, event.spaceId, (sp) => ({
            ...sp,
            bots: sp.bots.filter((b) => b.id !== event.botId),
          })),
        }));
        return;

      case "scope.updated":
        set((s) => ({
          spaces: updateActiveSpace(s.spaces, event.spaceId, (sp) => {
            const mapped = mapCoreScopeToSpaceScope(event.scope);
            const exists = sp.scopes.some((sc) => sc.id === mapped.id);
            return {
              ...sp,
              scopes: exists
                ? sp.scopes.map((sc) => (sc.id === mapped.id ? mapped : sc))
                : [...sp.scopes, mapped],
            };
          }),
        }));
        return;

      case "scope.removed":
        set((s) => ({
          spaces: updateActiveSpace(s.spaces, event.spaceId, (sp) => ({
            ...sp,
            scopes: sp.scopes.filter((sc) => sc.id !== event.scopeId),
          })),
        }));
        return;

      case "task.updated":
        set((s) => {
          const isActive = s.activeTaskId === event.task.id;
          const nextDetail =
            isActive && s.activeTaskDetail
              ? { ...s.activeTaskDetail, task: event.task }
              : s.activeTaskDetail;
          const isRunning =
            event.task.status === "running" || event.task.status === "queued";
          const nextTone: Tone =
            event.task.status === "waiting_user" ||
            event.task.status === "interrupted"
              ? "warning"
              : isRunning
                ? "info"
                : event.task.status === "completed"
                  ? "success"
                  : event.task.status === "failed"
                    ? "destructive"
                    : "muted";
          const nextStatus =
            event.task.status === "waiting_user"
              ? "待拍板"
              : event.task.status === "interrupted"
                ? "已中断"
                : isRunning
                  ? "执行中"
                  : event.task.status === "completed"
                    ? "已完成"
                    : event.task.status === "failed"
                      ? "失败"
                      : "已取消";
          const prevSpace = s.spaces.find((sp) => sp.id === event.spaceId);
          const prevTask = prevSpace?.tasks?.find((t) => t.id === event.task.id);
          if (
            prevTask?.status !== event.task.status &&
            (event.task.status === "completed" || event.task.status === "failed")
          ) {
            window.lila?.showNotification?.({
              title:
                event.task.status === "completed"
                  ? `后台任务已完成 · ${prevSpace?.name ?? "Lila"}`
                  : `后台任务执行失败 · ${prevSpace?.name ?? "Lila"}`,
              body: event.task.title,
              taskId: event.task.id,
              spaceId: event.spaceId,
              view: "chat",
            });
          }

          return {
            activeTaskDetail: nextDetail,
            ...(s.rightClosed && !s.rightClosedUserOverride
              ? { rightClosed: false }
              : {}),
            spaces: updateActiveSpace(s.spaces, event.spaceId, (sp) => {
              const prevTasks = sp.tasks ?? [];
              const taskExists = prevTasks.some((t) => t.id === event.task.id);
              const nextTasks = taskExists
                ? prevTasks.map((t) => (t.id === event.task.id ? event.task : t))
                : [event.task, ...prevTasks];
              return {
                ...sp,
                tasks: nextTasks,
                bots: sp.bots.map((b) =>
                  b.id === event.task.botId
                    ? {
                        ...b,
                        busy: isRunning,
                        status: nextStatus,
                        tone: nextTone,
                        taskId: event.task.id,
                        taskTitle: event.task.title,
                        taskDesc: event.task.progressText ?? undefined,
                        taskStartedAt: event.task.createdAt,
                        progress: isRunning
                          ? null
                          : event.task.status === "completed"
                            ? 100
                            : null,
                      }
                    : b,
                ),
              };
            }),
          };
        });
        return;

      case "task.step_appended":
        set((s) => {
          if (s.activeTaskId !== event.taskId || !s.activeTaskDetail) {
            return {};
          }
          if (s.activeTaskDetail.steps.some((st) => st.id === event.step.id)) {
            return {};
          }
          return {
            activeTaskDetail: {
              ...s.activeTaskDetail,
              steps: [...s.activeTaskDetail.steps, event.step],
            },
          };
        });
        return;

      case "pending.updated":
        set((s) => {
          const mapped = mapCorePendingToUiPending(event.item);
          const prevSpace = s.spaces.find((sp) => sp.id === event.spaceId);
          const existed = prevSpace?.pendingItems.some((p) => p.id === mapped.id);
          if (!existed && mapped.status === "pending") {
            window.lila?.showNotification?.({
              title: `待我拍板 · ${prevSpace?.name ?? "Lila"}`,
              body: mapped.title,
              spaceId: event.spaceId,
              targetElementId: `card-${mapped.id}`,
              view: "chat",
            });
          }
          const nextSpaces = updateActiveSpace(s.spaces, event.spaceId, (sp) => {
            const exists = sp.pendingItems.some((p) => p.id === mapped.id);
            return {
              ...sp,
              pendingItems: exists
                ? sp.pendingItems.map((p) =>
                    p.id === mapped.id ? mergePendingDraft(mapped, p) : p,
                  )
                : [mapped, ...sp.pendingItems],
            };
          });
          syncDesktopBadge(nextSpaces);
          return {
            spaces: nextSpaces,
            ...(mapped.status === "pending" && s.rightClosed && !s.rightClosedUserOverride
              ? { rightClosed: false }
              : {}),
          };
        });
        return;

      case "artifact.created":
        set((s) => {
          const mapped = mapCoreArtifactToSpaceArtifact(event.artifact);
          const nextDetail =
            s.activeTaskId === event.artifact.taskId && s.activeTaskDetail
              ? {
                  ...s.activeTaskDetail,
                  artifacts: [event.artifact, ...s.activeTaskDetail.artifacts],
                }
              : s.activeTaskDetail;
          return {
            activeTaskDetail: nextDetail,
            spaces: updateActiveSpace(s.spaces, event.spaceId, (sp) => ({
              ...sp,
              artifacts: [mapped, ...sp.artifacts],
            })),
          };
        });
        return;

      case "connector.accounts.updated":
        set({ connectorAccounts: event.accounts });
        return;

      case "connector.auth_event":
        if (event.connectorId === "whatsapp") {
          set((s) => ({
            whatsappAuth: {
              accountId: event.accountId,
              status:
                event.eventType === "qr"
                  ? "qr"
                  : event.eventType === "connected"
                    ? "connected"
                    : event.eventType === "error"
                      ? "error"
                      : event.payload.status === "reauth_required"
                        ? "reauth_required"
                        : "connecting",
              qrDataUrl:
                event.eventType === "qr"
                  ? (event.payload.qrDataUrl ?? null)
                  : event.eventType === "connected"
                    ? null
                    : s.whatsappAuth.qrDataUrl,
              message:
                event.payload.message ??
                (event.eventType === "connected" ? "长连接在线" : ""),
              displayName:
                event.payload.displayName ?? s.whatsappAuth.displayName,
            },
          }));
          return;
        }

        if (
          event.eventType === "oauth_url" ||
          event.eventType === "device_code" ||
          event.eventType === "status" ||
          event.eventType === "error"
        ) {
          const authUrl = event.payload.url;
          set({
            connectorAuthProgress: {
              connectorId: event.connectorId,
              eventType: event.eventType,
              message: event.payload.message ?? "正在等待浏览器完成授权…",
              url: authUrl,
              userCode: event.payload.userCode,
              redirectUri: event.payload.redirectUri,
            },
          });
          if (
            (event.eventType === "oauth_url" ||
              event.eventType === "device_code") &&
            authUrl
          ) {
            void window.lila?.openExternal?.(authUrl);
          }
        }
        return;

      case "connector.status_changed":
        if (event.connectorId === "whatsapp") {
          set((s) => ({
            whatsappAuth: {
              ...s.whatsappAuth,
              accountId: event.accountId,
              status: event.authState,
              message: event.detail ?? s.whatsappAuth.message,
            },
          }));
        }
        return;

      case "event.ingested":
        set((s) => {
          const prevSpace = s.spaces.find((sp) => sp.id === event.spaceId);
          const urgentEvents = event.events.filter((ev) => ev.isUrgent);
          if (urgentEvents.length > 0) {
            const first = urgentEvents[0]!;
            window.lila?.showNotification?.({
              title: `高优穿透提醒 · ${prevSpace?.name ?? "Lila"}`,
              body: first.title
                ? `${first.author}：${first.title}`
                : `${first.author}：${first.body.slice(0, 80)}`,
              spaceId: event.spaceId,
              view: "feed",
              eventId: first.id,
            });
          }
          return {
            spaces: updateActiveSpace(s.spaces, event.spaceId, (sp) => {
              const topicMap = new Map(sp.topics.map((t) => [t.id, t.name]));
              const incoming = event.events.map((ev) =>
                mapCoreEventToSpaceEvent(ev, topicMap),
              );
              const existingIds = new Set(sp.events.map((e) => e.id));
              const uniqueNew = incoming.filter((e) => !existingIds.has(e.id));
              return {
                ...sp,
                events: [...uniqueNew, ...sp.events].slice(0, 120),
              };
            }),
          };
        });
        return;

      case "schedule.updated":
        set((s) => ({
          spaces: updateActiveSpace(s.spaces, event.spaceId, (sp) => {
            const mapped = mapCoreScheduleToSpaceSchedule(event.schedule);
            const exists = sp.schedules.some((sc) => sc.id === mapped.id);
            return {
              ...sp,
              schedules: exists
                ? sp.schedules.map((sc) => (sc.id === mapped.id ? mapped : sc))
                : [...sp.schedules, mapped],
            };
          }),
        }));
        return;

      case "schedule.deleted":
        set((s) => ({
          spaces: updateActiveSpace(s.spaces, event.spaceId, (sp) => ({
            ...sp,
            schedules: sp.schedules.filter((sc) => sc.id !== event.scheduleId),
          })),
        }));
        return;
    }
  },

  loginChatGpt: async (signal, providerId) => {
    const { attempt, url } = await coreClient.request<{ attempt: string; url: string }>({
      type: "model.chatgpt.start", providerId,
    });
    const cancel = () => {
      void coreClient.request({ type: "model.chatgpt.cancel", attempt }).catch(() => {});
    };
    signal.addEventListener("abort", cancel, { once: true });
    try {
      signal.throwIfAborted();
      const target = new URL(url);
      if (target.origin !== "https://auth.openai.com" || target.pathname !== "/api/accounts/authorize" ||
          !await window.lila?.openExternal?.(url)) {
        throw new Error("无法打开系统浏览器，请从 Lila 桌面端重试。");
      }
      signal.throwIfAborted();
      const res = await coreClient.request<{ providerId: string; settings: ModelSettingsSnapshot }>({
        type: "model.chatgpt.finish", attempt,
      }, 185000);
      set((s) => ({
        ...applyModelSettings(s, res.settings),
        ...(res.settings.profiles.some((p) => p.profile === "lead" && p.providerId === res.providerId)
          ? { leadVerification: null } : {}),
      }));
      return res.providerId;
    } catch (error) {
      cancel();
      throw error;
    } finally {
      signal.removeEventListener("abort", cancel);
    }
  },

  logoutChatGpt: async (providerId) => {
    try {
      const { settings, revoked } = await coreClient.request<{
        settings: ModelSettingsSnapshot; revoked: boolean;
      }>({ type: "model.chatgpt.logout", providerId });
      set((s) => applyModelSettings(s, settings));
      toast.add(revoked
        ? { type: "info", title: "已退出 ChatGPT，保留本机账号记录" }
        : { type: "warning", title: "已在本机退出，远程撤销未确认", description: "请在 ChatGPT 设置中断开 Lila。" });
    } catch (error) {
      toast.add({ title: String(error), type: "error" });
    }
  },

  upsertModelProvider: async (input) => {
    try {
      const res = await coreClient.request<{
        providerId: string;
        settings: ModelSettingsSnapshot;
      }>({
        type: "model.provider.upsert",
        ...input,
      });
      set((s) => ({
        ...applyModelSettings(s, res.settings),
        ...(input.apiKey && res.settings.profiles.some((p) => p.profile === "lead" && p.providerId === res.providerId)
          ? { leadVerification: "untested" as const } : {}),
      }));
      toast.add({ title: `已保存模型服务商「${input.name}」`, type: "success" });
      return res.providerId;
    } catch (err) {
      toast.add({
        title: `保存失败：${err instanceof Error ? err.message : String(err)}`,
        type: "error",
      });
      return null;
    }
  },

  deleteModelProvider: async (providerId) => {
    try {
      const settings = await coreClient.request<ModelSettingsSnapshot>({
        type: "model.provider.delete",
        providerId,
      });
      set((s) => applyModelSettings(s, settings));
      toast.add({ title: "已移除模型服务商", type: "info" });
      return true;
    } catch (err) {
      toast.add({
        title: `删除失败：${err instanceof Error ? err.message : String(err)}`,
        type: "error",
      });
      return false;
    }
  },

  testModelProvider: async (input) => {
    const configuration = leadConfiguration(get().modelSettings);
    try {
      const result = await coreClient.request<ModelProviderTestResult>(
        {
          type: "model.provider.test",
          ...input,
        },
        25000,
      );
      const lead = get().modelSettings?.profiles.find((p) => p.profile === "lead");
      if (configuration === leadConfiguration(get().modelSettings) && lead &&
          input.providerId === lead.providerId && input.modelId === lead.modelId &&
          !input.apiKey && !input.kind && !input.baseUrl) {
        set({ leadVerification: result.ok ? "verified" : "failed" });
      }
      return result;
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  },

  listModelProviderModels: async (input) => {
    try {
      return await coreClient.request<ModelProviderModelsResult>(
        {
          type: "model.provider.models",
          ...input,
        },
        12000,
      );
    } catch (err) {
      return {
        models: [],
        error: err instanceof Error ? err.message : String(err),
      };
    }
  },

  updateModelProfile: async (input) => {
    try {
      const settings = await coreClient.request<ModelSettingsSnapshot>({
        type: "model.profile.update",
        ...input,
      });
      set((s) => applyModelSettings(s, settings));
      toast.add({ title: "已更新模型用途", type: "success" });
      return true;
    } catch (err) {
      toast.add({
        title: `更新失败：${err instanceof Error ? err.message : String(err)}`,
        type: "error",
      });
      return false;
    }
  },

  openSpaceSettings: (tab = "team") =>
    set({ view: "space-settings", spaceSettingsTab: tab, appSettingsOpen: false }),
  openAppSettings: (tab) =>
    set((s) => ({
      appSettingsOpen: true,
      appSettingsTab: tab ?? s.appSettingsTab,
      activeDialog: s.activeDialog === "cmd" ? null : s.activeDialog,
    })),
  openMemoriesView: (editMemId = null) =>
    set({ view: "memories", editingMemoryId: editMemId, appSettingsOpen: false }),

  sendMessage: () => {
    const state = get();
    if (blockOfflineWrite(state)) return;
    const spaceId = state.activeSpaceId;
    const draft = state.draftsBySpace[spaceId] ?? "";
    const quote = state.quoteBySpace[spaceId] ?? null;
    const composerAttachments = state.attachmentsBySpace[spaceId] ?? [];
    const trimmedDraft = draft.trim();
    if (composerAttachments.some((a) => a.status !== "ready" || !a.attachmentId)) {
      toast.add({ title: "请先完成附件上传，或移除失败的附件", type: "warning" });
      return;
    }
    const readyAttachments = composerAttachments.filter(
      (a) => a.status === "ready" && a.attachmentId,
    );
    if (
      (!trimmedDraft && !quote && readyAttachments.length === 0) ||
      state.sendingBySpace[spaceId]
    ) {
      return;
    }
    const text = formatQuotedMessageContent(quote, trimmedDraft);

    const currentSpace = state.spaces.find((s) => s.id === spaceId);
    if (!currentSpace) return;

    if (state.coreStatus === "connected") {
      if (state.modelSettings && !selectLeadProvider(state)?.hasSecret) return;
      const topicId = composerTopicId(state);
      if (topicId && !currentSpace.topics.some((topic) => topic.id === topicId)) return;
      const attachmentIds = readyAttachments.map((a) => a.attachmentId!);
      const sentLocalIds = new Set(readyAttachments.map((a) => a.localId));
      set((s) => ({ sendingBySpace: { ...s.sendingBySpace, [spaceId]: true } }));
      void coreClient
        .request({
          type: "message.send",
          spaceId,
          topicId,
          content: text,
          ...(attachmentIds.length > 0 ? { attachmentIds } : {}),
        })
        .then(() => {
          for (const att of readyAttachments) {
            if (att.previewUrl && att.previewUrl.startsWith("blob:")) {
              URL.revokeObjectURL(att.previewUrl);
            }
          }
          set((s) => {
            const clearDraft = s.draftsBySpace[spaceId] === draft;
            const clearQuote = s.quoteBySpace[spaceId] === quote;
            const nextDrafts = clearDraft
              ? { ...s.draftsBySpace, [spaceId]: "" }
              : s.draftsBySpace;
            const nextQuotes = clearQuote
              ? { ...s.quoteBySpace, [spaceId]: null }
              : s.quoteBySpace;
            const remainingAtts = (s.attachmentsBySpace[spaceId] ?? []).filter(
              (a) => !sentLocalIds.has(a.localId),
            );
            const nextAtts = { ...s.attachmentsBySpace };
            if (remainingAtts.length === 0) delete nextAtts[spaceId];
            else nextAtts[spaceId] = remainingAtts;
            if (clearDraft) persistDrafts(nextDrafts);
            if (clearQuote) persistQuotes(nextQuotes);
            return {
              ...(clearDraft ? { draftsBySpace: nextDrafts } : {}),
              ...(clearQuote ? { quoteBySpace: nextQuotes } : {}),
              attachmentsBySpace: nextAtts,
            };
          });
        })
        .catch((err) => {
          toast.add({
            title: "未能确认消息已发送",
            description: err instanceof Error ? err.message : String(err),
            type: "error",
          });
        })
        .finally(() => {
          set((s) => ({ sendingBySpace: { ...s.sendingBySpace, [spaceId]: false } }));
        });
      return;
    }

    if (window.lila) return;

    const topic = composerTopicId(state) ?? "all";

    const standaloneAttachments: MessageAttachment[] = readyAttachments.map((a) => ({
      id: a.attachmentId!,
      name: a.name,
      mediaType: a.mediaType,
      size: a.size,
      kind: a.kind,
    }));

    const userMsg: ThreadMessage = {
      id: `u-${Date.now()}`,
      topic,
      kind: "user",
      time: "刚刚",
      content: text,
      ...(standaloneAttachments.length > 0
        ? { attachments: standaloneAttachments }
        : {}),
    };

    set((s) => {
      const nextDrafts = { ...s.draftsBySpace, [spaceId]: "" };
      const nextQuotes = { ...s.quoteBySpace, [spaceId]: null };
      const nextAtts = { ...s.attachmentsBySpace };
      delete nextAtts[spaceId];
      persistDrafts(nextDrafts);
      persistQuotes(nextQuotes);
      return {
        draftsBySpace: nextDrafts,
        quoteBySpace: nextQuotes,
        attachmentsBySpace: nextAtts,
        spaces: updateActiveSpace(s.spaces, spaceId, (sp) => ({
          ...sp,
          messages: [...sp.messages, userMsg],
        })),
      };
    });

    const isDispatch = text.includes("工程师") || text.includes("排查");
    setTimeout(() => {
      set((latest) => ({
        spaces: updateActiveSpace(latest.spaces, spaceId, (s) => ({
          ...s,
          messages: [
            ...s.messages,
            {
              id: `l-${Date.now()}`,
              topic,
              kind: "lead",
              author: "Lila",
              tag: isDispatch ? "已异步派单" : "回复",
              time: "刚刚",
              paragraphs: [
                isDispatch
                  ? "已拆单交给工程师在后台隔离上下文中排查，期间你可以继续在这里聊其他事务。"
                  : "已检索历史记录：当前 WhatsApp 无新增高优未读；上周和陈总确认的商城上线底线日期为本周五 18:00。",
              ],
            },
          ],
        })),
      }));
    }, 360);
  },

  abortStreaming: () => {
    const state = get();
    if (state.coreStatus !== "connected") return;
    void coreClient
      .request({
        type: "message.abort",
        spaceId: state.activeSpaceId,
      })
      .catch(() => undefined);
  },

  retryMessage: (messageId) => {
    const state = get();
    if (state.coreStatus !== "connected") return;
    void coreClient
      .request({
        type: "message.retry",
        spaceId: state.activeSpaceId,
        messageId,
      })
      .catch((err) => {
        toast.add({
          title: `重试失败：${err instanceof Error ? err.message : String(err)}`,
          type: "error",
        });
      });
  },

  updateMessageTopic: (messageId, topicId) => {
    const state = get();
    if (blockOfflineWrite(state)) return;
    if (state.coreStatus === "connected") {
      void coreClient
        .request({
          type: "message.update_topic",
          spaceId: state.activeSpaceId,
          messageId,
          topicId,
        })
        .then(() => {
          toast.add({ title: "已更新消息归属主题", type: "success" });
        })
        .catch((err) => {
          toast.add({
            title: `更新主题失败：${err instanceof Error ? err.message : String(err)}`,
            type: "error",
          });
        });
      return;
    }
    set((s) => ({
      spaces: updateActiveSpace(s.spaces, s.activeSpaceId, (sp) => ({
        ...sp,
        messages: sp.messages.map((m) =>
          m.id === messageId ? { ...m, topic: topicId ?? "all" } : m,
        ),
      })),
    }));
  },

  updatePendingDraft: (pid, draft) =>
    set((s) => ({
      spaces: updateActiveSpace(s.spaces, s.activeSpaceId, (sp) => ({
        ...sp,
        pendingItems: sp.pendingItems.map((p) => {
          if (p.id !== pid) return p;
          const primaryKey =
            p.fields?.find((f) => f.editable && f.fieldKey === "body")?.fieldKey ??
            p.fields?.find((f) => f.editable && f.fieldKey === "text")?.fieldKey ??
            p.fields?.find((f) => f.editable && f.fieldKey)?.fieldKey;
          return {
            ...p,
            draft,
            edited: true,
            ...(primaryKey
              ? { fieldEdits: { ...p.fieldEdits, [primaryKey]: draft } }
              : {}),
          };
        }),
      })),
    })),

  updatePendingPrTitle: (pid, prTitle) =>
    set((s) => ({
      spaces: updateActiveSpace(s.spaces, s.activeSpaceId, (sp) => ({
        ...sp,
        pendingItems: sp.pendingItems.map((p) =>
          p.id === pid
            ? {
                ...p,
                prTitle,
                edited: true,
                fieldEdits: { ...p.fieldEdits, title: prTitle },
              }
            : p,
        ),
      })),
    })),

  updatePendingField: (pid, fieldKey, value) =>
    set((s) => ({
      spaces: updateActiveSpace(s.spaces, s.activeSpaceId, (sp) => ({
        ...sp,
        pendingItems: sp.pendingItems.map((p) => {
          if (p.id !== pid) return p;
          return {
            ...p,
            edited: true,
            fieldEdits: { ...p.fieldEdits, [fieldKey]: value },
            ...(fieldKey === "title" ? { prTitle: value } : {}),
            ...(fieldKey === "body" || fieldKey === "text" || fieldKey === "notes"
              ? { draft: value }
              : {}),
          };
        }),
      })),
    })),

  resolvePending: (pid, decision, extra) => {
    const state = get();
    if (blockOfflineWrite(state)) return;
    if (state.resolvingPendingIds[pid]) return;
    const space = state.spaces.find((s) => s.id === state.activeSpaceId);
    const pending = space?.pendingItems.find((p) => p.id === pid);
    if (pending && !space?.messages.some((m) => m.kind === "approval" && m.pendingId === pid))
      set({ detachedReceiptId: pid });
    if (!pending || pending.status !== "pending") return;

    if (state.coreStatus === "connected") {
      set((s) => ({
        resolvingPendingIds: { ...s.resolvingPendingIds, [pid]: true },
      }));
      const { decisionSuffix, payload: responsePayload } =
        buildPendingResolvePayload(pending, extra);
      const effectiveDecision =
        decision === "approved" && decisionSuffix === "edited"
          ? "edited_approved"
          : decision;

      void coreClient
        .request<{ item?: CorePendingItem; output?: unknown }>({
          type: "pending.resolve",
          pendingId: pid,
          decision: effectiveDecision,
          response: responsePayload,
        })
        .then((res) => {
          if (!res.item || res.item.id !== pid) throw new Error("未收到操作回执");
          get().handleCoreEvent({
            kind: "event", type: "pending.updated", spaceId: state.activeSpaceId, item: res.item,
          });
          const updatedItem = mapCorePendingToUiPending(res.item);
          if (updatedItem.executionStatus === "failed") {
            toast.add({ title: updatedItem.executionError || "操作执行失败", type: "error" });
            return;
          }
          if (decision === "approved" && updatedItem.executionStatus !== "succeeded") {
            toast.add({ title: "已提交确认，等待执行结果", type: "info" });
            return;
          }
          toast.add({
            title:
              decision === "answered"
                ? `已回复：${pending.title}`
                : decision === "approved"
                  ? `${resolveSuccessLabel(updatedItem)}：${pending.title}`
                  : "已驳回该动作，未产生外部写入",
            type: decision === "rejected" ? "info" : "success",
          });
        })
        .catch(async (err) => {
          if (isDesktopOffline(get()) || /timeout|超时|断开|disconnect|未收到操作回执/i.test(String(err))) {
            toast.add({ title: "结果尚未确认，请先核对执行记录，避免重复提交", type: "warning" });
            if (!isDesktopOffline(get())) await get().openSpaceFromCore(state.activeSpaceId);
            return;
          }
          toast.add({
            title:
              decision === "approved"
                ? `外部操作提交失败：${err instanceof Error ? err.message : String(err)}`
                : `处理待拍板项失败：${err instanceof Error ? err.message : String(err)}`,
            type: "error",
          });
        })
        .finally(() => {
          set((s) => {
            const next = { ...s.resolvingPendingIds };
            delete next[pid];
            return { resolvingPendingIds: next };
          });
        });
      return;
    }

    const mappedDecision: "approved" | "rejected" =
      decision === "rejected" ? "rejected" : "approved";

    set((s) => {
      const nextDrawerSteps =
        pid === "p-gh-1" && mappedDecision === "approved"
          ? s.drawerSteps.map((st, idx) =>
              idx === 4
                ? { done: true, text: "已推送分支并创建 GitHub PR #419" }
                : st,
            )
          : s.drawerSteps;

      const nextSpaces = updateActiveSpace(s.spaces, s.activeSpaceId, (sp) => {
        const nextPending = sp.pendingItems.map((p) =>
          p.id === pid
            ? {
                ...p,
                status: mappedDecision,
                executionStatus:
                  mappedDecision === "approved" ? ("succeeded" as const) : undefined,
              }
            : p,
        );

        if (pid === "p-gh-1" && mappedDecision === "approved") {
            return {
              ...sp,
              pendingItems: nextPending,
              bots: sp.bots.map((b) =>
                b.id === "eng"
                  ? {
                      ...b,
                      busy: false,
                      status: "已完成",
                      tone: "success",
                      progress: 100,
                      taskDesc: "PR #419 已创建，CI 运行中",
                    }
                  : b,
              ),
              artifacts: [
                {
                  id: `art-pr-${Date.now()}`,
                  topic: "mall",
                  title: "GitHub PR #419 · 合并并发刷新",
                  meta: "刚刚创建",
                  action: "sheet",
                },
                ...sp.artifacts,
              ],
              messages: [
                ...sp.messages,
                {
                  id: `m-done-${Date.now()}`,
                  topic: "mall",
                  kind: "lead",
                  author: "Lila",
                  tag: "任务完结",
                  time: "刚刚",
                  paragraphs: [
                    "工程师已完成任务：分支已推送并创建 GitHub PR #419。",
                  ],
                  memoryNote: {
                    memoryId: "mem-2",
                    text: "已自动沉淀空间记忆：商城登录并发刷新修复记录（PR #419）",
                  },
                },
              ],
            };
          }

          return { ...sp, pendingItems: nextPending };
        });
      syncDesktopBadge(nextSpaces);
      return {
        drawerSteps: nextDrawerSteps,
        spaces: nextSpaces,
      };
    });

    if (pid === "p-gh-1" && decision === "approved") {
      toast.add({ title: "已执行：GitHub PR #419 创建成功", type: "success" });
    } else if (decision === "approved") {
      toast.add({ title: `已确认并发送：${pending.title}`, type: "success" });
    } else {
      toast.add({ title: "已驳回该动作，未产生外部写入", type: "info" });
    }
  },

  addSteerStep: async (text) => {
    const state = get();
    const instruction = text.trim();
    if (!instruction || !state.activeTaskId || blockOfflineWrite(state)) return false;
    if (state.coreStatus === "connected") {
      try {
        await coreClient.request({ type: "task.steer", taskId: state.activeTaskId, instruction });
      } catch (err) {
        toast.add({ title: "补充要求未提交", description: String(err), type: "error" });
        return false;
      }
    } else {
      set((s) => ({
        drawerSteps: [...s.drawerSteps, { done: false, text: "补充要求：" + instruction }],
      }));
    }
    toast.add({ title: "已提交补充要求", type: "success" });
    return true;
  },

  toggleScope: (scopeId, options) => {
    const state = get();
    if (blockOfflineWrite(state)) return;
    const space = state.spaces.find((s) => s.id === state.activeSpaceId);
    const target = space?.scopes.find((sc) => sc.id === scopeId);
    if (!target) return;
    const nextEnabled =
      options?.enabled !== undefined ? options.enabled : !target.enabled;
    if (nextEnabled === target.enabled) return;
    if (state.coreStatus === "connected") {
      void coreClient
        .request({
          type: "workspace.scope.toggle",
          spaceId: state.activeSpaceId,
          scopeId,
          enabled: nextEnabled,
        })
        .then(() => {
          if (!options?.silent) {
            toast.add({
              title: `${target.name} 已${nextEnabled ? "启用" : "停用"}`,
              type: "info",
            });
          }
        })
        .catch((err) => {
          toast.add({
            title: `切换失败：${err instanceof Error ? err.message : String(err)}`,
            type: "error",
          });
        });
      return;
    }
    set((s) => ({
      spaces: updateActiveSpace(s.spaces, s.activeSpaceId, (sp) => ({
        ...sp,
        scopes: sp.scopes.map((sc) =>
          sc.id === scopeId ? { ...sc, enabled: nextEnabled } : sc,
        ),
      })),
    }));
    if (!options?.silent) {
      toast.add({
        title: `${target.name} 已${nextEnabled ? "启用" : "停用"}`,
        type: "info",
      });
    }
  },

  toggleSchedule: (schedId) => {
    const state = get();
    if (blockOfflineWrite(state)) return;
    const space = state.spaces.find((s) => s.id === state.activeSpaceId);
    const target = space?.schedules.find((sc) => sc.id === schedId);
    if (!target) return;
    if (state.coreStatus === "connected") {
      void coreClient
        .request({
          type: "schedule.toggle",
          spaceId: state.activeSpaceId,
          scheduleId: schedId,
          enabled: !target.enabled,
        })
        .then(() => {
          toast.add({
            title: `${target.name} 已${!target.enabled ? "启用" : "暂停"}`,
            type: "info",
          });
        })
        .catch((err) => {
          toast.add({
            title: `更新失败：${err instanceof Error ? err.message : String(err)}`,
            type: "error",
          });
        });
      return;
    }
    set((s) => ({
      spaces: updateActiveSpace(s.spaces, s.activeSpaceId, (sp) => ({
        ...sp,
        schedules: sp.schedules.map((sc) =>
          sc.id === schedId ? { ...sc, enabled: !sc.enabled } : sc,
        ),
      })),
    }));
    toast.add({
      title: `${target.name} 已${!target.enabled ? "启用" : "暂停"}`,
      type: "info",
    });
  },

  updateSpaceName: (name) => {
    const trimmed = name.trim();
    if (!trimmed) return;
    const state = get();
    if (blockOfflineWrite(state)) return;
    if (state.coreStatus === "connected") {
      void coreClient
        .request({
          type: "space.update",
          spaceId: state.activeSpaceId,
          name: trimmed,
        })
        .then(() => {
          toast.add({ title: `空间名称已更新为「${trimmed}」`, type: "success" });
        })
        .catch((err) => {
          toast.add({
            title: `更新失败：${err instanceof Error ? err.message : String(err)}`,
            type: "error",
          });
        });
      return;
    }
    set((s) => ({
      spaces: updateActiveSpace(s.spaces, s.activeSpaceId, (sp) => ({
        ...sp,
        name: trimmed,
      })),
    }));
    toast.add({ title: `空间名称已更新为「${trimmed}」`, type: "success" });
  },

  updateSpaceDescription: (description) => {
    const trimmed = description.trim();
    const state = get();
    if (blockOfflineWrite(state)) return;
    if (state.coreStatus === "connected") {
      void coreClient
        .request({
          type: "space.update",
          spaceId: state.activeSpaceId,
          description: trimmed || null,
        })
        .then(() => {
          toast.add({ title: "空间描述已保存", type: "success" });
        })
        .catch((err) => {
          toast.add({
            title: `更新描述失败：${err instanceof Error ? err.message : String(err)}`,
            type: "error",
          });
        });
      return;
    }
    set((s) => ({
      spaces: updateActiveSpace(s.spaces, s.activeSpaceId, (sp) => ({
        ...sp,
        description: trimmed,
      })),
    }));
    toast.add({ title: "空间描述已保存", type: "success" });
  },

  archiveSpace: async (spaceId) => {
    const state = get();
    if (blockOfflineWrite(state)) return false;
    if (state.spaces.length <= 1) {
      toast.add({ title: "至少需要保留一个活跃空间", type: "error" });
      return false;
    }
    if (state.coreStatus === "connected") {
      try {
        await coreClient.request({
          type: "space.archive",
          spaceId,
        });
        toast.add({ title: "空间已归档", type: "info" });
        return true;
      } catch (err) {
        toast.add({
          title: `归档空间失败：${err instanceof Error ? err.message : String(err)}`,
          type: "error",
        });
        return false;
      }
    }
    set((s) => {
      const remaining = s.spaces.filter((sp) => sp.id !== spaceId);
      const nextActiveId =
        s.activeSpaceId === spaceId ? remaining[0]!.id : s.activeSpaceId;
      return {
        spaces: remaining,
        activeSpaceId: nextActiveId,
        activeTopic: "all",
        view: "chat",
      };
    });
    toast.add({ title: "空间已归档", type: "info" });
    return true;
  },

  updateSpaceScope: async (scopeId, patch) => {
    const state = get();
    if (blockOfflineWrite(state)) return false;
    if (state.coreStatus === "connected") {
      try {
        await coreClient.request({
          type: "space.scope.update",
          spaceId: state.activeSpaceId,
          scopeId,
          ...patch,
        });
        toast.add({ title: "数据源配置已更新", type: "success" });
        return true;
      } catch (err) {
        toast.add({
          title: `更新数据源失败：${err instanceof Error ? err.message : String(err)}`,
          type: "error",
        });
        return false;
      }
    }
    set((s) => ({
      spaces: updateActiveSpace(s.spaces, s.activeSpaceId, (sp) => ({
        ...sp,
        scopes: sp.scopes.map((sc) =>
          sc.id === scopeId
            ? {
                ...sc,
                topicId:
                  patch.topicId !== undefined ? patch.topicId : sc.topicId,
                urgentKeywords:
                  patch.urgentKeywords !== undefined
                    ? patch.urgentKeywords
                    : sc.urgentKeywords,
              }
            : sc,
        ),
      })),
    }));
    toast.add({ title: "数据源配置已更新", type: "success" });
    return true;
  },

  addTopic: async (name) => {
    const trimmed = name.trim();
    const state = get();
    if (!trimmed || blockOfflineWrite(state)) return false;
    if (state.coreStatus === "connected") {
      try {
        await coreClient.request({
          type: "topic.upsert",
          spaceId: state.activeSpaceId,
          name: trimmed,
        });
        toast.add({ title: `已新增主题「${trimmed}」`, type: "success" });
        return true;
      } catch (err) {
        toast.add({ title: "新增主题失败", description: String(err), type: "error" });
        return false;
      }
    }
    set((s) => ({
      spaces: updateActiveSpace(s.spaces, s.activeSpaceId, (sp) => ({
        ...sp,
        topics: [...sp.topics, { id: `t-${Date.now()}`, name: trimmed, dot: "info" }],
      })),
    }));
    toast.add({ title: `已新增主题「${trimmed}」`, type: "success" });
    return true;
  },

  archiveTopic: (topicId) => {
    const state = get();
    if (blockOfflineWrite(state)) return;
    if (state.coreStatus === "connected") {
      void coreClient
        .request({
          type: "topic.archive",
          spaceId: state.activeSpaceId,
          topicId,
        })
        .then(() => {
          toast.add({ title: "已归档该主题", type: "info" });
        })
        .catch((err) => {
          toast.add({
            title: `归档主题失败：${err instanceof Error ? err.message : String(err)}`,
            type: "error",
          });
        });
      return;
    }
    set((s) => ({
      activeTopic: s.activeTopic === topicId ? "all" : s.activeTopic,
      spaces: updateActiveSpace(s.spaces, s.activeSpaceId, (sp) => ({
        ...sp,
        topics: sp.topics.filter((t) => t.id !== topicId),
      })),
    }));
    toast.add({ title: "已归档该主题", type: "info" });
  },

  addBot: (tpl) => {
    const state = get();
    if (blockOfflineWrite(state)) return;
    const sp = state.spaces.find((s) => s.id === state.activeSpaceId);
    if (state.coreStatus === "connected") {
      const roleKey =
        tpl.roleKey ??
        (tpl.name.includes("工程")
          ? "engineer"
          : tpl.name.includes("调研")
            ? "researcher"
            : "ops");
      const executorKind: BotExecutorKind =
        tpl.executorKind ?? (roleKey === "engineer" ? "pi_coding" : "builtin");
      const modelProfile: ModelProfileKey =
        tpl.modelProfile ??
        (roleKey === "engineer" ? "worker_coding" : "worker_reasoning");

      set({ activeDialog: null });
      void coreClient
        .request({
          type: "bot.upsert",
          spaceId: state.activeSpaceId,
          roleKey,
          name: tpl.name,
          executorKind,
          executorConfig: tpl.executorConfig ?? null,
          modelProfile,
        })
        .then(() => {
          toast.add({
            title: `已将「${tpl.name}」加入「${sp?.name ?? ""}」空间`,
            type: "success",
          });
        })
        .catch((err) => {
          toast.add({
            title: `添加成员失败：${err instanceof Error ? err.message : String(err)}`,
            type: "error",
          });
        });
      return;
    }

    set((s) => ({
      activeDialog: null,
      spaces: updateActiveSpace(s.spaces, s.activeSpaceId, (space) => ({
        ...space,
        bots: [
          ...space.bots,
          {
            id: `bot-${Date.now()}`,
            name: tpl.name,
            role: tpl.role,
            roleKey: tpl.roleKey,
            executorKind: tpl.executorKind,
            executorConfig: tpl.executorConfig ?? null,
            status: "空闲",
            tone: "muted",
            busy: false,
            avatar: tpl.avatar,
            progress: null,
          },
        ],
      })),
    }));
    toast.add({
      title: `已将「${tpl.name}」加入「${sp?.name ?? ""}」空间`,
      type: "success",
    });
  },

  removeBot: (botId) => {
    const state = get();
    if (blockOfflineWrite(state)) return;
    if (state.coreStatus === "connected") {
      void coreClient
        .request({
          type: "bot.delete",
          spaceId: state.activeSpaceId,
          botId,
        })
        .then(() => {
          toast.add({ title: "已将该成员移出当前空间", type: "info" });
        })
        .catch((err) => {
          toast.add({
            title: `移出成员失败：${err instanceof Error ? err.message : String(err)}`,
            type: "error",
          });
        });
      return;
    }
    set((s) => ({
      spaces: updateActiveSpace(s.spaces, s.activeSpaceId, (sp) => ({
        ...sp,
        bots: sp.bots.filter((b) => b.id !== botId),
      })),
    }));
    toast.add({ title: "已将该成员移出当前空间", type: "info" });
  },

  createSpace: (templateName, templateId) => {
    const state = get();
    if (blockOfflineWrite(state)) return;
    if (state.coreStatus === "connected") {
      void coreClient
        .request<{ space: CoreSpace }>({
          type: "space.create",
          name: templateName,
          templateId,
        })
        .then(async ({ space }) => {
          set({
            activeDialog: null,
            activeSpaceId: space.id,
            activeTopic: "all",
            view: "chat",
            appSettingsOpen: false,
          });
          await get().openSpaceFromCore(space.id);
          toast.add({ title: `已创建空间「${space.name}」`, type: "success" });
        })
        .catch((err) => {
          toast.add({
            title: `创建空间失败：${err instanceof Error ? err.message : String(err)}`,
            type: "error",
          });
        });
      return;
    }

    const id = `s-${Date.now()}`;
    const nextSpace: WorkspaceSpace = {
      id,
      name: templateName,
      icon: "space",
      description: "新建永续空间，上下文与数据源独立隔离。",
      topics: [{ id: "all", name: "全部主题", dot: "muted" }],
      scopes: [],
      events: [],
      schedules: [],
      bots: [
        {
          id: `lead-${id}`,
          name: "Lila",
          role: "主助手 · DeepSeek-V3",
          status: "在线",
          tone: "success",
          busy: false,
          avatar: "L",
          progress: null,
        },
      ],
      artifacts: [],
      messages: [
        {
          id: `m-${id}`,
          topic: "all",
          kind: "lead",
          author: "Lila",
          tag: "空间已建立",
          time: "刚刚",
          paragraphs: [
            `「${templateName}」空间已创建。可在左侧「数据源」勾选专属范围，或直接开始对话。`,
          ],
        },
      ],
      pendingItems: [],
      memories: [],
    };
    set((s) => ({
      spaces: [...s.spaces, nextSpace],
      activeSpaceId: id,
      activeTopic: "all",
      view: "chat",
      appSettingsOpen: false,
      activeDialog: null,
    }));
    toast.add({ title: `已创建空间「${templateName}」`, type: "success" });
  },

  addMemory: (topic = get().activeTopic) => {
    const topicId = topic !== "all" ? topic : null;
    set({
      editingMemoryId: null,
      draftMemory: { topicId },
    });
  },

  cancelDraftMemory: () => set({ draftMemory: null }),

  upsertMemory: async (input, options) => {
    const state = get();
    if (blockOfflineWrite(state)) return null;
    if (input.content.length > MEMORY_LIMITS.content || input.title.length > MEMORY_LIMITS.title) {
      toast.add({ title: "记忆正文最多 4,000 字，标题最多 120 字", type: "warning" });
      return null;
    }
    if (state.coreStatus === "connected") {
      try {
        const { memory } = await coreClient.request<{ memory: CoreSpaceMemory }>({
          type: "memory.upsert",
          spaceId: state.activeSpaceId,
          ...input,
        });
        if (!memory?.id) throw new Error("未收到保存回执");
        if (!options?.quick && get().activeSpaceId === state.activeSpaceId && get().editingMemoryId === state.editingMemoryId &&
            get().draftMemory === state.draftMemory) {
          set({ editingMemoryId: null, draftMemory: null });
        }
        if (!options?.quick) toast.add({ title: "空间记忆已保存", type: "success" });
        return memory.id;
      } catch (err) {
        toast.add({
          title: `保存记忆失败：${err instanceof Error ? err.message : String(err)}`,
          type: "error",
        });
      }
      return null;
    }

    const id = input.id ?? `mem-${Date.now()}`;
    set((s) => ({
      ...(!options?.quick ? { editingMemoryId: null, draftMemory: null } : {}),
      spaces: updateActiveSpace(s.spaces, s.activeSpaceId, (sp) => {
        const next: SpaceMemory = {
          id,
          topic: input.topicId ?? "all",
          category: input.category,
          catLabel: MEMORY_CATEGORY_LABELS[input.category],
          tone: input.pinned ? "info" : "muted",
          title: input.title,
          content: input.content,
          pinned: Boolean(input.pinned),
          updatedBy: "user",
        };
        const exists = sp.memories.some((m) => m.id === id);
        return {
          ...sp,
          memories: exists
            ? sp.memories.map((m) => (m.id === id ? next : m))
            : [next, ...sp.memories],
        };
      }),
    }));
    if (!options?.quick) toast.add({ title: "空间记忆已保存", type: "success" });
    return id;
  },

  saveMemory: (memId, content) => {
    const trimmed = content.trim();
    const state = get();
    if (blockOfflineWrite(state)) return;
    if (!trimmed) {
      set({ editingMemoryId: null });
      return;
    }
    const space = state.spaces.find((s) => s.id === state.activeSpaceId);
    const existing = space?.memories.find((m) => m.id === memId);
    if (state.coreStatus === "connected") {
      if (!existing) return;
      void get().upsertMemory({
        id: memId,
        topicId: existing.topic === "all" ? null : existing.topic,
        category: existing.category ?? "rule",
        title: existing.title,
        content: trimmed,
        pinned: existing.pinned,
      });
      return;
    }
    set((s) => ({
      editingMemoryId: null,
      spaces: updateActiveSpace(s.spaces, s.activeSpaceId, (sp) => ({
        ...sp,
        memories: sp.memories.map((m) =>
          m.id === memId ? { ...m, content: trimmed } : m,
        ),
      })),
    }));
    toast.add({ title: "空间记忆已保存", type: "success" });
  },

  togglePinMemory: (memId) => {
    const state = get();
    if (blockOfflineWrite(state)) return;
    const space = state.spaces.find((s) => s.id === state.activeSpaceId);
    const existing = space?.memories.find((m) => m.id === memId);
    if (!existing) return;
    if (state.coreStatus === "connected") {
      void coreClient
        .request({
          type: "memory.upsert",
          spaceId: state.activeSpaceId,
          id: existing.id,
          topicId: existing.topic === "all" ? null : existing.topic,
          category: existing.category ?? "rule",
          title: existing.title,
          content: existing.content,
          pinned: !existing.pinned,
        })
        .catch((err) => {
          toast.add({
            title: `更新置顶失败：${err instanceof Error ? err.message : String(err)}`,
            type: "error",
          });
        });
      return;
    }
    set((s) => ({
      spaces: updateActiveSpace(s.spaces, s.activeSpaceId, (sp) => ({
        ...sp,
        memories: sp.memories.map((m) =>
          m.id === memId ? { ...m, pinned: !m.pinned } : m,
        ),
      })),
    }));
  },

  deleteMemory: (memId) => {
    const state = get();
    if (blockOfflineWrite(state)) return;
    if (state.coreStatus === "connected") {
      void coreClient
        .request({
          type: "memory.delete",
          spaceId: state.activeSpaceId,
          memoryId: memId,
        })
        .then(() => {
          toast.add({ title: "已删除该记忆条目", type: "info" });
        })
        .catch((err) => {
          toast.add({
            title: `删除记忆失败：${err instanceof Error ? err.message : String(err)}`,
            type: "error",
          });
        });
      return;
    }
    set((s) => ({
      spaces: updateActiveSpace(s.spaces, s.activeSpaceId, (sp) => ({
        ...sp,
        memories: sp.memories.filter((m) => m.id !== memId),
      })),
    }));
    toast.add({ title: "已删除该记忆条目", type: "info" });
  },

  searchSpaceHistory: async (spaceId, query) => {
    const trimmed = query.trim();
    if (!trimmed) return { messages: [], memories: [] };
    return coreClient.request<SpaceHistorySearchResult>({
      type: "space.search_history",
      spaceId,
      query: trimmed,
      limit: 12,
    });
  },
}));

export function composerTopicId(state: WorkspaceStore): string | null {
  const topic = state.draftTopics[state.activeSpaceId] ?? state.activeTopic;
  return topic === "all" ? null : topic;
}

// Follow the draft across navigation, independently of the visible filter.
useWorkspaceStore.subscribe((state, previous) => {
  if (state.queuedMessagesBySpace !== previous.queuedMessagesBySpace && !writeQueue(state.queuedMessagesBySpace)) {
    toast.add({ title: "待发消息暂时只能保留到本次窗口关闭", type: "warning" });
  }
  if (state.rightClosedUserOverride && (state.rightClosed !== previous.rightClosed || !previous.rightClosedUserOverride))
    savePreference("right-closed", state.rightClosed);
  if (state.draftTopics !== previous.draftTopics) savePreference("draft-topics", state.draftTopics);
  if (state.draftsBySpace === previous.draftsBySpace && state.quoteBySpace === previous.quoteBySpace &&
      state.attachmentsBySpace === previous.attachmentsBySpace) return;
  const topics = { ...state.draftTopics };
  let changed = false;
  for (const id of new Set([...Object.keys(topics), state.activeSpaceId])) {
    const hasContent = Boolean(state.draftsBySpace[id] || state.quoteBySpace[id] || state.attachmentsBySpace[id]?.length);
    if (hasContent && topics[id] === undefined && id === state.activeSpaceId) {
      topics[id] = state.activeTopic;
      changed = true;
    } else if (!hasContent && topics[id] !== undefined) {
      delete topics[id];
      changed = true;
    }
  }
  if (changed) useWorkspaceStore.setState({ draftTopics: topics });
});

export function selectRightClosed(s: WorkspaceStore) {
  return s.compactLayout ? !s.statusOpen : s.rightClosed;
}

export function useActiveSpace(): WorkspaceSpace {
  return useWorkspaceStore(
    (s) => s.spaces.find((sp) => sp.id === s.activeSpaceId) ?? s.spaces[0]!,
  );
}

export function selectLeadProvider(state: WorkspaceStore) {
  const settings = state.modelSettings;
  const space = state.spaces.find((item) => item.id === state.activeSpaceId);
  const leadBot = space?.bots.find((bot) => bot.isLead);
  const overrideProviderId = leadBot?.executorConfig?.modelOverride?.providerId;
  if (overrideProviderId) {
    const overrideProvider = settings?.providers.find(
      (provider) => provider.id === overrideProviderId,
    );
    if (overrideProvider) return overrideProvider;
  }
  const profile = leadBot?.modelProfile ?? "lead";
  const binding = settings?.profiles.find((item) => item.profile === profile);
  return settings?.providers.find((provider) => provider.id === binding?.providerId);
}
