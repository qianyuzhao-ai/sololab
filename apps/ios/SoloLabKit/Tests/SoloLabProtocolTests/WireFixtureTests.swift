import Fixtures
import Foundation
import SoloLabProtocol
import Testing

/// 跑 fixtures/wire 的原样消息：生成的 Swift 类型要能解析服务端发来的每一种消息，
/// 也要能容忍服务端以后才有的东西。
@Suite("共用样例：服务端消息")
struct WireFixtureTests {
    static let serverFiles = ((try? Fixtures.files(in: "wire")) ?? [])
        .filter { $0.lastPathComponent.hasPrefix("server-") }

    @Test("找得到样例文件")
    func found() {
        #expect(Self.serverFiles.count >= 17)
    }

    @Test("能解析，编码回去内容不变", arguments: serverFiles)
    func roundTrip(file: URL) throws {
        let text = try Fixtures.text(file)
        guard case .ok(let message) = ProtocolCodec.decodeServerMessage(text) else {
            Issue.record("解析失败：\(ProtocolCodec.decodeServerMessage(text))")
            return
        }
        let reencoded = try JSONEncoder().encode(message)
        let original = try JSONDecoder().decode(JSONValue.self, from: Data(text.utf8))
        let back = try JSONDecoder().decode(JSONValue.self, from: reencoded)
        // 可选字段：服务端写 null 和不写是一个意思，比较前都去掉
        #expect(back.droppingNulls == original.droppingNulls)
    }

    @Test("新的消息类型：不认识，但不算出错")
    func futureType() throws {
        let text = try Fixtures.text(Fixtures.root.appending(path: "wire/future-message-type.json"))
        guard case .unknownType(let type) = ProtocolCodec.decodeServerMessage(text) else {
            Issue.record("应该是 unknownType")
            return
        }
        #expect(type == "agent.renamed")
    }

    @Test("新的枚举值、新的片段类型、多余字段：都能解析")
    func futureValues() throws {
        let text = try Fixtures.text(Fixtures.root.appending(path: "wire/future-enum-and-part.json"))
        guard case .ok(.chatMessage(let e)) = ProtocolCodec.decodeServerMessage(text) else {
            Issue.record("应该能解析成 chat.message：\(ProtocolCodec.decodeServerMessage(text))")
            return
        }
        #expect(e.message.status == .unrecognized("queued"))
        #expect(e.message.parts.first == .unrecognized(type: "image"))
        #expect(e.message.parts.last == .text(TextPart(text: "看图")))
    }

    @Test("客户端消息编码后带 type，还能解回来")
    func clientEncode() throws {
        let hello = ClientMessage.hello(ClientHello(protocol: protocolVersion, app: .ios, appVersion: "0.1.0"))
        let text = try ProtocolCodec.encode(hello)
        #expect(text == #"{"app":"ios","appVersion":"0.1.0","protocol":6,"type":"hello"}"#)
        guard case .ok(let back) = ProtocolCodec.decodeClientMessage(text) else {
            Issue.record("解不回来")
            return
        }
        #expect(back == hello)

        let stop = try ProtocolCodec.encode(.chatStop(ClientChatStop()))
        #expect(stop == #"{"type":"chat.stop"}"#)
    }
}

extension JSONValue {
    /// 递归去掉值为 null 的对象字段。
    var droppingNulls: JSONValue {
        switch self {
        case .object(let dict):
            .object(dict.compactMapValues { $0 == .null ? nil : $0.droppingNulls })
        case .array(let items):
            .array(items.map(\.droppingNulls))
        default:
            self
        }
    }
}
