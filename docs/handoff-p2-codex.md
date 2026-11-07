# 交接：P2 施工计划书（给 Codex）

> 给 Codex 的交接文档。做的是 `docs/p2.md` 里的 P2：上下文压缩、长期记忆、Skill、远程 MCP OAuth、Mac 本地 MCP 桥。
> 开工前按顺序读：`AGENTS.md`（项目规矩，就是 `CLAUDE.md`）→ `docs/architecture.html` 第 4、5、7、8、12、13 节 → `docs/p2.md` 全文 → `docs/p1.md` 第七、十二、十三节（工具循环和 MCP 是怎么写的）。

---

## 一、你要干什么

按 `docs/p2.md` 第三节的功能块顺序，一块一块做完。**做法以 `p2.md` 为准**，这份文档只讲：从哪下手、每块改哪些文件、按什么顺序提交、什么时候停下来问人。

一句话：一块做完、测完、文档写完、提交，再开下一块。不要几块一起铺开。

---

## 二、开工前必须知道的

### 先停下来问的事

遇到下面这些情况，**停下来问用户，不要自己拍板**：

1. `p2.md` 第十三节的 D1～D7 已经定了（2026-11-07），照着做。D7 的结果是第 6 块挪出 P2，P2 全部在 Workers 免费套餐上做。施工中碰到新的、会影响架构方向的决定，先问。
2. 想改 `p2.md` 里写好的做法（比如换存储方式、换工具名、改授权规则）。执行文档不能偷偷改架构方向；真要改，先说清楚为什么，等用户同意。
3. 要升套餐、开付费功能、建线上资源（Vectorize 索引、R2 桶、Containers）、部署 staging。
4. 要装发布不满两周的依赖，或者要升 TypeScript 到 7。
5. 测试一直过不了、改了三轮还不行。把现象和你试过的办法写下来，别硬改测试让它过。

### 本地环境

- **用户自己在后台开着 `pnpm dev:desktop`**。你改代码靠热更新，**别再起 `pnpm dev`、`pnpm dev:desktop`、Storybook**，端口会撞。要重启服务或者跑 `pnpm smoke`，先跟用户说。
- 卡住时清理残留进程的命令在 `CLAUDE.md` 里，但只在用户同意后用（会把用户开着的服务也杀掉）。
- 改了 `wrangler.jsonc`：顶层和 `env.staging` 两处都改，然后在 `apps/server` 下跑 `pnpm types`。
- 改了 `packages/protocol`：在该目录下跑 `pnpm schema`，生成的 JSON Schema 一起提交。
- 改了 `apps/server/src/auth.ts`：跑 `pnpm auth:migration`。

### 代码规矩（`CLAUDE.md` 里都有，这里挑最容易踩的）

- 相对路径 import 带 `.ts` 后缀。
- 新依赖：发布满两周的版本，`pnpm add --save-exact`。Rust 依赖在 `Cargo.toml` 里写 `=x.y.z`。
- 要用户数据的接口挂 `withAuth, requireSession`，用 `c.var.session.user.id` 认人。
- 机密只存密文（`src/crypto/envelope.ts`），任何接口不返回明文。
- DO 里调模型这类耗时的事不要在 `onMessage` 里 await，放后台，用 `keepAliveWhile` 包住。压缩、嵌入都算。
- 样式只用 token 生成的 class，不写 `dark:`，新组件写 `*.stories.tsx`。`components/ui/` 当上游代码，别乱改。
- 本地调试用的接口放 `/api/dev/*`，挂 `localOnly`。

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

动了 Rust 再在 `apps/desktop/src-tauri` 下跑 `cargo test` 和 `cargo clippy`。三个都过了才提交。

### 提交

- 分支：在 `feat/p2-implementation` 上做（已经建好）。每块至少一个 commit，大块可以拆几个。
- commit message 用中文，格式跟历史一致：`feat ✨️: …`、`fix 🐛: …`、`docs 📝: …`、`refactor 🧬️: …`。
- 不要 push、不要开 PR、不要部署，除非用户说了。

---

## 三、每一块的施工清单

下面每块列出：要改的文件（大概）、施工顺序、做完的标志。细节都在 `p2.md` 对应小节。

### 第 0 块：技术验证（`p2.md` 第五节）

**已完成（2026-11-07）。** 结论整理在 `p2.md` 第五节「结论」，末尾的「对后面几块的要求」是开工前要看的。下面是当时的施工说明，留作记录。

不进主代码。验证脚本放 `apps/server/scripts/spikes/`（做完可以删，结论留在文档里）。

1. V1：查 wrangler 文档 + 实际试 `wrangler dev` 下的 Vectorize 绑定。
2. V2：需要 Workers AI 账号调用，**先问用户**能不能用用户的 Cloudflare 账号跑。准备 20 条中文记忆、10 个问法，记录前 3 条命中率。
3. V3：读 `node_modules/@ai-sdk/mcp` 的类型定义和更新日志，看有没有 OAuth 支持、支持到什么程度。
4. V4：读 `@cloudflare/sandbox` 文档，确认套餐、本地是否要 Docker、能否关网络。**不要自己部署容器**，部署前问用户。

产出：把四个结论写进 `p2.md` 第五节「结论」，一个 commit：`docs 📝: P2 技术验证结论`。然后停下来，等用户看完结论再开第 1 块（尤其是 V4 决定第 6 块做不做）。

### 第 1 块：上下文压缩（`p2.md` 第六节）

改的地方：

- 新建 `apps/server/src/chat/budget-context.ts`（名字可以自己定）：token 估算、预算切分、拼"摘要 + 原文"。纯函数。
- 新建 `apps/server/src/chat/summary-store.ts`：`session_summaries` 表。建表写法照 `chat/store.ts`（`CREATE TABLE IF NOT EXISTS` + 按需 `ALTER`）。
- 新建 `apps/server/src/chat/compact.ts`：调模型生成摘要，走 `createUsageMeter`。
- 改 `apps/server/src/agents/agent-do.ts`：`generate()` 里把 `store.recent(CONTEXT_LIMIT)` 换成按预算取；一轮结束后在后台检查要不要压。
- `chat/context.ts` 的 `buildContext` 加一个可选的摘要参数。
- 测试：`apps/server/test/context-budget.test.ts`、`compact.test.ts`。

顺序：纯函数 + 测试 → 摘要表 → 压缩调用（假模型测试）→ 接进 `agent-do.ts` → 在内置浏览器打开 `http://localhost:5173/`，用长对话检查效果。

做完的标志：`p2.md` 第三节表格里第 1 块的那句话。

### 第 2 块：长期记忆（`p2.md` 第七节）

改的地方：

- `wrangler.jsonc`：加 `ai` 绑定和 `vectorize` 绑定（两处）。本地怎么配看 V1 结论。跑 `pnpm types`。
- 新建 `apps/server/src/memory/`：`store.ts`（`memories` 表）、`index.ts`（`MemoryIndex` 接口 + Vectorize 版 + FTS5 版 + 内存版）、`tools.ts`（`remember` / `recall` / `forget`）。
- 改 `apps/server/src/tools/index.ts`：主 agent 和工作 agent 都挂上三个记忆工具。系统提示词里加一句什么时候该 recall。
- 改 `agent-do.ts`：Alarm 里补写失败的向量（有重试上限）；删 agent 时清记忆。
- 账号是免费套餐，Vectorize 额度小。写满或查询报错时按 `p2.md` 第七节「一致性」兜底：原文照存，`recall` 退回 FTS5。要有测试。
- 记忆的 HTTP 接口：`apps/server/src/index.ts` 加路由，经 UserDO / AgentDO 的 RPC 取数据。格式写进 `packages/protocol/src/memory.ts`（新文件），在 `index.ts` 导出，跑 `pnpm schema`。
- 网页：编辑 agent 页加「记忆」栏，`apps/web/src/pages/settings/agent-edit-page.tsx`；列表组件放 `apps/web/src/components/`，配 story。
- 工具调用卡片的中文名：`apps/web/src/lib/tool-labels.ts` 加三个工具。
- 测试：`memory-store.test.ts`、`memory-index.test.ts`、`memory-tools.test.ts`。重点测隔离和删除。

线上 Vectorize 索引**由用户来建**（或者用户同意后你给出命令让用户跑），别自己建。

### 第 3 块：Prompt 型 Skill（`p2.md` 第八节）

改的地方：

- 新建 `apps/server/src/skills/`：`parse.ts`（解析 `SKILL.md`，YAML 头只认 `name`、`description`，不引入 YAML 库的话手写一个最小解析，引入的话照依赖规矩）、`store.ts`（`skills` 表，跑在 UserDO，照 `mcp/store.ts` 的结构写，权限用 `capability_grants` 的 `kind = 'skill'`）、`tools.ts`（`load_skill`）。
- `McpStore` 里删 agent 清权限的逻辑，要确认对 `kind = 'skill'` 也生效。最好把「清权限」抽成跟 kind 无关的一个函数。
- 改 `agent-do.ts` 的 `generate()`：向 UserDO 要这个 agent 能用的 Skill 目录，拼进系统提示词，挂上 `load_skill`。
- 协议：`packages/protocol/src/skills.ts`（新），跑 `pnpm schema`。
- 接口：`/api/skills` 的增删改查、启停；agent 的权限接口加 skill。
- 网页：`apps/web/src/pages/settings/customize-page.tsx` 把 Skill 占位换成真列表；新建 / 编辑弹窗；导入 `.md`（Mac 端用 Tauri 的文件选择对话框插件，**装插件前确认版本满两周**，并在 `capabilities/default.json` 里只开需要的权限）。编辑 agent 页加 Skill 勾选。
- 带脚本的 Skill：P2 不执行脚本。正文提到 `scripts/` 时，保存时给提示，`load_skill` 返回正文前加一句说明，做法见 `p2.md` 第八节「界面」。
- 测试：`skill-parse.test.ts`、`skill-store.test.ts`。

### 第 4 块：远程 MCP OAuth（`p2.md` 第九节）

改的地方：

- 协议：`packages/protocol/src/mcp.ts` 的 `McpAuth` 加 `oauth`，`McpView` 加授权状态。想想旧客户端会不会解析失败，会的话就升协议版本（见 `p2.md` 第四节）。
- D1 迁移：`apps/server/migrations/0002_mcp_oauth_states.sql`，然后本地 `pnpm db:migrate`（这个只动本地 D1，可以跑）。
- 新建 `apps/server/src/mcp/oauth.ts`：元数据发现、动态注册、PKCE、换 token、续期。V3 结论说 `@ai-sdk/mcp` 有现成的就用它的，没有就自己写。
- 改 `apps/server/src/mcp/client.ts` / `runtime.ts`：OAuth 连接调用前拿有效 token，401 时续一次。
- 改 `apps/server/src/client-origin.ts`：放行 `/api/mcp/oauth/callback`，**只放行这一个路径**，加测试证明别的路径照样被拦。
- 改 `apps/server/src/index.ts`：`/oauth/start` 和 `/oauth/callback` 两个路由。回调页面是一段很简单的 HTML，不引用任何外部资源。
- Mac 端：打开系统浏览器用 Tauri 的 opener 插件（同样先确认版本），本地浏览器开发时用 `window.open` 兜底。
- 测试：`mcp-oauth.test.ts`（PKCE、state 生成 / 过期 / 只能用一次）、`client-origin.test.ts` 补用例；`scripts/mcp-fixture.ts` 旁边加一个带假授权服务器的 fixture。

### 第 5 块：Mac 本地 MCP 桥（`p2.md` 第十节）

这块最大，拆成四个提交：

**5a 服务端 + 协议**

- 协议：`packages/protocol/src/devices.ts`（新）：`device.hello`、`device.tools`、`local.call`、`local.result`、`local.confirm`。升 `PROTOCOL_VERSION` 到 5，在 `version.ts` 写版本历史；`wrangler.jsonc` 两处的 `MIN_PROTOCOL_VERSION` 一起改。跑 `pnpm schema`。
- UserDO：`devices`、`local_mcp_servers` 两张表；设备连接的登记、下线；`callLocalTool` RPC（等结果、超时、离线报错）。
- AgentDO：把被授权的本地 MCP 工具挂进工具集，调用走 UserDO。
- 测试：用假的设备连接测转发、超时、离线。

**5b Rust 端**

- `apps/desktop/src-tauri/src/` 下新建 `local_mcp/` 模块：配置读写、拉进程（补 `PATH`，见 `p2.md` 第十四节）、用 `rmcp` 说 MCP、崩溃重启、App 退出时全杀掉。
- 环境变量的值存钥匙串（复用 `keyring`，服务名照现有的 `app.sololab.desktop`，账户名带上 server id）。
- 新的 Tauri 命令：启动 / 停止 / 列工具 / 调用 / 读写配置。`capabilities/default.json` 里只开这几个。
- Rust 端校验：调用的 server 必须在本机配置里存在且启用。
- 测试：写一个最小的 Node stdio MCP 当 fixture，`cargo test` 测启动、列工具、调用、崩溃重启。

**5c 网页（Mac 端界面）**

- 用户事件连接上处理 `local.call`：转给 Rust，结果发回去。
- 设备 id：第一次启动生成，存钥匙串。
- 「设置 → 自定义 → MCP」分远程 / 本机两组；添加本机 MCP 的表单；非 Mac 端只读。
- 高危工具确认弹窗：显示 agent、工具、参数，确认 / 拒绝。配 story。
- 编辑 agent 页：本机 MCP 跟远程的一起勾，带设备标签。

**5d 端到端**

- 用户在 Mac 上配官方 `@modelcontextprotocol/server-filesystem`，只给一个测试目录。这一步要用户自己操作（涉及用户自己的文件系统），你写好步骤让用户照着做。
- 测：读文件、写文件（要弹确认）、拒绝、退出 App 后 agent 报「设备离线」。

### 第 6 块：脚本型 Skill（已挪出 P2）

**不做。** 2026-11-07 用户决定挪出 P2（账号是免费套餐，用不了 Containers）。第 3 块导入带 `scripts/` 的 Skill 时，按 `p2.md` 第八节只收说明部分并给提示。

### 第 7 块：收尾（`p2.md` 第十二节）

- 你负责：`p2.md` 状态全部更新、踩坑记录写全；`CLAUDE.md` 的「代码相关」更新；`architecture.html` 再升一版（顶部版本号、更新框、第 13 节标完成、施工中新定的决策）。
- 用户负责（你列好步骤）：建线上资源、部署 staging、更新分享网页、在 Mac 上验收本地 MCP 桥。普通网页功能以内置浏览器验收为准。

---

## 四、写文档的规矩

每块做完，在 `p2.md` 对应小节下面补四段，照 `p1.md` 的样子：

- **进度**：做到哪了。
- **做了什么**：改了哪些文件、加了哪些表和接口。
- **怎么验证的**：跑了哪些测试、手动测了什么、结果如何。
- **坑**：踩到的坑、为什么这么绕过去。

然后把第三节表格的状态改掉。

文风照 `CLAUDE.md`：大白话、短句、专业名词第一次出现顺手解释、多写为什么。中文写，代码和命令保持英文。

---

## 五、给用户的进度汇报

每块结束时，用三五句话告诉用户：

1. 做完了什么（对照第三节表格那句「做完的标志」）。
2. 测了什么，有没有没测到的。
3. 有没有偏离 `p2.md` 的地方，为什么。
4. 下一块是什么，开工前要不要用户做什么（确认决定、建资源、实机操作）。
