import { create } from "zustand";
import { toast } from "@/components/ui/toast";

export type ViewMode =
  | "chat"
  | "feed"
  | "memories"
  | "scopes"
  | "space-settings"
  | "app-settings";

export type SpaceSettingsTab = "team" | "schedules" | "general";
export type AppSettingsTab = "accounts" | "models" | "appearance";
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
  icon: ChannelIcon;
  name: string;
  detail: string;
  dot: Tone;
  enabled: boolean;
}

export interface SpaceEvent {
  id: string;
  source: string;
  icon: ChannelIcon;
  time: string;
  author: string;
  urgent: boolean;
  topicName: string;
  title: string;
  body: string;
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
  status: string;
  tone: Tone;
  busy: boolean;
  avatar: string;
  taskTitle?: string;
  taskDesc?: string;
  progress: number | null;
}

export interface SpaceArtifact {
  id: string;
  topic: string;
  title: string;
  meta?: string;
  diffAdd?: number;
  diffDel?: number;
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
}

export interface DigestSection {
  topic: string;
  topicName: string;
  items: DigestItem[];
}

export type ThreadMessage =
  | {
      id: string;
      topic: string;
      kind: "digest";
      author: string;
      tag: string;
      time: string;
      sources: DigestSource[];
      sections: DigestSection[];
      archivedCount: number;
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
      paragraphs: string[];
      trace?: {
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
    };

export interface PendingItem {
  id: string;
  topic: string;
  kind: "message" | "pr";
  icon: ChannelIcon;
  channel: string;
  title: string;
  shortTitle: string;
  shortMeta: string;
  target: string;
  branch?: string;
  baseBranch?: string;
  prTitle?: string;
  draft: string;
  diffFile?: string;
  diffAdd?: number;
  diffDel?: number;
  diffTests?: string;
  warning: string;
  status: "pending" | "approved" | "rejected";
  hasDiff?: boolean;
}

export interface SpaceMemory {
  id: string;
  topic: string;
  catLabel: string;
  tone: "info" | "muted";
  title: string;
  content: string;
  pinned: boolean;
}

export interface WorkspaceSpace {
  id: string;
  name: string;
  icon: SpaceIconKind;
  description: string;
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
  { id: "mcp", name: "MCP 桥接", icon: "plug", tone: "muted", statusLabel: "未配置", mode: "标准 stdio / HTTP MCP Server", scopes: "可按需挂载企业内部或社区 MCP 工具" },
];

const MODEL_PROFILES: ModelProfile[] = [
  { label: "Lila 主对话", model: "DeepSeek-V3 (deepseek-chat)", desc: "日常对话、轻查询直办与任务调度" },
  { label: "深度分析（Reasoning）", model: "DeepSeek-R1 (deepseek-reasoner)", desc: "跨项目排期分析与复杂文档梳理" },
  { label: "工程师（Coding）", model: "DeepSeek-V3 · pi-coding-agent", desc: "本地仓库排查、编辑与沙箱测试" },
  { label: "后台归档（Utility）", model: "DeepSeek-V3 / 兼容网关", desc: "滚动摘要压缩与定时早报初筛" },
];

export interface WorkspaceStore {
  dark: boolean;
  view: ViewMode;
  spaceSettingsTab: SpaceSettingsTab;
  appSettingsTab: AppSettingsTab;
  feedFilter: string;
  activeSpaceId: string;
  activeTopic: string;
  leftClosed: boolean;
  sheetOpen: boolean;
  activeDialog: ActiveDialog;
  composerText: string;
  composerFocusNonce: number;
  editingMemoryId: string | null;
  memorySearch: string;
  coreStatus: "connecting" | "connected" | "standalone";
  spaces: WorkspaceSpace[];
  drawerSteps: DrawerStep[];
  connectors: GlobalConnector[];
  modelProfiles: ModelProfile[];

  setDark: (dark?: boolean) => void;
  setView: (view: ViewMode) => void;
  setSpaceSettingsTab: (tab: SpaceSettingsTab) => void;
  setAppSettingsTab: (tab: AppSettingsTab) => void;
  setFeedFilter: (src: string) => void;
  setActiveSpace: (id: string) => void;
  setActiveTopic: (topicId: string) => void;
  toggleLeft: () => void;
  setSheetOpen: (open: boolean) => void;
  setActiveDialog: (dialog: ActiveDialog) => void;
  setComposerText: (text: string) => void;
  fillComposer: (text: string) => void;
  mentionMember: (name: string) => void;
  setEditingMemoryId: (id: string | null) => void;
  setMemorySearch: (q: string) => void;
  setCoreStatus: (status: "connecting" | "connected" | "standalone") => void;
  openSpaceSettings: (tab?: SpaceSettingsTab) => void;
  openAppSettings: (tab?: AppSettingsTab) => void;
  openMemoriesView: (editMemId?: string | null) => void;

  sendMessage: () => void;
  updatePendingDraft: (pid: string, draft: string) => void;
  updatePendingPrTitle: (pid: string, prTitle: string) => void;
  resolvePending: (pid: string, decision: "approved" | "rejected") => void;
  addSteerStep: (text: string) => void;
  toggleScope: (scopeId: string) => void;
  toggleSchedule: (schedId: string) => void;
  updateSpaceName: (name: string) => void;
  addTopic: (name: string) => void;
  addBot: (tpl: { name: string; avatar: string; role: string }) => void;
  removeBot: (botId: string) => void;
  createSpace: (templateName: string) => void;
  addMemory: () => void;
  saveMemory: (memId: string, content: string) => void;
  togglePinMemory: (memId: string) => void;
  deleteMemory: (memId: string) => void;
}

function updateActiveSpace(
  spaces: WorkspaceSpace[],
  activeSpaceId: string,
  updater: (space: WorkspaceSpace) => WorkspaceSpace,
): WorkspaceSpace[] {
  return spaces.map((s) => (s.id === activeSpaceId ? updater(s) : s));
}

export const useWorkspaceStore = create<WorkspaceStore>((set, get) => ({
  dark: false,
  view: "chat",
  spaceSettingsTab: "team",
  appSettingsTab: "accounts",
  feedFilter: "all",
  activeSpaceId: "work",
  activeTopic: "all",
  leftClosed: false,
  sheetOpen: false,
  activeDialog: null,
  composerText: "",
  composerFocusNonce: 0,
  editingMemoryId: null,
  memorySearch: "",
  coreStatus: "standalone",
  spaces: INITIAL_SPACES,
  drawerSteps: INITIAL_DRAWER_STEPS,
  connectors: INITIAL_CONNECTORS,
  modelProfiles: MODEL_PROFILES,

  setDark: (forceDark) =>
    set((state) => {
      const next = forceDark !== undefined ? forceDark : !state.dark;
      document.documentElement.classList.toggle("dark", next);
      window.lila?.setThemeSource?.(next ? "dark" : "light");
      return { dark: next };
    }),

  setView: (view) => set({ view }),
  setSpaceSettingsTab: (spaceSettingsTab) => set({ spaceSettingsTab }),
  setAppSettingsTab: (appSettingsTab) => set({ appSettingsTab }),
  setFeedFilter: (feedFilter) => set({ feedFilter }),
  setActiveSpace: (activeSpaceId) =>
    set({ activeSpaceId, activeTopic: "all", view: "chat", feedFilter: "all" }),
  setActiveTopic: (activeTopic) => set({ activeTopic }),
  toggleLeft: () => set((s) => ({ leftClosed: !s.leftClosed })),
  setSheetOpen: (sheetOpen) => set({ sheetOpen }),
  setActiveDialog: (activeDialog) => set({ activeDialog }),
  setComposerText: (composerText) => set({ composerText }),
  fillComposer: (text) =>
    set((s) => ({
      view: "chat",
      composerText: text,
      composerFocusNonce: s.composerFocusNonce + 1,
    })),
  mentionMember: (name) =>
    set((s) => {
      const nextText =
        name !== "Lila"
          ? `@${name} ${s.composerText.replace(/^@\S+\s*/, "")}`
          : s.composerText;
      return {
        view: "chat",
        composerText: nextText,
        composerFocusNonce: s.composerFocusNonce + 1,
      };
    }),
  setEditingMemoryId: (editingMemoryId) => set({ editingMemoryId }),
  setMemorySearch: (memorySearch) => set({ memorySearch }),
  setCoreStatus: (coreStatus) => set({ coreStatus }),
  openSpaceSettings: (tab = "team") =>
    set({ view: "space-settings", spaceSettingsTab: tab }),
  openAppSettings: (tab = "accounts") =>
    set({ view: "app-settings", appSettingsTab: tab }),
  openMemoriesView: (editMemId = null) =>
    set({ view: "memories", editingMemoryId: editMemId }),

  sendMessage: () => {
    const state = get();
    const text = state.composerText.trim();
    if (!text) return;

    const currentSpace = state.spaces.find((s) => s.id === state.activeSpaceId);
    if (!currentSpace) return;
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
      composerText: "",
      spaces: updateActiveSpace(state.spaces, state.activeSpaceId, (s) => ({
        ...s,
        messages: [...s.messages, userMsg],
      })),
    });

    const isDispatch = text.includes("工程师") || text.includes("排查");
    const targetSpaceId = state.activeSpaceId;

    setTimeout(() => {
      set((latest) => ({
        spaces: updateActiveSpace(latest.spaces, targetSpaceId, (s) => ({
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

  resolvePending: (pid, decision) => {
    const state = get();
    const space = state.spaces.find((s) => s.id === state.activeSpaceId);
    const pending = space?.pendingItems.find((p) => p.id === pid);
    if (!pending) return;

    set((s) => {
      const nextDrawerSteps =
        pid === "p-gh-1" && decision === "approved"
          ? s.drawerSteps.map((st, idx) =>
              idx === 4
                ? { done: true, text: "已推送分支并创建 GitHub PR #419" }
                : st,
            )
          : s.drawerSteps;

      return {
        drawerSteps: nextDrawerSteps,
        spaces: updateActiveSpace(s.spaces, s.activeSpaceId, (sp) => {
          const nextPending = sp.pendingItems.map((p) =>
            p.id === pid ? { ...p, status: decision } : p,
          );

          if (pid === "p-gh-1" && decision === "approved") {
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
        }),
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
    set((s) => ({
      drawerSteps: [...s.drawerSteps, { done: false, text: `补充要求：${trimmed}` }],
    }));
    toast.add({ title: "已发送给工程师", type: "info" });
  },

  toggleScope: (scopeId) => {
    const state = get();
    const space = state.spaces.find((s) => s.id === state.activeSpaceId);
    const target = space?.scopes.find((sc) => sc.id === scopeId);
    if (!target) return;
    set((s) => ({
      spaces: updateActiveSpace(s.spaces, s.activeSpaceId, (sp) => ({
        ...sp,
        scopes: sp.scopes.map((sc) =>
          sc.id === scopeId ? { ...sc, enabled: !sc.enabled } : sc,
        ),
      })),
    }));
    toast.add({
      title: `${target.name} 已${!target.enabled ? "启用同步" : "暂停同步"}`,
      type: "info",
    });
  },

  toggleSchedule: (schedId) => {
    const state = get();
    const space = state.spaces.find((s) => s.id === state.activeSpaceId);
    const target = space?.schedules.find((sc) => sc.id === schedId);
    if (!target) return;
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
    set((s) => ({
      spaces: updateActiveSpace(s.spaces, s.activeSpaceId, (sp) => ({
        ...sp,
        name: trimmed,
      })),
    }));
    toast.add({ title: `空间名称已更新为「${trimmed}」`, type: "success" });
  },

  addTopic: (name) => {
    const trimmed = name.trim();
    if (!trimmed) return;
    set((s) => ({
      spaces: updateActiveSpace(s.spaces, s.activeSpaceId, (sp) => ({
        ...sp,
        topics: [...sp.topics, { id: `t-${Date.now()}`, name: trimmed, dot: "info" }],
      })),
    }));
    toast.add({ title: `已新增主题「${trimmed}」`, type: "success" });
  },

  addBot: (tpl) => {
    const state = get();
    const sp = state.spaces.find((s) => s.id === state.activeSpaceId);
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
    set((s) => ({
      spaces: updateActiveSpace(s.spaces, s.activeSpaceId, (sp) => ({
        ...sp,
        bots: sp.bots.filter((b) => b.id !== botId),
      })),
    }));
    toast.add({ title: "已将该成员移出当前空间", type: "info" });
  },

  createSpace: (templateName) => {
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
      activeDialog: null,
    }));
    toast.add({ title: `已创建空间「${templateName}」`, type: "success" });
  },

  addMemory: () => {
    const state = get();
    const sp = state.spaces.find((s) => s.id === state.activeSpaceId);
    const id = `mem-${Date.now()}`;
    set((s) => ({
      editingMemoryId: id,
      spaces: updateActiveSpace(s.spaces, s.activeSpaceId, (space) => ({
        ...space,
        memories: [
          {
            id,
            topic: sp?.topics[1]?.id ?? "all",
            catLabel: "手动规则",
            tone: "muted",
            title: "新规则条目",
            content: "输入项目约定、联系人偏好或边界规则…",
            pinned: true,
          },
          ...space.memories,
        ],
      })),
    }));
  },

  saveMemory: (memId, content) => {
    const trimmed = content.trim();
    set((s) => ({
      editingMemoryId: null,
      spaces: trimmed
        ? updateActiveSpace(s.spaces, s.activeSpaceId, (sp) => ({
            ...sp,
            memories: sp.memories.map((m) =>
              m.id === memId ? { ...m, content: trimmed } : m,
            ),
          }))
        : s.spaces,
    }));
    if (trimmed) {
      toast.add({ title: "空间记忆已保存", type: "success" });
    }
  },

  togglePinMemory: (memId) =>
    set((s) => ({
      spaces: updateActiveSpace(s.spaces, s.activeSpaceId, (sp) => ({
        ...sp,
        memories: sp.memories.map((m) =>
          m.id === memId ? { ...m, pinned: !m.pinned } : m,
        ),
      })),
    })),

  deleteMemory: (memId) => {
    set((s) => ({
      spaces: updateActiveSpace(s.spaces, s.activeSpaceId, (sp) => ({
        ...sp,
        memories: sp.memories.filter((m) => m.id !== memId),
      })),
    }));
    toast.add({ title: "已删除该记忆条目", type: "info" });
  },
}));

export function useActiveSpace(): WorkspaceSpace {
  return useWorkspaceStore(
    (s) => s.spaces.find((sp) => sp.id === s.activeSpaceId) ?? s.spaces[0]!,
  );
}
