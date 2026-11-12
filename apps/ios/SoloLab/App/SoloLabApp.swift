import SoloLabCore
import SoloLabProtocol
import SwiftUI

@main
struct SoloLabApp: App {
    @State private var model = AppModel(environment: .current)
    @Environment(\.scenePhase) private var scenePhase

    var body: some Scene {
        WindowGroup {
            RootView()
                .environment(model)
        }
        .commands { AgentCommands() }
        .onChange(of: scenePhase) { _, phase in
            switch phase {
            case .active: model.becameActive()
            case .background: model.enteredBackground()
            default: break
            }
        }
    }
}

/// 按登录状态切页面。
struct RootView: View {
    @Environment(AppModel.self) private var model

    var body: some View {
        Group {
            switch model.session.state {
            case .checking:
                ProgressView()
            case .signedOut:
                LoginView()
            case .signedIn:
                // 引导没做完（还没有主 agent）先走引导；网络不通拿不到状态时直接进首页看缓存
                if let me = model.session.me, !Onboarding.isComplete(me.onboarding) {
                    OnboardingView(start: Onboarding.start(me.onboarding))
                } else {
                    HomeView()
                }
            }
        }
        .task { await model.session.bootstrap() }
        .onChange(of: model.session.state, initial: true) { model.syncEvents() }
    }
}

/// 键盘快捷键：iPad 外接键盘按住 ⌘ 时系统会弹出这张列表。只在首页那个窗口里生效。
struct AgentCommands: Commands {
    @FocusedValue(\.homeCommands) private var home

    var body: some Commands {
        CommandGroup(replacing: .appSettings) {
            Button("设置…") { home?.openSettings() }
                .keyboardShortcut(",", modifiers: .command)
                .disabled(home == nil)
        }
        CommandMenu("agent") {
            Button("新建 agent") { home?.newAgent() }
                .keyboardShortcut("n", modifiers: .command)
                .disabled(home == nil)
            Divider()
            // ⌘1～⌘9：按首页的顺序（置顶的在前）切到第几个 agent
            ForEach(Array((home?.agents ?? []).prefix(9).enumerated()), id: \.element.id) { index, agent in
                Button(agent.name) { home?.select(agent.id) }
                    .keyboardShortcut(KeyEquivalent(Character("\(index + 1)")), modifiers: .command)
            }
        }
    }
}
