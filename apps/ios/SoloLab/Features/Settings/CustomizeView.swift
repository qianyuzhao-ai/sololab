import SoloLabCore
import SoloLabProtocol
import SwiftUI
import UniformTypeIdentifiers

/// 设置 → 自定义：远程 MCP、Mac 上的本机 MCP（只读）、Skill。对应 Mac 的「自定义」页。
/// 这些接给整个应用；要让哪个 agent 用，到它的编辑页里勾上。
struct CustomizeView: View {
    @Environment(AppModel.self) private var model
    @State private var connections: [McpView] = []
    @State private var local: [LocalMcpView] = []
    @State private var skills: [SkillView] = []
    @State private var error: String?
    @State private var addingMcp = false
    @State private var newSkill = false
    @State private var importing = false

    var body: some View {
        List {
            if let error {
                Section { Text(error).foregroundStyle(Color(.statusFailed)) }
            }

            Section {
                ForEach(connections, id: \.id) { mcp in
                    NavigationLink { McpDetailView(connectionId: mcp.id) } label: { McpRow(mcp: mcp) }
                }
                Button { addingMcp = true } label: { Label("添加远程 MCP", systemImage: "plus") }
            } header: {
                Text("远程 MCP")
            } footer: {
                Text("接给整个应用。要让哪个 agent 用，到它的编辑页里勾上。")
            }

            Section {
                if local.isEmpty {
                    Text("还没有本机 MCP。").foregroundStyle(.secondary)
                }
                ForEach(local, id: \.id) { server in
                    VStack(alignment: .leading, spacing: 2) {
                        HStack {
                            Text(server.name)
                            Spacer()
                            Text(server.online ? "在线" : "离线")
                                .font(.caption)
                                .foregroundStyle(server.online ? Color(.statusDone) : .secondary)
                        }
                        Text("\(server.deviceName) · \(server.tools.count) 个工具" + (server.enabled ? "" : " · 已停用"))
                            .font(.footnote).foregroundStyle(.secondary)
                    }
                }
            } header: {
                Text("本机 MCP")
            } footer: {
                Text("工具在配置它的 Mac 上运行，在 Mac 客户端里添加和编辑。")
            }

            Section {
                ForEach(skills, id: \.id) { skill in
                    NavigationLink { SkillDetailView(skillId: skill.id) } label: { SkillRow(skill: skill) }
                }
                Button { newSkill = true } label: { Label("新建 Skill", systemImage: "plus") }
                Button { importing = true } label: { Label("从文件导入", systemImage: "doc.badge.plus") }
            } header: {
                Text("Skill")
            } footer: {
                Text("给 agent 写一份说明，需要时再加载。带脚本的 Skill 只收说明部分。")
            }
        }
        .navigationTitle("自定义")
        .navigationBarTitleDisplayMode(.inline)
        .refreshable { await load() }
        .task { await load() }
        .sheet(isPresented: $addingMcp, onDismiss: { Task { await load() } }) { McpFormView(existing: nil) }
        .sheet(isPresented: $newSkill, onDismiss: { Task { await load() } }) {
            SkillEditorView(skillId: nil, markdown: SkillEditorView.template)
        }
        .fileImporter(isPresented: $importing, allowedContentTypes: [UTType(filenameExtension: "md") ?? .plainText, .plainText]) { result in
            Task { await importSkill(result) }
        }
    }

    private func load() async {
        let api = model.session.api
        do throws(APIError) {
            connections = try await api.mcpConnections()
            skills = try await api.skills()
            local = (try? await api.localMcp()) ?? []
            error = nil
        } catch {
            self.error = error.message
        }
    }

    private func importSkill(_ result: Result<URL, any Error>) async {
        guard case .success(let url) = result else { return }
        let scoped = url.startAccessingSecurityScopedResource()
        defer { if scoped { url.stopAccessingSecurityScopedResource() } }
        guard let text = try? String(contentsOf: url, encoding: .utf8) else {
            error = "读不到这个文件，请重新选择"
            return
        }
        do throws(APIError) {
            _ = try await model.session.api.saveSkill(markdown: text)
            await load()
        } catch {
            self.error = error.message
        }
    }
}

private struct McpRow: View {
    let mcp: McpView

    var body: some View {
        VStack(alignment: .leading, spacing: 2) {
            HStack {
                Text(mcp.name)
                Spacer()
                McpStatusText(mcp: mcp)
            }
            Text("\(mcp.tools.count) 个工具 · \(mcp.agentIds.count) 个 agent 能用" + (mcp.enabled ? "" : " · 已停用"))
                .font(.footnote).foregroundStyle(.secondary)
        }
    }
}

/// 连接状态的一小段字：测试通过 / 连接失败 / 未测试 / 需要授权。
struct McpStatusText: View {
    let mcp: McpView

    var body: some View {
        let (text, color): (String, Color) = {
            if let oauth = mcp.oauth, oauth.status != .authorized {
                return (oauth.status == .reauthorize ? "需要重新授权" : "未授权", Color(.statusWaiting))
            }
            switch mcp.status {
            case .ready: return ("测试通过", Color(.statusDone))
            case .failed: return ("连接失败", Color(.statusFailed))
            default: return ("未测试", .secondary)
            }
        }()
        Text(text).font(.caption).foregroundStyle(color)
    }
}

private struct SkillRow: View {
    let skill: SkillView

    var body: some View {
        VStack(alignment: .leading, spacing: 2) {
            HStack {
                Text(skill.name).font(.body.monospaced())
                Spacer()
                if !skill.enabled { Text("已停用").font(.caption).foregroundStyle(.secondary) }
            }
            Text(skill.description).font(.footnote).foregroundStyle(.secondary).lineLimit(2)
            if skill.hasScripts {
                Text("脚本暂不支持执行").font(.caption).foregroundStyle(Color(.statusWaiting))
            }
        }
    }
}

// MARK: - 远程 MCP 详情

struct McpDetailView: View {
    let connectionId: String
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    @Environment(\.openURL) private var openURL
    @State private var mcp: McpView?
    @State private var error: String?
    @State private var testing = false
    @State private var editing = false
    @State private var confirmDelete = false

    var body: some View {
        Form {
            if let mcp {
                Section {
                    LabeledContent("地址") { Text(mcp.url).font(.footnote).lineLimit(2) }
                    LabeledContent("传输方式", value: mcp.transport == .sse ? "SSE" : "Streamable HTTP")
                    LabeledContent("认证", value: authText(mcp))
                    LabeledContent("状态") { McpStatusText(mcp: mcp) }
                    Toggle("启用此连接", isOn: Binding(get: { mcp.enabled }, set: { on in Task { await toggle(on) } }))
                }
                if mcp.authType == .oauth {
                    Section {
                        Button(mcp.oauth?.status == .authorized ? "重新授权" : "授权") { Task { await authorize() } }
                    } footer: {
                        Text("会在浏览器里打开服务方的授权页。授权完回到 App，状态会自动刷新。")
                    }
                }
                Section {
                    Button(testing ? "正在测试…" : "测试连接") { Task { await test() } }.disabled(testing)
                    if let e = mcp.error { Text(e).font(.footnote).foregroundStyle(Color(.statusFailed)) }
                }
                Section("工具（\(mcp.tools.count)）") {
                    if mcp.tools.isEmpty {
                        Text(mcp.status == .ready ? "服务没有提供工具。" : "测试连接后会显示可用工具。").foregroundStyle(.secondary)
                    }
                    ForEach(mcp.tools, id: \.name) { tool in
                        VStack(alignment: .leading, spacing: 2) {
                            Text(tool.name).font(.footnote.monospaced())
                            if !tool.description.isEmpty {
                                Text(tool.description).font(.caption).foregroundStyle(.secondary).lineLimit(3)
                            }
                        }
                    }
                }
                Section("能用的 agent") {
                    let names = mcp.agentIds.compactMap { id in model.events?.agents.first { $0.id == id }?.name }
                    Text(names.isEmpty ? "还没有（到 agent 的编辑页里勾上）" : names.joined(separator: "、"))
                        .foregroundStyle(names.isEmpty ? .secondary : .primary)
                }
                Section {
                    Button("删除这个连接", role: .destructive) { confirmDelete = true }
                }
            } else if error == nil {
                ProgressView()
            }
            if let error { Section { Text(error).foregroundStyle(Color(.statusFailed)) } }
        }
        .navigationTitle(mcp?.name ?? "MCP 连接")
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            if mcp != nil { ToolbarItem(placement: .primaryAction) { Button("编辑") { editing = true } } }
        }
        .sheet(isPresented: $editing, onDismiss: { Task { await load() } }) { McpFormView(existing: mcp) }
        .confirmationDialog("删除这个连接？", isPresented: $confirmDelete, titleVisibility: .visible) {
            Button("删除", role: .destructive) { Task { await delete() } }
        } message: {
            Text("所有 agent 对它的使用权限会一起取消。")
        }
        .task { await load() }
    }

    private func authText(_ mcp: McpView) -> String {
        switch mcp.authType {
        case .bearer: "Token · \(mcp.credentialHint)"
        case .headers: "自定义请求头"
        case .oauth: "OAuth"
        default: "无需认证"
        }
    }

    private func run(_ body: () async throws(APIError) -> McpView?) async {
        do throws(APIError) {
            if let next = try await body() { mcp = next }
            error = nil
        } catch {
            self.error = error.message
        }
    }

    private func load() async {
        await run { () throws(APIError) in
            let found = try await model.session.api.mcpConnections().first { $0.id == connectionId }
            if found == nil { error = "找不到这个连接" }
            return found
        }
    }

    private func toggle(_ on: Bool) async { await run { () throws(APIError) in try await model.session.api.toggleMcp(id: connectionId, enabled: on) } }

    private func test() async {
        testing = true
        defer { testing = false }
        await run { () throws(APIError) in try await model.session.api.testMcp(id: connectionId) }
    }

    private func authorize() async {
        do throws(APIError) {
            openURL(try await model.session.api.startMcpOAuth(id: connectionId))
        } catch {
            self.error = error.message
        }
    }

    private func delete() async {
        do throws(APIError) {
            try await model.session.api.deleteMcp(id: connectionId)
            dismiss()
        } catch {
            self.error = error.message
        }
    }
}

// MARK: - 添加 / 编辑远程 MCP

struct McpFormView: View {
    let existing: McpView?
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss

    enum AuthKind: String, CaseIterable { case none, bearer, headers, oauth }

    @State private var name = ""
    @State private var url = ""
    @State private var sse = false
    @State private var enabled = true
    @State private var authKind = AuthKind.none
    @State private var token = ""
    @State private var headers: [HeaderRow] = [HeaderRow()]
    @State private var clientId = ""
    @State private var clientSecret = ""
    @State private var issuer = ""
    @State private var saving = false
    @State private var error: String?

    struct HeaderRow: Identifiable {
        let id = UUID()
        var name = ""
        var value = ""
    }

    private var editing: Bool { existing != nil }

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    TextField("比如：公司知识库", text: $name)
                } header: { Text("连接名称") }
                Section {
                    TextField("https://", text: $url)
                        .keyboardType(.URL).textInputAutocapitalization(.never).autocorrectionDisabled()
                    Picker("传输方式", selection: $sse) {
                        Text("Streamable HTTP（推荐）").tag(false)
                        Text("SSE（兼容旧服务）").tag(true)
                    }
                } header: { Text("MCP 地址") } footer: { Text("凭证请填在下面，不要放进地址。") }

                Section {
                    Picker("认证方式", selection: $authKind) {
                        Text("无需认证").tag(AuthKind.none)
                        Text("Token").tag(AuthKind.bearer)
                        Text("自定义请求头").tag(AuthKind.headers)
                        Text("OAuth").tag(AuthKind.oauth)
                    }
                    switch authKind {
                    case .bearer:
                        SecureField(editing ? "留空保留原 Token" : "只填 Token，不包含 Bearer", text: $token)
                            .textInputAutocapitalization(.never).autocorrectionDisabled()
                    case .headers:
                        ForEach($headers) { $row in
                            HStack {
                                TextField("名称", text: $row.name).textInputAutocapitalization(.never).autocorrectionDisabled()
                                SecureField("值", text: $row.value)
                            }
                        }
                        .onDelete { headers.remove(atOffsets: $0) }
                        Button("再加一个请求头") { headers.append(HeaderRow()) }
                    case .oauth:
                        TextField("Client ID（可选）", text: $clientId).textInputAutocapitalization(.never).autocorrectionDisabled()
                        SecureField("Client Secret（可选）", text: $clientSecret)
                        TextField("授权服务器 Issuer（可选）", text: $issuer)
                            .keyboardType(.URL).textInputAutocapitalization(.never).autocorrectionDisabled()
                    case .none:
                        EmptyView()
                    }
                } header: { Text("认证") } footer: {
                    switch authKind {
                    case .bearer: Text("Token 加密保存，界面只显示末尾几位。")
                    case .headers: Text("请求头的值都会加密保存。" + (editing ? "编辑时留空保留原配置。" : ""))
                    case .oauth: Text("服务无法自动注册时才需要填。保存后在详情页点「授权」。")
                    case .none: Text("")
                    }
                }

                Section { Toggle("启用此连接", isOn: $enabled) }

                if let error { Section { Text(error).foregroundStyle(Color(.statusFailed)) } }
            }
            .navigationTitle(editing ? "编辑 MCP 连接" : "添加远程 MCP")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("取消") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button(saving ? "正在保存…" : "保存") { Task { await save() } }
                        .disabled(saving || name.trimmingCharacters(in: .whitespaces).isEmpty || url.trimmingCharacters(in: .whitespaces).isEmpty)
                }
            }
            .onAppear(perform: fill)
        }
    }

    private func fill() {
        guard let existing else { return }
        name = existing.name
        url = existing.url
        sse = existing.transport == .sse
        enabled = existing.enabled
        authKind = AuthKind(rawValue: existing.authType.rawValue) ?? .none
    }

    /// 编辑时：认证方式没变、凭证也没填，就不发 auth（服务端保留原来的）。
    private var auth: McpAuth? {
        let unchanged = existing.map { AuthKind(rawValue: $0.authType.rawValue) == authKind } ?? false
        switch authKind {
        case .none:
            return unchanged ? nil : .none(McpAuthNone())
        case .bearer:
            let t = token.trimmingCharacters(in: .whitespaces)
            return t.isEmpty && unchanged ? nil : .bearer(McpAuthBearer(token: t))
        case .headers:
            let rows = headers.map { McpAuthHeadersHeaders(name: $0.name.trimmingCharacters(in: .whitespaces), value: $0.value.trimmingCharacters(in: .whitespaces)) }
                .filter { !$0.name.isEmpty || !$0.value.isEmpty }
            return rows.isEmpty && unchanged ? nil : .headers(McpAuthHeaders(headers: rows))
        case .oauth:
            func opt(_ s: String) -> String? { let t = s.trimmingCharacters(in: .whitespaces); return t.isEmpty ? nil : t }
            let config = McpAuthOauth(clientId: opt(clientId), clientSecret: opt(clientSecret), issuer: opt(issuer))
            return unchanged && config == McpAuthOauth() ? nil : .oauth(config)
        }
    }

    private func save() async {
        saving = true
        defer { saving = false }
        let api = model.session.api
        let trimmedName = name.trimmingCharacters(in: .whitespaces)
        let trimmedUrl = url.trimmingCharacters(in: .whitespaces)
        let transport: CreateMcpRequestTransport = sse ? .sse : .http
        do throws(APIError) {
            if let existing {
                _ = try await api.updateMcp(id: existing.id, UpdateMcpRequest(
                    name: trimmedName, url: trimmedUrl, transport: transport, enabled: enabled, auth: auth))
            } else {
                _ = try await api.createMcp(CreateMcpRequest(
                    name: trimmedName, url: trimmedUrl, transport: transport, enabled: enabled, auth: auth ?? .none(McpAuthNone())))
            }
            dismiss()
        } catch {
            self.error = error.message
        }
    }
}

// MARK: - Skill

struct SkillDetailView: View {
    let skillId: String
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    @State private var skill: SkillDetail?
    @State private var error: String?
    @State private var editing = false
    @State private var confirmDelete = false

    var body: some View {
        Form {
            if let skill {
                Section {
                    LabeledContent("名字") { Text(skill.name).font(.body.monospaced()) }
                    Text(skill.description).foregroundStyle(.secondary)
                    Toggle("启用", isOn: Binding(get: { skill.enabled }, set: { on in Task { await toggle(on) } }))
                    LabeledContent("能用的 agent", value: "\(skill.agentCount) 个")
                } footer: {
                    if skill.hasScripts { Text("这份 Skill 带脚本，脚本暂不支持执行，只用说明部分。") }
                }
                Section("内容") {
                    Text(skill.markdown).font(.footnote.monospaced()).textSelection(.enabled)
                }
                Section {
                    Button("删除这份 Skill", role: .destructive) { confirmDelete = true }
                }
            } else if error == nil {
                ProgressView()
            }
            if let error { Section { Text(error).foregroundStyle(Color(.statusFailed)) } }
        }
        .navigationTitle(skill?.name ?? "Skill")
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            if skill != nil { ToolbarItem(placement: .primaryAction) { Button("编辑") { editing = true } } }
        }
        .sheet(isPresented: $editing, onDismiss: { Task { await load() } }) {
            SkillEditorView(skillId: skillId, markdown: skill?.markdown ?? "")
        }
        .confirmationDialog("删除这份 Skill？", isPresented: $confirmDelete, titleVisibility: .visible) {
            Button("删除", role: .destructive) { Task { await delete() } }
        } message: {
            Text("所有 agent 对这份 Skill 的使用权限会一起取消。")
        }
        .task { await load() }
    }

    private func load() async {
        do throws(APIError) {
            skill = try await model.session.api.skill(id: skillId)
        } catch {
            self.error = error.message
        }
    }

    private func toggle(_ on: Bool) async {
        do throws(APIError) {
            skill = try await model.session.api.toggleSkill(id: skillId, enabled: on)
        } catch {
            self.error = error.message
        }
    }

    private func delete() async {
        do throws(APIError) {
            try await model.session.api.deleteSkill(id: skillId)
            dismiss()
        } catch {
            self.error = error.message
        }
    }
}

/// 写 / 改一份 SKILL.md：顶部 YAML 写 name 和 description，下面是正文。
struct SkillEditorView: View {
    let skillId: String?
    @State var markdown: String
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    @State private var saving = false
    @State private var error: String?

    static let template = """
    ---
    name: my-skill
    description: 一句话说明这份 Skill 什么时候用
    ---

    在这里写正文：一步步怎么做、注意什么。
    """

    var body: some View {
        NavigationStack {
            VStack(spacing: 0) {
                if let error {
                    Text(error).font(.footnote).foregroundStyle(Color(.statusFailed)).padding(.horizontal).padding(.top, 8)
                }
                TextEditor(text: $markdown)
                    .font(.footnote.monospaced())
                    .textInputAutocapitalization(.never)
                    .autocorrectionDisabled()
                    .padding(.horizontal, 12)
            }
            .navigationTitle(skillId == nil ? "新建 Skill" : "编辑 Skill")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("取消") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button(saving ? "正在保存…" : "保存") { Task { await save() } }.disabled(saving || markdown.isEmpty)
                }
            }
        }
    }

    private func save() async {
        saving = true
        defer { saving = false }
        do throws(APIError) {
            _ = try await model.session.api.saveSkill(markdown: markdown, id: skillId)
            dismiss()
        } catch {
            self.error = error.message
        }
    }
}
