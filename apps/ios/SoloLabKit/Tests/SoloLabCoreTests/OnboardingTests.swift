import SoloLabCore
import SoloLabProtocol
import Testing

@Suite("引导和 Provider 的规则")
struct OnboardingTests {
    func provider(_ id: String, status: ProviderStatus = .ok, models: [String] = ["m1", "m2"],
                  isDefault: Bool = false, defaultModel: String? = nil, baseUrl: String? = nil) -> ProviderView {
        ProviderView(id: id, kind: .deepseek, name: id, baseUrl: baseUrl, keyHint: "sk-…abcd", models: models,
                     defaultModel: defaultModel, isDefault: isDefault, status: status, createdAt: 0)
    }

    @Test("从哪一步开始", arguments: [
        (false, false, Onboarding.Step.welcome),
        (false, true, .provider),
        (true, false, .profile),
        (true, true, .agent),
    ])
    func start(hasProvider: Bool, hasProfile: Bool, step: Onboarding.Step) {
        #expect(Onboarding.start(OnboardingState(hasProvider: hasProvider, hasProfile: hasProfile)) == step)
    }

    @Test("有主 agent 就算做完")
    func complete() {
        #expect(!Onboarding.isComplete(OnboardingState(hasProvider: true, hasProfile: true)))
        #expect(Onboarding.isComplete(OnboardingState(hasProvider: true, hasProfile: true, primaryAgentId: "a")))
    }

    @Test("能选的模型只来自测试通过的 Provider；默认选默认 Provider 的默认模型")
    func models() {
        let list = [provider("bad", status: .failed), provider("p1"), provider("p2", isDefault: true, defaultModel: "m2")]
        #expect(Onboarding.modelChoices(list).map(\.id) == ["p1::m1", "p1::m2", "p2::m1", "p2::m2"])
        #expect(Onboarding.defaultChoice(list)?.id == "p2::m2")
        #expect(Onboarding.defaultChoice([provider("p1")])?.id == "p1::m1")
        #expect(Onboarding.defaultChoice([provider("x", status: .unknown)]) == nil)
    }

    @Test("Provider 列表的两行说明")
    func lines() {
        #expect(ProviderPresentation.detailLine(provider("p")) == "官方接口 · sk-…abcd")
        #expect(ProviderPresentation.detailLine(provider("p", baseUrl: "https://relay.example.com/v1")) == "relay.example.com · sk-…abcd")
        #expect(ProviderPresentation.statusLine(provider("p")).text == "正常 · 2 个模型")
        var failed = provider("p", status: .failed)
        failed.lastError = .unauthorized
        #expect(ProviderPresentation.statusLine(failed).text == "连接失败 · Key 不对或没有权限")
    }
}
