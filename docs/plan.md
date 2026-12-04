# SoloLab 总计划

版本 **v2.2** · 2026-12-04

这份文档只管大方向：目标和原则、整体结构、做什么不做什么、版本路线图。具体怎么做写在每个版本的执行文档里（`docs/v2.0-acp.md` ……）。

v1.0 – v1.18 的历史计划与早期执行记录已统一归档到 `docs/archive/`（见 `docs/archive/README.md`）。

---

## 更新记录

### v2.2（2026-12-04，全局个人记忆中心 + sololab_memory MCP）

- **全局个人记忆中心（SQLite）**：在主进程新增独立的本地记忆数据库（`userData/memories/memories.db`），跨项目、跨对话、跨所有已启用的 ACP Agent 共享用户的个人习惯、沟通风格与技术偏好。
- **双层交付机制**：常驻记忆会在新建/首轮对话时自动注入 Agent 上下文（优先走 ACP `systemPrompt`，不支持时走末尾隐式文本块并在时间线剥离展示）；同时向所有 ACP 会话挂载本机 `sololab_memory` HTTP MCP（提供 `remember`、`recall`、`forget` 三个工具），用于对话中随时沉淀新习惯与按需检索历史细节。
- **免弹窗自动放行**：`AgentCenter` 自动放行 `sololab_memory` 的 MCP 工具调用权限请求，不打断正常编码对话；「偏好设置 → 个人 → 记忆」支持随时开关、搜索、手动增删改、切换常驻与清空。

### v2.1（2026-12-04，Coding 多 Agent 聚合工作台 + Grok Build 接入）

- **Coding 工作台升级为多 ACP Agent 聚合架构**：不再限制全局同时只能连一个 ACP Agent。主进程 `AgentCenter` 升级为多连接池，支持同时启用多个本机官方 CLI（如 Antigravity CLI 与 Grok Build），汇总所有已启用 Agent 的项目会话到同一个侧栏列表，按会话归属自动路由 RPC 与权限审批。
- **内置 Grok Build（`grok agent stdio`）ACP 预设**：直接复用本机官方 `grok` CLI 与 X / SuperGrok 订阅登录态，严守不碰 OAuth token 的合规红线。
- **输入框独立 Agent + 模型联动选择**：在任意项目新建聊天时，输入框底部在模型选择器左侧提供独立的 Agent 切换按钮，先选 Agent（Antigravity CLI / Grok Build），右侧模型列表只展示当前 Agent 的模型与思考强度，无需去设置页全局切换。

### v2.0（2026-12-04，大版本更新）

- **Coding 全面升级为标准 ACP 架构**：彻底移除绑定 OpenAI Codex 的私有 `app-server` 协议（`packages/codex-protocol` 及前后端遗留），改用标准 **ACP（Agent Client Protocol，编辑器和编码 agent 之间的通用通信协议）**。
- **支持多 Agent 自由切换，不再被单一订阅绑死**：默认接入本机官方 **Antigravity CLI（`agy acp`）**，直接走 Hugo 的 Google AI Ultra 订阅额度和模型；设置页预置 `codex-acp`（ChatGPT 订阅）、`claude-code-acp`（Claude 订阅）、`gemini --acp`（API Key）和自定义 ACP 命令，随时可切。
- **右侧工作台彻底脱离外部 Agent 协议**：文件树、代码编辑器、Diff、内置浏览器、会话 Git 状态与图片预览全部改走 Electron 主进程原生能力（本地文件/监听/模糊搜索/只读 Git 白名单），不依赖任何具体 Agent。
- **运行时与合规边界确立**：不再由 SoloLab 下载锁死某家二进制文件，一律调用用户本机安装的官方未修改 CLI；严守不提取 OAuth token、不做通用模型反代、不与笔记 AI 混用订阅额度的红线。
- **文档大整理**：所有 v1.x 历史方案（`plan-v1.md`、`v1-codex.md`、`v1-notes.md`、`新思路/`、`旧版方案/`）统一收进 `docs/archive/`，从 v2.0 重新起跑。

> v1.0 – v1.18 的历次更新记录见 `docs/archive/plan-v1.md`。

---

## 一、目标与原则

**目标**：一个数据归自己的个人工作台，一个模块一个模块地替代现在花钱订阅的工具（AI 编码客户端、Notion、聊天类 AI、日历待办、邮箱客户端……）。

**推进原则**：

- **一个版本只做好一件事**：做到真的进了日常使用，再开下一条大线。
- **不被单一模型厂商绑死**：Coding 走标准 ACP 协议，笔记 AI 走用户自己的模型 API，随时可换订阅或服务商。
- **数据归自己，随时能带走**：笔记存在本地 SQLite，随时能导出 Markdown / PDF / HTML / Word，靠 Mac 的时间机器备份。
- **宁可少做，也要收尾**：做不完的功能挪到下一版，不挂在半空。
- **小步验证**：每一步都自己看得懂、验得过、独立提交，步子小才把控得住。
- **能用默认就用默认**：样式沿用 Tailwind 默认值和 shadcn/ui 原版组件，深色配色按 Hugo 确认值集中定义，不另造设计系统负担。

---

## 二、当前整体结构（v2.0）

v2.0 是一个纯本地的 Mac 应用（Electron），不部署 SoloLab 自己的云端后端：

```text
Mac 应用（Electron，apps/desktop）
├─ 主进程（Node）
│   ├─ Agent 中心（ACP，packages/agent-protocol）：拉起并管理用户选定的本机 ACP Agent（默认 agy acp），统一管握手、流式事件、权限审批与崩溃重启
│   ├─ 工作区文件与只读 Git（workspace-files）：本地目录读写、文件监听、模糊搜索、只读 Git 白名单
│   ├─ 笔记中心（SQLite + 本机 HTTP MCP 服务 sololab_notes）：页面套页面、废纸篓、双向链接、全文搜索、多格式导出
│   ├─ 记忆中心（SQLite + 本机 HTTP MCP 服务 sololab_memory）：跨项目与跨 Agent 的个人习惯与偏好记忆
│   ├─ 笔记 AI（Vercel AI SDK）：直连用户配置的独立模型 API Key，密钥存 macOS 钥匙串，与 Coding 订阅隔离
│   ├─ 终端（node-pty）
│   ├─ 内置浏览器（WebContentsView，独立登录分区 persist:browser）
│   └─ 本地设置与项目列表
├─ 预加载脚本：严格白名单接口（window.sololab），主进程逐条校验 sender / mainFrame / URL
└─ 界面（React，apps/web）：Coding 工作台、独立笔记页、设置弹窗
```

### Coding 模块的三条核心方向（v2.0）

1. **标准 ACP 协议 + 多 Agent 切换**：默认走本机 `agy acp`（Google AI Ultra 订阅），也可在「设置 → Coding → ACP Agent」随时切到 `codex-acp`、`claude-code-acp`、`gemini --acp` 或自定义 ACP 命令。登录态和额度完全交给官方 CLI 自己管，SoloLab 绝不碰 OAuth token。
2. **完整一体化工作台**：左侧项目与会话树，中间流式对话与权限审批，右侧终端、内置浏览器（控制台报错一键填进输入框）、文件树与代码编辑器、Diff、笔记面板（搭配本机 `sololab_notes` MCP 读写笔记）无缝联动。
3. **给后续 Personal agent 留好位置**：主进程「Agent 中心」统一管进程与会话，每个会话记录发起方（人 / 以后的 agent），权限审批永远交给人。

### 笔记模块现状（承接 v1 成果，v2.0 稳定运行）

- 独立笔记入口 + Coding 右侧笔记面板共用同一个本地 SQLite 数据库（页面套页面、手动排序、Emoji 图标、30 天废纸篓、双向链接、搜索、字数底栏、导出 Markdown/PDF/HTML/Word）。
- 编辑器采用 BlockNote 块编辑器 + 官方编辑器 AI 插件（独立 API Key，通过 Vercel AI SDK 直连，不依赖 Coding 订阅）。
- 本机 HTTP MCP 服务 `sololab_notes` 自动挂载到 ACP 会话，让编码 Agent 按块安全读写笔记。

---

## 三、版本路线图

v3.0 以后只写方向，开工前再写详细设计，顺序可以按日常痛点调整。

| 版本 | 定位 | 范围 | 怎样算进了日常使用 | 能替代的工具 |
| --- | --- | --- | --- | --- |
| **v1.x**（已归档） | 起步版 | Electron 壳、Codex Coding 工作台、本地 BlockNote 笔记与笔记 AI（记录在 `docs/archive/`） | 笔记已进入日常使用；Coding 因停掉 Codex 订阅升级到 v2.0 | Notion（Mac 端） |
| **v2.0**（当前） | **ACP 架构大升级** | Coding 彻底摆脱 Codex 绑定，迁到标准 ACP 协议（默认 `agy acp`，支持多 Agent 切换）；右侧面板全部改走主进程原生能力；挂载 `sololab_notes` MCP；完整清理旧代码（见 `docs/v2.0-acp.md`） | 连续两周用 SoloLab（`agy acp`）开发项目本身，期间不切回其他编码客户端；笔记与 MCP 协作稳定 | 其他 AI 编码客户端、Notion（Mac 端） |
| **v3.0** | Personal agent + 多端同步 | 云端后端、Personal agent 对话与多模型、写操作先确认、调用 Coding Agent、笔记多端同步与手机端阅读/记录 | 每天的问答、任务沟通和跨设备看笔记都在这里完成 | 聊天类 AI、Notion（多端） |
| **v4.0** | 日历与待办 | 跟 iCloud 日历双向同步、自己的待办 | 两周没回到其他日历和待办应用 | 日历、待办工具 |
| **v5.0** | 外部服务 | 接远程 MCP（如 Google 套件等） | agent 能稳定完成跨服务任务 | 无 |
| **v6.0** | 邮箱 | 先做 agent 读信和起草，再做完整收发界面 | 主邮箱的日常处理都在这里完成 | 邮箱客户端 |

---

## 四、待定问题

- [ ] v3.0 的云端后端选型：Cloudflare 生态还是独立 VPS + Postgres。
- [ ] 手机端形态：原生 SwiftUI 还是轻网页端。
- [ ] Personal agent 远程调本机 Coding Agent 时，Mac 不在线怎么排队或降级。
- [ ] 不同 ACP Agent 的扩展/Skill/MCP 配置差异大，后续是否需要一个轻量的只读查看页。

---

## 五、决策记录（v2.0 起）

> v1.0 – v1.17 的历史决策记录已保留在 `docs/archive/plan-v1.md`。

| 主题 | 决定 | 版本 |
| --- | --- | --- |
| 定位为 v2.0 大版本并整理文档 | 把 v1.0–v1.18 的所有历史计划、旧版方案、早期草稿和 v1 执行文档统一归档到 `docs/archive/`；本次 ACP 架构迁移定位为大版本 `v2.0`，从头保持 `docs/` 清爽 | v2.0 |
| Coding 引擎改用标准 ACP | 放弃 Codex 专有 `app-server` 协议，改用标准 ACP（`@agentclientprotocol/sdk`），默认接本机 `agy acp`（Google AI Ultra 订阅），设置页支持切到 `codex-acp`、`claude-code-acp`、`gemini --acp` 与自定义命令。理由：停掉某家订阅后工作台不再作废 | v2.0 |
| Agent 运行时策略 | 不再由 SoloLab 下载锁死某家二进制文件，改为调用用户本机安装的官方未修改 CLI（由 `loadShellPath()` 与 `~/.local/bin` 兜底查找）。理由：多 Agent 场景下由用户维护官方 CLI 更稳、也符合各家服务条款 | v2.0 |
| 订阅合规红线 | 严守官方条款（如 Google Antigravity 2026-12-01 更新的 Clause 6）：只拉起未修改官方 CLI 的 ACP 接口，绝不提取/转发 OAuth token，不做通用模型反代，不拼车，也不把订阅额度混给笔记 AI（笔记 AI 保持独立 API Key） | v2.0 |
| 右侧面板脱离 Agent 协议 | 文件树、编辑器、Diff、内置浏览器、会话 Git 状态与图片预览全部改由 Electron 主进程原生 IPC（`window.sololab.files`，带文件大小上限与只读 Git 白名单）提供，不再依赖任何 Agent 的私有 RPC | v2.0 |
| 清理 Codex 专属功能 | 彻底删除 `packages/codex-protocol`、ChatGPT 登录面板、Codex 额度条和读写 `~/.codex/` 的插件管理页，登录改为检测本机 CLI 并给出官方登录命令引导；插件页待多 Agent 使用稳定后再按需决定 | v2.0 |
| 多 ACP Agent 聚合与独立 Agent/模型选择 | `AgentCenter` 从单实例升级为按 `presetId` 管理的多连接池，设置页支持同时启用多个官方 CLI（新增内置 `grok` 预设 `grok agent stdio`）；侧栏汇总展示所有已启用 Agent 的纯标题会话列表，新建聊天时在输入框模型选择器左侧先选 Agent，右侧只展示对应 Agent 的模型列表。理由：同一项目下可随时混用 Antigravity 和 Grok，同时保持模型列表清爽 | v2.1 |
| 权限模式按各 CLI 原样展示 | 不强行做跨 Agent 的统一权限翻译层，直接按当前 Agent 官方 CLI 提供的原生模式名展示（如 Antigravity 的 `Default / Accept Edits / Auto / Plan`、Grok 的 `default / always-approve / plan / ask`），每项附一行以内的简短中文注释；运行中敏感操作仍通过 ACP 标准审批卡统一交给人确认。理由：最诚实、零语义失真，新接 CLI 无需额外适配 | v2.1 |
| 全局个人记忆中心与双层交付 | 使用独立本地 SQLite 数据库存全局个人记忆，不与长文笔记混用；采用「常驻记忆自动注入会话 + 本机 `sololab_memory` HTTP MCP（`remember` / `recall` / `forget`）」双层交付，只管跨项目与跨 Agent 通用的个人偏好，单项目规范仍交给 `CLAUDE.md` / `AGENTS.md`。理由：保证所有 Agent 第一句话就懂用户习惯，同时避免占用过多上下文并留给 v3.0 Personal Agent 直接复用 | v2.2 |
| `sololab_memory` 工具免弹窗自动放行 | `AgentCenter` 在收到 `sololab_memory` 的 `remember` / `recall` / `forget` 权限请求时自动批准放行，不弹审批卡；同时在「偏好设置 → 个人 → 记忆」提供完整的查看、编辑、切换常驻与清空能力。理由：记忆读写属于低风险偏好沉淀，免打断才能让 Agent 自然地边聊边记 | v2.2 |
