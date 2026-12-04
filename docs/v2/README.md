# 产品重塑与新架构设计文档（v2）

本目录沉淀了推倒历史单会话编程桌面端定案后，重新规划的产品定位、概念模型、核心技术架构、数据与插件契约及 Phase 1 实施路线图。当前状态：**已定稿（`v2` 分支 M0 底座搭建完成）**。

## 核心定位速览

- **产品形态**：面向企业员工与个人用户的桌面端 AI 工作助理（Electron + 独立常驻 Node Core）。
- **核心范式**：**一个工作域 = 一个永续 AI 空间（Space）**。抛弃孤立多会话与死板收件箱，由**总管 Bot**负责日常沟通、轻查询直办、定时汇总与跨项目统筹，**专业 Bot**（含 Phase 1 即纳入的本地**工程师 Bot**）在隔离任务上下文中静默异步干活，遇阻塞或写操作通过**待拍板卡片**向用户确认。
- **插件体系**：全局一次授权（凭据存系统钥匙串）+ 按空间绑定关注范围（Scope）；统一支持轮询型（GitHub / Asana / Email）、常驻长连接型（个人 WhatsApp，独立子进程隔离）、本地工作区与 MCP 桥接；默认静默入库 + 定时汇总 + 高优即时提醒。
- **模型与执行策略**：面向中国大陆场景深度打磨 **DeepSeek** 等国产模型与国内兼容网关，同时基于 Vercel AI SDK（`ToolLoopAgent`）保持厂商中立，随时无缝扩展 **Claude / GPT / Gemini** 等海外主流模型；专业 Bot（如工程师 Bot）底层通过独立的 `CodingExecutor` 接口默认封装原版 `pi-coding-agent` SDK（并在本机可用时优先使用 `gh` CLI），同时在 Phase 1 M2 原生支持按成员挂接本机 **`agy acp`**（Antigravity CLI）与 **`codex app-server`**（OpenAI Codex CLI），既不重复造代码编辑轮子，也不反向绑架主产品架构。

## 文档导航

| 文档                                         | 内容摘要                                                                                                                      |
| :------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------- |
| [product-vision.md](./product-vision.md)     | 产品定位、三阶段演进、领域词表、按工作域划分空间原则、三栏界面信息架构与国产模型体验准则                                        |
| [architecture.md](./architecture.md)         | 总体进程拓扑、技术栈与成熟社区方案选型、空间编排引擎、永续上下文与三层记忆、多模型路由网关、工程师 Bot 安全沙箱                 |
| [data-and-plugins.md](./data-and-plugins.md) | SQLite + FTS5 表结构与幂等约束、统一 Connector TS 接口契约、首批 4 大外部插件 + 本地工作区 + MCP 落地规格、WebSocket 领域协议 |
| [ui-design.md](./ui-design.md)               | 正统 `shadcn/ui（Base UI）` Neutral 主题规范、扩充语义 Token、极简呼吸感布局与 AI 组件组合清单                              |
| [prototype.html](./prototype.html)           | 基于同一套 shadcn/ui OKLCH Token 的高保真可交互桌面原型（浏览器直接打开可点选体验全部核心交互）                             |
| [roadmap-phase1.md](./roadmap-phase1.md)     | Phase 1（M0~M5）垂直切片里程碑、坚决不做清单、风险预案与评审确认清单                                                          |
