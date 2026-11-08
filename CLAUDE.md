# SoloLab

多 agent 个人工作台。一个主 agent 跟用户聊天，多个工作 agent 干活，服务端放在 Cloudflare 上，macOS / iOS / iPadOS 多端同步。不提供浏览器入口：`apps/web` 的 React 代码只给 Mac 端（Tauri）当界面，浏览器只在本地开发时用。

## 文档规范

项目里的文档分两层，各管各的，别混在一起写。

### 1. 架构文档：`docs/architecture.html`

- 只放**大的架构和功能方向**：系统怎么分层、模块之间怎么配合、做什么不做什么、里程碑怎么排。
- 不写具体到"装哪个包、目录怎么建、命令怎么敲"这种细节，那些放到执行文档里。
- 每次改动都要：
  - 改版本号（页面顶部的 `v0.x`），并在"更新"框里写这一版改了什么；
  - 新做的决定加进最后一节"决策记录"表格。
- 这个文件同时发布成了分享网页：https://claude.ai/artifact/RWxzy6A5gZt9n4a2dAs3Nf
  改完仓库里的文件后，要把网页也更新一下。发布时去掉 `<!doctype>`、`<html>`、`<head>`、`<body>` 外壳，只保留 `<title>`、`<meta>`、`<style>` 和正文，因为发布平台会自己套一层外壳。

### 2. 执行文档：`docs/p0.md`、`docs/p1.md` ……

- 每个里程碑一份，记录**具体怎么做**：用什么技术、目录怎么建、按什么顺序施工、踩了什么坑、为什么这么选。
- 边做边更新。做完一步就把状态改掉，遇到坑就记下来。
- 执行文档不能偷偷改架构方向。真要改方向，先改 `architecture.html`，再回来改执行文档。

### 写作风格

- **大白话，口语化**。就像跟一起干活的朋友解释事情一样写。
- 句子短一点。一句话说一件事。
- 专业名词第一次出现时，顺手用一句话解释它是干嘛的。
- 多写"为什么这么选"，少堆形容词。
- 文档用中文写；代码、命令、包名保持英文原样。

## 代码相关

- P0、P1、P1.5 已完成。P2 开发和本地验收完成，当前协议为 6。staging 发布及官方 filesystem 验收步骤见 `docs/p2.md` 第十二节。架构见 `docs/architecture.html` v0.26，下一阶段是 P2.5：Coding 工作台的接入方案在 `docs/p2.5.md`（接 Codex app-server，地基和验证已做完），交接 Codex 的施工说明在 `docs/handoff-p2.5-codex.md`；视觉先保持现状，这轮不做视觉换新。再下一阶段 P3（iOS / iPadOS，SwiftUI）的方案在 `docs/p3.md`，已开工（工程骨架、协议模型生成已完成）。
- 用 pnpm 管理 monorepo。Node 22 以上，TypeScript 6.0（先别升 7，原因见 `docs/p0.md` 的踩坑记录）。
- 新装依赖一律写死版本号：`pnpm add --save-exact`。
- 新依赖选发布满两周的版本，太新的先不用。
- 相对路径 import 要带 `.ts` 后缀（比如 `./messages.ts`），这样 Node 能直接运行 TS 文件。
- 改了 `packages/protocol` 里的消息定义，要在该目录下跑 `pnpm schema`，重新生成 JSON Schema 和 iOS 用的 Swift 代码（`apps/ios/SoloLabKit/Sources/SoloLabProtocol/Generated/Protocol.swift`），一起提交。不然测试会挂。
- 仓库根目录 `fixtures/` 是 TS 和 Swift 共用的测试样例（说明见 `fixtures/README.md`）。改了对话状态的逻辑，两端都要跑测试：`pnpm test`，以及在 `apps/ios/SoloLabKit` 下 `swift test`。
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

- `pnpm dev`：同时启动服务端（http://localhost:8787）和网页前端（http://localhost:5173）。打开 5173 就行，接口请求会被 Vite 转给 8787
- `pnpm dev:desktop`：在 `pnpm dev` 的基础上再开 Mac 客户端（Tauri），连本地服务端。别和 `pnpm dev` 同时开，端口会撞
- `pnpm storybook`：启动组件展示页（http://localhost:6006）
- `pnpm db:migrate`：把建表 SQL 用到本地 D1，等于在 `apps/server` 下跑同名命令
- 开发服务卡住或端口被占时，清理残留进程：`pkill -f "[w]rangler.js|[w]rangler-dist|[w]orkerd serve|[v]ite.js|[c]oncurrently"`

在 `packages/codex-protocol` 目录下（Coding 工作台接的 Codex app-server）：

- `pnpm codex:download`：把 `codex.json` 里固定版本的 Codex 下到仓库根目录的 `.codex-runtime/`（不提交），校验 sha512
- `pnpm codex:generate`：用固定版本重新生成协议类型到 `generated/`。升级 Codex 后跑，生成的文件一起提交
- `pnpm codex:spike`：连真的 app-server 走一遍验证。会花用户 Codex 账号的额度，跑之前先问
- Codex 版本只写在 `codex.json`，别追最新版，升级流程见 `docs/p2.5.md` 第十一节

在 `apps/server` 目录下：

- `pnpm smoke`：冒烟测试，先 `pnpm dev` 起服务再跑。会真的发验证码，同一个 IP 一分钟最多 3 次，连着跑会被限流
- `pnpm types`：改了 `wrangler.jsonc` 后重新生成 `worker-configuration.d.ts`，不然 typecheck 会挂
- `pnpm db:migrate`：把 `migrations/` 里的建表 SQL 用到本地 D1。新克隆下来、或者加了迁移文件，先跑这个
- `pnpm auth:migration`：改了 `src/auth.ts` 的登录配置后，重新生成建表 SQL
- 本地要有 `apps/server/.dev.vars`，里面写 `BETTER_AUTH_SECRET` 和 `MASTER_KEY` 两行，值都用 `openssl rand -base64 32` 生成。这个文件不提交。`MASTER_KEY` 换了，本地存过的 Provider Key 就解不开了
- 本地登录的验证码不发邮件，打印在服务端日志里

### 样式规范

- 颜色、字号、间距、圆角只能用 `packages/tokens` 生成的 Tailwind class，比如 `bg-muted`、`text-muted-foreground`、`p-4`、`rounded-md`。语义色按 shadcn/ui 的名字（`background`、`foreground`、`primary`、`muted`、`accent`、`destructive`……），对照表见 `docs/p1.5.md` 第五节。注意 `accent` 是悬停、选中时的浅底，品牌紫是 `primary`。不要写死颜色值或像素值。Tailwind 自带的色板已经清空了，写 `bg-blue-500` 也不会生效。
- 不要写 `dark:` 前缀。深浅色由 token 的 CSS 变量自动切换。
- Mac App 启动时会挂 `data-platform="macos"`，禁止选择界面标签，并使用系统滚动条。可用按钮和菜单项统一用手形光标。消息、任务结果等需要复制的正文容器加 `data-selectable`；输入框默认可选。不要给整块侧栏或工具栏加这个标记。本地浏览器不启用这些规则。
- 改 token 要改 `packages/tokens/tokens/*.json`，改完在 `packages/tokens` 下跑 `pnpm build`，生成的 CSS 一起提交。`generated/` 里的文件不要手改。
- token 以 Figma 文件为准。从 P1.5 起用新稿 SoloLab-UI-UX（https://www.figma.com/design/z6DcKZDOeYv4G9903GePSl/SoloLab-UI-UX ），变量按 shadcn 命名；旧稿（https://www.figma.com/design/cvixf0HB9drSvVqK98CeDR/SoloLab ）只留作参考。要改颜色、字号先改 Figma 变量，再同步到 json，做法见 `docs/p0.md` 第 5 步。
- Figma 里的基础组件照 `components/ui/` 的代码画（组件结构以代码为准），做法见 `docs/handoff-figma-components.md`。
- 新增界面样式前先找现有组件及其变体。找不到匹配的组件时，先告知 Hugo，由他决定新增组件还是调整设计。
- 字号只有五级：`text-xs`（11）、`text-sm`（13）、`text-base`（14）、`text-lg`（16）、`text-2xl`（22），都自带行高，一般不用再写 `leading-*`。这是 P1.5 定的「Mac 原生感」风格，正文一般用 `text-sm`。
- 紫底按钮上的文字用 `text-primary-foreground`；删除这类危险按钮底色用 `bg-destructive`、文字用 `text-destructive-foreground`，不要用 `status-failed`。
- 新写的通用组件放在 `apps/web/src/components/`，同时写一个 `*.stories.tsx`，把它的各种状态都摆出来。
- `apps/web/src/components/ui/` 是 shadcn/ui 复制进来的组件（还有 `src/hooks/`、`src/lib/utils.ts`、`src/lib/highlighter.tsx`），当作上游代码：不过 Biome，用 `@/` 别名、不带后缀，改的时候照 shadcn 原来的写法改，方便 `shadcn add xxx --diff` 对比上游。
- 不要在仓库里跑 `shadcn init`（会改写 `styles.css`）。在 `apps/web` 下跑 `shadcn add` 可以，但跑完要把它新加的依赖改回满两周、写死的版本。

### 服务端注意事项

- 登录用 Better Auth（`src/auth.ts`）。要用到用户数据的接口都挂 `withAuth, requireSession`，用 `c.var.session.user.id` 认人，不要信客户端传来的用户 id。
- DO 的名字由服务端拼：UserDO 用用户 id，AgentDO 用 `agentObjectName(用户id, agentId)`。
- API Key 这类机密只存密文（`src/crypto/envelope.ts`），解密只在 UserDO 里做。任何接口都不返回明文，界面上只显示 `keyHint`。
- HTTP 接口的请求和返回格式写在 `packages/protocol` 里，服务端用同一份 Zod 定义校验请求体。
- 只给本地调试用的接口放在 `/api/dev/*`，挂 `localOnly`，staging 上是 404。
- production 等 Apple / Google 登录和邮件发送都接好再配。
- 改了 `wrangler.jsonc` 里的绑定或变量，顶层和 `env.staging` 两处都要改（它们不会继承）。
- 客户端只能收到 `packages/protocol` 里定义的消息。新写的 DO 要重写 `shouldSendProtocolMessages` 返回 `false`，并设 `sendIdentityOnConnect: false`。
- DO 里耗时长的事（比如调模型）不要在 `onMessage` 里 await：SDK 对同一连接的消息是排队处理的，后面的消息（比如停止）会被堵住。放到后台跑，用 `keepAliveWhile` 包住。

在 `apps/web` 目录下：

- `pnpm build`：生产构建，输出到 `dist/`
- `pnpm storybook`：启动组件展示页（http://localhost:6006）
- `pnpm build-storybook`：构建组件展示页，输出到 `storybook-static/`
- `node scripts/coding-acceptance.ts`：Coding 工作台的协议级验收，用跟界面一样的参数驱动真的 Codex。会花用户 Codex 账号的额度，跑之前先问

部署（在 `apps/server` 目录下）：

- `pnpm deploy:staging`：只部署服务端到 staging（https://sololab-staging.sololab-server.workers.dev），不构建或托管网页。需要 `apps/server/.env` 里有 `CLOUDFLARE_API_TOKEN`，这个文件不提交。
- staging 的 `/` 和前端路由返回 404，`/api/health` 公开。OAuth 的 GET 回调 `/api/mcp/oauth/callback` 公开，使用一次性 state。其余业务 `/api/*` 必须带 `Origin: tauri://localhost`（Mac）或 `Origin: sololab-ios://app`（iOS），再走原有登录校验；`/api/dev/*` 始终是 404。本地浏览器开发和 cookie 登录保留。
- staging 上拿不到验证码（`/api/dev/*` 是关着的），`pnpm smoke` 在那边跑不通。部署后检查 `/api/health` 的协议和 D1 状态，再用同版本的 Mac 客户端验证。
- 部署 P2 前先准备 Vectorize 索引并应用 D1 迁移。现有 staging 密钥沿用原值，首次配置见 `docs/p0.md` 第八节。
