import SoloLabCore
import SwiftUI

/// agent 回复的 Markdown。对应 Mac 端的 Markdown 组件。
/// 解析和分块在 SoloLabCore 的 MarkdownDocument，这里只管画：
/// 行内的粗体、斜体、删除线、行内代码、链接，SwiftUI 的 Text 认 AttributedString 里的标记，直接就能显示。
struct MarkdownView: View {
    let blocks: [MarkdownBlock]

    init(_ text: String) {
        blocks = MarkdownDocument.parse(text)
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            ForEach(Array(blocks.enumerated()), id: \.offset) { _, block in
                BlockView(block: block)
            }
        }
        .textSelection(.enabled)
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}

private struct BlockView: View {
    let block: MarkdownBlock

    var body: some View {
        switch block {
        case .heading(let level, let text):
            Text(styled(text))
                .font(level == 1 ? .title2.bold() : level == 2 ? .title3.bold() : .headline)
                .padding(.top, 4)

        case .paragraph(let text, let quote):
            Quoted(depth: quote) { Text(styled(text)) }

        case .listItem(let text, let depth, let marker, let quote):
            Quoted(depth: quote) {
                HStack(alignment: .firstTextBaseline, spacing: 6) {
                    MarkerView(marker: marker)
                    Text(styled(text))
                        .strikethrough(marker == .task(done: true), color: .secondary)
                        .foregroundStyle(marker == .task(done: true) ? .secondary : .primary)
                }
                .padding(.leading, CGFloat(depth - 1) * 18)
            }

        case .code(let language, let text):
            CodeBlock(language: language, text: text)

        case .table(let table):
            TableBlock(table: table)

        case .rule:
            Divider().padding(.vertical, 4)
        }
    }
}

/// 行内代码加灰底：中文没有等宽字体，光换字体看不出来（Mac 端也是灰底）。
private func styled(_ text: AttributedString) -> AttributedString {
    var out = text
    for run in out.runs where run.inlinePresentationIntent?.contains(.code) == true {
        out[run.range].backgroundColor = Color(.tertiarySystemFill)
        out[run.range].font = .body.monospaced()
    }
    return out
}

private struct MarkerView: View {
    let marker: ListMarker

    var body: some View {
        Group {
            switch marker {
            case .bullet: Text("•")
            case .number(let n): Text("\(n).").monospacedDigit()
            case .task(let done):
                Image(systemName: done ? "checkmark.square.fill" : "square")
                    .foregroundStyle(done ? Color.accentColor : .secondary)
            case .continuation: Text(" ")
            }
        }
        .foregroundStyle(.secondary)
        .frame(minWidth: 16, alignment: .trailing)
    }
}

/// 引用：左边一条竖线，里面的字变灰。
private struct Quoted<Content: View>: View {
    let depth: Int
    @ViewBuilder let content: Content

    var body: some View {
        if depth == 0 {
            content
        } else {
            HStack(alignment: .top, spacing: 10) {
                ForEach(0..<depth, id: \.self) { _ in
                    RoundedRectangle(cornerRadius: 1.5).fill(.quaternary).frame(width: 3)
                }
                content.foregroundStyle(.secondary)
            }
            .fixedSize(horizontal: false, vertical: true)
        }
    }
}

/// 代码块：等宽字体，长行左右滑，不折行。右上角复制。
private struct CodeBlock: View {
    let language: String?
    let text: String

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack {
                Text(language ?? "代码").font(.caption).foregroundStyle(.secondary)
                Spacer()
                Button("复制", systemImage: "doc.on.doc") { UIPasteboard.general.string = text }
                    .labelStyle(.iconOnly)
                    .font(.caption)
            }
            .padding(.horizontal, 12)
            .padding(.top, 8)

            ScrollView(.horizontal) {
                Text(text)
                    .font(.callout.monospaced())
                    .fixedSize(horizontal: true, vertical: false)
                    .padding(12)
            }
        }
        .background(.fill.tertiary, in: .rect(cornerRadius: 10))
    }
}

/// 表格：表头加粗，列宽按内容，太宽就左右滑。
private struct TableBlock: View {
    let table: MarkdownTable

    var body: some View {
        ScrollView(.horizontal) {
            Grid(alignment: .leading, horizontalSpacing: 16, verticalSpacing: 8) {
                GridRow {
                    ForEach(Array(table.header.enumerated()), id: \.offset) { i, cell in
                        Text(styled(cell)).bold().gridColumnAlignment(alignment(i))
                    }
                }
                Divider()
                ForEach(Array(table.rows.enumerated()), id: \.offset) { _, row in
                    GridRow {
                        ForEach(Array(row.enumerated()), id: \.offset) { _, cell in Text(styled(cell)) }
                    }
                }
            }
            .padding(12)
        }
        .background(.fill.quaternary, in: .rect(cornerRadius: 10))
    }

    private func alignment(_ column: Int) -> HorizontalAlignment {
        switch table.alignments.indices.contains(column) ? table.alignments[column] : .leading {
        case .leading: .leading
        case .center: .center
        case .trailing: .trailing
        }
    }
}

#Preview("共用样例") {
    ScrollView {
        MarkdownView(MarkdownPreview.samples).padding()
    }
}

enum MarkdownPreview {
    /// 跟 fixtures/markdown/samples.md 一样的内容（Preview 读不到仓库里的文件，抄一份）。
    static let samples = """
    # 一级标题
    ## 二级标题
    普通段落，带 **粗体**、*斜体*、`行内代码`、~~删除线~~ 和 [链接](https://example.com)。

    - 无序列表第一项
      - 嵌套的一项
    - [ ] 还没做的事
    - [x] 做完的事

    1. 有序列表第一项
    2. 第二项

    > 引用里的一段话。

    | 城市 | 天气 | 温度 |
    |---|:---:|---:|
    | 上海 | 晴 | 18–25 |

    ```swift
    print("一行很长的代码，用来看横向滚动是否正常，不应该被折行，而是左右滑动查看全部内容")
    ```

    ---

    最后一段。
    """
}
