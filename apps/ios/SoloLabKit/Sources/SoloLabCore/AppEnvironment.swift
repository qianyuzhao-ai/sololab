import Foundation

/// App 连的是哪套服务端：本地、staging，以后还有 production。
///
/// 值来自 Info.plist 里的 `SoloLabAPIBase`、`SoloLabEnvironment` 两项，
/// 它们又是从 apps/ios/Config/*.xcconfig 填进去的。Xcode 顶部切换 Scheme，就换了一套。
public struct AppEnvironment: Equatable, Sendable {
    /// 给人看的名字，比如「本地」「Staging」。
    public let name: String
    /// 服务端地址，比如 http://localhost:8787
    public let apiBase: URL

    public init(name: String, apiBase: URL) {
        self.name = name
        self.apiBase = apiBase
    }

    public enum LoadError: Error, Equatable {
        case missing(String)
        case badURL(String)
    }

    /// 从 Info.plist 的内容读出来。单独拆出来是为了测试时能传假的字典。
    public init(infoDictionary info: [String: Any]) throws(LoadError) {
        guard let name = info["SoloLabEnvironment"] as? String, !name.isEmpty else {
            throw .missing("SoloLabEnvironment")
        }
        guard let raw = info["SoloLabAPIBase"] as? String, !raw.isEmpty else {
            throw .missing("SoloLabAPIBase")
        }
        guard let url = URL(string: raw), let scheme = url.scheme, ["http", "https"].contains(scheme),
              url.host() != nil
        else {
            throw .badURL(raw)
        }
        self.init(name: name, apiBase: url)
    }

    /// 当前 App 的环境。配置漏了直接崩：这是打包配置错了，越早发现越好。
    public static let current: AppEnvironment = {
        do {
            return try AppEnvironment(infoDictionary: Bundle.main.infoDictionary ?? [:])
        } catch {
            fatalError("Info.plist 里的环境配置不对：\(error)。检查 apps/ios/Config 下的 xcconfig 有没有挂上。")
        }
    }()
}
