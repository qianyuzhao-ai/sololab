import SoloLabCore
import SoloLabProtocol
import SwiftUI

/// 跟一个 agent 的对话页。
struct ChatView: View {
    let agent: AgentView

    @Environment(AppModel.self) private var model
    @Environment(\.scenePhase) private var scenePhase
    @State private var chat: ChatStore?
    @State private var draft = ""
    @State private var nearBottom = true
    @FocusState private var composerFocused: Bool

    var body: some View {
        Group {
            if let chat {
                content(chat)
            } else {
                ProgressView()
            }
        }
        .navigationTitle(agent.name)
        .navigationBarTitleDisplayMode(.inline)
        .task(id: agent.id) {
            // 换 agent 时重建，不留上一个 agent 的消息
            chat?.stop()
            let store = model.makeChat(agentId: agent.id)
            chat = store
            store.start()
        }
        .onDisappear { chat?.stop() }
        .onChange(of: scenePhase) { _, phase in
            switch phase {
            case .active: chat?.start(); chat?.connection.reconnectNow()
            case .background: chat?.stop()
            default: break
            }
        }
    }

    private func content(_ chat: ChatStore) -> some View {
        ScrollViewReader { proxy in
            ScrollView {
                LazyVStack(alignment: .leading, spacing: 16) {
                    ForEach(Array(chat.messages.enumerated()), id: \.element.id) { index, message in
                        row(message, previous: index > 0 ? chat.messages[index - 1] : nil, chat: chat)
                            .id(message.id)
                    }
                    // 列表最底下一个看不见的标记：它在屏幕上就算「在底部」，新内容来了自动跟着往下走
                    Color.clear.frame(height: 1).id(Self.bottom)
                        .onScrollVisibilityChange(threshold: 0.01) { nearBottom = $0 }
                }
                .padding(.horizontal, 16)
                .padding(.vertical, 12)
            }
            .defaultScrollAnchor(.bottom)
            .scrollDismissesKeyboard(.interactively)
            .onChange(of: chat.messages.last.map { "\($0.id)|\($0.parts.count)|\(partsText($0.parts).count)|\($0.status.rawValue)" }) {
                if nearBottom { proxy.scrollTo(Self.bottom, anchor: .bottom) }
            }
            .overlay {
                if chat.synced && chat.messages.isEmpty {
                    ContentUnavailableView("跟 \(agent.name) 说点什么", systemImage: "bubble.left.and.bubble.right")
                } else if !chat.synced && chat.messages.isEmpty {
                    ProgressView()
                }
            }
            .overlay(alignment: .bottomTrailing) {
                if !nearBottom {
                    Button {
                        withAnimation { proxy.scrollTo(Self.bottom, anchor: .bottom) }
                    } label: {
                        Image(systemName: "arrow.down").font(.body.bold()).frame(width: 36, height: 36)
                    }
                    .buttonStyle(.bordered)
                    .buttonBorderShape(.circle)
                    .padding(16)
                    .accessibilityLabel("回到底部")
                }
            }
            .safeAreaInset(edge: .top, spacing: 0) {
                ConnectionBanner(status: chat.connection.status) { chat.connection.reconnectNow() }
            }
            .safeAreaInset(edge: .bottom, spacing: 0) {
                VStack(spacing: 4) {
                    if let notice = chat.state.notice {
                        Text(notice.code.text).font(.footnote).foregroundStyle(.secondary)
                    }
                    Composer(text: $draft, placeholder: "给 \(agent.name) 发消息", generating: chat.generating,
                             canSend: chat.connection.status.isReady,
                             onSend: {
                                 if chat.send(draft) {
                                     draft = ""
                                     proxy.scrollTo(Self.bottom, anchor: .bottom)
                                 }
                             },
                             onStop: chat.stopGenerating, focused: $composerFocused)
                }
                .background(.bar)
            }
        }
    }

    private static let bottom = "bottom"

    private func row(_ message: ChatMessage, previous: ChatMessage?, chat: ChatStore) -> some View {
        let inTask = message.sessionId != mainSessionId
        let canRegenerate = message.id == chat.lastMain?.id && message.role == .assistant && !chat.generating
        let regenerate: (() -> Void)? = canRegenerate ? { chat.retry() } : nil
        let from = requester(message.sessionId)
        return VStack(alignment: .leading, spacing: 8) {
            // 工作 agent 的窗口：一段任务会话的开头加一行说明
            if inTask && previous?.sessionId != message.sessionId {
                TaskSessionHeader(taskId: message.sessionId, workerId: agent.id)
            }
            if message.role == .event {
                TaskEventNote(message: message)
            } else if inTask && message.role == .user {
                RelayNote(direction: .from, agentName: from?.name ?? "主 agent",
                          agentColor: from?.color ?? .purple, body: partsText(message.parts))
            } else {
                MessageBubble(message: message, onRegenerate: regenerate) { part in
                    renderTool(part, sessionId: message.sessionId)
                }
            }
        }
    }

    private func requester(_ taskId: String) -> AgentView? {
        let events = model.events
        let fromId = events?.tasks[taskId]?.fromAgentId
        return events?.agents.first { $0.id == fromId } ?? events?.agents.first(where: \.isPrimary)
    }

    /// 委派 → 任务卡片；工作 agent 交回结果、提问 → 传话；其余用默认卡片。
    private func renderTool(_ part: ToolPart, sessionId: String) -> AnyView? {
        if let relay = TaskPresentation.relay(part) {
            let to = requester(sessionId)
            return AnyView(RelayNote(direction: .to, agentName: to?.name ?? "主 agent", agentColor: to?.color ?? .purple,
                                     title: relay.title, body: relay.body, expanded: true))
        }
        if let delegate = TaskPresentation.delegate(part) {
            return AnyView(DelegatedTaskCard(delegate: delegate))
        }
        return nil
    }
}

/// 委派出去的任务：状态用 user.task 的实时数据，没有的话自己拉一次。点开看任务详情。
private struct DelegatedTaskCard: View {
    let delegate: TaskPresentation.Delegate
    @Environment(AppModel.self) private var model
    @Environment(\.navigation) private var navigation
    @State private var fetched: TaskView?

    var body: some View {
        let live = delegate.taskId.flatMap { model.events?.tasks[$0] }
        let task = [live, fetched].compactMap(\.self).max { $0.updatedAt < $1.updatedAt }
        let workerId = task?.toAgentId ?? delegate.agentId
        let worker = model.events?.agents.first { $0.id == workerId }
        let card = TaskCard(agentName: worker?.name ?? "工作 agent", agentColor: worker?.color ?? .blue,
                            title: task?.brief ?? delegate.brief ?? "", task: task)
        Group {
            if let workerId, let taskId = delegate.taskId {
                Button { navigation.openTask(TaskRoute(agentId: workerId, taskId: taskId)) } label: { card }
                    .buttonStyle(.plain)
            } else {
                card
            }
        }
        .task {
            guard live == nil, let agentId = delegate.agentId, let taskId = delegate.taskId else { return }
            fetched = try? await model.session.api.task(agentId: agentId, taskId: taskId)
        }
    }
}

/// 任务通知（role 是 event）：居中一行「研究员 完成了任务」，点开看内容。
private struct TaskEventNote: View {
    let message: ChatMessage
    @Environment(AppModel.self) private var model

    var body: some View {
        ForEach(Array(message.parts.enumerated()), id: \.offset) { _, part in
            if case .task(let t) = part {
                let agent = model.events?.agents.first { $0.id == t.agentId }
                RelayNote(direction: .from, agentName: agent?.name ?? t.agentName, agentColor: agent?.color ?? .blue,
                          title: TaskPresentation.eventTitle(t.event), body: t.text)
            }
        }
    }
}

/// 工作 agent 窗口里，一段任务会话的开头：「管家 派来的任务 · 状态」。
private struct TaskSessionHeader: View {
    let taskId: String
    let workerId: String
    @Environment(AppModel.self) private var model
    @Environment(\.navigation) private var navigation

    var body: some View {
        let task = model.events?.tasks[taskId]
        Button { navigation.openTask(TaskRoute(agentId: workerId, taskId: taskId)) } label: {
            HStack(spacing: 6) {
                Image(systemName: "arrow.turn.down.right")
                Text("派来的任务")
                if let task { StatusChip(status: task.status) }
                Spacer()
            }
            .font(.footnote)
            .foregroundStyle(.secondary)
        }
        .buttonStyle(.plain)
        .padding(.top, 8)
    }
}

