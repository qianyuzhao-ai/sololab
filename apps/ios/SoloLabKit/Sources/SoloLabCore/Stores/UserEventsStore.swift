import Foundation
import Observation
import SoloLabProtocol

/// 全局状态：agent 列表、每个 agent 在干嘛、进行中的任务。
/// 靠一条到 UserDO 的 WebSocket（/api/me/ws）保持最新，登录后一直开着，App 进后台时断开。
@MainActor
@Observable
public final class UserEventsStore {
    public private(set) var agents: [AgentView] = []
    public private(set) var activity: [String: AgentActivity] = [:]
    public private(set) var tasks: [String: TaskView] = [:]
    /// 拉 agent 列表失败的原因，界面上显示一下。
    public private(set) var loadError: String?
    public private(set) var loaded = false

    public let connection: SocketConnection
    @ObservationIgnored private let api: APIClient
    @ObservationIgnored private let cache: LocalCache?

    /// cache：有的话先显示缓存里的 agent 列表、任务和预览，没网时首页也不是空的。
    public init(api: APIClient, app: ClientApp, appVersion: String, cache: LocalCache? = nil,
                factory: any WebSocketFactory = URLSessionWebSocketFactory()) {
        self.api = api
        self.cache = cache
        self.connection = SocketConnection(app: app, appVersion: appVersion, factory: factory) {
            try await api.socketURL(path: "/api/me/ws")
        }
        connection.onReady = { [weak self] in
            self?.connection.send(.userSync(ClientUserSync()))
            // 断线期间可能改过 agent（比如在 Mac 上新建了一个），重连后重新拉一次
            Task { await self?.refreshAgents() }
        }
        connection.onEvent = { [weak self] in self?.handle($0) }
        if let cache {
            agents = cache.value([AgentView].self, key: CacheKey.agents) ?? []
            tasks = cache.value([String: TaskView].self, key: CacheKey.tasks) ?? [:]
            activity = cache.value([String: AgentActivity].self, key: CacheKey.activity) ?? [:]
            loaded = !agents.isEmpty
        }
    }

    public func start() {
        connection.start()
    }

    public func stop() {
        connection.stop()
    }

    public func refreshAgents() async {
        do {
            agents = try await api.agents().agents
            loadError = nil
            cache?.set(agents, key: CacheKey.agents)
        } catch {
            loadError = error.message
        }
        loaded = true
    }

    public var order: (pinned: [AgentView], rest: [AgentView]) { UserEvents.sidebarOrder(agents) }

    public func statusLabel(for agentId: String) -> String? {
        UserEvents.statusLabel(agentId: agentId, tasks: tasks, activity: activity)
    }

    private func handle(_ event: ServerMessage) {
        activity = UserEvents.applyActivity(activity, event)
        tasks = UserEvents.applyTask(tasks, event)
        switch event {
        case .userSnapshot:
            cache?.set(activity, key: CacheKey.activity)
            cache?.set(tasks, key: CacheKey.tasks)
        case .userTask:
            cache?.set(tasks, key: CacheKey.tasks)
        case .userActivity(let a) where a.activity.preview != nil:
            // 只在预览变了时写；忙/不忙来回切太频繁，不值得写盘
            cache?.set(activity, key: CacheKey.activity)
        default:
            break
        }
        if case .userChanged(let c) = event, c.topic == .agents {
            Task { await refreshAgents() }
        }
    }
}

enum CacheKey {
    static let agents = "agents"
    static let tasks = "tasks"
    static let activity = "activity"
}
