import SoloLabCore
import SoloLabProtocol
import Testing

@Suite("工具和任务的展示")
struct PresentationTests {
    @Test("工具名：内置用中文，MCP 用 displayName，其余原名")
    func label() {
        #expect(ToolPresentation.label(ToolPart(toolCallId: "1", toolName: "recall", state: .done)) == "查找记忆")
        #expect(ToolPresentation.label(ToolPart(toolCallId: "1", toolName: "mcp_x", displayName: "GitHub · search", state: .done)) == "GitHub · search")
        #expect(ToolPresentation.label(ToolPart(toolCallId: "1", toolName: "weird", state: .done)) == "weird")
    }

    @Test("摘要：字符串和数字连起来，超长截断")
    func summary() {
        #expect(ToolPresentation.summary(.object(["q": .string("天气"), "limit": .number(5), "x": .bool(true)])) == "5、天气")
        #expect(ToolPresentation.summary(.string("x")) == "")
        let long = ToolPresentation.summary(.object(["q": .string(String(repeating: "长", count: 50))]))
        #expect(long.count == 40 && long.hasSuffix("…"))
    }

    @Test("耗时", arguments: [(50, "<0.1s"), (1234, "1.2s"), (42_000, "42s"), (125_000, "2分5秒")])
    func duration(ms: Int, text: String) {
        #expect(ToolPresentation.duration(ms: ms) == text)
    }

    @Test("delegate 成功才变成任务卡片")
    func delegate() {
        let part = ToolPart(toolCallId: "1", toolName: "delegate",
                            input: .object(["agent_id": .string("w1"), "brief": .string("查天气")]),
                            state: .done, output: .object(["taskId": .string("t1")]))
        #expect(TaskPresentation.delegate(part) == .init(agentId: "w1", brief: "查天气", taskId: "t1"))
        var running = part
        running.state = .running
        #expect(TaskPresentation.delegate(running) == nil)
    }

    @Test("任务预览去掉 Markdown 符号")
    func detail() {
        let task = TaskView(id: "t", fromAgentId: "m", toAgentId: "w", brief: "", expectedOutput: "",
                            status: .done, result: "## 结论\n**晴**，`18` 度", createdAt: 0, updatedAt: 0)
        #expect(TaskPresentation.detail(task) == "结论 晴，18 度")
    }
}
