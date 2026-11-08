import SoloLabCore
import SoloLabProtocol
import SwiftUI

/// 一条消息。对应 Mac 的 MessageBubble。
/// - 用户：靠右，品牌紫气泡，纯文字。
/// - agent：不加气泡，整宽显示，按片段顺序排：正文是 Markdown，工具调用是卡片，思考过程默认收起。
/// - 生成中：还没出字或者正在调工具时显示「正在思考…」。出错时下面一行红字加「重试」。
/// 长按：复制、重新生成。
struct MessageBubble: View {
    let message: ChatMessage
    /// 能重新生成时才有（主对话最后一条，且不在生成中）。
    var onRegenerate: (() -> Void)?
    /// 某些工具想换个样子显示（委派 → 任务卡片，交回结果 → 传话）。返回 nil 用默认的工具卡片。
    var renderTool: (ToolPart) -> AnyView? = { _ in nil }

    var body: some View {
        if message.role == .user {
            HStack {
                Spacer(minLength: 48)
                Text(partsText(message.parts))
                    .foregroundStyle(Color(.primaryForeground))
                    .padding(.horizontal, 14)
                    .padding(.vertical, 10)
                    .background(Color.accentColor, in: .rect(cornerRadius: 18))
                    .contextMenu { menu }
            }
        } else {
            VStack(alignment: .leading, spacing: 8) {
                ForEach(Array(message.parts.enumerated()), id: \.offset) { _, part in
                    partView(part)
                }
                if thinking {
                    Text("正在思考…").foregroundStyle(.secondary).symbolEffect(.pulse)
                }
                footer
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .contentShape(.rect)
            .contextMenu { menu }
        }
    }

    @ViewBuilder private func partView(_ part: MessagePart) -> some View {
        switch part {
        case .text(let p) where !p.text.isEmpty:
            MarkdownView(p.text)
        case .reasoning(let p) where !p.text.isEmpty:
            DisclosureGroup("思考过程") {
                Text(p.text).font(.footnote).foregroundStyle(.secondary).textSelection(.enabled)
            }
            .font(.footnote)
            .foregroundStyle(.secondary)
        case .tool(let p):
            if let custom = renderTool(p) { custom } else { ToolCallCard(part: p) }
        case .unrecognized:
            Text("这段内容需要更新 App 才能看").font(.footnote).foregroundStyle(.secondary)
        default:
            EmptyView()
        }
    }

    /// 生成中、但最后一个可见片段不是文字（还没出字，或者刚调完工具）。
    private var thinking: Bool {
        guard message.status == .streaming else { return false }
        let visible = message.parts.filter {
            switch $0 {
            case .text(let p): !p.text.isEmpty
            case .tool: true
            default: false
            }
        }
        if case .text = visible.last { return false }
        return true
    }

    @ViewBuilder private var footer: some View {
        switch message.status {
        case .error:
            HStack(spacing: 6) {
                Circle().fill(Color(.statusFailed)).frame(width: 6, height: 6)
                Text(message.error.map { "\($0.code.text)：\($0.detail)" } ?? "出错了")
                    .font(.footnote)
                    .foregroundStyle(Color(.statusFailed))
                if let onRegenerate {
                    Button("重试", action: onRegenerate).font(.footnote.bold())
                }
            }
        case .stopped:
            Text("已停止").font(.caption).foregroundStyle(.secondary)
        default:
            EmptyView()
        }
    }

    @ViewBuilder private var menu: some View {
        let text = partsText(message.parts)
        if !text.isEmpty {
            Button("复制", systemImage: "doc.on.doc") { UIPasteboard.general.string = text }
        }
        if let onRegenerate, message.status != .streaming {
            Button("重新生成", systemImage: "arrow.clockwise", action: onRegenerate)
        }
        if let usage = message.usage, let total = usage.totalTokens {
            Text("用了 \(total) token")
        }
    }
}

#Preview {
    ScrollView {
        VStack(spacing: 16) {
            MessageBubble(message: .preview(role: .user, parts: [.text(TextPart(text: "上海明天天气怎么样？"))]))
            MessageBubble(message: .preview(role: .assistant, parts: [
                .reasoning(ReasoningPart(text: "用户想知道天气，我查一下")),
                .tool(ToolPart(toolCallId: "1", toolName: "current_time", input: .object([:]), state: .done, durationMs: 40)),
                .text(TextPart(text: "明天 **晴**，18 到 25 度。")),
            ]))
            MessageBubble(message: .preview(role: .assistant, parts: [], status: .streaming))
            MessageBubble(message: .preview(role: .assistant, parts: [.text(TextPart(text: "回答到一半"))], status: .error,
                                            error: ChatError(code: .rateLimited, detail: "服务返回 429")),
                          onRegenerate: {})
        }
        .padding()
    }
}

extension ChatMessage {
    static func preview(role: ChatRole, parts: [MessagePart], status: ChatStatus = .done, error: ChatError? = nil) -> ChatMessage {
        ChatMessage(id: UUID().uuidString, seq: 1, sessionId: mainSessionId, role: role, parts: parts,
                    status: status, error: error, createdAt: 0)
    }
}
