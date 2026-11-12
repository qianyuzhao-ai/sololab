import Fixtures
import Foundation
import SoloLabCore
import SoloLabProtocol
import Testing

/// 跑 fixtures/chat 的共用样例。TS 那边（apps/web/test/chat-fixtures.test.ts）跑的是同一批。
@Suite("共用样例：对话状态")
struct ChatFixtureTests {
    struct Fixture: Decodable {
        struct Expected: Decodable {
            let messages: [ChatMessage]
            let notice: ChatError?
            let syncFrom: Int
            let isGenerating: Bool
            let lastMainMessageId: String?
        }

        let name: String
        let initial: [ChatMessage]
        let events: [ServerMessage]
        let expected: Expected
    }

    static let files = (try? Fixtures.files(in: "chat")) ?? []

    @Test("找得到样例文件")
    func found() {
        #expect(!Self.files.isEmpty, "没找到 fixtures/chat，路径：\(Fixtures.root.path())")
    }

    @Test("样例", arguments: files)
    func run(file: URL) throws {
        let fixture = try JSONDecoder().decode(Fixture.self, from: Data(contentsOf: file))
        var state = ChatState(messages: fixture.initial)
        for event in fixture.events { state.apply(event) }

        #expect(state.messages == fixture.expected.messages, "\(fixture.name)")
        #expect(state.notice == fixture.expected.notice, "\(fixture.name)")
        #expect(state.syncFrom == fixture.expected.syncFrom, "\(fixture.name)")
        #expect(state.isGenerating == fixture.expected.isGenerating, "\(fixture.name)")
        #expect(state.lastMainMessage?.id == fixture.expected.lastMainMessageId, "\(fixture.name)")
    }
}
