import Foundation

/// 一条 WebSocket 连接的最小接口。正式用 URLSessionWebSocketTask，测试换成假的。
public protocol WebSocketChannel: AnyObject, Sendable {
    func send(_ text: String) async throws
    /// 等下一条文字消息。连接断了会抛错。
    func receive() async throws -> String
    func close()
}

/// 开连接的工厂。
public protocol WebSocketFactory: Sendable {
    func open(url: URL, origin: String) -> any WebSocketChannel
}

public struct URLSessionWebSocketFactory: WebSocketFactory {
    let session: URLSession

    public init(session: URLSession = .shared) { self.session = session }

    public func open(url: URL, origin: String) -> any WebSocketChannel {
        var request = URLRequest(url: url)
        request.setValue(origin, forHTTPHeaderField: "Origin")
        let task = session.webSocketTask(with: request)
        // 服务端一条 chat.history 可能很大（几百条消息），默认 1MB 不够
        task.maximumMessageSize = 16 * 1024 * 1024
        task.resume()
        return URLSessionChannel(task: task)
    }
}

final class URLSessionChannel: WebSocketChannel, @unchecked Sendable {
    let task: URLSessionWebSocketTask

    init(task: URLSessionWebSocketTask) { self.task = task }

    func send(_ text: String) async throws {
        try await task.send(.string(text))
    }

    func receive() async throws -> String {
        switch try await task.receive() {
        case .string(let text): return text
        case .data(let data): return String(decoding: data, as: UTF8.self)
        @unknown default: return ""
        }
    }

    func close() {
        task.cancel(with: .normalClosure, reason: nil)
    }
}
