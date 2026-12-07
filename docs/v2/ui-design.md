# UI 布局结构与组件映射（v2）

> **设计系统权威入口**：颜色、浅/深双模式 OKLCH Token、轮廓阴影、圆角字号与组件视觉配方以仓库根目录 [DESIGN.md](../../DESIGN.md) 为唯一事实来源，实际全局样式位于 [index.css](../../packages/app-desktop/src/renderer/src/index.css)。本文档聚焦信息架构、空间布局结构与 `shadcn/ui（Base UI / base-nova）` 业务组件映射；可交互原型见 [prototype.html](./prototype.html)。

---

## 1. 视觉定位与核心法则（摘要）

完整设计原则、Token 阶梯与 Do's / Don'ts 详见 [DESIGN.md](../../DESIGN.md)，摘要如下：

- **整体气质**：**冷静克制的工具感（同源微冷石板 OKLCH）+ Tern 式壳内圆角面板 + 正统 shadcn/ui 呼吸感**。
- **四条硬性设计法则**：
  1. **壳内圆角面板（Inset Rounded Panes）**：窗口最外层为窗壳底（`--sidebar`），顶部标题/空间标签栏自然融于窗壳、零底边线；下方以均匀 `7px` 壳缝隙内嵌三块统一底色（`--background`）的 `10px` 圆角面板（偏窄左侧空间导航 `188px` + 中间主舞台 + 右侧团队与待办动态栏），彻底告别满屏直角直线硬切。
  2. **去框化，优先 `ring` 而非 `border`**：界面内部禁止堆砌 1px 重边框与“框套框”，轮廓统一采用低透明 `ring` 与极轻投影/深色顶高光（详见 [DESIGN.md §4](../../DESIGN.md#4-borders-elevation-specular--focus)）。
  3. **浅/深同源微冷石板（Unified Cool Slate）**：浅色与深色共享同一中性色相 `H = 255°`，逐级拉开表面阶梯，杜绝硬编码色值与业务组件中的 `dark:` 颜色补丁（详见 [DESIGN.md §2–§3](../../DESIGN.md#2-color-system--core-shadcn-tokens11-映射)）。
  4. **零 Emoji、统一 Lucide 线性图标**：全站严格使用 1.7px 描边 Lucide 图标，组件零硬编码色值。

---

## 2. 主题 Token 规范（见 [DESIGN.md](../../DESIGN.md)）

标准 shadcn/ui 槽位（`--background`、`--foreground`、`--card`、`--popover`、`--primary`、`--secondary`、`--muted`、`--accent`、`--border`、`--input`、`--ring`、`--sidebar-*`、`--destructive`）与克制扩充语义 Token（`--surface-inset`、`--surface-sunken`、`--surface-raised`、`--surface-user`、`--subtle-foreground` 及四组语义状态配对）的精确 OKLCH 色值、明度层级与同步契约统一维护于 [DESIGN.md](../../DESIGN.md)，不再在本文档重复抄写，避免双源漂移。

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
