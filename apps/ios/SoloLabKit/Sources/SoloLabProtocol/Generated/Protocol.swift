// 由 packages/protocol 的 `pnpm schema` 自动生成，不要手改。
// 改协议改 packages/protocol/src 里的 Zod 定义，再跑 pnpm schema。
// swiftlint:disable all

import Foundation

/// 当前协议版本号，跟 packages/protocol/src/version.ts 一致。
public let protocolVersion = 6

public struct AgentActivity: Codable, Hashable, Sendable {
    public var agentId: String
    public var busy: Bool
    public var preview: MessagePreview?

    public init(agentId: String, busy: Bool, preview: MessagePreview? = nil) {
        self.agentId = agentId
        self.busy = busy
        self.preview = preview
    }

    private enum CodingKeys: String, CodingKey {
        case agentId
        case busy
        case preview
    }

    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        self.agentId = try c.decode(String.self, forKey: .agentId)
        self.busy = try c.decode(Bool.self, forKey: .busy)
        self.preview = try c.decodeIfPresent(MessagePreview.self, forKey: .preview)
    }

    public func encode(to encoder: any Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(self.agentId, forKey: .agentId)
        try c.encode(self.busy, forKey: .busy)
        try c.encode(self.preview, forKey: .preview)
    }
}

public struct AgentBudget: Codable, Hashable, Sendable {
    public var task: BudgetLimit
    public var month: BudgetLimit

    public init(task: BudgetLimit, month: BudgetLimit) {
        self.task = task
        self.month = month
    }

    private enum CodingKeys: String, CodingKey {
        case task
        case month
    }

    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        self.task = try c.decode(BudgetLimit.self, forKey: .task)
        self.month = try c.decode(BudgetLimit.self, forKey: .month)
    }

    public func encode(to encoder: any Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(self.task, forKey: .task)
        try c.encode(self.month, forKey: .month)
    }
}

/// 不认识的值（服务端更新了）会落到 unrecognized，不会解码失败。
public enum AgentColor: Codable, Hashable, Sendable, CaseIterable, RawRepresentable {
    case purple
    case blue
    case red
    case orange
    case green
    case pink
    case unrecognized(String)

    public static let allCases: [AgentColor] = [.purple, .blue, .red, .orange, .green, .pink]

    public init(rawValue: String) {
        switch rawValue {
        case "purple": self = .purple
        case "blue": self = .blue
        case "red": self = .red
        case "orange": self = .orange
        case "green": self = .green
        case "pink": self = .pink
        default: self = .unrecognized(rawValue)
        }
    }

    public var rawValue: String {
        switch self {
        case .purple: "purple"
        case .blue: "blue"
        case .red: "red"
        case .orange: "orange"
        case .green: "green"
        case .pink: "pink"
        case .unrecognized(let raw): raw
        }
    }

    public init(from decoder: any Decoder) throws {
        self.init(rawValue: try decoder.singleValueContainer().decode(String.self))
    }

    public func encode(to encoder: any Encoder) throws {
        var c = encoder.singleValueContainer()
        try c.encode(rawValue)
    }
}

public struct AgentDetail: Codable, Hashable, Sendable {
    public var id: String
    public var name: String
    public var color: AgentColor
    public var isPrimary: Bool
    public var pinnedAt: Int?
    public var createdAt: Int
    public var persona: String
    public var model: ModelRef?
    public var profileOverride: UserProfile?
    public var mcpIds: [String]
    public var skillIds: [String]?
    public var localMcpIds: [String]?

    public init(id: String, name: String, color: AgentColor, isPrimary: Bool, pinnedAt: Int? = nil, createdAt: Int, persona: String, model: ModelRef? = nil, profileOverride: UserProfile? = nil, mcpIds: [String], skillIds: [String]? = nil, localMcpIds: [String]? = nil) {
        self.id = id
        self.name = name
        self.color = color
        self.isPrimary = isPrimary
        self.pinnedAt = pinnedAt
        self.createdAt = createdAt
        self.persona = persona
        self.model = model
        self.profileOverride = profileOverride
        self.mcpIds = mcpIds
        self.skillIds = skillIds
        self.localMcpIds = localMcpIds
    }

    private enum CodingKeys: String, CodingKey {
        case id
        case name
        case color
        case isPrimary
        case pinnedAt
        case createdAt
        case persona
        case model
        case profileOverride
        case mcpIds
        case skillIds
        case localMcpIds
    }

    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        self.id = try c.decode(String.self, forKey: .id)
        self.name = try c.decode(String.self, forKey: .name)
        self.color = try c.decode(AgentColor.self, forKey: .color)
        self.isPrimary = try c.decode(Bool.self, forKey: .isPrimary)
        self.pinnedAt = try c.decodeIfPresent(Int.self, forKey: .pinnedAt)
        self.createdAt = try c.decode(Int.self, forKey: .createdAt)
        self.persona = try c.decode(String.self, forKey: .persona)
        self.model = try c.decodeIfPresent(ModelRef.self, forKey: .model)
        self.profileOverride = try c.decodeIfPresent(UserProfile.self, forKey: .profileOverride)
        self.mcpIds = try c.decode([String].self, forKey: .mcpIds)
        self.skillIds = try c.decodeIfPresent([String].self, forKey: .skillIds)
        self.localMcpIds = try c.decodeIfPresent([String].self, forKey: .localMcpIds)
    }

    public func encode(to encoder: any Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(self.id, forKey: .id)
        try c.encode(self.name, forKey: .name)
        try c.encode(self.color, forKey: .color)
        try c.encode(self.isPrimary, forKey: .isPrimary)
        try c.encode(self.pinnedAt, forKey: .pinnedAt)
        try c.encode(self.createdAt, forKey: .createdAt)
        try c.encode(self.persona, forKey: .persona)
        try c.encode(self.model, forKey: .model)
        try c.encode(self.profileOverride, forKey: .profileOverride)
        try c.encode(self.mcpIds, forKey: .mcpIds)
        try c.encodeIfPresent(self.skillIds, forKey: .skillIds)
        try c.encodeIfPresent(self.localMcpIds, forKey: .localMcpIds)
    }
}

public struct AgentListResponse: Codable, Hashable, Sendable {
    public var agents: [AgentView]

    public init(agents: [AgentView]) {
        self.agents = agents
    }

    private enum CodingKeys: String, CodingKey {
        case agents
    }

    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        self.agents = try c.decode([AgentView].self, forKey: .agents)
    }

    public func encode(to encoder: any Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(self.agents, forKey: .agents)
    }
}

public struct AgentView: Codable, Hashable, Sendable {
    public var id: String
    public var name: String
    public var color: AgentColor
    public var isPrimary: Bool
    public var pinnedAt: Int?
    public var createdAt: Int

    public init(id: String, name: String, color: AgentColor, isPrimary: Bool, pinnedAt: Int? = nil, createdAt: Int) {
        self.id = id
        self.name = name
        self.color = color
        self.isPrimary = isPrimary
        self.pinnedAt = pinnedAt
        self.createdAt = createdAt
    }

    private enum CodingKeys: String, CodingKey {
        case id
        case name
        case color
        case isPrimary
        case pinnedAt
        case createdAt
    }

    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        self.id = try c.decode(String.self, forKey: .id)
        self.name = try c.decode(String.self, forKey: .name)
        self.color = try c.decode(AgentColor.self, forKey: .color)
        self.isPrimary = try c.decode(Bool.self, forKey: .isPrimary)
        self.pinnedAt = try c.decodeIfPresent(Int.self, forKey: .pinnedAt)
        self.createdAt = try c.decode(Int.self, forKey: .createdAt)
    }

    public func encode(to encoder: any Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(self.id, forKey: .id)
        try c.encode(self.name, forKey: .name)
        try c.encode(self.color, forKey: .color)
        try c.encode(self.isPrimary, forKey: .isPrimary)
        try c.encode(self.pinnedAt, forKey: .pinnedAt)
        try c.encode(self.createdAt, forKey: .createdAt)
    }
}

public struct BudgetLimit: Codable, Hashable, Sendable {
    public var tokens: Int?
    public var amount: Double?
    public var currency: Currency

    public init(tokens: Int? = nil, amount: Double? = nil, currency: Currency) {
        self.tokens = tokens
        self.amount = amount
        self.currency = currency
    }

    private enum CodingKeys: String, CodingKey {
        case tokens
        case amount
        case currency
    }

    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        self.tokens = try c.decodeIfPresent(Int.self, forKey: .tokens)
        self.amount = try c.decodeIfPresent(Double.self, forKey: .amount)
        self.currency = try c.decode(Currency.self, forKey: .currency)
    }

    public func encode(to encoder: any Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(self.tokens, forKey: .tokens)
        try c.encode(self.amount, forKey: .amount)
        try c.encode(self.currency, forKey: .currency)
    }
}

public struct BudgetResponse: Codable, Hashable, Sendable {
    public var budget: AgentBudget
    public var month: BudgetUsage

    public init(budget: AgentBudget, month: BudgetUsage) {
        self.budget = budget
        self.month = month
    }

    private enum CodingKeys: String, CodingKey {
        case budget
        case month
    }

    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        self.budget = try c.decode(AgentBudget.self, forKey: .budget)
        self.month = try c.decode(BudgetUsage.self, forKey: .month)
    }

    public func encode(to encoder: any Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(self.budget, forKey: .budget)
        try c.encode(self.month, forKey: .month)
    }
}

public struct BudgetUsage: Codable, Hashable, Sendable {
    public var tokens: Int
    public var amounts: [BudgetUsageAmounts]
    public var missingUsage: Int
    public var unpriced: Int

    public init(tokens: Int, amounts: [BudgetUsageAmounts], missingUsage: Int, unpriced: Int) {
        self.tokens = tokens
        self.amounts = amounts
        self.missingUsage = missingUsage
        self.unpriced = unpriced
    }

    private enum CodingKeys: String, CodingKey {
        case tokens
        case amounts
        case missingUsage
        case unpriced
    }

    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        self.tokens = try c.decode(Int.self, forKey: .tokens)
        self.amounts = try c.decode([BudgetUsageAmounts].self, forKey: .amounts)
        self.missingUsage = try c.decode(Int.self, forKey: .missingUsage)
        self.unpriced = try c.decode(Int.self, forKey: .unpriced)
    }

    public func encode(to encoder: any Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(self.tokens, forKey: .tokens)
        try c.encode(self.amounts, forKey: .amounts)
        try c.encode(self.missingUsage, forKey: .missingUsage)
        try c.encode(self.unpriced, forKey: .unpriced)
    }
}

public struct BudgetUsageAmounts: Codable, Hashable, Sendable {
    public var currency: Currency
    public var nanos: Int

    public init(currency: Currency, nanos: Int) {
        self.currency = currency
        self.nanos = nanos
    }

    private enum CodingKeys: String, CodingKey {
        case currency
        case nanos
    }

    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        self.currency = try c.decode(Currency.self, forKey: .currency)
        self.nanos = try c.decode(Int.self, forKey: .nanos)
    }

    public func encode(to encoder: any Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(self.currency, forKey: .currency)
        try c.encode(self.nanos, forKey: .nanos)
    }
}

/// 不认识的值（服务端更新了）会落到 unrecognized，不会解码失败。
public enum ChangeTopic: Codable, Hashable, Sendable, CaseIterable, RawRepresentable {
    case agents
    case providers
    case profile
    case usage
    case mcp
    case unrecognized(String)

    public static let allCases: [ChangeTopic] = [.agents, .providers, .profile, .usage, .mcp]

    public init(rawValue: String) {
        switch rawValue {
        case "agents": self = .agents
        case "providers": self = .providers
        case "profile": self = .profile
        case "usage": self = .usage
        case "mcp": self = .mcp
        default: self = .unrecognized(rawValue)
        }
    }

    public var rawValue: String {
        switch self {
        case .agents: "agents"
        case .providers: "providers"
        case .profile: "profile"
        case .usage: "usage"
        case .mcp: "mcp"
        case .unrecognized(let raw): raw
        }
    }

    public init(from decoder: any Decoder) throws {
        self.init(rawValue: try decoder.singleValueContainer().decode(String.self))
    }

    public func encode(to encoder: any Encoder) throws {
        var c = encoder.singleValueContainer()
        try c.encode(rawValue)
    }
}

public struct ChatError: Codable, Hashable, Sendable {
    public var code: ChatErrorCode
    public var detail: String

    public init(code: ChatErrorCode, detail: String) {
        self.code = code
        self.detail = detail
    }

    private enum CodingKeys: String, CodingKey {
        case code
        case detail
    }

    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        self.code = try c.decode(ChatErrorCode.self, forKey: .code)
        self.detail = try c.decode(String.self, forKey: .detail)
    }

    public func encode(to encoder: any Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(self.code, forKey: .code)
        try c.encode(self.detail, forKey: .detail)
    }
}

/// 不认识的值（服务端更新了）会落到 unrecognized，不会解码失败。
public enum ChatErrorCode: Codable, Hashable, Sendable, CaseIterable, RawRepresentable {
    case unauthorized
    case rateLimited
    case providerError
    case unreachable
    case noModel
    case busy
    case budgetExceeded
    case `internal`
    case unrecognized(String)

    public static let allCases: [ChatErrorCode] = [.unauthorized, .rateLimited, .providerError, .unreachable, .noModel, .busy, .budgetExceeded, .`internal`]

    public init(rawValue: String) {
        switch rawValue {
        case "unauthorized": self = .unauthorized
        case "rate_limited": self = .rateLimited
        case "provider_error": self = .providerError
        case "unreachable": self = .unreachable
        case "no_model": self = .noModel
        case "busy": self = .busy
        case "budget_exceeded": self = .budgetExceeded
        case "internal": self = .`internal`
        default: self = .unrecognized(rawValue)
        }
    }

    public var rawValue: String {
        switch self {
        case .unauthorized: "unauthorized"
        case .rateLimited: "rate_limited"
        case .providerError: "provider_error"
        case .unreachable: "unreachable"
        case .noModel: "no_model"
        case .busy: "busy"
        case .budgetExceeded: "budget_exceeded"
        case .`internal`: "internal"
        case .unrecognized(let raw): raw
        }
    }

    public init(from decoder: any Decoder) throws {
        self.init(rawValue: try decoder.singleValueContainer().decode(String.self))
    }

    public func encode(to encoder: any Encoder) throws {
        var c = encoder.singleValueContainer()
        try c.encode(rawValue)
    }
}

public struct ChatMessage: Codable, Hashable, Sendable {
    public var id: String
    public var seq: Int
    public var sessionId: String
    public var role: ChatRole
    public var parts: [MessagePart]
    public var status: ChatStatus
    public var error: ChatError?
    public var model: String?
    public var createdAt: Int
    public var usage: TokenUsage?

    public init(id: String, seq: Int, sessionId: String, role: ChatRole, parts: [MessagePart], status: ChatStatus, error: ChatError? = nil, model: String? = nil, createdAt: Int, usage: TokenUsage? = nil) {
        self.id = id
        self.seq = seq
        self.sessionId = sessionId
        self.role = role
        self.parts = parts
        self.status = status
        self.error = error
        self.model = model
        self.createdAt = createdAt
        self.usage = usage
    }

    private enum CodingKeys: String, CodingKey {
        case id
        case seq
        case sessionId
        case role
        case parts
        case status
        case error
        case model
        case createdAt
        case usage
    }

    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        self.id = try c.decode(String.self, forKey: .id)
        self.seq = try c.decode(Int.self, forKey: .seq)
        self.sessionId = try c.decode(String.self, forKey: .sessionId)
        self.role = try c.decode(ChatRole.self, forKey: .role)
        self.parts = try c.decode([MessagePart].self, forKey: .parts)
        self.status = try c.decode(ChatStatus.self, forKey: .status)
        self.error = try c.decodeIfPresent(ChatError.self, forKey: .error)
        self.model = try c.decodeIfPresent(String.self, forKey: .model)
        self.createdAt = try c.decode(Int.self, forKey: .createdAt)
        self.usage = try c.decodeIfPresent(TokenUsage.self, forKey: .usage)
    }

    public func encode(to encoder: any Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(self.id, forKey: .id)
        try c.encode(self.seq, forKey: .seq)
        try c.encode(self.sessionId, forKey: .sessionId)
        try c.encode(self.role, forKey: .role)
        try c.encode(self.parts, forKey: .parts)
        try c.encode(self.status, forKey: .status)
        try c.encode(self.error, forKey: .error)
        try c.encode(self.model, forKey: .model)
        try c.encode(self.createdAt, forKey: .createdAt)
        try c.encodeIfPresent(self.usage, forKey: .usage)
    }
}

/// 不认识的值（服务端更新了）会落到 unrecognized，不会解码失败。
public enum ChatRole: Codable, Hashable, Sendable, CaseIterable, RawRepresentable {
    case user
    case assistant
    case event
    case unrecognized(String)

    public static let allCases: [ChatRole] = [.user, .assistant, .event]

    public init(rawValue: String) {
        switch rawValue {
        case "user": self = .user
        case "assistant": self = .assistant
        case "event": self = .event
        default: self = .unrecognized(rawValue)
        }
    }

    public var rawValue: String {
        switch self {
        case .user: "user"
        case .assistant: "assistant"
        case .event: "event"
        case .unrecognized(let raw): raw
        }
    }

    public init(from decoder: any Decoder) throws {
        self.init(rawValue: try decoder.singleValueContainer().decode(String.self))
    }

    public func encode(to encoder: any Encoder) throws {
        var c = encoder.singleValueContainer()
        try c.encode(rawValue)
    }
}

/// 不认识的值（服务端更新了）会落到 unrecognized，不会解码失败。
public enum ChatStatus: Codable, Hashable, Sendable, CaseIterable, RawRepresentable {
    case streaming
    case done
    case stopped
    case error
    case unrecognized(String)

    public static let allCases: [ChatStatus] = [.streaming, .done, .stopped, .error]

    public init(rawValue: String) {
        switch rawValue {
        case "streaming": self = .streaming
        case "done": self = .done
        case "stopped": self = .stopped
        case "error": self = .error
        default: self = .unrecognized(rawValue)
        }
    }

    public var rawValue: String {
        switch self {
        case .streaming: "streaming"
        case .done: "done"
        case .stopped: "stopped"
        case .error: "error"
        case .unrecognized(let raw): raw
        }
    }

    public init(from decoder: any Decoder) throws {
        self.init(rawValue: try decoder.singleValueContainer().decode(String.self))
    }

    public func encode(to encoder: any Encoder) throws {
        var c = encoder.singleValueContainer()
        try c.encode(rawValue)
    }
}

/// 不认识的值（服务端更新了）会落到 unrecognized，不会解码失败。
public enum ClientApp: Codable, Hashable, Sendable, CaseIterable, RawRepresentable {
    case web
    case macos
    case ios
    case ipados
    case unrecognized(String)

    public static let allCases: [ClientApp] = [.web, .macos, .ios, .ipados]

    public init(rawValue: String) {
        switch rawValue {
        case "web": self = .web
        case "macos": self = .macos
        case "ios": self = .ios
        case "ipados": self = .ipados
        default: self = .unrecognized(rawValue)
        }
    }

    public var rawValue: String {
        switch self {
        case .web: "web"
        case .macos: "macos"
        case .ios: "ios"
        case .ipados: "ipados"
        case .unrecognized(let raw): raw
        }
    }

    public init(from decoder: any Decoder) throws {
        self.init(rawValue: try decoder.singleValueContainer().decode(String.self))
    }

    public func encode(to encoder: any Encoder) throws {
        var c = encoder.singleValueContainer()
        try c.encode(rawValue)
    }
}

public struct ClientChatRetry: Codable, Hashable, Sendable {

    public init() {
    }

    public init(from decoder: any Decoder) throws {}

    public func encode(to encoder: any Encoder) throws {
        var tag = encoder.container(keyedBy: DiscriminatorKey.self)
        try tag.encode("chat.retry", forKey: DiscriminatorKey("type"))
    }
}

public struct ClientChatSend: Codable, Hashable, Sendable {
    public var clientId: String
    public var text: String

    public init(clientId: String, text: String) {
        self.clientId = clientId
        self.text = text
    }

    private enum CodingKeys: String, CodingKey {
        case clientId
        case text
    }

    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        self.clientId = try c.decode(String.self, forKey: .clientId)
        self.text = try c.decode(String.self, forKey: .text)
    }

    public func encode(to encoder: any Encoder) throws {
        var tag = encoder.container(keyedBy: DiscriminatorKey.self)
        try tag.encode("chat.send", forKey: DiscriminatorKey("type"))
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(self.clientId, forKey: .clientId)
        try c.encode(self.text, forKey: .text)
    }
}

public struct ClientChatStop: Codable, Hashable, Sendable {

    public init() {
    }

    public init(from decoder: any Decoder) throws {}

    public func encode(to encoder: any Encoder) throws {
        var tag = encoder.container(keyedBy: DiscriminatorKey.self)
        try tag.encode("chat.stop", forKey: DiscriminatorKey("type"))
    }
}

public struct ClientChatSync: Codable, Hashable, Sendable {
    public var afterSeq: Int
    public var sessionId: String?

    public init(afterSeq: Int, sessionId: String? = nil) {
        self.afterSeq = afterSeq
        self.sessionId = sessionId
    }

    private enum CodingKeys: String, CodingKey {
        case afterSeq
        case sessionId
    }

    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        self.afterSeq = try c.decode(Int.self, forKey: .afterSeq)
        self.sessionId = try c.decodeIfPresent(String.self, forKey: .sessionId)
    }

    public func encode(to encoder: any Encoder) throws {
        var tag = encoder.container(keyedBy: DiscriminatorKey.self)
        try tag.encode("chat.sync", forKey: DiscriminatorKey("type"))
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(self.afterSeq, forKey: .afterSeq)
        try c.encodeIfPresent(self.sessionId, forKey: .sessionId)
    }
}

public struct ClientHello: Codable, Hashable, Sendable {
    public var `protocol`: Int
    public var app: ClientApp
    public var appVersion: String

    public init(`protocol`: Int, app: ClientApp, appVersion: String) {
        self.protocol = `protocol`
        self.app = app
        self.appVersion = appVersion
    }

    private enum CodingKeys: String, CodingKey {
        case `protocol`
        case app
        case appVersion
    }

    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        self.protocol = try c.decode(Int.self, forKey: .`protocol`)
        self.app = try c.decode(ClientApp.self, forKey: .app)
        self.appVersion = try c.decode(String.self, forKey: .appVersion)
    }

    public func encode(to encoder: any Encoder) throws {
        var tag = encoder.container(keyedBy: DiscriminatorKey.self)
        try tag.encode("hello", forKey: DiscriminatorKey("type"))
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(self.protocol, forKey: .`protocol`)
        try c.encode(self.app, forKey: .app)
        try c.encode(self.appVersion, forKey: .appVersion)
    }
}

/// 按 `type` 字段区分。不认识的类型会落到 unrecognized，不会解码失败。
public enum ClientMessage: Codable, Hashable, Sendable {
    case hello(ClientHello)
    case ping(ClientPing)
    case chatSync(ClientChatSync)
    case chatSend(ClientChatSend)
    case chatStop(ClientChatStop)
    case chatRetry(ClientChatRetry)
    case userSync(ClientUserSync)
    case deviceHello(DeviceHello)
    case deviceTools(DeviceTools)
    case localConfirm(LocalConfirm)
    case localResult(LocalResult)
    case unrecognized(type: String)

    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: DiscriminatorKey.self)
        let type = try c.decode(String.self, forKey: DiscriminatorKey("type"))
        switch type {
        case "hello": self = .hello(try ClientHello(from: decoder))
        case "ping": self = .ping(try ClientPing(from: decoder))
        case "chat.sync": self = .chatSync(try ClientChatSync(from: decoder))
        case "chat.send": self = .chatSend(try ClientChatSend(from: decoder))
        case "chat.stop": self = .chatStop(try ClientChatStop(from: decoder))
        case "chat.retry": self = .chatRetry(try ClientChatRetry(from: decoder))
        case "user.sync": self = .userSync(try ClientUserSync(from: decoder))
        case "device.hello": self = .deviceHello(try DeviceHello(from: decoder))
        case "device.tools": self = .deviceTools(try DeviceTools(from: decoder))
        case "local.confirm": self = .localConfirm(try LocalConfirm(from: decoder))
        case "local.result": self = .localResult(try LocalResult(from: decoder))
        default: self = .unrecognized(type: type)
        }
    }

    public func encode(to encoder: any Encoder) throws {
        switch self {
        case .hello(let value): try value.encode(to: encoder)
        case .ping(let value): try value.encode(to: encoder)
        case .chatSync(let value): try value.encode(to: encoder)
        case .chatSend(let value): try value.encode(to: encoder)
        case .chatStop(let value): try value.encode(to: encoder)
        case .chatRetry(let value): try value.encode(to: encoder)
        case .userSync(let value): try value.encode(to: encoder)
        case .deviceHello(let value): try value.encode(to: encoder)
        case .deviceTools(let value): try value.encode(to: encoder)
        case .localConfirm(let value): try value.encode(to: encoder)
        case .localResult(let value): try value.encode(to: encoder)
        case .unrecognized(let type):
            var c = encoder.container(keyedBy: DiscriminatorKey.self)
            try c.encode(type, forKey: DiscriminatorKey("type"))
        }
    }
}

public struct ClientPing: Codable, Hashable, Sendable {
    public var id: String
    public var sentAt: Int

    public init(id: String, sentAt: Int) {
        self.id = id
        self.sentAt = sentAt
    }

    private enum CodingKeys: String, CodingKey {
        case id
        case sentAt
    }

    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        self.id = try c.decode(String.self, forKey: .id)
        self.sentAt = try c.decode(Int.self, forKey: .sentAt)
    }

    public func encode(to encoder: any Encoder) throws {
        var tag = encoder.container(keyedBy: DiscriminatorKey.self)
        try tag.encode("ping", forKey: DiscriminatorKey("type"))
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(self.id, forKey: .id)
        try c.encode(self.sentAt, forKey: .sentAt)
    }
}

public struct ClientUserSync: Codable, Hashable, Sendable {

    public init() {
    }

    public init(from decoder: any Decoder) throws {}

    public func encode(to encoder: any Encoder) throws {
        var tag = encoder.container(keyedBy: DiscriminatorKey.self)
        try tag.encode("user.sync", forKey: DiscriminatorKey("type"))
    }
}

public struct CreateAgentRequest: Codable, Hashable, Sendable {
    public var name: String
    public var color: AgentColor
    public var persona: String
    public var model: ModelRef
    public var profileOverride: UserProfile?
    public var mcpIds: [String]?
    public var skillIds: [String]?
    public var localMcpIds: [String]?

    public init(name: String, color: AgentColor, persona: String, model: ModelRef, profileOverride: UserProfile? = nil, mcpIds: [String]? = nil, skillIds: [String]? = nil, localMcpIds: [String]? = nil) {
        self.name = name
        self.color = color
        self.persona = persona
        self.model = model
        self.profileOverride = profileOverride
        self.mcpIds = mcpIds
        self.skillIds = skillIds
        self.localMcpIds = localMcpIds
    }

    private enum CodingKeys: String, CodingKey {
        case name
        case color
        case persona
        case model
        case profileOverride
        case mcpIds
        case skillIds
        case localMcpIds
    }

    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        self.name = try c.decode(String.self, forKey: .name)
        self.color = try c.decode(AgentColor.self, forKey: .color)
        self.persona = try c.decode(String.self, forKey: .persona)
        self.model = try c.decode(ModelRef.self, forKey: .model)
        self.profileOverride = try c.decodeIfPresent(UserProfile.self, forKey: .profileOverride)
        self.mcpIds = try c.decodeIfPresent([String].self, forKey: .mcpIds)
        self.skillIds = try c.decodeIfPresent([String].self, forKey: .skillIds)
        self.localMcpIds = try c.decodeIfPresent([String].self, forKey: .localMcpIds)
    }

    public func encode(to encoder: any Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(self.name, forKey: .name)
        try c.encode(self.color, forKey: .color)
        try c.encode(self.persona, forKey: .persona)
        try c.encode(self.model, forKey: .model)
        try c.encodeIfPresent(self.profileOverride, forKey: .profileOverride)
        try c.encodeIfPresent(self.mcpIds, forKey: .mcpIds)
        try c.encodeIfPresent(self.skillIds, forKey: .skillIds)
        try c.encodeIfPresent(self.localMcpIds, forKey: .localMcpIds)
    }
}

public struct CreateMcpRequest: Codable, Hashable, Sendable {
    public var name: String
    public var url: String
    public var transport: CreateMcpRequestTransport
    public var enabled: Bool
    public var auth: McpAuth

    public init(name: String, url: String, transport: CreateMcpRequestTransport, enabled: Bool, auth: McpAuth) {
        self.name = name
        self.url = url
        self.transport = transport
        self.enabled = enabled
        self.auth = auth
    }

    private enum CodingKeys: String, CodingKey {
        case name
        case url
        case transport
        case enabled
        case auth
    }

    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        self.name = try c.decode(String.self, forKey: .name)
        self.url = try c.decode(String.self, forKey: .url)
        self.transport = try c.decode(CreateMcpRequestTransport.self, forKey: .transport)
        self.enabled = try c.decode(Bool.self, forKey: .enabled)
        self.auth = try c.decode(McpAuth.self, forKey: .auth)
    }

    public func encode(to encoder: any Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(self.name, forKey: .name)
        try c.encode(self.url, forKey: .url)
        try c.encode(self.transport, forKey: .transport)
        try c.encode(self.enabled, forKey: .enabled)
        try c.encode(self.auth, forKey: .auth)
    }
}

/// 不认识的值（服务端更新了）会落到 unrecognized，不会解码失败。
public enum CreateMcpRequestTransport: Codable, Hashable, Sendable, CaseIterable, RawRepresentable {
    case http
    case sse
    case unrecognized(String)

    public static let allCases: [CreateMcpRequestTransport] = [.http, .sse]

    public init(rawValue: String) {
        switch rawValue {
        case "http": self = .http
        case "sse": self = .sse
        default: self = .unrecognized(rawValue)
        }
    }

    public var rawValue: String {
        switch self {
        case .http: "http"
        case .sse: "sse"
        case .unrecognized(let raw): raw
        }
    }

    public init(from decoder: any Decoder) throws {
        self.init(rawValue: try decoder.singleValueContainer().decode(String.self))
    }

    public func encode(to encoder: any Encoder) throws {
        var c = encoder.singleValueContainer()
        try c.encode(rawValue)
    }
}

public struct CreateProviderRequest: Codable, Hashable, Sendable {
    public var kind: ProviderKind
    public var name: String?
    public var baseUrl: String?
    public var apiKey: String
    public var defaultModel: String?

    public init(kind: ProviderKind, name: String? = nil, baseUrl: String? = nil, apiKey: String, defaultModel: String? = nil) {
        self.kind = kind
        self.name = name
        self.baseUrl = baseUrl
        self.apiKey = apiKey
        self.defaultModel = defaultModel
    }

    private enum CodingKeys: String, CodingKey {
        case kind
        case name
        case baseUrl
        case apiKey
        case defaultModel
    }

    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        self.kind = try c.decode(ProviderKind.self, forKey: .kind)
        self.name = try c.decodeIfPresent(String.self, forKey: .name)
        self.baseUrl = try c.decodeIfPresent(String.self, forKey: .baseUrl)
        self.apiKey = try c.decode(String.self, forKey: .apiKey)
        self.defaultModel = try c.decodeIfPresent(String.self, forKey: .defaultModel)
    }

    public func encode(to encoder: any Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(self.kind, forKey: .kind)
        try c.encodeIfPresent(self.name, forKey: .name)
        try c.encodeIfPresent(self.baseUrl, forKey: .baseUrl)
        try c.encode(self.apiKey, forKey: .apiKey)
        try c.encodeIfPresent(self.defaultModel, forKey: .defaultModel)
    }
}

/// 不认识的值（服务端更新了）会落到 unrecognized，不会解码失败。
public enum Currency: Codable, Hashable, Sendable, CaseIterable, RawRepresentable {
    case usd
    case cny
    case unrecognized(String)

    public static let allCases: [Currency] = [.usd, .cny]

    public init(rawValue: String) {
        switch rawValue {
        case "USD": self = .usd
        case "CNY": self = .cny
        default: self = .unrecognized(rawValue)
        }
    }

    public var rawValue: String {
        switch self {
        case .usd: "USD"
        case .cny: "CNY"
        case .unrecognized(let raw): raw
        }
    }

    public init(from decoder: any Decoder) throws {
        self.init(rawValue: try decoder.singleValueContainer().decode(String.self))
    }

    public func encode(to encoder: any Encoder) throws {
        var c = encoder.singleValueContainer()
        try c.encode(rawValue)
    }
}

public struct DeviceHello: Codable, Hashable, Sendable {
    public var deviceId: String
    public var name: String
    public var platform: String

    public init(deviceId: String, name: String, platform: String = "macos") {
        self.deviceId = deviceId
        self.name = name
        self.platform = platform
    }

    private enum CodingKeys: String, CodingKey {
        case deviceId
        case name
        case platform
    }

    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        self.deviceId = try c.decode(String.self, forKey: .deviceId)
        self.name = try c.decode(String.self, forKey: .name)
        self.platform = try c.decode(String.self, forKey: .platform)
    }

    public func encode(to encoder: any Encoder) throws {
        var tag = encoder.container(keyedBy: DiscriminatorKey.self)
        try tag.encode("device.hello", forKey: DiscriminatorKey("type"))
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(self.deviceId, forKey: .deviceId)
        try c.encode(self.name, forKey: .name)
        try c.encode(self.platform, forKey: .platform)
    }
}

public struct DeviceTools: Codable, Hashable, Sendable {
    public var servers: [LocalServer]

    public init(servers: [LocalServer]) {
        self.servers = servers
    }

    private enum CodingKeys: String, CodingKey {
        case servers
    }

    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        self.servers = try c.decode([LocalServer].self, forKey: .servers)
    }

    public func encode(to encoder: any Encoder) throws {
        var tag = encoder.container(keyedBy: DiscriminatorKey.self)
        try tag.encode("device.tools", forKey: DiscriminatorKey("type"))
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(self.servers, forKey: .servers)
    }
}

/// 不认识的值（服务端更新了）会落到 unrecognized，不会解码失败。
public enum ErrorCode: Codable, Hashable, Sendable, CaseIterable, RawRepresentable {
    case badMessage
    case handshakeRequired
    case `internal`
    case unrecognized(String)

    public static let allCases: [ErrorCode] = [.badMessage, .handshakeRequired, .`internal`]

    public init(rawValue: String) {
        switch rawValue {
        case "bad_message": self = .badMessage
        case "handshake_required": self = .handshakeRequired
        case "internal": self = .`internal`
        default: self = .unrecognized(rawValue)
        }
    }

    public var rawValue: String {
        switch self {
        case .badMessage: "bad_message"
        case .handshakeRequired: "handshake_required"
        case .`internal`: "internal"
        case .unrecognized(let raw): raw
        }
    }

    public init(from decoder: any Decoder) throws {
        self.init(rawValue: try decoder.singleValueContainer().decode(String.self))
    }

    public func encode(to encoder: any Encoder) throws {
        var c = encoder.singleValueContainer()
        try c.encode(rawValue)
    }
}

public struct LocalCall: Codable, Hashable, Sendable {
    public var callId: String
    public var serverId: String
    public var revision: String
    public var agentName: String
    public var tool: String
    public var args: [String: JSONValue]
    public var confirm: Bool

    public init(callId: String, serverId: String, revision: String, agentName: String, tool: String, args: [String: JSONValue], confirm: Bool) {
        self.callId = callId
        self.serverId = serverId
        self.revision = revision
        self.agentName = agentName
        self.tool = tool
        self.args = args
        self.confirm = confirm
    }

    private enum CodingKeys: String, CodingKey {
        case callId
        case serverId
        case revision
        case agentName
        case tool
        case args
        case confirm
    }

    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        self.callId = try c.decode(String.self, forKey: .callId)
        self.serverId = try c.decode(String.self, forKey: .serverId)
        self.revision = try c.decode(String.self, forKey: .revision)
        self.agentName = try c.decode(String.self, forKey: .agentName)
        self.tool = try c.decode(String.self, forKey: .tool)
        self.args = try c.decode([String: JSONValue].self, forKey: .args)
        self.confirm = try c.decode(Bool.self, forKey: .confirm)
    }

    public func encode(to encoder: any Encoder) throws {
        var tag = encoder.container(keyedBy: DiscriminatorKey.self)
        try tag.encode("local.call", forKey: DiscriminatorKey("type"))
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(self.callId, forKey: .callId)
        try c.encode(self.serverId, forKey: .serverId)
        try c.encode(self.revision, forKey: .revision)
        try c.encode(self.agentName, forKey: .agentName)
        try c.encode(self.tool, forKey: .tool)
        try c.encode(self.args, forKey: .args)
        try c.encode(self.confirm, forKey: .confirm)
    }
}

public struct LocalCancel: Codable, Hashable, Sendable {
    public var callId: String

    public init(callId: String) {
        self.callId = callId
    }

    private enum CodingKeys: String, CodingKey {
        case callId
    }

    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        self.callId = try c.decode(String.self, forKey: .callId)
    }

    public func encode(to encoder: any Encoder) throws {
        var tag = encoder.container(keyedBy: DiscriminatorKey.self)
        try tag.encode("local.cancel", forKey: DiscriminatorKey("type"))
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(self.callId, forKey: .callId)
    }
}

public struct LocalConfirm: Codable, Hashable, Sendable {
    public var callId: String
    public var accepted: Bool

    public init(callId: String, accepted: Bool) {
        self.callId = callId
        self.accepted = accepted
    }

    private enum CodingKeys: String, CodingKey {
        case callId
        case accepted
    }

    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        self.callId = try c.decode(String.self, forKey: .callId)
        self.accepted = try c.decode(Bool.self, forKey: .accepted)
    }

    public func encode(to encoder: any Encoder) throws {
        var tag = encoder.container(keyedBy: DiscriminatorKey.self)
        try tag.encode("local.confirm", forKey: DiscriminatorKey("type"))
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(self.callId, forKey: .callId)
        try c.encode(self.accepted, forKey: .accepted)
    }
}

public struct LocalMcpListResponse: Codable, Hashable, Sendable {
    public var servers: [LocalMcpView]

    public init(servers: [LocalMcpView]) {
        self.servers = servers
    }

    private enum CodingKeys: String, CodingKey {
        case servers
    }

    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        self.servers = try c.decode([LocalMcpView].self, forKey: .servers)
    }

    public func encode(to encoder: any Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(self.servers, forKey: .servers)
    }
}

public struct LocalMcpView: Codable, Hashable, Sendable {
    public var id: String
    public var name: String
    public var enabled: Bool
    public var tools: [LocalTool]
    public var deviceId: String
    public var deviceName: String
    public var online: Bool

    public init(id: String, name: String, enabled: Bool, tools: [LocalTool], deviceId: String, deviceName: String, online: Bool) {
        self.id = id
        self.name = name
        self.enabled = enabled
        self.tools = tools
        self.deviceId = deviceId
        self.deviceName = deviceName
        self.online = online
    }

    private enum CodingKeys: String, CodingKey {
        case id
        case name
        case enabled
        case tools
        case deviceId
        case deviceName
        case online
    }

    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        self.id = try c.decode(String.self, forKey: .id)
        self.name = try c.decode(String.self, forKey: .name)
        self.enabled = try c.decode(Bool.self, forKey: .enabled)
        self.tools = try c.decode([LocalTool].self, forKey: .tools)
        self.deviceId = try c.decode(String.self, forKey: .deviceId)
        self.deviceName = try c.decode(String.self, forKey: .deviceName)
        self.online = try c.decode(Bool.self, forKey: .online)
    }

    public func encode(to encoder: any Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(self.id, forKey: .id)
        try c.encode(self.name, forKey: .name)
        try c.encode(self.enabled, forKey: .enabled)
        try c.encode(self.tools, forKey: .tools)
        try c.encode(self.deviceId, forKey: .deviceId)
        try c.encode(self.deviceName, forKey: .deviceName)
        try c.encode(self.online, forKey: .online)
    }
}

public struct LocalResult: Codable, Hashable, Sendable {
    public var callId: String
    public var result: JSONValue
    public var error: String?

    public init(callId: String, result: JSONValue = .null, error: String? = nil) {
        self.callId = callId
        self.result = result
        self.error = error
    }

    private enum CodingKeys: String, CodingKey {
        case callId
        case result
        case error
    }

    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        self.callId = try c.decode(String.self, forKey: .callId)
        self.result = try c.decodeIfPresent(JSONValue.self, forKey: .result) ?? .null
        self.error = try c.decodeIfPresent(String.self, forKey: .error)
    }

    public func encode(to encoder: any Encoder) throws {
        var tag = encoder.container(keyedBy: DiscriminatorKey.self)
        try tag.encode("local.result", forKey: DiscriminatorKey("type"))
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(self.callId, forKey: .callId)
        try c.encode(self.result, forKey: .result)
        try c.encodeIfPresent(self.error, forKey: .error)
    }
}

public struct LocalServer: Codable, Hashable, Sendable {
    public var id: String
    public var revision: String
    public var name: String
    public var command: String
    public var args: [String]
    public var envNames: [String]
    public var enabled: Bool
    public var tools: [LocalTool]

    public init(id: String, revision: String, name: String, command: String, args: [String], envNames: [String], enabled: Bool, tools: [LocalTool]) {
        self.id = id
        self.revision = revision
        self.name = name
        self.command = command
        self.args = args
        self.envNames = envNames
        self.enabled = enabled
        self.tools = tools
    }

    private enum CodingKeys: String, CodingKey {
        case id
        case revision
        case name
        case command
        case args
        case envNames
        case enabled
        case tools
    }

    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        self.id = try c.decode(String.self, forKey: .id)
        self.revision = try c.decode(String.self, forKey: .revision)
        self.name = try c.decode(String.self, forKey: .name)
        self.command = try c.decode(String.self, forKey: .command)
        self.args = try c.decode([String].self, forKey: .args)
        self.envNames = try c.decode([String].self, forKey: .envNames)
        self.enabled = try c.decode(Bool.self, forKey: .enabled)
        self.tools = try c.decode([LocalTool].self, forKey: .tools)
    }

    public func encode(to encoder: any Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(self.id, forKey: .id)
        try c.encode(self.revision, forKey: .revision)
        try c.encode(self.name, forKey: .name)
        try c.encode(self.command, forKey: .command)
        try c.encode(self.args, forKey: .args)
        try c.encode(self.envNames, forKey: .envNames)
        try c.encode(self.enabled, forKey: .enabled)
        try c.encode(self.tools, forKey: .tools)
    }
}

public struct LocalTool: Codable, Hashable, Sendable {
    public var name: String
    public var description: String
    public var inputSchema: [String: JSONValue]
    public var destructive: Bool
    public var confirm: Bool

    public init(name: String, description: String, inputSchema: [String: JSONValue], destructive: Bool, confirm: Bool) {
        self.name = name
        self.description = description
        self.inputSchema = inputSchema
        self.destructive = destructive
        self.confirm = confirm
    }

    private enum CodingKeys: String, CodingKey {
        case name
        case description
        case inputSchema
        case destructive
        case confirm
    }

    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        self.name = try c.decode(String.self, forKey: .name)
        self.description = try c.decode(String.self, forKey: .description)
        self.inputSchema = try c.decode([String: JSONValue].self, forKey: .inputSchema)
        self.destructive = try c.decode(Bool.self, forKey: .destructive)
        self.confirm = try c.decode(Bool.self, forKey: .confirm)
    }

    public func encode(to encoder: any Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(self.name, forKey: .name)
        try c.encode(self.description, forKey: .description)
        try c.encode(self.inputSchema, forKey: .inputSchema)
        try c.encode(self.destructive, forKey: .destructive)
        try c.encode(self.confirm, forKey: .confirm)
    }
}

/// 按 `type` 字段区分。不认识的类型会落到 unrecognized，不会解码失败。
public enum McpAuth: Codable, Hashable, Sendable {
    case none(McpAuthNone)
    case oauth(McpAuthOauth)
    case bearer(McpAuthBearer)
    case headers(McpAuthHeaders)
    case unrecognized(type: String)

    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: DiscriminatorKey.self)
        let type = try c.decode(String.self, forKey: DiscriminatorKey("type"))
        switch type {
        case "none": self = .none(try McpAuthNone(from: decoder))
        case "oauth": self = .oauth(try McpAuthOauth(from: decoder))
        case "bearer": self = .bearer(try McpAuthBearer(from: decoder))
        case "headers": self = .headers(try McpAuthHeaders(from: decoder))
        default: self = .unrecognized(type: type)
        }
    }

    public func encode(to encoder: any Encoder) throws {
        switch self {
        case .none(let value): try value.encode(to: encoder)
        case .oauth(let value): try value.encode(to: encoder)
        case .bearer(let value): try value.encode(to: encoder)
        case .headers(let value): try value.encode(to: encoder)
        case .unrecognized(let type):
            var c = encoder.container(keyedBy: DiscriminatorKey.self)
            try c.encode(type, forKey: DiscriminatorKey("type"))
        }
    }
}

public struct McpAuthBearer: Codable, Hashable, Sendable {
    public var token: String

    public init(token: String) {
        self.token = token
    }

    private enum CodingKeys: String, CodingKey {
        case token
    }

    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        self.token = try c.decode(String.self, forKey: .token)
    }

    public func encode(to encoder: any Encoder) throws {
        var tag = encoder.container(keyedBy: DiscriminatorKey.self)
        try tag.encode("bearer", forKey: DiscriminatorKey("type"))
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(self.token, forKey: .token)
    }
}

public struct McpAuthHeaders: Codable, Hashable, Sendable {
    public var headers: [McpAuthHeadersHeaders]

    public init(headers: [McpAuthHeadersHeaders]) {
        self.headers = headers
    }

    private enum CodingKeys: String, CodingKey {
        case headers
    }

    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        self.headers = try c.decode([McpAuthHeadersHeaders].self, forKey: .headers)
    }

    public func encode(to encoder: any Encoder) throws {
        var tag = encoder.container(keyedBy: DiscriminatorKey.self)
        try tag.encode("headers", forKey: DiscriminatorKey("type"))
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(self.headers, forKey: .headers)
    }
}

public struct McpAuthHeadersHeaders: Codable, Hashable, Sendable {
    public var name: String
    public var value: String

    public init(name: String, value: String) {
        self.name = name
        self.value = value
    }

    private enum CodingKeys: String, CodingKey {
        case name
        case value
    }

    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        self.name = try c.decode(String.self, forKey: .name)
        self.value = try c.decode(String.self, forKey: .value)
    }

    public func encode(to encoder: any Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(self.name, forKey: .name)
        try c.encode(self.value, forKey: .value)
    }
}

public struct McpAuthNone: Codable, Hashable, Sendable {

    public init() {
    }

    public init(from decoder: any Decoder) throws {}

    public func encode(to encoder: any Encoder) throws {
        var tag = encoder.container(keyedBy: DiscriminatorKey.self)
        try tag.encode("none", forKey: DiscriminatorKey("type"))
    }
}

public struct McpAuthOauth: Codable, Hashable, Sendable {
    public var clientId: String?
    public var clientSecret: String?
    public var issuer: String?

    public init(clientId: String? = nil, clientSecret: String? = nil, issuer: String? = nil) {
        self.clientId = clientId
        self.clientSecret = clientSecret
        self.issuer = issuer
    }

    private enum CodingKeys: String, CodingKey {
        case clientId
        case clientSecret
        case issuer
    }

    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        self.clientId = try c.decodeIfPresent(String.self, forKey: .clientId)
        self.clientSecret = try c.decodeIfPresent(String.self, forKey: .clientSecret)
        self.issuer = try c.decodeIfPresent(String.self, forKey: .issuer)
    }

    public func encode(to encoder: any Encoder) throws {
        var tag = encoder.container(keyedBy: DiscriminatorKey.self)
        try tag.encode("oauth", forKey: DiscriminatorKey("type"))
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encodeIfPresent(self.clientId, forKey: .clientId)
        try c.encodeIfPresent(self.clientSecret, forKey: .clientSecret)
        try c.encodeIfPresent(self.issuer, forKey: .issuer)
    }
}

public struct McpListResponse: Codable, Hashable, Sendable {
    public var connections: [McpView]

    public init(connections: [McpView]) {
        self.connections = connections
    }

    private enum CodingKeys: String, CodingKey {
        case connections
    }

    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        self.connections = try c.decode([McpView].self, forKey: .connections)
    }

    public func encode(to encoder: any Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(self.connections, forKey: .connections)
    }
}

public struct McpOAuthStartResponse: Codable, Hashable, Sendable {
    public var authorizationUrl: String

    public init(authorizationUrl: String) {
        self.authorizationUrl = authorizationUrl
    }

    private enum CodingKeys: String, CodingKey {
        case authorizationUrl
    }

    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        self.authorizationUrl = try c.decode(String.self, forKey: .authorizationUrl)
    }

    public func encode(to encoder: any Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(self.authorizationUrl, forKey: .authorizationUrl)
    }
}

public struct McpToolView: Codable, Hashable, Sendable {
    public var name: String
    public var description: String

    public init(name: String, description: String) {
        self.name = name
        self.description = description
    }

    private enum CodingKeys: String, CodingKey {
        case name
        case description
    }

    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        self.name = try c.decode(String.self, forKey: .name)
        self.description = try c.decode(String.self, forKey: .description)
    }

    public func encode(to encoder: any Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(self.name, forKey: .name)
        try c.encode(self.description, forKey: .description)
    }
}

public struct McpView: Codable, Hashable, Sendable {
    public var name: String
    public var url: String
    public var transport: CreateMcpRequestTransport
    public var enabled: Bool
    public var id: String
    public var agentIds: [String]
    public var authType: McpViewAuthType
    public var credentialHint: String
    public var oauth: McpViewOauth?
    public var status: McpViewStatus
    public var tools: [McpToolView]
    public var error: String?
    public var checkedAt: Int?
    public var version: Int

    public init(name: String, url: String, transport: CreateMcpRequestTransport, enabled: Bool, id: String, agentIds: [String], authType: McpViewAuthType, credentialHint: String, oauth: McpViewOauth? = nil, status: McpViewStatus, tools: [McpToolView], error: String? = nil, checkedAt: Int? = nil, version: Int) {
        self.name = name
        self.url = url
        self.transport = transport
        self.enabled = enabled
        self.id = id
        self.agentIds = agentIds
        self.authType = authType
        self.credentialHint = credentialHint
        self.oauth = oauth
        self.status = status
        self.tools = tools
        self.error = error
        self.checkedAt = checkedAt
        self.version = version
    }

    private enum CodingKeys: String, CodingKey {
        case name
        case url
        case transport
        case enabled
        case id
        case agentIds
        case authType
        case credentialHint
        case oauth
        case status
        case tools
        case error
        case checkedAt
        case version
    }

    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        self.name = try c.decode(String.self, forKey: .name)
        self.url = try c.decode(String.self, forKey: .url)
        self.transport = try c.decode(CreateMcpRequestTransport.self, forKey: .transport)
        self.enabled = try c.decode(Bool.self, forKey: .enabled)
        self.id = try c.decode(String.self, forKey: .id)
        self.agentIds = try c.decode([String].self, forKey: .agentIds)
        self.authType = try c.decode(McpViewAuthType.self, forKey: .authType)
        self.credentialHint = try c.decode(String.self, forKey: .credentialHint)
        self.oauth = try c.decodeIfPresent(McpViewOauth.self, forKey: .oauth)
        self.status = try c.decode(McpViewStatus.self, forKey: .status)
        self.tools = try c.decode([McpToolView].self, forKey: .tools)
        self.error = try c.decodeIfPresent(String.self, forKey: .error)
        self.checkedAt = try c.decodeIfPresent(Int.self, forKey: .checkedAt)
        self.version = try c.decode(Int.self, forKey: .version)
    }

    public func encode(to encoder: any Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(self.name, forKey: .name)
        try c.encode(self.url, forKey: .url)
        try c.encode(self.transport, forKey: .transport)
        try c.encode(self.enabled, forKey: .enabled)
        try c.encode(self.id, forKey: .id)
        try c.encode(self.agentIds, forKey: .agentIds)
        try c.encode(self.authType, forKey: .authType)
        try c.encode(self.credentialHint, forKey: .credentialHint)
        try c.encodeIfPresent(self.oauth, forKey: .oauth)
        try c.encode(self.status, forKey: .status)
        try c.encode(self.tools, forKey: .tools)
        try c.encode(self.error, forKey: .error)
        try c.encode(self.checkedAt, forKey: .checkedAt)
        try c.encode(self.version, forKey: .version)
    }
}

/// 不认识的值（服务端更新了）会落到 unrecognized，不会解码失败。
public enum McpViewAuthType: Codable, Hashable, Sendable, CaseIterable, RawRepresentable {
    case none
    case bearer
    case headers
    case oauth
    case unrecognized(String)

    public static let allCases: [McpViewAuthType] = [.none, .bearer, .headers, .oauth]

    public init(rawValue: String) {
        switch rawValue {
        case "none": self = .none
        case "bearer": self = .bearer
        case "headers": self = .headers
        case "oauth": self = .oauth
        default: self = .unrecognized(rawValue)
        }
    }

    public var rawValue: String {
        switch self {
        case .none: "none"
        case .bearer: "bearer"
        case .headers: "headers"
        case .oauth: "oauth"
        case .unrecognized(let raw): raw
        }
    }

    public init(from decoder: any Decoder) throws {
        self.init(rawValue: try decoder.singleValueContainer().decode(String.self))
    }

    public func encode(to encoder: any Encoder) throws {
        var c = encoder.singleValueContainer()
        try c.encode(rawValue)
    }
}

public struct McpViewOauth: Codable, Hashable, Sendable {
    public var status: McpViewOauthStatus
    public var expiresAt: Int?

    public init(status: McpViewOauthStatus, expiresAt: Int? = nil) {
        self.status = status
        self.expiresAt = expiresAt
    }

    private enum CodingKeys: String, CodingKey {
        case status
        case expiresAt
    }

    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        self.status = try c.decode(McpViewOauthStatus.self, forKey: .status)
        self.expiresAt = try c.decodeIfPresent(Int.self, forKey: .expiresAt)
    }

    public func encode(to encoder: any Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(self.status, forKey: .status)
        try c.encode(self.expiresAt, forKey: .expiresAt)
    }
}

/// 不认识的值（服务端更新了）会落到 unrecognized，不会解码失败。
public enum McpViewOauthStatus: Codable, Hashable, Sendable, CaseIterable, RawRepresentable {
    case unauthorized
    case authorized
    case reauthorize
    case unrecognized(String)

    public static let allCases: [McpViewOauthStatus] = [.unauthorized, .authorized, .reauthorize]

    public init(rawValue: String) {
        switch rawValue {
        case "unauthorized": self = .unauthorized
        case "authorized": self = .authorized
        case "reauthorize": self = .reauthorize
        default: self = .unrecognized(rawValue)
        }
    }

    public var rawValue: String {
        switch self {
        case .unauthorized: "unauthorized"
        case .authorized: "authorized"
        case .reauthorize: "reauthorize"
        case .unrecognized(let raw): raw
        }
    }

    public init(from decoder: any Decoder) throws {
        self.init(rawValue: try decoder.singleValueContainer().decode(String.self))
    }

    public func encode(to encoder: any Encoder) throws {
        var c = encoder.singleValueContainer()
        try c.encode(rawValue)
    }
}

/// 不认识的值（服务端更新了）会落到 unrecognized，不会解码失败。
public enum McpViewStatus: Codable, Hashable, Sendable, CaseIterable, RawRepresentable {
    case untested
    case ready
    case failed
    case unrecognized(String)

    public static let allCases: [McpViewStatus] = [.untested, .ready, .failed]

    public init(rawValue: String) {
        switch rawValue {
        case "untested": self = .untested
        case "ready": self = .ready
        case "failed": self = .failed
        default: self = .unrecognized(rawValue)
        }
    }

    public var rawValue: String {
        switch self {
        case .untested: "untested"
        case .ready: "ready"
        case .failed: "failed"
        case .unrecognized(let raw): raw
        }
    }

    public init(from decoder: any Decoder) throws {
        self.init(rawValue: try decoder.singleValueContainer().decode(String.self))
    }

    public func encode(to encoder: any Encoder) throws {
        var c = encoder.singleValueContainer()
        try c.encode(rawValue)
    }
}

public struct MemoryListQuery: Codable, Hashable, Sendable {
    public var before: Int?

    public init(before: Int? = nil) {
        self.before = before
    }

    private enum CodingKeys: String, CodingKey {
        case before
    }

    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        self.before = try c.decodeIfPresent(Int.self, forKey: .before)
    }

    public func encode(to encoder: any Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encodeIfPresent(self.before, forKey: .before)
    }
}

public struct MemoryListResponse: Codable, Hashable, Sendable {
    public var memories: [MemoryView]
    public var nextCursor: Int?

    public init(memories: [MemoryView], nextCursor: Int? = nil) {
        self.memories = memories
        self.nextCursor = nextCursor
    }

    private enum CodingKeys: String, CodingKey {
        case memories
        case nextCursor
    }

    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        self.memories = try c.decode([MemoryView].self, forKey: .memories)
        self.nextCursor = try c.decodeIfPresent(Int.self, forKey: .nextCursor)
    }

    public func encode(to encoder: any Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(self.memories, forKey: .memories)
        try c.encode(self.nextCursor, forKey: .nextCursor)
    }
}

public struct MemoryView: Codable, Hashable, Sendable {
    public var id: String
    public var content: String
    public var tags: [String]
    public var sourceSession: String
    public var sourceSeq: Int
    public var createdAt: Int

    public init(id: String, content: String, tags: [String], sourceSession: String, sourceSeq: Int, createdAt: Int) {
        self.id = id
        self.content = content
        self.tags = tags
        self.sourceSession = sourceSession
        self.sourceSeq = sourceSeq
        self.createdAt = createdAt
    }

    private enum CodingKeys: String, CodingKey {
        case id
        case content
        case tags
        case sourceSession
        case sourceSeq
        case createdAt
    }

    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        self.id = try c.decode(String.self, forKey: .id)
        self.content = try c.decode(String.self, forKey: .content)
        self.tags = try c.decode([String].self, forKey: .tags)
        self.sourceSession = try c.decode(String.self, forKey: .sourceSession)
        self.sourceSeq = try c.decode(Int.self, forKey: .sourceSeq)
        self.createdAt = try c.decode(Int.self, forKey: .createdAt)
    }

    public func encode(to encoder: any Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(self.id, forKey: .id)
        try c.encode(self.content, forKey: .content)
        try c.encode(self.tags, forKey: .tags)
        try c.encode(self.sourceSession, forKey: .sourceSession)
        try c.encode(self.sourceSeq, forKey: .sourceSeq)
        try c.encode(self.createdAt, forKey: .createdAt)
    }
}

public struct MeResponse: Codable, Hashable, Sendable {
    public var user: MeResponseUser
    public var onboarding: OnboardingState

    public init(user: MeResponseUser, onboarding: OnboardingState) {
        self.user = user
        self.onboarding = onboarding
    }

    private enum CodingKeys: String, CodingKey {
        case user
        case onboarding
    }

    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        self.user = try c.decode(MeResponseUser.self, forKey: .user)
        self.onboarding = try c.decode(OnboardingState.self, forKey: .onboarding)
    }

    public func encode(to encoder: any Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(self.user, forKey: .user)
        try c.encode(self.onboarding, forKey: .onboarding)
    }
}

public struct MeResponseUser: Codable, Hashable, Sendable {
    public var id: String
    public var email: String
    public var name: String

    public init(id: String, email: String, name: String) {
        self.id = id
        self.email = email
        self.name = name
    }

    private enum CodingKeys: String, CodingKey {
        case id
        case email
        case name
    }

    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        self.id = try c.decode(String.self, forKey: .id)
        self.email = try c.decode(String.self, forKey: .email)
        self.name = try c.decode(String.self, forKey: .name)
    }

    public func encode(to encoder: any Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(self.id, forKey: .id)
        try c.encode(self.email, forKey: .email)
        try c.encode(self.name, forKey: .name)
    }
}

/// 按 `type` 字段区分。不认识的类型会落到 unrecognized，不会解码失败。
public enum MessagePart: Codable, Hashable, Sendable {
    case text(TextPart)
    case reasoning(ReasoningPart)
    case tool(ToolPart)
    case task(TaskPart)
    case unrecognized(type: String)

    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: DiscriminatorKey.self)
        let type = try c.decode(String.self, forKey: DiscriminatorKey("type"))
        switch type {
        case "text": self = .text(try TextPart(from: decoder))
        case "reasoning": self = .reasoning(try ReasoningPart(from: decoder))
        case "tool": self = .tool(try ToolPart(from: decoder))
        case "task": self = .task(try TaskPart(from: decoder))
        default: self = .unrecognized(type: type)
        }
    }

    public func encode(to encoder: any Encoder) throws {
        switch self {
        case .text(let value): try value.encode(to: encoder)
        case .reasoning(let value): try value.encode(to: encoder)
        case .tool(let value): try value.encode(to: encoder)
        case .task(let value): try value.encode(to: encoder)
        case .unrecognized(let type):
            var c = encoder.container(keyedBy: DiscriminatorKey.self)
            try c.encode(type, forKey: DiscriminatorKey("type"))
        }
    }
}

public struct MessagePreview: Codable, Hashable, Sendable {
    public var role: MessagePreviewRole
    public var text: String
    public var at: Int

    public init(role: MessagePreviewRole, text: String, at: Int) {
        self.role = role
        self.text = text
        self.at = at
    }

    private enum CodingKeys: String, CodingKey {
        case role
        case text
        case at
    }

    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        self.role = try c.decode(MessagePreviewRole.self, forKey: .role)
        self.text = try c.decode(String.self, forKey: .text)
        self.at = try c.decode(Int.self, forKey: .at)
    }

    public func encode(to encoder: any Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(self.role, forKey: .role)
        try c.encode(self.text, forKey: .text)
        try c.encode(self.at, forKey: .at)
    }
}

/// 不认识的值（服务端更新了）会落到 unrecognized，不会解码失败。
public enum MessagePreviewRole: Codable, Hashable, Sendable, CaseIterable, RawRepresentable {
    case user
    case assistant
    case event
    case unrecognized(String)

    public static let allCases: [MessagePreviewRole] = [.user, .assistant, .event]

    public init(rawValue: String) {
        switch rawValue {
        case "user": self = .user
        case "assistant": self = .assistant
        case "event": self = .event
        default: self = .unrecognized(rawValue)
        }
    }

    public var rawValue: String {
        switch self {
        case .user: "user"
        case .assistant: "assistant"
        case .event: "event"
        case .unrecognized(let raw): raw
        }
    }

    public init(from decoder: any Decoder) throws {
        self.init(rawValue: try decoder.singleValueContainer().decode(String.self))
    }

    public func encode(to encoder: any Encoder) throws {
        var c = encoder.singleValueContainer()
        try c.encode(rawValue)
    }
}

public struct ModelPrice: Codable, Hashable, Sendable {
    public var model: String
    public var currency: Currency
    public var input: Double
    public var output: Double
    public var cacheRead: Double?
    public var cacheWrite: Double?
    public var source: String
    public var checkedAt: String
    public var note: String
    public var longContext: ModelPriceLongContext?

    public init(model: String, currency: Currency, input: Double, output: Double, cacheRead: Double? = nil, cacheWrite: Double? = nil, source: String, checkedAt: String, note: String, longContext: ModelPriceLongContext? = nil) {
        self.model = model
        self.currency = currency
        self.input = input
        self.output = output
        self.cacheRead = cacheRead
        self.cacheWrite = cacheWrite
        self.source = source
        self.checkedAt = checkedAt
        self.note = note
        self.longContext = longContext
    }

    private enum CodingKeys: String, CodingKey {
        case model
        case currency
        case input
        case output
        case cacheRead
        case cacheWrite
        case source
        case checkedAt
        case note
        case longContext
    }

    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        self.model = try c.decode(String.self, forKey: .model)
        self.currency = try c.decode(Currency.self, forKey: .currency)
        self.input = try c.decode(Double.self, forKey: .input)
        self.output = try c.decode(Double.self, forKey: .output)
        self.cacheRead = try c.decodeIfPresent(Double.self, forKey: .cacheRead)
        self.cacheWrite = try c.decodeIfPresent(Double.self, forKey: .cacheWrite)
        self.source = try c.decode(String.self, forKey: .source)
        self.checkedAt = try c.decode(String.self, forKey: .checkedAt)
        self.note = try c.decode(String.self, forKey: .note)
        self.longContext = try c.decodeIfPresent(ModelPriceLongContext.self, forKey: .longContext)
    }

    public func encode(to encoder: any Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(self.model, forKey: .model)
        try c.encode(self.currency, forKey: .currency)
        try c.encode(self.input, forKey: .input)
        try c.encode(self.output, forKey: .output)
        try c.encode(self.cacheRead, forKey: .cacheRead)
        try c.encode(self.cacheWrite, forKey: .cacheWrite)
        try c.encode(self.source, forKey: .source)
        try c.encode(self.checkedAt, forKey: .checkedAt)
        try c.encode(self.note, forKey: .note)
        try c.encodeIfPresent(self.longContext, forKey: .longContext)
    }
}

public struct ModelPriceLongContext: Codable, Hashable, Sendable {
    public var above: Int
    public var input: Double
    public var output: Double
    public var cacheRead: Double?
    public var cacheWrite: Double?

    public init(above: Int, input: Double, output: Double, cacheRead: Double? = nil, cacheWrite: Double? = nil) {
        self.above = above
        self.input = input
        self.output = output
        self.cacheRead = cacheRead
        self.cacheWrite = cacheWrite
    }

    private enum CodingKeys: String, CodingKey {
        case above
        case input
        case output
        case cacheRead
        case cacheWrite
    }

    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        self.above = try c.decode(Int.self, forKey: .above)
        self.input = try c.decode(Double.self, forKey: .input)
        self.output = try c.decode(Double.self, forKey: .output)
        self.cacheRead = try c.decodeIfPresent(Double.self, forKey: .cacheRead)
        self.cacheWrite = try c.decodeIfPresent(Double.self, forKey: .cacheWrite)
    }

    public func encode(to encoder: any Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(self.above, forKey: .above)
        try c.encode(self.input, forKey: .input)
        try c.encode(self.output, forKey: .output)
        try c.encode(self.cacheRead, forKey: .cacheRead)
        try c.encode(self.cacheWrite, forKey: .cacheWrite)
    }
}

public struct ModelRef: Codable, Hashable, Sendable {
    public var providerId: String
    public var model: String

    public init(providerId: String, model: String) {
        self.providerId = providerId
        self.model = model
    }

    private enum CodingKeys: String, CodingKey {
        case providerId
        case model
    }

    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        self.providerId = try c.decode(String.self, forKey: .providerId)
        self.model = try c.decode(String.self, forKey: .model)
    }

    public func encode(to encoder: any Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(self.providerId, forKey: .providerId)
        try c.encode(self.model, forKey: .model)
    }
}

public struct ModelVerification: Codable, Hashable, Sendable {
    public var model: String
    public var checkedAt: Int
    public var text: ModelVerificationText
    public var error: String?

    public init(model: String, checkedAt: Int, text: ModelVerificationText, error: String? = nil) {
        self.model = model
        self.checkedAt = checkedAt
        self.text = text
        self.error = error
    }

    private enum CodingKeys: String, CodingKey {
        case model
        case checkedAt
        case text
        case error
    }

    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        self.model = try c.decode(String.self, forKey: .model)
        self.checkedAt = try c.decode(Int.self, forKey: .checkedAt)
        self.text = try c.decode(ModelVerificationText.self, forKey: .text)
        self.error = try c.decodeIfPresent(String.self, forKey: .error)
    }

    public func encode(to encoder: any Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(self.model, forKey: .model)
        try c.encode(self.checkedAt, forKey: .checkedAt)
        try c.encode(self.text, forKey: .text)
        try c.encodeIfPresent(self.error, forKey: .error)
    }
}

/// 不认识的值（服务端更新了）会落到 unrecognized，不会解码失败。
public enum ModelVerificationText: Codable, Hashable, Sendable, CaseIterable, RawRepresentable {
    case passed
    case failed
    case unrecognized(String)

    public static let allCases: [ModelVerificationText] = [.passed, .failed]

    public init(rawValue: String) {
        switch rawValue {
        case "passed": self = .passed
        case "failed": self = .failed
        default: self = .unrecognized(rawValue)
        }
    }

    public var rawValue: String {
        switch self {
        case .passed: "passed"
        case .failed: "failed"
        case .unrecognized(let raw): raw
        }
    }

    public init(from decoder: any Decoder) throws {
        self.init(rawValue: try decoder.singleValueContainer().decode(String.self))
    }

    public func encode(to encoder: any Encoder) throws {
        var c = encoder.singleValueContainer()
        try c.encode(rawValue)
    }
}

public struct OnboardingState: Codable, Hashable, Sendable {
    public var hasProvider: Bool
    public var hasProfile: Bool
    public var primaryAgentId: String?

    public init(hasProvider: Bool, hasProfile: Bool, primaryAgentId: String? = nil) {
        self.hasProvider = hasProvider
        self.hasProfile = hasProfile
        self.primaryAgentId = primaryAgentId
    }

    private enum CodingKeys: String, CodingKey {
        case hasProvider
        case hasProfile
        case primaryAgentId
    }

    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        self.hasProvider = try c.decode(Bool.self, forKey: .hasProvider)
        self.hasProfile = try c.decode(Bool.self, forKey: .hasProfile)
        self.primaryAgentId = try c.decodeIfPresent(String.self, forKey: .primaryAgentId)
    }

    public func encode(to encoder: any Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(self.hasProvider, forKey: .hasProvider)
        try c.encode(self.hasProfile, forKey: .hasProfile)
        try c.encode(self.primaryAgentId, forKey: .primaryAgentId)
    }
}

public struct PinAgentRequest: Codable, Hashable, Sendable {
    public var pinned: Bool

    public init(pinned: Bool) {
        self.pinned = pinned
    }

    private enum CodingKeys: String, CodingKey {
        case pinned
    }

    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        self.pinned = try c.decode(Bool.self, forKey: .pinned)
    }

    public func encode(to encoder: any Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(self.pinned, forKey: .pinned)
    }
}

public struct PriceListResponse: Codable, Hashable, Sendable {
    public var prices: [ModelPrice]

    public init(prices: [ModelPrice]) {
        self.prices = prices
    }

    private enum CodingKeys: String, CodingKey {
        case prices
    }

    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        self.prices = try c.decode([ModelPrice].self, forKey: .prices)
    }

    public func encode(to encoder: any Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(self.prices, forKey: .prices)
    }
}

/// 不认识的值（服务端更新了）会落到 unrecognized，不会解码失败。
public enum ProviderErrorCode: Codable, Hashable, Sendable, CaseIterable, RawRepresentable {
    case unauthorized
    case unreachable
    case badResponse
    case badBaseUrl
    case unrecognized(String)

    public static let allCases: [ProviderErrorCode] = [.unauthorized, .unreachable, .badResponse, .badBaseUrl]

    public init(rawValue: String) {
        switch rawValue {
        case "unauthorized": self = .unauthorized
        case "unreachable": self = .unreachable
        case "bad_response": self = .badResponse
        case "bad_base_url": self = .badBaseUrl
        default: self = .unrecognized(rawValue)
        }
    }

    public var rawValue: String {
        switch self {
        case .unauthorized: "unauthorized"
        case .unreachable: "unreachable"
        case .badResponse: "bad_response"
        case .badBaseUrl: "bad_base_url"
        case .unrecognized(let raw): raw
        }
    }

    public init(from decoder: any Decoder) throws {
        self.init(rawValue: try decoder.singleValueContainer().decode(String.self))
    }

    public func encode(to encoder: any Encoder) throws {
        var c = encoder.singleValueContainer()
        try c.encode(rawValue)
    }
}

/// 不认识的值（服务端更新了）会落到 unrecognized，不会解码失败。
public enum ProviderKind: Codable, Hashable, Sendable, CaseIterable, RawRepresentable {
    case deepseek
    case openai
    case anthropic
    case openaiCompatible
    case unrecognized(String)

    public static let allCases: [ProviderKind] = [.deepseek, .openai, .anthropic, .openaiCompatible]

    public init(rawValue: String) {
        switch rawValue {
        case "deepseek": self = .deepseek
        case "openai": self = .openai
        case "anthropic": self = .anthropic
        case "openai_compatible": self = .openaiCompatible
        default: self = .unrecognized(rawValue)
        }
    }

    public var rawValue: String {
        switch self {
        case .deepseek: "deepseek"
        case .openai: "openai"
        case .anthropic: "anthropic"
        case .openaiCompatible: "openai_compatible"
        case .unrecognized(let raw): raw
        }
    }

    public init(from decoder: any Decoder) throws {
        self.init(rawValue: try decoder.singleValueContainer().decode(String.self))
    }

    public func encode(to encoder: any Encoder) throws {
        var c = encoder.singleValueContainer()
        try c.encode(rawValue)
    }
}

public struct ProviderListResponse: Codable, Hashable, Sendable {
    public var providers: [ProviderView]

    public init(providers: [ProviderView]) {
        self.providers = providers
    }

    private enum CodingKeys: String, CodingKey {
        case providers
    }

    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        self.providers = try c.decode([ProviderView].self, forKey: .providers)
    }

    public func encode(to encoder: any Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(self.providers, forKey: .providers)
    }
}

public struct ProviderModel: Codable, Hashable, Sendable {
    public var name: String?
    public var contextWindow: Int?
    public var maxOutputTokens: Int?
    public var inputModalities: [String]?
    public var outputModalities: [String]?
    public var reasoningEfforts: [String]?
    public var defaultEffort: String?
    public var toolCalling: Bool?
    public var reasoning: Bool?
    public var vision: Bool?
    public var jsonOutput: Bool?
    public var id: String
    public var source: ProviderModelSource
    public var sourceUrl: String?
    public var checkedAt: Int
    public var overridden: Bool?

    public init(name: String? = nil, contextWindow: Int? = nil, maxOutputTokens: Int? = nil, inputModalities: [String]? = nil, outputModalities: [String]? = nil, reasoningEfforts: [String]? = nil, defaultEffort: String? = nil, toolCalling: Bool? = nil, reasoning: Bool? = nil, vision: Bool? = nil, jsonOutput: Bool? = nil, id: String, source: ProviderModelSource, sourceUrl: String? = nil, checkedAt: Int, overridden: Bool? = nil) {
        self.name = name
        self.contextWindow = contextWindow
        self.maxOutputTokens = maxOutputTokens
        self.inputModalities = inputModalities
        self.outputModalities = outputModalities
        self.reasoningEfforts = reasoningEfforts
        self.defaultEffort = defaultEffort
        self.toolCalling = toolCalling
        self.reasoning = reasoning
        self.vision = vision
        self.jsonOutput = jsonOutput
        self.id = id
        self.source = source
        self.sourceUrl = sourceUrl
        self.checkedAt = checkedAt
        self.overridden = overridden
    }

    private enum CodingKeys: String, CodingKey {
        case name
        case contextWindow
        case maxOutputTokens
        case inputModalities
        case outputModalities
        case reasoningEfforts
        case defaultEffort
        case toolCalling
        case reasoning
        case vision
        case jsonOutput
        case id
        case source
        case sourceUrl
        case checkedAt
        case overridden
    }

    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        self.name = try c.decodeIfPresent(String.self, forKey: .name)
        self.contextWindow = try c.decodeIfPresent(Int.self, forKey: .contextWindow)
        self.maxOutputTokens = try c.decodeIfPresent(Int.self, forKey: .maxOutputTokens)
        self.inputModalities = try c.decodeIfPresent([String].self, forKey: .inputModalities)
        self.outputModalities = try c.decodeIfPresent([String].self, forKey: .outputModalities)
        self.reasoningEfforts = try c.decodeIfPresent([String].self, forKey: .reasoningEfforts)
        self.defaultEffort = try c.decodeIfPresent(String.self, forKey: .defaultEffort)
        self.toolCalling = try c.decodeIfPresent(Bool.self, forKey: .toolCalling)
        self.reasoning = try c.decodeIfPresent(Bool.self, forKey: .reasoning)
        self.vision = try c.decodeIfPresent(Bool.self, forKey: .vision)
        self.jsonOutput = try c.decodeIfPresent(Bool.self, forKey: .jsonOutput)
        self.id = try c.decode(String.self, forKey: .id)
        self.source = try c.decode(ProviderModelSource.self, forKey: .source)
        self.sourceUrl = try c.decodeIfPresent(String.self, forKey: .sourceUrl)
        self.checkedAt = try c.decode(Int.self, forKey: .checkedAt)
        self.overridden = try c.decodeIfPresent(Bool.self, forKey: .overridden)
    }

    public func encode(to encoder: any Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encodeIfPresent(self.name, forKey: .name)
        try c.encodeIfPresent(self.contextWindow, forKey: .contextWindow)
        try c.encodeIfPresent(self.maxOutputTokens, forKey: .maxOutputTokens)
        try c.encodeIfPresent(self.inputModalities, forKey: .inputModalities)
        try c.encodeIfPresent(self.outputModalities, forKey: .outputModalities)
        try c.encodeIfPresent(self.reasoningEfforts, forKey: .reasoningEfforts)
        try c.encodeIfPresent(self.defaultEffort, forKey: .defaultEffort)
        try c.encodeIfPresent(self.toolCalling, forKey: .toolCalling)
        try c.encodeIfPresent(self.reasoning, forKey: .reasoning)
        try c.encodeIfPresent(self.vision, forKey: .vision)
        try c.encodeIfPresent(self.jsonOutput, forKey: .jsonOutput)
        try c.encode(self.id, forKey: .id)
        try c.encode(self.source, forKey: .source)
        try c.encodeIfPresent(self.sourceUrl, forKey: .sourceUrl)
        try c.encode(self.checkedAt, forKey: .checkedAt)
        try c.encodeIfPresent(self.overridden, forKey: .overridden)
    }
}

public struct ProviderModelFields: Codable, Hashable, Sendable {
    public var name: String?
    public var contextWindow: Int?
    public var maxOutputTokens: Int?
    public var inputModalities: [String]?
    public var outputModalities: [String]?
    public var reasoningEfforts: [String]?
    public var defaultEffort: String?
    public var toolCalling: Bool?
    public var reasoning: Bool?
    public var vision: Bool?
    public var jsonOutput: Bool?

    public init(name: String? = nil, contextWindow: Int? = nil, maxOutputTokens: Int? = nil, inputModalities: [String]? = nil, outputModalities: [String]? = nil, reasoningEfforts: [String]? = nil, defaultEffort: String? = nil, toolCalling: Bool? = nil, reasoning: Bool? = nil, vision: Bool? = nil, jsonOutput: Bool? = nil) {
        self.name = name
        self.contextWindow = contextWindow
        self.maxOutputTokens = maxOutputTokens
        self.inputModalities = inputModalities
        self.outputModalities = outputModalities
        self.reasoningEfforts = reasoningEfforts
        self.defaultEffort = defaultEffort
        self.toolCalling = toolCalling
        self.reasoning = reasoning
        self.vision = vision
        self.jsonOutput = jsonOutput
    }

    private enum CodingKeys: String, CodingKey {
        case name
        case contextWindow
        case maxOutputTokens
        case inputModalities
        case outputModalities
        case reasoningEfforts
        case defaultEffort
        case toolCalling
        case reasoning
        case vision
        case jsonOutput
    }

    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        self.name = try c.decodeIfPresent(String.self, forKey: .name)
        self.contextWindow = try c.decodeIfPresent(Int.self, forKey: .contextWindow)
        self.maxOutputTokens = try c.decodeIfPresent(Int.self, forKey: .maxOutputTokens)
        self.inputModalities = try c.decodeIfPresent([String].self, forKey: .inputModalities)
        self.outputModalities = try c.decodeIfPresent([String].self, forKey: .outputModalities)
        self.reasoningEfforts = try c.decodeIfPresent([String].self, forKey: .reasoningEfforts)
        self.defaultEffort = try c.decodeIfPresent(String.self, forKey: .defaultEffort)
        self.toolCalling = try c.decodeIfPresent(Bool.self, forKey: .toolCalling)
        self.reasoning = try c.decodeIfPresent(Bool.self, forKey: .reasoning)
        self.vision = try c.decodeIfPresent(Bool.self, forKey: .vision)
        self.jsonOutput = try c.decodeIfPresent(Bool.self, forKey: .jsonOutput)
    }

    public func encode(to encoder: any Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encodeIfPresent(self.name, forKey: .name)
        try c.encodeIfPresent(self.contextWindow, forKey: .contextWindow)
        try c.encodeIfPresent(self.maxOutputTokens, forKey: .maxOutputTokens)
        try c.encodeIfPresent(self.inputModalities, forKey: .inputModalities)
        try c.encodeIfPresent(self.outputModalities, forKey: .outputModalities)
        try c.encodeIfPresent(self.reasoningEfforts, forKey: .reasoningEfforts)
        try c.encodeIfPresent(self.defaultEffort, forKey: .defaultEffort)
        try c.encodeIfPresent(self.toolCalling, forKey: .toolCalling)
        try c.encodeIfPresent(self.reasoning, forKey: .reasoning)
        try c.encodeIfPresent(self.vision, forKey: .vision)
        try c.encodeIfPresent(self.jsonOutput, forKey: .jsonOutput)
    }
}

/// 不认识的值（服务端更新了）会落到 unrecognized，不会解码失败。
public enum ProviderModelSource: Codable, Hashable, Sendable, CaseIterable, RawRepresentable {
    case provider
    case manual
    case official
    case unrecognized(String)

    public static let allCases: [ProviderModelSource] = [.provider, .manual, .official]

    public init(rawValue: String) {
        switch rawValue {
        case "provider": self = .provider
        case "manual": self = .manual
        case "official": self = .official
        default: self = .unrecognized(rawValue)
        }
    }

    public var rawValue: String {
        switch self {
        case .provider: "provider"
        case .manual: "manual"
        case .official: "official"
        case .unrecognized(let raw): raw
        }
    }

    public init(from decoder: any Decoder) throws {
        self.init(rawValue: try decoder.singleValueContainer().decode(String.self))
    }

    public func encode(to encoder: any Encoder) throws {
        var c = encoder.singleValueContainer()
        try c.encode(rawValue)
    }
}

/// 不认识的值（服务端更新了）会落到 unrecognized，不会解码失败。
public enum ProviderStatus: Codable, Hashable, Sendable, CaseIterable, RawRepresentable {
    case ok
    case failed
    case unknown
    case unrecognized(String)

    public static let allCases: [ProviderStatus] = [.ok, .failed, .unknown]

    public init(rawValue: String) {
        switch rawValue {
        case "ok": self = .ok
        case "failed": self = .failed
        case "unknown": self = .unknown
        default: self = .unrecognized(rawValue)
        }
    }

    public var rawValue: String {
        switch self {
        case .ok: "ok"
        case .failed: "failed"
        case .unknown: "unknown"
        case .unrecognized(let raw): raw
        }
    }

    public init(from decoder: any Decoder) throws {
        self.init(rawValue: try decoder.singleValueContainer().decode(String.self))
    }

    public func encode(to encoder: any Encoder) throws {
        var c = encoder.singleValueContainer()
        try c.encode(rawValue)
    }
}

public struct ProviderView: Codable, Hashable, Sendable {
    public var id: String
    public var kind: ProviderKind
    public var name: String
    public var baseUrl: String?
    public var keyHint: String
    public var models: [String]
    public var modelDetails: [ProviderModel]?
    public var modelChecks: [ModelVerification]?
    public var defaultModel: String?
    public var agentCount: Int?
    public var isDefault: Bool
    public var status: ProviderStatus
    public var lastError: ProviderErrorCode?
    public var createdAt: Int

    public init(id: String, kind: ProviderKind, name: String, baseUrl: String? = nil, keyHint: String, models: [String], modelDetails: [ProviderModel]? = nil, modelChecks: [ModelVerification]? = nil, defaultModel: String? = nil, agentCount: Int? = nil, isDefault: Bool, status: ProviderStatus, lastError: ProviderErrorCode? = nil, createdAt: Int) {
        self.id = id
        self.kind = kind
        self.name = name
        self.baseUrl = baseUrl
        self.keyHint = keyHint
        self.models = models
        self.modelDetails = modelDetails
        self.modelChecks = modelChecks
        self.defaultModel = defaultModel
        self.agentCount = agentCount
        self.isDefault = isDefault
        self.status = status
        self.lastError = lastError
        self.createdAt = createdAt
    }

    private enum CodingKeys: String, CodingKey {
        case id
        case kind
        case name
        case baseUrl
        case keyHint
        case models
        case modelDetails
        case modelChecks
        case defaultModel
        case agentCount
        case isDefault
        case status
        case lastError
        case createdAt
    }

    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        self.id = try c.decode(String.self, forKey: .id)
        self.kind = try c.decode(ProviderKind.self, forKey: .kind)
        self.name = try c.decode(String.self, forKey: .name)
        self.baseUrl = try c.decodeIfPresent(String.self, forKey: .baseUrl)
        self.keyHint = try c.decode(String.self, forKey: .keyHint)
        self.models = try c.decode([String].self, forKey: .models)
        self.modelDetails = try c.decodeIfPresent([ProviderModel].self, forKey: .modelDetails)
        self.modelChecks = try c.decodeIfPresent([ModelVerification].self, forKey: .modelChecks)
        self.defaultModel = try c.decodeIfPresent(String.self, forKey: .defaultModel)
        self.agentCount = try c.decodeIfPresent(Int.self, forKey: .agentCount)
        self.isDefault = try c.decode(Bool.self, forKey: .isDefault)
        self.status = try c.decode(ProviderStatus.self, forKey: .status)
        self.lastError = try c.decodeIfPresent(ProviderErrorCode.self, forKey: .lastError)
        self.createdAt = try c.decode(Int.self, forKey: .createdAt)
    }

    public func encode(to encoder: any Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(self.id, forKey: .id)
        try c.encode(self.kind, forKey: .kind)
        try c.encode(self.name, forKey: .name)
        try c.encode(self.baseUrl, forKey: .baseUrl)
        try c.encode(self.keyHint, forKey: .keyHint)
        try c.encode(self.models, forKey: .models)
        try c.encodeIfPresent(self.modelDetails, forKey: .modelDetails)
        try c.encodeIfPresent(self.modelChecks, forKey: .modelChecks)
        try c.encode(self.defaultModel, forKey: .defaultModel)
        try c.encodeIfPresent(self.agentCount, forKey: .agentCount)
        try c.encode(self.isDefault, forKey: .isDefault)
        try c.encode(self.status, forKey: .status)
        try c.encode(self.lastError, forKey: .lastError)
        try c.encode(self.createdAt, forKey: .createdAt)
    }
}

public struct ReasoningPart: Codable, Hashable, Sendable {
    public var text: String

    public init(text: String) {
        self.text = text
    }

    private enum CodingKeys: String, CodingKey {
        case text
    }

    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        self.text = try c.decode(String.self, forKey: .text)
    }

    public func encode(to encoder: any Encoder) throws {
        var tag = encoder.container(keyedBy: DiscriminatorKey.self)
        try tag.encode("reasoning", forKey: DiscriminatorKey("type"))
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(self.text, forKey: .text)
    }
}

public struct SaveModelPrice: Codable, Hashable, Sendable {
    public var model: String
    public var currency: Currency
    public var input: Double
    public var output: Double
    public var cacheRead: Double?
    public var cacheWrite: Double?

    public init(model: String, currency: Currency, input: Double, output: Double, cacheRead: Double? = nil, cacheWrite: Double? = nil) {
        self.model = model
        self.currency = currency
        self.input = input
        self.output = output
        self.cacheRead = cacheRead
        self.cacheWrite = cacheWrite
    }

    private enum CodingKeys: String, CodingKey {
        case model
        case currency
        case input
        case output
        case cacheRead
        case cacheWrite
    }

    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        self.model = try c.decode(String.self, forKey: .model)
        self.currency = try c.decode(Currency.self, forKey: .currency)
        self.input = try c.decode(Double.self, forKey: .input)
        self.output = try c.decode(Double.self, forKey: .output)
        self.cacheRead = try c.decodeIfPresent(Double.self, forKey: .cacheRead)
        self.cacheWrite = try c.decodeIfPresent(Double.self, forKey: .cacheWrite)
    }

    public func encode(to encoder: any Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(self.model, forKey: .model)
        try c.encode(self.currency, forKey: .currency)
        try c.encode(self.input, forKey: .input)
        try c.encode(self.output, forKey: .output)
        try c.encode(self.cacheRead, forKey: .cacheRead)
        try c.encode(self.cacheWrite, forKey: .cacheWrite)
    }
}

public struct SaveProviderModel: Codable, Hashable, Sendable {
    public var name: String?
    public var contextWindow: Int?
    public var maxOutputTokens: Int?
    public var inputModalities: [String]?
    public var outputModalities: [String]?
    public var reasoningEfforts: [String]?
    public var defaultEffort: String?
    public var toolCalling: Bool?
    public var reasoning: Bool?
    public var vision: Bool?
    public var jsonOutput: Bool?
    public var id: String

    public init(name: String? = nil, contextWindow: Int? = nil, maxOutputTokens: Int? = nil, inputModalities: [String]? = nil, outputModalities: [String]? = nil, reasoningEfforts: [String]? = nil, defaultEffort: String? = nil, toolCalling: Bool? = nil, reasoning: Bool? = nil, vision: Bool? = nil, jsonOutput: Bool? = nil, id: String) {
        self.name = name
        self.contextWindow = contextWindow
        self.maxOutputTokens = maxOutputTokens
        self.inputModalities = inputModalities
        self.outputModalities = outputModalities
        self.reasoningEfforts = reasoningEfforts
        self.defaultEffort = defaultEffort
        self.toolCalling = toolCalling
        self.reasoning = reasoning
        self.vision = vision
        self.jsonOutput = jsonOutput
        self.id = id
    }

    private enum CodingKeys: String, CodingKey {
        case name
        case contextWindow
        case maxOutputTokens
        case inputModalities
        case outputModalities
        case reasoningEfforts
        case defaultEffort
        case toolCalling
        case reasoning
        case vision
        case jsonOutput
        case id
    }

    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        self.name = try c.decodeIfPresent(String.self, forKey: .name)
        self.contextWindow = try c.decodeIfPresent(Int.self, forKey: .contextWindow)
        self.maxOutputTokens = try c.decodeIfPresent(Int.self, forKey: .maxOutputTokens)
        self.inputModalities = try c.decodeIfPresent([String].self, forKey: .inputModalities)
        self.outputModalities = try c.decodeIfPresent([String].self, forKey: .outputModalities)
        self.reasoningEfforts = try c.decodeIfPresent([String].self, forKey: .reasoningEfforts)
        self.defaultEffort = try c.decodeIfPresent(String.self, forKey: .defaultEffort)
        self.toolCalling = try c.decodeIfPresent(Bool.self, forKey: .toolCalling)
        self.reasoning = try c.decodeIfPresent(Bool.self, forKey: .reasoning)
        self.vision = try c.decodeIfPresent(Bool.self, forKey: .vision)
        self.jsonOutput = try c.decodeIfPresent(Bool.self, forKey: .jsonOutput)
        self.id = try c.decode(String.self, forKey: .id)
    }

    public func encode(to encoder: any Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encodeIfPresent(self.name, forKey: .name)
        try c.encodeIfPresent(self.contextWindow, forKey: .contextWindow)
        try c.encodeIfPresent(self.maxOutputTokens, forKey: .maxOutputTokens)
        try c.encodeIfPresent(self.inputModalities, forKey: .inputModalities)
        try c.encodeIfPresent(self.outputModalities, forKey: .outputModalities)
        try c.encodeIfPresent(self.reasoningEfforts, forKey: .reasoningEfforts)
        try c.encodeIfPresent(self.defaultEffort, forKey: .defaultEffort)
        try c.encodeIfPresent(self.toolCalling, forKey: .toolCalling)
        try c.encodeIfPresent(self.reasoning, forKey: .reasoning)
        try c.encodeIfPresent(self.vision, forKey: .vision)
        try c.encodeIfPresent(self.jsonOutput, forKey: .jsonOutput)
        try c.encode(self.id, forKey: .id)
    }
}

public struct SaveSkillRequest: Codable, Hashable, Sendable {
    public var markdown: String

    public init(markdown: String) {
        self.markdown = markdown
    }

    private enum CodingKeys: String, CodingKey {
        case markdown
    }

    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        self.markdown = try c.decode(String.self, forKey: .markdown)
    }

    public func encode(to encoder: any Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(self.markdown, forKey: .markdown)
    }
}

public struct ServerChatDelta: Codable, Hashable, Sendable {
    public var messageId: String
    public var kind: ServerChatDeltaKind
    public var text: String

    public init(messageId: String, kind: ServerChatDeltaKind, text: String) {
        self.messageId = messageId
        self.kind = kind
        self.text = text
    }

    private enum CodingKeys: String, CodingKey {
        case messageId
        case kind
        case text
    }

    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        self.messageId = try c.decode(String.self, forKey: .messageId)
        self.kind = try c.decode(ServerChatDeltaKind.self, forKey: .kind)
        self.text = try c.decode(String.self, forKey: .text)
    }

    public func encode(to encoder: any Encoder) throws {
        var tag = encoder.container(keyedBy: DiscriminatorKey.self)
        try tag.encode("chat.delta", forKey: DiscriminatorKey("type"))
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(self.messageId, forKey: .messageId)
        try c.encode(self.kind, forKey: .kind)
        try c.encode(self.text, forKey: .text)
    }
}

/// 不认识的值（服务端更新了）会落到 unrecognized，不会解码失败。
public enum ServerChatDeltaKind: Codable, Hashable, Sendable, CaseIterable, RawRepresentable {
    case text
    case reasoning
    case unrecognized(String)

    public static let allCases: [ServerChatDeltaKind] = [.text, .reasoning]

    public init(rawValue: String) {
        switch rawValue {
        case "text": self = .text
        case "reasoning": self = .reasoning
        default: self = .unrecognized(rawValue)
        }
    }

    public var rawValue: String {
        switch self {
        case .text: "text"
        case .reasoning: "reasoning"
        case .unrecognized(let raw): raw
        }
    }

    public init(from decoder: any Decoder) throws {
        self.init(rawValue: try decoder.singleValueContainer().decode(String.self))
    }

    public func encode(to encoder: any Encoder) throws {
        var c = encoder.singleValueContainer()
        try c.encode(rawValue)
    }
}

public struct ServerChatDone: Codable, Hashable, Sendable {
    public var messageId: String
    public var status: ServerChatDoneStatus
    public var error: ChatError?
    public var usage: TokenUsage?

    public init(messageId: String, status: ServerChatDoneStatus, error: ChatError? = nil, usage: TokenUsage? = nil) {
        self.messageId = messageId
        self.status = status
        self.error = error
        self.usage = usage
    }

    private enum CodingKeys: String, CodingKey {
        case messageId
        case status
        case error
        case usage
    }

    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        self.messageId = try c.decode(String.self, forKey: .messageId)
        self.status = try c.decode(ServerChatDoneStatus.self, forKey: .status)
        self.error = try c.decodeIfPresent(ChatError.self, forKey: .error)
        self.usage = try c.decodeIfPresent(TokenUsage.self, forKey: .usage)
    }

    public func encode(to encoder: any Encoder) throws {
        var tag = encoder.container(keyedBy: DiscriminatorKey.self)
        try tag.encode("chat.done", forKey: DiscriminatorKey("type"))
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(self.messageId, forKey: .messageId)
        try c.encode(self.status, forKey: .status)
        try c.encode(self.error, forKey: .error)
        try c.encodeIfPresent(self.usage, forKey: .usage)
    }
}

/// 不认识的值（服务端更新了）会落到 unrecognized，不会解码失败。
public enum ServerChatDoneStatus: Codable, Hashable, Sendable, CaseIterable, RawRepresentable {
    case done
    case stopped
    case error
    case unrecognized(String)

    public static let allCases: [ServerChatDoneStatus] = [.done, .stopped, .error]

    public init(rawValue: String) {
        switch rawValue {
        case "done": self = .done
        case "stopped": self = .stopped
        case "error": self = .error
        default: self = .unrecognized(rawValue)
        }
    }

    public var rawValue: String {
        switch self {
        case .done: "done"
        case .stopped: "stopped"
        case .error: "error"
        case .unrecognized(let raw): raw
        }
    }

    public init(from decoder: any Decoder) throws {
        self.init(rawValue: try decoder.singleValueContainer().decode(String.self))
    }

    public func encode(to encoder: any Encoder) throws {
        var c = encoder.singleValueContainer()
        try c.encode(rawValue)
    }
}

public struct ServerChatHistory: Codable, Hashable, Sendable {
    public var messages: [ChatMessage]
    public var sessionId: String?
    public var hasMore: Bool?
    public var error: ChatError?

    public init(messages: [ChatMessage], sessionId: String? = nil, hasMore: Bool? = nil, error: ChatError? = nil) {
        self.messages = messages
        self.sessionId = sessionId
        self.hasMore = hasMore
        self.error = error
    }

    private enum CodingKeys: String, CodingKey {
        case messages
        case sessionId
        case hasMore
        case error
    }

    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        self.messages = try c.decode([ChatMessage].self, forKey: .messages)
        self.sessionId = try c.decodeIfPresent(String.self, forKey: .sessionId)
        self.hasMore = try c.decodeIfPresent(Bool.self, forKey: .hasMore)
        self.error = try c.decodeIfPresent(ChatError.self, forKey: .error)
    }

    public func encode(to encoder: any Encoder) throws {
        var tag = encoder.container(keyedBy: DiscriminatorKey.self)
        try tag.encode("chat.history", forKey: DiscriminatorKey("type"))
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(self.messages, forKey: .messages)
        try c.encodeIfPresent(self.sessionId, forKey: .sessionId)
        try c.encodeIfPresent(self.hasMore, forKey: .hasMore)
        try c.encodeIfPresent(self.error, forKey: .error)
    }
}

public struct ServerChatMessage: Codable, Hashable, Sendable {
    public var message: ChatMessage

    public init(message: ChatMessage) {
        self.message = message
    }

    private enum CodingKeys: String, CodingKey {
        case message
    }

    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        self.message = try c.decode(ChatMessage.self, forKey: .message)
    }

    public func encode(to encoder: any Encoder) throws {
        var tag = encoder.container(keyedBy: DiscriminatorKey.self)
        try tag.encode("chat.message", forKey: DiscriminatorKey("type"))
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(self.message, forKey: .message)
    }
}

public struct ServerChatRejected: Codable, Hashable, Sendable {
    public var clientId: String?
    public var error: ChatError

    public init(clientId: String? = nil, error: ChatError) {
        self.clientId = clientId
        self.error = error
    }

    private enum CodingKeys: String, CodingKey {
        case clientId
        case error
    }

    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        self.clientId = try c.decodeIfPresent(String.self, forKey: .clientId)
        self.error = try c.decode(ChatError.self, forKey: .error)
    }

    public func encode(to encoder: any Encoder) throws {
        var tag = encoder.container(keyedBy: DiscriminatorKey.self)
        try tag.encode("chat.rejected", forKey: DiscriminatorKey("type"))
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(self.clientId, forKey: .clientId)
        try c.encode(self.error, forKey: .error)
    }
}

public struct ServerChatRemoved: Codable, Hashable, Sendable {
    public var messageId: String

    public init(messageId: String) {
        self.messageId = messageId
    }

    private enum CodingKeys: String, CodingKey {
        case messageId
    }

    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        self.messageId = try c.decode(String.self, forKey: .messageId)
    }

    public func encode(to encoder: any Encoder) throws {
        var tag = encoder.container(keyedBy: DiscriminatorKey.self)
        try tag.encode("chat.removed", forKey: DiscriminatorKey("type"))
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(self.messageId, forKey: .messageId)
    }
}

public struct ServerChatTool: Codable, Hashable, Sendable {
    public var messageId: String
    public var part: ToolPart

    public init(messageId: String, part: ToolPart) {
        self.messageId = messageId
        self.part = part
    }

    private enum CodingKeys: String, CodingKey {
        case messageId
        case part
    }

    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        self.messageId = try c.decode(String.self, forKey: .messageId)
        self.part = try c.decode(ToolPart.self, forKey: .part)
    }

    public func encode(to encoder: any Encoder) throws {
        var tag = encoder.container(keyedBy: DiscriminatorKey.self)
        try tag.encode("chat.tool", forKey: DiscriminatorKey("type"))
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(self.messageId, forKey: .messageId)
        try c.encode(self.part, forKey: .part)
    }
}

public struct ServerError: Codable, Hashable, Sendable {
    public var code: ErrorCode
    public var message: String

    public init(code: ErrorCode, message: String) {
        self.code = code
        self.message = message
    }

    private enum CodingKeys: String, CodingKey {
        case code
        case message
    }

    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        self.code = try c.decode(ErrorCode.self, forKey: .code)
        self.message = try c.decode(String.self, forKey: .message)
    }

    public func encode(to encoder: any Encoder) throws {
        var tag = encoder.container(keyedBy: DiscriminatorKey.self)
        try tag.encode("error", forKey: DiscriminatorKey("type"))
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(self.code, forKey: .code)
        try c.encode(self.message, forKey: .message)
    }
}

public struct ServerHelloOk: Codable, Hashable, Sendable {
    public var `protocol`: Int
    public var serverTime: Int

    public init(`protocol`: Int, serverTime: Int) {
        self.protocol = `protocol`
        self.serverTime = serverTime
    }

    private enum CodingKeys: String, CodingKey {
        case `protocol`
        case serverTime
    }

    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        self.protocol = try c.decode(Int.self, forKey: .`protocol`)
        self.serverTime = try c.decode(Int.self, forKey: .serverTime)
    }

    public func encode(to encoder: any Encoder) throws {
        var tag = encoder.container(keyedBy: DiscriminatorKey.self)
        try tag.encode("hello_ok", forKey: DiscriminatorKey("type"))
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(self.protocol, forKey: .`protocol`)
        try c.encode(self.serverTime, forKey: .serverTime)
    }
}

/// 按 `type` 字段区分。不认识的类型会落到 unrecognized，不会解码失败。
public enum ServerMessage: Codable, Hashable, Sendable {
    case helloOk(ServerHelloOk)
    case upgradeRequired(ServerUpgradeRequired)
    case pong(ServerPong)
    case error(ServerError)
    case chatHistory(ServerChatHistory)
    case chatMessage(ServerChatMessage)
    case chatDelta(ServerChatDelta)
    case chatTool(ServerChatTool)
    case chatDone(ServerChatDone)
    case chatRejected(ServerChatRejected)
    case chatRemoved(ServerChatRemoved)
    case userSnapshot(ServerUserSnapshot)
    case userActivity(ServerUserActivity)
    case userChanged(ServerUserChanged)
    case userTask(ServerUserTask)
    case localCall(LocalCall)
    case localCancel(LocalCancel)
    case unrecognized(type: String)

    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: DiscriminatorKey.self)
        let type = try c.decode(String.self, forKey: DiscriminatorKey("type"))
        switch type {
        case "hello_ok": self = .helloOk(try ServerHelloOk(from: decoder))
        case "upgrade_required": self = .upgradeRequired(try ServerUpgradeRequired(from: decoder))
        case "pong": self = .pong(try ServerPong(from: decoder))
        case "error": self = .error(try ServerError(from: decoder))
        case "chat.history": self = .chatHistory(try ServerChatHistory(from: decoder))
        case "chat.message": self = .chatMessage(try ServerChatMessage(from: decoder))
        case "chat.delta": self = .chatDelta(try ServerChatDelta(from: decoder))
        case "chat.tool": self = .chatTool(try ServerChatTool(from: decoder))
        case "chat.done": self = .chatDone(try ServerChatDone(from: decoder))
        case "chat.rejected": self = .chatRejected(try ServerChatRejected(from: decoder))
        case "chat.removed": self = .chatRemoved(try ServerChatRemoved(from: decoder))
        case "user.snapshot": self = .userSnapshot(try ServerUserSnapshot(from: decoder))
        case "user.activity": self = .userActivity(try ServerUserActivity(from: decoder))
        case "user.changed": self = .userChanged(try ServerUserChanged(from: decoder))
        case "user.task": self = .userTask(try ServerUserTask(from: decoder))
        case "local.call": self = .localCall(try LocalCall(from: decoder))
        case "local.cancel": self = .localCancel(try LocalCancel(from: decoder))
        default: self = .unrecognized(type: type)
        }
    }

    public func encode(to encoder: any Encoder) throws {
        switch self {
        case .helloOk(let value): try value.encode(to: encoder)
        case .upgradeRequired(let value): try value.encode(to: encoder)
        case .pong(let value): try value.encode(to: encoder)
        case .error(let value): try value.encode(to: encoder)
        case .chatHistory(let value): try value.encode(to: encoder)
        case .chatMessage(let value): try value.encode(to: encoder)
        case .chatDelta(let value): try value.encode(to: encoder)
        case .chatTool(let value): try value.encode(to: encoder)
        case .chatDone(let value): try value.encode(to: encoder)
        case .chatRejected(let value): try value.encode(to: encoder)
        case .chatRemoved(let value): try value.encode(to: encoder)
        case .userSnapshot(let value): try value.encode(to: encoder)
        case .userActivity(let value): try value.encode(to: encoder)
        case .userChanged(let value): try value.encode(to: encoder)
        case .userTask(let value): try value.encode(to: encoder)
        case .localCall(let value): try value.encode(to: encoder)
        case .localCancel(let value): try value.encode(to: encoder)
        case .unrecognized(let type):
            var c = encoder.container(keyedBy: DiscriminatorKey.self)
            try c.encode(type, forKey: DiscriminatorKey("type"))
        }
    }
}

public struct ServerPong: Codable, Hashable, Sendable {
    public var id: String
    public var sentAt: Int
    public var serverTime: Int

    public init(id: String, sentAt: Int, serverTime: Int) {
        self.id = id
        self.sentAt = sentAt
        self.serverTime = serverTime
    }

    private enum CodingKeys: String, CodingKey {
        case id
        case sentAt
        case serverTime
    }

    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        self.id = try c.decode(String.self, forKey: .id)
        self.sentAt = try c.decode(Int.self, forKey: .sentAt)
        self.serverTime = try c.decode(Int.self, forKey: .serverTime)
    }

    public func encode(to encoder: any Encoder) throws {
        var tag = encoder.container(keyedBy: DiscriminatorKey.self)
        try tag.encode("pong", forKey: DiscriminatorKey("type"))
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(self.id, forKey: .id)
        try c.encode(self.sentAt, forKey: .sentAt)
        try c.encode(self.serverTime, forKey: .serverTime)
    }
}

public struct ServerUpgradeRequired: Codable, Hashable, Sendable {
    public var minProtocol: Int

    public init(minProtocol: Int) {
        self.minProtocol = minProtocol
    }

    private enum CodingKeys: String, CodingKey {
        case minProtocol
    }

    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        self.minProtocol = try c.decode(Int.self, forKey: .minProtocol)
    }

    public func encode(to encoder: any Encoder) throws {
        var tag = encoder.container(keyedBy: DiscriminatorKey.self)
        try tag.encode("upgrade_required", forKey: DiscriminatorKey("type"))
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(self.minProtocol, forKey: .minProtocol)
    }
}

public struct ServerUserActivity: Codable, Hashable, Sendable {
    public var activity: AgentActivity

    public init(activity: AgentActivity) {
        self.activity = activity
    }

    private enum CodingKeys: String, CodingKey {
        case activity
    }

    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        self.activity = try c.decode(AgentActivity.self, forKey: .activity)
    }

    public func encode(to encoder: any Encoder) throws {
        var tag = encoder.container(keyedBy: DiscriminatorKey.self)
        try tag.encode("user.activity", forKey: DiscriminatorKey("type"))
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(self.activity, forKey: .activity)
    }
}

public struct ServerUserChanged: Codable, Hashable, Sendable {
    public var topic: ChangeTopic

    public init(topic: ChangeTopic) {
        self.topic = topic
    }

    private enum CodingKeys: String, CodingKey {
        case topic
    }

    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        self.topic = try c.decode(ChangeTopic.self, forKey: .topic)
    }

    public func encode(to encoder: any Encoder) throws {
        var tag = encoder.container(keyedBy: DiscriminatorKey.self)
        try tag.encode("user.changed", forKey: DiscriminatorKey("type"))
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(self.topic, forKey: .topic)
    }
}

public struct ServerUserSnapshot: Codable, Hashable, Sendable {
    public var agents: [AgentActivity]
    public var tasks: [TaskView]

    public init(agents: [AgentActivity], tasks: [TaskView]) {
        self.agents = agents
        self.tasks = tasks
    }

    private enum CodingKeys: String, CodingKey {
        case agents
        case tasks
    }

    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        self.agents = try c.decode([AgentActivity].self, forKey: .agents)
        self.tasks = try c.decode([TaskView].self, forKey: .tasks)
    }

    public func encode(to encoder: any Encoder) throws {
        var tag = encoder.container(keyedBy: DiscriminatorKey.self)
        try tag.encode("user.snapshot", forKey: DiscriminatorKey("type"))
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(self.agents, forKey: .agents)
        try c.encode(self.tasks, forKey: .tasks)
    }
}

public struct ServerUserTask: Codable, Hashable, Sendable {
    public var task: TaskView

    public init(task: TaskView) {
        self.task = task
    }

    private enum CodingKeys: String, CodingKey {
        case task
    }

    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        self.task = try c.decode(TaskView.self, forKey: .task)
    }

    public func encode(to encoder: any Encoder) throws {
        var tag = encoder.container(keyedBy: DiscriminatorKey.self)
        try tag.encode("user.task", forKey: DiscriminatorKey("type"))
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(self.task, forKey: .task)
    }
}

public struct SkillDetail: Codable, Hashable, Sendable {
    public var id: String
    public var name: String
    public var description: String
    public var enabled: Bool
    public var hasScripts: Bool
    public var agentCount: Int
    public var updatedAt: Int
    public var markdown: String

    public init(id: String, name: String, description: String, enabled: Bool, hasScripts: Bool, agentCount: Int, updatedAt: Int, markdown: String) {
        self.id = id
        self.name = name
        self.description = description
        self.enabled = enabled
        self.hasScripts = hasScripts
        self.agentCount = agentCount
        self.updatedAt = updatedAt
        self.markdown = markdown
    }

    private enum CodingKeys: String, CodingKey {
        case id
        case name
        case description
        case enabled
        case hasScripts
        case agentCount
        case updatedAt
        case markdown
    }

    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        self.id = try c.decode(String.self, forKey: .id)
        self.name = try c.decode(String.self, forKey: .name)
        self.description = try c.decode(String.self, forKey: .description)
        self.enabled = try c.decode(Bool.self, forKey: .enabled)
        self.hasScripts = try c.decode(Bool.self, forKey: .hasScripts)
        self.agentCount = try c.decode(Int.self, forKey: .agentCount)
        self.updatedAt = try c.decode(Int.self, forKey: .updatedAt)
        self.markdown = try c.decode(String.self, forKey: .markdown)
    }

    public func encode(to encoder: any Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(self.id, forKey: .id)
        try c.encode(self.name, forKey: .name)
        try c.encode(self.description, forKey: .description)
        try c.encode(self.enabled, forKey: .enabled)
        try c.encode(self.hasScripts, forKey: .hasScripts)
        try c.encode(self.agentCount, forKey: .agentCount)
        try c.encode(self.updatedAt, forKey: .updatedAt)
        try c.encode(self.markdown, forKey: .markdown)
    }
}

public struct SkillListResponse: Codable, Hashable, Sendable {
    public var skills: [SkillView]

    public init(skills: [SkillView]) {
        self.skills = skills
    }

    private enum CodingKeys: String, CodingKey {
        case skills
    }

    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        self.skills = try c.decode([SkillView].self, forKey: .skills)
    }

    public func encode(to encoder: any Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(self.skills, forKey: .skills)
    }
}

public struct SkillView: Codable, Hashable, Sendable {
    public var id: String
    public var name: String
    public var description: String
    public var enabled: Bool
    public var hasScripts: Bool
    public var agentCount: Int
    public var updatedAt: Int

    public init(id: String, name: String, description: String, enabled: Bool, hasScripts: Bool, agentCount: Int, updatedAt: Int) {
        self.id = id
        self.name = name
        self.description = description
        self.enabled = enabled
        self.hasScripts = hasScripts
        self.agentCount = agentCount
        self.updatedAt = updatedAt
    }

    private enum CodingKeys: String, CodingKey {
        case id
        case name
        case description
        case enabled
        case hasScripts
        case agentCount
        case updatedAt
    }

    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        self.id = try c.decode(String.self, forKey: .id)
        self.name = try c.decode(String.self, forKey: .name)
        self.description = try c.decode(String.self, forKey: .description)
        self.enabled = try c.decode(Bool.self, forKey: .enabled)
        self.hasScripts = try c.decode(Bool.self, forKey: .hasScripts)
        self.agentCount = try c.decode(Int.self, forKey: .agentCount)
        self.updatedAt = try c.decode(Int.self, forKey: .updatedAt)
    }

    public func encode(to encoder: any Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(self.id, forKey: .id)
        try c.encode(self.name, forKey: .name)
        try c.encode(self.description, forKey: .description)
        try c.encode(self.enabled, forKey: .enabled)
        try c.encode(self.hasScripts, forKey: .hasScripts)
        try c.encode(self.agentCount, forKey: .agentCount)
        try c.encode(self.updatedAt, forKey: .updatedAt)
    }
}

public struct SocketTicketResponse: Codable, Hashable, Sendable {
    public var ticket: String
    public var expiresAt: Int

    public init(ticket: String, expiresAt: Int) {
        self.ticket = ticket
        self.expiresAt = expiresAt
    }

    private enum CodingKeys: String, CodingKey {
        case ticket
        case expiresAt
    }

    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        self.ticket = try c.decode(String.self, forKey: .ticket)
        self.expiresAt = try c.decode(Int.self, forKey: .expiresAt)
    }

    public func encode(to encoder: any Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(self.ticket, forKey: .ticket)
        try c.encode(self.expiresAt, forKey: .expiresAt)
    }
}

/// 不认识的值（服务端更新了）会落到 unrecognized，不会解码失败。
public enum TaskEventKind: Codable, Hashable, Sendable, CaseIterable, RawRepresentable {
    case done
    case failed
    case needsInput
    case unrecognized(String)

    public static let allCases: [TaskEventKind] = [.done, .failed, .needsInput]

    public init(rawValue: String) {
        switch rawValue {
        case "done": self = .done
        case "failed": self = .failed
        case "needs_input": self = .needsInput
        default: self = .unrecognized(rawValue)
        }
    }

    public var rawValue: String {
        switch self {
        case .done: "done"
        case .failed: "failed"
        case .needsInput: "needs_input"
        case .unrecognized(let raw): raw
        }
    }

    public init(from decoder: any Decoder) throws {
        self.init(rawValue: try decoder.singleValueContainer().decode(String.self))
    }

    public func encode(to encoder: any Encoder) throws {
        var c = encoder.singleValueContainer()
        try c.encode(rawValue)
    }
}

public struct TaskPart: Codable, Hashable, Sendable {
    public var taskId: String
    public var agentId: String
    public var agentName: String
    public var event: TaskEventKind
    public var brief: String
    public var text: String

    public init(taskId: String, agentId: String, agentName: String, event: TaskEventKind, brief: String, text: String) {
        self.taskId = taskId
        self.agentId = agentId
        self.agentName = agentName
        self.event = event
        self.brief = brief
        self.text = text
    }

    private enum CodingKeys: String, CodingKey {
        case taskId
        case agentId
        case agentName
        case event
        case brief
        case text
    }

    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        self.taskId = try c.decode(String.self, forKey: .taskId)
        self.agentId = try c.decode(String.self, forKey: .agentId)
        self.agentName = try c.decode(String.self, forKey: .agentName)
        self.event = try c.decode(TaskEventKind.self, forKey: .event)
        self.brief = try c.decode(String.self, forKey: .brief)
        self.text = try c.decode(String.self, forKey: .text)
    }

    public func encode(to encoder: any Encoder) throws {
        var tag = encoder.container(keyedBy: DiscriminatorKey.self)
        try tag.encode("task", forKey: DiscriminatorKey("type"))
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(self.taskId, forKey: .taskId)
        try c.encode(self.agentId, forKey: .agentId)
        try c.encode(self.agentName, forKey: .agentName)
        try c.encode(self.event, forKey: .event)
        try c.encode(self.brief, forKey: .brief)
        try c.encode(self.text, forKey: .text)
    }
}

/// 不认识的值（服务端更新了）会落到 unrecognized，不会解码失败。
public enum TaskStatus: Codable, Hashable, Sendable, CaseIterable, RawRepresentable {
    case pending
    case running
    case needsInput
    case done
    case failed
    case cancelled
    case unrecognized(String)

    public static let allCases: [TaskStatus] = [.pending, .running, .needsInput, .done, .failed, .cancelled]

    public init(rawValue: String) {
        switch rawValue {
        case "pending": self = .pending
        case "running": self = .running
        case "needs_input": self = .needsInput
        case "done": self = .done
        case "failed": self = .failed
        case "cancelled": self = .cancelled
        default: self = .unrecognized(rawValue)
        }
    }

    public var rawValue: String {
        switch self {
        case .pending: "pending"
        case .running: "running"
        case .needsInput: "needs_input"
        case .done: "done"
        case .failed: "failed"
        case .cancelled: "cancelled"
        case .unrecognized(let raw): raw
        }
    }

    public init(from decoder: any Decoder) throws {
        self.init(rawValue: try decoder.singleValueContainer().decode(String.self))
    }

    public func encode(to encoder: any Encoder) throws {
        var c = encoder.singleValueContainer()
        try c.encode(rawValue)
    }
}

public struct TaskView: Codable, Hashable, Sendable {
    public var id: String
    public var fromAgentId: String
    public var toAgentId: String
    public var brief: String
    public var expectedOutput: String
    public var status: TaskStatus
    public var result: String?
    public var question: String?
    public var error: String?
    public var createdAt: Int
    public var updatedAt: Int

    public init(id: String, fromAgentId: String, toAgentId: String, brief: String, expectedOutput: String, status: TaskStatus, result: String? = nil, question: String? = nil, error: String? = nil, createdAt: Int, updatedAt: Int) {
        self.id = id
        self.fromAgentId = fromAgentId
        self.toAgentId = toAgentId
        self.brief = brief
        self.expectedOutput = expectedOutput
        self.status = status
        self.result = result
        self.question = question
        self.error = error
        self.createdAt = createdAt
        self.updatedAt = updatedAt
    }

    private enum CodingKeys: String, CodingKey {
        case id
        case fromAgentId
        case toAgentId
        case brief
        case expectedOutput
        case status
        case result
        case question
        case error
        case createdAt
        case updatedAt
    }

    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        self.id = try c.decode(String.self, forKey: .id)
        self.fromAgentId = try c.decode(String.self, forKey: .fromAgentId)
        self.toAgentId = try c.decode(String.self, forKey: .toAgentId)
        self.brief = try c.decode(String.self, forKey: .brief)
        self.expectedOutput = try c.decode(String.self, forKey: .expectedOutput)
        self.status = try c.decode(TaskStatus.self, forKey: .status)
        self.result = try c.decodeIfPresent(String.self, forKey: .result)
        self.question = try c.decodeIfPresent(String.self, forKey: .question)
        self.error = try c.decodeIfPresent(String.self, forKey: .error)
        self.createdAt = try c.decode(Int.self, forKey: .createdAt)
        self.updatedAt = try c.decode(Int.self, forKey: .updatedAt)
    }

    public func encode(to encoder: any Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(self.id, forKey: .id)
        try c.encode(self.fromAgentId, forKey: .fromAgentId)
        try c.encode(self.toAgentId, forKey: .toAgentId)
        try c.encode(self.brief, forKey: .brief)
        try c.encode(self.expectedOutput, forKey: .expectedOutput)
        try c.encode(self.status, forKey: .status)
        try c.encode(self.result, forKey: .result)
        try c.encode(self.question, forKey: .question)
        try c.encode(self.error, forKey: .error)
        try c.encode(self.createdAt, forKey: .createdAt)
        try c.encode(self.updatedAt, forKey: .updatedAt)
    }
}

public struct TestProviderRequest: Codable, Hashable, Sendable {
    public var kind: ProviderKind
    public var baseUrl: String?
    public var apiKey: String

    public init(kind: ProviderKind, baseUrl: String? = nil, apiKey: String) {
        self.kind = kind
        self.baseUrl = baseUrl
        self.apiKey = apiKey
    }

    private enum CodingKeys: String, CodingKey {
        case kind
        case baseUrl
        case apiKey
    }

    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        self.kind = try c.decode(ProviderKind.self, forKey: .kind)
        self.baseUrl = try c.decodeIfPresent(String.self, forKey: .baseUrl)
        self.apiKey = try c.decode(String.self, forKey: .apiKey)
    }

    public func encode(to encoder: any Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(self.kind, forKey: .kind)
        try c.encodeIfPresent(self.baseUrl, forKey: .baseUrl)
        try c.encode(self.apiKey, forKey: .apiKey)
    }
}

/// 按 `ok` 字段区分。不认识的类型会落到 unrecognized，不会解码失败。
public enum TestProviderResponse: Codable, Hashable, Sendable {
    case okTrue(TestProviderResponseOkTrue)
    case okFalse(TestProviderResponseOkFalse)
    case unrecognized

    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: DiscriminatorKey.self)
        switch try c.decodeIfPresent(Bool.self, forKey: DiscriminatorKey("ok")) {
        case true: self = .okTrue(try TestProviderResponseOkTrue(from: decoder))
        case false: self = .okFalse(try TestProviderResponseOkFalse(from: decoder))
        default: self = .unrecognized
        }
    }

    public func encode(to encoder: any Encoder) throws {
        switch self {
        case .okTrue(let value): try value.encode(to: encoder)
        case .okFalse(let value): try value.encode(to: encoder)
        case .unrecognized:
            throw EncodingError.invalidValue(self, .init(codingPath: encoder.codingPath, debugDescription: "unrecognized 不能编码"))
        }
    }
}

public struct TestProviderResponseOkFalse: Codable, Hashable, Sendable {
    public var error: ProviderErrorCode
    public var detail: String

    public init(error: ProviderErrorCode, detail: String) {
        self.error = error
        self.detail = detail
    }

    private enum CodingKeys: String, CodingKey {
        case error
        case detail
    }

    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        self.error = try c.decode(ProviderErrorCode.self, forKey: .error)
        self.detail = try c.decode(String.self, forKey: .detail)
    }

    public func encode(to encoder: any Encoder) throws {
        var tag = encoder.container(keyedBy: DiscriminatorKey.self)
        try tag.encode(false, forKey: DiscriminatorKey("ok"))
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(self.error, forKey: .error)
        try c.encode(self.detail, forKey: .detail)
    }
}

public struct TestProviderResponseOkTrue: Codable, Hashable, Sendable {
    public var models: [String]
    public var modelDetails: [ProviderModel]?

    public init(models: [String], modelDetails: [ProviderModel]? = nil) {
        self.models = models
        self.modelDetails = modelDetails
    }

    private enum CodingKeys: String, CodingKey {
        case models
        case modelDetails
    }

    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        self.models = try c.decode([String].self, forKey: .models)
        self.modelDetails = try c.decodeIfPresent([ProviderModel].self, forKey: .modelDetails)
    }

    public func encode(to encoder: any Encoder) throws {
        var tag = encoder.container(keyedBy: DiscriminatorKey.self)
        try tag.encode(true, forKey: DiscriminatorKey("ok"))
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(self.models, forKey: .models)
        try c.encodeIfPresent(self.modelDetails, forKey: .modelDetails)
    }
}

public struct TextPart: Codable, Hashable, Sendable {
    public var text: String

    public init(text: String) {
        self.text = text
    }

    private enum CodingKeys: String, CodingKey {
        case text
    }

    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        self.text = try c.decode(String.self, forKey: .text)
    }

    public func encode(to encoder: any Encoder) throws {
        var tag = encoder.container(keyedBy: DiscriminatorKey.self)
        try tag.encode("text", forKey: DiscriminatorKey("type"))
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(self.text, forKey: .text)
    }
}

public struct ToggleMcpRequest: Codable, Hashable, Sendable {
    public var enabled: Bool

    public init(enabled: Bool) {
        self.enabled = enabled
    }

    private enum CodingKeys: String, CodingKey {
        case enabled
    }

    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        self.enabled = try c.decode(Bool.self, forKey: .enabled)
    }

    public func encode(to encoder: any Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(self.enabled, forKey: .enabled)
    }
}

public struct ToggleSkillRequest: Codable, Hashable, Sendable {
    public var enabled: Bool

    public init(enabled: Bool) {
        self.enabled = enabled
    }

    private enum CodingKeys: String, CodingKey {
        case enabled
    }

    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        self.enabled = try c.decode(Bool.self, forKey: .enabled)
    }

    public func encode(to encoder: any Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(self.enabled, forKey: .enabled)
    }
}

public struct TokenUsage: Codable, Hashable, Sendable {
    public var inputTokens: Int?
    public var outputTokens: Int?
    public var totalTokens: Int?

    public init(inputTokens: Int? = nil, outputTokens: Int? = nil, totalTokens: Int? = nil) {
        self.inputTokens = inputTokens
        self.outputTokens = outputTokens
        self.totalTokens = totalTokens
    }

    private enum CodingKeys: String, CodingKey {
        case inputTokens
        case outputTokens
        case totalTokens
    }

    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        self.inputTokens = try c.decodeIfPresent(Int.self, forKey: .inputTokens)
        self.outputTokens = try c.decodeIfPresent(Int.self, forKey: .outputTokens)
        self.totalTokens = try c.decodeIfPresent(Int.self, forKey: .totalTokens)
    }

    public func encode(to encoder: any Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(self.inputTokens, forKey: .inputTokens)
        try c.encode(self.outputTokens, forKey: .outputTokens)
        try c.encode(self.totalTokens, forKey: .totalTokens)
    }
}

public struct ToolPart: Codable, Hashable, Sendable {
    public var toolCallId: String
    public var toolName: String
    public var displayName: String?
    public var input: JSONValue
    public var state: ToolState
    public var output: JSONValue
    public var error: String?
    public var durationMs: Int?

    public init(toolCallId: String, toolName: String, displayName: String? = nil, input: JSONValue = .null, state: ToolState, output: JSONValue = .null, error: String? = nil, durationMs: Int? = nil) {
        self.toolCallId = toolCallId
        self.toolName = toolName
        self.displayName = displayName
        self.input = input
        self.state = state
        self.output = output
        self.error = error
        self.durationMs = durationMs
    }

    private enum CodingKeys: String, CodingKey {
        case toolCallId
        case toolName
        case displayName
        case input
        case state
        case output
        case error
        case durationMs
    }

    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        self.toolCallId = try c.decode(String.self, forKey: .toolCallId)
        self.toolName = try c.decode(String.self, forKey: .toolName)
        self.displayName = try c.decodeIfPresent(String.self, forKey: .displayName)
        self.input = try c.decodeIfPresent(JSONValue.self, forKey: .input) ?? .null
        self.state = try c.decode(ToolState.self, forKey: .state)
        self.output = try c.decodeIfPresent(JSONValue.self, forKey: .output) ?? .null
        self.error = try c.decodeIfPresent(String.self, forKey: .error)
        self.durationMs = try c.decodeIfPresent(Int.self, forKey: .durationMs)
    }

    public func encode(to encoder: any Encoder) throws {
        var tag = encoder.container(keyedBy: DiscriminatorKey.self)
        try tag.encode("tool", forKey: DiscriminatorKey("type"))
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(self.toolCallId, forKey: .toolCallId)
        try c.encode(self.toolName, forKey: .toolName)
        try c.encodeIfPresent(self.displayName, forKey: .displayName)
        try c.encode(self.input, forKey: .input)
        try c.encode(self.state, forKey: .state)
        try c.encode(self.output, forKey: .output)
        try c.encodeIfPresent(self.error, forKey: .error)
        try c.encodeIfPresent(self.durationMs, forKey: .durationMs)
    }
}

/// 不认识的值（服务端更新了）会落到 unrecognized，不会解码失败。
public enum ToolState: Codable, Hashable, Sendable, CaseIterable, RawRepresentable {
    case running
    case done
    case error
    case unrecognized(String)

    public static let allCases: [ToolState] = [.running, .done, .error]

    public init(rawValue: String) {
        switch rawValue {
        case "running": self = .running
        case "done": self = .done
        case "error": self = .error
        default: self = .unrecognized(rawValue)
        }
    }

    public var rawValue: String {
        switch self {
        case .running: "running"
        case .done: "done"
        case .error: "error"
        case .unrecognized(let raw): raw
        }
    }

    public init(from decoder: any Decoder) throws {
        self.init(rawValue: try decoder.singleValueContainer().decode(String.self))
    }

    public func encode(to encoder: any Encoder) throws {
        var c = encoder.singleValueContainer()
        try c.encode(rawValue)
    }
}

public struct UpdateAgentRequest: Codable, Hashable, Sendable {
    public var name: String
    public var color: AgentColor
    public var persona: String
    public var model: ModelRef
    public var profileOverride: UserProfile?
    public var mcpIds: [String]
    public var skillIds: [String]?
    public var localMcpIds: [String]?

    public init(name: String, color: AgentColor, persona: String, model: ModelRef, profileOverride: UserProfile? = nil, mcpIds: [String], skillIds: [String]? = nil, localMcpIds: [String]? = nil) {
        self.name = name
        self.color = color
        self.persona = persona
        self.model = model
        self.profileOverride = profileOverride
        self.mcpIds = mcpIds
        self.skillIds = skillIds
        self.localMcpIds = localMcpIds
    }

    private enum CodingKeys: String, CodingKey {
        case name
        case color
        case persona
        case model
        case profileOverride
        case mcpIds
        case skillIds
        case localMcpIds
    }

    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        self.name = try c.decode(String.self, forKey: .name)
        self.color = try c.decode(AgentColor.self, forKey: .color)
        self.persona = try c.decode(String.self, forKey: .persona)
        self.model = try c.decode(ModelRef.self, forKey: .model)
        self.profileOverride = try c.decodeIfPresent(UserProfile.self, forKey: .profileOverride)
        self.mcpIds = try c.decode([String].self, forKey: .mcpIds)
        self.skillIds = try c.decodeIfPresent([String].self, forKey: .skillIds)
        self.localMcpIds = try c.decodeIfPresent([String].self, forKey: .localMcpIds)
    }

    public func encode(to encoder: any Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(self.name, forKey: .name)
        try c.encode(self.color, forKey: .color)
        try c.encode(self.persona, forKey: .persona)
        try c.encode(self.model, forKey: .model)
        try c.encode(self.profileOverride, forKey: .profileOverride)
        try c.encode(self.mcpIds, forKey: .mcpIds)
        try c.encodeIfPresent(self.skillIds, forKey: .skillIds)
        try c.encodeIfPresent(self.localMcpIds, forKey: .localMcpIds)
    }
}

public struct UpdateMcpRequest: Codable, Hashable, Sendable {
    public var name: String
    public var url: String
    public var transport: CreateMcpRequestTransport
    public var enabled: Bool
    public var auth: McpAuth?

    public init(name: String, url: String, transport: CreateMcpRequestTransport, enabled: Bool, auth: McpAuth? = nil) {
        self.name = name
        self.url = url
        self.transport = transport
        self.enabled = enabled
        self.auth = auth
    }

    private enum CodingKeys: String, CodingKey {
        case name
        case url
        case transport
        case enabled
        case auth
    }

    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        self.name = try c.decode(String.self, forKey: .name)
        self.url = try c.decode(String.self, forKey: .url)
        self.transport = try c.decode(CreateMcpRequestTransport.self, forKey: .transport)
        self.enabled = try c.decode(Bool.self, forKey: .enabled)
        self.auth = try c.decodeIfPresent(McpAuth.self, forKey: .auth)
    }

    public func encode(to encoder: any Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(self.name, forKey: .name)
        try c.encode(self.url, forKey: .url)
        try c.encode(self.transport, forKey: .transport)
        try c.encode(self.enabled, forKey: .enabled)
        try c.encodeIfPresent(self.auth, forKey: .auth)
    }
}

public struct UpdateProviderRequest: Codable, Hashable, Sendable {
    public var name: String?
    public var baseUrl: String?
    public var apiKey: String?
    public var defaultModel: String?
    public var isDefault: Bool?

    public init(name: String? = nil, baseUrl: String? = nil, apiKey: String? = nil, defaultModel: String? = nil, isDefault: Bool? = true) {
        self.name = name
        self.baseUrl = baseUrl
        self.apiKey = apiKey
        self.defaultModel = defaultModel
        self.isDefault = isDefault
    }

    private enum CodingKeys: String, CodingKey {
        case name
        case baseUrl
        case apiKey
        case defaultModel
        case isDefault
    }

    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        self.name = try c.decodeIfPresent(String.self, forKey: .name)
        self.baseUrl = try c.decodeIfPresent(String.self, forKey: .baseUrl)
        self.apiKey = try c.decodeIfPresent(String.self, forKey: .apiKey)
        self.defaultModel = try c.decodeIfPresent(String.self, forKey: .defaultModel)
        self.isDefault = try c.decodeIfPresent(Bool.self, forKey: .isDefault)
    }

    public func encode(to encoder: any Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encodeIfPresent(self.name, forKey: .name)
        try c.encodeIfPresent(self.baseUrl, forKey: .baseUrl)
        try c.encodeIfPresent(self.apiKey, forKey: .apiKey)
        try c.encodeIfPresent(self.defaultModel, forKey: .defaultModel)
        try c.encodeIfPresent(self.isDefault, forKey: .isDefault)
    }
}

public struct UsageMetrics: Codable, Hashable, Sendable {
    public var inputTokens: Int?
    public var outputTokens: Int?
    public var totalTokens: Int?
    public var cacheReadTokens: Int?
    public var cacheWriteTokens: Int?
    public var reasoningTokens: Int?
    public var estimated: Bool?

    public init(inputTokens: Int? = nil, outputTokens: Int? = nil, totalTokens: Int? = nil, cacheReadTokens: Int? = nil, cacheWriteTokens: Int? = nil, reasoningTokens: Int? = nil, estimated: Bool? = nil) {
        self.inputTokens = inputTokens
        self.outputTokens = outputTokens
        self.totalTokens = totalTokens
        self.cacheReadTokens = cacheReadTokens
        self.cacheWriteTokens = cacheWriteTokens
        self.reasoningTokens = reasoningTokens
        self.estimated = estimated
    }

    private enum CodingKeys: String, CodingKey {
        case inputTokens
        case outputTokens
        case totalTokens
        case cacheReadTokens
        case cacheWriteTokens
        case reasoningTokens
        case estimated
    }

    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        self.inputTokens = try c.decodeIfPresent(Int.self, forKey: .inputTokens)
        self.outputTokens = try c.decodeIfPresent(Int.self, forKey: .outputTokens)
        self.totalTokens = try c.decodeIfPresent(Int.self, forKey: .totalTokens)
        self.cacheReadTokens = try c.decodeIfPresent(Int.self, forKey: .cacheReadTokens)
        self.cacheWriteTokens = try c.decodeIfPresent(Int.self, forKey: .cacheWriteTokens)
        self.reasoningTokens = try c.decodeIfPresent(Int.self, forKey: .reasoningTokens)
        self.estimated = try c.decodeIfPresent(Bool.self, forKey: .estimated)
    }

    public func encode(to encoder: any Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(self.inputTokens, forKey: .inputTokens)
        try c.encode(self.outputTokens, forKey: .outputTokens)
        try c.encode(self.totalTokens, forKey: .totalTokens)
        try c.encode(self.cacheReadTokens, forKey: .cacheReadTokens)
        try c.encode(self.cacheWriteTokens, forKey: .cacheWriteTokens)
        try c.encode(self.reasoningTokens, forKey: .reasoningTokens)
        try c.encodeIfPresent(self.estimated, forKey: .estimated)
    }
}

public struct UsageQuery: Codable, Hashable, Sendable {
    public var from: String
    public var to: String
    public var agentId: String?
    public var providerId: String?
    public var model: String?

    public init(from: String, to: String, agentId: String? = nil, providerId: String? = nil, model: String? = nil) {
        self.from = from
        self.to = to
        self.agentId = agentId
        self.providerId = providerId
        self.model = model
    }

    private enum CodingKeys: String, CodingKey {
        case from
        case to
        case agentId
        case providerId
        case model
    }

    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        self.from = try c.decode(String.self, forKey: .from)
        self.to = try c.decode(String.self, forKey: .to)
        self.agentId = try c.decodeIfPresent(String.self, forKey: .agentId)
        self.providerId = try c.decodeIfPresent(String.self, forKey: .providerId)
        self.model = try c.decodeIfPresent(String.self, forKey: .model)
    }

    public func encode(to encoder: any Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(self.from, forKey: .from)
        try c.encode(self.to, forKey: .to)
        try c.encodeIfPresent(self.agentId, forKey: .agentId)
        try c.encodeIfPresent(self.providerId, forKey: .providerId)
        try c.encodeIfPresent(self.model, forKey: .model)
    }
}

public struct UsageResponse: Codable, Hashable, Sendable {
    public var since: Int
    public var rows: [UsageRow]
    public var timeZone: String

    public init(since: Int, rows: [UsageRow], timeZone: String = "Asia/Shanghai") {
        self.since = since
        self.rows = rows
        self.timeZone = timeZone
    }

    private enum CodingKeys: String, CodingKey {
        case since
        case rows
        case timeZone
    }

    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        self.since = try c.decode(Int.self, forKey: .since)
        self.rows = try c.decode([UsageRow].self, forKey: .rows)
        self.timeZone = try c.decode(String.self, forKey: .timeZone)
    }

    public func encode(to encoder: any Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(self.since, forKey: .since)
        try c.encode(self.rows, forKey: .rows)
        try c.encode(self.timeZone, forKey: .timeZone)
    }
}

public struct UsageRow: Codable, Hashable, Sendable {
    public var day: String
    public var agentId: String
    public var agentName: String
    public var providerId: String
    public var providerName: String
    public var model: String
    public var inputTokens: Int
    public var outputTokens: Int
    public var totalTokens: Int
    public var cacheReadTokens: Int
    public var cacheWriteTokens: Int
    public var reasoningTokens: Int
    public var calls: Int
    public var missingUsage: Int
    public var missingDetails: Int
    public var estimated: Int
    public var unpriced: Int
    public var currency: Currency?
    public var costNanos: Int

    public init(day: String, agentId: String, agentName: String, providerId: String, providerName: String, model: String, inputTokens: Int, outputTokens: Int, totalTokens: Int, cacheReadTokens: Int, cacheWriteTokens: Int, reasoningTokens: Int, calls: Int, missingUsage: Int, missingDetails: Int, estimated: Int, unpriced: Int, currency: Currency? = nil, costNanos: Int) {
        self.day = day
        self.agentId = agentId
        self.agentName = agentName
        self.providerId = providerId
        self.providerName = providerName
        self.model = model
        self.inputTokens = inputTokens
        self.outputTokens = outputTokens
        self.totalTokens = totalTokens
        self.cacheReadTokens = cacheReadTokens
        self.cacheWriteTokens = cacheWriteTokens
        self.reasoningTokens = reasoningTokens
        self.calls = calls
        self.missingUsage = missingUsage
        self.missingDetails = missingDetails
        self.estimated = estimated
        self.unpriced = unpriced
        self.currency = currency
        self.costNanos = costNanos
    }

    private enum CodingKeys: String, CodingKey {
        case day
        case agentId
        case agentName
        case providerId
        case providerName
        case model
        case inputTokens
        case outputTokens
        case totalTokens
        case cacheReadTokens
        case cacheWriteTokens
        case reasoningTokens
        case calls
        case missingUsage
        case missingDetails
        case estimated
        case unpriced
        case currency
        case costNanos
    }

    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        self.day = try c.decode(String.self, forKey: .day)
        self.agentId = try c.decode(String.self, forKey: .agentId)
        self.agentName = try c.decode(String.self, forKey: .agentName)
        self.providerId = try c.decode(String.self, forKey: .providerId)
        self.providerName = try c.decode(String.self, forKey: .providerName)
        self.model = try c.decode(String.self, forKey: .model)
        self.inputTokens = try c.decode(Int.self, forKey: .inputTokens)
        self.outputTokens = try c.decode(Int.self, forKey: .outputTokens)
        self.totalTokens = try c.decode(Int.self, forKey: .totalTokens)
        self.cacheReadTokens = try c.decode(Int.self, forKey: .cacheReadTokens)
        self.cacheWriteTokens = try c.decode(Int.self, forKey: .cacheWriteTokens)
        self.reasoningTokens = try c.decode(Int.self, forKey: .reasoningTokens)
        self.calls = try c.decode(Int.self, forKey: .calls)
        self.missingUsage = try c.decode(Int.self, forKey: .missingUsage)
        self.missingDetails = try c.decode(Int.self, forKey: .missingDetails)
        self.estimated = try c.decode(Int.self, forKey: .estimated)
        self.unpriced = try c.decode(Int.self, forKey: .unpriced)
        self.currency = try c.decodeIfPresent(Currency.self, forKey: .currency)
        self.costNanos = try c.decode(Int.self, forKey: .costNanos)
    }

    public func encode(to encoder: any Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(self.day, forKey: .day)
        try c.encode(self.agentId, forKey: .agentId)
        try c.encode(self.agentName, forKey: .agentName)
        try c.encode(self.providerId, forKey: .providerId)
        try c.encode(self.providerName, forKey: .providerName)
        try c.encode(self.model, forKey: .model)
        try c.encode(self.inputTokens, forKey: .inputTokens)
        try c.encode(self.outputTokens, forKey: .outputTokens)
        try c.encode(self.totalTokens, forKey: .totalTokens)
        try c.encode(self.cacheReadTokens, forKey: .cacheReadTokens)
        try c.encode(self.cacheWriteTokens, forKey: .cacheWriteTokens)
        try c.encode(self.reasoningTokens, forKey: .reasoningTokens)
        try c.encode(self.calls, forKey: .calls)
        try c.encode(self.missingUsage, forKey: .missingUsage)
        try c.encode(self.missingDetails, forKey: .missingDetails)
        try c.encode(self.estimated, forKey: .estimated)
        try c.encode(self.unpriced, forKey: .unpriced)
        try c.encode(self.currency, forKey: .currency)
        try c.encode(self.costNanos, forKey: .costNanos)
    }
}

public struct UserProfile: Codable, Hashable, Sendable {
    public var name: String
    public var background: String
    public var preferences: String

    public init(name: String, background: String, preferences: String) {
        self.name = name
        self.background = background
        self.preferences = preferences
    }

    private enum CodingKeys: String, CodingKey {
        case name
        case background
        case preferences
    }

    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        self.name = try c.decode(String.self, forKey: .name)
        self.background = try c.decode(String.self, forKey: .background)
        self.preferences = try c.decode(String.self, forKey: .preferences)
    }

    public func encode(to encoder: any Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(self.name, forKey: .name)
        try c.encode(self.background, forKey: .background)
        try c.encode(self.preferences, forKey: .preferences)
    }
}

public struct VerifyProviderModel: Codable, Hashable, Sendable {
    public var model: String

    public init(model: String) {
        self.model = model
    }

    private enum CodingKeys: String, CodingKey {
        case model
    }

    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        self.model = try c.decode(String.self, forKey: .model)
    }

    public func encode(to encoder: any Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(self.model, forKey: .model)
    }
}

/// 联合类型用来读写判别字段（比如 type）的键。
struct DiscriminatorKey: CodingKey {
    var stringValue: String
    var intValue: Int? { nil }
    init(_ string: String) { stringValue = string }
    init?(stringValue: String) { self.stringValue = stringValue }
    init?(intValue: Int) { nil }
}
