import SoloLabProtocol
import SwiftUI

/// agent 之间传话的一条：「已发消息给 管家 · 交回结果」或「消息来自 管家」，点开看内容。
/// 对应 Mac 的 RelayNote（工作 agent 窗口里任务会话的来往）和任务通知。
struct RelayNote: View {
    enum Direction { case to, from }

    let direction: Direction
    let agentName: String
    let agentColor: AgentColor
    var title: String?
    let body_: String
    @State private var expanded: Bool

    init(direction: Direction, agentName: String, agentColor: AgentColor, title: String? = nil, body: String, expanded: Bool = false) {
        self.direction = direction
        self.agentName = agentName
        self.agentColor = agentColor
        self.title = title
        self.body_ = body
        _expanded = State(initialValue: expanded)
    }

    var body: some View {
        DisclosureGroup(isExpanded: $expanded) {
            MarkdownView(body_)
                .font(.subheadline)
                .padding(.top, 6)
        } label: {
            HStack(spacing: 8) {
                AgentAvatar(name: agentName, color: agentColor, size: 20)
                Text(direction == .to ? "已发消息给 \(agentName)" : "消息来自 \(agentName)")
                    .font(.subheadline)
                if let title {
                    Text("· \(title)").font(.subheadline).foregroundStyle(.secondary)
                }
            }
        }
        .padding(.horizontal, 12)
        .padding(.vertical, 8)
        .background(.fill.quaternary, in: .rect(cornerRadius: 12))
    }
}

#Preview {
    VStack(spacing: 12) {
        RelayNote(direction: .to, agentName: "管家", agentColor: .purple, title: "交回结果", body: "**晴**，18 到 25 度", expanded: true)
        RelayNote(direction: .from, agentName: "管家", agentColor: .purple, body: "查一下上海明天的天气")
    }
    .padding()
}
