/// 消息片段的几个帮手函数，照 packages/protocol/src/parts.ts 翻译。
/// 两边的行为用 fixtures/chat 里的同一批样例检查。

/// 主对话的会话 id。
public let mainSessionId = "main"

/// 追加一段文字：最后一个片段是同类就往后接，不是就新开一个。
public func applyDelta(_ parts: [MessagePart], kind: ServerChatDeltaKind, text: String) -> [MessagePart] {
    if text.isEmpty { return parts }
    var out = parts
    switch (kind, out.last) {
    case (.text, .text(let last)):
        out[out.count - 1] = .text(TextPart(text: last.text + text))
    case (.reasoning, .reasoning(let last)):
        out[out.count - 1] = .reasoning(ReasoningPart(text: last.text + text))
    case (.text, _):
        out.append(.text(TextPart(text: text)))
    case (.reasoning, _):
        out.append(.reasoning(ReasoningPart(text: text)))
    case (.unrecognized, _):
        break
    }
    return out
}

/// 更新一个工具片段：按 toolCallId 找到就替换，没有就追加。
public func applyToolPart(_ parts: [MessagePart], part: ToolPart) -> [MessagePart] {
    var out = parts
    if let index = out.firstIndex(where: {
        if case .tool(let p) = $0 { return p.toolCallId == part.toolCallId }
        return false
    }) {
        out[index] = .tool(part)
    } else {
        out.append(.tool(part))
    }
    return out
}

/// 所有正文片段拼起来的纯文字（复制、预览用）。思考过程和工具不算。
public func partsText(_ parts: [MessagePart]) -> String {
    parts.compactMap { if case .text(let p) = $0 { p.text } else { nil } }.joined(separator: "\n\n")
}
