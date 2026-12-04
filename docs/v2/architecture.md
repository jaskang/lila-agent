# 核心技术架构设计（v2）

本文档定义新产品的核心运行架构、模块边界与关键工程选型，彻底摆脱历史单会话编程客户端的束缚，围绕**“永续空间（Space）+ 插件化外部连接器 + 多 Bot 异步编排 + 本地工程师执行”**从零构建。

---

## 1. 架构原则与技术栈选型

严格遵循**“核心编排自控轻量，基础设施复用社区最成熟方案，界面优先采用 shadcn/ui（Base UI）”**的原则：

| 层级                 | 选型                                                                          | 选型理由                                                                                                                                                                                       |
| :------------------- | :---------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **桌面壳**           | **Electron** + electron-vite                                                  | Windows 企业办公本兼容与中文 IME 体验无短板；内置 Node 运行时，全栈 TypeScript 共享协议与类型，打包分发成熟                                                                                    |
| **前端界面**         | React 19 + Tailwind CSS v4 + **shadcn/ui（Base UI）** + Zustand               | 复用成熟基础组件与 AI 组件，富文本/Markdown/Diff/扫码向导/表单卡片迭代效率最高                                                                                                                 |
| **本地后台常驻引擎** | **独立常驻 Node Core 进程**（`ELECTRON_RUN_AS_NODE=1`）                       | 关闭窗口后保持个人 WhatsApp 长连接、定时巡检与后台任务不断线；UI 与 Core 通过 WebSocket 解耦，未来可无缝扩展移动端或企业内网部署                                                               |
| **模型抽象层**       | **Vercel AI SDK（`ai`）**                                                     | TS 生态最成熟的多厂商统一抽象：原生一套代码覆盖 DeepSeek、国内 OpenAI 兼容网关（火山引擎/阿里云百炼/硅基流动/私有部署）及海外 Claude / GPT / Gemini，内置流式、Tool Calling 与强类型结构化输出 |
| **本地持久化**       | **SQLite（`better-sqlite3`）+ Drizzle ORM + FTS5**                            | 单文件零运维、强事务保证 Task 状态机与外部事件去重不乱、原生毫秒级全文检索（支撑永续对话回溯）                                                                                                 |
| **凭据安全**         | Electron `safeStorage` / OS 钥匙串（macOS Keychain / Windows DPAPI）          | API Key、OAuth Token、IMAP 密码全部加密存储，不落明文到 SQLite 或配置文件                                                                                                                      |
| **定时调度**         | `croner`                                                                      | 轻量、支持时区与持久化 Cron 表达式，驱动插件轮询与总管早/午/晚报                                                                                                                               |
| **工程师 OS 沙箱**   | `@anthropic-ai/sandbox-runtime`（macOS Seatbelt / Linux bwrap）+ 显式命令闸门 | 内核级限制命令写入范围与敏感目录读取；Windows 端通过显式命令审批与工作区路径守卫兜底                                                                                                           |
| **协议校验**         | Zod + TypeScript                                                              | 前后端 WebSocket 命令、插件 Schema、模型结构化输出统一校验                                                                                                                                     |

---

## 2. 总体进程拓扑与故障隔离

整个系统采用**四类进程边界**，确保 UI 不卡顿、长连接崩溃不拖垮内核、工程师执行命令不越界：

```text
┌────────────────────────────────────────────────────────────────────┐
│  Electron App（Renderer + Main）                                    │
│  ├─ Renderer：纯视图与交互状态（React + shadcn/ui + Worker 高亮）   │
│  └─ Main：单实例锁、系统托盘/常驻保活、拉起/复用 Core、OS 钥匙串桥接 │
└───────────────────────────────┬────────────────────────────────────┘
                                │ WebSocket（127.0.0.1 + 0600 本地 Token）
┌───────────────────────────────▼────────────────────────────────────┐
│  Local Core（独立常驻 Node 进程）                                   │
│  ├─ WsServer          ：鉴权、Snapshot 推送、增量事件广播、命令分发 │
│  ├─ SpaceOrchestrator ：总管调度、Worker Task 池、Pending 状态机    │
│  ├─ ContextEngine     ：4 层上下文组装、后台滚动压缩、长期记忆提炼   │
│  ├─ PluginHost        ：账号管理、Scope 路由、轮询调度、写操作闸门  │
│  ├─ EventRouter       ：去重入库、高优紧急规则匹配、定时简报触发     │
│  ├─ ModelGateway      ：多厂商适配、Model Profile 路由、容错与用量  │
│  └─ Storage (SQLite)  ：消息/摘要/记忆/Task/Pending/Event/Schedule  │
└──────────────┬────────────────────────────────────┬────────────────┘
               │ IPC（独立子进程防崩隔离）            │ 受控子进程（OS 沙箱）
┌──────────────▼──────────────────┐  ┌──────────────▼────────────────┐
│  Long-lived Plugin Workers      │  │  Engineer Execution Sandbox   │
│  如：个人 WhatsApp（Baileys）    │  │  bash / git / test / build    │
│  独立心跳保活、断线退避重连      │  │  限制写入绑定目录、屏蔽敏感文件│
└─────────────────────────────────┘  └───────────────────────────────┘
```

**解耦收益**：
UI 完全不直接碰数据库、模型 SDK 或外部插件，只消费 Core 的领域协议。未来若需要轻量原生客户端或手机端审批端，只需接入同一个 WebSocket 协议即可。

---

## 3. 核心引擎一：空间编排引擎（Space Orchestrator）

### 3.1 并发与执行模型

- **总管（Lead Bot）按 Space 串行**：同一空间内的用户新消息、定时汇总触发、高优事件唤醒进入该空间的 **Lead Turn 队列** 顺序执行，避免总管自己并发回复互相打架。
- **专业 Bot（Worker Bot）按 Task 并行**：总管可以一次派发多个 `Task`（例如：同时让工程师排查 Bug + 让事务专员整理本周 Asana 延期清单），每个 `Task` 在**完全隔离的上下文**中异步执行，主对话流立即释放，用户可继续聊其他话题。

### 3.2 总管直办 vs 异步派单的判定机制

为兼顾国产模型（DeepSeek）的响应速度与稳定性，总管（Lead Bot）拥有一组精心克制的工具集：

1. **直办只读工具**（秒级执行，不派单）：
   - `query_events`：按插件/时间/联系人/Topic 查询本地已同步的 WhatsApp、Email、Asana、GitHub 事件
   - `search_space_history`：通过 SQLite FTS5 检索已被压缩归档的历史原话与旧任务档案
   - `read_plugin_detail`：必要时对单个对象发起实时只读查询（如拉取某个 PR 的最新 Diff 或单条 Asana 详情）
2. **快捷动作提议工具**：
   - `propose_action`：针对简单明确的外部写操作（如“帮我回张三一条 WhatsApp 说 4 点前上线”），直接生成 `PendingItem` 确认卡片供用户一键审批，无需劳师动众起子任务。
3. **异步派单与管理工具**：
   - `dispatch_task`：向指定专业 Bot（如 `engineer`、`ops`、`researcher`）下发结构化任务简报（含目标、Topic、背景摘要、允许使用的插件 Scope 列表）。
   - `steer_task` / `cancel_task`：当用户在空间里补充要求或叫停某个进行中任务时，向运行中的 Worker 注入纠偏指令或中止。
4. **记忆维护工具**：
   - `upsert_memory`：将用户明确交代的新规则、联系人关系或关键决策即时写入空间长期记忆。

### 3.3 Task 与 Pending 状态机

```text
Task 生命周期：
  queued ──▶ running ──▶ waiting_user（触发阻塞提问或写操作审批）
                ▲             │
                │  用户回答/批准│
                └─────────────┘
                │
                ├──▶ completed（产 summary + artifacts，通知总管入空间汇报）
                ├──▶ failed（记录错误原因，通知总管告知用户）
                ├──▶ cancelled（用户主动取消）
                └──▶ interrupted（Core 异常退出重启后自动标记，支持一键继续）
```

**持久化保障**：
与旧架构“待处理项仅存内存”不同，v2 中所有的 `Task` 状态、执行步骤（`task_steps`）以及 `PendingItem`（阻塞提问、写操作草稿）**全部持久化在 SQLite**。即使重启应用或 Core 升级，用户的待拍板卡片和历史任务记录都不会丢失；用户确认某个外部写操作卡片时，Core 直接从 SQLite 读出已审阅参数执行，具备幂等保护（防止重复发邮件或 WhatsApp）。

---

## 4. 核心引擎二：永续上下文与三层记忆引擎（Context Engine）

解决“永续对话聊几个月不爆上下文、在 DeepSeek 上依然清醒不失忆”的核心是**分层定额组装 + 后台规则压缩 + 全文索引兜底**。

### 4.1 每次总管响应的 4 层 Context Assembler

总管每次推理前，Core 按固定 Token 预算（默认目标窗口 **16k ~ 28k tokens**，可按模型上限微调）确定性组装上下文：

1. **L0：身份、空间边界与当前时间（~1.5k tokens）**
   - 总管角色设定、当前日期时间、空间内定义的 `Topics` 清单、当前空间绑定的外部 `Scopes` 清单、空间内可用 `Worker Bots` 能力目录。
2. **L3：长期空间记忆（~2k ~ 4k tokens，永远优先注入）**
   - 从 SQLite 读取当前空间的置顶记忆与高权重结构化记忆，按 `Topic` 分组呈现（例如：`[通用/联系人]`、`[项目 A/关键决策]`、`[项目 B/排期约束]`）。
   - **可纠偏性**：侧栏展示的就是这份真实数据，用户改完下一轮对话立刻生效。
3. **L2：归档摘要 + 活跃任务活页板（~3k ~ 6k tokens）**
   - 最近若干段历史对话的滚动归档摘要（`message_summaries`）；
   - 当前空间内所有 `running` / `waiting_user` 以及近 24 小时 `completed` 的 `Task` 精简状态摘要，让总管天然掌握全局进展。
4. **L1：近期原始对话流（~8k ~ 15k tokens）**
   - 尚未被归档的最新原始消息（保留完整上下文连贯性）。

### 4.2 规则驱动的后台滚动压缩（用户完全无感）

压缩绝不在用户等待回复的主路径上同步卡住，而是由后台异步作业触发：

- **触发阈值**：当某空间未归档的 L1 原始消息超过 **40 条** 或累计超过 **12,000 tokens** 时，触发后台压缩任务。
- **窗口切片**：保留最新的 **15 条** 原始消息留在 L1（确保当下话题连续），将更早的那一批（约 25 条）切为一个压缩批次。
- **结构化归档（采用强 Schema `generateObject`）**：
  - 生成一条 `message_summary` 记录：包含覆盖的时间范围、涉及的 `Topic`、关键结论、未完事项、关联的 `Task ID`；
  - 同步抽取值得长期保留的事实/决策/偏好候选，与现有 L3 长期记忆做去重合并（新建或更新条目，记录来源消息 ID 以便溯源）。
- **原文永不销毁**：原始消息标记 `archived_in_summary_id` 后退出 L1 窗口，但永久保留在 SQLite 与 **FTS5 全文索引** 中。任何历史细节都可由总管通过 `search_space_history` 随时精准召回。

---

## 5. 核心引擎三：多模型中立路由网关（Model Gateway）

通过 **Vercel AI SDK** 封装统一的模型调用层，既为中国大陆用户提供开箱即用的国产模型体验，也为未来海外客户保留零成本切换能力。

### 5.1 厂商支持矩阵

- **国产优先**：DeepSeek 官方 API、火山引擎方舟、阿里云百炼、硅基流动、月之暗面/智谱等标准 OpenAI-Compatible 端点，以及**企业自建私有网关**（Base URL + API Key）。
- **海外原生**：Anthropic（Claude）、OpenAI（GPT）、Google（Gemini）。

### 5.2 分层 Model Profile（按角色与作业选模）

不把所有请求硬绑到同一个模型，系统内置 4 个逻辑档位，用户或企业管理员可自由映射：

| Profile 档位                            | 适用场景                                                            | 推荐默认（国内示例）     | 推荐默认（海外示例）       |
| :-------------------------------------- | :------------------------------------------------------------------ | :----------------------- | :------------------------- |
| **`lead`（总管对话）**                  | 日常对话、轻查询、意图拆解与汇报（要求快、工具调用稳）              | DeepSeek-V3（Chat）      | Claude Sonnet / GPT-4o     |
| **`worker_reasoning`（深度分析/规划）** | 复杂多源事务梳理、跨项目冲突分析、长文档研读                        | DeepSeek-R1 / V3         | Claude Sonnet / Gemini Pro |
| **`worker_coding`（工程师 Bot）**       | 读代码库、定位 Bug、写代码与修测试                                  | DeepSeek-V3 / 强代码模型 | Claude Sonnet / Opus       |
| **`utility`（后台压缩/摘要/分类）**     | 定时简报初筛、消息滚动压缩、Topic 自动归类（要求便宜、快、JSON 稳） | DeepSeek-V3 / Qwen-Plus  | GPT-4o-mini / Gemini Flash |

### 5.3 针对国产模型的工程容错措施

1. **工具精简暴露**：每次调用只注入当前空间/当前 Task 真正需要的少量工具（通常控制在 5~12 个以内），大幅降低 DeepSeek 在大工具集下的误调率。
2. **结构化输出修复循环**：压缩、记忆提炼与派单参数均通过 Zod 校验，解析失败时自动带校验错误反馈重试最多 2 次，兜底退化为安全文本摘要，不中断主流程。
3. **死循环与成本熔断**：单个 Worker Task 设置最大步数上限（如 25 步，工程师 Bot 可放宽至 50 步）与连续同类报错检测，超限自动挂起向用户求助而非空烧 Token。

---

## 6. 核心引擎四：工程师 Bot 执行引擎与安全边界（Phase 1 必含）

Phase 1 将**工程师 Bot**作为空间内的一等专业角色纳入，使其能够结合 GitHub Issue、Asana 任务和 WhatsApp 客户反馈，直接在本地代码仓库中排查、修改并验证代码。

### 6.1 工作区绑定（统一纳入 Scope 体系）

- 本地代码仓库目录作为一种标准连接器 **`local-workspace`** 挂载到空间的 Scope 中（同一个空间可绑定 1~N 个本地项目目录，并分别关联到空间内的 `Topic`）。
- 工程师 Bot 仅能访问该空间已绑定（且本次 Task 简报授权）的本地目录，默认无法越界读取用户电脑上的其他隐私目录。

### 6.2 能力工具集与三级安全闸门

工程师 Bot 在隔离的 Task 上下文中具备代码读写与命令执行能力，安全控制**硬编码在 Core 执行层**：

| 操作类型                 | 示例                                                                                      | 默认策略                                                                                                                                                                                                |
| :----------------------- | :---------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **只读探索**             | 读文件、目录树、`ripgrep` 搜索、`git status/diff/log`、`gh pr/issue/run view\|list\|diff` | **自动放行**                                                                                                                                                                                            |
| **绑定工作区内代码编辑** | 修改/新建绑定仓库内的源码文件、创建本地分支                                               | **工作区内放行（可配置为“改前确认”）**，执行完毕自动生成本轮 Git Diff 摘要与变更清单作为 Task Artifact 供审阅                                                                                           |
| **本地终端命令执行**     | `pnpm test`、`tsc`、构建脚本、包安装                                                      | **OS 沙箱运行**（macOS Seatbelt / Linux bwrap 限制仅可写当前工作区与 `/tmp`，屏蔽 `~/.ssh`、钥匙串与敏感凭据）；静态可证只读/常规测试命令可加入工作区白名单，未知写命令/联网命令触发 `PendingItem` 审批 |
| **外部高影响动作**       | `git push`、`gh pr create/merge`、`gh issue create/comment`、修改远程分支、删除仓库外文件 | **100% 强制拦截为 `PendingItem` 确认卡片**（含完整分支、提交与 Diff 预览）                                                                                                                              |

> **GitHub 交互优先策略**：检测到本机已安装并登录 `gh` CLI 时，工程师 Bot 在本地仓库上下文中优先使用 `gh` CLI（极省 Token、原生覆盖 CI 日志与 PR Review 长尾能力）；同时总管与定时早报继续走轻量 `@octokit/rest` 插件，确保普通无 CLI 环境的员工与后台增量同步同样可用。

### 6.3 执行后端实现与插拔设计（`CodingExecutor` 多后端）

专业 Bot（尤其是工程师 Bot、代码评审员等本地执行型 Worker Bot）的执行循环抽象为独立的 `CodingExecutor` 接口，**只服务于隔离的 Worker Task，绝不反向绑架总管 Bot（Lead Bot）的空间永续上下文模型、存储格式或记忆机制**：

- **成员级后端路由（`bots.executor_kind`）**：
  - **总管 Bot（Lead Bot）**：固定走 `builtin`（`ModelGateway` + Vercel AI SDK），保证 4 层上下文组装、后台滚动压缩、FTS5 历史召回与 L3 长期记忆由 Core 100% 确定性掌控。
  - **专业 Bot（Worker Bot）**：默认走 `builtin`（通用事务/调研）或 `pi_coding`（默认工程师），并允许用户在空间内按成员自由选用 **`agy_acp`** 或 **`codex_app_server`**。同一空间内可混编多个不同后端的成员（例如总管用 DeepSeek API、工程师 A 用 `agy acp`、工程师 B 用 `codex app-server`）。
- **Phase 1 M2 内置三大代码执行后端**：
  1. **默认开箱即用后端：`PiCodingExecutor`（`pi_coding`，原版 `pi-coding-agent` SDK）**：
     - 纯 Node/TS 库，直接运行在 Electron 自带 Node 进程内，零外部 CLI 安装门槛，适合所有团队成员（含非研发或未订阅外部编程 CLI 的用户）；
     - 默认仅暴露精简核心工具，避免工具膨胀对 DeepSeek 造成干扰，同时免费获得精准代码编辑、超大命令输出截断、长任务中途自动 Compaction、原生 `AGENTS.md`/Skills 加载与运行中 `Steer`；
     - Core 将 `ModelGateway` 配置注入，并通过钩子接管 `tool_call`（桥接 OS 沙箱、`gh` 写子命令与越界操作的 `PendingItem` 确认）及流式事件。
  2. **Antigravity CLI 后端：`AgyAcpExecutor`（`agy_acp`，基于 `agy acp --stdio`）**：
     - 通过标准 **ACP（Agent Client Protocol）stdio JSON-RPC** 协议连接本机已登录的 `agy` CLI（按需启用 `--sandbox`、`--add-dir`、`--process-per-session`），直接复用用户本机的 Antigravity 订阅额度、模型、Skills 与 Hooks；
     - **双向事件与审批桥接**：将 ACP 流式思考与工具调用实时映射为 `task_steps`，将 ACP 的工具权限请求拦截转为 Lila 统一的 `PendingItem`（待我拍板卡片），支持中途取消（cancel）、运行中纠偏（steer）及按 `external_session_id` 续跑；
     - **生态复利**：作为标准 ACP 客户端实现，后续扩展其他支持 ACP 的 Agent CLI（如 Gemini CLI / OpenCode / Claude Code 适配器）可复用同一协议层。
  3. **OpenAI Codex CLI 后端：`CodexAppServerExecutor`（`codex_app_server`，基于 `codex app-server --stdio`）**：
     - 通过 Codex 原生面向 IDE/桌面端的 **`codex app-server --stdio`** 双向 JSON-RPC 协议接入本机已登录的 `codex` CLI（支持默认 `workspace-write` 沙箱、`-C <workspaceDir>` 目录约束及可选模型覆盖）；
     - 同样将流式执行轨迹映射至 `task_steps`，将 Codex 的命令/文件审批请求桥接为 Lila 的 `PendingItem` 确认卡片，支持运行中 `steer` 与会话续跑，杜绝非交互模式下的静默越权或后台卡死。
- **外部引擎统一约束**：
  - **可用性探测**：Core 自动探测本机 `agy` / `codex` 安装与登录状态，未就绪时在团队成员配置界面明确提示安装/登录指引，不阻塞默认 `pi_coding` 使用；
  - **工作区与安全底线**：启动 `agy acp` / `codex app-server` 时严格限定在当前空间绑定的 `local-workspace` 目录范围，默认启用各自内置沙箱，禁止自动开启 `--dangerously-*` 裸奔模式；
  - **上下文喂入与演进**：M2 阶段由总管在派单 `TaskBrief` 中注入目标、Topic 与相关空间记忆摘要；后续阶段可由 Core 暴露只读本地 MCP Server 挂接给 `agy` / `codex`，使其按空间权限主动查询历史与外部连接器只读数据。
