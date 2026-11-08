import SwiftUI

/// 输入框：多行，最多长到 6 行。右边发送；生成中变成停止。对应 Mac 的 Composer。
/// iPad 外接键盘：⌘↩ 发送，⌘. 停止。
struct Composer: View {
    @Binding var text: String
    let placeholder: String
    let generating: Bool
    /// 没连上的时候能打字，不能发。
    let canSend: Bool
    let onSend: () -> Void
    let onStop: () -> Void
    @FocusState.Binding var focused: Bool

    var body: some View {
        HStack(alignment: .bottom, spacing: 8) {
            TextField(placeholder, text: $text, axis: .vertical)
                .lineLimit(1...6)
                .focused($focused)
                .padding(.horizontal, 14)
                .padding(.vertical, 10)
                .background(.fill.tertiary, in: .rect(cornerRadius: 20))

            if generating {
                Button(action: onStop) {
                    Image(systemName: "stop.fill")
                        .font(.body.bold())
                        .frame(width: 40, height: 40)
                }
                .buttonStyle(.borderedProminent)
                .buttonBorderShape(.circle)
                .keyboardShortcut(".", modifiers: .command)
                .accessibilityLabel("停止生成")
            } else {
                Button(action: onSend) {
                    Image(systemName: "arrow.up")
                        .font(.body.bold())
                        .frame(width: 40, height: 40)
                }
                .buttonStyle(.borderedProminent)
                .buttonBorderShape(.circle)
                .disabled(!canSend || text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
                .keyboardShortcut(.return, modifiers: .command)
                .accessibilityLabel("发送")
            }
        }
        .padding(.horizontal, 12)
        .padding(.vertical, 8)
    }
}

#Preview {
    @Previewable @State var text = ""
    @Previewable @FocusState var focused: Bool
    VStack {
        Spacer()
        Composer(text: $text, placeholder: "给 小助手 发消息", generating: false, canSend: true,
                 onSend: {}, onStop: {}, focused: $focused)
        Composer(text: .constant("正在生成"), placeholder: "", generating: true, canSend: true,
                 onSend: {}, onStop: {}, focused: $focused)
    }
}
