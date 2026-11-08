import SoloLabCore
import SoloLabProtocol
import Testing

@Suite("全局事件")
struct UserEventsTests {
    func agent(_ id: String, primary: Bool = false, pinned: Int? = nil) -> AgentView {
        AgentView(id: id, name: id, color: .blue, isPrimary: primary, pinnedAt: pinned, createdAt: 0)
    }

    func task(_ id: String, to: String, status: TaskStatus, updated: Int = 1) -> TaskView {
        TaskView(id: id, fromAgentId: "main", toAgentId: to, brief: "", expectedOutput: "", status: status,
                 createdAt: 0, updatedAt: updated)
    }

    @Test("侧栏顺序：置顶的按先后在最上面，其余主 agent 在前")
    func order() {
        let order = UserEvents.sidebarOrder([
            agent("w1"), agent("p2", pinned: 20), agent("main", primary: true), agent("p1", pinned: 10), agent("w2"),
        ])
        #expect(order.pinned.map(\.id) == ["p1", "p2"])
        #expect(order.rest.map(\.id) == ["main", "w1", "w2"])
    }

    @Test("activity 没带预览就沿用之前的")
    func activityKeepsPreview() {
        let preview = MessagePreview(role: .assistant, text: "好的", at: 1)
        var map = UserEvents.applyActivity([:], .userSnapshot(ServerUserSnapshot(
            agents: [AgentActivity(agentId: "a", busy: false, preview: preview)], tasks: [])))
        map = UserEvents.applyActivity(map, .userActivity(ServerUserActivity(
            activity: AgentActivity(agentId: "a", busy: true, preview: nil))))
        #expect(map["a"]?.busy == true)
        #expect(map["a"]?.preview == preview)
    }

    @Test("旧的任务更新不覆盖新的")
    func taskOrdering() {
        var map = UserEvents.applyTask([:], .userTask(ServerUserTask(task: task("t", to: "w", status: .done, updated: 5))))
        map = UserEvents.applyTask(map, .userTask(ServerUserTask(task: task("t", to: "w", status: .running, updated: 3))))
        #expect(map["t"]?.status == .done)
    }

    @Test("状态文字：有没做完的任务优先显示「进行中」")
    func label() {
        let tasks = ["t": task("t", to: "w", status: .needsInput)]
        let activity = ["w": AgentActivity(agentId: "w", busy: true, preview: nil),
                        "m": AgentActivity(agentId: "m", busy: true, preview: nil)]
        #expect(UserEvents.statusLabel(agentId: "w", tasks: tasks, activity: activity) == "进行中")
        #expect(UserEvents.statusLabel(agentId: "m", tasks: tasks, activity: activity) == "正在回复")
        #expect(UserEvents.statusLabel(agentId: "x", tasks: tasks, activity: activity) == nil)
    }
}

@MainActor
@Suite("全局事件 + 缓存")
struct UserEventsCacheTests {
    @Test("先显示缓存里的 agent 和预览；拉到新列表写回缓存")
    func cached() async {
        let cache = LocalCache.inMemory()
        cache.set([AgentView(id: "old", name: "旧", color: .blue, isPrimary: true, createdAt: 0)], key: "agents")
        cache.set(["old": AgentActivity(agentId: "old", busy: false, preview: MessagePreview(role: .assistant, text: "上次说到", at: 1))], key: "activity")
        let stub = StubTransport([.init(status: 200, body: #"{"agents":[{"id":"new","name":"新","color":"red","isPrimary":true,"pinnedAt":null,"createdAt":0}]}"#)])
        let api = APIClient(environment: testEnvironment, tokens: InMemoryTokenStore("tok"), transport: stub)
        let store = UserEventsStore(api: api, app: .ios, appVersion: "0.1.0", cache: cache, factory: FakeFactory())

        #expect(store.agents.map(\.id) == ["old"])
        #expect(store.loaded)
        #expect(store.activity["old"]?.preview?.text == "上次说到")

        await store.refreshAgents()
        #expect(store.agents.map(\.id) == ["new"])
        #expect(cache.value([AgentView].self, key: "agents")?.map(\.id) == ["new"])
    }
}
