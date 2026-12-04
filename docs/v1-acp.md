# V1-ACP 执行文档：Coding 迁移到标准 ACP 协议

2026-12-04 开始

方向和范围见 `docs/plan.md`（v1.18）。这份文档是 Coding 模块从 Codex 迁移到标准 ACP 协议的新方案执行文档，边做边更新：做完一步改状态，踩了坑记下来。

> **跟旧文档的边界**：`docs/v1.md` 记录的是第一阶段（Codex 阶段），里面已经做完的 Electron 壳、默认样式、深色配色、窗口毛玻璃、终端、内置浏览器、文件树、Diff、右侧笔记面板、本机打包全部保留，不再重复做。本文档只管**把 Coding 的底层引擎换成标准 ACP 协议**并跑通日常使用。

---

## 一、为什么换，以及换完长什么样

原来 Coding 绑定了 OpenAI 的 `codex app-server` 私有协议。Hugo 停掉 Codex 订阅后，整个 Coding 模块直接作废。

现在 Hugo 订阅的是 **Google AI Ultra**，主力用 **Antigravity**。为了避免以后每次换订阅都要重写 Coding，这一次不再绑任何一家的私有协议，改成接入 **ACP（Agent Client Protocol，编辑器和编码 agent 之间的标准通信协议，走 stdio 上的 JSON-RPC 2.0）**。

换完之后：

- **默认接 `agy acp`**：调用本机已登录的官方 Antigravity CLI，直接用你的 Google AI Ultra 订阅额度和模型。
- **随时可切其他 ACP Agent**：以后如果想用回 ChatGPT 订阅（`codex-acp`）、Claude 订阅（`claude-code-acp`）或按量 API Key（`gemini --acp` 等），只要在设置里切一下后端命令和参数，前端工作台不用改。
- **合规红线不碰**：SoloLab 只用子进程拉起本机未经修改的官方 CLI，绝不提取或转发 OAuth token，不做通用模型反代，也不把订阅额度混给笔记 AI 用（笔记 AI 继续走独立 API Key）。

**验收**：连续两周用迁到 ACP 后的 SoloLab 开发项目本身（默认走 `agy acp`），期间不需要切回其他编码客户端；右侧终端、浏览器、文件、Diff、笔记面板和 `sololab_notes` MCP 全部正常。

---

## 二、本机环境基线（2026-12-04 已确认）

- 本机已安装并登录 Antigravity CLI：`/Users/hugo/.local/bin/agy`，版本 `1.5.23`。
- `agy acp --help` 确认内置了标准 ACP stdio 服务（`--stdio` 为默认传输），同时提供 `--sandbox`、`--login`、`--add-dir`、`--process-per-session` 等参数。
- **注意 PATH**：`/Users/hugo/.local/bin` 不一定在非登录 shell 的默认 `PATH` 里，Electron 打包版靠 `apps/desktop/src/main/shell-path.ts` 读登录 shell 的 PATH，主进程查找 `agy` 时也要把 `~/.local/bin` 当成兜底路径之一。

---

## 三、现有代码盘点：留什么、换什么、先放什么

| 部分 | 处理 | 说明 |
| --- | --- | --- |
| Electron 窗口壳、安全边界、`app://` 协议、打包流程 | **保留** | 不动 |
| 终端（`terminal.ts`）、内置浏览器（`browser.ts`）、文件操作（`files.ts`）、附件解析（`attachments.ts`） | **保留** | 全部跟 Codex 无关 |
| 右侧面板（文件树、CodeMirror 编辑器、Diff、终端、内置浏览器、右侧笔记面板） | **保留** | 只需把「控制台报错发给输入框」「新建/切换项目」的接线改到新引擎 |
| 笔记中心（`notes-store.ts`）、笔记 MCP（`notes-mcp.ts`）、笔记 AI | **保留** | `sololab_notes` 本机 MCP 照常提供，改成在 ACP 会话里挂载 |
| `packages/codex-protocol` | **替换** | 新建 `packages/agent-protocol`（基于 `@agentclientprotocol/sdk`），迁移完后删掉旧包 |
| 主进程 `codex-runtime.ts` / `codex-bridge.ts` / `codex-center.ts` | **替换** | 改为 `agent-bridge.ts` / `agent-center.ts`（管理 ACP 子进程、握手、流式转发、审批挂起、崩溃重启） |
| 前端 `use-codex.tsx` / `thread-reducer.ts` / `coding-main.tsx` / `codex-projects.tsx` / `coding-approval.tsx` | **重构适配** | 对接 ACP 事件流（`session/update`）和权限审批（`session/request_permission`） |
| Codex 专属登录面板（`codex-login-panel.tsx`）、额度条（`rate-limit-badge.tsx`） | **简化替换** | 改为检测本机 CLI 是否可用与登录状态；未登录时提示用户用 `agy acp --login` 或在终端登录 |
| Codex 插件页（`coding-plugins-page.tsx`，读写 `~/.codex/`） | **第一阶段先下线** | 不同 ACP Agent 的配置路径和插件机制完全不同，先不在迁移阶段阻塞主链路，稳定后再决定是否做通用查看页 |

---

## 四、技术选择

- **协议 SDK**：`@agentclientprotocol/sdk`（官方 TypeScript SDK，选发布满两周的版本 `2.8.0`，发布于 2026-11-18，用 `pnpm add --save-exact` 写死版本号）。
- **进程架构**：沿用原来「主进程统一管中心，界面经 IPC 当第一个使用方」的结构：
  - 主进程 `AgentCenter` 负责拉起 `agy acp`（或其他配置的 ACP 命令）、维护连接与会话发起方（`user` / 以后的 `agent`）、暂存待审批的 `session/request_permission` 请求（界面刷新不丢）。
  - 界面层通过 `window.sololab.agent` 订阅批量合并后的事件（复用 `EventBatcher`）。
- **会话与项目列表**：Spike 已验证 `agy acp` 原生支持 `session/list`、`session/load`、`session/resume`、`session/fork`、`session/close`，重启后 `session/load` 会通过 `session/update` 完整重放历史。因此**不需要自己建数据库存对话正文**，只要在本地轻存「用户添加过的项目目录列表」和「会话发起方（`thread-origins.json`）」即可。

---

## 五、施工顺序

每块做完都要跑 `pnpm lint`、`pnpm typecheck`、`pnpm test`，并在 Electron 窗口里实际看一遍再进下一块。

| 块 | 内容 | 做完的标志 | 状态 |
| --- | --- | --- | --- |
| 0 | 存档 + `agy acp` 协议 Spike 摸底 | 当前 Codex 版代码打好 git tag（`archive/v1-codex`）；最小 Node 脚本连上本机 `agy acp`，实测 `initialize`、`session/new`、`session/prompt`、`session/update`、`session/request_permission`、会话恢复和挂载 HTTP MCP，把真实报文和限制记进本文档 | ✅ 完成（2026-12-04） |
| 1 | 协议包与主进程 `AgentCenter` | 新建 `packages/agent-protocol`；主进程实现 `AgentBridge` + `AgentCenter` + 本地会话索引（按 Spike 结论定）；配有 fake ACP server 的单元测试全绿 | ✅ 完成（2026-12-04） |
| 2 | IPC 与预加载接口切换 | `apps/desktop/src/shared/api.ts`、`preload/index.ts`、`main/index.ts` 接上 `agent` 命名空间，保持严格 `sender`/`mainFrame`/`isAppUrl` 校验 | ✅ 完成（2026-12-04） |
| 3 | 前端 Coding 工作台接入 ACP | 项目与会话列表、流式对话时间线、工具调用展示、审批卡片、打断/停止、附件发送在 Electron 窗口里跑通 | ✅ 完成（2026-12-04） |
| 4 | 打通右侧面板联动与笔记 MCP | 内置浏览器报错一键填进输入框可用；在 Coding 对话里让 `agy acp` 读写 SoloLab 笔记（经 `sololab_notes` MCP）正常；文件树/Diff/终端照常 | ✅ 完成（2026-12-04） |
| 5 | 多 Agent 设置 + 清理 Codex 遗留 | 设置页支持查看/切换 ACP Agent（默认 `agy acp`，可配置其他 ACP 命令如 `codex-acp` / `claude-code-acp`）；删掉 `packages/codex-protocol` 和不再使用的 Codex 代码与测试；全量检查与本机打包通过 | ✅ 完成（2026-12-04） |
| 6 | 自用与打磨 | 连续两周在日常开发里使用，达到验收标准 | 未开始 |

---

## 六、第 0 块（Spike）实测结论（2026-12-04）

已打好存档 tag `archive/v1-codex`（指向 `68dbd99`），并用最小 Node 脚本直连 `/Users/hugo/.local/bin/agy acp`（`1.5.23`）跑通了全部 6 项验证，协议支持度非常完整：

1. **握手与能力声明**：
   - `protocolVersion: 1`，`agentInfo: { name: "Antigravity ACP Server", version: "1.5.23" }`。
   - `agentCapabilities`：`loadSession: true`，`promptCapabilities: { image: true, audio: false, embeddedContext: true }`，`sessionCapabilities` 全套支持 `list / load / resume / fork / close / additionalDirectories`。
   - `session/new` / `session/load` 的 `_meta.antigravity.tier` 会返回当前订阅档位（实测为 `{ name: "Google AI Ultra", id: "g1-ultra-lite-tier" }`）。
2. **模型、思考等级、模式切换**：
   - `session/new` 直接返回标准 `configOptions` 三组下拉项：`model`（含 Gemini 4 Neon/Carbon/Hydrogen、Orchestrator、Claude Opus 5.5 / Sonnet 5.5）、`thought_level`（`low / medium / high / xhigh`）、`mode`（`default / accept-edits / auto / plan`），跟 Coding 输入框现有的模型/思考/模式选择器完全对齐。
   - `authMethods` 返回 `oauth-personal`、`oauth-business`、`gemini-api-key`、`agent-platform`。
3. **流式事件格式**：
   - `session/update` 覆盖完整：`available_commands_update`（斜杠命令与 Skill）、`usage_update`（`used` / `size` 上下文进度条）、`session_info_update`（自动标题）、`agent_thought_chunk`（思考流）、`tool_call` / `tool_call_update`（工具调用状态与参数）、`agent_message_chunk`（正文流）。
   - `session/prompt` 返回 `{ stopReason: "end_turn", usage: { inputTokens, outputTokens, cachedReadTokens, cachedWriteTokens, thoughtTokens, totalTokens } }`。
4. **权限审批**：
   - `default` 模式下，执行命令（`run_command`）和调用 MCP 工具都会发 `session/request_permission`，带 `toolCall`（含 `name`、`kind`、`title`、`rawInput`）和 `options`（`allow_once` / `reject_once`）。
   - 回复 `{ outcome: { outcome: "selected", optionId } }` 后立刻继续执行。
5. **会话持久化与列表**：
   - `session/list` 按 `cwd` 直接返回 `{ sessions: [{ sessionId, cwd, title, updatedAt }] }`。
   - 杀掉进程重启 `agy acp` 后，调用 `session/load` 成功恢复会话，并通过 `session/update` 重放 `user_message_chunk`、`agent_thought_chunk`、`tool_call`、`agent_message_chunk`。
6. **挂载本机 HTTP MCP**：
   - 在 `session/new` 传入 `mcpServers: [{ name: "sololab_notes", type: "http", url: "http://127.0.0.1:<port>/mcp", headers: [] }]`（并给子进程设 `NO_PROXY=127.0.0.1,localhost,::1`），`agy acp` 立刻连上并完成 `initialize → notifications/initialized → tools/list → tools/call`，工具名为 `mcp_<server>_<tool>`。
   - **已实测确认（第 4 块）**：真 `/Users/hugo/.local/bin/agy acp` 连接真 `NotesMcp`（`StreamableHTTPServerTransport`）时，`server/discover` 返回标准 JSON-RPC `-32601`，`.well-known/oauth-protected-resource` 返回 `404`，均不阻断握手，随后正常完成 `initialize → tools/list → tools/call (mcp_sololab_notes_notes_list)` 并经 `session/request_permission` 审批读出真实笔记。

---

## 七、踩坑记录

1. **`@agentclientprotocol/sdk@2.8.0` 的 `ClientApp` 会严格用 Zod 校验每条 `session/update`**：即使没有使用 `ActiveSession`，SDK 内置的 `SessionUpdateRouter` 也会对所有 `session/update` 跑 `zSessionNotification.parse`。一旦本机 CLI（例如新版本 `agy acp`）发来扩展更新类型，整条通知就会报 `-32602` 被吞掉。解法：在 `packages/agent-protocol` 的 `AcpClient` 中用 `TransformStream` 在进 `ClientApp` 之前先截获 `session/update` 做轻量结构校验并按到达顺序分发，既保留了 SDK 的请求/审批/取消机制，又做到前向兼容。
2. **右侧面板原来通过 Codex RPC 访问本地文件与只读 Git**：文件树、代码编辑器、Diff、内置浏览器读取 `.claude/launch.json`、会话栏 git 分支和图片预览此前调的是 Codex 的 `fs/*`、`fuzzyFileSearch`、`command/exec`。标准 ACP 服务端不提供这些 IDE 侧 RPC，因此在第 2 块统一补进主进程 `window.sololab.files`（带只读 git 白名单和文件大小上限），让右侧面板彻底脱离 Codex。
3. **ACP `session/prompt` 整轮结束才返回，不能在输入框 `send()` 里 `await`**：跟 Codex `turn/start` 立刻返回不同，ACP `session/prompt` 会一直挂起到 `end_turn` / `cancelled`。解法：发送时只在草稿首条消息建会话（`newSession`）期间锁输入框，拿到 `sessionId` 后同步写入乐观用户消息并在后台执行 `prompt` 与顺序 `drain` 队列，输入框立即清空并可在回复中正常排队。
