import SoloLabProtocol
import SwiftUI

/// agent 头像：一个软软的色块加两只眼睛，主 agent 右下角一颗橙色星标。
/// 跟 Mac 端的 AgentAvatar、Figma 里的 Agent Avatar 是同一个形状（路径照抄）。
struct AgentAvatar: View {
    let color: AgentColor
    var isPrimary = false
    /// 24、32、40、72 跟 Mac 的 s / m / l / xl 对得上。
    var size: CGFloat = 40
    /// 在干活（有任务在跑、正在回复）：右下角一个蓝点。主 agent 那里已经有星标，不叠加。
    var busy = false
    /// 读屏念的名字。不传就当装饰。
    var label: String?

    var body: some View {
        ZStack {
            AgentBlob().fill(color.swiftUIColor)
            AgentEye(cx: 40, cy: 44).fill(Color(.onAgent))
            AgentEye(cx: 62, cy: 42).fill(Color(.onAgent))
        }
        .frame(width: size, height: size)
        .overlay(alignment: .bottomTrailing) {
            if isPrimary {
                Image(systemName: "star.fill")
                    .font(.system(size: badge * 0.55))
                    .foregroundStyle(.white)
                    .frame(width: badge, height: badge)
                    .background(Color(.agentOrange), in: .circle)
                    .overlay(Circle().stroke(Color(.systemBackground), lineWidth: 2))
                    .offset(x: 2, y: 2)
            } else if busy {
                Circle()
                    .fill(Color(.statusRunning))
                    .frame(width: badge * 0.7, height: badge * 0.7)
                    .overlay(Circle().stroke(Color(.systemBackground), lineWidth: 2))
                    .offset(x: 1, y: 1)
            }
        }
        .accessibilityElement()
        .accessibilityLabel(label.map { isPrimary ? "\($0)，主 agent" : busy ? "\($0)，忙碌中" : $0 } ?? "")
        .accessibilityHidden(label == nil)
    }

    private var badge: CGFloat { max(10, size * (size >= 72 ? 0.33 : 0.36)) }
}

/// 色块的轮廓，100×100 坐标系，按实际大小缩放。
nonisolated private struct AgentBlob: Shape {
    func path(in rect: CGRect) -> Path {
        let s = min(rect.width, rect.height) / 100
        func p(_ x: CGFloat, _ y: CGFloat) -> CGPoint { CGPoint(x: rect.minX + x * s, y: rect.minY + y * s) }
        var path = Path()
        path.move(to: p(50, 8))
        path.addCurve(to: p(93, 42), control1: p(70, 6), control2: p(92, 18))
        path.addCurve(to: p(88, 78), control1: p(94, 58), control2: p(86, 66))
        path.addCurve(to: p(60, 92), control1: p(90, 92), control2: p(74, 96))
        path.addCurve(to: p(28, 92), control1: p(48, 89), control2: p(40, 95))
        path.addCurve(to: p(9, 60), control1: p(12, 88), control2: p(6, 74))
        path.addCurve(to: p(9, 32), control1: p(11, 50), control2: p(6, 42))
        path.addCurve(to: p(50, 8), control1: p(13, 16), control2: p(32, 9))
        path.closeSubpath()
        return path
    }
}

/// 一只眼睛：竖着的椭圆，往左歪 12 度。
nonisolated private struct AgentEye: Shape {
    let cx: CGFloat
    let cy: CGFloat

    func path(in rect: CGRect) -> Path {
        let s = min(rect.width, rect.height) / 100
        let eye = Path(ellipseIn: CGRect(x: -5.5, y: -9, width: 11, height: 18))
        let transform = CGAffineTransform(rotationAngle: -12 * .pi / 180)
            .concatenating(CGAffineTransform(translationX: cx, y: cy))
            .concatenating(CGAffineTransform(scaleX: s, y: s))
            .concatenating(CGAffineTransform(translationX: rect.minX, y: rect.minY))
        return eye.applying(transform)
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

    /// 颜色选择器里的六个，顺序跟 Mac 一样。
    static let palette: [AgentColor] = [.purple, .blue, .red, .orange, .green, .pink]
}

/// 登录页、欢迎页顶上那一小群头像。
struct AgentCrowd: View {
    /// true：欢迎页那种六个；false：登录页三个。
    var large = false

    var body: some View {
        if large {
            ZStack {
                AgentAvatar(color: .green, size: 40).offset(x: -110, y: 28)
                AgentAvatar(color: .blue, size: 40).offset(x: -66, y: -8)
                AgentAvatar(color: .purple, isPrimary: true, size: 72)
                AgentAvatar(color: .red, size: 40).offset(x: 58, y: -10)
                AgentAvatar(color: .orange, size: 32).offset(x: 100, y: 25)
                AgentAvatar(color: .pink, size: 24).offset(x: -86, y: -42)
            }
            .frame(height: 110)
        } else {
            ZStack {
                AgentAvatar(color: .blue, size: 40).offset(x: -46, y: 20)
                AgentAvatar(color: .purple, size: 72)
                AgentAvatar(color: .red, size: 32).offset(x: 48, y: 24)
            }
            .frame(height: 88)
        }
    }
}

#Preview {
    VStack(spacing: 24) {
        HStack(spacing: 16) {
            AgentAvatar(color: .purple, isPrimary: true, size: 24)
            AgentAvatar(color: .blue, size: 32, busy: true)
            AgentAvatar(color: .green, isPrimary: true, size: 40)
            AgentAvatar(color: .pink, isPrimary: true, size: 72)
            AgentAvatar(color: .unrecognized("teal"))
        }
        AgentCrowd()
        AgentCrowd(large: true)
    }
    .padding()
}
