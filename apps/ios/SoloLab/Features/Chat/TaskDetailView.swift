import SoloLabCore
import SoloLabProtocol
import SwiftUI

/// 一个委派任务的详情：谁做、做什么、期望交回什么、现在怎么样了、结果。对应 Mac 的 TaskDetails。
/// 完整的执行过程在工作 agent 的对话里，点底下的按钮过去看。
/// iPad 上显示在对话右边的面板里，iPhone 上从底下弹出来。
struct TaskDetailView: View {
    let route: TaskRoute
    @Environment(AppModel.self) private var model
    @Environment(\.navigation) private var navigation
    @State private var fetched: TaskView?
    @State private var error: String?

    var body: some View {
        let live = model.events?.tasks[route.taskId]
        let task = [live, fetched].compactMap(\.self).max { $0.updatedAt < $1.updatedAt }
        let worker = model.events?.agents.first { $0.id == route.agentId }

        List {
            if let task {
                Section {
                    HStack(spacing: 12) {
                        AgentAvatar(color: worker?.color ?? .blue, label: worker?.name)
                        Text(worker?.name ?? "工作 agent").font(.headline)
                        Spacer()
                        StatusChip(status: task.status)
                    }
                }
                Section("要做什么") { MarkdownView(task.brief) }
                if !task.expectedOutput.isEmpty {
                    Section("期望交回") { MarkdownView(task.expectedOutput) }
                }
                if let question = task.question, task.status == .needsInput {
                    Section("在等回答") { MarkdownView(question) }
                }
                if let result = task.result {
                    Section("结果") { MarkdownView(result) }
                }
                if let failure = task.error {
                    Section("失败原因") { Text(failure).foregroundStyle(Color(.statusFailed)) }
                }
                Section {
                    LabeledContent("开始", value: Date(timeIntervalSince1970: Double(task.createdAt) / 1000).formatted(.dateTime.month().day().hour().minute()))
                    LabeledContent("更新", value: Date(timeIntervalSince1970: Double(task.updatedAt) / 1000).formatted(.dateTime.month().day().hour().minute()))
                }
                if let worker {
                    Section {
                        Button { navigation.openAgent(worker.id) } label: {
                            Label("查看完整执行过程", systemImage: "text.bubble")
                        }
                    }
                }
            } else if let error {
                ContentUnavailableView("看不到这个任务", systemImage: "exclamationmark.triangle", description: Text(error))
            } else {
                ProgressView()
            }
        }
        .navigationTitle("任务")
        .navigationBarTitleDisplayMode(.inline)
        .task {
            do throws(APIError) {
                fetched = try await model.session.api.task(agentId: route.agentId, taskId: route.taskId)
            } catch {
                self.error = error.message
            }
        }
    }
}
