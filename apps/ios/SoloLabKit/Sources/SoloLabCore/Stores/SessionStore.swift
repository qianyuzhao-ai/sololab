import Foundation
import Observation
import SoloLabProtocol

/// 登录状态。App 一启动先看钥匙串里有没有 token，有就当已登录，再去服务端确认。
@MainActor
@Observable
public final class SessionStore {
    public enum State: Equatable {
        /// 刚启动，正在确认
        case checking
        case signedOut
        case signedIn
    }

    public private(set) var state: State = .checking
    /// 当前用户和引导进度。网络不通时可能是 nil，连上后再补。
    public private(set) var me: MeResponse?

    public let api: APIClient
    public let auth: AuthService

    public init(api: APIClient) {
        self.api = api
        self.auth = AuthService(api: api)
    }

    /// 启动时调一次。
    public func bootstrap() async {
        guard api.hasToken else {
            state = .signedOut
            return
        }
        state = .signedIn
        await refreshMe()
    }

    public func refreshMe() async {
        do {
            me = try await api.me()
        } catch .unauthorized {
            signedOut()
        } catch {
            // 网络不通：保持已登录，先看缓存，连上了再说
        }
    }

    public func signIn(email: String, code: String) async throws(AuthService.CodeError) {
        try await auth.signIn(email: email, code: code)
        state = .signedIn
        await refreshMe()
    }

    public func signOut() async {
        await auth.signOut()
        signedOut()
    }

    /// 接口返回 401 时（APIClient 的回调）也走这里。
    public func signedOut() {
        me = nil
        state = .signedOut
    }
}
