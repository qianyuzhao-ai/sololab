import SoloLabCore
import SwiftUI

/// 登录第一步：填邮箱，发验证码。没有密码。
struct LoginView: View {
    @Environment(AppModel.self) private var model
    @State private var email = ""
    @State private var sending = false
    @State private var error: String?
    @State private var codeSentTo: String?
    @FocusState private var focused: Bool

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    TextField("邮箱", text: $email)
                        .textContentType(.emailAddress)
                        .keyboardType(.emailAddress)
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()
                        .focused($focused)
                        .submitLabel(.continue)
                        .onSubmit(send)
                } footer: {
                    Text("我们会发一个 6 位验证码到这个邮箱。第一次用会自动建好账号。")
                }

                if let error {
                    Section { Text(error).foregroundStyle(Color(.statusFailed)) }
                }

                Section {
                    Button(action: send) {
                        HStack {
                            Text("发送验证码")
                            if sending {
                                Spacer()
                                ProgressView()
                            }
                        }
                    }
                    .disabled(!AuthService.isEmail(email) || sending)
                }
            }
            .navigationTitle("登录 SoloLab")
            .navigationDestination(item: $codeSentTo) { email in
                CodeView(email: email)
            }
            .onAppear { focused = true }
            .safeAreaInset(edge: .bottom) {
                Text(model.environment.name)
                    .font(.caption)
                    .foregroundStyle(.secondary)
                    .padding(.bottom, 8)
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
