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

    public init(api: APIClient, app: ClientApp, appVersion: String, factory: any WebSocketFactory = URLSessionWebSocketFactory()) {
        self.api = api
        self.connection = SocketConnection(app: app, appVersion: appVersion, factory: factory) {
            try await api.socketURL(path: "/api/me/ws")
        }
        connection.onReady = { [weak self] in
            self?.connection.send(.userSync(ClientUserSync()))
            // 断线期间可能改过 agent（比如在 Mac 上新建了一个），重连后重新拉一次
            Task { await self?.refreshAgents() }
        }
        connection.onEvent = { [weak self] in self?.handle($0) }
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
        if case .userChanged(let c) = event, c.topic == .agents {
            Task { await refreshAgents() }
        }
    }
}
