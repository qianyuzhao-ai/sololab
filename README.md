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
| `pnpm check:pr`      | 推送与提 PR 前跑全套本地检查（版本一致、Biome、类型检查、单元测试、网页与桌面端构建）     |
| `pnpm version:bump`  | 一键同步升级 `apps/desktop` 与 `apps/web` 版本号（如 `pnpm version:bump patch`）          |
| `pnpm release:local` | 打包签名，装进「应用程序」并重新打开。要先在本机钥匙串装好 Developer ID Application 证书  |

### 分支规范与 PR 前检查

- **受保护分支**：`main`（正式发版线）与 `dev`（日常集成分支）均已开启分支保护——禁止删除、禁止直接推送或强推，必须通过 Pull Request 合入且通过 CI 检查（`轻量代码与构建检查`）。
- **日常开发**：从 `dev` 切出特性/修复分支 → 提 PR 合入 `dev` → 准备发版时从 `dev` 提 PR 合入 `main`。
- `pnpm install` 会自动启用仓库自带的 `.githooks/pre-push` 钩子（`core.hooksPath = .githooks`），推送代码或发版 tag 前会自动运行：

```bash
pnpm check:pr
```

（内部依次执行 `pnpm version:check`、`pnpm lint`、`pnpm typecheck`、`pnpm test`、`pnpm build`；推送 `v*` 标签时还会校验标签位于 `main` 且与 `package.json` 版本号一致。）`pnpm lint:fix` 能自动修掉大部分格式问题；若特殊情况需单次跳过钩子，可执行 `git push --no-verify` 或 `SOLOLAB_SKIP_HOOKS=1 git push`。

### 云端发版（GitHub Actions）

- **日常 PR CI**（`.github/workflows/ci.yml`）：在向 `main` 或 `dev` 提 PR 时触发，对非文档改动运行轻量检查（版本号一致、Biome、类型检查、网页与桌面端构建；纯文档变更自动跳过构建并直接放行），单元测试放在本地推送前执行以节省远端资源。
- **macOS 安装包发布**（`.github/workflows/release.yml`）：只在 `main` 分支执行，先打标签再发布：
  1. 用 `pnpm version:bump patch`（或指定版本号）同步更新 `apps/desktop/package.json` 和 `apps/web/package.json` 的 `version`，通过 PR 合入 `main`；
  2. 在最新的 `main` 分支上打标签并推送（`git checkout main && git pull && git tag v2.0.1 && git push origin v2.0.1`），工作流会严格校验 tag 位于 `main` 且与版本号一致（或手动触发时填入该 tag）；
  3. 自动在 `macos-26` 上打 `arm64` 的 `.dmg`、`.zip`、`latest-mac.yml` 与 `SHA256SUMS.txt` 并生成 **Draft Release**，确认后手动点击发布。
  4. **应用内自动更新**：通过 GitHub Releases 发布的安装包已内置 `electron-updater`（启动 10 秒后与每 4 小时检查 `latest-mac.yml`，后台下载完成后可在「偏好设置 → 外观与使用 → 关于与更新」点「重启更新」）。
  - 可在 GitHub 仓库 `Settings → Secrets and variables → Actions` 配置以下 Secrets（未配齐时会自动降级并在 Release 说明标明）：
    - `CSC_LINK`：Developer ID Application `.p12` 证书的 base64 内容
    - `CSC_KEY_PASSWORD`：`.p12` 证书导出密码
    - `APPLE_API_KEY_BASE64`：App Store Connect API Key（`.p8`）的 base64 内容
    - `APPLE_API_KEY_ID`：API Key ID
    - `APPLE_API_ISSUER`：Issuer ID

### 开源协议

本项目基于 [MIT License](LICENSE) 开源。

### 卡住了

开发服务卡住或者端口被占，先把残留进程清掉再重启：

```bash
pkill -f "[v]ite.js|[c]oncurrently"
```
