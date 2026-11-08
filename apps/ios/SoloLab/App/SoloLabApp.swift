import SoloLabCore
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
                HomeView()
            }
        }
        .task { await model.session.bootstrap() }
        .onChange(of: model.session.state, initial: true) { model.syncEvents() }
    }
}
