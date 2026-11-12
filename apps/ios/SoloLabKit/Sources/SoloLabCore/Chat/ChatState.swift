import SoloLabProtocol

/// 一个 agent 的对话状态：把服务端推来的 chat.* 消息一条条应用到消息列表上。
///
/// 照 apps/web/src/lib/chat-state.ts 翻译，纯值类型，不碰网络和界面。
/// 两边的行为用 fixtures/chat 里的同一批样例检查。
public struct ChatState: Equatable, Sendable {
    /// 按 seq 从小到大。
    public var messages: [ChatMessage]
    /// 最近一次发送 / 重试被拒绝的原因（比如正在生成），显示一下就清掉。
    public var notice: ChatError?

    public init(messages: [ChatMessage] = [], notice: ChatError? = nil) {
        self.messages = messages
        self.notice = notice
    }

    /// 应用一条服务端消息。不是 chat.* 的消息原样忽略。
    public mutating func apply(_ message: ServerMessage) {
        switch message {
        case .chatHistory(let e):
            upsert(e.messages)
        case .chatMessage(let e):
            upsert([e.message])
        case .chatDelta(let e):
            update(e.messageId) { $0.parts = applyDelta($0.parts, kind: e.kind, text: e.text) }
        case .chatTool(let e):
            update(e.messageId) { $0.parts = applyToolPart($0.parts, part: e.part) }
        case .chatDone(let e):
            update(e.messageId) {
                $0.status = ChatStatus(rawValue: e.status.rawValue)
                $0.error = e.error
                $0.usage = e.usage
            }
        case .chatRemoved(let e):
            messages.removeAll { $0.id == e.messageId }
        case .chatRejected(let e):
            notice = e.error
        default:
            break
        }
    }

    /// 断线重连后从哪个 seq 之后开始补。
    /// 断线时还在生成的回复，最终文字和状态可能变了，所以从它前面开始补，把它也重新拿一遍。
    public var syncFrom: Int {
        if let unfinished = messages.first(where: { $0.status == .streaming }) {
            return unfinished.seq - 1
        }
        return messages.last?.seq ?? 0
    }

    /// 主对话里有没有正在生成的回复：生成中不能再发，主按钮变成停止。
    /// 工作 agent 在做任务（任务会话在生成）不算。
    public var isGenerating: Bool {
        messages.contains { $0.status == .streaming && $0.sessionId == mainSessionId }
    }

    /// 主对话的最后一条（「重新生成」只对它）。
    public var lastMainMessage: ChatMessage? {
        messages.last { $0.sessionId == mainSessionId }
    }

    private mutating func upsert(_ incoming: [ChatMessage]) {
        var byId = Dictionary(messages.map { ($0.id, $0) }, uniquingKeysWith: { _, new in new })
        for m in incoming { byId[m.id] = m }
        messages = byId.values.sorted { $0.seq < $1.seq }
    }

    private mutating func update(_ id: String, _ change: (inout ChatMessage) -> Void) {
        guard let index = messages.firstIndex(where: { $0.id == id }) else { return }
        change(&messages[index])
    }
}
