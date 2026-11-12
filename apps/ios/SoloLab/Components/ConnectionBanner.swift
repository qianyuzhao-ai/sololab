import SoloLabCore
import SwiftUI

/// 连接不正常时顶部的一条提示。正常连着就不显示。对应 Mac 端的 ConnectionBanner。
struct ConnectionBanner: View {
    let status: ConnectionStatus
    var retry: () -> Void = {}

    var body: some View {
        if let text {
            HStack(spacing: 8) {
                if showsSpinner { ProgressView().controlSize(.small) }
                Text(text).font(.footnote)
                Spacer(minLength: 0)
                if case .disconnected = status {
                    Button("现在重连", action: retry).font(.footnote.bold())
                }
            }
            .padding(.horizontal, 16)
            .padding(.vertical, 8)
            .frame(maxWidth: .infinity)
            .background(.bar)
        }
    }

    private var text: String? {
        switch status {
        case .ready, .idle: nil
        case .connecting, .handshaking: "正在连接……"
        case .disconnected(let wait): "连接断开了，\(max(1, Int(wait / .seconds(1)))) 秒后重连"
        case .upgradeRequired: "这个版本太旧了，请更新 App"
        }
    }

    private var showsSpinner: Bool {
        switch status {
        case .connecting, .handshaking: true
        default: false
        }
    }
}

#Preview {
    VStack(spacing: 0) {
        ConnectionBanner(status: .connecting(attempt: 1))
        ConnectionBanner(status: .disconnected(retryIn: .seconds(4)))
        ConnectionBanner(status: .upgradeRequired(minProtocol: 7))
        ConnectionBanner(status: .ready(protocol: 6, rtt: nil))
        Spacer()
    }
}
