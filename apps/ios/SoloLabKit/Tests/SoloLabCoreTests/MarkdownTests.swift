import Fixtures
import Foundation
import SoloLabCore
import Testing

@Suite("Markdown 分块")
struct MarkdownTests {
    func plain(_ a: AttributedString) -> String { String(a.characters) }

    @Test("共用样例里每种块都认出来了")
    func samples() throws {
        let text = try Fixtures.text(Fixtures.root.appending(path: "markdown/samples.md"))
        let blocks = MarkdownDocument.parse(text)

        let headings = blocks.compactMap { if case .heading(let l, let t) = $0 { (l, plain(t)) } else { nil } }
        #expect(headings.map(\.0) == [1, 2, 3])

        let items = blocks.compactMap { if case .listItem(let t, let d, let m, _) = $0 { (plain(t), d, m) } else { nil } }
        #expect(items.map(\.1) == [1, 1, 2, 2, 1, 1, 1, 1, 1])
        #expect(items[4].2 == .task(done: false) && items[4].0 == "还没做的事")
        #expect(items[5].2 == .task(done: true))
        #expect(items[6].2 == .number(1) && items[8].2 == .number(3))

        #expect(blocks.contains { if case .paragraph(_, 1) = $0 { true } else { false } }, "引用")

        let table = try #require(blocks.compactMap { if case .table(let t) = $0 { t } else { nil } }.first)
        #expect(table.alignments == [.leading, .center, .trailing])
        #expect(table.header.map(plain) == ["城市", "天气", "温度"])
        #expect(table.rows.map { $0.map(plain) } == [["上海", "晴", "18–25"], ["北京", "多云", "8–16"]])

        let code = try #require(blocks.compactMap { if case .code(let l, let t) = $0 { (l, t) } else { nil } }.first)
        #expect(code.0 == "swift")
        #expect(code.1.hasPrefix("let greeting") && !code.1.hasSuffix("\n"))

        #expect(blocks.contains(.rule))
        #expect(blocks.last.map { if case .paragraph(let t, 0) = $0 { plain(t) } else { "" } } == "最后一段，在分割线后面。")
    }

    @Test("流式回复写到一半（代码块还没闭合）也不出错")
    func partial() {
        let blocks = MarkdownDocument.parse("看代码：\n\n```js\nconst a = 1")
        #expect(blocks.count == 2)
        #expect(blocks.last == .code(language: "js", text: "const a = 1"))
    }

    @Test("行内样式留在文字里")
    func inline() throws {
        guard case .paragraph(let text, _) = try #require(MarkdownDocument.parse("一个 `code` 和 **粗**").first) else {
            Issue.record("应该是段落")
            return
        }
        #expect(text.runs.contains { $0.inlinePresentationIntent == .code })
        #expect(text.runs.contains { $0.inlinePresentationIntent == .stronglyEmphasized })
    }
}
