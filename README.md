# sololab

个人工作台：数据归自己，一个模块一个模块地替代现在订阅的工具。

当前版本 **v2.0**：纯本地 Mac 应用（Electron），包含基于标准 **ACP（Agent Client Protocol）** 的 Coding 工作台（默认接入本机官方 Antigravity CLI `agy acp`，支持随时切换 `codex-acp`、`claude-code-acp`、`gemini --acp` 或自定义 ACP Agent）与本地 SQLite / BlockNote 笔记系统（附带独立 API Key 的笔记 AI 与本机 `sololab_notes` MCP）。

- 工程规范：[CLAUDE.md](CLAUDE.md)

## 本地启动

### 先装好这些

- Node 22 以上
- pnpm（版本见 `package.json` 里的 `packageManager`，用 `corepack enable` 就能自动对上）
- Apple 芯片的 Mac。Mac 客户端是 Electron，`pnpm install` 会顺带下载 Electron 本体（约 100 MB）
- 本机至少安装并登录一个官方 ACP CLI（默认使用 `agy`，即 Antigravity CLI；也可在设置页切到 `codex-acp`、`claude-code-acp`、`gemini --acp` 等）

### 第一次跑

1. 装依赖：

   ```bash
   pnpm install
   ```

2. 确认本机 ACP CLI 已登录可用（例如默认 `agy`）：

   ```bash
   agy --version
   ```

### 日常开发

在仓库根目录执行：

| 命令                 | 干什么                                                                                    |
| -------------------- | ----------------------------------------------------------------------------------------- |
| `pnpm dev:desktop`   | 启动界面的开发服务和 Mac 客户端（Electron）                                               |
| `pnpm dev`           | 只启动界面（http://localhost:5173）。浏览器里没有 ACP Agent、终端、内置浏览器这些本机能力 |
| `pnpm storybook`     | 启动组件展示页（http://localhost:6006）                                                   |
| `pnpm release:local` | 打包签名，装进「应用程序」并重新打开。要先在本机钥匙串装好 Developer ID Application 证书  |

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
