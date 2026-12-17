# Lila 领域词表（v2）

Lila 是一款以**“一个工作域 = 一个永续 AI 空间”**为核心范式的桌面端 AI 工作助理。本词表定义客户端、Core 与插件层共享的领域语言。完整产品规格见 [docs/v2/product-vision.md](./docs/v2/product-vision.md)。

## Language

**Space（空间）**:
一个独立的上下文与权限边界（工作域），永续存在、无“新建会话”概念。耦合的多项目合并在一个空间内，仅在隐私或业务边界需隔离时另建空间（如「工作」「个人」）。
_Avoid_: Group、Session、Thread、Conversation。

**Topic（空间内主题 / 项目）**:
空间内部的轻量分类维度（如 `项目 A`、`项目 B`、`日常通用`）。用于对对话流、待拍板项、长期记忆和定时简报分组筛选，不拆分主对话流。

**Lead Bot（总管 Bot）**:
空间内唯一的主对接人。负责日常对话、轻查询直办、跨项目统筹、定时简报汇报与向专业 Bot 拆单派发异步任务。

**Worker Bot（专业 Bot）**:
空间内的专业执行角色（如工程师、事务专员、运营、设计师）。默认静默不刷屏，各自在隔离的 Task 上下文中干活，仅在阻塞或需高风险确认时发声。

**Task（任务工单）**:
总管派给专业 Bot 的独立异步执行单元，持有持久化状态机（`queued` / `running` / `waiting_user` / `completed` / `failed` / `cancelled` / `interrupted`）与隔离步骤轨迹，不污染主对话上下文。

**Pending Item（待拍板项）**:
需要用户介入才能继续的持久化挂起请求，包含“阻塞提问”与“外部写操作 / 高风险命令确认卡片”。

**Space Memory（空间长期记忆）**:
按 Space 隔离（可挂 Topic）的 L3 结构化事实、决策、联系人映射与规则偏好，在界面中对用户完全透明且可直接手动编辑纠偏。

**Connector（外部连接器 / 插件）**:
外部系统或本地工作区的标准化接入单元（WhatsApp、Email、Asana、GitHub、本地工作区、MCP 桥接），统一包含认证、Scope 发现、主动采集与分级动作四类能力。

**Scope（关注范围）**:
某连接器下的具体资源子集（如仓库、Asana Project、WhatsApp 聊天、邮箱文件夹、本地目录）。账号全局授权一次，Scope 按空间勾选绑定。WhatsApp 的 Scope 用于动态、主题、提醒和简报，启用该连接的空间可跨聊天只读查询。

**External Event（外部事件）**:
连接器经长连接推送或定时轮询采集入库的标准化增量记录（按账号与源 ID 严格去重）。默认静默入库并由总管定时汇总，仅高优规则实时提醒。

**Model Provider（模型服务商）**:
接入的 LLM API 或订阅服务（DeepSeek、OpenAI、Anthropic、Google、ChatGPT 账号、OpenAI 兼容网关等），为总管对话、后台辅助（归档与简报）及模型驱动的专业 Bot 提供推理算力，调用 Token 由 Lila 统一统计。

**External Agent（外部 Agent / 本机代理）**:
用户本机已安装并登录的专业自治代理工具（如 Antigravity `agy`、Codex CLI 等）。可直接指派给专业 Bot 执行复杂编码任务，复用本机工具自有额度并自动挂载空间只读记忆与动态，对外写操作仍收口回 Lila 签字确认。
