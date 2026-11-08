import SoloLabCore
import SwiftUI

/// 登录第二步：填邮件里的 6 位验证码。填满自动提交。
struct CodeView: View {
    let email: String

    @Environment(AppModel.self) private var model
    @State private var code = ""
    @State private var verifying = false
    @State private var error: AuthService.CodeError?
    @State private var resendAt = ContinuousClock.now + AuthService.resendCooldown
    @State private var now = ContinuousClock.now
    @FocusState private var focused: Bool

    var body: some View {
        Form {
            Section {
                TextField("6 位验证码", text: $code)
                    // 收到邮件时，键盘上方会直接提示验证码，点一下就填好
                    .textContentType(.oneTimeCode)
                    .keyboardType(.numberPad)
                    .font(.title2.monospacedDigit())
                    .focused($focused)
                    .disabled(verifying)
                    .onChange(of: code) { _, value in
                        let clean = AuthService.normalizeCode(value)
                        if clean != value { code = clean }
                        if clean.count == AuthService.codeLength { verify() }
                    }
            } header: {
                Text("验证码已发到 \(email)")
            } footer: {
                if let error {
                    Text(error.message).foregroundStyle(Color(.statusFailed))
                } else if verifying {
                    Text("正在验证……")
                }
            }

            Section {
                Button(resendTitle, action: resend)
                    .disabled(now < resendAt)
            }
        }
        .navigationTitle("输入验证码")
        .onAppear { focused = true }
        .task {
            // 每秒刷新一次「多少秒后可以重发」
            while !Task.isCancelled {
                now = .now
                try? await Task.sleep(for: .seconds(1))
            }
        }
    }

    private var resendTitle: String {
        let left = Int((resendAt - now) / .seconds(1)) + 1
        return now < resendAt ? "\(left) 秒后可以重发" : "重新发送验证码"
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
            } catch {
                self.error = .other(AuthService.sendErrorMessage(error))
            }
        }
    }
}

#Preview {
    NavigationStack {
        CodeView(email: "hugo@example.com")
    }
    .environment(AppModel(environment: .preview, tokens: InMemoryTokenStore(), cache: .inMemory()))
}
