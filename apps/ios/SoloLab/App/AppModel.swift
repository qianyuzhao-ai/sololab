import SoloLabCore
import SoloLabProtocol
import SwiftUI

/// 整个 App 共用的东西：环境、登录状态、全局事件。在 SoloLabApp 里建一份，放进 Environment。
@MainActor
@Observable
final class AppModel {
    let environment: AppEnvironment
    let session: SessionStore
    /// 登录后才有。退出登录就关掉。
    private(set) var events: UserEventsStore?

    /// 引导最后一页显示刚建好的主 agent 的名字和颜色。
    var onboardingAgentName = "管家"
    var onboardingAgentColor = AgentColor.purple

    @ObservationIgnored private let network = NetworkMonitor()
    /// 本地缓存：没网也能看历史。一个服务端一个文件，退出登录清空。打不开就不用缓存，App 照常能用。
    @ObservationIgnored let cache: LocalCache?

    init(environment: AppEnvironment, tokens: (any TokenStore)? = nil, transport: any HTTPTransport = URLSessionTransport(),
         cache: LocalCache? = nil) {
        self.environment = environment
        self.cache = cache ?? (try? LocalCache.onDisk(name: environment.apiBase.host() ?? "unknown"))
        // 钥匙串按服务端分开存：本地和 staging 是两个账号，切 Scheme 不会串号
        let store = tokens ?? KeychainTokenStore(account: "session@\(environment.apiBase.host() ?? "unknown")")
        let relay = UnauthorizedRelay()
        let api = APIClient(environment: environment, tokens: store, transport: transport) {
            Task { @MainActor in relay.fire() }
        }
        session = SessionStore(api: api)
        relay.handler = { [weak self] in self?.session.signedOut() }
        network.start { [weak self] in self?.events?.connection.reconnectNow() }
    }

    /// 登录状态变了：登录后开全局连接，退出后关掉。
    func syncEvents() {
        switch session.state {
        case .signedIn where events == nil:
            let events = UserEventsStore(api: session.api, app: Self.clientApp, appVersion: Self.appVersion, cache: cache)
            self.events = events
            events.start()
            Task { await events.refreshAgents() }
        case .signedOut:
            events?.stop()
            events = nil
            // 退出登录（或者登录过期）：缓存的对话不能留给下一个登录的人
            cache?.clear()
        case .checking:
            events?.stop()
            events = nil
        default:
            break
        }
    }

    /// 打开一个 agent 的对话。
    func makeChat(agentId: String) -> ChatStore {
        ChatStore(api: session.api, agentId: agentId, app: Self.clientApp, appVersion: Self.appVersion, cache: cache)
    }

    /// App 回到前台：马上重连，补上后台期间错过的东西。
    func becameActive() {
        events?.start()
        events?.connection.reconnectNow()
        Task { await session.refreshMe() }
    }

    /// App 进后台：主动断开。iOS 过几秒也会掐掉连接，自己先断干净。
    func enteredBackground() {
        events?.stop()
    }

    static var clientApp: ClientApp {
        UIDevice.current.userInterfaceIdiom == .pad ? .ipados : .ios
    }

    static var appVersion: String {
        Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "0.0.0"
    }
}

/// APIClient 在后台线程收到 401，转回主线程让登录状态变成未登录。
@MainActor
private final class UnauthorizedRelay {
    var handler: () -> Void = {}
    func fire() { handler() }
}
