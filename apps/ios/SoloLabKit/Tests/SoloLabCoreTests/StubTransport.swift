import Foundation
import SoloLabCore

/// 假的 HTTP：按顺序返回预先排好的响应，并记下收到的请求。
final class StubTransport: HTTPTransport, @unchecked Sendable {
    struct Reply {
        var status: Int
        var body: String
        var headers: [String: String] = [:]
    }

    private let lock = NSLock()
    private var replies: [Reply]
    private(set) var requests: [URLRequest] = []

    init(_ replies: [Reply]) { self.replies = replies }

    func send(_ request: URLRequest) async throws -> (Data, HTTPURLResponse) {
        let reply: Reply = lock.withLock {
            requests.append(request)
            return replies.isEmpty ? Reply(status: 500, body: "{}") : replies.removeFirst()
        }
        let response = HTTPURLResponse(
            url: request.url!, statusCode: reply.status, httpVersion: nil, headerFields: reply.headers
        )!
        return (Data(reply.body.utf8), response)
    }

    var lastRequest: URLRequest? { lock.withLock { requests.last } }
}

let testEnvironment = AppEnvironment(name: "测试", apiBase: URL(string: "http://localhost:8787")!)
