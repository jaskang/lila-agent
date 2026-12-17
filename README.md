# Lila

Lila 是按工作域组织的桌面 AI 助理。每个空间都有独立的对话、团队、长期记忆和数据源范围。

## 本地开发

使用 Node.js 26 和仓库锁定的 pnpm 版本（见 [package.json](./package.json) 的 `packageManager`）。

```sh
pnpm install --frozen-lockfile
pnpm dev
```

只检查界面时运行 `pnpm dev:ui`，在浏览器打开终端显示的本机地址。预览使用演示账号和本地示例数据，草稿保存在该浏览器中。真实同步、系统通知和外部执行需要在 Electron 中验证。

在预览地址末尾加 `?scene=empty` 可查看空空间，`?scene=large` 可测试九个空间与一千条长标题记忆，`?scene=partial` 可查看部分同步失败，`?scene=offline` 可检查离线草稿。

首次运行界面回归前用 `pnpm exec playwright install chromium` 安装浏览器，或用 `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH` 指定已有 Chromium。`pnpm test:ui` 自动启动独立预览，通过临时内存数据库和模拟回执验证关键操作路径，失败时在系统临时目录保存截图。

`pnpm dev` 启动开发用 Core 和 Electron 窗口，日志输出到当前终端。开发 Core 默认监听 `127.0.0.1:47891`，数据库、开发凭据和 Electron 用户数据保存在仓库内的 `.lila-dev/`。开发凭据默认由本地加密文件保存。按 Ctrl+C 关闭开发进程。

并行运行多个检出目录时，可以为每个实例指定端口与独立的数据目录。

```sh
LILA_CORE_PORT=47892 LILA_DATA_DIR=.lila-dev/second pnpm dev
```

首次启动后，在欢迎页选择服务商。使用兼容网关时先确认接口地址和模型，再填写 API Key 并验证。切换服务商或地址需要重新填写密钥。若跳过验证，之后可到「应用设置 → 模型设置」测试连接。外部账号在「应用设置 → 连接账号」中管理，再到「空间连接」勾选当前空间需要的范围。

用浏览器打开终端打印的 Vite 地址可查看演示数据。演示中的保存和审批不会写入 Core。验证真实连接、附件和断线恢复时请使用 Electron 窗口。可运行 \`pnpm exec vitest run packages/app-desktop/src/renderer/src/store\` 检查桌面端状态与审批逻辑。

渲染层支持热更新；`pnpm dev` 同时会监听 `protocol`、`plugins` 与 `core` 的源码变更，自动按依赖顺序增量编译并重启开发 Core。

## 在 macOS 上连接 WhatsApp

1. 登录 Mac 版官方 WhatsApp，等聊天同步完成。安装 [wa-mcp](https://github.com/jaskang/wa-mcp) 并运行 `wa-mcp doctor`，确认可以读取本机数据库。
2. 重新启动 Lila Core，在「应用设置 → 连接账号」找到 WhatsApp，点击「连接」。Core 会启动一个 `wa-mcp serve --stdio` 子进程，无需开放端口、配置通用 MCP 或再登录一次。
3. 在空间「连接」中选择关注的聊天，或开启全部会话。可在对话中要求「把 WhatsApp 未读消息翻译成繁体中文，保留发件人、群组和时间，并拟中英对照回复」。请复制草稿到官方客户端发送。

Core 优先使用环境变量 `LILA_WA_MCP_PATH` 指定的可执行文件，其次使用桌面应用提供的 `Resources/bin/wa-mcp`（如有），默认使用 `~/.cargo/bin/wa-mcp`。可通过 `WA_MCP_CONFIG` 和 `WA_MCP_DATA_DIR` 指定配置和本机数据目录。修改配置后重启 Core。如果终端能读但桌面应用报权限错误，请检查 macOS 给启动进程的访问权限。

连接后，Core 将 wa-mcp 可见的非系统消息同步到 Lila 的本地 SQLite，每 10 秒左右检查新增消息。**任何启用了 WhatsApp 的空间都可主动查询全部可见聊天**。空间关注范围仅决定动态、主题、提醒和简报。要限制整个 Lila 可见的聊天，请在首次连接前设置 wa-mcp 的 `whatsapp.allowed_chats`。查询和简报可能将内容发送给所选模型，图片仅按需读取。官方客户端未同步的消息和未缓存的原图可能不可用。动态是增量记录，编辑、撤回和已读状态请以官方客户端为准。

从旧版升级时请重新连接并选择关注范围。旧账号、历史事件和登录凭据不会导入或自动擦除。请在手机 WhatsApp「已关联设备」中注销旧版 Lila 的设备，保留官方 Mac 客户端。移除新连接会停止同步并移除新连接的消息缓存和订阅，已生成的简报与对话会保留。

## 使用 ChatGPT 套餐

在桌面端欢迎页，或「应用设置 → 模型设置 → 新增服务商」选择「使用 ChatGPT 登录」。在系统浏览器中授权 Lila 使用套餐，返回应用后选择当前账号可用的模型，点击「设为对话模型」。登录不会自动改动其他用途。测试连接会发起一次模型请求，消耗套餐额度或已授权的点数。点击输入框旁的额度按钮，在「管理用量」中打开 [ChatGPT 用量设置](https://chatgpt.com/settings/usage)。

要查看共享额度，请安装 Codex CLI，并用同一 ChatGPT 账号执行 `codex login`。模型设置、更换模型和输入框会显示 Codex 实际返回的剩余比例和本地重置时间。页面可见时约每分钟刷新，也可手动刷新。个人套餐按邮箱匹配，有工作区标识时还会校验标识。组织账号无法确认工作区时只提供官网入口。Lila 的应用上限可能先于共享额度耗尽，请在 ChatGPT 中查看。查询不调用模型，也不会将 Lila 的令牌传给 Codex。

每个账号单独保存。可在「更换模型」中切换已连接的账号，也可以在服务商的更多菜单里重新授权或退出。退出会尝试撤销远程会话，清除本机令牌并保留账号记录。要移除这条记录，请先为使用它的各项任务更换服务商。OpenAI API 使用独立的 API Key，套餐用尽后不会自动切换到 API 付费。

「其他任务的模型」可分别配置深度分析、内置工程师、后台归档与简报。后台用途只有显式选择 ChatGPT 时才使用套餐。本机 Codex CLI 和其他独立执行器继续使用自己的登录配置。

本机 Core 通过 [OpenAI 的本地应用授权流程](https://developers.openai.com/siwc/token-sharing-open-source/sign-in) 接收回调，令牌加密保存于数据目录。浏览器预览不提供真实登录。

## 开发检查

```sh
pnpm lint
pnpm typecheck
pnpm test
pnpm build
```

产品定位、包职责与设计规范见 [架构入口](./docs/architecture.md) 和 [设计系统](./DESIGN.md)。
