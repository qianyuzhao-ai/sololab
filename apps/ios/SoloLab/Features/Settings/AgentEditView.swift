import SoloLabCore
import SoloLabProtocol
import SwiftUI

/// 新建或编辑一个 agent：名字、颜色、性格、模型、单独的「关于你」、置顶、删除。对应 Mac 的编辑 agent 页。
/// 还有：能用哪些 MCP / Skill / 本机 MCP（默认什么都不给，要用就勾上），预算和长期记忆在下一层页面。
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
    @State private var mcpList: [McpView] = []
    @State private var skillList: [SkillView] = []
    @State private var localList: [LocalMcpView] = []
    // 勾上的能力。先用 agent 原来的；列表没加载出来的那些也原样保留，不会被误收回
    @State private var mcpIds: Set<String> = []
    @State private var skillIds: Set<String> = []
    @State private var localIds: Set<String> = []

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

            Section {
                if mcpList.isEmpty && skillList.isEmpty && localList.isEmpty {
                    Text("还没有接 MCP 或 Skill，在设置 → 自定义里添加。").foregroundStyle(.secondary)
                }
                ForEach(mcpList, id: \.id) { mcp in
                    capabilityToggle(mcp.name, kind: "MCP", disabled: !mcp.enabled, id: mcp.id, in: $mcpIds)
                }
                ForEach(localList, id: \.id) { server in
                    capabilityToggle(server.name, kind: "本机 MCP · \(server.deviceName)", disabled: !server.enabled, id: server.id, in: $localIds)
                }
                ForEach(skillList, id: \.id) { skill in
                    capabilityToggle(skill.name, kind: "Skill", disabled: !skill.enabled, id: skill.id, in: $skillIds)
                }
            } header: {
                Text("能用的 MCP 和 Skill")
            } footer: {
                Text("默认什么都不给，要用就勾上。保存后从下一次调用工具开始生效。")
            }

            if let agentId {
                Section {
                    NavigationLink { BudgetView(agentId: agentId) } label: { Label("预算", systemImage: "gauge.with.dots.needle.33percent") }
                    NavigationLink { MemoriesView(agentId: agentId) } label: { Label("长期记忆", systemImage: "brain") }
                }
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
                mcpIds = Set(d.mcpIds)
                skillIds = Set(d.skillIds ?? [])
                localIds = Set(d.localMcpIds ?? [])
            } catch {
                self.error = error.message
                return
            }
        } else {
            choiceId = Onboarding.defaultChoice(providers)?.id ?? ""
            color = .blue
        }
        mcpList = (try? await api.mcpConnections()) ?? []
        skillList = (try? await api.skills()) ?? []
        localList = (try? await api.localMcp()) ?? []
        loaded = true
    }

    private func save() async {
        guard let picked else { return }
        saving = true
        defer { saving = false }
        let api = model.session.api
        let trimmedPersona = persona.trimmingCharacters(in: .whitespacesAndNewlines)
        do throws(APIError) {
            if let agentId {
                // 整份替换：权限也在里面
                detail = try await api.updateAgent(id: agentId, UpdateAgentRequest(
                    name: trimmedName, color: color, persona: trimmedPersona, model: picked.ref,
                    profileOverride: ownProfile ? profile : nil,
                    mcpIds: mcpIds.sorted(), skillIds: skillIds.sorted(), localMcpIds: localIds.sorted()))
            } else {
                _ = try await api.createAgent(CreateAgentRequest(
                    name: trimmedName, color: color, persona: trimmedPersona, model: picked.ref,
                    profileOverride: ownProfile ? profile : nil,
                    mcpIds: mcpIds.sorted(), skillIds: skillIds.sorted(), localMcpIds: localIds.sorted()))
            }
            await model.events?.refreshAgents()
            dismiss()
        } catch {
            self.error = error.message
        }
    }

    /// 一个能力的开关：名字、类型，停用的标出来（勾了也暂时不生效）。
    private func capabilityToggle(_ name: String, kind: String, disabled: Bool, id: String, in set: Binding<Set<String>>) -> some View {
        Toggle(isOn: Binding(
            get: { set.wrappedValue.contains(id) },
            set: { on in if on { set.wrappedValue.insert(id) } else { set.wrappedValue.remove(id) } }
        )) {
            VStack(alignment: .leading, spacing: 2) {
                Text(name)
                Text(disabled ? "\(kind) · 已停用，勾了也暂时不生效" : kind).font(.caption).foregroundStyle(.secondary)
            }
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
