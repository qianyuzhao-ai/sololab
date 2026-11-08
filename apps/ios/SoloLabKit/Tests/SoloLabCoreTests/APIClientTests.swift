import Foundation
import SoloLabCore
import Testing

@Suite("接口客户端")
struct APIClientTests {
    @Test("每个请求都带 iOS 来源和登录头")
    func headers() async throws {
        let stub = StubTransport([.init(status: 200, body: #"{"agents":[]}"#)])
        let api = APIClient(environment: testEnvironment, tokens: InMemoryTokenStore("tok"), transport: stub)
        _ = try await api.agents()
        let req = try #require(stub.lastRequest)
        #expect(req.url?.absoluteString == "http://localhost:8787/api/agents")
        #expect(req.value(forHTTPHeaderField: "Origin") == "sololab-ios://app")
        #expect(req.value(forHTTPHeaderField: "Authorization") == "Bearer tok")
    }

    @Test("401：清掉 token，通知界面回登录页")
    func unauthorized() async {
        let tokens = InMemoryTokenStore("tok")
        let flag = Flag()
        let api = APIClient(
            environment: testEnvironment, tokens: tokens,
            transport: StubTransport([.init(status: 401, body: "{}")]),
            onUnauthorized: { flag.set() }
        )
        await #expect(throws: APIError.unauthorized) { try await api.me() }
        #expect(tokens.load() == nil)
        #expect(flag.value)
    }

    @Test("服务端错误带上错误码和说明")
    func serverError() async {
        let api = APIClient(
            environment: testEnvironment, tokens: InMemoryTokenStore(),
            transport: StubTransport([.init(status: 404, body: #"{"message":"找不到这个 agent"}"#)])
        )
        await #expect(throws: APIError.server(status: 404, code: nil, message: "找不到这个 agent")) {
            try await api.agents()
        }
    }

    @Test("WebSocket 地址：http 换成 ws，带上票据")
    func socketURL() async throws {
        let stub = StubTransport([.init(status: 200, body: #"{"ticket":"abc.def","expiresAt":1}"#)])
        let api = APIClient(environment: testEnvironment, tokens: InMemoryTokenStore("tok"), transport: stub)
        let url = try await api.socketURL(path: "/api/me/ws")
        #expect(url.absoluteString == "ws://localhost:8787/api/me/ws?ticket=abc.def")
        #expect(stub.lastRequest?.httpMethod == "POST")
    }
}

@Suite("邮箱验证码登录")
struct AuthServiceTests {
    @Test("登录成功：从 set-auth-token 拿 token 存起来")
    func signIn() async throws {
        let tokens = InMemoryTokenStore()
        let stub = StubTransport([.init(status: 200, body: #"{"token":"x"}"#, headers: ["set-auth-token": "session-1"])])
        let auth = AuthService(api: APIClient(environment: testEnvironment, tokens: tokens, transport: stub))
        try await auth.signIn(email: " a@b.co ", code: "123456")
        #expect(tokens.load() == "session-1")
        let body = try #require(stub.lastRequest?.httpBody)
        let json = try JSONSerialization.jsonObject(with: body) as? [String: String]
        #expect(json == ["email": "a@b.co", "otp": "123456"])
    }

    @Test("验证码错误码翻成验证码页的状态", arguments: [
        ("OTP_EXPIRED", AuthService.CodeError.expired),
        ("TOO_MANY_ATTEMPTS", .locked),
        ("INVALID_OTP", .wrong),
    ])
    func codeErrors(code: String, expected: AuthService.CodeError) async {
        let stub = StubTransport([.init(status: 400, body: #"{"code":"\#(code)","message":"x"}"#)])
        let auth = AuthService(api: APIClient(environment: testEnvironment, tokens: InMemoryTokenStore(), transport: stub))
        await #expect(throws: expected) { try await auth.signIn(email: "a@b.co", code: "000000") }
    }

    @Test("发太频繁")
    func rateLimited() {
        #expect(AuthService.sendErrorMessage(.server(status: 429, code: nil, message: "")) == "发得太频繁了，等一分钟再试")
    }

    @Test("验证码只留数字，最多 6 位")
    func normalize() {
        #expect(AuthService.normalizeCode("482 916") == "482916")
        #expect(AuthService.normalizeCode("12a3456789") == "123456")
        #expect(AuthService.normalizeCode("１２３") == "")
    }

    @Test("邮箱格式")
    func email() {
        #expect(AuthService.isEmail(" hugo@example.com "))
        #expect(!AuthService.isEmail("hugo@"))
        #expect(!AuthService.isEmail("a b@c.d"))
    }
}

final class Flag: @unchecked Sendable {
    private let lock = NSLock()
    private var _value = false
    var value: Bool { lock.withLock { _value } }
    func set() { lock.withLock { _value = true } }
}
