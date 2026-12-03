# UI 设计规范与 shadcn/ui 主题体系（v2）

本文档定义 Lila v2 桌面端的视觉设计语言、标准 **shadcn/ui（Base UI / `base-nova`）** 主题 Token（含 7 个扩充语义变量）、Tern 式壳内圆角面板布局及**去框化 `ring` 优先**原则。可交互原型见 [prototype.html](./prototype.html)，实际全局样式位于 [index.css](../../packages/app-desktop/src/renderer/src/index.css)。

---

## 1. 视觉定位与核心法则

- **整体气质**：**Tern 式浅冷灰窗壳内嵌圆角卡片 + 正统 shadcn/ui 极简呼吸感**。
- **四条硬性设计法则**：
  1. **壳内圆角面板（Inset Rounded Panes）**：窗口最外层为浅冷灰/深石板窗壳底（`--sidebar`），顶部标题/群标签栏自然融于窗壳、零底边线；下方以均匀 `7px` 壳缝隙内嵌三块统一底色（`--background`）的 `10px` 圆角面板（左导航卡、中主对话卡、右状态卡），彻底告别满屏直角直线硬切。
  2. **去框化，优先 `ring` 而非 `border`**：
     - 禁止在界面内部到处堆砌 `1px` 重边框，禁止“框套框”；
     - 需要轮廓时统一采用超低透明度 `ring-1`（`box-shadow: 0 0 0 1px var(--border)`，7% 浓度），轻盈不占盒模型且无双线叠加感；
     - 列表行、徽标、早报分组块、后台 `TraceLine`、Bot 工位与记忆条目均采用**无框 + 柔和底色层次与留白**区分。
  3. **微冷石板色温（Cool Slate OKLCH）**：中性灰阶带有极克制的冰蓝微调（hue ≈ 248°~252°），主文字采用温润深石板色而非生硬纯黑，右上角工具按钮激活态采用淡 `--info` 柔底，久看不累眼。
  4. **零 Emoji、统一 Lucide 线性图标**：全站严格使用 1.7px 描边 Lucide 图标，组件零硬编码色值。

---

## 2. 主题 Token 规范（对齐 `ui.shadcn.com/docs/theming`）

基于 Tailwind CSS v4 `@theme inline` 与 OKLCH 色彩空间，完整继承 shadcn/ui 标准变量，并扩充 7 个语义状态 Token：

### 2.1 核心色阶映射（100% 源自 Tailwind CSS v4 内置调色板）
所有语义变量直接引用 Tailwind v4 内置 `--color-*`（零手写魔术 OKLCH 数值）：
- **窗口壳底**：`--sidebar: var(--color-slate-100)`（深色：`slate-950`）
- **左 / 中 / 右三块圆角面板（统一底色）**：`--background: var(--color-white)`（深色：`slate-900`）
- **独立卡片与浮层**：`--card` / `--popover: var(--color-white)`（深色：`slate-800`，配 13% 轻 `ring` 与 7% 顶部微光，确保深色下卡片与底色清晰分层）
- **次级与选中态**：`--muted` / `--secondary: var(--color-slate-100)`、`--accent: var(--color-slate-200)`（深色：`slate-800` / `slate-700`）
- **文字层级**：`--foreground: var(--color-slate-900)`、`--muted-foreground: var(--color-slate-500)`（深色：`slate-50` / `slate-400`）
- **极轻轮廓与聚焦光环**：`--border`（`slate-900` 8%）、`--input`（`slate-900` 12%）、`--ring`（`blue-500` 35%）
- **语义状态色**：`--info`（`blue-600` / `blue-400`）、`--success`（`emerald-600` / `emerald-400`）、`--warning`（`amber-600` / `amber-400`）、`--destructive`（`red-600` / `red-400`）

### 2.2 扩充语义变量（已注册至 `@theme inline`）

| CSS 变量 | Tailwind `@theme inline` 映射 | 克制使用边界 |
| :--- | :--- | :--- |
| `--destructive` / `--destructive-foreground` | `--color-destructive` / `--color-destructive-foreground` | 不可逆删除、错误提示、Diff 删除行 |
| `--info` / `--info-foreground` | `--color-info` / `--color-info-foreground` | 顶部工具按钮激活柔底、Topic 激活态、进行中进度条、高优联系人微标 |
| `--success` / `--success-foreground` | `--color-success` / `--color-success-foreground` | 长连接在线点（WhatsApp）、单测通过、已执行完成态、Diff 新增行 |
| `--warning` / `--warning-foreground` | `--color-warning` / `--color-warning-foreground` | 待我拍板计数微标、阻塞提醒圆点、签字卡轻提示 `ring` |

---

## 3. 空间结构与组件去框清单

1. **顶部统一窗口栏（`42px`，融于 `--sidebar`，无底线）**
   - 左侧：macOS 交通灯 + **工作群标签胶囊**（当前群为纯白圆角小卡 + `ring-1`）+ `+` 新建群；
   - 右侧：搜索 `⌘K`、连接中心、定时与提醒、模型与主题、深浅主题、左/右面板开关（选中态为淡 `--info` 柔底）。
2. **三块内嵌圆角面板（`gap: 7px`，`radius: 10px`，`ring-1`）**
   - **左面板（微灰白）**：当前群内 `Topic` 列表 + 绑定的外部 `Scope` 状态列表 + 底部 Core 常驻与 FTS5 归档状态条（**所有列表项 0 边框**）；
   - **中面板（纯白主舞台，阅读列宽 `700px`）**：
     - 极轻页眉（群名 + Topic 无框胶囊切换）；
     - 永续消息流：用户 `Bubble`（柔和 `--muted`）、总管无气泡正文、早报卡（外层轻 `ring-1`，内部各 Topic 组仅用 `--muted` 无框底块分隔）、`TraceLine`（无框 `--muted` 轻条，点击滑出右侧圆角 `Sheet` 看轨迹与 `CodeBlock` Diff）、待拍板签字卡（柔和 `warning` 微 `ring`，支持草稿直改后确认）；
     - 底部 `InputGroup`（轻 `ring-1`，聚焦柔和 `--ring` 光环）；
   - **右面板（微灰白）**：仅待我拍板项用极轻白卡 `ring-1` 突出，**Bot 工位与群长期记忆 L3 均为无框清爽列表**（悬停轻高亮，记忆文字点击就地编辑）。

---

## 4. `shadcn/ui（Base UI）` 组件映射

编码阶段严格优先采用 `shadcn/ui`（`base-nova`）现成基础组件与 AI 组件，通过 `ring-1 ring-border` 替代重边框：

| 业务模块 | 对应 shadcn/ui（Base UI）组件 |
| :--- | :--- |
| 窗口标签与面板导航 | `Tabs` + `ScrollArea` + `Badge` + `Button` |
| 全局检索 `⌘K` | `Command`（`CommandGroup` + `CommandItem`）+ `Dialog` |
| 永续群聊消息流 | `MessageScroller` + `Message` + `Bubble` + `Marker` |
| 后台任务活动与过程抽屉 | `Trace`（`TraceLine`）+ `Sheet`（圆角浮入） |
| 代码与 Git Diff | `CodeBlock`（`CodeBlockHeader` / `CodeBlockContent` / `CodeBlockLine`） |
| 简报与签字确认块 | `Card`（轻 `ring-1`）+ `Field` + `Textarea` + `Button` |
| 底部输入栏 | `InputGroup` + `InputGroupTextarea` + `InputGroupAddon` + `Popover` |
| 连接中心 / 定时 / 设置 | `Card` + `Dialog` + `Switch` + `Checkbox` + `Empty` |
| 轻提示反馈 | Base UI `toast` |
