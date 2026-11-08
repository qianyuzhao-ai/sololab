import Foundation
@testable import SoloLabCore
import SoloLabProtocol
import Testing

/// 假的 WebSocket：测试往里推服务端消息，并能看到客户端发了什么。
final class FakeChannel: WebSocketChannel, @unchecked Sendable {
    private let lock = NSLock()
    private var _sent: [String] = []
    private var _closed = false
    private let stream: AsyncThrowingStream<String, Error>
    private let input: AsyncThrowingStream<String, Error>.Continuation
    private var iterator: AsyncThrowingStream<String, Error>.AsyncIterator

    init() {
        (stream, input) = AsyncThrowingStream.makeStream()
        iterator = stream.makeAsyncIterator()
    }

    var sent: [String] { lock.withLock { _sent } }
    var closed: Bool { lock.withLock { _closed } }

    func push(_ json: String) { input.yield(json) }

    func send(_ text: String) async throws {
        lock.withLock { _sent.append(text) }
    }

    func receive() async throws -> String {
        var it = lock.withLock { iterator }
        guard let next = try await it.next() else { throw URLError(.networkConnectionLost) }
        lock.withLock { iterator = it }
        return next
    }

    func close() {
        lock.withLock { _closed = true }
        input.finish(throwing: URLError(.networkConnectionLost))
    }
}

final class FakeFactory: WebSocketFactory, @unchecked Sendable {
    private let lock = NSLock()
    private var _opened: [(url: URL, origin: String, channel: FakeChannel)] = []

    var opened: [(url: URL, origin: String, channel: FakeChannel)] { lock.withLock { _opened } }

    func open(url: URL, origin: String) -> any WebSocketChannel {
        let ch = FakeChannel()
        lock.withLock { _opened.append((url, origin, ch)) }
        return ch
    }
}

/// 等到条件成立，最多等 2 秒。
@MainActor
func eventually(_ what: String, _ condition: () -> Bool) async {
    for _ in 0..<400 {
        if condition() { return }
        try? await Task.sleep(for: .milliseconds(5))
    }
    Issue.record("等了 2 秒还没等到：\(what)")
}

@MainActor
@Suite("WebSocket 连接")
struct SocketConnectionTests {
    let factory = FakeFactory()

    func make(heartbeat: Duration = .seconds(60)) -> SocketConnection {
        SocketConnection(
            app: .ios, appVersion: "0.1.0", factory: factory,
            heartbeat: heartbeat, delay: { _ in .milliseconds(10) },
            url: { URL(string: "ws://localhost:8787/api/me/ws?ticket=t")! }
        )
    }

    @Test("连上先握手，hello_ok 之后才算就绪；业务消息往上传")
    func handshake() async throws {
        let conn = make()
        var events: [ServerMessage] = []
        var readyCount = 0
        conn.onEvent = { events.append($0) }
        conn.onReady = { readyCount += 1 }
        conn.start()

        await eventually("开了连接") { factory.opened.count == 1 }
        let ch = factory.opened[0].channel
        #expect(factory.opened[0].origin == "sololab-ios://app")
        await eventually("发了 hello") { !ch.sent.isEmpty }
        #expect(ch.sent[0] == #"{"app":"ios","appVersion":"0.1.0","protocol":6,"type":"hello"}"#)
        #expect(conn.status == .handshaking)
        #expect(conn.send(.userSync(ClientUserSync())) == false, "没握手不能发业务消息")

        ch.push(#"{"type":"hello_ok","protocol":6,"serverTime":1}"#)
        await eventually("就绪") { conn.status.isReady }
        #expect(readyCount == 1)
        await eventually("握手后马上发一次心跳") { ch.sent.contains { $0.contains(#""type":"ping""#) } }

        ch.push(#"{"type":"user.changed","topic":"agents"}"#)
        ch.push(#"{"type":"agent.renamed","name":"新"}"#) // 不认识的，忽略
        ch.push(#"{"type":"local.cancel","callId":"3f0c8f8e-5b2a-4b8e-9a43-2a1e4e2f4b10"}"#) // 给 Mac 的，忽略
        await eventually("收到业务消息") { !events.isEmpty }
        #expect(events == [.userChanged(ServerUserChanged(topic: .agents))])

        #expect(conn.send(.userSync(ClientUserSync())))
        await eventually("发出去了") { ch.sent.contains(#"{"type":"user.sync"}"#) }
        conn.stop()
        #expect(conn.status == .idle)
        #expect(ch.closed)
    }

    @Test("版本太老：停下来，不再重连")
    func upgrade() async {
        let conn = make()
        conn.start()
        await eventually("开了连接") { factory.opened.count == 1 }
        factory.opened[0].channel.push(#"{"type":"upgrade_required","minProtocol":9}"#)
        await eventually("提示升级") { conn.status == .upgradeRequired(minProtocol: 9) }
        try? await Task.sleep(for: .milliseconds(80))
        #expect(factory.opened.count == 1)
        conn.stop()
    }

    @Test("断线后自动重连，重新握手")
    func reconnect() async {
        let conn = make()
        var readyCount = 0
        conn.onReady = { readyCount += 1 }
        conn.start()
        await eventually("开了连接") { factory.opened.count == 1 }
        factory.opened[0].channel.push(#"{"type":"hello_ok","protocol":6,"serverTime":1}"#)
        await eventually("就绪") { conn.status.isReady }

        factory.opened[0].channel.close() // 服务端断了
        await eventually("重连") { factory.opened.count == 2 }
        await eventually("重连后又发了 hello") { !factory.opened[1].channel.sent.isEmpty }
        factory.opened[1].channel.push(#"{"type":"hello_ok","protocol":6,"serverTime":1}"#)
        await eventually("再次就绪") { readyCount == 2 }
        conn.stop()
    }

    @Test("拿不到地址（比如换票据失败）也会重试")
    func urlFailure() async {
        let failures = Counter()
        let conn = SocketConnection(
            app: .ios, appVersion: "0.1.0", factory: factory, delay: { _ in .milliseconds(10) },
            url: {
                if failures.next() < 2 { throw URLError(.notConnectedToInternet) }
                return URL(string: "ws://localhost/x")!
            }
        )
        conn.start()
        await eventually("第 3 次拿到地址并连上") { factory.opened.count == 1 }
        conn.stop()
    }

    @Test("心跳超时：主动断开并重连")
    func heartbeatTimeout() async {
        let conn = make(heartbeat: .milliseconds(20))
        conn.start()
        await eventually("开了连接") { factory.opened.count == 1 }
        factory.opened[0].channel.push(#"{"type":"hello_ok","protocol":6,"serverTime":1}"#)
        // 一直不回 pong
        await eventually("心跳超时后重连") { factory.opened.count >= 2 }
        #expect(factory.opened[0].channel.closed)
        conn.stop()
    }

    @Test("重连间隔：1、2、4……最多 30 秒")
    func delays() {
        #expect((1...7).map { retryDelay(attempt: $0) } == [1, 2, 4, 8, 16, 30, 30].map { .seconds($0) })
    }
}

final class Counter: @unchecked Sendable {
    private let lock = NSLock()
    private var n = 0
    func next() -> Int { lock.withLock { defer { n += 1 }; return n } }
}
