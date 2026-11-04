# SoloLab

多 agent 个人工作台。一个主 agent 跟用户聊天，多个工作 agent 干活，服务端放在 Cloudflare 上，Web / macOS / iOS / iPadOS 多端同步。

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

- 现在在 P0 阶段，正在按 `docs/p0.md` 的施工顺序搭骨架。
- 用 pnpm 管理 monorepo。Node 22 以上，TypeScript 6.0（先别升 7，原因见 `docs/p0.md` 的踩坑记录）。
- 新装依赖一律写死版本号：`pnpm add --save-exact`。
- 新依赖选发布满两周的版本，太新的先不用。
- 相对路径 import 要带 `.ts` 后缀（比如 `./messages.ts`），这样 Node 能直接运行 TS 文件。
- 改了 `packages/protocol` 里的消息定义，要在该目录下跑 `pnpm schema` 重新生成 JSON Schema，一起提交。不然测试会挂。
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
- 开发服务卡住或端口被占时，清理残留进程：`pkill -f "[w]rangler.js|[w]rangler-dist|[w]orkerd serve|[v]ite.js|[c]oncurrently"`

在 `apps/server` 目录下：

- `pnpm smoke`：冒烟测试，先 `pnpm dev` 起服务再跑
- `pnpm types`：改了 `wrangler.jsonc` 后重新生成 `worker-configuration.d.ts`，不然 typecheck 会挂

### 样式规范

- 颜色、字号、间距、圆角只能用 `packages/tokens` 生成的 Tailwind class，比如 `bg-surface`、`text-fg-muted`、`p-4`、`rounded-md`。不要写死颜色值或像素值。Tailwind 自带的色板已经清空了，写 `bg-blue-500` 也不会生效。
- 不要写 `dark:` 前缀。深浅色由 token 的 CSS 变量自动切换。
- 改 token 要改 `packages/tokens/tokens/*.json`，改完在 `packages/tokens` 下跑 `pnpm build`，生成的 CSS 一起提交。`generated/` 里的文件不要手改。
- token 以 Figma 文件为准（https://www.figma.com/design/cvixf0HB9drSvVqK98CeDR/SoloLab ）。要改颜色、字号先改 Figma 变量，再同步到 json，做法见 `docs/p0.md` 第 5 步。
- 字号 class（`text-body` 等）自带行高，一般不用再写 `leading-*`。
- 按钮上的文字用 `text-on-accent`；删除这类危险按钮底色用 `bg-danger`，不要用 `status-failed`。
- 新写的通用组件放在 `apps/web/src/components/`，同时写一个 `*.stories.tsx`，把它的各种状态都摆出来。

### 服务端注意事项

- 现在所有接口都没有登录校验。`/api/users/*`、`/api/agents/*` 用 `localOnly`（`src/local-only.ts`）挡着，只在本地开放，staging 上是 404。新加的接口在做完登录前也要挂上 `localOnly`。做登录前别配 production。
- 改了 `wrangler.jsonc` 里的绑定或变量，顶层和 `env.staging` 两处都要改（它们不会继承）。
- 客户端只能收到 `packages/protocol` 里定义的消息。新写的 DO 要重写 `shouldSendProtocolMessages` 返回 `false`，并设 `sendIdentityOnConnect: false`。

在 `apps/web` 目录下：

- `pnpm build`：生产构建，输出到 `dist/`
- `pnpm storybook`：启动组件展示页（http://localhost:6006）
- `pnpm build-storybook`：构建组件展示页，输出到 `storybook-static/`

部署（在 `apps/server` 目录下）：

- `pnpm deploy:staging`：打包网页，部署到 staging（https://sololab-staging.sololab-server.workers.dev）。需要 `apps/server/.env` 里有 `CLOUDFLARE_API_TOKEN`，这个文件不提交。
- staging 上临时接口是关着的，`pnpm smoke` 在那边跑不通。部署完打开 `/api/health` 看一眼就行。
