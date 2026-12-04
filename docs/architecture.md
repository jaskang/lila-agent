# Lila 架构入口（v2）

本仓库已在 `v2` 分支完成架构重塑，所有产品定位、技术架构、数据模型、插件契约与 Phase 1 路线图均以 `docs/v2/` 为唯一权威基准：

- 总览导航：[docs/v2/README.md](./v2/README.md)
- 产品定位与概念模型：[docs/v2/product-vision.md](./v2/product-vision.md)
- 核心技术架构：[docs/v2/architecture.md](./v2/architecture.md)
- 数据模型、插件契约与协议：[docs/v2/data-and-plugins.md](./v2/data-and-plugins.md)
- Phase 1 路线图：[docs/v2/roadmap-phase1.md](./v2/roadmap-phase1.md)

## 当前 Monorepo 包划分

- `packages/protocol`（`@lila/protocol`）：领域类型、统一 `ConnectorDefinition` 契约、Zod 校验 WebSocket 协议
- `packages/plugins`（`@lila/plugins`）：`ConnectorRegistry` 与内置连接器（`local-workspace` / `github` / `asana` / `email` / `whatsapp` / `mcp-bridge`）
- `packages/core`（`@lila/core`）：独立常驻 Node Core（原生 `node:sqlite` + FTS5、Vercel AI SDK `ModelGateway`、空间编排与三层记忆、`CodingExecutor` 多后端执行引擎：默认 `pi-coding-agent` + 可选 `agy acp` / `codex app-server`、WebSocket 鉴权服务）
- `packages/app-desktop`（`@lila/desktop`）：Electron + React 19 + Tailwind CSS v4 + shadcn/ui（Base UI）桌面壳
