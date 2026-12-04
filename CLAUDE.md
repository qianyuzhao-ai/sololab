# SoloLab

个人工作台：数据归自己，一个模块一个模块地替代现在订阅的工具。V1 是 Mac 上用编码 Agent 写代码（第一阶段用 Codex，现已划界迁移到标准 ACP 协议，默认接本机 Antigravity CLI `agy acp`），V2 是笔记，本地存储、不部署自己的云端后端；笔记 AI 调用用户配置的模型 API。以后再加 personal agent、日历待办、邮箱，路线见 `docs/plan.md`。`apps/web` 的 React 代码只给 Mac 端（Electron，`apps/desktop`）当界面，浏览器只在本地开发时用。

## 文档规范

项目里的文档分两层，各管各的，别混在一起写。都用 Markdown，不再写 HTML、不再发布分享网页。

### 1. 总计划：`docs/plan.md`

- 只放**大方向**：目标和原则、整体结构、做什么不做什么、版本路线图。
- 不写具体到"装哪个包、目录怎么建、命令怎么敲"这种细节，那些放到执行文档里。
- 每次改动都要：
  - 改版本号（顶部的 `v1.x`），并在"更新记录"里写这一版改了什么；
  - 新做的决定加进最后一节"决策记录"表格。

### 2. 执行文档：`docs/v1.md`、`docs/v2.md` ……

- 每个版本一份，记录**具体怎么做**：用什么技术、目录怎么建、按什么顺序施工、踩了什么坑、为什么这么选。
- 边做边更新。做完一步就把状态改掉，遇到坑就记下来。
- 执行文档不能偷偷改方向。真要改方向，先改 `plan.md`，再回来改执行文档。

### 3. 打包和发布：`docs/release.md`

- 记 Mac App 怎么打包、签名、发布、更新：A 部分是本机发布，B 部分是云端发布（公证、自动更新）。
- 每次发版照它走，踩了坑记在它最后一节。证书、API Key 这些只写放在哪、怎么用，值本身不进仓库。

### 4. 旧文档和草稿

- `docs/旧版方案/`：多 agent 时期的文档，只读，不再更新。旧代码在 git tag `archive/multi-agent`。
- `docs/新思路/`：新路线的原始草稿，开工各版本时参考。跟 `plan.md` 冲突时以 `plan.md` 为准。

### 写作风格

- **大白话，口语化**。就像跟一起干活的朋友解释事情一样写。
- 句子短一点。一句话说一件事。
- 专业名词第一次出现时，顺手用一句话解释它是干嘛的。
- 多写"为什么这么选"，少堆形容词。
- 文档用中文写；代码、命令、包名保持英文原样。

## 代码相关

- 当前 V1（写代码）正在从 Codex 迁移到标准 ACP 协议（默认 `agy acp`），新方案施工顺序和状态见 `docs/v1-acp.md`（原 Codex 阶段记录归档在 `docs/v1.md`）；V2（笔记，本地存储的 Mac 版）在自用打磨，见 `docs/v2.md`。总计划 `docs/plan.md` v1.18。布局保持现状，深色背景和文字采用 Hugo 确认的配色。
- 用 pnpm 管理 monorepo。Node 22 以上，TypeScript 6.0（先别升 7，原因见 `docs/旧版方案/p0.md` 的踩坑记录）。
- 新装依赖一律写死版本号：`pnpm add --save-exact`。
- 新依赖选发布满两周的版本，太新的先不用。
- 相对路径 import 要带 `.ts` 后缀（比如 `./messages.ts`），这样 Node 能直接运行 TS 文件。
- commit message 用中文。

### 常用命令

在仓库根目录执行：

- `pnpm install`：装依赖
- `pnpm lint`：代码检查 + 格式检查（Biome）
- `pnpm lint:fix`：自动修掉能修的问题
- `pnpm typecheck`：所有子项目跑类型检查
- `pnpm test`：所有子项目跑测试

提交前至少跑一遍 `pnpm lint` 和 `pnpm typecheck`。CI（`.github/workflows/ci.yml`）会在每个 PR 上跑：Biome、类型检查、测试、网页构建、Storybook 构建。

- GitHub Actions 里的第三方 Action 要锁到具体 commit，后面注释写版本号。
- 依赖升级交给 Renovate（`renovate.json`），规则跟上面的"满两周、写死版本号"一致。

- `pnpm dev`：只启动网页前端（http://localhost:5173），在浏览器里看界面用。浏览器里没有 Codex、终端这些本机能力
- `pnpm dev:desktop`：启动网页前端和 Mac 客户端（Electron）。别和 `pnpm dev` 同时开，端口会撞
- `pnpm storybook`：启动组件展示页（http://localhost:6006）
- `pnpm release:local`：本机发布，打包签名后装进「应用程序」并重新打开（会退出正在跑的 SoloLab）。流程见 `docs/release.md`
- 开发服务卡住或端口被占时，清理残留进程：`pkill -f "[v]ite.js|[c]oncurrently"`

在 `packages/codex-protocol` 目录下（Coding 工作台接的 Codex app-server）：

- `pnpm codex:download`：把 `codex.json` 里固定版本的 Codex 下到仓库根目录的 `.codex-runtime/`（不提交），校验 sha512
- `pnpm codex:generate`：用固定版本重新生成协议类型到 `generated/`。升级 Codex 后跑，生成的文件一起提交
- `pnpm codex:spike`：连真的 app-server 走一遍验证。会花用户 Codex 账号的额度，跑之前先问
- Codex 版本只写在 `codex.json`，别追最新版，升级流程见 `docs/旧版方案/p2.5.md` 第十一节

### 样式规范

- 主题沿用 shadcn/ui 的 radix-nova 风格和语义变量，写在 `apps/web/src/styles.css`。浅色保持 neutral 默认值；深色按 Hugo 确认的配色：侧栏背景 #202020、常规文字 #B0B0B0、选中文字 #F0EFED，主区背景 #191919、正文 #F0EFED，转换为 OKLCH 集中定义。Mac 主窗口只有顶部、左侧功能栏和外围窄边使用原生 vibrancy；内部侧栏保持 #202020 实色，主内容区保持 #191919 实色，浏览器回退为实色。业务组件仍用语义色，不散落写死颜色。字号、间距、圆角继续用 Tailwind 默认值。
- 颜色优先用 shadcn 的语义色：`background`、`foreground`、`primary`、`muted`、`accent`、`destructive`、`border`……语义色里没有的（比如 diff 的增删改、警告），用 Tailwind 自带色板，深色模式用 `dark:` 配一个：增 `text-green-600 dark:text-green-400`，删 `text-red-600 dark:text-red-400`，改和警告 `text-amber-600 dark:text-amber-400`。不要写死颜色值。
- 深浅色跟 shadcn 一样，靠 `<html>` 上的 `.dark` class 切换（`src/lib/preferences.ts` 负责加减）。组件里可以写 `dark:`。
- 危险按钮照 shadcn：底色 `bg-destructive`，字 `text-white`。
- Mac App 启动时会挂 `data-platform="macos"`，禁止选择界面标签，并使用系统滚动条。可用按钮和菜单项统一用手形光标。消息等需要复制的正文容器加 `data-selectable`；输入框默认可选。不要给整块侧栏或工具栏加这个标记。本地浏览器不启用这些规则。
- 新增界面样式前先找现有组件及其变体。找不到匹配的组件时，先告知 Hugo，由他决定新增组件还是调整设计。
- 新写的通用组件放在 `apps/web/src/components/`，同时写一个 `*.stories.tsx`，把它的各种状态都摆出来。
- `apps/web/src/components/ui/` 是 shadcn/ui 复制进来的组件（还有 `src/hooks/`、`src/lib/utils.ts`、`src/lib/highlighter.tsx`），当作上游代码：不过 Biome，不要改。想要不一样的样子，在业务组件里包一层或者传 `className`。在 `apps/web` 下用 `pnpm exec shadcn add <组件> --dry-run` 能看出哪些跟上游不一样，`-o` 拉回上游版本。
- 跑完 `shadcn add` 要检查 `package.json`：它新加的依赖要改回满两周、写死的版本。

在 `apps/web` 目录下：

- `pnpm build`：生产构建，输出到 `dist/`
- `pnpm storybook`：启动组件展示页（http://localhost:6006）
- `pnpm build-storybook`：构建组件展示页，输出到 `storybook-static/`
- `node scripts/coding-acceptance.ts`：Coding 工作台的协议级验收，用跟界面一样的参数驱动真的 Codex。会花用户 Codex 账号的额度，跑之前先问
