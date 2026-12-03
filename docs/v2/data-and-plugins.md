# 数据模型、统一插件契约与通信协议（v2）

本文档定义 Core 的本地持久化模型（SQLite）、统一外部连接器（Connector）的 TypeScript 契约、首批插件的落地规格，以及 Core ↔ Desktop 的领域通信协议。

---

## 1. 本地数据模型（SQLite + FTS5）

本地数据目录（macOS：`~/Library/Application Support/<AppName>`，Windows：`%APPDATA%\<AppName>`）采用**单 SQLite 数据库（WAL 模式）+ 附件/产出物文件目录**。所有凭据密文存放在操作系统钥匙串中，数据库中仅存凭据引用 ID。

### 1.1 核心表设计

| 表名                     | 职责                                | 关键字段与约束                                                                                                                                                                                                                                                                                                                                           |
| :----------------------- | :---------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **`spaces`**             | 空间（上下文与权限边界）            | `id`, `name`, `template_id`, `description`, `config_json`（汇报日程、压缩阈值、高优提醒规则）, `archived_at`, `created_at`                                                                                                                                                                                                                               |
| **`space_topics`**       | 空间内项目/主题分类维度             | `id`, `space_id`, `name`, `color`, `description`, `status`（`active` / `archived`）                                                                                                                                                                                                                                                                      |
| **`bots`**               | 空间内成员（总管与专业 Bot）        | `id`, `space_id`, `role_key`（`lead` / `engineer` / `ops` / ...）, `name`, `is_lead`, `system_prompt`, `model_profile`, `allowed_tools_json`, `status`（`idle` / `busy`）                                                                                                                                                                                |
| **`messages`**           | 永续空间原始对话流                  | `id`, `space_id`, `topic_id?`, `sender_type`（`user` / `lead` / `worker` / `system`）, `sender_bot_id?`, `kind`（`chat` / `digest` / `task_report` / `pending_notice`）, `content`, `meta_json`, `archived_in_summary_id?`, `created_at`                                                                                                                 |
| **`message_summaries`**  | 滚动压缩后的历史归档节点            | `id`, `space_id`, `topic_ids_json`, `first_message_id`, `last_message_id`, `summary_text`, `key_decisions_json`, `related_task_ids_json`, `created_at`                                                                                                                                                                                                   |
| **`memories`**           | L3 长期结构化空间记忆（可见可编辑） | `id`, `space_id`, `topic_id?`, `category`（`fact` / `decision` / `contact` / `preference` / `rule`）, `title`, `content`, `pinned`, `source_message_id?`, `updated_by`（`ai` / `user`）, `updated_at`                                                                                                                                                    |
| **`tasks`**              | 专业 Bot 异步任务工单               | `id`, `space_id`, `topic_id?`, `bot_id`, `title`, `brief_json`（目标/背景/授权 Scope）, `status`（`queued` / `running` / `waiting_user` / `completed` / `failed` / `cancelled` / `interrupted`）, `progress_text`, `result_summary`, `error_text`, `created_at`, `finished_at`                                                                           |
| **`task_steps`**         | 任务隔离上下文与步骤轨迹            | `id`, `task_id`, `seq`, `step_type`（`thought` / `tool_call` / `tool_result` / `steer` / `artifact`）, `payload_json`, `created_at`                                                                                                                                                                                                                      |
| **`pending_items`**      | 待拍板项（阻塞提问 + 写操作确认）   | `id`, `space_id`, `topic_id?`, `task_id?`, `bot_id`, `kind`（`question` / `action_approval`）, `title`, `preview_json`（人类可读卡片内容）, `action_payload_json`（待执行的插件动作及参数）, `status`（`pending` / `approved` / `edited_approved` / `rejected` / `expired`）, `user_response_json`, `executed_at`, `execution_result_json`, `created_at` |
| **`connector_accounts`** | 全局已授权的外部账号                | `id`, `connector_id`（`whatsapp` / `email` / `asana` / `github` / `local-workspace`）, `display_name`, `auth_state`（`connected` / `reauth_required` / `error`）, `secret_ref`, `meta_json`, `updated_at`                                                                                                                                                |
| **`space_scopes`**       | 空间级外部关注范围绑定              | `id`, `space_id`, `account_id`, `topic_id?`, `scope_external_id`, `scope_name`, `scope_type`, `permissions_json`（如只读/可提议写）, `urgent_rules_json`（高优即时提醒规则）, `sync_cursor`, `last_synced_at`                                                                                                                                            |
| **`external_events`**    | 外部插件采集的标准化事件库          | `id`, `account_id`, `space_id`, `scope_id`, `topic_id?`, `connector_id`, `external_id`, `event_type`, `author`, `title`, `body`, `raw_url`, `occurred_at`, `ingested_at`, `is_urgent`, `digested_at`<br>**唯一约束：`UNIQUE(account_id, external_id)`**（严格去重）                                                                                      |
| **`schedules`**          | 定时任务（早/午/晚报与周期巡检）    | `id`, `space_id`, `name`, `cron_expr`, `timezone`, `kind`（`digest` / `custom_prompt`）, `prompt_template`, `enabled`, `last_run_at`, `next_run_at`                                                                                                                                                                                                      |
| **`artifacts`**          | 产出物（文档、Diff 报告、导出表格） | `id`, `space_id`, `topic_id?`, `task_id?`, `kind`（`markdown` / `git_diff` / `file`）, `title`, `file_path`, `meta_json`, `created_at`                                                                                                                                                                                                                   |

### 1.2 全文检索索引（FTS5）

建立两张 FTS5 虚拟表（支持中文分词/Trigram 或 unicode61 + 自定义分词器，确保中文检索精准）：

- `messages_fts`：索引所有历史原始对话消息，支撑总管 `search_space_history` 随时回溯已压缩原话。
- `external_events_fts`：索引所有已采集的 WhatsApp 聊天、邮件正文、Asana 评论、GitHub Issue/PR，支撑总管秒级跨源查询。

### 1.3 幂等与安全约束

- **防重复采集**：`external_events` 通过 `(account_id, external_id)` 唯一键去重，轮询重叠或长连接重放不会产生脏事件。
- **防重复外发**：用户点击“确认发送”时，Core 使用 SQLite 事务先原子更新 `pending_items.status` 并校验 `executed_at IS NULL`，再触发插件执行并回写 `executed_at` 与 `execution_result_json`，杜绝双击或断线重连导致重复发邮件/WhatsApp。

---

## 2. 统一插件（Connector）TypeScript 接口契约

所有外部系统与本地工作区均实现同一套 `ConnectorDefinition` 契约，由 Core 的 `PluginHost` 统一托管生命周期、Scope 校验与写操作审批。

```ts
export type AuthMode = "qr_code" | "oauth" | "credentials" | "local_path";
export type ActionRiskLevel = "read" | "write" | "external_send";
export type IngestMode = "poll" | "stream" | "none";

export interface ScopeDescriptor {
  externalId: string; // 如 Asana Project GID、GitHub "owner/repo"、WhatsApp JID、本地路径
  name: string;
  scopeType: string; // "repo" | "project" | "chat" | "folder" | "directory"
  meta?: Record<string, unknown>;
}

export interface NormalizedExternalEvent {
  externalId: string; // 源系统唯一 ID，用于幂等去重
  scopeExternalId: string; // 归属的 Scope ID
  eventType: string; // "message" | "email" | "task_updated" | "issue" | "pr"
  author: string;
  title?: string;
  body: string;
  rawUrl?: string;
  occurredAt: string; // ISO 8601
  meta?: Record<string, unknown>;
}

export interface ActionPreviewCard {
  summary: string; // 人类一眼看懂的中文摘要，如 "发送 WhatsApp 消息给 客户张三"
  fields: Array<{ label: string; value: string; editable?: boolean; fieldKey?: string }>;
  warning?: string; // 风险提示，如 "将对外发送消息，发送后不可撤回"
}

export interface ConnectorAction<TInput = unknown, TOutput = unknown> {
  name: string;
  description: string;
  riskLevel: ActionRiskLevel;
  inputSchema: unknown; // Zod Schema
  /** 非 read 动作必须提供预览卡片渲染函数 */
  formatPreview?: (input: TInput, ctx: ActionContext) => Promise<ActionPreviewCard>;
  execute: (input: TInput, ctx: ActionContext) => Promise<TOutput>;
}

export interface ConnectorDefinition {
  id: string; // "whatsapp" | "email" | "asana" | "github" | "local-workspace" | "mcp-bridge"
  displayName: string;
  authMode: AuthMode;
  ingestMode: IngestMode;
  /** 是否需要在独立子进程隔离运行（如个人 WhatsApp 长连接） */
  isolatedWorker?: boolean;

  /** 1. 认证生命周期：发起扫码/OAuth/表单校验并测试连通性 */
  auth: {
    startAuth(
      params: Record<string, unknown>,
      emit: (event: AuthProgressEvent) => void,
    ): Promise<AuthResult>;
    testConnection(
      secret: DecryptedSecret,
    ): Promise<{ ok: boolean; displayName?: string; error?: string }>;
  };

  /** 2. 资源发现：列出可供空间勾选绑定的外部范围 */
  listScopes(secret: DecryptedSecret): Promise<ScopeDescriptor[]>;

  /** 3. 主动采集：支持增量轮询或长连接推流 */
  ingest?: {
    poll?(params: {
      secret: DecryptedSecret;
      scopes: BoundScope[];
    }): Promise<{ events: NormalizedExternalEvent[]; nextCursors: Record<string, string> }>;

    startStream?(params: {
      secret: DecryptedSecret;
      scopes: BoundScope[];
      onEvent: (event: NormalizedExternalEvent) => void;
      onStatusChange: (
        status: "connected" | "reconnecting" | "reauth_required",
        detail?: string,
      ) => void;
    }): Promise<{ stop(): Promise<void> }>;
  };

  /** 4. 供 Bot 调用的分级动作 */
  actions: ConnectorAction[];

  /** 5. 可选领域知识片段，注入到拥有该插件权限的 Bot 上下文中 */
  promptHint?: string;
}
```

### 硬性安全闸门（Core PluginHost 强制执行）

1. **Scope 隔离校验**：任何 Bot 调用插件 Action 前，Core 强制校验目标资源 ID 必须落在当前空间绑定的 `space_scopes` 白名单内。
2. **写操作拦截**：凡 `riskLevel !== "read"`，PluginHost 绝不直接调用 `execute`，而是先调用 `formatPreview` 生成 `ActionPreviewCard`，创建持久化 `PendingItem` 并挂起 Task / 推送卡片给用户；仅在收到用户 `approve`（含可选编辑后的参数）指令后才执行。

---

## 3. 首批核心插件落地规格（Phase 1）

### 3.1 个人 WhatsApp 插件（`whatsapp`）

- **底层成熟方案**：`@whiskeysockets/baileys`（基于 WhatsApp Web 多设备协议）。
- **进程与连接隔离**：`isolatedWorker: true`，运行在独立 Node 子进程，与 Core 通过 IPC 通信；内置指数退避断线重连与连接状态上报，避免协议波动影响 Core。
- **认证体验**：连接中心点击“绑定 WhatsApp” → 子进程生成二维码推给前端 → 手机扫码完成连接；多设备会话密钥加密存放在独立受限目录。
- **Scope 绑定**：列出个人聊天与群聊列表（JID + 名称），在空间中勾选需要关注的客户群/团队群/关键联系人。
- **风控与防封策略**：
  - 采集端只读接收并入库，不主动高频拉取全量历史；
  - 发送动作（`send_message` / `reply_message`）为 `external_send`，**100% 强制人工确认卡片**，且严格禁止批量群发行为。

### 3.2 Email 插件（`email`）

- **底层成熟方案**：`imapflow`（收信与增量拉取）+ `nodemailer`（SMTP 发信）。
- **认证体验**：支持常见邮箱预设模板（Gmail / Outlook / 腾讯企业邮 / 阿里企业邮 / 网易邮箱 / 自定义 IMAP+SMTP），输入账号与应用专用密码（或 OAuth2）自动填充主机端口并测试连通。
- **Scope 绑定**：按邮箱文件夹（如 INBOX、特定标签/文件夹）或白名单发件域名绑定到空间。
- **采集与动作**：按 IMAP `UID` 游标定时增量拉取正文与附件元信息；支持 `search_emails`（`read`）、`draft_or_send_email` / `reply_email`（`external_send`，需确认卡片）。

### 3.3 Asana 插件（`asana`）

- **底层成熟方案**：Asana REST API v1（轻量封装或官方 SDK）。
- **认证体验**：支持 Personal Access Token（Phase 1 最快落地）与 OAuth2。
- **Scope 绑定**：按 Workspace / Project 绑定到空间（若多个项目共用同一 Asana Project，直接整体挂进「工作」空间）。
- **采集与动作**：按 `modified_since` 增量拉取任务变更、截止日期临近项、指派给我的任务与新评论；支持 `get_task` / `list_tasks`（`read`）、`create_task` / `update_task` / `add_comment`（`write`，需确认卡片）。

### 3.4 GitHub 双轨方案（轻量 `github` 插件 + 工程师 Bot 优先 `gh` CLI）

明确避开官方 GitHub MCP（40~90 个工具定义带来 15k~55k tokens 的高额上下文税，对 DeepSeek 极不友好），按使用场景采用双轨分工：

- **轨道 A：轻量原生 `github` 插件（`@octokit/rest`）**——服务总管 Bot、后台定时巡检与非研发岗位员工：
  - **认证体验**：零外部 CLI 依赖，支持 PAT（Phase 1）与 OAuth Device Flow（面向普通用户最友好，无需云端回调服务）。
  - **Scope 绑定**：按 Repository（`owner/repo`）绑定到空间（可同时绑定多个仓库并关联不同 `Topic`）。
  - **采集与精简动作**：增量拉取 PR、Issue、Review 请求与 CI 失败通知；仅向总管暴露 4~6 个高频动作（`get_pr_diff` / `list_issues` 只读，`create_issue` / `comment_issue` / `create_pr` 走确认卡片），前置 Token 极低。
- **轨道 B：本机 `gh` CLI 优先**——服务工程师 Bot 的本地代码仓库研发场景：
  - Core 启动/任务初始化时自动检测本机是否安装并认证 `gh` CLI；
  - 检测可用时，工程师 Bot 在沙箱内直接通过 `gh` 处理长尾深度操作（如 `gh pr view`、`gh pr diff`、`gh run view --log-failed`、`gh pr create`），极省 Token 且报错自修正能力强；
  - 命令审批层按子命令区分读写：`view` / `list` / `status` / `diff` / `checks` 等只读子命令直接放行，`create` / `merge` / `close` / `comment` / `edit` 等写子命令统一拦截为 `PendingItem` 确认卡片。

### 3.5 本地工作区插件（`local-workspace`）

- **定位**：服务工程师 Bot 与本地办公文档读取。
- **Scope 绑定**：通过 Electron 原生目录选择器绑定 1~N 个本地目录（代码仓库或文档目录），可选挂接空间内 `Topic`。
- **能力**：文件读取/搜索、本地办公文档解析、Git 状态与 Diff、受 OS 沙箱保护的终端命令执行（详见 `architecture.md` 第 6 节）。

### 3.6 通用 MCP 桥接插件（`mcp-bridge`）

- **定位**：作为生态外延，允许高级用户或企业团队接入任意社区标准 MCP Server（stdio / HTTP）。
- **治理**：所有接入的 MCP 工具自动映射到本系统的 Scope 与风险分级规则（默认未知工具按 `write` 处理，需人工确认，可逐项标注为只读），复用同一套体验与安全边界。

---

## 4. Core ↔ Desktop WebSocket 领域协议概览

桌面端只认领域协议，不感知底层模型 SDK 或任何插件实现细节：

- **连接与鉴权**：`ws://127.0.0.1:<port>`，子协议携带本地 `0600` 权限生成的 `core-token`，校验本地 Origin，内置心跳保活与自动重连。
- **三类消息模型**：
  1. **Command（Client → Core，Zod 校验，带 `reqId` 返回应答）**：
     - 空间管理：`space.list` / `space.create` / `space.open`（返回首屏快照：近期消息 + Topics + Bot 状态 + 待拍板队列 + 长期记忆）/ `topic.upsert`
     - 对话与任务：`message.send` / `task.inspect` / `task.steer` / `task.cancel` / `task.resume`
     - 审批与记忆：`pending.resolve`（approve / edit_approve / reject / answer）/ `memory.upsert` / `memory.delete`
     - 连接器与日程：`connector.auth.start` / `connector.scopes.list` / `space.scope.bind` / `schedule.upsert` / `model.profile.update`
  2. **Event Push（Core → Client，按 `spaceId` 广播增量状态）**：
     - `message.created` / `message.delta`（流式输出帧合并渲染）
     - `bot.status_changed` / `task.updated` / `task.step_appended`
     - `pending.created` / `pending.resolved`
     - `memory.updated` / `connector.status_changed` / `connector.auth_event`（如推送 WhatsApp 最新二维码）
  3. **断线重连原则**：前端断线重连后直接重新调用当前空间的 `space.open` 拉取最新快照，状态天然自愈，无需复杂增量补偿队列。
