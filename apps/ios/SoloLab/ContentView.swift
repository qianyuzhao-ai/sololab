import SoloLabCore
import SoloLabProtocol
import SwiftUI

/// 占位首页：确认环境配置、协议版本和 token 颜色都接上了。
/// 第 3 块做完登录后换成真正的首页。
struct ContentView: View {
    let environment: AppEnvironment

    var body: some View {
        NavigationStack {
            List {
                Section("连接") {
                    LabeledContent("环境", value: environment.name)
                    LabeledContent("服务端", value: environment.apiBase.absoluteString)
                    LabeledContent("协议版本", value: "\(protocolVersion)")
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
            .navigationTitle("SoloLab")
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

#Preview("本地") {
    ContentView(environment: AppEnvironment(name: "本地", apiBase: URL(string: "http://localhost:8787")!))
}

#Preview("深色") {
    ContentView(environment: AppEnvironment(name: "本地", apiBase: URL(string: "http://localhost:8787")!))
        .preferredColorScheme(.dark)
}
