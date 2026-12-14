import type { ConnectorAccountView, PendingItem as CorePendingItem } from "@lila/protocol";
import { mapCorePendingToUiPending } from "./pending-mapper";
import type {
  DrawerStep,
  GlobalConnector,
  ModelProfile,
  WorkspaceSpace,
} from "./workspace-store";

// Demo pending items intentionally flow through the exact same Core -> UI mapper
// so UI verification in standalone/demo mode always matches real Electron behavior.
const DEMO_WORK_PENDING_CORE: CorePendingItem[] = [
  {
    id: "p-wa-1",
    spaceId: "work",
    topicId: "mall",
    taskId: null,
    botId: "lead",
    kind: "action_approval",
    title: "发送 WhatsApp 消息给 陈总（VIP）",
    status: "pending",
    createdAt: new Date().toISOString(),
    preview: {
      summary: "发送 WhatsApp 消息给 陈总（VIP）",
      connectorId: "whatsapp",
      connectorName: "WhatsApp（个人号）",
      actionName: "send_message",
      fields: [
        { label: "接收方", value: "客户对接群 · 陈总（VIP）" },
        {
          label: "消息正文",
          value:
            "陈总您好，测试环境并发刷新掉登录态的原因已定位，正在修复并回归测试，预计今天 16:00 前上线，上线后我第一时间在群里同步您。",
          editable: true,
          fieldKey: "text",
        },
      ],
      warning: "消息发出后不可撤回，请核对接收方与正文。",
    },
  },
  {
    id: "p-gh-1",
    spaceId: "work",
    topicId: "mall",
    taskId: "task-demo-1",
    botId: "eng",
    kind: "action_approval",
    title: "创建 GitHub PR（fix/session-refresh-race → main）",
    status: "pending",
    createdAt: new Date().toISOString(),
    preview: {
      summary: "创建 GitHub PR（fix/session-refresh-race → main）",
      connectorId: "github",
      connectorName: "GitHub",
      actionName: "create_pr",
      branch: "fix/session-refresh-race",
      baseBranch: "main",
      diffFile: "src/auth/token-refresh.ts",
      diffAdd: 4,
      diffDel: 2,
      diffTests: "14/14 单测通过",
      hasDiff: true,
      fields: [
        { label: "目标仓库", value: "acme/commerce-app" },
        { label: "分支", value: "fix/session-refresh-race → main" },
        {
          label: "PR 标题",
          value: "fix(auth): deduplicate concurrent token refresh",
          editable: true,
          fieldKey: "title",
        },
        {
          label: "PR 说明",
          value: "合并并发刷新请求并修正缓存过期偏移，14 项单测全部通过。",
          editable: true,
          fieldKey: "body",
        },
      ],
      warning: "将在远程 GitHub 仓库 acme/commerce-app 创建 Pull Request。",
    },
  },
];

export const INITIAL_SPACES: WorkspaceSpace[] = [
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
      { id: "sc-1", accountId: "demo-1", connectorId: "whatsapp", icon: "whatsapp", name: "WhatsApp · 客户对接群", detail: "高优穿透：陈总（VIP）", dot: "success", enabled: true },
      { id: "sc-6", accountId: "demo-1", connectorId: "whatsapp", icon:"whatsapp", name:"财务对账群",detail:"每周五对账",dot:"success",enabled:true },
      { id: "sc-2", accountId: "demo-2", connectorId: "github", icon: "github", name: "GitHub · acme/commerce-app", detail: "增量同步 PR / Issue / CI", dot: "info", enabled: true },
      { id: "sc-3", accountId: "demo-3", connectorId: "asana", icon: "asana", name: "Asana · Q4 产品研发总看板", detail: "每 10 分钟同步任务变更", dot: "warning", enabled: true },
      { id: "sc-4", accountId: "demo-4", connectorId: "email", icon: "mail", name: "工作邮箱 · INBOX", detail: "IMAP 增量拉取", dot: "success", enabled: true },
      { id: "sc-5", icon: "folder", name: "本地工作区 · ~/code/commerce-app", detail: "OS 沙箱写保护", dot: "muted", enabled: true },
    ],
    events: [
      { id: "ev-1", accountId: "demo-1", connectorId: "whatsapp", scopeId: "sc-1", source: "WhatsApp", icon: "whatsapp", time: "10:02", author: "陈总（VIP）", urgent: true, topicName: "商城改版", title: "测试环境并发刷新偶尔掉登录态", body: "刚测试同事反馈多开标签页刷新会踢回登录页，今天下午前能修复上线吗？" },
      { id: "ev-2", accountId: "demo-2", connectorId: "github", scopeId: "sc-2", eventType: "pr", source: "GitHub", icon: "github", time: "09:46", author: "ci-bot", urgent: false, topicName: "商城改版", title: "PR #418 CI Checks Passed", body: "acme/commerce-app 分支构建与 42 项集成测试通过，等待合入登录后置修复。" },
      { id: "ev-3", accountId: "demo-3", connectorId: "asana", scopeId: "sc-3", source: "Asana", icon: "asana", time: "09:20", author: "周磊", urgent: false, topicName: "商城改版", title: "任务「支付回调压测」截止时间更新", body: "截止时间由周五调整为明天 18:00，与数据看板导出接口共用同一后端小组排期。" },
      { id: "ev-4", accountId: "demo-4", connectorId: "email", scopeId: "sc-4", source: "Email", icon: "mail", time: "09:05", author: "林楠", urgent: false, topicName: "数据看板", title: "新版 Q4 核心指标口径表格（请确认）", body: "附件更新了复购率与留存率 SQL 口径，请确认对外看板是否统一剔除内部测试单。" },
      { id: "ev-5", accountId: "demo-3", connectorId: "asana", scopeId: "sc-3", source: "Asana", icon: "asana", time: "昨天 19:15", author: "张明", urgent: false, topicName: "数据看板", title: "周报导出接口移至「待评审」", body: "已完成 CSV 流式导出改造，百万行耗时从 28s 降至 4.2s。" },
      { id: "ev-6", accountId: "demo-1", connectorId: "whatsapp", scopeId: "sc-6", source: "WhatsApp", icon: "whatsapp", time: "昨天 17:40", author: "财务对账群 · 小吴", urgent: false, topicName: "日常通用", title: "周五下午例行对账会议时间确认", body: "暂定周五 15:00 腾讯会议同步上线清单，已静默归档。" },
    ],
    schedules: [
      { id: "s1", name: "工作日早报", cron: "30 9 * * 1-5", desc: "汇总昨晚至今 WhatsApp / Email / Asana / GitHub 增量，按项目分组呈现", enabled: true },
      { id: "s2", name: "下班前晚报", cron: "0 18 * * 1-5", desc: "盘点当日未处理待拍板项、即将逾期的 Asana 任务与当日代码提交", enabled: true },
    ],
    bots: [
      { id: "lead", name: "Lila", role: "主助手 · DeepSeek-V3", status: "在线", tone: "success", busy: false, avatar: "L", progress: null },
      { id: "eng", executorKind: "pi_coding", name: "工程师", role: "pi-coding-agent · 沙箱", status: "待确认 PR", tone: "warning", busy: true, taskTitle: "修复商城登录态刷新超时 Bug", taskDesc: "单测通过 14/14 · 等待确认推送 PR", avatar: "工", progress: 88 },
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
    pendingItems: DEMO_WORK_PENDING_CORE.map(mapCorePendingToUiPending),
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
      { id: "sc-p1", accountId: "demo-p1", connectorId: "email", icon: "mail", name: "个人邮箱 · INBOX", detail: "IMAP 增量拉取", dot: "success", enabled: true },
    ],
    events: [
      { id: "ev-p1", accountId: "demo-p1", connectorId: "email", scopeId: "sc-p1", source: "Email", icon: "mail", time: "昨晚 22:10", author: "东方航空", urgent: false, topicName: "生活行程", title: "MU5120 航班值机提醒（明晚 19:20）", body: "上海虹桥 T2 -> 北京首都 T2，已开放线上值机选座。" },
    ],
    schedules: [
      { id: "sp-1", name: "每日晨间行程提醒", cron: "30 8 * * *", desc: "梳理今日航班、账单与个人邮箱重要来信", enabled: true },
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

export const DEMO_ACCOUNTS: ConnectorAccountView[] = INITIAL_SPACES.flatMap(space =>
  space.scopes.flatMap((scope,index,scopes) => scope.accountId && scope.connectorId && scopes.findIndex(s=>s.accountId===scope.accountId)===index ? [{
    id: scope.accountId,
    connectorId: scope.connectorId,
    displayName: `${space.name} · ${scope.name}`,
    authState: "connected" as const,
    meta: {},
    updatedAt: new Date(0).toISOString(),
  }] : []),
);

// Standalone preview fixtures never replace desktop data.
export function previewSpaces(scene:string|null):WorkspaceSpace[]{
  const work=INITIAL_SPACES[0]!;
  if(scene==="empty")return [{...work,topics:work.topics.slice(0,1),bots:work.bots.slice(0,1),messages:[],pendingItems:[],scopes:[],events:[],artifacts:[],memories:[],schedules:[]}];
  if(scene==="partial")return [{...work,syncErrors:["GitHub 账号需要重新连接"]}];
  if(scene==="large"){
    const memories=Array.from({length:1000},(_,i)=>({...work.memories[2]!,id:`long-${i}`,title:`跨区域交付 ${i+1} · ${"CustomerDelivery".repeat(7)}`,updatedBy:"ai" as const}));
    return [{...work,memories},...Array.from({length:8},(_,i)=>({...INITIAL_SPACES[1]!,id:`space-${i+2}`,name:`跨区域协作计划 · ${i+2}`}))];
  }
  return INITIAL_SPACES;
}

export const INITIAL_DRAWER_STEPS: DrawerStep[] = [
  { done: true, text: "加载仓库上下文 AGENTS.md 与绑定目录 ~/code/commerce-app" },
  { done: true, text: "定位 src/auth/token-refresh.ts：并发请求同时触发刷新导致旧令牌失效" },
  { done: true, text: "修改 refreshSession 合并 in-flight Promise，并提前 60s 过期缓存" },
  { done: true, text: "在沙箱内运行 pnpm test auth — 14/14 全部通过" },
  { done: false, text: "等待用户确认：推送分支并创建 Pull Request" },
];

export const INITIAL_CONNECTORS: GlobalConnector[] = [
  { id: "whatsapp", name: "WhatsApp（个人号）", icon: "whatsapp", tone: "success", statusLabel: "长连接在线", mode: "Baileys 独立子进程 · 扫码授权", scopes: "已授权给：工作空间（客户对接群、陈总）" },
  { id: "github", name: "GitHub", icon: "github", tone: "success", statusLabel: "双轨就绪", mode: "轻量 Octokit + 工程师 gh CLI", scopes: "已授权给：工作空间（acme/commerce-app）" },
  { id: "asana", name: "Asana", icon: "asana", tone: "info", statusLabel: "每 10 分钟同步", mode: "增量轮询 · modified_since", scopes: "已授权给：工作空间（Q4 产品研发总看板）" },
  { id: "email", name: "Email 邮箱", icon: "mail", tone: "success", statusLabel: "IMAP 已连接", mode: "imapflow + nodemailer", scopes: "已授权给：工作空间、个人空间" },
  { id: "local", name: "本地工作区", icon: "folder", tone: "muted", statusLabel: "OS 沙箱保护", mode: "macOS Seatbelt 目录限制", scopes: "已授权给：工作空间（~/code/commerce-app）" },
  { id: "mcp-bridge", name: "MCP 桥接", icon: "plug", tone: "muted", statusLabel: "未配置", mode: "标准 stdio / HTTP MCP Server", scopes: "可按需挂载企业内部或社区 MCP 工具" },
];

export const MODEL_PROFILES: ModelProfile[] = [
  { label: "Lila 主对话", model: "DeepSeek-V3 (deepseek-chat)", desc: "日常对话、轻查询直办与任务调度" },
  { label: "深度分析（Reasoning）", model: "DeepSeek-R1 (deepseek-reasoner)", desc: "跨项目排期分析与复杂文档梳理" },
  { label: "工程师（Coding）", model: "DeepSeek-V3 · pi-coding-agent", desc: "本地仓库排查、编辑与沙箱测试" },
  { label: "后台归档（Utility）", model: "DeepSeek-V3 / 兼容网关", desc: "滚动摘要压缩与定时早报初筛" },
];
