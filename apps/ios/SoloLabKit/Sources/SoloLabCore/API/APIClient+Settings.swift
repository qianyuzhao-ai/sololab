import Foundation
import SoloLabProtocol

/// 设置和引导用到的接口。路径和格式照 apps/web/src/lib/api.ts。
public extension APIClient {
    // MARK: 关于你

    func profile() async throws(APIError) -> UserProfile {
        try await request("GET", "/api/profile")
    }

    func saveProfile(_ profile: UserProfile) async throws(APIError) -> UserProfile {
        try await request("PUT", "/api/profile", body: profile)
    }

    // MARK: Provider

    func providers() async throws(APIError) -> [ProviderView] {
        let list: ProviderListResponse = try await request("GET", "/api/providers")
        return list.providers
    }

    func createProvider(_ body: CreateProviderRequest) async throws(APIError) -> ProviderView {
        try await request("POST", "/api/providers", body: body)
    }

    func updateProvider(id: String, _ body: UpdateProviderRequest) async throws(APIError) -> ProviderView {
        try await request("PATCH", "/api/providers/\(id)", body: body)
    }

    func deleteProvider(id: String) async throws(APIError) {
        let _: EmptyResponse = try await request("DELETE", "/api/providers/\(id)")
    }

    /// 测一份还没保存的配置（引导页、添加页用）。
    func testProviderDraft(_ body: TestProviderRequest) async throws(APIError) -> TestProviderResponse {
        try await request("POST", "/api/providers/test", body: body)
    }

    /// 测一个已经保存的：服务端顺便更新它的状态和模型列表。
    func testProvider(id: String) async throws(APIError) -> TestedProvider {
        try await request("POST", "/api/providers/\(id)/test")
    }

    // MARK: agent

    func agentDetail(id: String) async throws(APIError) -> AgentDetail {
        try await request("GET", "/api/agents/\(id)")
    }

    func createAgent(_ body: CreateAgentRequest) async throws(APIError) -> AgentView {
        try await request("POST", "/api/agents", body: body)
    }

    /// 整份替换：MCP / Skill 权限也在里面，没改的要原样带上，不然就被收回了。
    func updateAgent(id: String, _ body: UpdateAgentRequest) async throws(APIError) -> AgentDetail {
        try await request("PUT", "/api/agents/\(id)", body: body)
    }

    func deleteAgent(id: String) async throws(APIError) {
        let _: EmptyResponse = try await request("DELETE", "/api/agents/\(id)")
    }

    func pinAgent(id: String, pinned: Bool) async throws(APIError) -> AgentView {
        try await request("PUT", "/api/agents/\(id)/pin", body: PinAgentRequest(pinned: pinned))
    }
}

/// POST /api/providers/:id/test 的返回：测完之后的 Provider 和这次的结果。
public struct TestedProvider: Decodable, Sendable {
    public let provider: ProviderView
    public let result: TestProviderResponse
}
