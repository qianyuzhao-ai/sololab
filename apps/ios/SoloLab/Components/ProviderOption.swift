import SoloLabCore
import SoloLabProtocol
import SwiftUI

/// 厂商标志的小方块。官方厂商画品牌标志，中转站画齿轮。对应 Mac 的 ProviderLogo。
struct ProviderLogo: View {
    let kind: ProviderKind
    var size: CGFloat = 36

    var body: some View {
        Group {
            switch kind {
            case .deepseek: Image("logo-deepseek").resizable().scaledToFit()
            case .openai: Image("logo-openai").resizable().scaledToFit().foregroundStyle(.primary)
            case .anthropic: Image("logo-claude").resizable().scaledToFit()
            default: Image(systemName: "gearshape").font(.system(size: size * 0.5)).foregroundStyle(.secondary)
            }
        }
        .frame(width: size * 0.62, height: size * 0.62)
        .frame(width: size, height: size)
        .background(Color(.systemBackground), in: .rect(cornerRadius: size * 0.25))
        .accessibilityHidden(true)
    }
}

/// 选厂商的卡片，四个一排。选中用品牌紫描边加浅紫底。对应 Mac 的 ProviderOption。
struct ProviderOption: View {
    let kind: ProviderKind
    let selected: Bool
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            VStack(spacing: 8) {
                ProviderLogo(kind: kind)
                Text(ProviderPresentation.label(kind)).font(.subheadline).foregroundStyle(.primary)
            }
            .frame(maxWidth: .infinity)
            .padding(.vertical, 12)
            .background(selected ? Color.accentColor.opacity(0.1) : Color(.secondarySystemFill),
                        in: .rect(cornerRadius: 16))
            .overlay {
                RoundedRectangle(cornerRadius: 16)
                    .strokeBorder(selected ? Color.accentColor : .clear, lineWidth: 1.5)
            }
        }
        .buttonStyle(.plain)
        .accessibilityLabel(ProviderPresentation.label(kind))
        .accessibilityAddTraits(selected ? .isSelected : [])
    }
}

#Preview {
    HStack(spacing: 12) {
        ForEach(ProviderPresentation.kinds, id: \.self) { kind in
            ProviderOption(kind: kind, selected: kind == .openaiCompatible) {}
        }
    }
    .padding()
}
