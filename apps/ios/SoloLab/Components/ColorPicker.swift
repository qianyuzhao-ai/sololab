import SoloLabProtocol
import SwiftUI

/// 选 agent 颜色：六个色点，选中的打勾、外面一圈。对应 Mac 的 ColorPicker。
struct AgentColorPicker: View {
    @Binding var selection: AgentColor

    var body: some View {
        HStack(spacing: 12) {
            ForEach(AgentColor.palette, id: \.self) { color in
                Button { selection = color } label: {
                    Circle()
                        .fill(color.swiftUIColor)
                        .frame(width: 30, height: 30)
                        .overlay {
                            if selection == color {
                                Image(systemName: "checkmark").font(.caption.bold()).foregroundStyle(.white)
                            }
                        }
                        .padding(3)
                        .overlay(Circle().strokeBorder(selection == color ? color.swiftUIColor : .clear, lineWidth: 2))
                }
                .buttonStyle(.plain)
                .accessibilityLabel(color.rawValue)
                .accessibilityAddTraits(selection == color ? .isSelected : [])
            }
        }
    }
}

#Preview {
    @Previewable @State var color = AgentColor.purple
    AgentColorPicker(selection: $color).padding()
}
