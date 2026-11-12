import Foundation
import SoloLabProtocol
import SwiftData

/// 本地缓存：没网时也能看之前的对话和 agent 列表。用苹果自家的 SwiftData 存在 App 自己的目录里。
///
/// 存法：每条消息整条存成 JSON，只按 agent 和 seq 查。不拆成很多列：
/// 协议加字段时缓存不用改结构，旧数据也读得出来。agent 列表、任务这些小东西整份存成一个 JSON。
/// 一个服务端（本地、staging）一个缓存文件；退出登录整个清空，所以不用再按账号分。
@MainActor
public final class LocalCache {
    /// 每个 agent 最多留多少条，多了删最早的。再早的要看时去服务端拉。
    public static let messageLimit = 500

    let container: ModelContainer
    var context: ModelContext { container.mainContext }

    init(configuration: ModelConfiguration) throws {
        container = try ModelContainer(for: CachedMessage.self, CachedValue.self, configurations: configuration)
    }

    /// 存在 Application Support 下，按服务端分文件。
    public static func onDisk(name: String) throws -> LocalCache {
        let dir = URL.applicationSupportDirectory
        try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        let safe = name.replacing(/[^A-Za-z0-9._-]/, with: "_")
        return try LocalCache(configuration: ModelConfiguration(url: dir.appending(path: "cache-\(safe).store")))
    }

    /// 测试和 Preview 用，不写文件。
    public static func inMemory() -> LocalCache {
        // swiftlint:disable:next force_try
        try! LocalCache(configuration: ModelConfiguration(isStoredInMemoryOnly: true))
    }

    // MARK: - 消息

    /// 某个 agent 缓存的消息，按 seq 从小到大。解不开的（比如协议大改了）跳过。
    public func messages(agentId: String) -> [ChatMessage] {
        let descriptor = FetchDescriptor<CachedMessage>(
            predicate: #Predicate { $0.agentId == agentId },
            sortBy: [SortDescriptor(\.seq)]
        )
        let decoder = JSONDecoder()
        return ((try? context.fetch(descriptor)) ?? []).compactMap { try? decoder.decode(ChatMessage.self, from: $0.json) }
    }

    /// 存一批消息：同一个 id 已经有了就更新，没有就新加。
    public func save(_ messages: [ChatMessage], agentId: String) {
        guard !messages.isEmpty else { return }
        let encoder = JSONEncoder()
        let ids = messages.map(\.id)
        let existing = (try? context.fetch(FetchDescriptor<CachedMessage>(
            predicate: #Predicate { $0.agentId == agentId && ids.contains($0.messageId) }
        ))) ?? []
        var byId = Dictionary(existing.map { ($0.messageId, $0) }, uniquingKeysWith: { a, _ in a })
        for message in messages {
            guard let json = try? encoder.encode(message) else { continue }
            if let row = byId[message.id] {
                row.seq = message.seq
                row.json = json
            } else {
                let row = CachedMessage(agentId: agentId, messageId: message.id, seq: message.seq, json: json)
                context.insert(row)
                byId[message.id] = row
            }
        }
        // 先存再删多的：没存的新行，fetchOffset 不认，会被当成「多出来的」一起删掉
        try? context.save()
        trim(agentId: agentId)
    }

    public func removeMessage(id: String, agentId: String) {
        try? context.delete(model: CachedMessage.self, where: #Predicate { $0.agentId == agentId && $0.messageId == id })
        try? context.save()
    }

    /// 每个 agent 只留最近 messageLimit 条。
    private func trim(agentId: String) {
        let predicate = #Predicate<CachedMessage> { $0.agentId == agentId }
        let count = (try? context.fetchCount(FetchDescriptor(predicate: predicate))) ?? 0
        guard count > Self.messageLimit else { return }
        let rows = (try? context.fetch(FetchDescriptor(predicate: predicate, sortBy: [SortDescriptor(\.seq)]))) ?? []
        for row in rows.prefix(count - Self.messageLimit) { context.delete(row) }
        try? context.save()
    }

    // MARK: - 小块数据（agent 列表、任务、各 agent 的状态）

    public func value<T: Decodable>(_ type: T.Type, key: String) -> T? {
        let row = try? context.fetch(FetchDescriptor<CachedValue>(predicate: #Predicate { $0.key == key })).first
        return row.flatMap { try? JSONDecoder().decode(T.self, from: $0.json) }
    }

    public func set<T: Encodable>(_ value: T, key: String) {
        guard let json = try? JSONEncoder().encode(value) else { return }
        if let row = try? context.fetch(FetchDescriptor<CachedValue>(predicate: #Predicate { $0.key == key })).first {
            row.json = json
        } else {
            context.insert(CachedValue(key: key, json: json))
        }
        try? context.save()
    }

    // MARK: -

    /// 退出登录时全部清掉。
    public func clear() {
        try? context.delete(model: CachedMessage.self)
        try? context.delete(model: CachedValue.self)
        try? context.save()
    }
}

@Model
final class CachedMessage {
    var agentId: String
    var messageId: String
    var seq: Int
    var json: Data

    init(agentId: String, messageId: String, seq: Int, json: Data) {
        self.agentId = agentId
        self.messageId = messageId
        self.seq = seq
        self.json = json
    }
}

@Model
final class CachedValue {
    @Attribute(.unique) var key: String
    var json: Data

    init(key: String, json: Data) {
        self.key = key
        self.json = json
    }
}
