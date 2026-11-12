import SwiftUI

/// 一个表单项：上面标签、中间输入框（系统的 TextField / SecureField，套一层浅灰底）、下面说明或错误。
/// 引导页照 Figma 用这种「标签在上」的排法；设置页用系统的 Form。
struct FormField<Content: View>: View {
    let label: String
    var helper: String?
    var error: String?
    @ViewBuilder let content: Content

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            Text(label).font(.subheadline.weight(.medium))
            content
                .padding(.horizontal, 14)
                .padding(.vertical, 12)
                .frame(minHeight: 48)
                .background(.fill.tertiary, in: .rect(cornerRadius: 12))
                .overlay {
                    if error != nil {
                        RoundedRectangle(cornerRadius: 12).strokeBorder(Color(.statusFailed), lineWidth: 1)
                    }
                }
            if let text = error ?? helper {
                Text(text)
                    .font(.caption)
                    .foregroundStyle(error != nil ? Color(.statusFailed) : .secondary)
            }
        }
    }
}

/// 测试连接的结果：绿点「连接成功」或红点「连接失败」，下面一行说明。照 Figma「引导-测试成功 / 失败」。
struct ResultCard: View {
    let ok: Bool
    let title: String
    let detail: String

    var body: some View {
        HStack(alignment: .firstTextBaseline, spacing: 10) {
            Circle().fill(color).frame(width: 8, height: 8)
            VStack(alignment: .leading, spacing: 2) {
                Text(title).font(.subheadline.weight(.medium))
                Text(detail).font(.footnote).foregroundStyle(.secondary)
            }
            Spacer(minLength: 0)
        }
        .padding(14)
        .background(color.opacity(0.08), in: .rect(cornerRadius: 12))
        .overlay(RoundedRectangle(cornerRadius: 12).strokeBorder(color.opacity(0.6), lineWidth: 1))
    }

    private var color: Color { ok ? Color(.statusDone) : Color(.statusFailed) }
}

#Preview {
    VStack(spacing: 16) {
        FormField(label: "Base URL", helper: "中转站的接口地址，一般以 /v1 结尾") {
            TextField("https://", text: .constant("https://api.example-relay.com/v1"))
        }
        FormField(label: "API Key", error: "Key 不对或没有权限") {
            SecureField("sk-", text: .constant("sk-123456"))
        }
        ResultCard(ok: true, title: "连接成功", detail: "找到 12 个可用模型，默认用 DeepSeek V3，之后可以在设置里换")
        ResultCard(ok: false, title: "连接失败", detail: "服务拒绝了这个 Key。地址是通的，问题出在 Key 上")
    }
    .padding()
}
