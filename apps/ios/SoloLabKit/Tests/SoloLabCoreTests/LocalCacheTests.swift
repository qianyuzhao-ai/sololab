import Foundation
import SoloLabCore
import SoloLabProtocol
import Testing

func message(_ id: String, seq: Int, text: String = "你好", agent: String = "a", status: ChatStatus = .done) -> ChatMessage {
    ChatMessage(id: id, seq: seq, sessionId: mainSessionId, role: .user, parts: [.text(TextPart(text: text))],
                status: status, createdAt: 0)
}

@MainActor
@Suite("本地缓存")
struct LocalCacheTests {
    @Test("存消息：按 seq 排，同 id 更新不重复，按 agent 分开")
    func messages() {
        let cache = LocalCache.inMemory()
        cache.save([message("b", seq: 2), message("a", seq: 1)], agentId: "x")
        cache.save([message("b", seq: 2, text: "改了")], agentId: "x")
        cache.save([message("c", seq: 1)], agentId: "y")
        #expect(cache.messages(agentId: "x").map(\.id) == ["a", "b"])
        #expect(cache.messages(agentId: "x").last.map { partsText($0.parts) } == "改了")
        #expect(cache.messages(agentId: "y").map(\.id) == ["c"])

        cache.removeMessage(id: "a", agentId: "x")
        #expect(cache.messages(agentId: "x").map(\.id) == ["b"])
    }

    @Test("每个 agent 只留最近 500 条")
    func trim() {
        let cache = LocalCache.inMemory()
        cache.save((1...520).map { message("m\($0)", seq: $0) }, agentId: "x")
        let kept = cache.messages(agentId: "x")
        #expect(kept.count == LocalCache.messageLimit)
        #expect(kept.first?.seq == 21)
    }

    @Test("小块数据整份存取；退出登录全部清空")
    func values() {
        let cache = LocalCache.inMemory()
        let agents = [AgentView(id: "a", name: "小助手", color: .purple, isPrimary: true, createdAt: 0)]
        cache.set(agents, key: "agents")
        cache.set(agents + agents, key: "agents")
        #expect(cache.value([AgentView].self, key: "agents")?.count == 2)
        cache.save([message("m", seq: 1)], agentId: "a")

        cache.clear()
        #expect(cache.value([AgentView].self, key: "agents") == nil)
        #expect(cache.messages(agentId: "a").isEmpty)
    }
}
