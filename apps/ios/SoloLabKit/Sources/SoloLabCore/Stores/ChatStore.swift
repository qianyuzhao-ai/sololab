import Foundation
import Observation
import SoloLabProtocol

/// 跟某个 agent 对话：连它的 WebSocket，收发 chat.* 消息，维护消息列表。
/// 照 apps/web/src/lib/use-chat.ts：每次握手成功（包括断线重连）都发一次 chat.sync，按 seq 把缺的补上。
@MainActor
@Observable
public final class ChatStore {
    public let agentId: String
    public private(set) var state = ChatState()
    /// 第一次 chat.history 回来之前不显示空状态，免得闪一下。
    public private(set) var synced = false
    public let connection: SocketConnection
    @ObservationIgnored private let cache: LocalCache?

    /// cache：有的话先显示缓存里的消息，再连服务端从缓存的最大 seq 往后补。没网时也能看历史。
    public init(api: APIClient, agentId: String, app: ClientApp, appVersion: String,
                cache: LocalCache? = nil, factory: any WebSocketFactory = URLSessionWebSocketFactory()) {
        self.agentId = agentId
        self.cache = cache
        state = ChatState(messages: cache?.messages(agentId: agentId) ?? [])
        let path = "/api/agents/\(agentId)/ws"
        connection = SocketConnection(app: app, appVersion: appVersion, factory: factory) {
            try await api.socketURL(path: path)
        }
        connection.onReady = { [weak self] in
            guard let self else { return }
            connection.send(.chatSync(ClientChatSync(afterSeq: state.syncFrom)))
        }
        connection.onEvent = { [weak self] in self?.handle($0) }
    }

    public var messages: [ChatMessage] { state.messages }
    /// 主对话正在生成：发送按钮变成停止。
    public var generating: Bool { state.isGenerating }
    /// 主对话最后一条：只有它能「重新生成」。
    public var lastMain: ChatMessage? { state.lastMainMessage }

    public func start() { connection.start() }
    public func stop() { connection.stop() }

    /// 发一条消息。没连上或者内容是空的返回 false，输入框里的字别清掉。
    @discardableResult
    public func send(_ text: String) -> Bool {
        let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return false }
        state.notice = nil
        return connection.send(.chatSend(ClientChatSend(clientId: UUID().uuidString, text: trimmed)))
    }

    public func stopGenerating() {
        connection.send(.chatStop(ClientChatStop()))
    }

    public func retry() {
        state.notice = nil
        connection.send(.chatRetry(ClientChatRetry()))
    }

    public func clearNotice() { state.notice = nil }

    private func handle(_ event: ServerMessage) {
        // 带 sessionId 的 history 是任务执行过程的分页，这里不处理（任务详情页自己拉）
        if case .chatHistory(let h) = event, h.sessionId != nil { return }
        state.apply(event)
        if case .chatHistory = event { synced = true }
        persist(event)
    }

    /// 写进缓存。流式的每一小段不写（太频繁），等 chat.done 整条写一次。
    private func persist(_ event: ServerMessage) {
        guard let cache else { return }
        switch event {
        case .chatHistory(let h):
            cache.save(h.messages, agentId: agentId)
        case .chatMessage(let m):
            cache.save([m.message], agentId: agentId)
        case .chatDone(let d):
            if let message = state.messages.first(where: { $0.id == d.messageId }) {
                cache.save([message], agentId: agentId)
            }
        case .chatRemoved(let r):
            cache.removeMessage(id: r.messageId, agentId: agentId)
        default:
            break
        }
    }
}
