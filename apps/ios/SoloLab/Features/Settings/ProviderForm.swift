import SoloLabCore
import SoloLabProtocol
import SwiftUI

/// 新加一个 Provider 的表单状态：引导页「接一个模型」和设置页「添加」共用。照 Mac 的 useProviderForm。
/// 必须先测试连接成功才能保存。
@MainActor
@Observable
final class ProviderFormModel {
    var kind: ProviderKind = .deepseek { didSet { if kind != oldValue { test = nil } } }
    var baseUrl = "" { didSet { if baseUrl != oldValue { test = nil } } }
    var apiKey = "" { didSet { if apiKey != oldValue { test = nil } } }
    private(set) var test: TestProviderResponse?
    private(set) var testing = false
    private(set) var saving = false
    var error: String?

    var relay: Bool { kind == .openaiCompatible }
    var canTest: Bool {
        apiKey.trimmingCharacters(in: .whitespaces).count >= 8 && (!relay || !baseUrl.trimmingCharacters(in: .whitespaces).isEmpty)
    }
    var testOK: Bool { if case .okTrue = test { true } else { false } }
    var models: [String] { if case .okTrue(let ok) = test { ok.models } else { [] } }

    func runTest(api: APIClient) async {
        testing = true
        error = nil
        defer { testing = false }
        do throws(APIError) {
            test = try await api.testProviderDraft(TestProviderRequest(
                kind: kind, baseUrl: relay ? baseUrl.trimmingCharacters(in: .whitespaces) : nil,
                apiKey: apiKey.trimmingCharacters(in: .whitespaces)))
        } catch {
            self.error = error.message
        }
    }

    /// 保存。成功返回新的 Provider，失败返回 nil（错误放在 error 里）。默认模型用测试拿到的第一个。
    func save(api: APIClient) async -> ProviderView? {
        saving = true
        error = nil
        defer { saving = false }
        do throws(APIError) {
            return try await api.createProvider(CreateProviderRequest(
                kind: kind, baseUrl: relay ? baseUrl.trimmingCharacters(in: .whitespaces) : nil,
                apiKey: apiKey.trimmingCharacters(in: .whitespaces), defaultModel: models.first))
        } catch {
            self.error = error.message
            return nil
        }
    }

    /// 测试结果卡片要显示的话。
    var result: (ok: Bool, title: String, detail: String)? {
        switch test {
        case .okTrue(let ok):
            let first = ok.models.first.map { "，默认用 \($0)" } ?? ""
            return (true, "连接成功", "找到 \(ok.models.count) 个可用模型\(first)，之后可以在设置里换")
        case .okFalse(let bad):
            return (false, "连接失败", "\(ProviderPresentation.errorText(bad.error))（\(bad.detail)）")
        default:
            return nil
        }
    }

    /// API Key 输入框下面的红字：只有 Key 本身的问题才标在 Key 上。
    var keyError: String? {
        if case .okFalse(let bad) = test, bad.error == .unauthorized { return "Key 无效（\(bad.detail)），检查一下有没有复制完整" }
        return nil
    }
}

/// 表单的输入部分：四张厂商卡片 + Base URL（中转站才有）+ API Key + 测试结果。按钮由用的地方自己放。
struct ProviderFields: View {
    @Bindable var form: ProviderFormModel

    var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            HStack(spacing: 10) {
                ForEach(ProviderPresentation.kinds, id: \.self) { kind in
                    ProviderOption(kind: kind, selected: form.kind == kind) { form.kind = kind }
                }
            }
            if form.relay {
                FormField(label: "Base URL", helper: "中转站的接口地址，一般以 /v1 结尾") {
                    TextField("https://api.example.com/v1", text: $form.baseUrl)
                        .keyboardType(.URL)
                        .textContentType(.URL)
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()
                }
            }
            FormField(label: "API Key", helper: "只保存在你的账号里，界面上只显示末尾几位", error: form.keyError) {
                SecureField("sk-…", text: $form.apiKey)
                    .textInputAutocapitalization(.never)
                    .autocorrectionDisabled()
            }
            if let result = form.result {
                ResultCard(ok: result.ok, title: result.title, detail: result.detail)
            }
            if let error = form.error {
                Text(error).font(.footnote).foregroundStyle(Color(.statusFailed))
            }
        }
    }
}
