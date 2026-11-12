import Foundation
import Observation
import SoloLabProtocol

/// 连接现在怎么样了。界面按这个显示「连接中」「已断开，3 秒后重连」这类提示。
public enum ConnectionStatus: Equatable, Sendable {
    case idle
    case connecting(attempt: Int)
    case handshaking
    /// rtt：最近一次心跳的往返时间，还没量到是 nil。
    case ready(protocol: Int, rtt: Duration?)
    /// App 太老，服务端不支持了。停在这里，提示去更新。
    case upgradeRequired(minProtocol: Int)
    case disconnected(retryIn: Duration)

    public var isReady: Bool {
        if case .ready = self { return true }
        return false
    }
}

/// 第 n 次重连前等多久：1s、2s、4s……最多 30s。跟 Mac 端一样。
public func retryDelay(attempt: Int) -> Duration {
    .seconds(min(1 << min(max(attempt, 1) - 1, 5), 30))
}

/// 到 UserDO 或某个 AgentDO 的 WebSocket 连接。
///
/// 照 apps/web/src/lib/agent-connection.ts 写：连上后握手、握手成功后定时心跳、
/// 断线自动重连、版本太老时停下来提示更新。只说 packages/protocol 里的协议，不认识的消息一律忽略。
@MainActor
@Observable
public final class SocketConnection {
    public private(set) var status: ConnectionStatus = .idle

    /// 收到业务消息（chat.*、user.*）。握手、心跳这一层自己处理，不往上传。
    @ObservationIgnored public var onEvent: (ServerMessage) -> Void = { _ in }
    /// 每次握手成功（包括断线重连后）都会调用，对话那一层在这里按 seq 补消息。
    @ObservationIgnored public var onReady: () -> Void = {}

    @ObservationIgnored private let url: @Sendable () async throws -> URL
    @ObservationIgnored private let factory: any WebSocketFactory
    @ObservationIgnored private let app: ClientApp
    @ObservationIgnored private let appVersion: String
    @ObservationIgnored private let heartbeat: Duration
    @ObservationIgnored private let delay: @Sendable (Int) -> Duration

    @ObservationIgnored private var runTask: Task<Void, Never>?
    @ObservationIgnored private var channel: (any WebSocketChannel)?
    @ObservationIgnored private var lastPong = ContinuousClock.now
    @ObservationIgnored private var pingSeq = 0

    /// - Parameters:
    ///   - url: 每次连之前现取地址（要先换票据，票据 60 秒就过期）。
    ///   - heartbeat: 心跳间隔，默认 15 秒。测试时调小。
    ///   - delay: 第 n 次重连前等多久。测试时调小。
    public init(
        app: ClientApp,
        appVersion: String,
        factory: any WebSocketFactory = URLSessionWebSocketFactory(),
        heartbeat: Duration = .seconds(15),
        delay: @escaping @Sendable (Int) -> Duration = retryDelay(attempt:),
        url: @escaping @Sendable () async throws -> URL
    ) {
        self.app = app
        self.appVersion = appVersion
        self.factory = factory
        self.heartbeat = heartbeat
        self.delay = delay
        self.url = url
    }

    // MARK: - 生命周期

    public func start() {
        guard runTask == nil else { return }
        runTask = Task { await run() }
    }

    /// 主动断开（比如 App 进后台、退出登录）。之后不会自己重连。
    public func stop() {
        runTask?.cancel()
        runTask = nil
        channel?.close()
        channel = nil
        status = .idle
    }

    /// 网络恢复、App 回到前台时调：正在等重连的话不等了，马上连。
    public func reconnectNow() {
        switch status {
        case .disconnected, .idle:
            stop()
            start()
        default:
            break
        }
    }

    /// 发一条业务消息。还没握手成功就发不出去，返回 false。
    @discardableResult
    public func send(_ message: ClientMessage) -> Bool {
        guard status.isReady, let channel, let text = try? ProtocolCodec.encode(message) else { return false }
        Task { try? await channel.send(text) }
        return true
    }

    // MARK: - 内部

    private enum Outcome { case upgrade, closed(wasReady: Bool) }

    private func run() async {
        var attempt = 0
        while !Task.isCancelled {
            attempt += 1
            status = .connecting(attempt: attempt)
            let outcome = await session()
            if Task.isCancelled { return }
            switch outcome {
            case .upgrade:
                return
            case .closed(let wasReady):
                // 握手成功过的话，这次断线算第 1 次重连
                if wasReady { attempt = 0 }
            }
            let wait = delay(max(attempt, 1))
            status = .disconnected(retryIn: wait)
            do { try await Task.sleep(for: wait) } catch { return }
        }
    }

    /// 一条连接从开到关的全过程。
    private func session() async -> Outcome {
        let target: URL
        do { target = try await url() } catch { return .closed(wasReady: false) }
        if Task.isCancelled { return .closed(wasReady: false) }

        let ch = factory.open(url: target, origin: iosOrigin)
        channel = ch
        status = .handshaking
        var ready = false
        var beat: Task<Void, Never>?
        defer {
            beat?.cancel()
            ch.close()
            if channel === ch { channel = nil }
        }

        let hello = ClientMessage.hello(ClientHello(protocol: protocolVersion, app: app, appVersion: appVersion))
        guard let text = try? ProtocolCodec.encode(hello), (try? await ch.send(text)) != nil else {
            return .closed(wasReady: false)
        }

        while !Task.isCancelled {
            let raw: String
            do { raw = try await ch.receive() } catch { return .closed(wasReady: ready) }
            guard case .ok(let message) = ProtocolCodec.decodeServerMessage(raw) else { continue }

            switch message {
            case .helloOk(let ok):
                ready = true
                lastPong = .now
                status = .ready(protocol: ok.protocol, rtt: nil)
                beat = startHeartbeat(ch)
                onReady()
            case .pong(let pong):
                lastPong = .now
                if case .ready(let p, _) = status {
                    let rtt = Date().timeIntervalSince1970 * 1000 - Double(pong.sentAt)
                    status = .ready(protocol: p, rtt: .milliseconds(max(0, Int(rtt))))
                }
            case .upgradeRequired(let up):
                status = .upgradeRequired(minProtocol: up.minProtocol)
                return .upgrade
            case .error:
                // 跟 Mac 一样：先不断开
                break
            case .localCall, .localCancel:
                // 本机 MCP 只给 Mac，iOS 不处理
                break
            default:
                onEvent(message)
            }
        }
        return .closed(wasReady: ready)
    }

    private func startHeartbeat(_ ch: any WebSocketChannel) -> Task<Void, Never> {
        let interval = heartbeat
        sendPing(ch)
        return Task { [weak self] in
            while !Task.isCancelled {
                do { try await Task.sleep(for: interval) } catch { return }
                guard let self else { return }
                // 超过两个半心跳周期没收到 pong，认为连接僵死，主动断开触发重连
                if ContinuousClock.now - self.lastPong > interval * 2.5 {
                    ch.close()
                    return
                }
                self.sendPing(ch)
            }
        }
    }

    private func sendPing(_ ch: any WebSocketChannel) {
        pingSeq += 1
        let ping = ClientMessage.ping(ClientPing(id: "p\(pingSeq)", sentAt: Int(Date().timeIntervalSince1970 * 1000)))
        guard let text = try? ProtocolCodec.encode(ping) else { return }
        Task { try? await ch.send(text) }
    }
}
