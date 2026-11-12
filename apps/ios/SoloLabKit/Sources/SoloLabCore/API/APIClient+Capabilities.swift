import Foundation
import SoloLabProtocol

/// 自定义（MCP、Skill）、记忆、预算、用量、价格的接口。路径和格式照 apps/web/src/lib/api.ts。
public extension APIClient {
    // MARK: 远程 MCP

    func mcpConnections() async throws(APIError) -> [McpView] {
        let list: McpListResponse = try await request("GET", "/api/mcp")
        return list.connections
    }

    func createMcp(_ body: CreateMcpRequest) async throws(APIError) -> McpView {
        try await request("POST", "/api/mcp", body: body)
    }

    func updateMcp(id: String, _ body: UpdateMcpRequest) async throws(APIError) -> McpView {
        try await request("PUT", "/api/mcp/\(Self.escape(id))", body: body)
    }

    func toggleMcp(id: String, enabled: Bool) async throws(APIError) -> McpView {
        try await request("PATCH", "/api/mcp/\(Self.escape(id))", body: ToggleMcpRequest(enabled: enabled))
    }

    func deleteMcp(id: String) async throws(APIError) {
        let _: EmptyResponse = try await request("DELETE", "/api/mcp/\(Self.escape(id))")
    }

    func testMcp(id: String) async throws(APIError) -> McpView {
        try await request("POST", "/api/mcp/\(Self.escape(id))/test", body: [String: String]())
    }

    /// 开始 OAuth 授权：拿到授权地址，在浏览器里打开。授权完服务端会发 user.changed(mcp)。
    func startMcpOAuth(id: String) async throws(APIError) -> URL {
        let res: McpOAuthStartResponse = try await request("POST", "/api/mcp/\(Self.escape(id))/oauth/start")
        guard let url = URL(string: res.authorizationUrl) else { throw .decoding("授权地址不对") }
        return url
    }

    /// Mac 上的本机 MCP。iOS 只读。
    func localMcp() async throws(APIError) -> [LocalMcpView] {
        let list: LocalMcpListResponse = try await request("GET", "/api/local-mcp")
        return list.servers
    }

    // MARK: Skill

    func skills() async throws(APIError) -> [SkillView] {
        let list: SkillListResponse = try await request("GET", "/api/skills")
        return list.skills
    }

    func skill(id: String) async throws(APIError) -> SkillDetail {
        try await request("GET", "/api/skills/\(id)")
    }

    /// 新建（id 是 nil）或者改一份 Skill：整份 SKILL.md 发过去，服务端解析名字和描述。
    func saveSkill(markdown: String, id: String? = nil) async throws(APIError) -> SkillDetail {
        try await request(id == nil ? "POST" : "PUT", id.map { "/api/skills/\($0)" } ?? "/api/skills",
                          body: SaveSkillRequest(markdown: markdown))
    }

    func toggleSkill(id: String, enabled: Bool) async throws(APIError) -> SkillDetail {
        try await request("PATCH", "/api/skills/\(id)", body: ToggleSkillRequest(enabled: enabled))
    }

    func deleteSkill(id: String) async throws(APIError) {
        let _: EmptyResponse = try await request("DELETE", "/api/skills/\(id)")
    }

    // MARK: 记忆

    func memories(agentId: String, before: Int? = nil) async throws(APIError) -> MemoryListResponse {
        try await request("GET", "/api/agents/\(agentId)/memories" + (before.map { "?before=\($0)" } ?? ""))
    }

    /// id 是 nil 就是全部清空。
    func deleteMemory(agentId: String, id: String? = nil) async throws(APIError) {
        let _: EmptyResponse = try await request("DELETE", "/api/agents/\(agentId)/memories" + (id.map { "/\($0)" } ?? ""))
    }

    // MARK: 预算、用量、价格

    func budget(agentId: String) async throws(APIError) -> BudgetResponse {
        try await request("GET", "/api/agents/\(Self.escape(agentId))/budget")
    }

    func saveBudget(agentId: String, _ budget: AgentBudget) async throws(APIError) -> BudgetResponse {
        try await request("PUT", "/api/agents/\(Self.escape(agentId))/budget", body: budget)
    }

    func usage(_ query: UsageQuery) async throws(APIError) -> UsageResponse {
        var items = [URLQueryItem(name: "from", value: query.from), URLQueryItem(name: "to", value: query.to)]
        if let v = query.agentId { items.append(URLQueryItem(name: "agentId", value: v)) }
        if let v = query.providerId { items.append(URLQueryItem(name: "providerId", value: v)) }
        if let v = query.model { items.append(URLQueryItem(name: "model", value: v)) }
        var parts = URLComponents()
        parts.queryItems = items
        return try await request("GET", "/api/usage?\(parts.percentEncodedQuery ?? "")")
    }

    func prices(providerId: String) async throws(APIError) -> [ModelPrice] {
        let list: PriceListResponse = try await request("GET", "/api/providers/\(Self.escape(providerId))/prices")
        return list.prices
    }

    func savePrice(providerId: String, _ price: SaveModelPrice) async throws(APIError) -> ModelPrice {
        try await request("PUT", "/api/providers/\(Self.escape(providerId))/prices", body: price)
    }

    /// 恢复默认价格（删掉手动填的）。
    func resetPrice(providerId: String, model: String) async throws(APIError) {
        var parts = URLComponents()
        parts.queryItems = [URLQueryItem(name: "model", value: model)]
        let _: EmptyResponse = try await request(
            "DELETE", "/api/providers/\(Self.escape(providerId))/prices?\(parts.percentEncodedQuery ?? "")")
    }

    /// 路径里的一段：id 可能带特殊字符（MCP 的 id 是用户起的）。
    static func escape(_ segment: String) -> String {
        segment.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed.subtracting(CharacterSet(charactersIn: "/"))) ?? segment
    }
}
