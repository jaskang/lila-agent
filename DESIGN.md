---
name: Lila Desktop Design System
version: 2.1
base: base
style: base-nova
tailwind: v4
cssFile: packages/app-desktop/src/renderer/src/index.css
iconLibrary: lucide
tokenPolicy: strict-frozen
allowedExtendedColorTokens:
  - destructive-foreground
  - success
  - success-foreground
  - info
  - info-foreground
  - warning
  - warning-foreground
  - invert
  - invert-foreground
  - surface
  - surface-foreground
  - selection
  - selection-foreground
---

# Lila Desktop `DESIGN.md`

> **单一事实来源 & 主题变量冻结契约**：
> 1. 本文件与 [packages/app-desktop/src/renderer/src/index.css](packages/app-desktop/src/renderer/src/index.css) 保持 **1:1 严格一致**。
> 2. **禁止自主新增主题变量**：所有视觉层次、状态反馈与组件样式，必须严格在 **shadcn/ui 标准主题变量（含 `--font-sans` / `--font-mono`）+ 下方明确批准的 13 个扩展色变量** 内完成。如确需新增任何 CSS 主题变量，**必须先征得人工同意**，再同步更新本文件与 `index.css`。
> 3. 调整浅色/深色观感细节时，优先通过**精调已有变量在 `:root` / `.dark` 中的色值**，以及组合 Tailwind 原生透明度（如 `bg-warning/10`、`text-muted-foreground/75`）和标准阴影/轮廓类（`ring-1 ring-border`、`shadow-xs`）实现。

---

## 1. Visual Principles

- **正统 shadcn/ui（`base-nova`）底盘**：全套官方 shadcn 组件已完整导入 `components/ui/`，优先直接复用原生组件与内置 `variant`，不手写重复样式。
- **Tern 式壳内圆角面板布局**：窗口最外层为 `--sidebar` 窗壳底，顶部标题栏与空间 Tab 自然融于窗壳、零底边线；下方以均匀 `7px` 缝隙内嵌三块统一底色（`--background`）的圆角面板。
- **去框化，优先 `ring` 与表面明度差**：避免满屏 1px 重边框与“框套框”；内嵌分区优先用 `bg-surface` 与 `bg-background` 的明度交替，必要轮廓使用 `ring-1 ring-border` 或 `ring-1 ring-input`。
- **色彩克制**：高频交互走中性色阶；彩色仅用于语义状态（在线、进行中、待拍板、危险/Diff）与少量聚焦提示。

---

## 2. Frozen Token Registry（严格对齐 `index.css`）

### 2.1 Standard shadcn/ui Theme Tokens

以下变量由 shadcn/ui（`base-nova`）初始化生成，注册在 `@theme inline`，当前基线色值如下（后续打磨浅/深颜色细节时，仅调整本表与 `index.css` 对应的 `:root` / `.dark` 色值）：

| CSS 变量 | 语义定位 | Light (`:root`) | Dark (`.dark`) |
| :--- | :--- | :--- | :--- |
| `--background` | 三块主面板底色、内嵌编辑区纸面底 | `oklch(1 0 0)` | `oklch(0.145 0 0)` |
| `--foreground` | 主正文、主标题 | `oklch(0.145 0 0)` | `oklch(0.985 0 0)` |
| `--card` | 独立卡片、激活空间 Tab、底部输入框底 | `oklch(1 0 0)` | `oklch(0.205 0 0)` |
| `--card-foreground` | 卡片内主文 | `oklch(0.145 0 0)` | `oklch(0.985 0 0)` |
| `--popover` | 浮层（Popover / Dialog / Command / Sheet） | `oklch(1 0 0)` | `oklch(0.205 0 0)` |
| `--popover-foreground` | 浮层内主文 | `oklch(0.145 0 0)` | `oklch(0.985 0 0)` |
| `--primary` | 主 CTA（发送、确认发送、创建 PR）、总管头像底 | `oklch(0.205 0 0)` | `oklch(0.922 0 0)` |
| `--primary-foreground` | 主 CTA 文字与图标 | `oklch(0.985 0 0)` | `oklch(0.205 0 0)` |
| `--secondary` | 次级按钮、辅助徽标底 | `oklch(0.97 0 0)` | `oklch(0.269 0 0)` |
| `--secondary-foreground` | 次级按钮文字 | `oklch(0.205 0 0)` | `oklch(0.985 0 0)` |
| `--muted` | 小控件次级底、Badge、列表轻量悬停 | `oklch(0.97 0 0)` | `oklch(0.269 0 0)` |
| `--muted-foreground` | 次级说明、副标题、图标默认色（弱标注用 `/75`） | `oklch(0.556 0 0)` | `oklch(0.708 0 0)` |
| `--accent` | 导航激活态、菜单选中行、强悬停态 | `oklch(0.97 0 0)` | `oklch(0.269 0 0)` |
| `--accent-foreground` | 激活项/选中项文字 | `oklch(0.205 0 0)` | `oklch(0.985 0 0)` |
| `--destructive` | 危险主色、错误态、Diff 删除标记 | `oklch(0.577 0.245 27.325)` | `oklch(0.704 0.191 22.216)` |
| `--border` | 面板 `ring`、分割线、通用极轻轮廓 | `oklch(0.922 0 0)` | `oklch(1 0 0 / 10%)` |
| `--input` | 输入框、Composer、表单控件轮廓 | `oklch(0.922 0 0)` | `oklch(1 0 0 / 15%)` |
| `--ring` | 聚焦光环基色（配合 `ring-ring/50`） | `oklch(0.708 0 0)` | `oklch(0.556 0 0)` |
| `--sidebar` | 窗口最外层壳底、顶部栏底 | `oklch(0.985 0 0)` | `oklch(0.205 0 0)` |
| `--sidebar-foreground` | 窗壳与标题栏主文 | `oklch(0.145 0 0)` | `oklch(0.985 0 0)` |
| `--sidebar-primary` | 侧栏主强调 | `oklch(0.205 0 0)` | `oklch(0.488 0.243 264.376)` |
| `--sidebar-primary-foreground` | 侧栏主强调文字 | `oklch(0.985 0 0)` | `oklch(0.985 0 0)` |
| `--sidebar-accent` | 窗壳上图标按钮、未激活空间 Tab 悬停 | `oklch(0.97 0 0)` | `oklch(0.269 0 0)` |
| `--sidebar-accent-foreground` | 窗壳悬停文字 | `oklch(0.205 0 0)` | `oklch(0.985 0 0)` |
| `--sidebar-border` | 窗壳分割线 | `oklch(0.922 0 0)` | `oklch(1 0 0 / 10%)` |
| `--sidebar-ring` | 窗壳聚焦环 | `oklch(0.708 0 0)` | `oklch(0.556 0 0)` |
| `--chart-1` ~ `--chart-5` | 图表色阶 | shadcn 默认 | shadcn 默认 |

### 2.2 Approved Extended Color Tokens（仅限以下 13 个）

除上述标准变量外，本项目**仅批准**以下 13 个扩展颜色变量（已在 `@theme inline` 中注册为 `--color-*`）：

| CSS 变量 | Tailwind Utility | 用途与搭配方式 | Light (`:root`) | Dark (`.dark`) |
| :--- | :--- | :--- | :--- | :--- |
| `--destructive-foreground` | `text-destructive-foreground` | 配合 `bg-destructive/10` 做浅底错误/Diff 删除文字 | `var(--color-red-800)` | `var(--color-red-600)` |
| `--success` | `bg-success` / `text-success` | 在线圆点、完成态圆点、浅底 `bg-success/10` | `var(--color-emerald-500)` | `var(--color-emerald-500)` |
| `--success-foreground` | `text-success-foreground` | 配合 `bg-success/10` 做可读文字/图标 | `var(--color-emerald-900)` | `var(--color-emerald-600)` |
| `--info` | `bg-info` / `text-info` | 进度条、主题圆点、浅底 `bg-info/10` | `var(--color-violet-500)` | `var(--color-violet-500)` |
| `--info-foreground` | `text-info-foreground` | 配合 `bg-info/10` 做激活胶囊/链接文字 | `var(--color-violet-900)` | `var(--color-violet-600)` |
| `--warning` | `bg-warning` / `text-warning` | 待拍板提醒圆点、浅底 `bg-warning/10` / `hover:bg-warning/15` | `var(--color-yellow-500)` | `var(--color-yellow-500)` |
| `--warning-foreground` | `text-warning-foreground` | 配合 `bg-warning/10` 做待拍板计数/警告图标文字 | `var(--color-yellow-900)` | `var(--color-yellow-600)` |
| `--invert` | `bg-invert` | 反色高对比容器（如 Tooltip、反色角标） | `var(--color-zinc-900)` | `var(--color-zinc-700)` |
| `--invert-foreground` | `text-invert-foreground` | 反色容器内文字 | `var(--color-zinc-50)` | `var(--color-zinc-50)` |
| `--surface` | `bg-surface` | 次级承载面：主面板内的无框内嵌分组槽（早报块、ActionCard 外槽、设置/记忆/动态/数据源列表卡、团队忙碌项、TraceLine、Sheet 底部栏） | `oklch(0.98 0 0)` | `oklch(0.2 0 0)` |
| `--surface-foreground` | `text-surface-foreground` | 次级承载面上的默认主文 | `var(--foreground)` | `var(--foreground)` |
| `--selection` | `bg-selection` | 全局 `::selection` 文本划选底色 | `oklch(0.145 0 0)` | `oklch(0.922 0 0)` |
| `--selection-foreground` | `text-selection-foreground` | 全局 `::selection` 文本划选文字色 | `oklch(1 0 0)` | `oklch(0.205 0 0)` |

---

## 3. Radius, Typography & Elevation（基于现有变量）

- **字体栈（已注册于 `@theme inline`）**：
  - `--font-sans`：`-apple-system, BlinkMacSystemFont, "SF Pro Text", "Inter", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif`
  - `--font-mono`：`"SF Mono", ui-monospace, "JetBrains Mono", Menlo, monospace`
- **圆角阶梯**：直接沿用 `index.css` 基于 `--radius: 0.625rem` 派生的标准 Tailwind 阶梯（`rounded-sm` / `rounded-md` / `rounded-lg` / `rounded-xl` / `rounded-2xl` / `rounded-full`）。
- **字号与数字**：正文 `14px`、导航/列表 `13px`、辅助信息 `11.5px–12px`、弱时间戳 `11px`（`text-muted-foreground/75`）；计数、Diff、时间统一使用 `tabular-nums`。
- **轮廓与层次（零自定义阴影变量）**：
  - 主圆角面板 `.lila-pane`：`bg-background rounded-[10px]` + `box-shadow: 0 0 0 1px var(--border)`；
  - 底部输入框 `.lila-composer-ring`：`box-shadow: 0 0 0 1px var(--input)`，聚焦态 `0 0 0 1px var(--ring), 0 0 0 3px color-mix(in oklch, var(--ring) 35%, transparent)`；
  - 浮层（`Popover` / `Dialog` / `Sheet`）：严格沿用 `components/ui/` 中 shadcn 官方默认的 `bg-popover`、`ring-1 ring-foreground/10`、`shadow-md` / `shadow-lg`。

---

## 4. Component Recipes（严格使用既有变量）

| 区域 / 组件 | 表面与轮廓配方 |
| :--- | :--- |
| **顶部栏 `TopTitlebar`** | 融于 `bg-sidebar`；激活空间 Tab 用 `bg-card text-card-foreground ring-1 ring-border shadow-2xs`；未激活 Tab 与工具按钮用 `text-muted-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground`；左侧栏开关保持中性态（不套用彩色高亮）。 |
| **左侧导航 `LeftNav`** | 位于 `.lila-pane` 内；激活项 `bg-accent text-accent-foreground font-medium`，普通项 `text-muted-foreground hover:bg-muted hover:text-foreground`，计数 `text-muted-foreground/75 tabular-nums`。 |
| **用户气泡 `Bubble[tinted]`** | 直接使用官方 `components/ui/bubble.tsx` 的 `variant="tinted"`（由 `--primary` 相对色自动派生，无需额外变量）。 |
| **早报块 `DigestSection`** | 主题分组槽用 `bg-surface rounded-xl`；来源胶囊用 `bg-muted text-muted-foreground`；行内代码用 `bg-background text-foreground ring-1 ring-border`；紧急图标用 `text-warning-foreground`；归档计数用 `text-muted-foreground/75`。 |
| **活动轨迹 `TraceLine` / 记忆条** | 无框 `bg-surface hover:bg-accent rounded-lg`；链接文字用 `text-info-foreground`。 |
| **签字确认卡 `ActionCard`** | 外槽 `bg-surface rounded-2xl p-1.5`；渠道图标用 `bg-success/10 text-success-foreground`（WhatsApp）或 `bg-background text-foreground ring-1 ring-border`（GitHub）；内嵌草稿卡用 `bg-background rounded-lg ring-1 ring-border shadow-2xs focus-within:ring-2 focus-within:ring-ring/50`；Diff 跳转栏用 `bg-surface hover:bg-muted border-t border-border`。 |
| **底部输入框 `PromptComposer`** | `bg-card rounded-2xl lila-composer-ring`；占位符 `placeholder:text-muted-foreground/75`；快捷按钮 `hover:bg-muted hover:text-foreground`；发送按钮标准 `Button default`。 |
| **右侧栏 `RightPane`** | 团队忙碌项 `bg-surface hover:bg-accent`（阻塞项 `bg-warning/10 hover:bg-warning/15`）；槽内头像底用 `bg-background text-foreground ring-1 ring-border`；待我拍板卡 `bg-warning/10 hover:bg-warning/15`，计数徽标与渠道图标用 `bg-warning/15 text-warning-foreground`。 |
| **二级视图（设置 / 数据源 / 动态 / 记忆）** | 列表分组卡 `bg-surface rounded-xl`；槽内图标框/小徽标 `bg-background ring-1 ring-border`；槽内输入框 `bg-background`；状态徽标统一用 `bg-{tone}/10 text-{tone}-foreground`。 |
| **浮层与抽屉（`Dialog` / `Popover` / `Sheet` / `CodeBlock`）** | 保持 `components/ui/` 原生 shadcn 样式；`TaskTraceSheet` 采用 `bg-popover`，内部 `CodeBlock` 与底部输入栏分别用 `bg-background` 与 `bg-surface`。 |

---

## 5. Do's & Don'ts

### Do
- 严格在 `index.css` 既有变量内完成所有配色，浅底状态统一用 `bg-{status}/10` + `text-{status}-foreground`，弱文字统一用 `text-muted-foreground/75`。
- 优先使用 `components/ui/` 已导入的官方 shadcn 组件与原生 `variant`。
- 调整浅色/深色观感细节时，集中打磨 `:root` 和 `.dark` 中**已有变量的值**（如拉开 `--sidebar` / `--background` / `--card` / `--muted` / `--accent` 的明度差、优化深色 `--*-foreground` 对比度），并保持本文件与 `index.css` 同步。

### Don't
- **严禁 AI 自主新增任何 CSS 主题变量**（无论是颜色、表面、阴影还是字体变量）；确有新增需求必须先提议并获得用户明确同意。
- 禁止在业务组件中写硬编码色值（`bg-slate-*`、`bg-zinc-*`、`rgba(...)`、`#...`）或手工 `dark:bg-*` / `dark:text-*` 颜色补丁。
- 禁止无故修改 `components/ui/` 下的标准 shadcn 组件基础结构。
