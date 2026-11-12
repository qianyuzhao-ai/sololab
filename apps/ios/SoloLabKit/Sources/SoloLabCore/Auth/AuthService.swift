import Foundation

/// 邮箱验证码登录。直接调 Better Auth 的接口（跟 Mac 端的 authClient 是同一组）。
public struct AuthService: Sendable {
    /// 验证码位数、最多能试几次、多久后能重发。跟服务端 apps/server/src/auth.ts 一致。
    public static let codeLength = 6
    public static let resendCooldown: Duration = .seconds(60)

    let api: APIClient

    public init(api: APIClient) { self.api = api }

    /// 验证码页的几种错误，照 apps/web/src/lib/login-flow.ts。
    public enum CodeError: Error, Equatable, Sendable {
        case wrong
        case expired
        case locked
        case other(String)

        public var message: String {
            switch self {
            case .wrong: "验证码不对，再看一眼邮件"
            case .expired: "验证码过期了，重新发一个"
            case .locked: "试错太多次了，重新发一个验证码"
            case .other(let message): message
            }
        }
    }

    /// 发验证码。
    public func sendCode(to email: String) async throws(APIError) {
        let _: EmptyResponse = try await api.request(
            "POST", "/api/auth/email-otp/send-verification-otp",
            body: ["email": email.trimmingCharacters(in: .whitespaces), "type": "sign-in"]
        )
    }

    /// 发验证码失败时给人看的话。429 是服务端限流（同一个 IP 一分钟最多发 3 次）。
    public static func sendErrorMessage(_ error: APIError) -> String {
        if case .server(429, _, _) = error { return "发得太频繁了，等一分钟再试" }
        if case .network = error { return error.message }
        return "验证码没发出去，稍后再试"
    }

    /// 用验证码登录。成功后 token 存进钥匙串。
    public func signIn(email: String, code: String) async throws(CodeError) {
        do {
            let (_, response) = try await api.send(
                "POST", "/api/auth/sign-in/email-otp",
                body: ["email": email.trimmingCharacters(in: .whitespaces), "otp": code]
            )
            guard let token = response.value(forHTTPHeaderField: "set-auth-token"), !token.isEmpty else {
                throw CodeError.other("登录成功了，但服务端没给 token")
            }
            api.tokens.save(token)
        } catch let error as CodeError {
            throw error
        } catch let error as APIError {
            throw Self.codeError(error)
        } catch {
            throw .other(String(describing: error))
        }
    }

    /// 退出登录：通知服务端注销这台设备的会话，不管成没成功都清掉本地 token。
    public func signOut() async {
        let _: EmptyResponse? = try? await api.request("POST", "/api/auth/sign-out")
        api.tokens.save(nil)
    }

    static func codeError(_ error: APIError) -> CodeError {
        switch error {
        case .server(_, "OTP_EXPIRED", _): .expired
        case .server(_, "TOO_MANY_ATTEMPTS", _): .locked
        case .server(_, _, _), .unauthorized: .wrong
        case .network, .decoding: .other(error.message)
        }
    }

    /// 只留数字，最多 6 位。粘贴「482 916」这种带空格的也能用。
    public static func normalizeCode(_ input: String) -> String {
        String(input.filter(\.isASCII).filter(\.isNumber).prefix(codeLength))
    }

    /// 简单检查邮箱格式。真正有没有这个邮箱，以收没收到验证码为准。
    public static func isEmail(_ value: String) -> Bool {
        value.trimmingCharacters(in: .whitespaces)
            .wholeMatch(of: /[^\s@]+@[^\s@]+\.[^\s@]+/) != nil
    }
}
