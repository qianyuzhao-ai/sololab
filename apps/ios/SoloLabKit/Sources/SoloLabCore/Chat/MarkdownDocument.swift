import Foundation

/// Markdown 拆成一块块，给界面一块块画。
///
/// 解析用系统自带的 `AttributedString(markdown:)`（完整语法：标题、列表、引用、表格、代码块、分割线都认），
/// 这里只负责按「块」分组。行内的粗体、斜体、删除线、链接留在 AttributedString 里，界面直接显示；
/// 行内代码的等宽字体由界面那层加（看 inlinePresentationIntent 的 .code）。
/// 支持哪些语法、长什么样，用 fixtures/markdown/samples.md 验收，跟 Mac 端是同一份样例。
public enum MarkdownBlock: Equatable, Sendable {
    case heading(level: Int, text: AttributedString)
    /// quote：在第几层引用里，0 表示不在引用里。
    case paragraph(text: AttributedString, quote: Int)
    case listItem(text: AttributedString, depth: Int, marker: ListMarker, quote: Int)
    case code(language: String?, text: String)
    case table(MarkdownTable)
    case rule
}

public enum ListMarker: Equatable, Sendable {
    case bullet
    case number(Int)
    case task(done: Bool)
    /// 同一个列表项的第二段，不再画圆点或序号。
    case continuation
}

public struct MarkdownTable: Equatable, Sendable {
    public enum Alignment: Equatable, Sendable { case leading, center, trailing }
    public var alignments: [Alignment]
    public var header: [AttributedString]
    public var rows: [[AttributedString]]
}

public enum MarkdownDocument {
    public static func parse(_ text: String) -> [MarkdownBlock] {
        guard let attributed = try? AttributedString(
            markdown: text,
            options: .init(interpretedSyntax: .full, failurePolicy: .returnPartiallyParsedIfPossible)
        ) else {
            return [.paragraph(text: AttributedString(text), quote: 0)]
        }

        var blocks: [MarkdownBlock] = []
        // 正在拼的块：最里层块的 identity
        var currentId: Int?
        var current = AttributedString()
        var currentIntent: PresentationIntent?
        var tableId: Int?
        var table: MarkdownTable?
        var rowId: Int?
        var lastListItemId: Int?

        func flush() {
            guard let intent = currentIntent else { return }
            if let block = makeBlock(current, intent, &lastListItemId) { blocks.append(block) }
            current = AttributedString()
            currentIntent = nil
            currentId = nil
        }

        func flushTable() {
            if let table { blocks.append(.table(table)) }
            table = nil
            tableId = nil
            rowId = nil
        }

        for run in attributed.runs {
            let piece = AttributedString(attributed[run.range])
            guard let intent = run.presentationIntent, let leaf = intent.components.first else {
                // 没有块信息的文字（理论上不会有），当普通段落
                flush()
                flushTable()
                blocks.append(.paragraph(text: piece, quote: 0))
                continue
            }

            // 表格：一个格子一个格子往表里填
            if case .tableCell(let column) = leaf.kind,
               let tableComp = intent.components.first(where: { if case .table = $0.kind { true } else { false } }),
               case .table(let columns) = tableComp.kind {
                flush()
                if tableId != tableComp.identity {
                    flushTable()
                    tableId = tableComp.identity
                    table = MarkdownTable(
                        alignments: columns.map { switch $0.alignment {
                        case .center: .center
                        case .right: .trailing
                        default: .leading
                        } },
                        header: [], rows: []
                    )
                }
                let row = intent.components.first { component in
                    switch component.kind {
                    case .tableRow, .tableHeaderRow: true
                    default: false
                    }
                }
                let isHeader = row.map { if case .tableHeaderRow = $0.kind { true } else { false } } ?? false
                if isHeader {
                    if table!.header.count <= column { table!.header.append(AttributedString()) }
                    table!.header[column].append(piece)
                } else {
                    if rowId != row?.identity {
                        rowId = row?.identity
                        table!.rows.append(Array(repeating: AttributedString(), count: columns.count))
                    }
                    if column < table!.rows[table!.rows.count - 1].count {
                        table!.rows[table!.rows.count - 1][column].append(piece)
                    }
                }
                continue
            }

            flushTable()
            if currentId != leaf.identity {
                flush()
                currentId = leaf.identity
                currentIntent = intent
            }
            current.append(piece)
        }
        flush()
        flushTable()
        return blocks
    }

    private static func makeBlock(_ text: AttributedString, _ intent: PresentationIntent, _ lastListItemId: inout Int?) -> MarkdownBlock? {
        let components = intent.components
        guard let leaf = components.first else { return nil }
        let quote = components.filter { if case .blockQuote = $0.kind { true } else { false } }.count

        switch leaf.kind {
        case .header(let level):
            return .heading(level: level, text: text)
        case .codeBlock(let language):
            var code = String(text.characters)
            if code.hasSuffix("\n") { code.removeLast() }
            return .code(language: language.flatMap { $0.isEmpty ? nil : $0 }, text: code)
        case .thematicBreak:
            return .rule
        default:
            break
        }

        // 列表：数一数套了几层列表，最近的列表项决定圆点还是序号
        let lists = components.filter { component in
            switch component.kind {
            case .orderedList, .unorderedList: true
            default: false
            }
        }
        guard let item = components.first(where: { if case .listItem = $0.kind { true } else { false } }),
              case .listItem(let ordinal) = item.kind, let list = lists.first
        else {
            return .paragraph(text: text, quote: quote)
        }

        var marker: ListMarker
        var body = text
        if lastListItemId == item.identity {
            marker = .continuation
        } else if case .orderedList = list.kind {
            marker = .number(ordinal)
        } else {
            marker = .bullet
        }
        lastListItemId = item.identity

        // GitHub 风格的任务列表：系统解析器不认，自己看开头的 [ ] / [x]
        if marker == .bullet {
            let plain = String(text.characters)
            for (prefix, done) in [("[ ] ", false), ("[x] ", true), ("[X] ", true)] where plain.hasPrefix(prefix) {
                marker = .task(done: done)
                body = AttributedString(text[text.index(text.startIndex, offsetByCharacters: prefix.count)...])
            }
        }
        return .listItem(text: body, depth: lists.count, marker: marker, quote: quote)
    }
}
