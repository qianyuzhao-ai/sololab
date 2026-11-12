import SoloLabCore
import SwiftUI

/// 登录第二步：填邮件里的 6 位验证码，填满自动提交。照 Figma「登录-2」。
/// 六个格子只是画出来的，底下是一个系统输入框：这样收到邮件时键盘上方能直接提示验证码。
struct CodeView: View {
    let email: String

    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    @State private var code = ""
    @State private var verifying = false
    @State private var error: AuthService.CodeError?
    @State private var resendAt = ContinuousClock.now + AuthService.resendCooldown
    @State private var now = ContinuousClock.now
    @FocusState private var focused: Bool

    var body: some View {
        ScrollView {
            VStack(spacing: 0) {
                Text("输入验证码").font(.title2.bold()).padding(.top, 72)
                Text("已发到 \(Text(email).foregroundStyle(.primary))，10 分钟内有效")
                    .font(.subheadline)
                    .foregroundStyle(.secondary)
                    .multilineTextAlignment(.center)
                    .padding(.top, 12)

                CodeBoxes(code: code, focused: focused, failed: error != nil)
                    .overlay {
                        TextField("", text: $code)
                            .textContentType(.oneTimeCode)
                            .keyboardType(.numberPad)
                            .focused($focused)
                            .foregroundStyle(.clear)
                            .tint(.clear)
                            .disabled(verifying)
                            .accessibilityLabel("6 位验证码")
                    }
                    .onTapGesture { focused = true }
                    .padding(.top, 28)
                    .onChange(of: code) { _, value in
                        let clean = AuthService.normalizeCode(value)
                        if clean != value { code = clean }
                        if !clean.isEmpty { error = nil }
                        if clean.count == AuthService.codeLength { verify() }
                    }

                status.padding(.top, 20)

                Button("换个邮箱") { dismiss() }
                    .font(.subheadline)
                    .padding(.top, 24)
            }
            .padding(.horizontal, 24)
            .frame(maxWidth: 420)
            .frame(maxWidth: .infinity)
        }
        .onAppear { focused = true }
        .task {
            // 每秒刷新一次「多少秒后可以重发」
            while !Task.isCancelled {
                now = .now
                try? await Task.sleep(for: .seconds(1))
            }
        }
    }

    @ViewBuilder private var status: some View {
        if verifying {
            ProgressView("正在验证…").font(.footnote)
        } else if let error {
            VStack(spacing: 12) {
                Text(error.message).font(.footnote).foregroundStyle(error == .wrong ? Color(.statusFailed) : .primary)
                if error == .expired || error == .locked {
                    Button("重新发送", action: resend)
                        .buttonStyle(.borderedProminent)
                        .buttonBorderShape(.capsule)
                }
            }
        } else if now < resendAt {
            Text("\(Int((resendAt - now) / .seconds(1)) + 1) 秒后可以重新发送")
                .font(.footnote)
                .foregroundStyle(.secondary)
        } else {
            Button("没收到？重新发送", action: resend).font(.footnote)
        }
    }

    private func verify() {
        guard !verifying else { return }
        verifying = true
        error = nil
        Task {
            defer { verifying = false }
            do throws(AuthService.CodeError) {
                try await model.session.signIn(email: email, code: code)
            } catch {
                self.error = error
                code = ""
                focused = true
            }
        }
    }

    private func resend() {
        Task {
            do throws(APIError) {
                try await model.session.auth.sendCode(to: email)
                resendAt = .now + AuthService.resendCooldown
                error = nil
                code = ""
                focused = true
            } catch {
                self.error = .other(AuthService.sendErrorMessage(error))
            }
        }
    }
}

/// 六个格子，每个一位数字。当前要填的那格描品牌紫边，错了描红边。
private struct CodeBoxes: View {
    let code: String
    let focused: Bool
    let failed: Bool

    var body: some View {
        HStack(spacing: 8) {
            ForEach(0..<AuthService.codeLength, id: \.self) { i in
                let digit = i < code.count ? String(code[code.index(code.startIndex, offsetBy: i)]) : ""
                Text(digit)
                    .font(.title2.monospacedDigit())
                    .frame(maxWidth: 52)
                    .frame(height: 56)
                    .background(.fill.tertiary, in: .rect(cornerRadius: 12))
                    .overlay {
                        RoundedRectangle(cornerRadius: 12).strokeBorder(border(i), lineWidth: 1.5)
                    }
            }
        }
        .accessibilityHidden(true)
    }

    private func border(_ i: Int) -> Color {
        if failed { return Color(.statusFailed) }
        return focused && i == min(code.count, AuthService.codeLength - 1) ? .accentColor : .clear
    }
}

#Preview {
    NavigationStack {
        CodeView(email: "hugo@example.com")
    }
    .environment(AppModel(environment: .preview, tokens: InMemoryTokenStore(), cache: .inMemory()))
}
