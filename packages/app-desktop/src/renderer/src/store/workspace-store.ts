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
  MessageSummary as CoreMessageSummary,
  ModelProfileKey,
  ModelProviderKind,
  ModelProviderModelsResult,
  ModelProviderTestResult,
  ModelSettingsSnapshot,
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
import { toast } from "@/components/ui/toast";
import { coreClient, type CoreConnectionState } from "@/lib/core-client";

export type ViewMode =
  | "chat"
  | "feed"
  | "memories"
  | "scopes"
  | "space-settings";

export type SpaceSettingsTab = "team" | "schedules" | "general";
export type AppSettingsTab = "accounts" | "tools" | "models" | "appearance";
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
  id: string;
  name: string;
  cron: string;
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
  diffFile?: string;
  diffAdd?: number;
  diffDel?: number;
  diffTests?: string;
  warning: string;
  status: "pending" | "approved" | "rejected";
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

const INITIAL_SPACES: WorkspaceSpace[] = [
  {
    id: "work",
    name: "工作",
    icon: "space",
    description: "统筹日常多项目事务、跨系统消息汇总与本地研发任务。",
    topics: [
      { id: "all", name: "全部主题", dot: "muted" },
      { id: "mall", name: "商城改版", dot: "warning" },
      { id: "bi", name: "数据看板", dot: "info" },
      { id: "general", name: "日常通用", dot: "muted" },
    ],
    scopes: [
      { id: "sc-1", icon: "whatsapp", name: "WhatsApp · 客户对接群", detail: "高优穿透：陈总（VIP）", dot: "success", enabled: true },
      { id: "sc-2", icon: "github", name: "GitHub · acme/commerce-app", detail: "增量同步 PR / Issue / CI", dot: "info", enabled: true },
      { id: "sc-3", icon: "asana", name: "Asana · Q4 产品研发总看板", detail: "每 10 分钟同步任务变更", dot: "warning", enabled: true },
      { id: "sc-4", icon: "mail", name: "工作邮箱 · INBOX", detail: "IMAP 增量拉取", dot: "success", enabled: true },
      { id: "sc-5", icon: "folder", name: "本地工作区 · ~/code/commerce-app", detail: "OS 沙箱写保护", dot: "muted", enabled: true },
    ],
    events: [
      { id: "ev-1", source: "WhatsApp", icon: "whatsapp", time: "10:02", author: "陈总（VIP）", urgent: true, topicName: "商城改版", title: "测试环境并发刷新偶尔掉登录态", body: "刚测试同事反馈多开标签页刷新会踢回登录页，今天下午前能修复上线吗？" },
      { id: "ev-2", source: "GitHub", icon: "github", time: "09:46", author: "ci-bot", urgent: false, topicName: "商城改版", title: "PR #418 CI Checks Passed", body: "acme/commerce-app 分支构建与 42 项集成测试通过，等待合入登录后置修复。" },
      { id: "ev-3", source: "Asana", icon: "asana", time: "09:20", author: "周磊", urgent: false, topicName: "商城改版", title: "任务「支付回调压测」截止时间更新", body: "截止时间由周五调整为明天 18:00，与数据看板导出接口共用同一后端小组排期。" },
      { id: "ev-4", source: "Email", icon: "mail", time: "09:05", author: "林楠", urgent: false, topicName: "数据看板", title: "新版 Q4 核心指标口径表格（请确认）", body: "附件更新了复购率与留存率 SQL 口径，请确认对外看板是否统一剔除内部测试单。" },
      { id: "ev-5", source: "Asana", icon: "asana", time: "昨天 19:15", author: "张明", urgent: false, topicName: "数据看板", title: "周报导出接口移至「待评审」", body: "已完成 CSV 流式导出改造，百万行耗时从 28s 降至 4.2s。" },
      { id: "ev-6", source: "WhatsApp", icon: "whatsapp", time: "昨天 17:40", author: "客户对接群 · 小吴", urgent: false, topicName: "日常通用", title: "周五下午例行对账会议时间确认", body: "暂定周五 15:00 腾讯会议同步上线清单，已静默归档。" },
    ],
    schedules: [
      { id: "s1", name: "工作日早报", cron: "09:30", desc: "汇总昨晚至今 WhatsApp / Email / Asana / GitHub 增量，按项目分组呈现", enabled: true },
      { id: "s2", name: "下班前晚报", cron: "18:00", desc: "盘点当日未处理待拍板项、即将逾期的 Asana 任务与当日代码提交", enabled: true },
      { id: "s3", name: "高优联系人即时提醒", cron: "实时触发", desc: "仅当陈总等标记的高优联系人发来 WhatsApp 或邮件时立刻提醒，其余静默入库", enabled: true },
    ],
    bots: [
      { id: "lead", name: "Lila", role: "主助手 · DeepSeek-V3", status: "在线", tone: "success", busy: false, avatar: "L", progress: null },
      { id: "eng", name: "工程师", role: "pi-coding-agent · 沙箱", status: "待确认 PR", tone: "warning", busy: true, taskTitle: "修复商城登录态刷新超时 Bug", taskDesc: "单测通过 14/14 · 等待确认推送 PR", avatar: "工", progress: 88 },
      { id: "ops", name: "事务专员", role: "DeepSeek-R1 · 梳理", status: "空闲", tone: "muted", busy: false, avatar: "事", progress: null },
    ],
    artifacts: [
      { id: "art-1", topic: "mall", title: "src/auth/token-refresh.ts", diffAdd: 4, diffDel: 2, action: "sheet" },
      { id: "art-2", topic: "all", title: "今日跨系统事务简报", meta: "09:30", action: "jump:msg-m-digest" },
    ],
    messages: [
      {
        id: "m-digest",
        topic: "all",
        kind: "digest",
        author: "Lila",
        tag: "定时早报",
        time: "09:30",
        archivedCount: 14,
        sources: [
          { icon: "whatsapp", label: "WhatsApp", count: 3 },
          { icon: "asana", label: "Asana", count: 2 },
          { icon: "mail", label: "Email", count: 2 },
          { icon: "github", label: "GitHub", count: 1 },
        ],
        sections: [
          {
            topic: "mall",
            topicName: "商城改版",
            items: [
              { icon: "whatsapp", label: "WhatsApp", urgent: true, lead: "陈总", text: "测试环境并发刷新偶尔掉登录态，希望确认今天能否修复上线。" },
              { icon: "github", label: "GitHub", lead: "#418", code: "commerce-app", text: "", afterCode: "CI 通过，等待合入登录后置修复分支。" },
              { icon: "asana", label: "Asana", text: "「支付回调压测」截止时间提前至明天 18:00，与看板导出共用后端排期。" },
            ],
          },
          {
            topic: "bi",
            topicName: "数据看板",
            items: [
              { icon: "mail", label: "Email", lead: "林楠", text: "发来新版指标口径表格，需确认「复购率」是否剔除测试单。" },
              { icon: "asana", label: "Asana", text: "周报导出接口状态已更新为「待评审」。" },
            ],
          },
        ],
      },
      {
        id: "m-u1",
        topic: "mall",
        kind: "user",
        time: "10:08",
        content: "让工程师先查一下商城登录掉线的问题并修复跑完测试；同时起草一条 WhatsApp 回给陈总，说明今天 16:00 前修复上线。",
      },
      {
        id: "m-l1",
        topic: "mall",
        kind: "lead",
        author: "Lila",
        tag: "已派单",
        time: "10:08",
        paragraphs: [
          "已同步安排两件事：",
          "1. 派发后台任务给工程师排查 commerce-app 的并发刷新逻辑并跑完单测；",
          "2. 已起草给陈总的 WhatsApp 回复，你可以在下方直接微调文字后一键发送。",
        ],
        trace: {
          bot: "工程师",
          title: "修复商城登录态刷新超时 Bug",
          desc: "单测通过 14/14 · 待确认创建 PR",
          tone: "warning",
        },
        memoryNote: {
          memoryId: "mem-1",
          text: "已命中空间记忆：陈总（VIP 客户）对外同步优先给明确上线节点",
        },
      },
      { id: "m-p1", topic: "mall", kind: "approval", pendingId: "p-wa-1" },
      { id: "m-p2", topic: "mall", kind: "approval", pendingId: "p-gh-1" },
    ],
    pendingItems: [
      {
        id: "p-wa-1",
        topic: "mall",
        kind: "message",
        icon: "whatsapp",
        channel: "WhatsApp（个人号）",
        title: "回复陈总（VIP）",
        shortTitle: "回复陈总（VIP）",
        shortMeta: "客户对接群",
        target: "客户对接群",
        draft: "陈总您好，测试环境并发刷新掉登录态的原因已定位，正在修复并回归测试，预计今天 16:00 前上线，上线后我第一时间在群里同步您。",
        warning: "发出后不可撤回",
        status: "pending",
      },
      {
        id: "p-gh-1",
        topic: "mall",
        kind: "pr",
        icon: "github",
        channel: "GitHub（gh CLI）",
        title: "创建 Pull Request",
        shortTitle: "推送登录修复并创建 PR",
        shortMeta: "commerce-app",
        target: "acme/commerce-app",
        branch: "fix/session-refresh-race",
        baseBranch: "main",
        prTitle: "fix(auth): deduplicate concurrent token refresh",
        draft: "合并并发刷新请求并修正缓存过期偏移，14 项单测全部通过。",
        diffFile: "src/auth/token-refresh.ts",
        diffAdd: 4,
        diffDel: 2,
        diffTests: "14/14 单测通过",
        warning: "acme/commerce-app",
        status: "pending",
        hasDiff: true,
      },
    ],
    memories: [
      { id: "mem-1", topic: "mall", catLabel: "高优联系人", tone: "info", title: "陈总（VIP 客户）", content: "WhatsApp 来信命中高优实时提醒；对外同步进度优先给明确时间节点。", pinned: true },
      { id: "mem-2", topic: "mall", catLabel: "关键决策", tone: "muted", title: "双项目后端耦合", content: "商城改版与数据看板共用同一后端小组与 Asana/GitHub 仓库，故障优先保商城链路。", pinned: true },
      { id: "mem-3", topic: "bi", catLabel: "口径规则", tone: "muted", title: "复购率统计口径", content: "老板周报及对外数据看板中的复购率均需剔除内部测试账号订单。", pinned: false },
    ],
  },
  {
    id: "personal",
    name: "个人",
    icon: "user",
    description: "处理个人邮箱、出行行程与日常阅读笔记，与公司工作空间完全隔离。",
    topics: [
      { id: "all", name: "全部主题", dot: "muted" },
      { id: "life", name: "生活行程", dot: "success" },
      { id: "read", name: "阅读笔记", dot: "info" },
    ],
    scopes: [
      { id: "sc-p1", icon: "mail", name: "个人邮箱 · INBOX", detail: "IMAP 增量拉取", dot: "success", enabled: true },
    ],
    events: [
      { id: "ev-p1", source: "Email", icon: "mail", time: "昨晚 22:10", author: "东方航空", urgent: false, topicName: "生活行程", title: "MU5120 航班值机提醒（明晚 19:20）", body: "上海虹桥 T2 -> 北京首都 T2，已开放线上值机选座。" },
    ],
    schedules: [
      { id: "sp-1", name: "每日晨间行程提醒", cron: "08:30", desc: "梳理今日航班、账单与个人邮箱重要来信", enabled: true },
    ],
    bots: [
      { id: "lead-p", name: "Lila", role: "主助手 · DeepSeek-V3", status: "在线", tone: "success", busy: false, avatar: "L", progress: null },
    ],
    artifacts: [],
    messages: [
      {
        id: "mp-1",
        topic: "life",
        kind: "lead",
        author: "Lila",
        tag: "每日简报",
        time: "08:30",
        paragraphs: [
          "早安。个人邮箱昨晚收到 1 封值机提醒（明晚 19:20 航班），已记入行程；本空间数据与公司「工作」空间完全隔离，不会互通上下文。",
        ],
        memoryNote: {
          memoryId: "mem-p1",
          text: "已应用空间记忆：航班优先靠过道座位，提前 24 小时提醒",
        },
      },
    ],
    pendingItems: [],
    memories: [
      { id: "mem-p1", topic: "life", catLabel: "个人偏好", tone: "muted", title: "出行习惯", content: "航班优先靠过道座位；出发前 24 小时提醒值机。", pinned: true },
    ],
  },
];

const INITIAL_DRAWER_STEPS: DrawerStep[] = [
  { done: true, text: "加载仓库上下文 AGENTS.md 与绑定目录 ~/code/commerce-app" },
  { done: true, text: "定位 src/auth/token-refresh.ts：并发请求同时触发刷新导致旧令牌失效" },
  { done: true, text: "修改 refreshSession 合并 in-flight Promise，并提前 60s 过期缓存" },
  { done: true, text: "在沙箱内运行 pnpm test auth — 14/14 全部通过" },
  { done: false, text: "等待用户确认：推送分支并创建 Pull Request" },
];

const INITIAL_CONNECTORS: GlobalConnector[] = [
  { id: "whatsapp", name: "WhatsApp（个人号）", icon: "whatsapp", tone: "success", statusLabel: "长连接在线", mode: "Baileys 独立子进程 · 扫码授权", scopes: "已授权给：工作空间（客户对接群、陈总）" },
  { id: "github", name: "GitHub", icon: "github", tone: "success", statusLabel: "双轨就绪", mode: "轻量 Octokit + 工程师 gh CLI", scopes: "已授权给：工作空间（acme/commerce-app）" },
  { id: "asana", name: "Asana", icon: "asana", tone: "info", statusLabel: "每 10 分钟同步", mode: "增量轮询 · modified_since", scopes: "已授权给：工作空间（Q4 产品研发总看板）" },
  { id: "email", name: "Email 邮箱", icon: "mail", tone: "success", statusLabel: "IMAP 已连接", mode: "imapflow + nodemailer", scopes: "已授权给：工作空间、个人空间" },
  { id: "local", name: "本地工作区", icon: "folder", tone: "muted", statusLabel: "OS 沙箱保护", mode: "macOS Seatbelt 目录限制", scopes: "已授权给：工作空间（~/code/commerce-app）" },
  { id: "mcp-bridge", name: "MCP 桥接", icon: "plug", tone: "muted", statusLabel: "未配置", mode: "标准 stdio / HTTP MCP Server", scopes: "可按需挂载企业内部或社区 MCP 工具" },
];

const MODEL_PROFILES: ModelProfile[] = [
  { label: "Lila 主对话", model: "DeepSeek-V3 (deepseek-chat)", desc: "日常对话、轻查询直办与任务调度" },
  { label: "深度分析（Reasoning）", model: "DeepSeek-R1 (deepseek-reasoner)", desc: "跨项目排期分析与复杂文档梳理" },
  { label: "工程师（Coding）", model: "DeepSeek-V3 · pi-coding-agent", desc: "本地仓库排查、编辑与沙箱测试" },
  { label: "后台归档（Utility）", model: "DeepSeek-V3 / 兼容网关", desc: "滚动摘要压缩与定时早报初筛" },
];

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
  builtin: "内置推理",
  pi_coding: "pi-coding-agent · 沙箱",
  agy_acp: "agy acp · 沙箱",
  codex_app_server: "codex app-server · 沙箱",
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

function connectorIdToIcon(connectorId: string): ChannelIcon {
  if (connectorId === "github") return "github";
  if (connectorId === "asana") return "asana";
  if (connectorId === "email") return "mail";
  if (connectorId === "whatsapp") return "whatsapp";
  if (connectorId === "local-workspace") return "folder";
  return "plug";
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
    desc: sc.promptTemplate,
    enabled: sc.enabled,
  };
}

function mapCorePendingToUiPending(item: CorePendingItem): PendingItem {
  const preview = item.preview ?? {};
  const summary =
    typeof preview.summary === "string" ? preview.summary : item.title;
  const command =
    typeof preview.command === "string" ? preview.command : undefined;
  const warning =
    typeof preview.warning === "string"
      ? preview.warning
      : "请确认是否允许执行该操作。";
  const botName =
    typeof preview.botName === "string" ? preview.botName : "Lila";
  const workspaceDir =
    typeof preview.workspaceDir === "string" ? preview.workspaceDir : "";
  const connectorId =
    typeof preview.connectorId === "string" ? preview.connectorId : undefined;
  const connectorName =
    typeof preview.connectorName === "string" ? preview.connectorName : undefined;
  const previewDraft =
    typeof preview.draft === "string" ? preview.draft : undefined;
  const accountId =
    typeof preview.accountId === "string" ? preview.accountId : undefined;
  const accountDisplayName =
    typeof preview.accountDisplayName === "string"
      ? preview.accountDisplayName
      : typeof preview.senderAccount === "string"
        ? preview.senderAccount
        : undefined;

  const mappedStatus: "pending" | "approved" | "rejected" =
    item.status === "pending"
      ? "pending"
      : item.status === "rejected" || item.status === "expired"
        ? "rejected"
        : "approved";

  const isQuestion = item.kind === "question";
  const isConnectorAction = Boolean(connectorId);
  const options = Array.isArray(preview.options)
    ? preview.options.filter((o): o is string => typeof o === "string" && o.trim().length > 0)
    : undefined;
  return {
    id: item.id,
    topic: item.topicId ?? "all",
    taskId: item.taskId,
    kind: isQuestion ? "question" : isConnectorAction ? "message" : "command",
    icon: connectorId ? connectorIdToIcon(connectorId) : "folder",
    channel: isQuestion
      ? `${botName} · 阻塞提问`
      : connectorName
        ? `${connectorName} · 确认`
        : `${botName} · 审批`,
    title: item.title,
    shortTitle: item.title,
    shortMeta: command ?? summary.slice(0, 60),
    target: connectorName || workspaceDir || botName,
    command,
    options,
    draft: previewDraft ?? (command ? summary : summary),
    warning: isQuestion
      ? "回答后任务将继续；暂不回答将结束等待"
      : warning,
    status: mappedStatus,
    connectorId,
    accountId,
    accountDisplayName,
    workspaceDir: workspaceDir || undefined,
    createdAt: item.createdAt,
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
    return {
      id: msg.id,
      createdAt: msg.createdAt,
      topic,
      kind: "user",
      time,
      content: msg.content,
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
            : modelLabel ?? "回复",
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

  return {
    id: bot.id,
    name: bot.name,
    role: bot.isLead
      ? `主助手 · ${modelHint}`
      : bot.executorKind === "agy_acp" && bot.executorConfig?.model
        ? `agy acp · ${bot.executorConfig.model}`
        : bot.executorKind !== "builtin"
          ? EXECUTOR_LABELS[bot.executorKind]
          : `${bot.roleKey} · ${modelHint}`,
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

  const pendingItems: PendingItem[] = snapshot.pendingItems.map(
    mapCorePendingToUiPending,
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
    lastSyncedAt: snapshot.events?.[0]?.ingestedAt,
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
const RIGHT_PANE_WIDTH_KEY = "lila:right-pane-width";

function readInitialRightPaneWidth(): number {
  if (typeof window === "undefined") return 256;
  try {
    const raw = window.localStorage.getItem(RIGHT_PANE_WIDTH_KEY);
    const parsed = raw ? Number(raw) : NaN;
    if (Number.isFinite(parsed)) {
      return Math.min(360, Math.max(228, Math.round(parsed)));
    }
  } catch {
    // ignore
  }
  return 256;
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
  feedFilter: string;
  activeSpaceId: string;
  activeTopic: string;
  leftClosed: boolean;
  rightClosed: boolean;
  rightClosedUserOverride: boolean;
  rightPaneWidth: number;
  lastViewBySpace: Partial<Record<string, ViewMode>>;
  highlightedElementId: string | null;
  sheetOpen: boolean;
  loadingTaskDetail: boolean;
  taskDetailError: string | null;
  activeDialog: ActiveDialog;
  searchTrigger: HTMLElement | null;
  draftsBySpace: Partial<Record<string, string>>;
  quoteBySpace: Partial<Record<string, ComposerQuote | null>>;
  queuedMessageBySpace: Partial<Record<string, string>>;
  sendingBySpace: Partial<Record<string, boolean>>;
  resolvingPendingIds: Partial<Record<string, boolean>>;
  draftMemory: { topicId: string | null } | null;
  composerFocusNonce: number;
  editingMemoryId: string | null;
  memorySearch: string;
  coreStatus: CoreConnectionState;
  coreUrl: string;
  coreSynced: boolean;
  spaces: WorkspaceSpace[];
  drawerSteps: DrawerStep[];
  connectors: GlobalConnector[];
  modelProfiles: ModelProfile[];
  modelSettings: ModelSettingsSnapshot | null;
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
  queueMessage: (text: string) => void;
  clearQueuedMessage: () => void;
  popQueuedMessageToDraft: () => void;
  setSheetOpen: (open: boolean) => void;
  openTaskSheet: (taskId?: string | null) => void;
  cancelActiveTask: () => void;
  resumeActiveTask: () => void;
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
  }) => Promise<{ ok: boolean; error?: string }>;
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
  setComposerQuote: (quote: ComposerQuote | null) => void;
  clearComposerQuote: () => void;
  fillComposer: (text: string, options?: { mode?: "append" | "replace" }) => void;
  mentionMember: (name: string) => void;
  setEditingMemoryId: (id: string | null) => void;
  setMemorySearch: (q: string) => void;
  setCoreStatus: (status: CoreConnectionState) => void;
  setCoreUrl: (url: string) => void;
  bootstrapFromCore: () => Promise<boolean>;
  openSpaceFromCore: (spaceId: string) => Promise<void>;
  handleCoreEvent: (event: ServerEvent) => void;
  upsertModelProvider: (input: {
    id?: string;
    kind: ModelProviderKind;
    name: string;
    baseUrl?: string;
    apiKey?: string;
  }) => Promise<boolean>;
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
  resolvePending: (
    pid: string,
    decision: "approved" | "rejected" | "answered",
    extra?: { answer?: string; note?: string },
  ) => void;
  addSteerStep: (text: string) => void;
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
  addTopic: (name: string) => void;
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
  addMemory: () => void;
  cancelDraftMemory: () => void;
  upsertMemory: (input: {
    id?: string;
    topicId?: string | null;
    category: MemoryCategory;
    title: string;
    content: string;
    pinned?: boolean;
  }) => Promise<void>;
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
  rightClosed: false,
  rightClosedUserOverride: false,
  rightPaneWidth: INITIAL_RIGHT_PANE_WIDTH,
  lastViewBySpace: {},
  highlightedElementId: null,
  sheetOpen: false,
  loadingTaskDetail: false,
  taskDetailError: null,
  activeDialog: null,
  searchTrigger: null,
  draftsBySpace: {},
  quoteBySpace: {},
  queuedMessageBySpace: {},
  sendingBySpace: {},
  resolvingPendingIds: {},
  draftMemory: null,
  composerFocusNonce: 0,
  editingMemoryId: null,
  memorySearch: "",
  coreStatus: typeof window !== "undefined" && window.lila ? "connecting" : "standalone",
  coreUrl: "ws://127.0.0.1:47890",
  coreSynced: false,
  spaces: INITIAL_SPACES,
  drawerSteps: INITIAL_DRAWER_STEPS,
  connectors: INITIAL_CONNECTORS,
  modelProfiles: MODEL_PROFILES,
  modelSettings: null,
  executorStatuses: [],
  connectorAccounts: [],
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
      appSettingsOpen: false,
      lastViewBySpace: { ...s.lastViewBySpace, [s.activeSpaceId]: view },
    })),
  setSpaceSettingsTab: (spaceSettingsTab) => set({ spaceSettingsTab }),
  setAppSettingsOpen: (appSettingsOpen) => set({ appSettingsOpen }),
  setAppSettingsTab: (appSettingsTab) => set({ appSettingsTab }),
  setFeedFilter: (feedFilter) => set({ feedFilter }),
  setActiveSpace: (activeSpaceId) => {
    const state = get();
    const rememberedView =
      state.activeSpaceId === activeSpaceId
        ? state.appSettingsOpen
          ? state.view
          : "chat"
        : (state.lastViewBySpace[activeSpaceId] ?? "chat");
    set({
      activeSpaceId,
      activeTopic: "all",
      view: rememberedView,
      appSettingsOpen: false,
      feedFilter: "all",
      draftMemory: null,
    });
    if (get().coreStatus === "connected") {
      void get().openSpaceFromCore(activeSpaceId);
    }
  },
  setActiveTopic: (activeTopic) => set({ activeTopic }),
  toggleLeft: () => set((s) => ({ leftClosed: !s.leftClosed })),
  toggleRight: () =>
    set((s) => ({
      rightClosed: !s.rightClosed,
      rightClosedUserOverride: true,
    })),
  setRightPaneWidth: (width) => {
    const clamped = Math.min(360, Math.max(228, Math.round(width)));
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
      ...(options?.clearTopic ? { activeTopic: "all" } : {}),
      lastViewBySpace: { ...s.lastViewBySpace, [targetSpaceId]: "chat" },
    }));

    const scrollAndPulse = () => {
      const el = document.getElementById(elementId);
      if (el) {
        el.scrollIntoView({ behavior: "smooth", block: "center" });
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
  queueMessage: (text) => {
    const trimmed = text.trim();
    if (!trimmed) return;
    const quote = get().quoteBySpace[get().activeSpaceId];
    const combined = quote
      ? `> 引用（${quote.label}）：${quote.snippet}\n\n${trimmed}`
      : trimmed;
    set((s) => ({
      queuedMessageBySpace: {
        ...s.queuedMessageBySpace,
        [s.activeSpaceId]: combined,
      },
      draftsBySpace: {
        ...s.draftsBySpace,
        [s.activeSpaceId]: "",
      },
      quoteBySpace: {
        ...s.quoteBySpace,
        [s.activeSpaceId]: null,
      },
    }));
  },
  clearQueuedMessage: () =>
    set((s) => {
      const next = { ...s.queuedMessageBySpace };
      delete next[s.activeSpaceId];
      return { queuedMessageBySpace: next };
    }),
  popQueuedMessageToDraft: () =>
    set((s) => {
      const queued = s.queuedMessageBySpace[s.activeSpaceId];
      if (!queued) return {};
      const nextQueue = { ...s.queuedMessageBySpace };
      delete nextQueue[s.activeSpaceId];
      return {
        queuedMessageBySpace: nextQueue,
        draftsBySpace: { ...s.draftsBySpace, [s.activeSpaceId]: queued },
        composerFocusNonce: s.composerFocusNonce + 1,
      };
    }),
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
        get().openTaskSheet(taskId);
      })
      .catch((err) => {
        toast.add({
          title: `取消失败：${err instanceof Error ? err.message : String(err)}`,
          type: "error",
        });
      });
  },

  resumeActiveTask: () => {
    const taskId = get().activeTaskId;
    if (!taskId || get().coreStatus !== "connected") return;
    void coreClient
      .request({ type: "task.resume", taskId })
      .then(() => {
        toast.add({ title: "已恢复后台任务继续执行", type: "success" });
        get().openTaskSheet(taskId);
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
      (p) => p.kind === input.kind && (input.kind !== "openai_compatible" || p.baseUrl === input.baseUrl),
    );
    const providerId =
      existing?.id ?? (input.kind === "deepseek" ? "deepseek" : undefined);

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
      for (const profile of profiles) {
        try {
          latestSettings = await coreClient.request<ModelSettingsSnapshot>({
            type: "model.profile.update",
            profile,
            providerId: finalProviderId,
            modelId: input.modelId,
          });
        } catch {
          // continue updating other profiles
        }
      }

      set({
        modelSettings: latestSettings,
        modelProfiles: deriveModelProfiles(latestSettings),
      });
      toast.add({ title: `已连接 ${input.name}，可以开始对话了`, type: "success" });
      return { ok: true };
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
          lastSyncedAt: nowIso,
        })),
      }));
      if (!options?.silent) {
        if (res.errors.length > 0) {
          toast.add({
            title: `同步完成（新增 ${res.ingestedCount} 条，${res.errors.length} 项报错）`,
            type: "info",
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
    if (state.coreStatus !== "connected") return false;
    try {
      await coreClient.request({
        type: "schedule.upsert",
        spaceId: state.activeSpaceId,
        name: input.name,
        cronExpr: input.cronExpr,
        promptTemplate: input.promptTemplate,
        kind: "digest",
        enabled: true,
      });
      toast.add({ title: `已添加定时汇报「${input.name}」`, type: "success" });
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
    if (state.coreStatus !== "connected") {
      state.fillComposer("汇总最近未读的外部动态");
      return;
    }
    try {
      const res = await coreClient.request<{ eventCount: number }>(
        {
          type: "schedule.run_now",
          spaceId: state.activeSpaceId,
          scheduleId,
        },
        30000,
      );
      set({ view: "chat" });
      toast.add({
        title:
          res.eventCount > 0
            ? `已生成结构化简报（汇总 ${res.eventCount} 条动态）`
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
              ? `已切换「${bot.name}」执行引擎为 ${EXECUTOR_LABELS[executorKind]}`
              : `已更新「${bot.name}」执行配置`,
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
                  executorKind === "agy_acp" && nextConfig?.model
                    ? `agy acp · ${nextConfig.model}`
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
    set((s) => ({ draftsBySpace: { ...s.draftsBySpace, [s.activeSpaceId]: text } })),
  setComposerQuote: (quote) =>
    set((s) => ({
      view: "chat",
      quoteBySpace: { ...s.quoteBySpace, [s.activeSpaceId]: quote },
      composerFocusNonce: s.composerFocusNonce + 1,
    })),
  clearComposerQuote: () =>
    set((s) => ({
      quoteBySpace: { ...s.quoteBySpace, [s.activeSpaceId]: null },
    })),
  fillComposer: (text, options) =>
    set((s) => {
      const existing = s.draftsBySpace[s.activeSpaceId] ?? "";
      const nextText =
        options?.mode === "replace" || !existing.trim()
          ? text
          : `${existing.trimEnd()}\n${text}`;
      return {
        view: "chat",
        draftsBySpace: { ...s.draftsBySpace, [s.activeSpaceId]: nextText },
        composerFocusNonce: s.composerFocusNonce + 1,
      };
    }),
  mentionMember: (name) =>
    set((s) => {
      const draft = s.draftsBySpace[s.activeSpaceId] ?? "";
      const nextText =
        name !== "Lila"
          ? `@${name} ${draft.replace(/^@\S+\s*/, "")}`
          : draft;
      return {
        view: "chat",
        draftsBySpace: { ...s.draftsBySpace, [s.activeSpaceId]: nextText },
        composerFocusNonce: s.composerFocusNonce + 1,
      };
    }),
  setEditingMemoryId: (editingMemoryId) => set({ editingMemoryId }),
  setMemorySearch: (memorySearch) => set({ memorySearch }),
  setCoreStatus: (coreStatus) =>
    set((s) => ({ coreStatus, coreSynced: coreStatus === "connected" && s.coreSynced })),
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

      let mappedSpaces = coreSpaces.map(createSkeletonSpace);
      if (targetId) {
        const snapshot = await coreClient.request<SpaceSnapshot>({
          type: "space.open",
          spaceId: targetId,
        });
        const hydrated = mapSnapshotToWorkspaceSpace(snapshot, modelSettings);
        mappedSpaces = mappedSpaces.map((s) =>
          s.id === targetId ? hydrated : s,
        );
      }

      const finalSpaces = mappedSpaces.length > 0 ? mappedSpaces : INITIAL_SPACES;
      const activeSpace =
        finalSpaces.find((s) => s.id === (targetId ?? INITIAL_SPACES[0]!.id)) ??
        finalSpaces[0];
      const isRightPaneEmpty =
        activeSpace !== undefined &&
        activeSpace.bots.length <= 1 &&
        activeSpace.pendingItems.filter((p) => p.status === "pending").length === 0 &&
        activeSpace.artifacts.length === 0 &&
        (activeSpace.tasks?.length ?? 0) === 0;

      set((s) => ({
        coreSynced: true,
        modelSettings,
        modelProfiles: deriveModelProfiles(modelSettings),
        executorStatuses: execStatusRes.executors,
        connectorAccounts: accountsRes.accounts,
        spaces: finalSpaces,
        activeSpaceId: targetId ?? INITIAL_SPACES[0]!.id,
        ...(s.rightClosedUserOverride ? {} : { rightClosed: isRightPaneEmpty }),
      }));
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
      const hydrated = mapSnapshotToWorkspaceSpace(snapshot, get().modelSettings);
      set((s) => {
        const exists = s.spaces.some((sp) => sp.id === spaceId);
        const nextSpaces = exists
          ? s.spaces.map((sp) => (sp.id === spaceId ? hydrated : sp))
          : [...s.spaces, hydrated];
        syncDesktopBadge(nextSpaces);
        return { spaces: nextSpaces };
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
            return {
              ...sp,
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
        const queued = get().queuedMessageBySpace[event.spaceId];
        if (queued && get().coreStatus === "connected") {
          set((s) => {
            const nextQueue = { ...s.queuedMessageBySpace };
            delete nextQueue[event.spaceId];
            return { queuedMessageBySpace: nextQueue };
          });
          const topicId =
            get().activeSpaceId === event.spaceId && get().activeTopic !== "all"
              ? get().activeTopic
              : null;
          void coreClient
            .request({
              type: "message.send",
              spaceId: event.spaceId,
              topicId,
              content: queued,
            })
            .catch(() => undefined);
        }
        return;
      }

      case "message.failed":
        set((s) => ({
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
        set({
          modelSettings: event.settings,
          modelProfiles: deriveModelProfiles(event.settings),
        });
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
                    p.id === mapped.id ? mapped : p,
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
                lastSyncedAt: new Date().toISOString(),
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

  upsertModelProvider: async (input) => {
    try {
      const res = await coreClient.request<{
        providerId: string;
        settings: ModelSettingsSnapshot;
      }>({
        type: "model.provider.upsert",
        ...input,
      });
      set({
        modelSettings: res.settings,
        modelProfiles: deriveModelProfiles(res.settings),
      });
      toast.add({ title: `已保存模型服务商「${input.name}」`, type: "success" });
      return true;
    } catch (err) {
      toast.add({
        title: `保存失败：${err instanceof Error ? err.message : String(err)}`,
        type: "error",
      });
      return false;
    }
  },

  deleteModelProvider: async (providerId) => {
    try {
      const settings = await coreClient.request<ModelSettingsSnapshot>({
        type: "model.provider.delete",
        providerId,
      });
      set({
        modelSettings: settings,
        modelProfiles: deriveModelProfiles(settings),
      });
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
    try {
      return await coreClient.request<ModelProviderTestResult>(
        {
          type: "model.provider.test",
          ...input,
        },
        25000,
      );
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
      set({
        modelSettings: settings,
        modelProfiles: deriveModelProfiles(settings),
      });
      toast.add({ title: "已更新模型路由配置", type: "success" });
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
    const spaceId = state.activeSpaceId;
    const draft = state.draftsBySpace[spaceId] ?? "";
    const quote = state.quoteBySpace[spaceId] ?? null;
    const trimmedDraft = draft.trim();
    if ((!trimmedDraft && !quote) || state.sendingBySpace[spaceId]) return;
    const text = quote
      ? `> 引用（${quote.label}）：${quote.snippet}\n\n${trimmedDraft || "请结合这条引用展开说明"}`
      : trimmedDraft;

    const currentSpace = state.spaces.find((s) => s.id === spaceId);
    if (!currentSpace) return;

    if (state.coreStatus === "connected") {
      if (state.modelSettings && !selectLeadProvider(state)?.hasSecret) return;
      const topicId = state.activeTopic === "all" ? null : state.activeTopic;
      set((s) => ({ sendingBySpace: { ...s.sendingBySpace, [spaceId]: true } }));
      void coreClient
        .request({
          type: "message.send",
          spaceId,
          topicId,
          content: text,
        })
        .then(() => {
          set((s) => ({
            ...(s.draftsBySpace[spaceId] === draft
              ? { draftsBySpace: { ...s.draftsBySpace, [spaceId]: "" } }
              : {}),
            ...(s.quoteBySpace[spaceId] === quote
              ? { quoteBySpace: { ...s.quoteBySpace, [spaceId]: null } }
              : {}),
          }));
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

    const topic =
      state.activeTopic === "all"
        ? currentSpace.topics[1]?.id ?? "all"
        : state.activeTopic;

    const userMsg: ThreadMessage = {
      id: `u-${Date.now()}`,
      topic,
      kind: "user",
      time: "刚刚",
      content: text,
    };

    set({
      draftsBySpace: { ...state.draftsBySpace, [spaceId]: "" },
      quoteBySpace: { ...state.quoteBySpace, [spaceId]: null },
      spaces: updateActiveSpace(state.spaces, spaceId, (s) => ({
        ...s,
        messages: [...s.messages, userMsg],
      })),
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
        pendingItems: sp.pendingItems.map((p) =>
          p.id === pid ? { ...p, draft } : p,
        ),
      })),
    })),

  updatePendingPrTitle: (pid, prTitle) =>
    set((s) => ({
      spaces: updateActiveSpace(s.spaces, s.activeSpaceId, (sp) => ({
        ...sp,
        pendingItems: sp.pendingItems.map((p) =>
          p.id === pid ? { ...p, prTitle } : p,
        ),
      })),
    })),

  resolvePending: (pid, decision, extra) => {
    const state = get();
    if (state.resolvingPendingIds[pid]) return;
    const space = state.spaces.find((s) => s.id === state.activeSpaceId);
    const pending = space?.pendingItems.find((p) => p.id === pid);
    if (!pending || pending.status !== "pending") return;

    if (state.coreStatus === "connected") {
      set((s) => ({
        resolvingPendingIds: { ...s.resolvingPendingIds, [pid]: true },
      }));
      const responsePayload: Record<string, unknown> = {};
      if (pending.kind === "message" || pending.kind === "pr") {
        responsePayload.draft = pending.draft;
        if (pending.prTitle) {
          responsePayload.prTitle = pending.prTitle;
        }
      }
      if (extra?.answer !== undefined) {
        responsePayload.answer = extra.answer;
      }
      if (extra?.note !== undefined) {
        responsePayload.note = extra.note;
      }

      void coreClient
        .request({
          type: "pending.resolve",
          pendingId: pid,
          decision,
          response: responsePayload,
        })
        .then(() => {
          toast.add({
            title:
              decision === "answered"
                ? `已回复：${pending.title}`
                : decision === "approved"
                  ? `已批准执行：${pending.title}`
                  : "已驳回该动作，未产生外部写入",
            type: decision === "rejected" ? "info" : "success",
          });
        })
        .catch((err) => {
          toast.add({
            title: `处理待拍板项失败：${err instanceof Error ? err.message : String(err)}`,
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
          p.id === pid ? { ...p, status: mappedDecision } : p,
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

  addSteerStep: (text) => {
    const trimmed = text.trim();
    if (!trimmed) return;
    const state = get();
    if (state.coreStatus === "connected" && state.activeTaskId) {
      void coreClient
        .request({
          type: "task.steer",
          taskId: state.activeTaskId,
          instruction: trimmed,
        })
        .then(() => {
          toast.add({ title: "已向后台任务注入补充要求", type: "info" });
        })
        .catch((err) => {
          toast.add({
            title: `补充要求失败：${err instanceof Error ? err.message : String(err)}`,
            type: "error",
          });
        });
      return;
    }
    set((s) => ({
      drawerSteps: [...s.drawerSteps, { done: false, text: `补充要求：${trimmed}` }],
    }));
    toast.add({ title: "已发送给工程师", type: "info" });
  },

  toggleScope: (scopeId, options) => {
    const state = get();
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

  addTopic: (name) => {
    const trimmed = name.trim();
    if (!trimmed) return;
    const state = get();
    if (state.coreStatus === "connected") {
      void coreClient
        .request({
          type: "topic.upsert",
          spaceId: state.activeSpaceId,
          name: trimmed,
        })
        .then(() => {
          toast.add({ title: `已新增主题「${trimmed}」`, type: "success" });
        })
        .catch((err) => {
          toast.add({
            title: `新增主题失败：${err instanceof Error ? err.message : String(err)}`,
            type: "error",
          });
        });
      return;
    }
    set((s) => ({
      spaces: updateActiveSpace(s.spaces, s.activeSpaceId, (sp) => ({
        ...sp,
        topics: [...sp.topics, { id: `t-${Date.now()}`, name: trimmed, dot: "info" }],
      })),
    }));
    toast.add({ title: `已新增主题「${trimmed}」`, type: "success" });
  },

  archiveTopic: (topicId) => {
    const state = get();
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

  addMemory: () => {
    const state = get();
    const topicId = state.activeTopic !== "all" ? state.activeTopic : null;
    set({
      editingMemoryId: null,
      draftMemory: { topicId },
    });
  },

  cancelDraftMemory: () => set({ draftMemory: null }),

  upsertMemory: async (input) => {
    const state = get();
    if (state.coreStatus === "connected") {
      try {
        await coreClient.request({
          type: "memory.upsert",
          spaceId: state.activeSpaceId,
          ...input,
        });
        set({ editingMemoryId: null, draftMemory: null });
        toast.add({ title: "空间记忆已保存", type: "success" });
      } catch (err) {
        toast.add({
          title: `保存记忆失败：${err instanceof Error ? err.message : String(err)}`,
          type: "error",
        });
      }
      return;
    }

    const id = input.id ?? `mem-${Date.now()}`;
    set((s) => ({
      editingMemoryId: null,
      draftMemory: null,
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
    toast.add({ title: "空间记忆已保存", type: "success" });
  },

  saveMemory: (memId, content) => {
    const trimmed = content.trim();
    const state = get();
    if (!trimmed) {
      set({ editingMemoryId: null });
      return;
    }
    const space = state.spaces.find((s) => s.id === state.activeSpaceId);
    const existing = space?.memories.find((m) => m.id === memId);
    if (state.coreStatus === "connected" && existing) {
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

export function useActiveSpace(): WorkspaceSpace {
  return useWorkspaceStore(
    (s) => s.spaces.find((sp) => sp.id === s.activeSpaceId) ?? s.spaces[0]!,
  );
}

export function selectLeadProvider(state: WorkspaceStore) {
  const settings = state.modelSettings;
  const space = state.spaces.find((item) => item.id === state.activeSpaceId);
  const profile = space?.bots.find((bot) => bot.isLead)?.modelProfile ?? "lead";
  const binding = settings?.profiles.find((item) => item.profile === profile);
  return settings?.providers.find((provider) => provider.id === binding?.providerId);
}
