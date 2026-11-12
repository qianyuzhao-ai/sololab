import Foundation
@testable import SoloLabCore
import SoloLabProtocol
import Testing

@MainActor
@Suite("对话")
struct ChatStoreTests {
    let factory = FakeFactory()

    func make() -> ChatStore {
        let stub = StubTransport((0..<5).map { _ in .init(status: 200, body: #"{"ticket":"t","expiresAt":1}"#) })
        let api = APIClient(environment: testEnvironment, tokens: InMemoryTokenStore("tok"), transport: stub)
        return ChatStore(api: api, agentId: "a1", app: .ios, appVersion: "0.1.0", factory: factory)
    }

    @Test("连上 agent 的地址；握手后按 seq 补消息；收到 history 才算同步好")
    func syncOnReady() async {
        let chat = make()
        chat.start()
        await eventually("开了连接") { factory.opened.count == 1 }
        let ch = factory.opened[0].channel
        #expect(factory.opened[0].url.absoluteString == "ws://localhost:8787/api/agents/a1/ws?ticket=t")

        ch.push(#"{"type":"hello_ok","protocol":6,"serverTime":1}"#)
        await eventually("发了 chat.sync") { ch.sent.contains(#"{"afterSeq":0,"type":"chat.sync"}"#) }
        #expect(!chat.synced)

        ch.push(#"{"type":"chat.history","messages":[{"id":"m1","seq":3,"sessionId":"main","role":"user","parts":[{"type":"text","text":"你好"}],"status":"done","error":null,"model":null,"createdAt":0}]}"#)
        await eventually("同步好了") { chat.synced }
        #expect(chat.messages.map(\.id) == ["m1"])

        // 任务执行过程的分页不进主列表
        ch.push(#"{"type":"chat.history","sessionId":"t1","messages":[{"id":"x","seq":9,"sessionId":"t1","role":"user","parts":[],"status":"done","error":null,"model":null,"createdAt":0}]}"#)
        ch.push(#"{"type":"chat.removed","messageId":"nothing"}"#)
        try? await Task.sleep(for: .milliseconds(30))
        #expect(chat.messages.map(\.id) == ["m1"])

        // 断线重连后从已有的最大 seq 往后补
        ch.close()
        await eventually("重连") { factory.opened.count == 2 }
        factory.opened[1].channel.push(#"{"type":"hello_ok","protocol":6,"serverTime":1}"#)
        await eventually("从 3 往后补") { factory.opened[1].channel.sent.contains(#"{"afterSeq":3,"type":"chat.sync"}"#) }
        chat.stop()
    }

    @Test("发送：去掉首尾空白；空的不发；没连上返回 false")
    func send() async {
        let chat = make()
        #expect(chat.send("你好") == false, "还没连上")
        chat.start()
        await eventually("开了连接") { factory.opened.count == 1 }
        let ch = factory.opened[0].channel
        ch.push(#"{"type":"hello_ok","protocol":6,"serverTime":1}"#)
        await eventually("就绪") { chat.connection.status.isReady }

        #expect(chat.send("   ") == false)
        #expect(chat.send("  你好\n"))
        await eventually("发出去了") { ch.sent.contains { $0.contains(#""text":"你好""#) && $0.contains("chat.send") } }

        chat.stopGenerating()
        chat.retry()
        await eventually("停止和重试") {
            ch.sent.contains(#"{"type":"chat.stop"}"#) && ch.sent.contains(#"{"type":"chat.retry"}"#)
        }
        chat.stop()
    }
}

@MainActor
@Suite("对话 + 缓存")
struct ChatStoreCacheTests {
    let factory = FakeFactory()

    @Test("先显示缓存，再从缓存的最大 seq 往后补；新消息写回缓存")
    func cached() async {
        let cache = LocalCache.inMemory()
        cache.save([message("m1", seq: 1), message("m2", seq: 2)], agentId: "a1")
        let stub = StubTransport((0..<3).map { _ in .init(status: 200, body: #"{"ticket":"t","expiresAt":1}"#) })
        let api = APIClient(environment: testEnvironment, tokens: InMemoryTokenStore("tok"), transport: stub)
        let chat = ChatStore(api: api, agentId: "a1", app: .ios, appVersion: "0.1.0", cache: cache, factory: factory)
        #expect(chat.messages.map(\.id) == ["m1", "m2"], "还没连上就先显示缓存")

        chat.start()
        await eventually("开了连接") { factory.opened.count == 1 }
        let ch = factory.opened[0].channel
        ch.push(#"{"type":"hello_ok","protocol":6,"serverTime":1}"#)
        await eventually("从 2 往后补") { ch.sent.contains(#"{"afterSeq":2,"type":"chat.sync"}"#) }

        ch.push(#"{"type":"chat.history","messages":[{"id":"m3","seq":3,"sessionId":"main","role":"assistant","parts":[],"status":"streaming","error":null,"model":null,"createdAt":0}]}"#)
        ch.push(#"{"type":"chat.delta","messageId":"m3","kind":"text","text":"好的"}"#)
        ch.push(#"{"type":"chat.done","messageId":"m3","status":"done","error":null}"#)
        ch.push(#"{"type":"chat.removed","messageId":"m1"}"#)
        await eventually("写进缓存") { cache.messages(agentId: "a1").map(\.id) == ["m2", "m3"] }
        #expect(cache.messages(agentId: "a1").last.map { partsText($0.parts) } == "好的")
        #expect(cache.messages(agentId: "a1").last?.status == .done)
        chat.stop()
    }
}
