import SoloLabCore
import SoloLabProtocol
import SwiftUI

/// 一次工具调用：一行「图标 工具名 摘要 用时」，点开看参数和结果。对应 Mac 的 ToolCallCard。
struct ToolCallCard: View {
    let part: ToolPart
    @State private var expanded = false

    var body: some View {
        DisclosureGroup(isExpanded: $expanded) {
            VStack(alignment: .leading, spacing: 8) {
                Section(title: "参数", text: part.input.prettyText)
                if case .error = part.state, let error = part.error {
                    Section(title: "出错", text: error)
                } else if part.output != .null {
                    Section(title: "结果", text: part.output.string ?? part.output.prettyText)
                }
            }
            .padding(.top, 6)
        } label: {
            HStack(spacing: 8) {
                stateIcon
                Text(ToolPresentation.label(part)).font(.subheadline.weight(.medium))
                Text(ToolPresentation.summary(part.input))
                    .font(.subheadline)
                    .foregroundStyle(.secondary)
                    .lineLimit(1)
                Spacer(minLength: 0)
                if let ms = part.durationMs {
                    Text(ToolPresentation.duration(ms: ms)).font(.caption).foregroundStyle(.tertiary)
                }
            }
        }
        .padding(.horizontal, 12)
        .padding(.vertical, 8)
        .background(.fill.quaternary, in: .rect(cornerRadius: 12))
    }

    @ViewBuilder private var stateIcon: some View {
        switch part.state {
        case .running: ProgressView().controlSize(.mini)
        case .done: Image(systemName: "checkmark.circle.fill").foregroundStyle(Color(.statusDone))
        case .error: Image(systemName: "xmark.circle.fill").foregroundStyle(Color(.statusFailed))
        case .unrecognized: Image(systemName: "questionmark.circle").foregroundStyle(.secondary)
        }
    }

    private struct Section: View {
        let title: String
        let text: String

        var body: some View {
            VStack(alignment: .leading, spacing: 4) {
                Text(title).font(.caption).foregroundStyle(.secondary)
                ScrollView(.horizontal) {
                    Text(text)
                        .font(.caption.monospaced())
                        .textSelection(.enabled)
                        .fixedSize(horizontal: true, vertical: false)
                }
            }
        }
    }
}

#Preview {
    VStack(spacing: 12) {
        ToolCallCard(part: ToolPart(toolCallId: "1", toolName: "recall", input: .object(["query": .string("出差")]), state: .running))
        ToolCallCard(part: ToolPart(toolCallId: "2", toolName: "current_time", input: .object([:]), state: .done,
                                    output: .object(["local": .string("中午 12:00")]), durationMs: 42))
        ToolCallCard(part: ToolPart(toolCallId: "3", toolName: "mcp_github_search", displayName: "GitHub · search",
                                    input: .object(["q": .string("sololab")]), state: .error, error: "连接超时", durationMs: 3000))
    }
    .padding()
}
