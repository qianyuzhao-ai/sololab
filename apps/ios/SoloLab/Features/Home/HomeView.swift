import SoloLabCore
import SoloLabProtocol
import SwiftUI

/// 首页：左边 agent 列表，选中一个在右边聊天，任务详情在最右边的面板。照 Figma「Agent 列表页」，用系统组件画。
/// - iPad 横屏：三栏（agent 列表 | 对话 | 任务详情面板）。竖屏、分屏变窄时系统自动收起。
/// - iPhone：系统自动变成一层层推进的导航；任务详情从底下弹出来。
/// - 左上角设置，右上角新建 agent。设计稿底部的 Tab Bar 是组件库的占位，先不做。
struct HomeView: View {
    @Environment(AppModel.self) private var model
    @State private var selectedAgentId: String?
    @State private var selectedTask: TaskRoute?
    @State private var showSettings = false
    @State private var addingAgent = false

    private var selectedAgent: AgentView? {
        model.events?.agents.first { $0.id == selectedAgentId }
    }

    var body: some View {
        NavigationSplitView {
            sidebar
        } detail: {
            NavigationStack {
                if let agent = selectedAgent {
                    ChatView(agent: agent)
                        .id(agent.id)
                } else {
                    ContentUnavailableView("选一个 agent 开始聊天", systemImage: "bubble.left.and.bubble.right")
                }
            }
            .inspector(isPresented: Binding(get: { selectedTask != nil }, set: { if !$0 { selectedTask = nil } })) {
                NavigationStack {
                    if let route = selectedTask {
                        TaskDetailView(route: route)
                            .id(route.id)
                            .toolbar {
                                ToolbarItem(placement: .cancellationAction) {
                                    Button("关闭", systemImage: "xmark") { selectedTask = nil }
                                }
                            }
                    }
                }
                .inspectorColumnWidth(min: 300, ideal: 360, max: 480)
            }
        }
        .environment(\.navigation, AppNavigation(
            openAgent: { id in
                selectedTask = nil
                selectedAgentId = id
            },
            openTask: { selectedTask = $0 }
        ))
        // 给 App 的菜单命令用：⌘1～⌘9 切 agent、⌘N 新建、⌘, 设置
        .focusedSceneValue(\.homeCommands, HomeCommands(
            agents: (model.events?.order).map { $0.pinned + $0.rest } ?? [],
            select: { selectedAgentId = $0 },
            newAgent: { addingAgent = true },
            openSettings: { showSettings = true }
        ))
        .sheet(isPresented: $showSettings) { SettingsView() }
        .sheet(isPresented: $addingAgent) {
            NavigationStack {
                AgentEditView(agentId: nil)
                    .toolbar {
                        ToolbarItem(placement: .cancellationAction) { Button("取消") { addingAgent = false } }
                    }
            }
        }
    }

    private var sidebar: some View {
        Group {
            if let events = model.events {
                AgentList(events: events, selection: $selectedAgentId)
            } else {
                ProgressView()
            }
        }
        // 设计稿顶上没有标题，只有左右两个按钮。标题留着给读屏用，只是不显示
        .navigationTitle("SoloLab")
        .toolbarTitleDisplayMode(.inline)
        .toolbar(removing: .title)
        .toolbar {
            ToolbarItem(placement: .topBarLeading) {
                Button { showSettings = true } label: { Image(systemName: "gearshape") }
                    .accessibilityLabel("设置")
            }
            ToolbarItem(placement: .topBarTrailing) {
                Button { addingAgent = true } label: { Image(systemName: "plus") }
                    .accessibilityLabel("新建 agent")
            }
        }
        .safeAreaInset(edge: .top, spacing: 0) {
            if let events = model.events {
                ConnectionBanner(status: events.connection.status) {
                    events.connection.reconnectNow()
                }
            }
        }
    }
}

private struct AgentList: View {
    let events: UserEventsStore
    @Binding var selection: String?
    @Environment(AppModel.self) private var model

    var body: some View {
        let order = events.order
        // 用系统 List 的选中：iPad 上选中的那行高亮，iPhone 上点了自动推进到对话
        List(selection: $selection) {
            // 有缓存时不再重复报错：顶部的连接提示已经说了连不上
            if let error = events.loadError, events.agents.isEmpty {
                Section {
                    Label(error, systemImage: "exclamationmark.triangle")
                        .foregroundStyle(Color(.statusFailed))
                }
            }
            if !order.pinned.isEmpty {
                Section {
                    PinnedCards(agents: order.pinned, events: events, selection: $selection, unpin: { pin($0, false) })
                        .listRowBackground(Color.clear)
                        .listRowInsets(EdgeInsets())
                }
            }
            Section {
                ForEach(order.rest, id: \.id) { agent in
                    AgentRow(agent: agent, events: events)
                        .tag(agent.id)
                        .swipeActions(edge: .leading) {
                            Button("置顶", systemImage: "pin") { pin(agent, true) }.tint(Color.accentColor)
                        }
                        .contextMenu {
                            Button("置顶", systemImage: "pin") { pin(agent, true) }
                        }
                }
            }
        }
        .overlay {
            if events.loaded && events.agents.isEmpty && events.loadError == nil {
                ContentUnavailableView("还没有 agent", systemImage: "person.2", description: Text("点右上角的 + 新建一个。"))
            } else if !events.loaded {
                ProgressView()
            }
        }
        .refreshable { await events.refreshAgents() }
    }

    private func pin(_ agent: AgentView, _ on: Bool) {
        Task {
            _ = try? await model.session.api.pinAgent(id: agent.id, pinned: on)
            await events.refreshAgents()
        }
    }
}

/// 置顶的 agent：大卡片，大头像加名字。一排放得下就居中，放不下就左右滑。
private struct PinnedCards: View {
    let agents: [AgentView]
    let events: UserEventsStore
    @Binding var selection: String?
    let unpin: (AgentView) -> Void

    var body: some View {
        ViewThatFits(in: .horizontal) {
            HStack(spacing: 12) { cards }
                .frame(maxWidth: .infinity)
            ScrollView(.horizontal) {
                HStack(spacing: 12) { cards }.padding(.horizontal, 16)
            }
            .scrollIndicators(.hidden)
        }
        .padding(.vertical, 8)
    }

    private var cards: some View {
        ForEach(agents, id: \.id) { agent in
            Button { selection = agent.id } label: {
                VStack(spacing: 10) {
                    AgentAvatar(color: agent.color, isPrimary: agent.isPrimary, size: 72,
                                busy: !agent.isPrimary && events.statusLabel(for: agent.id) != nil)
                    Text(agent.name).font(.body).lineLimit(1)
                    if let status = events.statusLabel(for: agent.id) {
                        Text(status).font(.caption).foregroundStyle(Color(.statusRunning))
                    }
                }
                .frame(width: 156, height: 138)
                .background(.fill.tertiary, in: .rect(cornerRadius: 24))
                .overlay {
                    if selection == agent.id {
                        RoundedRectangle(cornerRadius: 24).strokeBorder(Color.accentColor, lineWidth: 2)
                    }
                }
            }
            .buttonStyle(.plain)
            .accessibilityLabel(agent.name)
            .contextMenu {
                Button("取消置顶", systemImage: "pin.slash") { unpin(agent) }
            }
        }
    }
}

/// 一行 agent：头像（忙的时候右下角一个蓝点）、名字、最后一条消息；右边「进行中 / 正在回复」或者时间。
private struct AgentRow: View {
    let agent: AgentView
    let events: UserEventsStore

    var body: some View {
        let status = events.statusLabel(for: agent.id)
        let preview = events.activity[agent.id]?.preview
        HStack(spacing: 12) {
            AgentAvatar(color: agent.color, isPrimary: agent.isPrimary, busy: !agent.isPrimary && status != nil,
                        label: agent.name)
            VStack(alignment: .leading, spacing: 3) {
                HStack(alignment: .firstTextBaseline) {
                    Text(agent.name).font(.body)
                    Spacer()
                    if let status {
                        Text(status).font(.footnote).foregroundStyle(Color(.statusRunning))
                    } else if let preview {
                        Text(Self.time(preview.at)).font(.footnote).foregroundStyle(.secondary)
                    }
                }
                Text(preview?.text ?? "还没有聊过")
                    .font(.subheadline)
                    .foregroundStyle(.secondary)
                    .lineLimit(1)
            }
        }
        .padding(.vertical, 6)
    }

    /// 今天的显示几点几分，昨天的显示「昨天」，再早的显示月和日。
    static func time(_ ms: Int) -> String {
        let date = Date(timeIntervalSince1970: Double(ms) / 1000)
        let calendar = Calendar.current
        if calendar.isDateInToday(date) { return date.formatted(.dateTime.hour(.twoDigits(amPM: .omitted)).minute()) }
        if calendar.isDateInYesterday(date) { return "昨天" }
        return date.formatted(.dateTime.month(.defaultDigits).day())
    }
}

#Preview {
    HomeView()
        .environment(AppModel(environment: .preview, tokens: InMemoryTokenStore(), cache: .inMemory()))
}
