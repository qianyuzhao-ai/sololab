import SoloLabCore
import SoloLabProtocol
import SwiftUI

/// 引导：欢迎 → 接一个模型 → 说说你自己 → 创建主 agent → 准备好了。照 Figma「登录与引导」，用系统组件画。
/// 中途退出，下次从缺的那一步接着走（Onboarding.start）。返回用系统导航栏的返回按钮。
struct OnboardingView: View {
    let start: Onboarding.Step
    @State private var path: [Onboarding.Step] = []

    var body: some View {
        NavigationStack(path: $path) {
            screen(start)
                .navigationDestination(for: Onboarding.Step.self) { screen($0) }
        }
    }

    @ViewBuilder private func screen(_ step: Onboarding.Step) -> some View {
        switch step {
        case .welcome: WelcomeStep { path.append(.provider) }
        case .provider: ProviderStep { path.append(.profile) }
        case .profile: ProfileStep { path.append(.agent) }
        case .agent: AgentStep { path.append(.done) }
        case .done: DoneStep()
        }
    }
}

/// 每一步共用的排版：顶上进度，下面标题、说明、内容。
private struct StepPage<Content: View>: View {
    let step: Int
    var title: String?
    var subtitle: String?
    @ViewBuilder let content: Content

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                StepIndicator(current: step, steps: Onboarding.steps)
                    .frame(maxWidth: .infinity)
                if let title {
                    VStack(alignment: .leading, spacing: 6) {
                        Text(title).font(.title2.bold())
                        if let subtitle { Text(subtitle).font(.subheadline).foregroundStyle(.secondary) }
                    }
                }
                content
            }
            .padding(.horizontal, 20)
            .padding(.bottom, 24)
            .frame(maxWidth: 560)
            .frame(maxWidth: .infinity)
        }
        .scrollDismissesKeyboard(.interactively)
        .navigationBarTitleDisplayMode(.inline)
    }
}

// MARK: - 1. 欢迎

private struct WelcomeStep: View {
    let next: () -> Void

    var body: some View {
        StepPage(step: 1) {
            VStack(spacing: 8) {
                AgentCrowd(large: true).padding(.top, 8)
                Text("欢迎来到 SoloLab").font(.title2.bold()).padding(.top, 12)
                Text("先花两分钟设置一下，接下来三步：").font(.subheadline).foregroundStyle(.secondary)
            }
            .frame(maxWidth: .infinity)

            VStack(spacing: 10) {
                StepRow(number: 1, title: "接一个模型", detail: "用你自己的 API Key，DeepSeek、OpenAI、Claude 或中转站都行")
                StepRow(number: 2, title: "说说你自己", detail: "称呼、背景、偏好，agent 会按你的习惯回答")
                StepRow(number: 3, title: "创建第一个 agent", detail: "起个名字、挑个颜色、定个性格")
            }
            .padding(.top, 8)

            Button(action: next) { Text("开始设置").frame(maxWidth: .infinity) }
                .buttonStyle(.borderedProminent)
                .buttonBorderShape(.capsule)
                .controlSize(.large)
                .padding(.top, 16)
        }
    }

    private struct StepRow: View {
        let number: Int
        let title: String
        let detail: String

        var body: some View {
            HStack(alignment: .center, spacing: 14) {
                Text("\(number)")
                    .font(.footnote.weight(.semibold))
                    .foregroundStyle(Color.accentColor)
                    .frame(width: 28, height: 28)
                    .background(Color.accentColor.opacity(0.12), in: .circle)
                VStack(alignment: .leading, spacing: 2) {
                    Text(title).font(.subheadline.weight(.medium))
                    Text(detail).font(.footnote).foregroundStyle(.secondary)
                }
                Spacer(minLength: 0)
            }
            .padding(14)
            .background(.fill.quaternary, in: .rect(cornerRadius: 14))
        }
    }
}

// MARK: - 2. 接一个模型

private struct ProviderStep: View {
    let next: () -> Void
    @Environment(AppModel.self) private var model
    @State private var form = ProviderFormModel()
    @State private var existing: [ProviderView] = []
    @State private var adding = false

    var body: some View {
        StepPage(step: 2, title: "接一个模型",
                 subtitle: "SoloLab 不自带模型，用你自己的 API Key。Key 加密存在你的账号里，界面上只显示末尾几位。") {
            if !existing.isEmpty && !adding {
                ForEach(existing, id: \.id) { ProviderRow(provider: $0) }
                HStack {
                    Button("再加一个") { adding = true }
                    Spacer()
                    Button("下一步", action: next)
                        .buttonStyle(.borderedProminent)
                        .buttonBorderShape(.capsule)
                        .disabled(!existing.contains { $0.status == .ok })
                }
                .padding(.top, 8)
            } else {
                ProviderFields(form: form)
                HStack(spacing: 12) {
                    Spacer()
                    if adding { Button("取消") { adding = false } }
                    Button(form.test == nil ? "测试连接" : "重新测试") {
                        Task { await form.runTest(api: model.session.api) }
                    }
                    .buttonStyle(.bordered)
                    .buttonBorderShape(.capsule)
                    .disabled(!form.canTest || form.testing)
                    Button {
                        Task { if await form.save(api: model.session.api) != nil { next() } }
                    } label: {
                        if form.saving || form.testing { ProgressView() } else { Text("下一步") }
                    }
                    .buttonStyle(.borderedProminent)
                    .buttonBorderShape(.capsule)
                    .disabled(!form.testOK || form.saving)
                }
                .padding(.top, 8)
            }
        }
        .task { existing = (try? await model.session.api.providers()) ?? [] }
    }
}

/// 已经接好的一个 Provider：标志、名字、地址和 Key 提示、状态。
struct ProviderRow: View {
    let provider: ProviderView

    var body: some View {
        let status = ProviderPresentation.statusLine(provider)
        HStack(spacing: 12) {
            ProviderLogo(kind: provider.kind)
            VStack(alignment: .leading, spacing: 2) {
                Text(provider.name).font(.body)
                Text(ProviderPresentation.detailLine(provider)).font(.footnote).foregroundStyle(.secondary).lineLimit(1)
                Text(status.text).font(.caption).foregroundStyle(status.tone.color)
            }
            Spacer(minLength: 0)
        }
        .padding(12)
        .background(.fill.quaternary, in: .rect(cornerRadius: 14))
    }
}

extension ProviderPresentation.Tone {
    var color: Color {
        switch self {
        case .done: Color(.statusDone)
        case .failed: Color(.statusFailed)
        case .neutral: .secondary
        }
    }
}

// MARK: - 3. 说说你自己

private struct ProfileStep: View {
    let next: () -> Void
    @Environment(AppModel.self) private var model
    @State private var profile = UserProfile(name: "", background: "", preferences: "")
    @State private var saving = false
    @State private var error: String?

    var body: some View {
        StepPage(step: 3, title: "说说你自己", subtitle: "agent 会参考这些来回答你。都可以不填，以后在设置里改。") {
            ProfileFields(profile: $profile)
            if let error { Text(error).font(.footnote).foregroundStyle(Color(.statusFailed)) }
            HStack(spacing: 12) {
                Spacer()
                Button("跳过", action: next)
                Button {
                    Task { await save() }
                } label: {
                    if saving { ProgressView() } else { Text("下一步") }
                }
                .buttonStyle(.borderedProminent)
                .buttonBorderShape(.capsule)
                .disabled(saving)
            }
            .padding(.top, 8)
        }
        .task {
            // 之前填过的（比如中途退出又回来），读出来接着改
            if let saved = try? await model.session.api.profile() { profile = saved }
        }
    }

    private func save() async {
        saving = true
        error = nil
        defer { saving = false }
        do throws(APIError) {
            profile = try await model.session.api.saveProfile(profile)
            next()
        } catch {
            self.error = error.message
        }
    }
}

/// 「关于你」的三项：引导页和设置页共用。
struct ProfileFields: View {
    @Binding var profile: UserProfile

    var body: some View {
        FormField(label: "怎么称呼你") {
            TextField("比如：QianYu", text: $profile.name).textContentType(.nickname)
        }
        FormField(label: "背景", helper: "写得越具体，agent 回答越贴合你") {
            TextField("比如：独立开发者，平时写 TypeScript", text: $profile.background, axis: .vertical)
                .lineLimit(3...8)
        }
        FormField(label: "偏好", helper: "比如回答长短、语气、常用的语言和工具") {
            TextField("比如：回答简短直接，先给结论", text: $profile.preferences, axis: .vertical)
                .lineLimit(3...8)
        }
    }
}

// MARK: - 4. 创建主 agent

private struct AgentStep: View {
    let next: () -> Void
    @Environment(AppModel.self) private var model
    @State private var name = "管家"
    @State private var color = AgentColor.purple
    @State private var persona = ""
    @State private var choices: [Onboarding.ModelChoice] = []
    @State private var choiceId = ""
    @State private var saving = false
    @State private var error: String?

    private var picked: Onboarding.ModelChoice? { choices.first { $0.id == choiceId } }
    private var trimmedName: String { name.trimmingCharacters(in: .whitespaces) }

    var body: some View {
        StepPage(step: 4) {
            // 实时预览：头像、名字、模型跟着下面的输入变
            HStack(spacing: 14) {
                AgentAvatar(color: color, isPrimary: true)
                VStack(alignment: .leading, spacing: 2) {
                    Text(trimmedName.isEmpty ? "还没起名字" : trimmedName).font(.body)
                    Text("主 agent" + (picked.map { " · \($0.model)" } ?? "")).font(.footnote).foregroundStyle(.secondary)
                }
                Spacer(minLength: 0)
            }
            .padding(14)
            .background(.fill.quaternary, in: .rect(cornerRadius: 14))

            VStack(alignment: .leading, spacing: 6) {
                Text("创建你的主 agent").font(.title2.bold())
                Text("它负责跟你聊天，以后也由它把活分给其他 agent。").font(.subheadline).foregroundStyle(.secondary)
            }

            AgentBasicsFields(name: $name, color: $color, persona: $persona, choices: choices, choiceId: $choiceId)

            if choices.isEmpty {
                Text("还没有测试通过的 Provider，先回上一步接一个模型。").font(.footnote).foregroundStyle(.secondary)
            }
            if let error { Text(error).font(.footnote).foregroundStyle(Color(.statusFailed)) }

            HStack {
                Spacer()
                Button {
                    Task { await create() }
                } label: {
                    if saving { ProgressView() } else { Text("创建") }
                }
                .buttonStyle(.borderedProminent)
                .buttonBorderShape(.capsule)
                .disabled(saving || trimmedName.isEmpty || picked == nil)
            }
            .padding(.top, 8)
        }
        .task {
            let providers = (try? await model.session.api.providers()) ?? []
            choices = Onboarding.modelChoices(providers)
            if choiceId.isEmpty { choiceId = Onboarding.defaultChoice(providers)?.id ?? "" }
        }
    }

    private func create() async {
        guard let picked else { return }
        saving = true
        error = nil
        defer { saving = false }
        do throws(APIError) {
            _ = try await model.session.api.createAgent(CreateAgentRequest(
                name: trimmedName, color: color, persona: persona.trimmingCharacters(in: .whitespacesAndNewlines), model: picked.ref))
            model.onboardingAgentName = trimmedName
            model.onboardingAgentColor = color
            next()
        } catch {
            self.error = error.message
        }
    }
}

/// agent 的名字、颜色、性格、模型：引导页和设置页的「编辑 agent」共用。
struct AgentBasicsFields: View {
    @Binding var name: String
    @Binding var color: AgentColor
    @Binding var persona: String
    let choices: [Onboarding.ModelChoice]
    @Binding var choiceId: String

    var body: some View {
        FormField(label: "名字") {
            TextField("比如：研究员", text: $name)
                .onChange(of: name) { _, v in if v.count > 24 { name = String(v.prefix(24)) } }
        }
        VStack(alignment: .leading, spacing: 6) {
            Text("颜色").font(.subheadline.weight(.medium))
            AgentColorPicker(selection: $color)
        }
        FormField(label: "性格", helper: "会写进它的系统提示词里") {
            TextField("比如：温和、靠谱，说话简洁。拿不准的事先问我，别自己猜。", text: $persona, axis: .vertical)
                .lineLimit(3...8)
        }
        VStack(alignment: .leading, spacing: 6) {
            Text("模型").font(.subheadline.weight(.medium))
            Menu {
                Picker("模型", selection: $choiceId) {
                    ForEach(choices) { choice in
                        Text("\(choice.model)（\(choice.providerName)）").tag(choice.id)
                    }
                }
            } label: {
                HStack {
                    let picked = choices.first { $0.id == choiceId }
                    Text(picked?.model ?? "还没选模型").foregroundStyle(picked == nil ? .secondary : .primary)
                    Spacer()
                    if let picked { Text(picked.providerName).font(.caption).foregroundStyle(.secondary) }
                    Image(systemName: "chevron.up.chevron.down").font(.caption).foregroundStyle(.secondary)
                }
                .padding(.horizontal, 14)
                .frame(height: 48)
                .background(.fill.tertiary, in: .rect(cornerRadius: 12))
            }
            .disabled(choices.isEmpty)
        }
    }
}

// MARK: - 完成

private struct DoneStep: View {
    @Environment(AppModel.self) private var model
    @State private var finishing = false

    var body: some View {
        VStack(spacing: 12) {
            Spacer()
            AgentAvatar(color: model.onboardingAgentColor, isPrimary: true, size: 72)
            Text("\(model.onboardingAgentName)准备好了").font(.title2.bold()).padding(.top, 8)
            Text("跟它说说你今天想做什么吧。").font(.subheadline).foregroundStyle(.secondary)
            Button {
                finishing = true
                // 刷新引导状态：有主 agent 了，RootView 会自己换成首页
                Task {
                    await model.session.refreshMe()
                    await model.events?.refreshAgents()
                    finishing = false
                }
            } label: {
                if finishing { ProgressView().tint(.white) } else { Text("开始对话").padding(.horizontal, 12) }
            }
            .buttonStyle(.borderedProminent)
            .buttonBorderShape(.capsule)
            .controlSize(.large)
            .padding(.top, 16)
            Spacer()
            Spacer()
        }
        .navigationBarBackButtonHidden()
    }
}

#Preview("欢迎") {
    OnboardingView(start: .welcome)
        .environment(AppModel(environment: .preview, tokens: InMemoryTokenStore(), cache: .inMemory()))
}
