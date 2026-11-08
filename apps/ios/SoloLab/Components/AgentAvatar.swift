import SoloLabProtocol
import SwiftUI

/// agent 头像：身份色圆底 + 名字第一个字。主 agent 右下角一颗星。对应 Mac 端的 AgentAvatar。
struct AgentAvatar: View {
    let name: String
    let color: AgentColor
    var isPrimary = false
    var size: CGFloat = 36

    var body: some View {
        Text(String(name.prefix(1)))
            .font(.system(size: size * 0.45, weight: .semibold))
            .foregroundStyle(Color(.onAgent))
            .frame(width: size, height: size)
            .background(color.swiftUIColor, in: .circle)
            .overlay(alignment: .bottomTrailing) {
                if isPrimary {
                    Image(systemName: "star.fill")
                        .font(.system(size: size * 0.3))
                        .foregroundStyle(.yellow)
                        .padding(2)
                        .background(.background, in: .circle)
                        .offset(x: 3, y: 3)
                        .accessibilityLabel("主 agent")
                }
            }
            .accessibilityHidden(!isPrimary)
    }
}

extension AgentColor {
    var swiftUIColor: Color {
        switch self {
        case .purple: Color(.agentPurple)
        case .blue: Color(.agentBlue)
        case .red: Color(.agentRed)
        case .orange: Color(.agentOrange)
        case .green: Color(.agentGreen)
        case .pink: Color(.agentPink)
        case .unrecognized: .gray
        }
    }
}

#Preview {
    HStack(spacing: 16) {
        AgentAvatar(name: "小助手", color: .purple, isPrimary: true)
        AgentAvatar(name: "研究员", color: .blue)
        AgentAvatar(name: "前端", color: .green, size: 48)
        AgentAvatar(name: "未来", color: .unrecognized("teal"))
    }
    .padding()
}
