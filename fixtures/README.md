# 两端共用的测试样例

TS 和 Swift 用同一批样例测同一套逻辑，哪边改了行为，另一边的测试就会挂。说明见 `docs/p3.md` 第十节。

- `chat/`：对话状态。一个文件一个场景：起始消息 `initial` + 一串服务端事件 `events` → 期望的结果 `expected`（消息列表、提示、从哪个 seq 补、是否正在回复、主对话最后一条）。
  - TS：`apps/web/test/chat-fixtures.test.ts`（跑 `apps/web/src/lib/chat-state.ts`）
  - Swift：`apps/ios/SoloLabKit/Tests/SoloLabCoreTests/ChatFixtureTests.swift`（跑 `ChatState`）
- `wire/`：服务端发来的原样消息。
  - `server-*.json`：每种消息一个，TS 和 Swift 都要能解析；Swift 解析后再编码回 JSON，内容不能变。
  - `future-*.json`：服务端以后可能发的东西（新消息类型、新枚举值、新片段类型、多余字段）。Swift 必须能容忍，不能崩。TS 端不测这组。

样例里的消息都要是协议里合法的：TS 测试会先用 Zod 校验一遍。
