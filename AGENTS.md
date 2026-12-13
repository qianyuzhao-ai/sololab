# SoloLab

个人工作台（MIT 开源）：数据归自己，纯本地 Mac 应用（Electron，`apps/desktop`），`apps/web` 的 React 代码只给 Mac 端当界面，浏览器只在本地开发时用。

当前处于 **v2.x** 系列（已发布 v2.1.0），包含：

- **Coding 工作台**：基于标准 ACP 协议（默认接本机官方 Antigravity CLI `agy acp`，支持切换 Grok Build、内置 Codex App-Server→ACP 桥接、内置 Pi Coding Agent RPC→ACP 桥接及其他 ACP Agent），带终端、内置浏览器、Git 分支管理、执行计划与桌面通知。
- **本地笔记、画布与记忆**：SQLite + BlockNote 笔记（带独立 AI）、Excalidraw 画布、跨项目个人记忆中心。
- **插件、MCP 与 Skills**：独立插件页，内置 4 个本机 MCP（`sololab_browser` / `sololab_canvas` / `sololab_memory` / `sololab_notes`），支持外部 stdio/HTTP MCP（含 OAuth 2.1）与全局 `~/.agents/skills`。
- **语音与截屏**：AudioWorklet 实时流式语音转写、全局截屏标注与原位文字翻译。

## 注释与文档风格

- **大白话，口语化**。就像跟一起干活的朋友解释事情一样写。
- 句子短一点。一句话说一件事。
- 专业名词第一次出现时，顺手用一句话解释它是干嘛的。
- 多写「为什么这么选」，少堆形容词。
- 注释与说明用中文写；代码、命令、包名保持英文原样。

## 代码与依赖规范

- 用 pnpm 管理 monorepo。Node 22 以上，TypeScript 6.0（先别升 7，部分周边工具还不兼容）。
- 新装依赖一律写死版本号：`pnpm add --save-exact`。
- 新依赖选发布满两周的版本，太新的先不用。依赖升级交给 Renovate（`renovate.json`），规则保持一致。
- 相对路径 import 要带 `.ts` 后缀（比如 `./messages.ts`），这样 Node 能直接运行 TS 文件。
- GitHub Actions 里的第三方 Action 要锁到具体 commit，后面注释写版本号。
- commit message 用中文。

### 常用命令

在仓库根目录执行：

- `pnpm install`：装依赖（同时通过 `prepare` 启用 `.githooks/pre-push` 本地推送前检查）
- `pnpm dev:desktop`：启动网页前端和 Mac 客户端（Electron）。别和 `pnpm dev` 同时开，端口会撞
- `pnpm dev`：只启动网页前端（http://localhost:5173），在浏览器里看界面用（无 ACP Agent、终端等本机能力）
- `pnpm dev:ui`：启动独立 UI 实验台（http://localhost:5174），通过影子覆写与模拟桌面 API 在浏览器里快速迭代界面与交互
- `pnpm lint` / `pnpm lint:fix`：Biome 代码与格式检查 / 自动修复
- `pnpm typecheck`：所有子项目跑类型检查
- `pnpm test`：所有子项目跑单元测试
- `pnpm build`：构建网页前端和桌面端主进程/预加载脚本
- `pnpm version:check`：检查 `apps/desktop` 与 `apps/web` 版本号是否一致（可带 `--tag vX.Y.Z`）
- `pnpm version:bump`：一键同步升级 `apps/desktop` 与 `apps/web` 版本号（支持 `patch`/`minor`/`major`/`x.y.z` 与 `--dry-run`）
- `pnpm check:pr`：PR 前本地全量检查（版本号一致 + Biome + 类型检查 + 单元测试 + 构建）
- `pnpm release:local`：本机自用发布，打包签名后装进「应用程序」并重新打开（会退出正在跑的 SoloLab）
- 开发服务卡住或端口被占时，清理残留进程：`pkill -f "[v]ite.js|[c]oncurrently"`

在 `packages/agent-protocol` 目录下（标准 ACP 协议封装）：

- 基于 `@agentclientprotocol/sdk` 封装 ACP stdio 客户端、前向兼容的 `session/update` 透传、权限请求与错误序列化
- `pnpm --filter @sololab/agent-protocol test`：跑协议层单元测试

## 分支与发版红线

- `main` 和 `dev` 均为受保护分支，**禁止删除、禁止直接推送或强推**，必须通过 PR 合入并通过 `轻量代码与构建检查`（`.github/workflows/ci.yml`；纯文档 PR 自动跳过构建）。
- 仓库已开启 PR 合并后自动删除普通分支（`delete_branch_on_merge: true`），`main` / `dev` 受保护不会被删。
- 推送前 `.githooks/pre-push` 会自动跑 `pnpm check:pr`（推送 `v*` 标签时会同步校验标签在 `main` 上且与 `package.json` 版本号一致）。
- **发版只在 `main` 分支进行**：更新 `CHANGELOG.md` → 用 `pnpm version:bump` 同步升级版本号 → 经 PR 合入 `dev` 再合入 `main` → 在最新 `main` 打 `v*.*.*` tag 并推送，触发 `.github/workflows/release.yml` 自动签名、公证并创建 Draft Release（本机详细发版手册与踩坑记录见未入库的 `docs/release.md`）。

## 样式规范

- 主题沿用 shadcn/ui 的 radix-nova 风格和语义变量，集中定义在 `apps/web/src/styles.css`（浅色保持 neutral 默认值，深色使用项目自定义的 OKLCH 语义色阶）。Mac 主窗口只有顶部、左侧功能栏和外围窄边使用原生 vibrancy；内部侧栏与主内容区保持实色，浏览器回退为实色。字号、间距、圆角继续用 Tailwind 默认值。
- 业务组件优先用 shadcn 语义色：`background`、`foreground`、`primary`、`muted`、`accent`、`destructive`、`border`……语义色里没有的（比如 diff 增删改、警告）用 Tailwind 自带色板并配 `dark:`（增 `text-green-600 dark:text-green-400`，删 `text-red-600 dark:text-red-400`，改/警告 `text-amber-600 dark:text-amber-400`），不要写死颜色值。
- 深浅色靠 `<html>` 上的 `.dark` class 切换（`src/lib/preferences.ts` 负责加减），危险按钮用 `bg-destructive text-white`。
- Mac App 启动时会挂 `data-platform="macos"`，禁止选择界面标签；全局滚动条统一为极简细条（自动隐藏）样式；可用按钮和菜单项统一用手形光标。消息等需要复制的正文容器加 `data-selectable`，输入框默认可选，不要给整块侧栏或工具栏加该标记。
- 新增界面样式前先找现有组件及其变体；新写的通用组件放 `apps/web/src/components/`，界面交互实验优先在 `apps/ui-lab` 预览验证。
- `apps/web/src/components/ui/`（及 `src/hooks/`）已收归项目自有基础组件并纳入 Biome 检查，调整视觉样式时直接修改对应组件，不再额外套一层；仅 `src/lib/utils.ts`、`src/lib/highlighter.tsx` 保持上游排除。如再跑 `shadcn add`，检查 `package.json` 把新加依赖改回满两周、写死的版本。
