# Lila

Lila 是按工作域组织的桌面 AI 助理。每个空间都有独立的对话、团队、长期记忆和数据源范围。

## 本地开发

使用 Node.js 26 和仓库锁定的 pnpm 版本（见 [package.json](./package.json) 的 `packageManager`）。

```sh
pnpm install --frozen-lockfile
pnpm dev
```

`pnpm dev` 启动开发用 Core 和 Electron 窗口，日志输出到当前终端。开发 Core 默认监听 `127.0.0.1:47891`，数据库、开发凭据和 Electron 用户数据保存在仓库内的 `.lila-dev/`。开发凭据默认由本地加密文件保存。按 Ctrl+C 关闭开发进程。

并行运行多个检出目录时，可以为每个实例指定端口与独立的数据目录。

```sh
LILA_CORE_PORT=47892 LILA_DATA_DIR=.lila-dev/second pnpm dev
```

首次启动后，输入栏会引导你设置对话模型。在「应用设置 → 模型与路由」中填写服务商的 API Key，并测试连接。外部账号在应用设置中连接，再到各空间的数据源页面勾选所需范围。

渲染层支持热更新；`pnpm dev` 同时会监听 `protocol`、`plugins` 与 `core` 的源码变更，自动按依赖顺序增量编译并重启开发 Core。

## 开发检查

```sh
pnpm lint
pnpm typecheck
pnpm test
pnpm build
```

产品定位、包职责与设计规范见 [架构入口](./docs/architecture.md) 和 [设计系统](./DESIGN.md)。
