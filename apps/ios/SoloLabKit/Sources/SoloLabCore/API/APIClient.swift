import Foundation
import SoloLabProtocol

/// iOS App 每个请求都带的来源。服务端在 staging 上只认两个 App 的来源（apps/server/src/client-origin.ts）。
public let iosOrigin = "sololab-ios://app"

/// 接口出错。界面按这个决定怎么提示。
public enum APIError: Error, Equatable, Sendable {
    /// 没登录或登录过期了，要回登录页。
    case unauthorized
    /// 服务端返回了错误。code 是 Better Auth 这类接口带的错误码（比如 OTP_EXPIRED）。
    case server(status: Int, code: String?, message: String)
    /// 连不上服务端。
    case network(String)
    /// 返回的内容对不上协议。
    case decoding(String)

    /// 给人看的一句话。
    public var message: String {
        switch self {
        case .unauthorized: "登录已过期，请重新登录"
        case .server(_, _, let message): message
        case .network: "连不上服务端，检查一下网络"
        case .decoding: "服务端返回的内容看不懂，可能需要更新 App"
        }
    }
}

/// 调自家接口的客户端：加上来源和登录头，按协议里的类型解码。
public final class APIClient: Sendable {
    public let environment: AppEnvironment
    let tokens: any TokenStore
    let transport: any HTTPTransport
    /// 收到 401 时调用（token 已经清掉了），让界面回到登录页。
    let onUnauthorized: @Sendable () -> Void

    public init(
        environment: AppEnvironment,
        tokens: any TokenStore,
        transport: any HTTPTransport = URLSessionTransport(),
        onUnauthorized: @escaping @Sendable () -> Void = {}
    ) {
        self.environment = environment
        self.tokens = tokens
        self.transport = transport
        self.onUnauthorized = onUnauthorized
    }

    public var hasToken: Bool { tokens.load() != nil }

    // MARK: - 具体接口

    public func me() async throws(APIError) -> MeResponse {
        try await request("GET", "/api/me")
    }

    public func agents() async throws(APIError) -> AgentListResponse {
        try await request("GET", "/api/agents")
    }

    /// 一个任务的详情。agentId 是执行它的工作 agent。
    public func task(agentId: String, taskId: String) async throws(APIError) -> TaskView {
        try await request("GET", "/api/agents/\(agentId)/tasks/\(taskId)")
    }

    /// 连 WebSocket 前换一张 60 秒的票据（原生 WebSocket 也能加请求头，但服务端按票据认人，跟 Mac 一致）。
    public func socketTicket() async throws(APIError) -> SocketTicketResponse {
        try await request("POST", "/api/ws-ticket")
    }

    /// WebSocket 地址：http → ws、https → wss，带上票据。
    public func socketURL(path: String) async throws(APIError) -> URL {
        let ticket = try await socketTicket().ticket
        guard var parts = URLComponents(url: environment.apiBase.appending(path: path), resolvingAgainstBaseURL: false)
        else { throw .network("地址不对：\(path)") }
        parts.scheme = parts.scheme == "https" ? "wss" : "ws"
        parts.queryItems = [URLQueryItem(name: "ticket", value: ticket)]
        guard let url = parts.url else { throw .network("地址不对：\(path)") }
        return url
    }

    // MARK: - 通用

    /// 发请求并按 T 解码。T 是 EmptyResponse 时不解码。
    public func request<T: Decodable>(
        _ method: String, _ path: String, body: (any Encodable)? = nil
    ) async throws(APIError) -> T {
        let (data, _) = try await send(method, path, body: body)
        if T.self == EmptyResponse.self, let empty = EmptyResponse() as? T { return empty }
        do {
            return try JSONDecoder().decode(T.self, from: data)
        } catch {
            throw .decoding(String(describing: error))
        }
    }

    /// 发请求，返回原始内容和响应头（登录要读 set-auth-token）。
    func send(_ method: String, _ path: String, body: (any Encodable)?) async throws(APIError) -> (Data, HTTPURLResponse) {
        var req = URLRequest(url: environment.apiBase.appending(path: path))
        req.httpMethod = method
        req.setValue(iosOrigin, forHTTPHeaderField: "Origin")
        req.setValue("application/json", forHTTPHeaderField: "Accept")
        if let token = tokens.load() {
            req.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        }
        if let body {
            req.setValue("application/json", forHTTPHeaderField: "Content-Type")
            do {
                req.httpBody = try JSONEncoder().encode(body)
            } catch {
                throw .decoding("请求内容编码失败：\(error)")
            }
        }

        let data: Data
        let response: HTTPURLResponse
        do {
            (data, response) = try await transport.send(req)
        } catch {
            throw .network(String(describing: error))
        }

        switch response.statusCode {
        case 200..<300:
            return (data, response)
        case 401:
            tokens.save(nil)
            onUnauthorized()
            throw .unauthorized
        default:
            let body = try? JSONDecoder().decode(ErrorBody.self, from: data)
            throw .server(
                status: response.statusCode,
                code: body?.code,
                message: body?.message ?? "请求失败（\(response.statusCode)）"
            )
        }
    }
}

/// 不需要返回内容的接口用它。
public struct EmptyResponse: Decodable, Sendable {
    public init() {}
}

/// 服务端错误的通用格式：自家接口给 message，Better Auth 给 code + message。
struct ErrorBody: Decodable {
    let code: String?
    let message: String?
}
