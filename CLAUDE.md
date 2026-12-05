# SoloLab

个人工作台：数据归自己，一个模块一个模块地替代现在订阅的工具。当前是 **v2.0** 大版本：Mac 上基于标准 ACP 协议的编码工作台（默认接本机官方 Antigravity CLI `agy acp`，支持切换其他 ACP Agent）+ 本地存储的笔记（SQLite + BlockNote + 独立 API Key 的笔记 AI + 本机 `sololab_notes` MCP）。`apps/web` 的 React 代码只给 Mac 端（Electron，`apps/desktop`）当界面，浏览器只在本地开发时用。

## 注释与文档风格

- **大白话，口语化**。就像跟一起干活的朋友解释事情一样写。
- 句子短一点。一句话说一件事。
- 专业名词第一次出现时，顺手用一句话解释它是干嘛的。
- 多写"为什么这么选"，少堆形容词。
- 注释与说明用中文写；代码、命令、包名保持英文原样。

## 代码相关

- 当前处于 **v2.0** 大版本（Coding 全面迁移到标准 ACP 协议，默认 `agy acp`，支持切换其他 ACP Agent），已进入自用打磨阶段；笔记模块稳定运行。布局保持现状，深色背景和文字采用项目自定义的深色配色。
- 用 pnpm 管理 monorepo。Node 22 以上，TypeScript 6.0（先别升 7，Storybook 等工具还不兼容）。
- 新装依赖一律写死版本号：`pnpm add --save-exact`。
- 新依赖选发布满两周的版本，太新的先不用。
- 相对路径 import 要带 `.ts` 后缀（比如 `./messages.ts`），这样 Node 能直接运行 TS 文件。
- commit message 用中文。

### 常用命令

在仓库根目录执行：

- `pnpm install`：装依赖（同时通过 `prepare` 启用 `.githooks/pre-push` 本地推送前检查）
- `pnpm lint`：代码检查 + 格式检查（Biome）
- `pnpm lint:fix`：自动修掉能修的问题
- `pnpm typecheck`：所有子项目跑类型检查
- `pnpm test`：所有子项目跑测试
- `pnpm build`：构建网页前端和桌面端主进程/预加载脚本
- `pnpm version:check`：检查 `apps/desktop` 与 `apps/web` 版本号是否一致（可带 `--tag vX.Y.Z`）
- `pnpm version:bump`：一键同步升级 `apps/desktop` 与 `apps/web` 版本号（支持 `patch`/`minor`/`major`/`x.y.z` 与 `--dry-run`）
- `pnpm check:pr`：PR 前本地全量检查（版本号一致 + Biome + 类型检查 + 单元测试 + 构建）

推送与提 PR 前，`.githooks/pre-push` 会自动运行 `pnpm check:pr`（推送 `v*` 标签时同步校验标签在 `main` 分支且版本号一致）。`main` 和 `dev` 为受保护分支，禁止删除、禁止直接推送或强推，必须通过 PR 合入。GitHub PR CI（`.github/workflows/ci.yml`）在向 `main` 或 `dev` 提 PR 时运行轻量检查 `轻量代码与构建检查`（版本号一致、Biome、类型检查、网页与桌面端构建，纯文档 PR 自动跳过构建并直接放行）。发版只在 `main` 分支进行：先用 `pnpm version:bump` 通过 PR 同步好 `apps/desktop` 和 `apps/web` 的 `version`，再在 `main` 上打 `v*.*.*` 标签并推送，触发 `.github/workflows/release.yml` 在 `macos-26` 上打 `arm64` dmg/zip 安装包与 `latest-mac.yml` 并生成 Draft Release（客户端通过 `electron-updater` 从 GitHub Releases 检查更新；支持通过 `CSC_LINK`、`CSC_KEY_PASSWORD`、`APPLE_API_KEY_BASE64`、`APPLE_API_KEY_ID`、`APPLE_API_ISSUER` Secrets 启用签名与公证，未配齐时自动降级）。仓库采用 MIT 协议（`LICENSE`）。

- GitHub Actions 里的第三方 Action 要锁到具体 commit，后面注释写版本号。
- 依赖升级交给 Renovate（`renovate.json`），规则跟上面的"满两周、写死版本号"一致。

- `pnpm dev`：只启动网页前端（http://localhost:5173），在浏览器里看界面用。浏览器里没有 ACP Agent、终端这些本机能力
- `pnpm dev:desktop`：启动网页前端和 Mac 客户端（Electron）。别和 `pnpm dev` 同时开，端口会撞
- `pnpm storybook`：启动组件展示页（http://localhost:6006）
- `pnpm release:local`：本机发布，打包签名后装进「应用程序」并重新打开（会退出正在跑的 SoloLab）
- 开发服务卡住或端口被占时，清理残留进程：`pkill -f "[v]ite.js|[c]oncurrently"`

在 `packages/agent-protocol` 目录下（Coding 工作台接的标准 ACP 协议封装）：

- 基于 `@agentclientprotocol/sdk` 封装 ACP stdio 客户端、前向兼容的 `session/update` 透传、权限请求与错误序列化
- `pnpm --filter @sololab/agent-protocol test`：跑协议层单元测试（含假 ACP server 桩与 stdio 子进程测试）

### 样式规范

- 主题沿用 shadcn/ui 的 radix-nova 风格和语义变量，写在 `apps/web/src/styles.css`。浅色保持 neutral 默认值；深色配色：侧栏背景 #2A2A2A、常规文字 #B6B6B6、选中文字 #F0EFED，主区背景 #222222、气泡与次级表面 #323232、正文 #F0EFED，转换为 OKLCH 集中定义。Mac 主窗口只有顶部、左侧功能栏和外围窄边使用原生 vibrancy；内部侧栏保持 #2A2A2A 实色，主内容区保持 #222222 实色，浏览器回退为实色。业务组件仍用语义色，不散落写死颜色。字号、间距、圆角继续用 Tailwind 默认值。
- 颜色优先用 shadcn 的语义色：`background`、`foreground`、`primary`、`muted`、`accent`、`destructive`、`border`……语义色里没有的（比如 diff 的增删改、警告），用 Tailwind 自带色板，深色模式用 `dark:` 配一个：增 `text-green-600 dark:text-green-400`，删 `text-red-600 dark:text-red-400`，改和警告 `text-amber-600 dark:text-amber-400`。不要写死颜色值。
- 深浅色跟 shadcn 一样，靠 `<html>` 上的 `.dark` class 切换（`src/lib/preferences.ts` 负责加减）。组件里可以写 `dark:`。
- 危险按钮照 shadcn：底色 `bg-destructive`，字 `text-white`。
- Mac App 启动时会挂 `data-platform="macos"`，禁止选择界面标签；全局滚动条统一为极简细条（自动隐藏）样式。可用按钮和菜单项统一用手形光标。消息等需要复制的正文容器加 `data-selectable`；输入框默认可选。不要给整块侧栏或工具栏加这个标记。本地浏览器不启用这些规则。
- 新增界面样式前先找现有组件及其变体。找不到匹配的组件时，先确认后再决定新增组件还是调整设计。
- 新写的通用组件放在 `apps/web/src/components/`，同时写一个 `*.stories.tsx`，把它的各种状态都摆出来。
- `apps/web/src/components/ui/` 是 shadcn/ui 复制进来的组件（还有 `src/hooks/`、`src/lib/utils.ts`、`src/lib/highlighter.tsx`），当作上游代码：不过 Biome，不要改。想要不一样的样子，在业务组件里包一层或者传 `className`。在 `apps/web` 下用 `pnpm exec shadcn add <组件> --dry-run` 能看出哪些跟上游不一样，`-o` 拉回上游版本。
- 跑完 `shadcn add` 要检查 `package.json`：它新加的依赖要改回满两周、写死的版本。

在 `apps/web` 目录下：

- `pnpm build`：生产构建，输出到 `dist/`
- `pnpm storybook`：启动组件展示页（http://localhost:6006）
- `pnpm build-storybook`：构建组件展示页，输出到 `storybook-static/`
