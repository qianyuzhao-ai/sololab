import SoloLabCore
import SoloLabProtocol
import SwiftUI

/// 新建或编辑一个 agent：名字、颜色、性格、模型、单独的「关于你」、置顶、删除。对应 Mac 的编辑 agent 页。
/// 能用哪些 MCP / Skill、预算、记忆，这一轮先不在 iOS 上改；保存时把原来的权限原样带回去，不会被收回。
struct AgentEditView: View {
    /// nil 是新建。
    let agentId: String?
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss

    @State private var detail: AgentDetail?
    @State private var name = ""
    @State private var color = AgentColor.blue
    @State private var persona = ""
    @State private var choices: [Onboarding.ModelChoice] = []
    @State private var choiceId = ""
    @State private var ownProfile = false
    @State private var profile = UserProfile(name: "", background: "", preferences: "")
    @State private var saving = false
    @State private var error: String?
    @State private var confirmDelete = false
    @State private var loaded = false

    private var picked: Onboarding.ModelChoice? { choices.first { $0.id == choiceId } }
    private var trimmedName: String { name.trimmingCharacters(in: .whitespaces) }

    var body: some View {
        Form {
            Section {
                HStack(spacing: 14) {
                    AgentAvatar(color: color, isPrimary: detail?.isPrimary ?? false)
                    VStack(alignment: .leading, spacing: 2) {
                        Text(trimmedName.isEmpty ? "还没起名字" : trimmedName).font(.headline)
                        Text((detail?.isPrimary == true ? "主 agent" : "工作 agent") + (picked.map { " · \($0.model)" } ?? ""))
                            .font(.footnote).foregroundStyle(.secondary)
                    }
                }
            }

            Section("名字") {
                TextField("比如：研究员", text: $name)
            }
            Section("颜色") {
                AgentColorPicker(selection: $color).padding(.vertical, 4)
            }
            Section {
                TextField("比如：严谨、耐心。查资料时给出处，拿不准就说拿不准。", text: $persona, axis: .vertical)
                    .lineLimit(3...10)
            } header: { Text("性格") } footer: { Text("会写进它的系统提示词里") }

            Section {
                Picker("模型", selection: $choiceId) {
                    if picked == nil { Text("还没选模型").tag("") }
                    ForEach(choices) { Text("\($0.model)（\($0.providerName)）").tag($0.id) }
                }
                .pickerStyle(.navigationLink)
            } header: { Text("模型") } footer: {
                if choices.isEmpty { Text("还没有测试通过的模型服务商，先在设置里添加一个。") }
            }

            Section {
                Toggle("单独写给它的「关于你」", isOn: $ownProfile)
                if ownProfile {
                    TextField("怎么称呼你", text: $profile.name)
                    TextField("背景", text: $profile.background, axis: .vertical).lineLimit(2...6)
                    TextField("偏好", text: $profile.preferences, axis: .vertical).lineLimit(2...6)
                }
            } footer: {
                Text(ownProfile ? "这个 agent 只看这一份，不看默认的。" : "用的是默认的「关于你」。")
            }

            if let detail {
                Section {
                    Toggle("置顶", isOn: Binding(
                        get: { detail.pinnedAt != nil },
                        set: { on in Task { await pin(on) } }
                    ))
                } footer: {
                    Text("置顶的显示在首页最上面，可以置顶好几个。")
                }
                if !detail.isPrimary {
                    Section {
                        Button("删除这个 agent", role: .destructive) { confirmDelete = true }
                    }
                }
            }

            if let error {
                Section { Text(error).foregroundStyle(Color(.statusFailed)) }
            }
        }
        .navigationTitle(agentId == nil ? "新建 agent" : "编辑 agent")
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItem(placement: .confirmationAction) {
                Button(agentId == nil ? "创建" : "保存") { Task { await save() } }
                    .disabled(saving || !loaded || trimmedName.isEmpty || picked == nil)
            }
        }
        .confirmationDialog("删除这个 agent？", isPresented: $confirmDelete, titleVisibility: .visible) {
            Button("删除", role: .destructive) { Task { await delete() } }
        } message: {
            Text("它的对话记录和设置会一起删掉，没法恢复。")
        }
        .task { await load() }
    }

    private func load() async {
        let api = model.session.api
        let providers = (try? await api.providers()) ?? []
        choices = Onboarding.modelChoices(providers)
        if let agentId {
            do throws(APIError) {
                let d = try await api.agentDetail(id: agentId)
                detail = d
                name = d.name
                color = d.color
                persona = d.persona
                choiceId = d.model.map { "\($0.providerId)::\($0.model)" } ?? ""
                ownProfile = d.profileOverride != nil
                if let p = d.profileOverride { profile = p }
            } catch {
                self.error = error.message
                return
            }
        } else {
            choiceId = Onboarding.defaultChoice(providers)?.id ?? ""
            color = .blue
        }
        loaded = true
    }

    private func save() async {
        guard let picked else { return }
        saving = true
        defer { saving = false }
        let api = model.session.api
        let trimmedPersona = persona.trimmingCharacters(in: .whitespacesAndNewlines)
        do throws(APIError) {
            if let agentId, let current = detail {
                detail = try await api.updateAgent(id: agentId, UpdateAgentRequest(
                    name: trimmedName, color: color, persona: trimmedPersona, model: picked.ref,
                    profileOverride: ownProfile ? profile : nil,
                    // 这一轮 iOS 不改能力权限：原样带回去
                    mcpIds: current.mcpIds, skillIds: current.skillIds, localMcpIds: current.localMcpIds))
            } else {
                _ = try await api.createAgent(CreateAgentRequest(
                    name: trimmedName, color: color, persona: trimmedPersona, model: picked.ref,
                    profileOverride: ownProfile ? profile : nil))
            }
            await model.events?.refreshAgents()
            dismiss()
        } catch {
            self.error = error.message
        }
    }

    private func pin(_ on: Bool) async {
        guard let agentId else { return }
        do throws(APIError) {
            let view = try await model.session.api.pinAgent(id: agentId, pinned: on)
            detail?.pinnedAt = view.pinnedAt
            await model.events?.refreshAgents()
        } catch {
            self.error = error.message
        }
    }

    private func delete() async {
        guard let agentId else { return }
        do throws(APIError) {
            try await model.session.api.deleteAgent(id: agentId)
            await model.events?.refreshAgents()
            dismiss()
        } catch {
            self.error = error.message
        }
    }
}
