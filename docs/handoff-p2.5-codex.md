# 交接：P2.5 Coding 工作台施工计划书（给 Codex）

> 给 Codex 的交接文档。做的是 `docs/p2.5.md` 里的 Coding 工作台：Mac 上一个独立的写代码功能，干活的是本机的 Codex app-server，我们只做客户端。
> 开工前按顺序读：`AGENTS.md`（项目规矩，就是 `CLAUDE.md`）→ `docs/architecture.html` 第 13 节 P2.5 → `docs/p2.5.md` 全文 → `packages/codex-protocol/`（地基代码）→ `apps/desktop/src-tauri/src/local_mcp/`（Rust 拉进程的现成写法）。
> 视觉换新那条线等用户的 Figma 定稿，**这份交接不包括它**。

---

## 一、你要干什么

按 `docs/p2.5.md` 第九节的第 1～7 块，一块一块做完。第 0 块（地基和验证）Claude 已经做完了。**做法以 `p2.5.md` 为准**，这份文档只讲：从哪下手、改哪些文件、什么时候停下来问人。

一句话：一块做完、测完、文档写完、提交，再开下一块。

---

## 二、开工前必须知道的

### 已经有的东西（第 0 块）

`packages/codex-protocol` 是地基，直接用，别重写：

- `codex.json`：固定的 Codex 版本（0.164.0）。**别自己升级**，升级流程在 `p2.5.md` 第十一节，要先问用户。
- `generated/`：协议类型。从 `@sololab/codex-protocol` 导入，v2 的类型在 `v2` 命名空间下，比如 `v2.ThreadStartResponse`。不要手改，要变就重新生成。
- `CodexClient`：收发、超时、通知、审批请求都处理好了。你在第 1 块只需要写一个 Tauri 版的 `CodexTransport`。
- `codex:download`：把固定版本下到 `.codex-runtime/`。开发前先跑一次。
- `codex:spike`：连真的 app-server 走一遍。**会花用户 Codex 账号的额度，跑之前先问。**

### 先停下来问的事

1. 第 1 块的 `CODEX_HOME` 已确认共用 `~/.codex`（见 `p2.5.md` 第五节）。
2. 第 7 块开工前：Codex 运行时是第一次用时下载，还是打包进 App（`p2.5.md` 第四节，建议下载）。
3. 要升级 Codex 版本、要开 `experimentalApi`、要用标成实验性的方法。
4. 想改 `p2.5.md` 写好的做法，或者要动 `packages/protocol`、服务端（Coding 工作台不该碰它们）。
5. 要装发布不满两周的依赖。Tauri 插件（比如选目录用的 dialog）也算。
6. 测试改了三轮还过不了。把现象和试过的办法写下来，别硬改测试。

### 本地环境

- **用户自己在后台开着 `pnpm dev:desktop`**。改代码靠热更新，**别再起 `pnpm dev`、`pnpm dev:desktop`、Storybook**。改 Rust 时 Tauri 会自己重新编译、重启 App，这是正常的。
- 要让 dev 环境里的 App 找到 Codex，第 1 块要在 `pnpm dev:desktop` 里设 `SOLOLAB_CODEX_BIN`。改完要告诉用户重启一次 `pnpm dev:desktop` 才生效，**别自己重启**。
- 不要在仓库里跑真的 Codex 对话，除非用户同意（会花额度、可能改文件）。界面开发用第 2 块录下来的事件。

### 代码规矩（挑最容易踩的）

- 相对路径 import 带 `.ts` 后缀。`generated/` 里的不带，那是生成的，别管。
- 新依赖：发布满两周，`pnpm add --save-exact`；Rust 在 `Cargo.toml` 写 `=x.y.z`。
- 样式只用 token 生成的 class，不写 `dark:`。新组件写 `*.stories.tsx`，把各种状态都摆出来。
- Mac 端需要复制的正文（回复、命令输出、diff）加 `data-selectable`。
- `components/ui/` 当上游代码，别乱改。
- **API Key**：用户在 Coding 登录页输入的 OpenAI API Key 只通过 `account/login/start` 交给 app-server。不存 localStorage、不存钥匙串、不发服务端、不打日志。输入框用 password 类型，发完就清空。

### 每块结束的检查

在仓库根目录：

```bash
pnpm lint
```

```bash
pnpm typecheck
```

```bash
pnpm test
```

动了 Rust，再在 `apps/desktop/src-tauri` 下跑 `cargo test` 和 `cargo clippy`。都过了才提交。

### 提交

- 分支：在从 `main` 创建的 `feat/p2.5-coding-workbench` 上做。
- commit message 用中文，格式跟历史一致：`feat ✨️: …`、`fix 🐛: …`、`docs 📝: …`、`refactor 🧬️: …`。
- 每块做完，在 `p2.5.md` 第九节把状态改掉；踩了坑写进第十三节。
- 不要 push、不要开 PR，除非用户说了。

---

## 三、每一块的施工清单

### 第 1 块：Rust 桥 + Tauri 传输（`p2.5.md` 第八节）

改的地方：

- 新建 `apps/desktop/src-tauri/src/codex/mod.rs`：`Bridge` 状态，`codex_start` / `codex_send` / `codex_stop` 三个命令，`codex://message` 和 `codex://closed` 两个事件，stderr 环形缓冲加一个 `codex_stderr` 命令读取。进程用 `process-wrap` 的进程组，照 `local_mcp` 写。
- `lib.rs`：`.manage(codex::Bridge::default())`，注册命令；`ExitRequested` 里跟 `local_mcp` 一起关掉。
- 可执行文件路径：先看 `SOLOLAB_CODEX_BIN`，再看 App 数据目录（第 7 块才会往那里下载，这一块先只支持环境变量，找不到就返回明确的错误「Codex 还没下载」）。版本用 `include_str!` 读 `packages/codex-protocol/codex.json`。
- `apps/desktop/package.json` 的 dev 脚本，或者根目录的 `dev:desktop`：设 `SOLOLAB_CODEX_BIN` 指向 `.codex-runtime/<版本>/<平台>/bin/codex`。版本别写死在脚本里，从 `codex.json` 读（可以写个小的 Node 脚本输出路径）。
- `capabilities/default.json`：只给主窗口开这几个命令。
- 新建 `apps/web/src/lib/coding/tauri-transport.ts`：实现 `CodexTransport`。`send` 调 `invoke("codex_send")`，`onMessage` 听 `codex://message`，`onClose` 听 `codex://closed`。
- 新建 `apps/web/src/lib/coding/use-codex.tsx`：一个 Provider，第一次用时 `codex_start` → 建 `CodexClient` → `initialize`（`clientInfo.name` 用 `sololab`）。整个 App 只有一个 client。不在 Tauri 里时返回「不可用」状态。
- `apps/web/package.json` 加依赖 `"@sololab/codex-protocol": "workspace:*"`。
- 测试：
  - `cargo test`：用一个最小的回显脚本当假 app-server，测按行转发、超长拒绝、退出事件、重复启动只起一个；
  - 网页：transport 用 mock 的 invoke / listen 测。

做完的标志：在 Mac App 里（用户开着的 dev 环境）能拉起 app-server、握手成功、`account/read` 有结果。这一步请用户在 Mac App 里确认。第 1 块还没有界面入口，验收命令见 `p2.5.md` 第八节。

### 第 2 块：功能切换 + 登录 + 事件录制（`p2.5.md` 第五、七节）

- `CodingRail`：窗口最左边那列图标，机器人图标对应现在的整套界面，`</>` 图标对应 `/coding`。先看 Figma（SoloLab-UI-UX）里有没有画，有就照着做，没有就问用户。
- 路由：`/coding` 及其子路由，在 `router.tsx` 里加。不在 Tauri 里时显示「只在 Mac App 里可用」。
- `CodexLoginPanel`：
  - `account/read` 判断有没有登录；
  - ChatGPT 登录：`account/login/start` 拿 `authUrl`，用 opener 打开，等 `account/login/completed`，中途可以 `account/login/cancel`；
  - API Key 登录：照上面的 API Key 规矩做；
  - 登出。
- 事件录制：开发环境下（`import.meta.env.DEV`）在 Coding 页面放一个「录制这一轮」开关，把 `onAny` 收到的通知和审批请求按顺序存成 JSON，下载下来，放到 `apps/web/test/fixtures/codex/`。**录之前请用户自己发起一轮简单对话**，你不要自己调。至少录三段：普通问答、改文件加跑命令（带审批）、被打断。
- `RateLimitBadge`。

### 第 3 块：项目和会话

- `ProjectPicker`：用 Tauri 的 dialog 插件选目录（装插件前确认版本、只开需要的权限）。最近项目存在本机（Rust 写到 App 数据目录，或者 localStorage，二选一，写进 `p2.5.md`）。
- `ThreadList`：`thread/list` 按项目（`cwd`）分组，支持接着聊（`thread/resume`）、归档、删除。删除要确认。
- 开新会话：`thread/start` 带 `cwd`、`approvalPolicy: "on-request"`、`sandbox: "workspace-write"`，**不带 `ephemeral`**（要进历史）。

### 第 4 块：对话流

- `apps/web/src/lib/coding/thread-reducer.ts`：纯函数，输入「已有状态 + 一条通知」，输出新状态。用第 2 块录的 fixtures 做单测。打开会话时先 `thread/read` 拿历史，再接着收通知。
- `TurnView`、`AgentMessageItem`、`ReasoningItem`、`CommandItem`、`FileChangeItem`，story 用 fixtures 当数据。
- `CodingComposer`：
  - 空闲时 `turn/start`；
  - 跑着时变成 `turn/steer`；
  - 打断按钮 `turn/interrupt`；
  - 模型从 `model/list` 来，思考强度从模型的 `supportedReasoningEfforts` 来。
- 这一块可以先用 `approvalPolicy: "never"` 加 `sandbox: "read-only"` 开发，避开审批。

### 第 5 块：审批

- `ApprovalCard`：处理 `item/commandExecution/requestApproval` 和 `item/fileChange/requestApproval`。卡片插在对应 item 的位置，按钮「同意」「这个会话都同意」「拒绝」。收到 `serverRequest/resolved` 就收起。
- `CodexClient.handle` 的 handler 要返回一个 Promise，等用户点了按钮才 resolve。会话切走或者 App 关掉时回 `cancel`。
- `item/permissions/requestApproval`、`item/tool/requestUserInput`、`mcpServer/elicitation/request`：先看 `generated/` 里的参数，做最简单的界面（或者明确拒绝），写进 `p2.5.md`。
- 按项目调 `approvalPolicy` 和 `sandbox`，存在本机。开 `danger-full-access` 要弹二次确认。
- 第 4 块的临时设置改回默认的 `on-request` 加 `workspace-write`。

### 第 6 块：diff 面板 + 收尾体验

- `DiffPanel`：用 `turn/diff/updated`，按文件分组，能收起。
- 兜底：Codex 用 shell 写的文件不进 diff（`p2.5.md` 第十二节）。加一个「看工作区改动」按钮跑 `git diff`，用哪种方式先写进 `p2.5.md` 再做。
- 断线：收到 `codex://closed` 时，界面提示「Codex 已停止」加「重新连接」。重连后重新握手，再 `thread/resume` 当前会话。
- 错误：`error` 通知、`-32001` 退避重试、`turn.status === "failed"` 的展示。

### 第 7 块：发布和验收（`p2.5.md` 第四节）

- **先问用户**：下载还是打包。
- 按定下来的方式做运行时下载：进度、sha512 校验、失败重试、旧版本清理。下载地址只从编译进去的 `codex.json` 来。
- 打包一个本地版（`pnpm --filter @sololab/desktop build:local`），请用户真机走一遍：第一次下载、登录、开项目、改文件、跑命令（看 PATH 里的 `node` / `pnpm` 找不找得到）、审批、打断、diff、退出 App 后进程有没有清干净。
- 文档：`p2.5.md` 状态改完；CLAUDE.md 补常用命令；`architecture.html` 升一版，并同步分享网页（做法见 CLAUDE.md）。
