# sololab

多 agent 个人工作台

Mac 客户端是产品入口。线上 Worker 只提供接口，不托管网页；浏览器仅用于本地开发和组件预览。

- 架构方案：[docs/architecture.html](docs/architecture.html)（浏览器直接打开）
- P0 执行文档：[docs/p0.md](docs/p0.md)
- P1 执行文档：[docs/p1.md](docs/p1.md)
- P1.5 执行文档：[docs/p1.5.md](docs/p1.5.md)
- 文档规范：[CLAUDE.md](CLAUDE.md)

P1.5 已完成：组件迁移和本地代码检查通过，staging 已部署为仅接口服务，Mac 手感及 Mac 连 staging 的业务回归均由用户验收通过。记录见 [P1.5 执行文档](docs/p1.5.md)。下一阶段是 P2，尚未开始。

## 本地启动

### 先装好这些

- Node 22 以上
- pnpm（版本见 `package.json` 里的 `packageManager`，用 `corepack enable` 就能自动对上）
- 要跑 Mac 客户端的话，还要装 Rust（用官方 rustup 装）和 Xcode 命令行工具。
  装完开个新终端，跑 `cargo --version` 确认能找到。找不到的话，`pnpm dev:desktop` 会报 `failed to run 'cargo metadata' ... No such file or directory`。
  这是因为 rustup 没把 `~/.cargo/bin` 加进终端的 PATH（PATH 就是终端找命令的目录列表），在 `~/.zshenv` 里加一行 `. "$HOME/.cargo/env"` 就好

### 第一次跑

1. 装依赖：

   ```bash
   pnpm install
   ```

2. 在 `apps/server/` 下建一个 `.dev.vars` 文件，写两行：

   ```
   BETTER_AUTH_SECRET=...
   MASTER_KEY=...
   ```

   两个值都用 `openssl rand -base64 32` 生成。这个文件不提交。
   `MASTER_KEY` 是用来加密 API Key 的，换了以后，本地存过的 Key 就解不开了。

3. 建本地数据库的表：

   ```bash
   pnpm db:migrate
   ```

   以后拉到了新的迁移文件，也要再跑一次。

### 日常开发

在仓库根目录执行：

| 命令               | 干什么                                                                                                       |
| ------------------ | ------------------------------------------------------------------------------------------------------------ |
| `pnpm dev`         | 同时启动服务端（http://localhost:8787）和 Mac 界面的本地预览（http://localhost:5173）。接口请求会被转给 8787 |
| `pnpm dev:desktop` | 在 `pnpm dev` 的基础上再开 Mac 客户端，连本地服务端。别和 `pnpm dev` 同时开，端口会撞                        |
| `pnpm storybook`   | 启动组件展示页（http://localhost:6006）                                                                      |
| `pnpm db:migrate`  | 把 `apps/server/migrations/` 里的建表 SQL 用到本地数据库                                                     |

登录时验证码不会发邮件，直接打印在服务端的日志里，去终端里找。

### 部署 staging

在 `apps/server` 目录执行 `pnpm deploy:staging`，只发布接口，不构建网页。Mac 界面在打包客户端时构建，CI 也继续检查前端和 Storybook 构建。

部署后 `/` 返回 404，`/api/health` 正常。其他 API 只接受 Mac 客户端来源，并继续校验会话。完整步骤和所需密钥见 [CLAUDE.md](CLAUDE.md)。

### 提交前

```bash
pnpm lint
pnpm typecheck
pnpm test
```

`pnpm lint:fix` 能自动修掉大部分格式问题。

### 卡住了

开发服务卡住或者端口被占，先把残留进程清掉再重启：

```bash
pkill -f "[w]rangler.js|[w]rangler-dist|[w]orkerd serve|[v]ite.js|[c]oncurrently"
```
