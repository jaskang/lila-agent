---
name: Lila Desktop Design System
version: 2.0
base: base
style: base-nova
tailwind: v4
cssFile: packages/app-desktop/src/renderer/src/index.css
iconLibrary: lucide
colorSpace: oklch
palette:
  character: unified-cool-slate
  neutralHue: 255
  light:
    sidebar: "oklch(0.955 0.007 255)"
    background: "oklch(0.996 0.002 255)"
    foreground: "oklch(0.205 0.018 255)"
    primary: "oklch(0.225 0.020 255)"
    info: "oklch(0.545 0.185 256)"
  dark:
    sidebar: "oklch(0.145 0.008 255)"
    background: "oklch(0.185 0.009 255)"
    foreground: "oklch(0.935 0.006 255)"
    primary: "oklch(0.935 0.006 255)"
    info: "oklch(0.685 0.155 254)"
typography:
  sans: '-apple-system, BlinkMacSystemFont, "SF Pro Text", "Inter", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif'
  mono: '"SF Mono", ui-monospace, "JetBrains Mono", Menlo, monospace'
rounded:
  pane: 10px
  card: 12px
  control: 8px
  item: 7px
  badge: 6px
  pill: 9999px
components:
  controlHeights:
    xs: 24px
    sm: 28px
    default: 32px
    lg: 36px
---

# Lila Desktop `DESIGN.md`

> **单一事实来源（Single Source of Truth）**：本文件定义 Lila v2 桌面端（Electron + React 19 + Tailwind CSS v4 + shadcn/ui `base-nova`）的完整视觉规范与 Token 契约。
>
> **强一致约束**：[packages/app-desktop/src/renderer/src/index.css](packages/app-desktop/src/renderer/src/index.css) 中的 `:root`、`.dark` 与 `@theme inline` 必须与本文件保持 **1:1 同名、同序、同值**。任何视觉微调必须先修改本文件，再同步至 CSS 与组件。

---

## 1. Visual Direction & Principles

- **整体气质**：**冷静克制的专业工具感（Linear / Raycast 气质）+ Tern 式壳内圆角面板 + 正统 shadcn/ui 呼吸感**。
- **四条核心视觉法则**：
  1. **浅/深同源微冷石板（Unified Cool Slate）**：浅色与深色共享同一中性色相 `H = 255°` 与极低色度（`C = 0.002–0.012`）。浅色清透如冷光纸面，深色沉静如深海石板——彻底告别“浅色偏冷、深色变硬灰 `zinc`”的割裂感。
  2. **阶梯表面，拒绝撞色（Distinct Surface Ladder）**：窗壳、主面板、内嵌槽、次级底、独立卡片、浮层各占独立明度台阶；浅色靠微弱外影与极轻明度差分层，深色靠逐级提亮（ΔL ≈ 0.015–0.040）+ 极轻顶高光 + 深色投影分层。
  3. **去框化，`ring` 优先于 `border`**：界面内部不堆砌 1px 重边框、禁止“框套框”。轮廓统一用低透明度 `ring`（浅色 ~7.5%、深色 ~8.5%），列表项与卡片分组优先依赖柔和表面差与留白。
  4. **色彩极度克制，重心留给内容与待拍板**：高频交互默认走中性灰阶；主按钮保持高对比墨色/月白；彩色仅用于状态传达（在线、进度、Diff、待拍板）与极少数聚焦提示（用户气泡、激活主题筛选、聚焦环）。

---

## 2. Color System — Core shadcn Tokens（1:1 映射）

所有颜色采用精细手调 OKLCH。以下 30 个标准 shadcn/ui 槽位必须完整定义于 `:root` 与 `.dark`，并注册至 `@theme inline`。

### 2.1 Surface & Canvas Ladder（表面阶梯）

| shadcn 变量 | 语义与层级定位 | Light (`:root`) | Dark (`.dark`) | 层级说明 |
| :--- | :--- | :--- | :--- | :--- |
| `--sidebar` | 窗口最外层壳底、顶部栏底 | `oklch(0.955 0.007 255)` | `oklch(0.145 0.008 255)` | **L0 壳底**：浅色比面板暗 4.1%，深色最深沉 |
| `--background` | 左 / 中 / 右三块圆角面板统一主面 | `oklch(0.996 0.002 255)` | `oklch(0.185 0.009 255)` | **L1 主舞台**：浅色微润冷白，深色清晰浮于壳底 |
| `--muted` | 次级弱底：TraceLine、徽标默认底、轻列表悬停 | `oklch(0.958 0.007 255)` | `oklch(0.228 0.010 255)` | **L2 次级底**：与内嵌区接近，略具交互底感 |
| `--secondary` | 次级按钮、辅助胶囊底 | `oklch(0.958 0.007 255)` | `oklch(0.228 0.010 255)` | **L2 次级控件**：与 `--muted` 对齐 |
| `--card` | 独立卡片、顶部激活空间 Tab | `oklch(1 0 0)` | `oklch(0.238 0.011 255)` | **L3 卡片面**：深色明显高于主舞台，配轻顶高光 |
| `--popover` | 浮层：Popover / Dialog / Command / Sheet | `oklch(1 0 0)` | `oklch(0.245 0.012 255)` | **L4 最高浮层**：深色最亮表面 + 深邃外投影 |
| `--accent` | 强悬停、左侧导航激活态、菜单选中行 | `oklch(0.932 0.010 255)` | `oklch(0.270 0.012 255)` | **L4 激活态**：在主舞台与浮层中均一眼可辨 |
| `--sidebar-accent` | 壳底上图标按钮、未激活空间 Tab 悬停 | `oklch(0.916 0.011 255)` | `oklch(0.220 0.010 255)` | **L0 交互态**：专服务于 `--sidebar` 表面 |

> **深色表面单调递增校验**：
> `sidebar (0.145)` < `surface-sunken (0.168)` < `background (0.185)` < `surface-inset (0.215)` < `muted/secondary (0.228)` < `card (0.238)` < `popover (0.245)` < `accent (0.270)` < `surface-raised (0.275)`。每一级均有稳定明度步进，绝不糊成一片。

### 2.2 Typography & Action Tokens（文字与主操作）

| shadcn 变量 | 语义与对比度目标 | Light (`:root`) | Dark (`.dark`) |
| :--- | :--- | :--- | :--- |
| `--foreground` | 主正文、标题（对比度 ≥ 12:1） | `oklch(0.205 0.018 255)` | `oklch(0.935 0.006 255)` |
| `--card-foreground` | 卡片内主文 | `oklch(0.205 0.018 255)` | `oklch(0.935 0.006 255)` |
| `--popover-foreground` | 浮层内主文 | `oklch(0.205 0.018 255)` | `oklch(0.935 0.006 255)` |
| `--sidebar-foreground` | 窗壳与标题栏主文 | `oklch(0.205 0.018 255)` | `oklch(0.935 0.006 255)` |
| `--muted-foreground` | 次级说明、副标题、默认图标（在主面与内嵌面均 ≥ 4.5:1） | `oklch(0.495 0.016 255)` | `oklch(0.685 0.012 255)` |
| `--secondary-foreground` | 次级按钮文字 | `oklch(0.265 0.018 255)` | `oklch(0.910 0.008 255)` |
| `--accent-foreground` | 激活导航项、菜单选中项文字 | `oklch(0.205 0.018 255)` | `oklch(0.955 0.005 255)` |
| `--sidebar-accent-foreground` | 壳底悬停控件文字 | `oklch(0.205 0.018 255)` | `oklch(0.955 0.005 255)` |
| `--primary` | 主 CTA（发送、确认发送、创建 PR）、总管头像底 | `oklch(0.225 0.020 255)` | `oklch(0.935 0.006 255)` |
| `--primary-foreground` | 主 CTA 上文字与图标 | `oklch(0.985 0.003 255)` | `oklch(0.175 0.010 255)` |
| `--sidebar-primary` | 侧栏/壳底主强调 | `oklch(0.225 0.020 255)` | `oklch(0.935 0.006 255)` |
| `--sidebar-primary-foreground` | 侧栏主强调文字 | `oklch(0.985 0.003 255)` | `oklch(0.175 0.010 255)` |

> **护眼细节**：深色 `--foreground` 刻意压至 `L = 0.935`（冷月白）而非纯白 `1.0`，避免在深石板底上阅读长对话时产生边缘光晕（halation）。

### 2.3 Structural Lines, Focus & Destructive（线条、聚焦与危险色）

| shadcn 变量 | 语义 | Light (`:root`) | Dark (`.dark`) |
| :--- | :--- | :--- | :--- |
| `--border` | 面板外 `ring`、极轻分割线 | `oklch(0.205 0.018 255 / 0.075)` | `oklch(0.950 0.006 255 / 0.085)` |
| `--sidebar-border` | 窗壳区分割线 | `oklch(0.205 0.018 255 / 0.075)` | `oklch(0.950 0.006 255 / 0.085)` |
| `--input` | 输入框、Composer、次级轮廓控件描边 | `oklch(0.205 0.018 255 / 0.120)` | `oklch(0.950 0.006 255 / 0.125)` |
| `--ring` | 聚焦外光环（Focus Halo） | `oklch(0.545 0.185 256 / 0.300)` | `oklch(0.685 0.155 254 / 0.360)` |
| `--sidebar-ring` | 窗壳区聚焦外光环 | `oklch(0.545 0.185 256 / 0.300)` | `oklch(0.685 0.155 254 / 0.360)` |
| `--destructive` | 危险操作、错误态、Diff 删除数字 | `oklch(0.565 0.195 24)` | `oklch(0.695 0.175 23)` |
| `--destructive-foreground` | 实心危险按钮文字 | `oklch(0.990 0.002 24)` | `oklch(0.170 0.018 24)` |

### 2.4 Charts（数据可视化保留槽）

| shadcn 变量 | Light (`:root`) | Dark (`.dark`) |
| :--- | :--- | :--- |
| `--chart-1` | `oklch(0.545 0.185 256)` | `oklch(0.685 0.155 254)` |
| `--chart-2` | `oklch(0.565 0.150 158)` | `oklch(0.725 0.145 158)` |
| `--chart-3` | `oklch(0.655 0.155 68)` | `oklch(0.775 0.145 75)` |
| `--chart-4` | `oklch(0.555 0.175 282)` | `oklch(0.705 0.150 282)` |
| `--chart-5` | `oklch(0.585 0.185 12)` | `oklch(0.715 0.165 12)` |

---

## 3. Color System — Extended Semantic Tokens（克制扩充）

仅扩充 **shadcn 默认槽位无法表达、且在组件中高频复用的语义**，用于彻底消灭业务组件里散落的 `dark:bg-white/10`、`dark:bg-white/6`、`dark:text-warning` 与 `opacity-65`。所有扩展变量均须注册到 `@theme inline`（`--color-*`）。

### 3.1 Extended Surfaces & Third-Tier Ink（补充表面与三阶文字）

| CSS 变量 | Tailwind Utility | 用途 | Light (`:root`) | Dark (`.dark`) |
| :--- | :--- | :--- | :--- | :--- |
| `--surface-inset` | `bg-surface-inset` | 面板内的分组槽：早报主题卡、ActionCard 外槽、团队忙碌项、设置分组块 | `oklch(0.966 0.006 255)` | `oklch(0.215 0.010 255)` |
| `--surface-sunken` | `bg-surface-sunken` | 槽内下沉/纸面编辑区：ActionCard 草稿输入区、CodeBlock 正文底 | `oklch(1 0 0)` | `oklch(0.168 0.008 255)` |
| `--surface-raised` | `bg-surface-raised` | 槽内再浮起的微容器：图标底框、槽内小徽章、分段控件激活态 | `oklch(1 0 0)` | `oklch(0.275 0.012 255)` |
| `--surface-user` | `bg-surface-user` | 对话流中的用户消息气泡 | `oklch(0.942 0.026 254)` | `oklch(0.258 0.036 254)` |
| `--subtle-foreground` | `text-subtle-foreground` | 三阶弱文：时间戳、占位符、折叠箭头、归档计数 | `oklch(0.625 0.013 255)` | `oklch(0.545 0.011 255)` |

### 3.2 Semantic Status Pairs（状态色完整配对）

每个状态提供 4 个固定子角色：`base`（圆点/进度条/实心徽标）、`subtle`（柔和浅底）、`subtle-hover`（浅底悬停，按需）、`text`（浅底上的高可读语义文字，浅/深自动达标，无需再写 `dark:text-*`）。

| 状态组 | CSS 变量 | Light (`:root`) | Dark (`.dark`) | 克制使用边界 |
| :--- | :--- | :--- | :--- | :--- |
| **Info** | `--info` | `oklch(0.545 0.185 256)` | `oklch(0.685 0.155 254)` | 进度条、主题激活圆点、高亮链接 |
| | `--info-foreground` | `oklch(0.990 0.002 255)` | `oklch(0.165 0.015 255)` | 实心 info 按钮/徽标文字 |
| | `--info-subtle` | `oklch(0.545 0.185 256 / 0.09)` | `oklch(0.685 0.155 254 / 0.14)` | 主题筛选激活胶囊底 |
| | `--info-subtle-hover` | `oklch(0.545 0.185 256 / 0.14)` | `oklch(0.685 0.155 254 / 0.20)` | 激活胶囊悬停底 |
| | `--info-text` | `oklch(0.475 0.175 256)` | `oklch(0.755 0.135 254)` | `info-subtle` 上的文字、“查看 / 编辑”链接 |
| **Success** | `--success` | `oklch(0.565 0.150 158)` | `oklch(0.725 0.145 158)` | 在线状态点、已执行完成点、Diff 新增数 |
| | `--success-foreground` | `oklch(0.990 0.002 158)` | `oklch(0.165 0.015 160)` | 实心 success 徽标文字 |
| | `--success-subtle` | `oklch(0.565 0.150 158 / 0.09)` | `oklch(0.725 0.145 158 / 0.14)` | WhatsApp 渠道徽章底、Diff 新增行底 |
| | `--success-text` | `oklch(0.455 0.135 158)` | `oklch(0.775 0.130 158)` | `success-subtle` 上的文字/图标 |
| **Warning** | `--warning` | `oklch(0.655 0.155 68)` | `oklch(0.775 0.145 75)` | 待拍板提醒圆点、紧急事件图标 |
| | `--warning-foreground` | `oklch(0.240 0.055 62)` | `oklch(0.200 0.045 65)` | 实心 warning 徽标文字 |
| | `--warning-subtle` | `oklch(0.968 0.024 80)` | `oklch(0.242 0.026 70)` | 右侧“待我拍板”卡底、团队阻塞项底、计数徽章底 |
| | `--warning-subtle-hover` | `oklch(0.946 0.036 78)` | `oklch(0.272 0.034 70)` | “待我拍板”卡悬停底 |
| | `--warning-text` | `oklch(0.495 0.135 60)` | `oklch(0.815 0.125 78)` | 计数徽章文字、待拍板卡渠道图标 |
| **Destructive** | `--destructive-subtle` | `oklch(0.565 0.195 24 / 0.09)` | `oklch(0.695 0.175 23 / 0.15)` | 危险轻按钮底、Diff 删除行底 |
| | `--destructive-subtle-hover` | `oklch(0.565 0.195 24 / 0.15)` | `oklch(0.695 0.175 23 / 0.22)` | 危险轻按钮悬停底 |
| | `--destructive-text` | `oklch(0.505 0.185 24)` | `oklch(0.755 0.155 23)` | 轻底危险文字与错误提示 |

> **为什么 `--warning-subtle` 不用半透明 `color-mix` 混底？**
> 琥珀色半透明叠在深冷灰上容易发褐发脏；直接指定精确的实色 OKLCH（浅色 `0.968 0.024 80` 奶油暖底、深色 `0.242 0.026 70` 温润琥珀炭底）能在双模式下都保持清透与稳定明度层级。

---

## 4. Borders, Elevation, Specular & Focus

| 视觉机制 | CSS 变量 / Token | Light (`:root`) | Dark (`.dark`) | 适用元素 |
| :--- | :--- | :--- | :--- | :--- |
| **面板外轮廓** | `--ring-pane` | `0 0 0 1px var(--border), 0 1px 2px oklch(0.205 0.018 255 / 0.035)` | `0 0 0 1px var(--border), inset 0 1px 0 oklch(1 0 0 / 0.045)` | 左/中/右三块圆角面板、激活空间 Tab |
| **输入与控件轮廓** | `--ring-control` | `0 0 0 1px var(--input), 0 1px 2px oklch(0.205 0.018 255 / 0.03)` | `0 0 0 1px var(--input), inset 0 1px 0 oklch(1 0 0 / 0.04)` | `PromptComposer` 外壳、轮廓卡片 |
| **槽内编辑卡轮廓** | `--ring-sunken` | `0 0 0 1px oklch(0.205 0.018 255 / 0.06), 0 1px 2px oklch(0.205 0.018 255 / 0.045)` | `0 0 0 1px oklch(0.95 0.006 255 / 0.07), inset 0 1px 0 oklch(1 0 0 / 0.035)` | `ActionCard` 内部草稿卡 |
| **聚焦光环** | `--ring-focus` | `0 0 0 1px oklch(0.545 0.185 256 / 0.55), 0 0 0 3.5px var(--ring)` | `0 0 0 1px oklch(0.685 0.155 254 / 0.65), 0 0 0 3.5px var(--ring)` | `PromptComposer` / `ActionCard` 聚焦态 |
| **浮层阴影（中）** | `--shadow-popover` | `0 0 0 1px var(--border), 0 4px 12px oklch(0.205 0.018 255 / 0.07), 0 12px 28px oklch(0.205 0.018 255 / 0.06)` | `0 0 0 1px oklch(0.95 0.006 255 / 0.10), inset 0 1px 0 oklch(1 0 0 / 0.06), 0 10px 28px oklch(0 0 0 / 0.45)` | `Popover`、`Dropdown` |
| **浮层阴影（强）** | `--shadow-dialog` | `0 0 0 1px var(--border), 0 12px 32px oklch(0.205 0.018 255 / 0.10), 0 24px 60px oklch(0.205 0.018 255 / 0.08)` | `0 0 0 1px oklch(0.95 0.006 255 / 0.11), inset 0 1px 0 oklch(1 0 0 / 0.07), 0 20px 56px oklch(0 0 0 / 0.58)` | `Dialog`、`Command`、`Sheet` |
| **弹窗遮罩** | `--overlay-backdrop` | `oklch(0.205 0.018 255 / 0.18)` | `oklch(0.08 0.008 255 / 0.56)` | `DialogOverlay`、`SheetOverlay` |
| **滚动条滑块** | `--scrollbar-thumb` / `-hover` | `oklch(0.495 0.016 255 / 0.20)` / `0.36` | `oklch(0.685 0.012 255 / 0.20)` / `0.36` | 全局 5px 细滚动条 |

---

## 5. Radius, Typography & Control Heights（对齐 `base-nova`）

### 5.1 Radius Scale（钉死在 `@theme inline`）

| Tailwind Class | CSS 变量 | 数值 | 适用组件 |
| :--- | :--- | :--- | :--- |
| `rounded-sm` | `--radius-sm` | `4px` | 行内代码、分支标签、微小指示器 |
| `rounded-md` | `--radius-md` | `6px` | Badge、头像方块（22px）、小图标底框、下拉选项 |
| `rounded-lg` | `--radius-lg` | `8px` | Button、Input、Select、NavItem、空间 Tab、列表行 |
| `rounded-xl` | `--radius-xl` | `10px` | 三块主圆角面板（`.lila-pane`）、Popover、早报主题块 |
| `rounded-2xl` | `--radius-2xl` | `14px` | `ActionCard` 外槽、`PromptComposer`、用户气泡、`Dialog` |
| `rounded-full` | `9999px` | `9999px` | 状态圆点、进度条轨道、滚动条 |

### 5.2 Typography Scale

- **无衬线字体栈**：`-apple-system, BlinkMacSystemFont, "SF Pro Text", "Inter", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif`
- **等宽字体栈**：`"SF Mono", ui-monospace, "JetBrains Mono", Menlo, monospace`
- **数字等宽**：所有计数、Diff `+N/-N`、时间戳、进度百分比统一使用 `tabular-nums`。

| 语义层级 | 字号 / 行高 / 字重 | 颜色 Token | 适用场景 |
| :--- | :--- | :--- | :--- |
| 视图主标题 | `15px` / `1.35` / `600` (`tracking-tight`) | `text-foreground` | 二级视图页头（记忆、数据源、设置） |
| 面板页眉 / 卡片标题 | `13.5px` / `1.4` / `600` (`tracking-tight`) | `text-foreground` | 主对话空间名、ActionCard PR 标题 |
| 对话正文 | `14px` / `1.7` / `400` | `text-foreground` | 总管回复、用户气泡、草稿正文 |
| 列表与导航项 | `13px` / `1.45` / `500` | `text-foreground` / `text-muted-foreground` | 左栏导航、TraceLine、空间 Tab、右侧项标题 |
| 辅助元信息 / 分组标题 | `11.5px`–`12px` / `1.45` / `500–600` | `text-muted-foreground` | 右栏分组标题、按钮文字、事件副信息 |
| 弱标注 / 时间戳 | `11px`–`11.5px` / `1.4` / `400` | `text-subtle-foreground` | 消息时间、归档计数、占位符 |

### 5.3 Control Heights（联动锁死）

| 档位 | 高度 | 适用控件 |
| :--- | :--- | :--- |
| `xs` | `24px` (`h-6`) | 卡片内轻操作按钮（追问细节）、紧凑行内操作 |
| `sm` | `28px` (`h-7`) | 顶部栏图标按钮、空间 Tab、主题筛选按钮、发送图标按钮 |
| `default` | `32px` (`h-8`) | 标准 `Button`、`Input`、`Select`、Sheet 底部发送栏 |
| `lg` | `36px` (`h-9`) | 独立表单确认按钮（极少使用） |

---

## 6. Component Recipes（关键区域语义配方）

所有组件只消费上方 Token，**禁止出现任何硬编码色值或 `dark:` 颜色补丁**。

| 区域 / 组件 | 表面与轮廓配方 | 交互与状态细节 |
| :--- | :--- | :--- |
| **顶部栏 `TopTitlebar`** | 透明融于 `bg-sidebar`，零底边线。 | 激活空间 Tab 用 `bg-card text-foreground shadow-(--ring-pane)`；未激活 Tab 与右侧工具按钮用 `text-muted-foreground hover:bg-sidebar-accent hover:text-foreground`。**左侧栏展开/收起按钮保持中性态**（不套用 `bg-info`），避免抢夺空间 Tab 视觉重心。 |
| **三块主面板 `.lila-pane`** | `bg-background rounded-xl shadow-(--ring-pane)`，间距 `7px`。 | 面板内部页眉分割线仅用 `shadow-[inset_0_-1px_0_var(--border)]`。 |
| **左侧导航 `LeftNav`** | 位于 `.lila-pane` 内；导航项 `rounded-lg`。 | 激活项：`bg-accent text-accent-foreground font-medium`；普通项：`text-muted-foreground hover:bg-muted hover:text-foreground`；数字计数：`text-subtle-foreground tabular-nums`。 |
| **用户气泡 `Bubble[tinted]`** | `bg-surface-user text-foreground rounded-[14px_14px_4px_14px]`。 | 无边框；底部时间戳用 `text-subtle-foreground`。 |
| **早报块 `DigestSection`** | 外层无框，各主题分组用 `bg-surface-inset rounded-xl`。 | 来源胶囊用 `bg-muted text-muted-foreground`；行内代码用 `bg-surface-raised text-foreground`；紧急图标用 `text-warning-text`。 |
| **活动轨迹 `TraceLine` / 记忆条** | 无框 `bg-muted rounded-[9px]`，悬停 `hover:bg-accent`。 | 次要说明 `text-muted-foreground`，箭头 `text-subtle-foreground`，可点链接 `text-info-text`。 |
| **签字确认卡 `ActionCard`** | 外槽 `bg-surface-inset rounded-2xl p-1.5`；内嵌草稿卡 `bg-surface-sunken rounded-[9px] shadow-(--ring-sunken)`。 | 聚焦草稿卡时外圈切换 `focus-within:shadow-(--ring-focus)`；渠道图标用 `bg-success-subtle text-success-text`（WhatsApp）或 `bg-surface-raised text-foreground`（GitHub）；Diff 跳转栏用 `bg-muted/60 hover:bg-muted shadow-[inset_0_1px_0_var(--border)]`。 |
| **底部输入框 `PromptComposer`** | `bg-card rounded-2xl shadow-(--ring-control)`（浅色纯白微抬、深色轻抬于面板），聚焦 `focus-within:shadow-(--ring-focus)`。 | 快捷提示按钮 `text-muted-foreground hover:bg-muted hover:text-foreground`；发送按钮标准 `Button default`（`bg-primary text-primary-foreground`）。 |
| **右侧栏 `RightPane`** | 位于 `.lila-pane` 内。 | 团队忙碌项：`bg-surface-inset hover:bg-accent`（阻塞态用 `bg-warning-subtle hover:bg-warning-subtle-hover`）；成员头像槽：`bg-primary text-primary-foreground`（总管）或 `bg-surface-raised text-foreground`（忙碌成员）；**待我拍板卡**：`bg-warning-subtle hover:bg-warning-subtle-hover`，计数徽章 `bg-warning-subtle text-warning-text`。 |
| **浮层 `Popover` / `Dialog` / `Sheet`** | `bg-popover text-popover-foreground`，阴影分别使用 `--shadow-popover` / `--shadow-dialog`，遮罩用 `--overlay-backdrop`。 | `Sheet` 侧滑面板底色用 `bg-popover`（确保在深色下与下方 `bg-background` 清晰分离），底部输入栏用 `bg-surface-inset`。 |
| **代码块与 Diff `CodeBlock`** | 容器 `bg-surface-sunken shadow-(--ring-control) rounded-lg`，页头 `bg-surface-inset`。 | 新增行底 `bg-success-subtle`，新增数 `text-success-text`；删除行底 `bg-destructive-subtle`，删除数 `text-destructive-text`。 |

---

## 7. Do's & Don'ts（硬约束清单）

### Do
- **永远先查语义 Token**：写任何背景、文字、描边、图标颜色时，只使用第 2、3 节定义的语义类（如 `bg-surface-inset`、`bg-surface-raised`、`text-subtle-foreground`、`text-warning-text`）。
- **保持深浅对称**：新增任何自定义 Token，必须同时在 `:root`、`.dark`、`@theme inline` 和本文件第 2/3 节补齐。
- **使用 shadcn 原生变体**：优先复用 `Button`、`Badge`、`Bubble`、`InputGroup`、`Popover`、`Dialog`、`Sheet` 的 `cva` variants，避免在调用处用长串 `className` 覆盖颜色。

### Don't
- **禁止业务组件写 `dark:` 颜色补丁**：不得在 `components/chat/`、`components/layout/`、`components/views/`、`components/overlays/` 中出现 `dark:bg-*`、`dark:text-*`、`dark:shadow-*`。需要深浅不同表现时，必须抽象为语义 Token。
- **禁止硬编码色值与原始调色板**：不得在组件中出现 `bg-zinc-*`、`bg-slate-*`、`bg-white/10`、`rgba(...)`、`#...`。
- **禁止 `border` 堆砌与“框套框”**：不在已有背景色差的内嵌块上再加 `border`，不使用纯色 1px 硬边。
- **禁止高饱和彩色滥用**：非状态元素（如布局收起按钮、普通导航项、常规图标）不得使用 `bg-info` / `bg-warning` 等彩色高亮。

---

## 8. Token Sync Contract & Sync Status

> **同步契约**：每次调整视觉规范，先改本文件，再同步至 [index.css](packages/app-desktop/src/renderer/src/index.css) 的 `:root`、`.dark`、`@theme inline` 及相关组件，严禁代码与文档双源漂移。

**当前状态（已 1:1 同步完成）**：
- [index.css](packages/app-desktop/src/renderer/src/index.css) 已完整替换为本文件第 2–5 节的同源微冷石板 OKLCH Token、9 级深色表面阶梯、轮廓/阴影/高光变量与圆角/字体 `@theme inline` 注册。
- 核心布局与对话组件（`top-titlebar.tsx`、`left-nav.tsx`、`right-pane.tsx`、`chat-view.tsx`、`digest-section.tsx`、`action-card.tsx`、`prompt-composer.tsx`）、二级视图（`app-settings-view.tsx`、`scopes-view.tsx`、`feed-view.tsx`、`space-settings-view.tsx`、`memories-view.tsx`）与浮层/基础组件（`workspace-dialogs.tsx`、`task-trace-sheet.tsx`、`popover.tsx`、`dialog.tsx`、`sheet.tsx`、`code-block.tsx`）已全面迁移至语义 Token，业务组件手工 `dark:` 颜色补丁与硬编码色值已清零（`prompt-composer.tsx` 仅保留 `dark:bg-card` 以覆盖 shadcn `InputGroup` 默认的 `dark:bg-input/30`）。
