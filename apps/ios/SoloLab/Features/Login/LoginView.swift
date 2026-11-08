import SoloLabCore
import SwiftUI

/// 登录第一步：填邮箱，发验证码。照 Figma「登录与引导 / 登录-1」，用系统组件画。
/// Apple、Google 登录还没接（架构文档：正式上线前接），先不放按钮。
struct LoginView: View {
    @Environment(AppModel.self) private var model
    @State private var email = ""
    @State private var sending = false
    @State private var error: String?
    @State private var codeSentTo: String?
    @FocusState private var focused: Bool

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(spacing: 0) {
                    AgentCrowd()
                        .padding(.top, 72)
                    Text("SoloLab")
                        .font(.title.bold())
                        .padding(.top, 20)
                    Text("一个主 agent 陪你聊，一群 agent 帮你干活")
                        .font(.subheadline)
                        .foregroundStyle(.secondary)
                        .padding(.top, 8)

                    VStack(alignment: .leading, spacing: 8) {
                        Text("邮箱").font(.subheadline.weight(.medium))
                        TextField("you@example.com", text: $email)
                            .textContentType(.emailAddress)
                            .keyboardType(.emailAddress)
                            .textInputAutocapitalization(.never)
                            .autocorrectionDisabled()
                            .focused($focused)
                            .submitLabel(.send)
                            .onSubmit(send)
                            .padding(.horizontal, 14)
                            .frame(height: 48)
                            .background(.fill.tertiary, in: .rect(cornerRadius: 12))
                        if let error {
                            Text(error).font(.footnote).foregroundStyle(Color(.statusFailed))
                        }
                    }
                    .padding(.top, 40)

                    Button(action: send) {
                        HStack(spacing: 8) {
                            if sending { ProgressView().tint(.white) }
                            Text("发送验证码")
                        }
                        .frame(maxWidth: .infinity)
                    }
                    .buttonStyle(.borderedProminent)
                    .buttonBorderShape(.capsule)
                    .controlSize(.large)
                    .disabled(!AuthService.isEmail(email) || sending)
                    .padding(.top, 16)

                    Text("继续即表示你同意《用户协议》和《隐私政策》")
                        .font(.caption)
                        .foregroundStyle(.secondary)
                        .padding(.top, 20)
                }
                .padding(.horizontal, 24)
                .frame(maxWidth: 420)
                .frame(maxWidth: .infinity)
            }
            .scrollDismissesKeyboard(.interactively)
            .navigationDestination(item: $codeSentTo) { email in
                CodeView(email: email)
            }
            .safeAreaInset(edge: .bottom) {
                Text(model.environment.name)
                    .font(.caption2)
                    .foregroundStyle(.tertiary)
                    .padding(.bottom, 4)
            }
        }
    }

    private func send() {
        guard AuthService.isEmail(email), !sending else { return }
        sending = true
        error = nil
        let address = email.trimmingCharacters(in: .whitespaces)
        Task {
            defer { sending = false }
            do throws(APIError) {
                try await model.session.auth.sendCode(to: address)
                codeSentTo = address
            } catch {
                self.error = AuthService.sendErrorMessage(error)
            }
        }
    }
}

extension String: @retroactive Identifiable {
    public var id: String { self }
}

#Preview {
    LoginView()
        .environment(AppModel(environment: .preview, tokens: InMemoryTokenStore(), cache: .inMemory()))
}
