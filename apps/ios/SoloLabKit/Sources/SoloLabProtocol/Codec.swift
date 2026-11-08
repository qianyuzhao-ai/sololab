import Foundation

/// 解码结果，跟 packages/protocol/src/codec.ts 的三种情况一致。
public enum DecodeResult<Message: Sendable>: Sendable {
    case ok(Message)
    /// JSON 没问题，但 type 不认识：多半是服务端更新了。忽略它，不当错误。
    case unknownType(String)
    /// 不是合法 JSON，或者字段对不上。
    case invalid(String)
}

public enum ProtocolCodec {
    /// 客户端用：解析服务端发来的一条消息。
    public static func decodeServerMessage(_ text: String) -> DecodeResult<ServerMessage> {
        decode(ServerMessage.self, text) { if case .unrecognized(let type) = $0 { type } else { nil } }
    }

    /// 测试用：解析客户端消息，确认编出去的东西服务端认得。
    public static func decodeClientMessage(_ text: String) -> DecodeResult<ClientMessage> {
        decode(ClientMessage.self, text) { if case .unrecognized(let type) = $0 { type } else { nil } }
    }

    /// 把要发出去的消息编码成字符串。
    public static func encode(_ message: ClientMessage) throws -> String {
        let encoder = JSONEncoder()
        encoder.outputFormatting = [.sortedKeys, .withoutEscapingSlashes]
        return String(decoding: try encoder.encode(message), as: UTF8.self)
    }

    private static func decode<T: Decodable & Sendable>(
        _ type: T.Type, _ text: String, unknown: (T) -> String?
    ) -> DecodeResult<T> {
        do {
            let value = try JSONDecoder().decode(T.self, from: Data(text.utf8))
            if let type = unknown(value) { return .unknownType(type) }
            return .ok(value)
        } catch {
            return .invalid(String(describing: error))
        }
    }
}
