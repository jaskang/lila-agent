# UI 设计规范与 shadcn/ui 主题体系（v2）

本文档定义 Lila v2 桌面端的视觉设计语言、标准 **shadcn/ui（Base UI / `base-nova`）** 主题 Token（含 7 个扩充语义变量）、Tern 式壳内圆角面板布局及**去框化 `ring` 优先**原则。可交互原型见 [prototype.html](./prototype.html)，实际全局样式位于 [index.css](../../packages/app-desktop/src/renderer/src/index.css)。

---

## 1. 视觉定位与核心法则

- **整体气质**：**Tern 式浅冷灰窗壳内嵌圆角卡片 + 正统 shadcn/ui 极简呼吸感**。
- **四条硬性设计法则**：
  1. **壳内圆角面板（Inset Rounded Panes）**：窗口最外层为浅冷灰/深石板窗壳底（`--sidebar`），顶部标题/空间标签栏自然融于窗壳、零底边线；下方以均匀 `7px` 壳缝隙内嵌三块统一底色（`--background`）的 `10px` 圆角面板（偏窄左侧空间导航 `188px` + 中间主舞台 + 右侧团队与待办动态栏 `306px`），彻底告别满屏直角直线硬切。
  2. **去框化，优先 `ring` 而非 `border`**：
     - 禁止在界面内部到处堆砌 `1px` 重边框，禁止“框套框”；
     - 需要轮廓时统一采用超低透明度 `ring-1`（`box-shadow: 0 0 0 1px var(--border)`，8% 浓度），轻盈不占盒模型且无双线叠加感；
     - 列表行、徽标、早报分组块、后台 `TraceLine`、任务动态与最近产出均采用**无框 + 柔和底色层次与留白**区分。
  3. **微冷石板色温（Cool Slate OKLCH）**：中性灰阶带有极克制的冰蓝微调（hue ≈ 248°~252°），主文字采用温润深石板色而非生硬纯黑，右上角工具按钮激活态采用淡 `--info` 柔底，久看不累眼。
  4. **零 Emoji、统一 Lucide 线性图标**：全站严格使用 1.7px 描边 Lucide 图标，组件零硬编码色值。

---

## 2. 主题 Token 规范（对齐 `ui.shadcn.com/docs/theming`）

基于 Tailwind CSS v4 `@theme inline` 与 OKLCH 色彩空间，完整继承 shadcn/ui 标准变量，并扩充 7 个语义状态 Token：

### 2.1 核心色阶映射（100% 源自 Tailwind CSS v4 内置调色板）
所有语义变量直接引用 Tailwind v4 内置 `--color-*`（零手写魔术 OKLCH 数值；浅色采用 `slate` 微冷石板，暗色采用中性 `zinc` 系列）：
- **窗口壳底**：`--sidebar: var(--color-slate-100)`（深色：`zinc-950`）
- **左 / 中 / 右三块圆角面板（统一底色）**：`--background: var(--color-white)`（深色：`zinc-900`）
- **独立卡片与浮层**：`--card` / `--popover: var(--color-white)`（深色：`zinc-800`，配 13% 轻 `ring` 与 7% 顶部微光，确保深色下卡片与底色清晰分层）
- **次级与选中态**：`--muted` / `--secondary: var(--color-slate-100)`、`--accent: var(--color-slate-200)`（深色：`zinc-800` / `zinc-700`）
- **文字层级**：`--foreground: var(--color-slate-900)`、`--muted-foreground: var(--color-slate-500)`（深色：`zinc-50` / `zinc-400`）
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
   - 左侧槽位（与 `188px` 左栏等宽）：macOS 交通灯 + `Lila` 品牌名，贴右边缘放置**左栏收起/展开按钮**（左栏收起时槽位平滑收缩至刚好容纳交通灯、品牌名与收起按钮）；
   - 中间区域（从空间 Tab 左边缘开始与下方主对话面板左边缘精确垂直对齐）：**空间标签胶囊**（如 `工作`、`个人`；当前空间为纯白圆角小卡 + `ring-1`，有待拍板项时带提醒圆点，多空间时支持横向滚动）+ `+` 新建空间；
   - 右侧：全局搜索 `⌘K`、深浅主题切换、**应用设置**（全局账号授权、模型路由、外观与 Core 状态）。
2. **三块内嵌圆角面板（`gap: 7px`，`radius: 10px`，`ring-1`；进入非对话页面时右栏自动隐藏）**
   - **左侧偏窄导航栏（`188px`，纯当前空间一级功能视图）**：
     - 上段空间功能：`对话`、`动态与简报`（浏览外部静默事件流与简报）、`空间记忆`（L3 长期记忆大视野搜索与就地纠偏）、`数据源`（本空间 Scope 开关）；
     - 底段：`空间设置`（团队成员、定时汇报、概览与主题）+ 底部 `Core 运行中` 状态条。
   - **中间主舞台（阅读列宽 `700px`）**：
     - 极轻页眉：左侧为空间名 + 副提示；右侧仅保留**主题筛选 Select 下拉框**（默认 `全部主题 ▾`，选中后淡蓝高亮可一键清除）；
     - 永续消息流：用户 `Bubble`（柔和 `--muted`）、总管无气泡正文、早报卡（外层轻 `ring-1`，内部各 Topic 组仅用 `--muted` 无框底块分隔）、`TraceLine`（无框 `--muted` 轻条，点击滑出右侧圆角 `Sheet` 看轨迹与 `CodeBlock` Diff）、内联记忆触达条（总管命中或更新记忆时附一行轻胶囊，点击直达左侧「空间记忆」就地编辑）、待拍板签字卡（柔和 `warning` 微 `ring`，支持草稿直改后确认）；
     - 底部 `InputGroup`（轻 `ring-1`，聚焦柔和 `--ring` 光环）；
   - **右侧栏（团队与待办动态，`306px`，对话视图下常驻）**：
     - 顶部紧凑 **团队 Group Avatar 头像簇条**（`[总][工][事]` + 成员数/忙碌态 + `+` 添加成员，点击弹出成员浮层查看轨迹或快速 `@` 派活）；
     - 下方聚焦当下高频动态：置顶 **待我拍板**（极轻白卡 `ring-1`）+ **后台任务**（进行中进度条，点击滑出轨迹与 Diff 抽屉）+ **最近产出**。

---

## 4. `shadcn/ui（Base UI）` 组件映射

编码阶段严格优先采用 `shadcn/ui`（`base-nova`）现成基础组件与 AI 组件，通过 `ring-1 ring-border` 替代重边框：

| 业务模块 | 对应 shadcn/ui（Base UI）组件 |
| :--- | :--- |
| 窗口标签与面板导航 | `Tabs` + `ScrollArea` + `Badge` + `Button` |
| 全局检索 `⌘K` | `Command`（`CommandGroup` + `CommandItem`）+ `Dialog` |
| 永续空间对话流 | `MessageScroller` + `Message` + `Bubble` + `Marker` |
| 后台任务活动与过程抽屉 | `Trace`（`TraceLine`）+ `Sheet`（圆角浮入） |
| 代码与 Git Diff | `CodeBlock`（`CodeBlockHeader` / `CodeBlockContent` / `CodeBlockLine`） |
| 简报与签字确认块 | `Card`（轻 `ring-1`）+ `Field` + `Textarea` + `Button` |
| 底部输入栏 | `InputGroup` + `InputGroupTextarea` + `InputGroupAddon` + `Popover` |
| 连接中心 / 定时 / 设置 | `Card` + `Dialog` + `Switch` + `Checkbox` + `Empty` |
| 轻提示反馈 | Base UI `toast` |
