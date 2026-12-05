# SoloLab

纯本地运行的 Mac 个人工作台：数据全部留在你自己的机器上，一个模块一个模块地替代分散的订阅工具。基于 Electron + React 构建，MIT 开源。

## 核心功能

- **Coding 工作台**：基于标准 **ACP（Agent Client Protocol）** 协议，默认接入本机官方 Antigravity CLI（`agy acp`），支持随时切换 `codex-acp`、`claude-code-acp`、内置 Pi Coding Agent（RPC → ACP 桥接）或其他自定义 ACP Agent；内置终端、内置浏览器、Git 分支切换与新建、执行计划清单与耗时统计、排队消息管理与桌面通知。
- **本地笔记、画布与个人记忆**：基于 SQLite + BlockNote 的本地笔记（支持独立 API Key 的笔记 AI 与代码块折叠）、内置 Excalidraw 画布、跨项目共享的个人记忆中心。
- **MCP 与 Skills 插件生态**：内置 4 个本机 MCP 服务（`sololab_browser`、`sololab_canvas`、`sololab_memory`、`sololab_notes`），支持接入外部 stdio / HTTP MCP（含远程 MCP 的系统浏览器 OAuth 2.1 授权）以及全局 `~/.agents/skills` 管理。
- **语音输入与截屏翻译**：基于 AudioWorklet 的实时流式语音转写（自动分段与一键还原原文），以及全局截屏标注与原位文字翻译。

## 下载与安装

- **系统要求**：macOS 13.0+，Apple Silicon（`arm64`）
- **下载地址**：前往 [GitHub Releases](https://github.com/qianyuzhao-ai/sololab/releases) 下载最新版本的 `SoloLab-x.y.z-arm64.dmg`
- **签名与自动更新**：正式安装包均已使用 Apple Developer ID 签名并完成 Apple 公证，可直接双击安装打开；应用内已内置 `electron-updater`，有新版本时会自动检查并提示重启更新。
- **前置准备（使用 Coding 工作台）**：SoloLab 不内置或修改任何厂商 CLI，请在 macOS 本机至少安装并登录一个官方 ACP CLI（例如默认的 `agy`，或在设置页切换到 `codex-acp`、`claude-code-acp`、`pi` 等）。

## 本地开发

### 环境要求

- Node 22 以上（版本见 `.node-version`）
- pnpm（版本见 `package.json` 的 `packageManager`，运行 `corepack enable` 即可自动对齐）
- Apple Silicon Mac（`pnpm install` 会自动下载 Electron 本体，约 100 MB）

### 启动项目

```bash
pnpm install
pnpm dev:desktop
```

### 常用命令

| 命令                 | 干什么                                                                                |
| -------------------- | ------------------------------------------------------------------------------------- |
| `pnpm dev:desktop`   | 同时启动网页前端和 Mac 客户端（Electron）                                             |
| `pnpm dev`           | 只启动网页前端（http://localhost:5173，浏览器里无 ACP Agent、终端、内置浏览器等能力） |
| `pnpm storybook`     | 启动组件展示页（http://localhost:6006）                                               |
| `pnpm check:pr`      | PR 前全套本地检查（版本一致、Biome、类型检查、单元测试、网页与桌面端构建）            |
| `pnpm version:bump`  | 一键同步升级 `apps/desktop` 与 `apps/web` 版本号（如 `pnpm version:bump minor`）      |
| `pnpm release:local` | 本机自用打包签名并安装到「应用程序」（需本机钥匙串已安装 Developer ID 证书）          |

开发服务卡住或端口被占时，清理残留进程后重启：

```bash
pkill -f "[v]ite.js|[c]oncurrently"
```

### 贡献与分支规范

- `main`（正式发版线）与 `dev`（日常集成分支）为受保护分支，必须通过 PR 合入并通过 `轻量代码与构建检查` CI。
- 日常开发请从 `dev` 切出特性/修复分支，合入 `dev` 后会自动清理已合并分支。
- `pnpm install` 会自动启用 `.githooks/pre-push` 钩子，推送前自动跑 `pnpm check:pr`（可用 `pnpm lint:fix` 修复格式问题）。

## 文档导航

- 更新日志：[CHANGELOG.md](CHANGELOG.md)
- 工程与 AI 协作规范：[AGENTS.md](AGENTS.md)
- 开源协议：[LICENSE](LICENSE)（MIT）
