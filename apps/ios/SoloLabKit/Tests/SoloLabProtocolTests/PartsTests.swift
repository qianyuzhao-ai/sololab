import SoloLabProtocol
import Testing

/// Parts.swift 的几个边角，照 packages/protocol/test/parts.test.ts。
@Suite("消息片段")
struct PartsTests {
    @Test("空文字什么都不加")
    func emptyDelta() {
        let parts: [MessagePart] = [.text(TextPart(text: "a"))]
        #expect(applyDelta(parts, kind: .text, text: "") == parts)
    }

    @Test("只拼正文")
    func text() {
        let parts: [MessagePart] = [
            .reasoning(ReasoningPart(text: "想")),
            .text(TextPart(text: "一")),
            .tool(ToolPart(toolCallId: "c1", toolName: "t", state: .done)),
            .text(TextPart(text: "二")),
        ]
        #expect(partsText(parts) == "一\n\n二")
    }
}
