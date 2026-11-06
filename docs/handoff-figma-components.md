# 交接：把代码里的 shadcn/ui 组件同步成 Figma 组件

> 给 Codex 的交接文档。做的是 `docs/p1.5.md` 功能块 2 的后半段。
> 先读一遍 `AGENTS.md`（项目规矩）、`docs/p1.5.md` 第三到五节（为什么这么做、改了什么）。

---

## 一、要干什么

仓库里已经装了 shadcn/ui 的全部组件（`apps/web/src/components/ui/`，63 个）。Figma 那边还是空的。

你要做的：**照着代码，在 Figma 里把这些组件画成真正的 Figma 组件**，跟代码长得一样、变体一样，颜色、圆角、间距、字号都绑在变量上。

为什么从代码生成，不用现成的 Figma 组件库：

- 代码是真正上线的东西。Figma 照代码画，两边不会对不上。
- 看过两套公开组件库，都不合用。一套是 2023 年的老版本，没有变量；另一套（Obra 免费版）的深色模式、聊天组件、Sidebar 等都挪进了付费版。细节见 `docs/p1.5.md` 第四节。
- Obra 免费版（`X1qoLXKqOCQ0E8jxuwbDUO`）可以拿来**参考**：组件属性怎么设、slot 怎么放、变体怎么分。别从里面复制组件。

**颜色这些设计决定还是以 Figma 变量为准**（数据流向 Figma → `packages/tokens` → 代码）。组件的结构以代码为准。

---

## 二、已经准备好的

### 代码

- token 已经改成 shadcn 的名字（`background`、`foreground`、`primary`、`muted`、`accent`……），对照表见 `docs/p1.5.md` 第五节。改名前后跑过 89 个 story 的样式对比，旧界面没变。
- shadcn 组件现在能显示我们的颜色了：
  - Tailwind class（`bg-primary`）走 `packages/tokens/generated/tailwind-theme.css`。
  - 组件里直接写的 `var(--primary)`、`var(--radius)` 走 `tokens.css` 最后那段别名。
  - `dark:` 前缀已经对到我们的 `data-theme` 上（`apps/web/src/styles.css`）。
- 写好了一个 story 模板：`apps/web/src/stories/ui/button.stories.tsx`。把变体、尺寸、带图标、不可用都摆出来了。后面每个组件照这个写。

### Figma：SoloLab-UI-UX（`z6DcKZDOeYv4G9903GePSl`，https://www.figma.com/design/z6DcKZDOeYv4G9903GePSl/SoloLab-UI-UX ）

已经建好的变量和样式。**直接用，别重建**：

| 集合 | 模式 | 内容 |
|---|---|---|
| `Color` | Light / Dark | 44 个，名字和代码一模一样（`primary`、`muted-foreground`、`sidebar-accent`、`status-running`、`agent-purple`……）。每个都设了用途范围和代码写法（`var(--color-primary)`） |
| `Radius` | Value | `sm` 6、`md` 10、`lg` 20、`xl` 20、`bubble` 22、`full` 999 |
| `Spacing` | Value | Tailwind 的步长，名字是倍数：`1` = 4px、`2_5` = 10px、`8` = 32px…… 一共 20 个 |
| `Typography` | Value | `font/sans`（Noto Sans SC，系统字体的替身），`text/{xs,sm,base,lg,2xl}/size` 和 `/line-height` |

文字样式 15 个：`xs/regular`、`xs/medium`、`xs/bold` …… `2xl/bold`。字号和行高都绑在 `Typography` 变量上。

页面现在只有一个空的 `Page 1`，页面结构你来建（见第四节）。

---

## 三、要做的组件和顺序

一次一个组件，按下面的顺序。先做前面的，后面的组件会用到它们（比如 Dialog 里有 Button）。

**第一批：基础**（别的组件都要用）

| 组件 | 代码里的变体 |
|---|---|
| Button | variant = default / secondary / outline / ghost / destructive / link；size = xs / sm / default / lg / icon-xs / icon-sm / icon / icon-lg |
| Badge | variant = default / secondary / destructive / outline / ghost / link |
| Input、Textarea | 默认、聚焦、出错、不可用 |
| Field | orientation = vertical / horizontal；带标签、说明、报错 |
| Input Group | addon 在前 / 后 / 上 / 下；里面放按钮、文字 |
| Switch、Checkbox、Radio Group | 开 / 关、不可用 |
| Separator、Spinner、Skeleton、Kbd | 只有一种 |
| Avatar | 有图、首字母、带角标、头像组 |

**第二批：浮层和容器**

| 组件 | 说明 |
|---|---|
| Dialog、Alert Dialog | 遮罩 + 弹窗，用 Button |
| Dropdown Menu | 菜单项、带快捷键、勾选项、分割线、子菜单箭头 |
| Select | 触发器 + 下拉列表 |
| Tooltip、Popover | |
| Sonner | 弹出提示：普通、成功、出错 |
| Alert | variant = default / destructive |
| Card | 头部、内容、底部 |
| Tabs | variant = default / line |
| Toggle、Toggle Group | variant = default / outline；size = sm / default / lg |
| Item | variant = default / outline / muted；size = default / sm / xs |
| Input OTP | 6 格，聚焦格、已填格 |
| Sidebar | 菜单按钮（default / outline × sm / default / lg）、分组标题、分组、选中态 |

**第三批：聊天**（对话页用）

| 组件 | 代码里的变体 |
|---|---|
| Message | 头像 + 内容 + 头部 / 底部；左右两边 |
| Bubble | variant = default / secondary / muted / tinted / outline / ghost / destructive；side = top / bottom；align = start / end |
| Attachment | size = default / sm / xs；orientation = horizontal / vertical；variant = icon / image |
| Marker | variant = default / separator / border |
| Message Scroller | 只画「跳到底部」按钮和整体布局 |
| Code Block | 头部（标题 + 复制按钮）、代码行（default / added / removed / highlighted） |
| Trace | 一行步骤、可展开 |

剩下的（accordion、breadcrumb、calendar、carousel、chart、command、context-menu、drawer、empty、hover-card、menubar、navigation-menu、pagination、progress、questionnaire、resizable、scroll-area、sheet、slider、table）**这次不做**，用到的时候再补。

---

## 四、每个组件怎么做

1. **先写 story**：在 `apps/web/src/stories/ui/<组件名>.stories.tsx`，照 `button.stories.tsx` 的样子，把所有变体、尺寸、状态都摆出来。标题用 `shadcn/<组件名> 中文名`。
2. **在浏览器里看 story**：在仓库根目录跑 `pnpm storybook`（http://localhost:6006），浅色、深色都截图。工具栏的「主题」可以切换。
3. **读组件代码**：`components/ui/<组件名>.tsx` 里的 `cva(...)` 就是变体表。把 Tailwind class 翻成 Figma 的数值：
   - `h-8` = 32px，`px-2.5` = 10px，`gap-1.5` = 6px（数字 × 4）。
   - `rounded-lg` 绑 `Radius/lg`，`rounded-md` 绑 `Radius/md`，以此类推。
   - `bg-primary` 绑 `Color/primary`。`bg-primary/80` 这种带透明度的：绑同一个变量，再设填充的不透明度 80%。
   - `text-sm` 用文字样式 `sm/regular`；加了 `font-medium` 用 `sm/medium`。
   - `hover:`、`focus-visible:`、`disabled:`、`aria-invalid:` 做成 `State` 变体：Default / Hover / Focus / Disabled / Invalid。
   - `dark:` 开头的 class 不用单独做，深色靠 `Color` 集合切到 Dark 模式。
4. **在 Figma 里建组件**：
   - 一个组件一页，页面名就是组件名（比如 `Button`）。第一页建 `Cover`，再建 `Foundations`（摆颜色和字号），然后用 `---` 分隔，后面是组件页。
   - 用变体组（component set），属性名跟代码一致：`variant`、`size`、`State`。
   - **所有填充、描边、圆角、间距都绑变量**，不写死数值。图标尺寸这种固定几何可以不绑。
   - 图标用 Lucide（代码里用的是 `lucide-react`）。先建一个 `Icons` 页，把要用的图标做成组件，组件里用实例替换（INSTANCE_SWAP）换图标，不要每个图标一个变体。图标的 SVG 可以从 `node_modules/lucide-react` 的图标定义里拿。
   - 给组件写描述（`description`），一句话说清楚用在哪。
5. **对照**：Figma 组件截图跟 story 截图并排看，浅色、深色各看一遍。尺寸、颜色、圆角要对上。
6. **自查绑定**：写个只读脚本扫一遍组件，确认没有写死的颜色（填充、描边都应该是变量）。

每做完一个组件，在 `docs/p1.5.md` 第四节的进度表里打勾（表要你自己加）。

---

## 五、规矩

- **不要改 Figma 里已有的变量的名字和值。** 颜色、字号这些要改，是第 4 块「定样式风格」的事，那时候先改 Figma 再同步到代码。
- **不要改 `components/ui/` 里组件的样式**来迁就 Figma。Figma 照代码画。
  - 例外：代码里写死了颜色的地方（`bg-black/10` 遮罩在 dialog、alert-dialog、sheet、drawer 里，`bg-white` 在 slider 里）。色板清空了，这些 class 不生效。遇到了就在代码里改成 token，照 shadcn 原来的写法改，并在 `docs/p1.5.md` 的坑里记一笔。
  - 代码里有些尺寸不是我们的 token（比如 Button `sm` 的 `text-[0.8rem]`、`rounded-[min(var(--radius-md),12px)]`）。Figma 里照实际算出来的值画，在描述里注明。
- `components/ui/` 不过 Biome，也不用带 `.ts` 后缀；你写的 story 在 `src/stories/` 下，要过 Biome，import 用相对路径带后缀。
- 提交前在仓库根目录跑 `pnpm lint`、`pnpm typecheck`、`pnpm test`。
- commit message 用中文，格式看 `git log`。

---

## 六、做完的标志

- 第三节第一到三批的组件，Figma 里都有，变体跟代码一致。
- 每个组件浅色、深色截图跟 story 对得上。
- 扫描脚本确认组件里没有写死的颜色。
- 每个组件都有 story。`pnpm lint`、`pnpm typecheck`、`pnpm test`、`pnpm build-storybook` 都过。
- `docs/p1.5.md` 第四节的进度表更新了，遇到的坑记下来了。

---

## 七、可能会遇到的坑

- **Figma 脚本一次别做太多**。一个组件一次调用，做完回读一下结构再往下。
- **文字样式用的是 Noto Sans SC**，代码里是系统字体（PingFang SC / SF Pro），宽度会差一点点，不用追求像素级一致。
- **Sidebar、Message Scroller 这种带行为的组件**，Figma 里只画外观和几种典型状态，不用模拟滚动。
- **`cn()` 不认识 `rounded-bubble`**（我们自己加的圆角）。目前 shadcn 组件没用到，你写 story 时如果混用 `rounded-bubble` 和 `rounded-lg`，`cn` 可能会把其中一个吞掉。
