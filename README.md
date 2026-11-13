# sololab

个人工作台：数据归自己，一个模块一个模块地替代现在订阅的工具。

现在在做 V1：Mac 上用 Codex 写代码的工作台，纯本地，不登录、不连服务端。

- 总计划：[docs/plan.md](docs/plan.md)
- V1 执行文档：[docs/v1.md](docs/v1.md)
- 文档规范：[CLAUDE.md](CLAUDE.md)
- 旧的多 agent 方案：[docs/旧版方案/](docs/旧版方案/)，代码在 git tag `archive/multi-agent`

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

2. 下载固定版本的 Codex（不提交，放在仓库根目录的 `.codex-runtime/`）：

   ```bash
   pnpm --filter @sololab/codex-protocol codex:download
   ```

### 日常开发

在仓库根目录执行：

| 命令               | 干什么                                                                    |
| ------------------ | ------------------------------------------------------------------------- |
| `pnpm dev:desktop` | 启动界面的开发服务和 Mac 客户端                                           |
| `pnpm dev`         | 只启动界面（http://localhost:5173）。浏览器里没有 Codex、终端这些本机能力 |
| `pnpm storybook`   | 启动组件展示页（http://localhost:6006）                                   |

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
pkill -f "[v]ite.js|[c]oncurrently"
```
