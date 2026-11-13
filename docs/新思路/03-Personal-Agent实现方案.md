# Personal Agent 实现方案

2026-11-13

配套文档：《个人工作台：整体方案与版本规划》《V1 详细设计：桌面端代码模块（Codex）》

## 目标与边界

Personal agent 是跑在云端后端的一个常驻助手：你在任何一端和它对话、交代任务，它用工具读写你的笔记、日程、待办和邮件。它在 V2 上线，之后每个版本给它增加一组工具。

| Agent 负责 | Agent 不负责 |
| --- | --- |
| 日常对话、问答、任务沟通 | 写代码（桌面端的 Codex 模块负责） |
| 通过工具读写工作台的各个模块 | 未经确认的写操作，尤其是发送邮件 |
| 调用外部 MCP 服务（V5） | 直接操作你的电脑或手机 |
| 记住你的偏好和长期事实 | 替你做不可撤销的决定 |
| 定时和后台任务（如每日摘要） | 多用户、多租户 |

三个设计决定：

- **自己写 agent 循环**，不引入大型 agent 框架。核心循环只有几百行 TypeScript，自己写才能完全控制确认机制、多模型切换和流式协议。
- **模型层用 Vercel AI SDK**，四家模型各有官方 provider 包，格式差异由 SDK 处理。
- **工具分读写两级**，写工具不直接执行，而是生成待确认动作。

讨论过但没有采用的方案：Mastra、LangGraph.js 等完整框架（确认机制的模型和这里的需求不一致），以及基于 pi 构建（已决定不考虑）。

## 架构

Agent 由六个后端组件组成，客户端只负责显示事件流和批准动作。

```mermaid
flowchart TB
  Client["客户端：Mac 桌面端 · iPhone / iPad"]

  subgraph Backend["云端后端"]
    Gateway["会话网关<br/>鉴权、收消息、推事件<br/>断线后按序号补发"]
    Loop["Agent 循环<br/>组装上下文、调用模型<br/>执行工具、循环到结束"]
    Adapter["模型适配层<br/>OpenAI · DeepSeek<br/>Grok · Gemini"]
    Pending["待确认动作<br/>写工具先落在这里<br/>批准后才真正执行"]
    Tools["工具注册表<br/>只读工具：直接执行<br/>写工具：转为待确认<br/>内部模块 + 外部 MCP"]
    Memory["上下文与记忆<br/>系统提示组装<br/>历史压缩、长期记忆"]
    DB["Postgres：会话、消息、待确认动作、记忆、任务"]

    Gateway <--> Loop
    Loop <--> Adapter
    Loop <--> Tools
    Memory --> Loop
    Tools -->|写操作| Pending
    Pending -->|推送确认| Gateway
  end

  Client <-->|"WebSocket 事件流 + REST"| Gateway
```

"写操作 → 待确认动作 → 推送确认"是写操作的唯一通道：工具注册表把写调用转成待确认动作，网关推送到客户端，你批准后后端才执行。

| 组件 | 职责 |
| --- | --- |
| 会话网关 | WebSocket 连接管理、设备鉴权、把用户消息交给循环、把事件广播给所有在线设备 |
| Agent 循环 | 一轮对话的执行器，每个会话同一时间只跑一轮 |
| 模型适配层 | 把统一的请求格式发给四家模型之一，把流式响应转成统一的事件 |
| 工具注册表 | 工具的定义、参数校验、读写分级、执行 |
| 待确认动作 | 写操作的暂存、批准、执行、审计记录 |
| 上下文与记忆 | 组装系统提示、压缩过长的历史、读写长期记忆 |

## Agent 循环

一轮对话就是"调模型、执行工具、再调模型"的循环，直到模型不再请求工具。

1. 网关收到用户消息，写入 `messages`，给会话加锁（同一会话同时只跑一轮）。
2. 组装上下文：系统提示、长期记忆、历史摘要、最近的消息、可用工具列表。
3. 调用当前会话选定的模型，流式接收；文本增量立即推给客户端。
4. 模型请求了工具调用时：
    - 只读工具：校验参数后直接执行，多个只读调用并行。
    - 写工具：创建待确认动作，给模型返回"已提交，等待用户确认"，不阻塞本轮。
5. 把工具结果追加到消息里，回到第 3 步。
6. 模型不再请求工具时，本轮结束：保存消息、记录用量、释放锁、推送结束事件。

保护措施：

- 每轮最多 20 次模型调用，超过后停下并说明原因。
- 单个工具有超时，失败时把错误信息作为工具结果返回给模型，由它决定重试或换方法。
- 用户可以随时中断：用 `AbortController` 取消模型请求和正在执行的工具，已生成的内容保留。
- 运行中收到新消息：排队到本轮下一次模型调用前插入，不另开一轮。

写工具不阻塞的原因：你可能几小时后才批准。批准并执行后，结果作为一条系统事件写入会话；如果需要 agent 接着做下一步，就用这条事件触发新的一轮。

## 多模型适配层

模型层用 Vercel AI SDK：四家各装一个官方 provider 包，统一用 `streamText` 调用，消息格式、工具定义和流式事件的差异由 SDK 处理。Agent 循环和确认机制仍然自己写。

| 供应商 | provider 包 | 备注 |
| --- | --- | --- |
| OpenAI | `@ai-sdk/openai` | |
| DeepSeek | `@ai-sdk/deepseek` | 推理模型的思考内容以单独的事件给出 |
| Grok（xAI） | `@ai-sdk/xai` | |
| Gemini | `@ai-sdk/google` | 走 Gemini 原生接口，不再依赖 beta 状态的 OpenAI 兼容层 |

包名和下面代码里的函数名是按我的了解写的，没有对照当前版本逐项核实，安装时以 AI SDK 官方文档为准。模型名变化很快，不写死在代码里：供应商和密钥存在 `model_providers` 表，可用模型由你在设置页勾选。

```ts
// apps/server/src/agent/model.ts
import { streamText } from 'ai';
import { createOpenAI } from '@ai-sdk/openai';
import { createDeepSeek } from '@ai-sdk/deepseek';
import { createXai } from '@ai-sdk/xai';
import { createGoogleGenerativeAI } from '@ai-sdk/google';

export interface ModelRequest {
  provider: 'openai' | 'deepseek' | 'xai' | 'gemini';
  model: string;
  messages: ChatMessage[];       // 工作台自己的中立格式
  tools: ToolSpec[];
  signal: AbortSignal;
}

export type ModelEvent =
  | { type: 'text'; delta: string }
  | { type: 'reasoning'; delta: string }
  | { type: 'toolCall'; id: string; name: string; args: unknown }
  | { type: 'done'; usage: { input: number; output: number } };

export async function* streamModel(req: ModelRequest): AsyncIterable<ModelEvent> {
  const result = streamText({
    model: providerFor(req.provider)(req.model),   // 密钥从 model_providers 表解密
    messages: toSdkMessages(req.messages),
    tools: toSdkTools(req.tools),   // 只传定义，不传 execute
    abortSignal: req.signal,
  });
  for await (const part of result.fullStream) {
    // 把 SDK 的流式片段映射成 ModelEvent
  }
}
```

关键点是工具只传定义、不传执行函数。这样 SDK 每次只跑一步，把工具调用交还给我们的循环，由工具注册表决定直接执行还是转成待确认动作。SDK 只在这一个文件里出现，将来要换掉它也只改这里。

### 中途切换模型

- 消息用工作台自己的中立格式保存，每次请求时再转成供应商格式，所以换模型不需要迁移历史。
- 思考内容只用于显示，不回传给其他模型。
- 每条 assistant 消息记录生成它的模型，界面上显示模型标记。
- 切换只在两轮之间生效，进行中的一轮不换模型。

### 需要逐家测试的差异

- [ ] 流式工具调用：参数是否分片到达、并行工具调用是否支持
- [ ] 工具参数的 JSON Schema 支持范围（嵌套对象、枚举、可选字段）
- [ ] 用量统计在流式响应里的位置
- [ ] 图片输入的格式
- [ ] 思考内容的字段名

格式差异已由 SDK 处理，这份清单主要用来确认各家模型在工具调用上的实际表现。无论测试结果如何，循环依赖的 `ModelRequest` 和 `ModelEvent` 接口不变。

## 工具系统与确认机制

每个工具都声明自己是读还是写；写工具的执行函数只能由"批准待确认动作"这一个入口调用，agent 循环无法绕过。

```ts
// apps/server/src/agent/tools.ts
export interface Tool<A = unknown, R = unknown> {
  name: string;                    // 如 'notes.search'、'mail.send'
  description: string;
  parameters: JSONSchema;
  access: 'read' | 'write';
  // 写工具：生成给人看的摘要，显示在确认卡片上
  preview?(args: A): Promise<{ title: string; detail: string }>;
  execute(args: A, ctx: ToolContext): Promise<R>;
}
```

### 各版本的工具

| 版本 | 只读工具 | 写工具（需确认） |
| --- | --- | --- |
| V2 | 当前时间、读取记忆、查看任务、网页搜索与抓取 | 无 |
| V3 笔记 | 搜索笔记、读取笔记 | 新建笔记、修改笔记、删除笔记 |
| V4 日历待办 | 查询日程、查询待办、查找空闲时间 | 新建或修改日程、新建或完成待办 |
| V5 外部 MCP | 外部服务标记为只读的工具 | 其余全部，默认按写处理 |
| V6 邮箱 | 搜索邮件、读取邮件 | 发送邮件、归档、删除 |

三类低风险的写入不走确认：写长期记忆、创建和更新 agent 自己的任务、保存邮件草稿。它们只改工作台内部数据，可以随时查看和撤销。笔记和待办的新建是否也免确认，等 V3 自用后再定。

### 待确认动作的状态流转

1. **pending**：agent 调用写工具，后端保存工具名、参数和预览，推送到所有设备，手机上发通知。
2. **approved**：你在任一设备上批准。批准前可以直接编辑参数，比如改邮件正文。
3. **executed** 或 **failed**：后端用批准时的参数执行，结果写回会话。
4. **rejected**：你拒绝，可以附一句原因，agent 会收到。
5. **expired**：7 天未处理自动过期。

邮件发送的具体路径：agent 调用 `mail.saveDraft` 保存草稿（免确认），再调用 `mail.send`（写工具）。你在确认卡片上看到收件人、主题和正文，点发送才会发出。后端的发信函数会校验必须有一条已批准的动作记录，否则拒绝执行。

## 上下文与记忆

每次调用模型时，上下文按固定顺序由五部分拼成；记忆分为会话内的摘要和跨会话的长期记忆两层。

| 顺序 | 部分 | 内容 |
| --- | --- | --- |
| 1 | 系统提示 | 角色、行为准则、当前日期和时区、写操作需要确认的说明 |
| 2 | 长期记忆 | 你的偏好和稳定事实，全量放入（设上限，超过后按相关性检索） |
| 3 | 会话摘要 | 本会话较早部分的压缩摘要 |
| 4 | 最近消息 | 原文，含工具调用和结果 |
| 5 | 工具列表 | 当前可用工具的定义 |

### 历史压缩

- 每次调用前估算 token 数，超过所选模型上下文窗口的 70% 时触发压缩。
- 压缩方式：用一个便宜的模型把较早的消息总结成摘要，原消息仍保留在数据库里，只是不再发给模型。
- 很长的工具结果（网页、长笔记）写入时就截断到固定长度，并告诉模型可以按范围再读。
- 四家模型的窗口大小不同，窗口值存在模型配置里，切换到窗口更小的模型时会立即触发一次压缩。

### 长期记忆

- 存成一条条短文本（`agent_memory` 表），每条带来源会话和时间。
- 写入有两个来源：你明确说"记住……"，或 agent 调用记忆工具。不做静默的自动提取，避免记错。
- 客户端有一个记忆管理页，可以查看、修改、删除每一条。
- V3 之后，笔记本身成为更大的知识来源：agent 通过搜索工具按需读取，不预先放入上下文。全文搜索先用 Postgres 自带的，效果不够再加向量检索（pgvector）。

## 任务与后台运行

"任务沟通"分两种：你交代给 agent 去做的事，和按时间自动运行的事。两者都用同一个 agent 循环执行，区别只在触发方式。

| 类型 | 触发 | 例子 | 结果去向 |
| --- | --- | --- | --- |
| 对话内任务 | 你发消息 | "帮我整理这周的会议笔记" | 当前会话 |
| 后台任务 | 你交代后离开，agent 继续跑 | "调研三个方案，写成笔记" | 原会话，完成时推送通知 |
| 定时任务 | cron 表达式 | 每天早上的日程和邮件摘要 | 每次运行新开一个会话 |

实现要点：

- 轮次的执行不绑定 WebSocket 连接。客户端断开后轮次继续跑，结果写库，重连时补发。
- 任务队列用 Postgres 实现（pg-boss），不额外引入 Redis。
- `tasks` 表记录标题、状态（待办、进行中、等待确认、完成、失败）、关联会话、cron 表达式。Agent 用工具读写自己的任务，客户端有任务列表页。
- 定时任务无人值守，遇到写操作同样生成待确认动作并继续，不会停下来等。
- 通知：iOS 用 APNs 推送，Mac 用系统通知。触发点有三个：后台任务完成、有新的待确认动作、定时任务有结果。
- V4 的待办上线后，agent 的任务和你的待办是两张表：前者是 agent 要做的事，后者是你要做的事。

## 流式协议与多端同步

客户端用 REST 发起动作，用一条 WebSocket 接收所有事件；每个事件带会话内递增的序号，断线后按序号补发。

### REST 接口

| 接口 | 用途 |
| --- | --- |
| `POST /conversations` | 新建会话 |
| `GET /conversations`、`GET /conversations/:id/messages` | 列表、历史 |
| `POST /conversations/:id/messages` | 发消息，触发一轮 |
| `POST /conversations/:id/interrupt` | 中断当前轮 |
| `PATCH /conversations/:id` | 改标题、切换模型、归档 |
| `GET /pending-actions`、`POST /pending-actions/:id/approve`、`.../reject` | 待确认动作 |
| `GET /models` | 可选模型列表 |
| `GET /memory`、`PATCH /memory/:id`、`DELETE /memory/:id` | 记忆管理 |
| `GET /tasks` | 任务列表 |

### WebSocket 事件

```ts
type ServerEvent = { conversationId: string; seq: number } & (
  | { type: 'turn.started'; turnId: string; model: string }
  | { type: 'message.delta'; messageId: string; delta: string }
  | { type: 'reasoning.delta'; messageId: string; delta: string }
  | { type: 'tool.started'; callId: string; name: string; args: unknown }
  | { type: 'tool.completed'; callId: string; ok: boolean; summary: string }
  | { type: 'action.pending'; actionId: string; title: string; detail: string }
  | { type: 'action.resolved'; actionId: string; status: string }
  | { type: 'turn.completed'; turnId: string; usage: Usage }
  | { type: 'turn.failed'; turnId: string; error: string }
);
```

这套事件和 V1 的 `AgentEvent` 是同一个形状，桌面端用一个 `RemoteAgentProvider` 实现 `AgentProvider` 接口，对话流组件直接复用。

### 多端同步规则

- 所有在线设备收到同一会话的全部事件，所以在 Mac 上发起的对话，手机上能实时看到。
- 客户端记住每个会话收到的最大序号，重连时带上它，后端补发之后的事件。
- 增量事件只在内存里保留到本轮结束；轮次结束后补发的是完整消息，不重放增量。
- 待确认动作在一台设备上处理后，其他设备收到 `action.resolved`，确认卡片同步消失。
- iOS 应用进入后台时 WebSocket 会断开，靠 APNs 通知唤起，回到前台后按序号补齐。

## 安全

Agent 能读到你的笔记、日程和邮件，所以要防两件事：密钥或数据泄露，以及外部内容诱导 agent 做你没要求的事。

| 风险 | 措施 |
| --- | --- |
| 模型 API 密钥泄露 | 只存后端，用主密钥加密入库；主密钥放环境变量，不进代码仓库；客户端接口从不返回密钥 |
| 设备被冒用 | 每台设备独立令牌，可以单独吊销；批准写动作时在 iOS 上要求 Face ID |
| 提示注入（网页、邮件、外部 MCP 返回的内容里夹带指令） | 工具结果在上下文里标记为外部数据；系统提示说明其中的指令不执行；真正的防线是写操作一律要你确认 |
| 注入后的数据外泄 | 网页抓取工具只允许 GET；确认卡片完整显示收件人和正文，不折叠 |
| 费用失控 | 每轮模型调用次数上限、每日各供应商用量上限、定时任务单独限额；用量按模型记录，客户端可查 |
| 误操作无法追溯 | 每次工具调用和每条待确认动作都留审计记录：参数、结果、批准设备、时间 |
| 对话数据经过第三方模型 | 这是使用云端模型的固有代价；可以为敏感会话指定只用某一家，并在各家后台关闭数据用于训练的选项 |

## 实施步骤

V2 分四个阶段，前三个阶段只做后端和桌面端，自用稳定后再做 iOS 端。

**阶段 1：后端骨架与单模型对话**

- [ ] 后端工程：Fastify、Postgres、迁移工具、Docker Compose，部署到云服务器并配好 HTTPS
- [ ] 设备注册与令牌鉴权
- [ ] 数据表：`conversations`、`messages`、`model_providers`
- [ ] `streamModel`，先接 OpenAI 一家
- [ ] Agent 循环（暂无工具）、会话锁、中断
- [ ] WebSocket 网关、事件序号、断线补发
- [ ] 桌面端：`RemoteAgentProvider`，复用 V1 的对话流组件，新增"助手"入口

**阶段 2：多模型与工具**

- [ ] 接入 DeepSeek、Grok、Gemini，跑完差异测试清单
- [ ] 模型选择器、会话中途切换、按消息显示模型标记
- [ ] 工具注册表和参数校验
- [ ] V2 的只读工具：时间、记忆、任务、网页搜索与抓取
- [ ] 待确认动作的整条链路，用一个测试用的写工具验证
- [ ] 用量记录和每日上限

**阶段 3：记忆与任务**

- [ ] 上下文组装、token 估算、历史压缩
- [ ] 长期记忆的读写工具和管理页
- [ ] 任务队列（pg-boss）、后台任务、定时任务
- [ ] 桌面端的任务列表页和系统通知
- [ ] 每日加密备份
- [ ] 自用两周，调整系统提示和工具描述

**阶段 4：iOS 端**

- [ ] 用 OpenAPI 生成 Swift 类型和网络层
- [ ] 对话界面、流式显示、模型切换
- [ ] 待确认动作界面，批准时验证 Face ID
- [ ] APNs 推送和回到前台后的补发
- [ ] TestFlight 分发

待定问题：

- [ ] 网页搜索用哪个搜索 API？这是 V2 唯一需要额外开通的外部服务。
- [ ] 默认模型用哪一家？历史压缩用的便宜模型用哪一家？
- [ ] 需要语音输入吗？iOS 端做起来不难，但会影响输入框的设计。
- [ ] 后端部署在哪里？见《整体方案》的待定问题。
