import SoloLabProtocol

/// UserDO 推来的全局事件怎么处理。纯函数，照 apps/web/src/lib/user-events.ts。
public enum UserEvents {
    /// snapshot 整个换掉；activity 只改那一个 agent，没带预览就沿用之前的。
    public static func applyActivity(_ map: [String: AgentActivity], _ event: ServerMessage) -> [String: AgentActivity] {
        switch event {
        case .userSnapshot(let s):
            return Dictionary(s.agents.map { ($0.agentId, $0) }, uniquingKeysWith: { _, b in b })
        case .userActivity(let a):
            var next = map
            var activity = a.activity
            activity.preview = activity.preview ?? map[activity.agentId]?.preview
            next[activity.agentId] = activity
            return next
        default:
            return map
        }
    }

    /// snapshot 整个换掉；user.task 更新那一个（旧的不覆盖新的）。
    public static func applyTask(_ map: [String: TaskView], _ event: ServerMessage) -> [String: TaskView] {
        switch event {
        case .userSnapshot(let s):
            return Dictionary(s.tasks.map { ($0.id, $0) }, uniquingKeysWith: { _, b in b })
        case .userTask(let t):
            if let prev = map[t.task.id], prev.updatedAt > t.task.updatedAt { return map }
            var next = map
            next[t.task.id] = t.task
            return next
        default:
            return map
        }
    }

    /// 侧栏顺序，跟 Mac 一样：置顶的按置顶先后排在最上面；其余的主 agent 在前。
    public static func sidebarOrder(_ agents: [AgentView]) -> (pinned: [AgentView], rest: [AgentView]) {
        let pinned = agents.filter { $0.pinnedAt != nil }.sorted { ($0.pinnedAt ?? 0) < ($1.pinnedAt ?? 0) }
        // 稳定排序：主 agent 在前，其余保持服务端给的顺序
        let rest = agents.filter { $0.pinnedAt == nil }.enumerated()
            .sorted { ($0.element.isPrimary ? 0 : 1, $0.offset) < ($1.element.isPrimary ? 0 : 1, $1.offset) }
            .map(\.element)
        return (pinned, rest)
    }

    /// 还没结束的任务状态。
    public static let activeTaskStatuses: Set<TaskStatus> = [.pending, .running, .needsInput]

    /// 某个工作 agent 有没有没做完的任务。
    public static func hasActiveTask(_ tasks: [String: TaskView], agentId: String) -> Bool {
        tasks.values.contains { $0.toAgentId == agentId && activeTaskStatuses.contains($0.status) }
    }

    /// agent 的状态：有没做完的任务是「进行中」，在跟你聊是「正在回复」。
    public static func statusLabel(agentId: String, tasks: [String: TaskView], activity: [String: AgentActivity]) -> String? {
        if hasActiveTask(tasks, agentId: agentId) { return "进行中" }
        if activity[agentId]?.busy == true { return "正在回复" }
        return nil
    }
}
