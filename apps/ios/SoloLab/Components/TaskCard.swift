import SoloLabCore
import SoloLabProtocol
import SwiftUI

/// 主 agent 委派出去的一个任务：工作 agent 头像 + 任务内容 + 状态，下面一行预览。点开看详情。
/// 对应 Mac 的 TaskCard。状态跟着 user.task 实时变。
struct TaskCard: View {
    let agentName: String
    let agentColor: AgentColor
    let title: String
    /// nil：还在加载或者拿不到。
    let task: TaskView?

    var body: some View {
        HStack(alignment: .top, spacing: 12) {
            AgentAvatar(name: agentName, color: agentColor, size: 32)
            VStack(alignment: .leading, spacing: 6) {
                HStack {
                    Text(agentName).font(.subheadline.weight(.semibold))
                    Spacer()
                    if let task {
                        StatusChip(status: task.status)
                    } else {
                        ProgressView().controlSize(.small)
                    }
                }
                Text(title).font(.subheadline).lineLimit(3)
                if let task, let detail = TaskPresentation.detail(task) {
                    Text(detail)
                        .font(.footnote)
                        .foregroundStyle(.secondary)
                        .lineLimit(2)
                }
            }
            Image(systemName: "chevron.right").font(.footnote).foregroundStyle(.tertiary)
        }
        .padding(12)
        .background(.fill.quaternary, in: .rect(cornerRadius: 14))
        .accessibilityElement(children: .combine)
        .accessibilityHint("查看任务详情")
    }
}

#Preview {
    VStack(spacing: 12) {
        TaskCard(agentName: "研究员", agentColor: .blue, title: "查一下上海明天的天气", task: TaskView(
            id: "t", fromAgentId: "m", toAgentId: "w", brief: "查一下上海明天的天气", expectedOutput: "",
            status: .done, result: "**晴**，18 到 25 度", createdAt: 0, updatedAt: 0))
        TaskCard(agentName: "前端", agentColor: .green, title: "改一下登录页", task: TaskView(
            id: "t2", fromAgentId: "m", toAgentId: "w", brief: "", expectedOutput: "",
            status: .needsInput, question: "要不要保留记住我？", createdAt: 0, updatedAt: 0))
        TaskCard(agentName: "研究员", agentColor: .blue, title: "加载中的任务", task: nil)
    }
    .padding()
}
