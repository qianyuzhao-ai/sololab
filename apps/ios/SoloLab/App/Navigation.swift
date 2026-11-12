import SoloLabProtocol
import SwiftUI

/// 页面之间的跳转动作：打开一个 agent 的对话、打开一个任务的详情。
/// 首页（HomeView）提供实际做法：iPad 上选中侧栏、在右边面板打开详情；iPhone 上系统自动变成一层层推进。
/// 对话页里的任务卡片、任务详情里的「查看完整执行过程」都调这里，不自己写导航。
struct AppNavigation {
    var openAgent: (String) -> Void = { _ in }
    var openTask: (TaskRoute) -> Void = { _ in }
}

extension EnvironmentValues {
    @Entry var navigation = AppNavigation()
}

/// 键盘快捷键要用到的东西。首页把它挂到当前窗口上，App 的菜单命令读它。
/// iPad 外接键盘按住 ⌘ 时，系统会弹出这些命令的列表。
struct HomeCommands {
    var agents: [AgentView]
    var select: (String) -> Void
    var newAgent: () -> Void
    var openSettings: () -> Void
}

extension FocusedValues {
    @Entry var homeCommands: HomeCommands?
}

/// 打开一个任务详情要的两个 id。
struct TaskRoute: Hashable, Identifiable {
    let agentId: String
    let taskId: String
    var id: String { taskId }
}
