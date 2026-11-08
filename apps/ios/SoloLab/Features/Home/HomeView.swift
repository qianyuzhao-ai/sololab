import SoloLabCore
import SoloLabProtocol
import SwiftUI

/// 首页：agent 列表，点进去是对话。第 6 块换成 iPad 三栏。
struct HomeView: View {
    @Environment(AppModel.self) private var model
    @State private var showDebug = false
    @State private var confirmSignOut = false

    var body: some View {
        NavigationStack {
            Group {
                if let events = model.events {
                    AgentList(events: events)
                } else {
                    ProgressView()
                }
            }
            .navigationTitle("SoloLab")
            .navigationDestination(for: AgentView.self) { ChatView(agent: $0) }
            .navigationDestination(for: TaskRoute.self) { TaskDetailView(route: $0) }
            .safeAreaInset(edge: .top, spacing: 0) {
                if let events = model.events {
                    ConnectionBanner(status: events.connection.status) {
                        events.connection.reconnectNow()
                    }
                }
            }
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) {
                    Menu {
                        if let email = model.session.me?.user.email {
                            Text(email)
                        }
                        Button("开发信息", systemImage: "info.circle") { showDebug = true }
                        Button("退出登录", systemImage: "rectangle.portrait.and.arrow.right", role: .destructive) {
                            confirmSignOut = true
                        }
                    } label: {
                        Image(systemName: "person.crop.circle")
                    }
                    .accessibilityLabel("账号")
                }
            }
            .confirmationDialog("退出登录？", isPresented: $confirmSignOut, titleVisibility: .visible) {
                Button("退出登录", role: .destructive) {
                    Task { await model.session.signOut() }
                }
            }
            .sheet(isPresented: $showDebug) {
                DebugInfoView(environment: model.environment, status: model.events?.connection.status ?? .idle)
            }
        }
    }
}

private struct AgentList: View {
    let events: UserEventsStore

    var body: some View {
        let order = events.order
        List {
            if let error = events.loadError {
                Section {
                    Label(error, systemImage: "exclamationmark.triangle")
                        .foregroundStyle(Color(.statusFailed))
                }
            }
            if !order.pinned.isEmpty {
                Section("置顶") {
                    ForEach(order.pinned, id: \.id) { agent in
                        NavigationLink(value: agent) { AgentRow(agent: agent, events: events) }
                    }
                }
            }
            Section(order.pinned.isEmpty ? "" : "全部") {
                ForEach(order.rest, id: \.id) { agent in
                    NavigationLink(value: agent) { AgentRow(agent: agent, events: events) }
                }
            }
        }
        .overlay {
            if events.loaded && events.agents.isEmpty && events.loadError == nil {
                ContentUnavailableView("还没有 agent", systemImage: "person.2", description: Text("先在 Mac 上完成引导，iOS 的引导在第 7 块做。"))
            } else if !events.loaded {
                ProgressView()
            }
        }
        .refreshable { await events.refreshAgents() }
    }
}

private struct AgentRow: View {
    let agent: AgentView
    let events: UserEventsStore

    var body: some View {
        HStack(spacing: 12) {
            AgentAvatar(name: agent.name, color: agent.color, isPrimary: agent.isPrimary)
            VStack(alignment: .leading, spacing: 2) {
                HStack {
                    Text(agent.name).font(.body.weight(.medium))
                    Spacer()
                    if let status = events.statusLabel(for: agent.id) {
                        Text(status)
                            .font(.caption)
                            .foregroundStyle(Color(status == "进行中" ? .statusRunning : .statusWaiting))
                    }
                }
                if let preview = events.activity[agent.id]?.preview {
                    Text(preview.text)
                        .font(.subheadline)
                        .foregroundStyle(.secondary)
                        .lineLimit(1)
                }
            }
        }
        .padding(.vertical, 2)
    }
}

#Preview {
    HomeView()
        .environment(AppModel(environment: .preview, tokens: InMemoryTokenStore(), cache: .inMemory()))
}
