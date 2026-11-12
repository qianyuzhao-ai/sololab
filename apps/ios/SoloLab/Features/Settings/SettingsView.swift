import SoloLabCore
import SoloLabProtocol
import SwiftUI

/// 设置首页。信息架构照 Mac 的「设置」：个人、agent、模型服务商、通用。用系统的 List 画（跟 iPhone 的「设置」App 一个样子）。
struct SettingsView: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    @State private var providers: [ProviderView] = []
    @State private var providersError: String?
    @State private var addingProvider = false
    @State private var confirmSignOut = false
    @State private var showDebug = false

    var body: some View {
        NavigationStack {
            List {
                Section("个人") {
                    NavigationLink { ProfileSettingsView() } label: {
                        Label("关于你", systemImage: "person.text.rectangle")
                    }
                }

                Section {
                    ForEach(model.events?.order.pinned ?? [], id: \.id) { agentRow($0) }
                    ForEach(model.events?.order.rest ?? [], id: \.id) { agentRow($0) }
                    NavigationLink { AgentEditView(agentId: nil) } label: {
                        Label("新建 agent", systemImage: "plus")
                    }
                } header: {
                    Text("agent")
                } footer: {
                    Text("点一行进去编辑。主 agent 不能删除。")
                }

                Section {
                    ForEach(providers, id: \.id) { provider in
                        NavigationLink { ProviderDetailView(providerId: provider.id) } label: {
                            ProviderListRow(provider: provider)
                        }
                    }
                    Button { addingProvider = true } label: { Label("添加模型服务商", systemImage: "plus") }
                } header: {
                    Text("模型服务商")
                } footer: {
                    if let providersError { Text(providersError).foregroundStyle(Color(.statusFailed)) }
                }

                Section {
                    NavigationLink { CustomizeView() } label: { Label("Skill 和 MCP", systemImage: "puzzlepiece.extension") }
                } header: {
                    Text("自定义")
                } footer: {
                    Text("接给整个应用，要让哪个 agent 用，到它的编辑页里勾上。")
                }

                Section("用量与费用") {
                    NavigationLink { UsageView() } label: { Label("用量", systemImage: "chart.bar") }
                    NavigationLink { PricesView() } label: { Label("价格", systemImage: "dollarsign.circle") }
                }

                Section("通用") {
                    if let email = model.session.me?.user.email {
                        LabeledContent("账号", value: email)
                    }
                    LabeledContent("服务端", value: model.environment.name)
                    LabeledContent("版本", value: AppModel.appVersion)
                    Button("开发信息") { showDebug = true }
                }

                Section {
                    Button("退出登录", role: .destructive) { confirmSignOut = true }
                }
            }
            .navigationTitle("设置")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .confirmationAction) { Button("完成") { dismiss() } }
            }
            .refreshable { await load() }
            .task { await load() }
            .sheet(isPresented: $addingProvider, onDismiss: { Task { await load() } }) {
                AddProviderView()
            }
            .sheet(isPresented: $showDebug) {
                DebugInfoView(environment: model.environment, status: model.events?.connection.status ?? .idle)
            }
            .confirmationDialog("退出登录？", isPresented: $confirmSignOut, titleVisibility: .visible) {
                Button("退出登录", role: .destructive) {
                    dismiss()
                    Task { await model.session.signOut() }
                }
            } message: {
                Text("这台设备上缓存的对话会一起清掉。")
            }
        }
    }

    private func agentRow(_ agent: AgentView) -> some View {
        NavigationLink { AgentEditView(agentId: agent.id) } label: {
            HStack(spacing: 12) {
                AgentAvatar(color: agent.color, isPrimary: agent.isPrimary, size: 32)
                Text(agent.name)
                Spacer()
                if agent.isPrimary { Text("主 agent").font(.caption).foregroundStyle(.secondary) }
                if agent.pinnedAt != nil { Image(systemName: "pin.fill").font(.caption).foregroundStyle(.secondary) }
            }
        }
    }

    private func load() async {
        do throws(APIError) {
            providers = try await model.session.api.providers()
            providersError = nil
        } catch {
            providersError = error.message
        }
        await model.events?.refreshAgents()
    }
}

/// 设置首页里的一行 Provider。
private struct ProviderListRow: View {
    let provider: ProviderView

    var body: some View {
        let status = ProviderPresentation.statusLine(provider)
        HStack(spacing: 12) {
            ProviderLogo(kind: provider.kind, size: 32)
            VStack(alignment: .leading, spacing: 2) {
                HStack(spacing: 6) {
                    Text(provider.name)
                    if provider.isDefault {
                        Text("默认").font(.caption2.weight(.medium)).foregroundStyle(Color.accentColor)
                            .padding(.horizontal, 6).padding(.vertical, 1)
                            .background(Color.accentColor.opacity(0.12), in: .capsule)
                    }
                }
                Text(status.text).font(.caption).foregroundStyle(status.tone.color)
            }
        }
    }
}

/// 关于你：所有 agent 默认读这一份。
struct ProfileSettingsView: View {
    @Environment(AppModel.self) private var model
    @State private var profile = UserProfile(name: "", background: "", preferences: "")
    @State private var saved: UserProfile?
    @State private var saving = false
    @State private var error: String?

    var body: some View {
        Form {
            Section {
                TextField("怎么称呼你", text: $profile.name).textContentType(.nickname)
            } header: { Text("称呼") }
            Section {
                TextField("比如：独立开发者，平时写 TypeScript", text: $profile.background, axis: .vertical).lineLimit(3...10)
            } header: { Text("背景") } footer: { Text("写得越具体，agent 回答越贴合你") }
            Section {
                TextField("比如：回答简短直接，先给结论", text: $profile.preferences, axis: .vertical).lineLimit(3...10)
            } header: { Text("偏好") } footer: {
                if let error { Text(error).foregroundStyle(Color(.statusFailed)) } else { Text("所有 agent 都会参考这些信息。单独给某个 agent 写的，在编辑 agent 里设置。") }
            }
        }
        .navigationTitle("关于你")
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItem(placement: .confirmationAction) {
                Button("保存") { Task { await save() } }
                    .disabled(saving || saved == profile)
            }
        }
        .task {
            if let p = try? await model.session.api.profile() {
                profile = p
                saved = p
            }
        }
    }

    private func save() async {
        saving = true
        defer { saving = false }
        do throws(APIError) {
            let p = try await model.session.api.saveProfile(profile)
            profile = p
            saved = p
            error = nil
        } catch {
            self.error = error.message
        }
    }
}

/// 添加一个 Provider：跟引导页「接一个模型」同一份表单，测试通过才能保存。
struct AddProviderView: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    @State private var form = ProviderFormModel()

    var body: some View {
        NavigationStack {
            ScrollView {
                ProviderFields(form: form).padding(20)
            }
            .navigationTitle("添加模型服务商")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("取消") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button("保存") {
                        Task { if await form.save(api: model.session.api) != nil { dismiss() } }
                    }
                    .disabled(!form.testOK || form.saving)
                }
                ToolbarItem(placement: .bottomBar) {
                    Button(form.testing ? "正在测试…" : (form.test == nil ? "测试连接" : "重新测试")) {
                        Task { await form.runTest(api: model.session.api) }
                    }
                    .disabled(!form.canTest || form.testing)
                }
            }
        }
    }
}
