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
