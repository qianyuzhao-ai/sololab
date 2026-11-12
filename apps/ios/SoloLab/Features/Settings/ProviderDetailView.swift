import SoloLabCore
import SoloLabProtocol
import SwiftUI

/// 一个 Provider 的详情：状态、默认模型、设为默认、测试连接、更新 Key、删除。对应 Mac 的服务商详情页。
struct ProviderDetailView: View {
    let providerId: String
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    @State private var provider: ProviderView?
    @State private var testResult: TestProviderResponse?
    @State private var testing = false
    @State private var newKey = ""
    @State private var error: String?
    @State private var confirmDelete = false

    var body: some View {
        Form {
            if let provider {
                let status = ProviderPresentation.statusLine(provider)
                Section {
                    HStack(spacing: 12) {
                        ProviderLogo(kind: provider.kind, size: 40)
                        VStack(alignment: .leading, spacing: 2) {
                            Text(provider.name).font(.headline)
                            Text(ProviderPresentation.detailLine(provider)).font(.footnote).foregroundStyle(.secondary)
                            Text(status.text).font(.caption).foregroundStyle(status.tone.color)
                        }
                    }
                    if !provider.isDefault {
                        Button("设为默认服务商") { Task { await update(UpdateProviderRequest(isDefault: true)) } }
                    } else {
                        Label("默认服务商：新建 agent 时默认用它", systemImage: "checkmark.circle")
                            .font(.footnote).foregroundStyle(.secondary)
                    }
                }

                Section {
                    Button(testing ? "正在测试…" : "测试连接") { Task { await test() } }
                        .disabled(testing)
                    if let result = testText {
                        ResultCard(ok: result.ok, title: result.title, detail: result.detail)
                            .listRowInsets(EdgeInsets(top: 8, leading: 16, bottom: 8, trailing: 16))
                    }
                } footer: {
                    Text("测试会顺便刷新模型列表。")
                }

                if !provider.models.isEmpty {
                    Section("默认模型") {
                        Picker("默认模型", selection: Binding(
                            get: { provider.defaultModel ?? "" },
                            set: { m in Task { await update(UpdateProviderRequest(defaultModel: m)) } }
                        )) {
                            ForEach(provider.models, id: \.self) { Text($0).tag($0) }
                        }
                        .pickerStyle(.navigationLink)
                        Text("共 \(provider.models.count) 个模型").font(.footnote).foregroundStyle(.secondary)
                    }
                }

                Section {
                    SecureField("新的 API Key", text: $newKey)
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()
                    Button("保存新 Key") {
                        Task {
                            await update(UpdateProviderRequest(apiKey: newKey.trimmingCharacters(in: .whitespaces)))
                            newKey = ""
                            await test()
                        }
                    }
                    .disabled(newKey.trimmingCharacters(in: .whitespaces).count < 8)
                } header: {
                    Text("更新 Key")
                } footer: {
                    Text("现在的 Key 末尾是 \(provider.keyHint)。保存后会自动测试一次。")
                }

                Section {
                    Button("删除这个服务商", role: .destructive) { confirmDelete = true }
                } footer: {
                    if let count = provider.agentCount, count > 0 {
                        Text("有 \(count) 个 agent 在用它，删除前先给它们换个模型。")
                    }
                }
            } else if error == nil {
                ProgressView()
            }
            if let error {
                Section { Text(error).foregroundStyle(Color(.statusFailed)) }
            }
        }
        .navigationTitle(provider?.name ?? "模型服务商")
        .navigationBarTitleDisplayMode(.inline)
        .task { await load() }
        .confirmationDialog("删除这个服务商？", isPresented: $confirmDelete, titleVisibility: .visible) {
            Button("删除", role: .destructive) { Task { await delete() } }
        } message: {
            Text("保存的 Key 会一起删掉，没法恢复。")
        }
    }

    private var testText: (ok: Bool, title: String, detail: String)? {
        switch testResult {
        case .okTrue(let ok): (true, "连接成功", "找到 \(ok.models.count) 个可用模型")
        case .okFalse(let bad): (false, "连接失败", "\(ProviderPresentation.errorText(bad.error))（\(bad.detail)）")
        default: nil
        }
    }

    private func load() async {
        do throws(APIError) {
            provider = try await model.session.api.providers().first { $0.id == providerId }
            if provider == nil { error = "找不到这个服务商" }
        } catch {
            self.error = error.message
        }
    }

    private func update(_ body: UpdateProviderRequest) async {
        do throws(APIError) {
            provider = try await model.session.api.updateProvider(id: providerId, body)
            error = nil
        } catch {
            self.error = error.message
        }
    }

    private func test() async {
        testing = true
        defer { testing = false }
        do throws(APIError) {
            let tested = try await model.session.api.testProvider(id: providerId)
            provider = tested.provider
            testResult = tested.result
            error = nil
        } catch {
            self.error = error.message
        }
    }

    private func delete() async {
        do throws(APIError) {
            try await model.session.api.deleteProvider(id: providerId)
            dismiss()
        } catch {
            self.error = error.message
        }
    }
}
