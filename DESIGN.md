# SoloLab Design System (v3.0)

这份文档记录 SoloLab v3.0 的视觉语言、布局骨架、组件规范和交互习惯。不管是画 Figma 还是改代码，都以这份文档和对应真源为准。

- **设计稿真源**：[SoloLab Figma (`dniVOHX7Xt9v3wqR2gOqiU`)](https://www.figma.com/design/dniVOHX7Xt9v3wqR2gOqiU/SoloLab)
- **代码真源**：[`apps/web/src/styles.css`](./apps/web/src/styles.css)（语义变量、排版与平台样式）、[`apps/web/src/components/ui/`](./apps/web/src/components/ui/)（自有基础组件）、[`apps/web/src/lib/preferences.ts`](./apps/web/src/lib/preferences.ts)（外观与排版偏好）

---

## 1. 设计理念与核心原则

SoloLab 是纯本地的 macOS 个人工作台，界面风格走 **Oreo 极简黑白灰 + macOS 原生浮卡** 路线：

1. **中性克制，把注意力留给内容**
   全站以黑白灰层次为主，不堆品牌渐变色或装饰色块。彩色只留给真正有语义的状态：执行中（蓝）、成功（青绿）、警告/待审批（橙）、错误/危险操作（红）、Diff 增删行以及笔记高亮。
2. **始终保持独立圆角浮卡**
   主工作区、分屏窗格、右侧工具栏、Customize 插件页和 Settings 设置页，全部放在独立的圆角白/黑卡片里（外围统一留 `6px` 外边距）。就算收起左侧栏，单窗格依然是圆角浮卡，不做「展开是卡片、收起变直通」的跳变。
3. **只用单层细边和干净投影分层**
   用 `1px` 半透明细边框（Hairline，即贴近视网膜屏极限的极细边界线）区分卡片与浮层，用纯 Drop Shadow（投影）拉开前后高度，不在阴影里额外叠加内/外环描边。
4. **原生 macOS 手感，不装网页腔**
   顶栏和红绿灯（窗口左上角关/缩/放三颗按钮）对齐，界面文字默认不可选中，仅正文和输入框可选；菜单、弹窗、滚动条全部贴近 macOS 桌面软件的克制节奏。
5. **所有视觉值走 Design Token**
   Design Token（设计变量）就是给颜色、圆角、阴影起的语义名字（比如 `--background`、`--border`）。业务代码禁止写死十六进制颜色，全部走语义变量或 Tailwind 语义类。

---

## 2. 颜色系统

主题沿用 shadcn/ui 的 `radix-nova` 语义命名，浅色走干净的高对比中性白，深色走三阶炭黑（`#111111` 主底 / `#191919` 抬升底 / `#222222` 浮层表面）。深浅色通过 `<html>` 上的 `.dark` class 切换。

### 2.1 核心表面与文字语义色

| CSS 变量                             | Tailwind 类                          | Figma 变量          | Light（浅色）      | Dark（深色）             | 用途                                |
| :----------------------------------- | :----------------------------------- | :------------------ | :----------------- | :----------------------- | :---------------------------------- |
| `--background`                       | `bg-background`                      | `bg/base`           | `#ffffff`          | `#111111`                | 主浮卡底色、正文主画布              |
| `--surface-elevated` / `--sidebar`   | `bg-sidebar` / `bg-surface-elevated` | `bg/elevated`       | `#f9f9f9`          | `#191919`                | 窗口底座、侧栏、输入框药丸浅底      |
| `--card` / `--popover` / `--surface` | `bg-card` / `bg-popover`             | `bg/surface`        | `#ffffff`          | `#222222`                | 弹窗、菜单、浮层、卡片抬升面        |
| `--secondary` / `--muted`            | `bg-muted`                           | `bg/subtle`         | `#f3f3f3`          | `#222222`                | 用户消息气泡、分段轨道、次级标签底  |
| `--accent` / `--surface-subtle`      | `bg-accent`                          | `interaction/hover` | `rgba(0,0,0,0.05)` | `rgba(255,255,255,0.06)` | 侧栏行、菜单项、列表悬停与选中态    |
| `--primary`                          | `bg-primary`                         | `bg/inverse`        | `#202020`          | `#fcfcfc`                | 主按钮、停止/发送主动作、开关激活态 |
| `--primary-foreground`               | `text-primary-foreground`            | `text/on-inverse`   | `#ffffff`          | `#000000`                | 主按钮上的反色文字与图标            |
| `--foreground`                       | `text-foreground`                    | `text/primary`      | `#000000`          | `#ffffff`                | 标题、正文、选中态导航              |
| `--muted-foreground`                 | `text-muted-foreground`              | `text/secondary`    | `#646464`          | `#b4b4b4`                | 辅助说明、次级按钮、侧栏默认文字    |
| `--text-tertiary`                    | `text-text-tertiary`                 | `text/tertiary`     | `#838383`          | `#7b7b7b`                | 分组眉标、时间戳、计数、次弱元信息  |
| `--text-placeholder`                 | `text-text-placeholder`              | `text/placeholder`  | `#8d8d8d`          | `#6e6e6e`                | 输入框占位提示                      |
| `--border`                           | `border-border`                      | `border/default`    | `rgba(0,0,0,0.09)` | `rgba(255,255,255,0.11)` | 浮卡边框、分割线、菜单与弹窗外框    |
| `--input`                            | `border-input`                       | `border/default`    | `rgba(0,0,0,0.12)` | `rgba(255,255,255,0.15)` | 文本输入框、下拉触发器边框          |
| `--ring`                             | `ring-ring`                          | `border/focus`      | `rgba(0,0,0,0.35)` | `rgba(255,255,255,0.45)` | 键盘聚焦外环                        |

> **为什么深色选 `#111111 / #191919 / #222222` 三阶炭黑？**
> 主卡片（`#111111`）比侧栏与外围底座（`#191919`）更沉，弹窗与下拉菜单（`#222222`）再抬亮一阶。这样哪怕暗色下投影不明显，仅靠亮度阶梯就能一眼分清「底座 → 浮卡 → 浮层」三层高度。

### 2.2 状态语义色

| 语义            | CSS 变量                           | 主色      | 浅底色（`*-subtle`）    | 典型场景                                      |
| :-------------- | :--------------------------------- | :-------- | :---------------------- | :-------------------------------------------- |
| 执行中 / 信息   | `--status-progress`                | `#3e63dd` | `rgba(62,99,221,0.12)`  | Agent 运行中圆点、进度提示                    |
| 成功 / 运行正常 | `--status-success`                 | `#12a594` | `rgba(18,165,148,0.12)` | MCP 在线状态、已授权、执行完成                |
| 警告 / 待确认   | `--status-warning`                 | `#ef5f00` | `rgba(239,95,0,0.12)`   | 工具审批卡片、OAuth 待授权、上下文高占用      |
| 错误 / 危险     | `--status-error` / `--destructive` | `#dc3e42` | `rgba(220,62,66,0.12)`  | 删除项目/会话、危险按钮（白字红底）、报错横幅 |

Diff 增删改这类语义变量里没有的局部高亮，统一用 Tailwind 自带色板并配 `dark:`：
- 新增：`text-green-600 dark:text-green-400`
- 删除：`text-red-600 dark:text-red-400`
- 修改 / 警告：`text-amber-600 dark:text-amber-400`

### 2.3 笔记块级高亮色板

BlockNote 的 9 色高亮与块背景统一收在 `--note-highlight-*` 变量里（见 `apps/web/src/styles.css`）。浅色对齐 Notion 柔和粉彩，深色改用低饱和暗色 OKLCH 阶（亮度约 `0.27–0.29`），保证在 `#111111` 主底上读起来不刺眼。

---

## 3. 字体、字号与阅读节奏

### 3.1 字体栈

- **界面与正文**：系统原生无衬线字体（`-apple-system, BlinkMacSystemFont, "SF Pro Text", "PingFang SC", "Hiragino Sans GB", "Helvetica Neue", sans-serif`），在 macOS 上直接贴合系统清晰度，同时开启 `font-feature-settings: "kern" 1` 与抗锯齿。
- **代码、路径与数字元信息**：等宽字体（`ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace`）。Figma 规范稿统一用 `Inter` 搭配等宽字体呈现排版层级。

### 3.2 Coding 工作台三档文字大小

Coding 主区的消息正文、气泡、行内代码、代码块和输入框受 `[data-coding-text-scale]` 与 `--coding-font-size` 控制，可在 **Settings → Appearance** 里通过下拉框切换：

| 档位值             | 文案             | 正文 `--coding-font-size` | 代码块 `--coding-code-font-size` | 行高                   |
| :----------------- | :--------------- | :------------------------ | :------------------------------- | :--------------------- |
| `compact`          | 紧凑（Compact）  | `12px`                    | `11px`                           | `1.75`（输入框 `1.5`） |
| `standard`（默认） | 标准（Standard） | `14px`                    | `13px`                           | `1.75`（输入框 `1.5`） |
| `large`            | 大号（Large）    | `16px`                    | `14px`                           | `1.75`（输入框 `1.5`） |

> **为什么只调 Coding 主区，不全局缩放？**
> 侧栏、顶栏、菜单和设置项需要保持稳定的像素密度来和 macOS 红绿灯、窗口尺寸对齐；用户真正长时间盯着看的是对话流、代码 Diff 和输入框。

### 3.3 界面固定字号阶梯

| 角色             | 字号 / 字重                                                                                  | 场景                                                 |
| :--------------- | :------------------------------------------------------------------------------------------- | :--------------------------------------------------- |
| 页面大标题       | `22px–24px` · Semi Bold（`tracking-tight`）                                                  | 新聊天空态标题、Settings 页标题                      |
| 弹窗标题         | `15px` · Semi Bold（`tracking-tight`）                                                       | `DialogTitle`、`AlertDialogTitle`                    |
| 菜单与弹窗描述   | `13px` · Regular / Medium                                                                    | 侧栏导航项、菜单项、顶栏面包屑、弹窗描述             |
| 次级控件与设置项 | `12px` · Medium / Regular                                                                    | 下拉触发器、按钮、设置行副文案、Composer 元信息栏    |
| 眉标与微标签     | `11px` · Semi Bold / Regular                                                                 | 分组标题（`GENERAL` / `AI & AGENTS`）、时间戳、Badge |
| 笔记正文与标题   | 正文 `16px`（行高 `1.7`），页面主标题 `32px` → H1 `26px` → H2 `21px` → H3 `18px` → H4 `16px` | BlockNote 舒展长文阅读节奏                           |

### 3.4 内容宽度档位

Coding 与 Notes 各自独立支持 4 档阅读宽度（在 Settings 里以语义化下拉选择，不暴露具体像素数字）：

- `720`：**标准**（默认，适合专注阅读）
- `960`：**宽屏**（兼顾表格与较宽 Diff）
- `1200`：**超宽**（大屏宽内容）
- `full`：**全宽**（随窗口宽度铺满）

代码实现里会自动给容器加上安全留白：Coding 两侧加 `72px`（给左侧轮次导航圆点让位），Notes 两侧加 `124px`（给 BlockNote 块级拖拽手柄让位），保证文字净宽正好落在目标宽度。

---

## 4. 圆角、边框与阴影层次

### 4.1 圆角阶梯（基准 `--radius: 0.5rem = 8px`）

| Token / Tailwind               | 像素              | 典型用途                                                |
| :----------------------------- | :---------------- | :------------------------------------------------------ |
| `rounded-sm`                   | `4px`             | 行内代码、微小标签                                      |
| `rounded-md`                   | `6px`             | 图标按钮、小徽章、紧贴内层标签                          |
| `rounded-lg`                   | `8px`             | 标准按钮、输入框、侧栏行、菜单项、下拉触发器            |
| `rounded-xl`                   | `12px`            | **独立工作区浮卡**、下拉菜单容器、Popover、设置分组卡片 |
| `rounded-2xl`                  | `16px`            | **Dialog / AlertDialog 弹窗**、macOS 窗口外框           |
| `rounded-3xl` / `rounded-full` | `24px` / `9999px` | Prompt Composer 药丸输入框、胶囊按钮、触控条、头像      |

**同心圆角原则**：浮卡外圆角是 `12px`（`rounded-xl`），如果内部紧贴角落放胶囊标签（比如右侧工具栏顶部的 Tab），内边距保持 `6px` 左右，让内外圆弧的中心尽量重合，视觉上才不会「顶角」。

### 4.2 边框与阴影（Elevation）

Elevation（阴影高度层）用来表达界面元素离画布有多远，全站分 4 级：

| 层级     | CSS 变量                      | Figma Effect Style   | Light                                                       | Dark                                                        | 适用场景                                             |
| :------- | :---------------------------- | :------------------- | :---------------------------------------------------------- | :---------------------------------------------------------- | :--------------------------------------------------- |
| Default  | `--shadow-elevation-default`  | `Elevation/Default`  | `0 4px 16px rgba(0,0,0,0.04)`                               | `0 4px 16px rgba(0,0,0,0.28)`                               | 常规卡片微抬升                                       |
| Active   | `--shadow-elevation-active`   | `Elevation/Active`   | `0 6px 12px rgba(0,0,0,0.06)`                               | `0 6px 12px rgba(0,0,0,0.36)`                               | 激活/拖拽态浮起元素                                  |
| Floating | `--shadow-elevation-floating` | `Elevation/Floating` | `0 6px 24px rgba(0,0,0,0.08), 0 2px 6px rgba(0,0,0,0.04)`   | `0 8px 28px rgba(0,0,0,0.5), 0 2px 8px rgba(0,0,0,0.3)`     | 下拉菜单、ContextMenu、Select、Popover、Context 弹层 |
| Overlay  | `--shadow-elevation-overlay`  | `Elevation/Overlay`  | `0 12px 48px rgba(0,0,0,0.12), 0 4px 12px rgba(0,0,0,0.05)` | `0 16px 48px rgba(0,0,0,0.64), 0 4px 14px rgba(0,0,0,0.36)` | 模态 Dialog、AlertDialog、图片预览弹窗               |

> **为什么专门删掉了阴影里的 `0 0 1px` 外环？**
> 之前在阴影里写了一层 `0 0 1px` 描边，又同时给浮层加了 `border-border`，结果在深色模式下两层边叠在一起，出现了一圈发白的粗框。现在严格分工：**边框只靠 `1px border-border/80` 一层画，阴影只管纯投影。**

---

## 5. 窗口骨架与空间布局

### 5.1 macOS Vibrancy 与实色边界

Vibrancy（毛玻璃透底效果）能让 Mac 窗口融入桌面壁纸，但大面积透底会让代码和文字变花。因此明确划界：
- **允许 Vibrancy**：仅窗口最外框（`[data-window-chrome]`、`[data-workspace-frame]`）与外围窄边/侧栏底槽（`[data-window-shell]` 叠 `12%` 侧栏色）。
- **保持实色**：所有浮卡主内容区一律用实色 `--background`，保证阅读对比度；本地浏览器开发时自动回退为实色；开启系统「降低透明度（`prefers-reduced-transparency`）」时自动回退实色。

### 5.2 红绿灯与顶栏对齐

- Electron 原生红绿灯固定在 `{ x: 14, y: 15 }`。
- 侧栏顶栏高度为 `44px`，把红绿灯和右侧的「展开/收起侧栏」按钮（`⌘[`）自然收在同一水平线上。
- 右侧每张浮卡外面有 `6px` 顶部外边距，所以浮卡内部的顶栏高度设为 **`38px`（`h-9 pb-1.5`）**——`6 + 38 = 44px`，正好和红绿灯中心齐平。
- **卡片顶栏不画下划线**：去掉多余横线，内容区顶部通过自然滚动渐隐过渡（`.coding-message-viewport` 上下渐隐遮罩）。

### 5.3 统一侧栏（已移除旧左侧功能栏）

v3.0 去掉了旧的 44px 左侧功能栏，把全部导航统一收进一根 `260px` 侧栏（`[data-surface="sidebar"]`）：
- **顶栏**：红绿灯 + 侧栏收起按钮（`⌘[`），无底部分割线。
- **主入口**：`New Chat`、`Notes`、`Canvas`（扩展与上下文管理已统一收归 `Settings`）。
- **中间列表**：项目文件夹与会话线程（带状态圆点与时间，悬浮显示操作菜单）。
- **底部工具栏**：左侧仅放「设置」和「截屏」两个细描边图标，无顶部分割线、不显示多余版本号。
- **下钻模式**：点击进入独立 `Notes` 或 `Canvas` 页面时，侧栏切换为子视图——顶部出现返回按钮，下面直接展示笔记页面树或画布列表。
- **视觉克制规则**：侧栏内文字默认用 `--sidebar-foreground` 次级灰，所有 SVG 图标强制 `stroke-width: 1.6`；只有当前激活项（`aria-current` / `data-active="true"`）升回高对比 `--sidebar-accent-foreground`。

### 5.4 多窗格浮卡骨架与胶囊触控条

不管是哪种窗口形态，主区域都遵循同一套浮卡规则：

| 形态                    | 外框结构                                                                        | 卡片间调节器                                                    |
| :---------------------- | :------------------------------------------------------------------------------ | :-------------------------------------------------------------- |
| 单窗格（侧栏展开）      | 侧栏 + `p-1.5 pl-0` 包裹单张 `rounded-xl` 浮卡                                  | 无（侧栏边缘**不显示**胶囊触控条）                              |
| 单窗格（侧栏收起）      | 全窗口 `p-1.5` 包裹单张 `rounded-xl` 浮卡，顶栏左侧避让红绿灯放展开/新建按钮    | 无                                                              |
| 多窗格分屏（最多 4 格） | 每个分屏都是独立的 `rounded-xl` 浮卡                                            | 仅在**卡片与卡片之间**放 `10px` 槽位 + 居中 `3×32px` 胶囊触控条 |
| 打开右侧工具栏          | 左侧 Coding 浮卡 + 右侧工具栏独立 `rounded-xl` 浮卡                             | 卡片之间显示 `3×32px` 胶囊触控条                                |
| Settings 设置页         | 全窗口独立视图（`Esc` 返回工作台）：左侧三组导航 + 右侧 `rounded-xl` 浮卡内容区 | 无                                                              |

拖拽分屏时的落点示意框，必须严格贴齐目标卡片的上下左右边界，与松手后的真实分屏卡片尺寸一致。

---

## 6. 核心工作区规范

### 6.1 Coding 对话与 Prompt Composer

- **新聊天空态**：不放热力图；空态 Logo 与标题居于上半可用空间中央，**输入框始终固定在卡片最底部**，不跑到屏幕正中间。
- **回复流排版**：去掉每条回复左侧的头像以节省水平空间；左侧垂直居中放极简消息轮次导航点（Turn Nav）。
- **思维链（Thinking）**：默认可折叠，展开时用左侧细竖线 + 次级灰小字呈现，视觉权重低于正式回复正文。
- **任务队列三态（Execution Plan）**：
  1. 执行中：顶部展示实时任务队列卡片，下方同步流式输出回复与思维链。
  2. 执行完毕：自动收起队列面板为单行摘要条，避免长列表霸屏。
  3. 再次点击：拆成左右交互热区，左半块展开完整执行过程与工具调用明细。
- **问卷询问与提交摘要**：Agent 提问时展示可交互选项卡片；用户提交后收敛为紧凑的「已提交回答摘要卡」，清晰回显选中的选项，不留大片表单残骸。
- **三层药丸 Prompt Composer**：
  - 上层：项目 / 分支与工作区轻量上下文行（有需要时显示）。
  - 中层：`rounded-3xl` 药丸输入框，左侧 `+` 附件按钮，右侧麦克风与主动作按钮。
  - 下层：左侧模型 / 思考强度与权限模式，右侧 **Context Ring 上下文圆环按钮**。
- **双停止按钮防混淆**：当 Agent 正在执行、同时用户开启语音输入准备下一句时，语音录制停止（内联红点/波形胶囊）与 Agent 中止（黑白高对比方形停止按钮）在形态与位置上明确区分，绝不长成两个一样的停止按钮。
- **上下文占用收口**：已移除旧的「会话信息（Session Inspector）」右侧抽屉；完整的上下文 token 占用与分项明细全部收口在输入框右下角的 **Context Ring**，点击弹出 `Elevation/Floating` 浮层查看。

### 6.2 右侧工具栏（Terminal / Git / Files / Browser / Notes / Canvas）

- **触发方式**：移除了 Coding 顶栏右上角的右侧栏开关按钮。统一通过 **点击侧栏 Notes / Canvas 快捷打开**、**Agent 主动调用打开（如打开内置浏览器或编辑笔记）**、或快捷键 **`⌘]`** 呼出/收起。
- **顶部标签栏**：使用紧凑胶囊样式（Pill Tabs），顶部与左右保留同心圆角留白（约 `6px`），避免标签紧贴圆角卡片顶边。

### 6.3 Settings — Extensions（MCP Servers / Skills / Context Budget）

原主侧栏 `Customize` 已拆为 `Settings` 下 **`Extensions`（扩展与上下文）** 分组的 3 个独立设置页，消除双层嵌套标签栏：
- **MCP Servers（`/settings/mcp`，方案 A 单排筛选）**：顶栏右侧放概览计数与操作按钮；页面只留单排分段筛选（`All | Built-in | External | CLI Agents`）+ 搜索框，`All` 默认在一页内自上而下呈现内置服务、外部服务与已启用 ACP Agent CLI 中的只读 MCP 卡片（带工具缓存与配置文件 `Reveal` 定位，不提供开关、不改写 CLI 配置）。
- **Skills（`/settings/skills`）**：全局 `~/.agents/skills` 列表放在统一的分组圆角卡片中配合 `Badge` 徽章与状态筛选。
- **Context Budget（`/settings/context`）**：用抬升总览卡 + 语义状态色条呈现 30K 预算占用（含 CLI MCP 缓存工具的只读行与 `Reveal` 定位）。

### 6.4 Settings 设置页

- **容器**：全窗口独立浮卡视图（Option A），侧栏顶部带 `Back to Workspace`（`Esc`）返回按钮，底部放版本号与检查更新。
- **导航分四组**：
  - **General**：Appearance（外观与排版）、Coding（编码、内置浏览器、终端）、Screenshot & Shortcuts（截屏与快捷键速查表）
  - **AI & Agents**：ACP Agents、AI Models、Memory
  - **Extensions**：MCP Servers、Skills、Context Budget
  - **Workspace**：Usage & Quota（菜单栏配额卡片置顶）、Archived & Data
- **控件偏好**：多个枚举值（如 Coding 文字大小、Coding / Note 内容宽度、Scrollbars 滚动条显示）**统一用紧凑 `<Select>` 下拉选择框**，不铺成一长排平铺按钮，也不暴露生硬的像素数字（改为「标准 / 宽屏 / 超宽 / 全宽」「跟随系统 / 完全不显示」这类语义文案）。

---

## 7. 基础组件与浮层规范

`apps/web/src/components/ui/` 和 `apps/web/src/hooks/` 已收归项目自有维护并纳入 Biome 检查。**需要改基础视觉时直接改这里的原语组件，不再在业务层套壳覆盖样式。** 新增通用业务组件放 `apps/web/src/components/`，界面样式与交互调整优先在 `apps/ui-lab` 中实时预览验收。

### 7.1 菜单与下拉（DropdownMenu / ContextMenu / Select / Command / Popover）

这套规范专门用来和侧栏的轻盈质感对齐，避免深色下出现粗糙厚重的「老样式弹层」：
- **容器**：`rounded-xl`、`p-1`、`bg-popover`、`border border-border/80` + `shadow-elevation-floating`（单层细边框 + 纯投影）。
- **菜单项**：`text-[13px]`、`rounded-lg`、`px-2 py-1.5`、`gap-2`；悬停/高亮用 `bg-accent text-accent-foreground`。
- **菜单图标**：`size-3.5`（`14px`）、`stroke-[1.6]`，默认用 `text-muted-foreground`，聚焦/悬停时升为高对比主色。
- **分割线**：内缩 `mx-1.5`、`bg-border/60`，不顶穿菜单左右两边。
- **危险项**：文字与图标统一走 `text-status-error`（`#dc3e42`）。

### 7.2 模态弹窗（Dialog / AlertDialog）

- **容器**：`rounded-2xl`、`p-5`、`bg-popover`、`border border-border/80` + `shadow-elevation-overlay`。
- **头部**：标题 `text-[15px] font-semibold tracking-tight`，描述 `text-[13px] text-muted-foreground`。
- **底部操作栏**：保持干净留白（右对齐按钮，间距 `8px`），**不加**上边框横线和灰色底部色块（去除了 shadcn 默认的灰底 footer slab）。
- **危险确认按钮**：统一用 `Button variant="destructive"`（`bg-destructive text-white`）。

### 7.3 图标规范

- 全站图标默认用 `lucide-react`。
- 侧栏与菜单场景统一用 `14px–16px` 搭配 `strokeWidth={1.6}`，保持克制精致，不显粗笨。

---

## 8. macOS 交互与无障碍细节

- **选择与光标**：Mac 端挂 `data-platform="macos"`，界面标签默认 `user-select: none`；消息正文等需要复制的区域显式加 `data-selectable`，输入框默认可选。所有可用按钮、菜单项、标签页统一使用手形光标（`cursor: pointer`）。
- **窗口拖拽区**：顶栏与空白装饰带挂 `data-drag-region`（`-webkit-app-region: drag`），内部可点击元素自动 `no-drag`，避免点了没反应。
- **滚动条偏好**：
  - 默认（`system`）：全局统一为 `6px` 极简细胶囊自动隐藏滚动条（含 xterm 终端），仅滚动中或指针悬停时显现，无灰底轨道。
  - 完全不显示（`hidden`）：通过 `html[data-scrollbar="hidden"]` 全局彻底隐藏所有滚动条视觉呈现，不影响触控板和滚轮滚动。
- **动效与减动效**：小人启动动效、语音波形律动等全部尊重 `@media (prefers-reduced-motion: reduce)`，开启减少动态效果时立即停止动画。

---

## 9. 模块改造进度与开发核对清单

### 9.1 v3.0 当前覆盖范围

- **已完成（Figma 与代码已同步）**：Tokens、Sidebar、App Shell、Coding Core、Coding Panels & Split、Customize（MCP / Skills / Context Budget）、Settings、全站 Overlays（Menus / Select / Dialog / AlertDialog）、引导与独立小窗（Tray / Screenshot）。
- **待升级**：独立 **Notes（`/notes`）** 页面与独立 **Canvas（`/canvas`）** 页面的 v3.0 浮卡、下钻侧栏与工具栏同步。

### 9.2 每次新增或修改 UI 前的快速检查

1. 颜色、边框、阴影是否全部走 `styles.css` 里的语义变量（不写死 hex，不叠双描边）？
2. 浅色与深色模式（`.dark`）是否都核对过文字对比度和内层卡片层次？
3. 卡片是否保持 `rounded-xl` + `6px` 外边距，顶栏是否对齐红绿灯且无多余下划线？
4. 多选项设置是否用了紧凑 `<Select>` 下拉框，而不是平铺一长排？
5. 弹窗是否复用 `components/dialog.tsx` / `components/ui/alert-dialog.tsx`，且危险按钮使用 `variant="destructive"`？
6. 新建的通用组件放在 `apps/web/src/components/` 并补了 `*.stories.tsx` 吗？
7. 改动同步更新到 Figma 和本文件了吗？
