import SwiftUI

/// 引导页顶部的进度：几段短条，走过的是品牌紫，当前这段更长；右边写「2 / 4 · 模型」。对应 Mac 的 StepIndicator。
struct StepIndicator: View {
    /// 当前第几步，从 1 开始。
    let current: Int
    let steps: [String]

    var body: some View {
        HStack(spacing: 6) {
            ForEach(1...steps.count, id: \.self) { n in
                Capsule()
                    .fill(n <= current ? Color.accentColor : Color(.tertiarySystemFill))
                    .frame(width: n == current ? 28 : 16, height: 4)
            }
            Text("\(current) / \(steps.count) · \(steps[current - 1])")
                .font(.caption)
                .foregroundStyle(.secondary)
                .padding(.leading, 4)
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("第 \(current) 步，共 \(steps.count) 步，\(steps[current - 1])")
    }
}

#Preview {
    VStack(spacing: 16) {
        ForEach(1...4, id: \.self) { StepIndicator(current: $0, steps: ["欢迎", "模型", "关于你", "第一个 agent"]) }
    }
}
