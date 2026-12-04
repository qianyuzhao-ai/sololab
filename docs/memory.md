# SoloLab 记忆系统设计

这份文档专门讲 SoloLab 记忆系统是怎么设计的、为什么这么选，以及各块代码怎么配合。施工记录和验收状态看 `docs/v2.2-memory.md`。

---

## 一、解决什么问题，边界划在哪

平时用 SoloLab 写代码，你会开好几个项目，每个项目下又会开很多聊天。同时你还会混用不同的 ACP Agent（ACP 是编辑器和编码 Agent 之间的通用通信协议，比如本机的 Antigravity CLI 和 Grok Build）。如果记忆跟着具体 CLI 走，或者只留在单个聊天里，换个项目或换个 Agent 就全忘了，每次都要重新交代你的习惯。

记忆系统就是要把“你是谁、你习惯怎么干活”收进 SoloLab 主进程统一管，做到跨项目、跨对话、跨 Agent 共用同一份个人记忆。

为了不越做越乱，边界先用四句话划死：

1. **只记跨项目通用的东西**：比如你的沟通偏好、回复语言和注释习惯、常用技术栈、个人背景。
2. **单项目的规范不进这里**：某个仓库特有的目录结构、构建命令或业务约定，继续留在项目里的 `CLAUDE.md` 或 `AGENTS.md`。
3. **长文档不进这里**：成块的资料、会议纪要、设计草稿继续放「笔记」模块（`sololab_notes`），记忆只存精简短句。
4. **敏感凭据绝不写入**：密码、API Key、OAuth Token、私钥之类绝对不记进记忆库。

---

## 二、整体结构与数据流

所有读写都收口在 Electron 主进程，网页界面和外部 ACP Agent 都不直接碰数据库文件：

```text
用户界面（apps/web）
├─ 偏好设置 → 个人 → 记忆（MemoryPage）
│    └─ 经预加载白名单 window.sololab.memories 调主进程 IPC（增删改查 / 清空 / 开关）
└─ Coding 工作台（session-reducer / CodingTimeline）
     └─ 重放历史时自动剥离 <sololab_memory> 标签，把记忆工具显示成中文名

Electron 主进程（apps/desktop/src/main）
├─ MemoryStore（node:sqlite → userData/memories/memories.db）
│    ├─ 存一条条记忆（常驻 / 按需）和总开关设置
│    └─ 每次变动发 changed 事件通知界面实时刷新
├─ MemoryMcp（本机 HTTP MCP 服务 sololab_memory，127.0.0.1）
│    └─ 暴露 remember / recall / forget 三个工具给所有 ACP 会话
└─ AgentCenter
     ├─ newSession / loadSession / forkSession 时自动挂载 sololab_memory
     ├─ 新建会话或发消息时，把常驻记忆增量注入当前 Agent 上下文
     └─ 收到 sololab_memory 的权限请求时自动放行，不弹确认框打断对话
```

---

## 三、核心机制：为什么做「常驻自动注入 + MCP 按需读写」两层

如果只提供一个检索工具让 Agent 自己来查，实际用起来几乎没效果。因为新开一个聊天让它改代码时，它默认不会先停下来去搜“用户喜欢用什么语言写注释”，往往直接就动手了。

反过来，如果把几百条历史记忆全部塞进每次对话的上下文里，问题也很明显：越积越多以后，白烧大量 Token，还会把真正要看的代码上下文挤掉。

所以 SoloLab 拆成两层配合：

- **第一层：常驻记忆（`pinned = true`）自动注入**。放你最常用、希望 Agent 每次开口就记住的核心习惯。每次新建对话时主进程自动带过去，不用等它去搜。
- **第二层：本机 `sololab_memory` MCP 按需读写**（MCP 是 Agent 调用外部工具的通用协议）。挂载到所有 ACP 会话，提供三个工具：
  - `remember`：在聊天中随时记下新习惯；如果传入已有记忆的 `id`，就地覆盖更新。
  - `recall`：按关键词搜那些没设为常驻的历史细节。
  - `forget`：按 `id` 删掉已经过时或用户要求忘掉的记忆。

这样高频习惯“开口即懂”，低频细节“随用随查”，两边不打架。

---

## 四、跨不同 ACP Agent 的上下文注入与时间线剥离

不同 ACP CLI 对系统提示词的支持程度不一样，不能赌某一家 CLI 的私有能力。主进程 `AgentCenter` 按三路配合：

1. **支持原生 `systemPrompt` 的 Agent**：握手时如果对方在 `sessionCapabilities.systemPrompt` 里声明了支持，就在 `session/new` 时直接通过 `systemPrompt`（`mode: "append"`）把常驻记忆传过去。
2. **通用兜底（当前 `agy acp`、`grok agent stdio` 走这条）**：在 `AgentCenter.prompt()` 把用户消息发给 Agent 时，如果当前会话还没注入过这份常驻记忆，就在 `prompt` 数组的**末尾**追加一个独立文本块，内容用 `<sololab_memory>...</sololab_memory>` 包起来。
   - **为什么放末尾，不放开头**：有些 CLI 会截取第一段文字自动生成侧栏聊天标题。放开头的话，会话标题可能变成 `<sololab_memory>`，放末尾就不会污染标题。
   - **按会话记快照，不每轮重复发**：`#injectedMemoryBySession` 会记住每个 `sessionId` 上一次已经注入的常驻记忆文本。只要常驻记忆没变，同一场对话的第二轮、第三轮不再重复塞；一旦你在设置页改了记忆，或者 Agent 在对话里调 `remember` 改了常驻记忆，下一轮发消息时会自动补发最新快照。
3. **MCP `instructions` 同步携带**：`MemoryMcp` 每次响应请求时，都会在 MCP 的 `instructions` 里附上使用规则和当前常驻记忆列表（带每条的 `id`），方便 Agent 随时对照 `id` 更新或删除冲突的旧记忆。

**前端时间线怎么保持干净**：

- 用户实时发消息时，界面只展示用户原本输入的内容，注入的 `<sololab_memory>` 块只在主进程发往 CLI 前才拼上去。
- 切换会话或重启后通过 `session/load` 重放历史时，CLI 会把当初收到的完整文本通过 `user_message_chunk` 一块块回传回来。`session-reducer.ts` 在 `AgentUserItem` 上保留原始分片 `rawBlocks` 先拼接，再用 `stripInjectedMemoryText` 把完整的 `<sololab_memory>...</sololab_memory>` 以及流式传输中还没闭合的尾部标签剥掉。
- **为什么必须保留 `rawBlocks` 再剥离**：实测中一条消息会被拆成多个 `user_message_chunk` 分片到达。如果收到第一片就原地覆盖掉未闭合标签，下一片传来 `</sololab_memory>` 时就会因为找不到开头标签而残留半截闭合标签。先在 `rawBlocks` 上拼接再统一剥离，就能彻底避免残留；如果整条消息剥完只剩空串，直接丢弃，不生成空白用户气泡。

---

## 五、为什么对 `sololab_memory` 免弹窗自动放行，安全边界怎么守

在 ACP 的 `default` 权限模式下，Agent 调用任何 MCP 工具默认都会发 `session/request_permission` 请求人工点同意。如果 Agent 刚想帮你记一句“偏好用 pnpm”，就弹出一张权限审批卡打断思路，久而久之只会烦。

因此 `AgentCenter` 做了精准放行：

- **只放行记忆工具**：`isMemoryMcpToolCall` 只匹配 `sololab_memory` 服务下的 `remember`、`recall`、`forget`。命中时主进程直接回 `{ outcome: "selected", optionId }`（优先选 `allow_always`，没有就选 `allow_once`），不推给前端弹窗。
- **其余权限照旧**：跑终端命令、改项目文件、甚至读写笔记（`sololab_notes`），全部继续走原本的人工审批流程。
- **事后随时可管**：所有被 Agent 自动写进去的记忆都会标成「Agent 记录」，在设置页里随时能看、能改、能删。

本机 HTTP MCP 服务的防线跟笔记 MCP 一致：

- 只监听 `127.0.0.1`（正式版端口 `47823`，开发版 `47824`，端口被占时自动换随机空端口）。
- 请求里只要带了 `Origin` 头直接返回 `403`（防止内置浏览器或外部网页跨站调用）。
- `Host` 头不是 `127.0.0.1:<port>` 或 `localhost:<port>` 也直接返回 `403`。

---

## 六、存储结构、检索方案与防膨胀规则

### 1. 为什么用 `node:sqlite` + 内存分词打分

不引向量数据库、不调外部 Embedding API，也不用 SQLite 默认的 FTS5 英文分词器：

- **零额外配置**：Node 22+ 自带 `node:sqlite`（`DatabaseSync`），不装新包、不用单独配 Embedding API Key，断网也能用。
- **中英文搜得准**：SQLite 默认 FTS5 对中文按单字或空格切分并不顺手。个人记忆是几百字以内的短句，总量通常在几十到上千条之间，在内存里按空白拆词做大小写不敏感匹配，耗时不到 1 毫秒。命中关键词越多的排越前，命中数一样时常驻优先、最近更新优先。

### 2. 表结构

数据库文件放在 `userData/memories/memories.db`，开启 `PRAGMA journal_mode = WAL;`：

- **`memories` 表**：
  - `id`（`TEXT PRIMARY KEY`，UUID）
  - `content`（`TEXT NOT NULL`，去首尾空白后正文）
  - `pinned`（`INTEGER NOT NULL DEFAULT 1`，`1` 为常驻，`0` 为按需检索）
  - `source`（`TEXT NOT NULL DEFAULT 'user'`，`user` 或 `agent`）
  - `created_at` / `updated_at`（`TEXT NOT NULL`，ISO 时间戳）
- **`memory_settings` 表**：
  - `key` / `value`（当前存 `enabled`，默认 `true`）

### 3. 四条防膨胀护栏

- **单条长度上限 `500` 字**：强制每条记忆保持精简短句，不变成小作文。
- **常驻条数上限 `50` 条**：防止常驻列表无限变长；如果 50 条已满，用户在界面手动置顶会报错提醒，而 Agent 调 `remember` 时会自动降级存成「按需检索（`pinned = false`）」并返回说明，不会让 Agent 工具调用报错失败。
- **自动注入总预算 `4000` 字**：`formatPinnedMemoryPrompt` 在拼装常驻记忆时卡住 4000 字上限，超出的条目提示 Agent 改用 `recall` 检索。
- **自动去重**：写入时做首尾去空和大小写不敏感比对，内容相同就直接复用原 `id` 刷新更新时间，避免反复记同一件事。

---

## 七、界面交互与代码文件地图

在「偏好设置 → 个人 → 记忆」（`/settings/memory`）可以做全部日常管理：

- **总开关**：随时暂停或开启个人记忆（关闭后不注入上下文，`remember` / `recall` 会提示已暂停）。
- **手动添加**：支持最多 500 字输入（`Cmd+Enter` 快捷提交），可选是否设为常驻。
- **搜索与筛选**：按关键词实时过滤，按「全部 / 常驻 / 按需检索」切换视图。
- **单条操作与实时同步**：行内编辑、切换常驻/按需、单条删除、带确认弹窗的「清空全部」；订阅主进程 `memories:event` 事件，Agent 在后台对话新写记忆时页面自动刷新。
- **Coding 工作台联动**：会话面板「连接器」和底部状态浮层展示 `sololab_memory` 状态；时间线工具步骤把记忆工具显示为「保存记忆」「查找记忆」「删除记忆」。

| 文件 | 职责 |
| --- | --- |
| `apps/desktop/src/shared/memory.ts` | 记忆类型、上限常量、`wrapInjectedMemoryBlock` / `stripInjectedMemoryText` / `formatPinnedMemoryPrompt` 纯函数 |
| `apps/desktop/src/shared/agent.ts` | 在 `AgentStatus` 补充 `memoryMcp` 状态字段 |
| `apps/desktop/src/shared/api.ts` | 暴露 `window.sololab.memories` 接口定义与 IPC 频道名 |
| `apps/desktop/src/preload/index.ts` | 预加载脚本白名单转发 `memories` 方法与事件订阅 |
| `apps/desktop/src/main/memory-store.ts` | 基于 `node:sqlite` 的本地记忆库（CRUD、搜索、去重、护栏、设置） |
| `apps/desktop/src/main/memory-mcp.ts` | 本机 `sololab_memory` HTTP MCP 服务（`remember` / `recall` / `forget`） |
| `apps/desktop/src/main/agent-center.ts` | 自动挂载双 MCP、免弹窗放行 `sololab_memory`、常驻记忆增量注入 |
| `apps/desktop/src/main/index.ts` | 实例化 `MemoryStore` 与 `MemoryMcp`，注册 `memories:*` IPC 并管理生命周期 |
| `apps/web/src/lib/coding/session-reducer.ts` | 历史重放分片拼接与 `<sololab_memory>` 剥离、MCP 工具中文标题映射 |
| `apps/web/src/pages/coding/coding-timeline.tsx` | 用户消息渲染兜底剥离注入标签 |
| `apps/web/src/lib/tool-labels.ts` | 记忆与笔记 MCP 工具名称中文化 |
| `apps/web/src/pages/coding/coding-session-panel.tsx` | 会话面板「连接器」展示 `sololab_notes` 与 `sololab_memory` |
| `apps/web/src/pages/coding/coding-main.tsx` | 底部状态浮层补充记忆 MCP 状态 |
| `apps/web/src/pages/settings/memory-page.tsx` | 「偏好设置 → 个人 → 记忆」管理页面 |
| `apps/web/src/pages/settings/settings-layout.tsx` / `router.tsx` | 设置侧栏入口与 `/settings/memory` 路由 |

---

## 八、后续演进方向（v3.0+）

到了 v3.0 做 Personal Agent 和多端同步时，这套记忆系统不需要推倒重来：

- `MemoryStore` 的数据结构天然独立于具体 CLI，Personal Agent 在主进程可以直接调用同一个 `MemoryStore`，跟所有 Coding Agent 共用同一份记忆。
- 如果以后需要在多设备之间同步，只需要给 `memories` 表补一个软删除标记 `deleted_at` 和同步游标，就能把增量同步接上去；要是以后本地记忆涨到上万条，也可以在 `MemoryStore.search()` 里平滑加上 FTS5 或本地向量索引，外面接口都不用改。
