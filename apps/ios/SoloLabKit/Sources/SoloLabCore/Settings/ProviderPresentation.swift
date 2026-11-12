import Foundation
import SoloLabProtocol

/// Provider 在界面上怎么显示。照 apps/web/src/lib/provider-labels.ts。
public enum ProviderPresentation {
    /// 引导页和添加页里的四张厂商卡片，顺序跟 Mac 一样。
    public static let kinds: [ProviderKind] = [.deepseek, .openai, .anthropic, .openaiCompatible]

    public static func label(_ kind: ProviderKind) -> String {
        switch kind {
        case .deepseek: "DeepSeek"
        case .openai: "OpenAI"
        case .anthropic: "Claude"
        case .openaiCompatible: "中转站"
        case .unrecognized(let raw): raw
        }
    }

    public static func errorText(_ code: ProviderErrorCode) -> String {
        switch code {
        case .unauthorized: "Key 不对或没有权限"
        case .unreachable: "连不上这个地址"
        case .badResponse: "返回的不是模型列表"
        case .badBaseUrl: "Base URL 要以 https:// 开头"
        case .unrecognized: "连接出错了"
        }
    }

    /// 列表第二行：官方接口还是中转站地址，加上 Key 提示。
    public static func detailLine(_ p: ProviderView) -> String {
        let host = p.baseUrl.flatMap { URL(string: $0)?.host() }
        return "\(host ?? "官方接口") · \(p.keyHint)"
    }

    public enum Tone: Sendable { case done, failed, neutral }

    /// 列表第三行：连接状态。
    public static func statusLine(_ p: ProviderView) -> (tone: Tone, text: String) {
        switch p.status {
        case .ok: (.done, "正常 · \(p.models.count) 个模型")
        case .failed: (.failed, "连接失败 · \(p.lastError.map(errorText) ?? "原因未知")")
        default: (.neutral, "还没测试过")
        }
    }
}

/// 引导流程里不依赖界面的逻辑。照 apps/web/src/lib/onboarding.ts。
public enum Onboarding {
    public static let steps = ["欢迎", "模型", "关于你", "第一个 agent"]

    public enum Step: Hashable, Sendable { case welcome, provider, profile, agent, done }

    /// 引导做完了没有：有主 agent 就算做完。
    public static func isComplete(_ state: OnboardingState) -> Bool { state.primaryAgentId != nil }

    /// 中途退出，下次从缺的那一步接着走。「关于你」能跳过，没填就再给一次机会。
    public static func start(_ state: OnboardingState) -> Step {
        if !state.hasProvider { return state.hasProfile ? .provider : .welcome }
        if !state.hasProfile { return .profile }
        return .agent
    }

    public struct ModelChoice: Hashable, Sendable, Identifiable {
        public let providerId: String
        public let providerName: String
        public let model: String
        public var id: String { "\(providerId)::\(model)" }
        public var ref: ModelRef { ModelRef(providerId: providerId, model: model) }
    }

    /// 能选的模型：只列测试连接成功过的 Provider 下的模型。
    public static func modelChoices(_ providers: [ProviderView]) -> [ModelChoice] {
        providers.filter { $0.status == .ok }.flatMap { p in
            p.models.map { ModelChoice(providerId: p.id, providerName: p.name, model: $0) }
        }
    }

    /// 默认选中：默认 Provider 的默认模型；没有就选第一个能用的。
    public static func defaultChoice(_ providers: [ProviderView]) -> ModelChoice? {
        let choices = modelChoices(providers)
        if let def = providers.first(where: { $0.isDefault && $0.status == .ok && $0.defaultModel != nil }),
           let hit = choices.first(where: { $0.providerId == def.id && $0.model == def.defaultModel }) {
            return hit
        }
        return choices.first
    }
}
