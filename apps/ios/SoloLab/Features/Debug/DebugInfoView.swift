import SoloLabCore
import SoloLabProtocol
import SwiftUI

/// 开发信息：当前环境、协议版本、连接状态和全部 token 颜色。从首页右上角菜单打开。
struct DebugInfoView: View {
    let environment: AppEnvironment
    var status: ConnectionStatus = .idle
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        NavigationStack {
            List {
                Section("连接") {
                    LabeledContent("环境", value: environment.name)
                    LabeledContent("服务端", value: environment.apiBase.absoluteString)
                    LabeledContent("协议版本", value: "\(protocolVersion)")
                    LabeledContent("全局连接", value: status.debugText)
                }

                Section {
                    ColorRow(name: "品牌紫（AccentColor）", color: .accentColor)
                    ColorRow(name: "紫底上的文字", color: Color(.primaryForeground), on: .accentColor)
                } header: {
                    Text("品牌")
                } footer: {
                    Text("按钮、开关、链接默认就是品牌紫，因为它是整个 App 的强调色。")
                }

                Section("状态") {
                    ColorRow(name: "运行中", color: Color(.statusRunning))
                    ColorRow(name: "等待回答", color: Color(.statusWaiting))
                    ColorRow(name: "完成", color: Color(.statusDone))
                    ColorRow(name: "失败", color: Color(.statusFailed))
                }

                Section("agent 身份色") {
                    ColorRow(name: "紫", color: Color(.agentPurple))
                    ColorRow(name: "蓝", color: Color(.agentBlue))
                    ColorRow(name: "红", color: Color(.agentRed))
                    ColorRow(name: "橙", color: Color(.agentOrange))
                    ColorRow(name: "绿", color: Color(.agentGreen))
                    ColorRow(name: "粉", color: Color(.agentPink))
                }

                Section("改动") {
                    ColorRow(name: "新增", color: Color(.diffAdded))
                    ColorRow(name: "修改", color: Color(.diffModified))
                    ColorRow(name: "删除", color: Color(.diffRemoved))
                }
            }
            .navigationTitle("开发信息")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .confirmationAction) { Button("完成") { dismiss() } }
            }
        }
    }
}

/// 一行：色块 + 名字。传了 on 的话，色块画在 on 的底色上，用来看文字色。
private struct ColorRow: View {
    let name: String
    let color: Color
    var on: Color?

    var body: some View {
        HStack(spacing: 12) {
            swatch
            Text(name)
        }
    }

    @ViewBuilder private var swatch: some View {
        if let on {
            Text("Aa")
                .font(.caption.bold())
                .foregroundStyle(color)
                .frame(width: 28, height: 28)
                .background(on, in: .rect(cornerRadius: 6))
        } else {
            RoundedRectangle(cornerRadius: 6)
                .fill(color)
                .frame(width: 28, height: 28)
        }
    }
}

extension ConnectionStatus {
    var debugText: String {
        switch self {
        case .idle: "未连接"
        case .connecting(let attempt): "第 \(attempt) 次连接"
        case .handshaking: "握手中"
        case .ready(let p, let rtt): "已连接 · 协议 \(p)" + (rtt.map { " · \(Int($0 / .milliseconds(1))) ms" } ?? "")
        case .upgradeRequired(let min): "需要更新（最低协议 \(min)）"
        case .disconnected(let wait): "已断开，\(wait.components.seconds) 秒后重连"
        }
    }
}

#Preview("本地") {
    DebugInfoView(environment: AppEnvironment(name: "本地", apiBase: URL(string: "http://localhost:8787")!))
}

#Preview("深色") {
    DebugInfoView(environment: AppEnvironment(name: "本地", apiBase: URL(string: "http://localhost:8787")!))
        .preferredColorScheme(.dark)
}
