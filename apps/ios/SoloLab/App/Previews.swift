import Foundation
import SoloLabCore

extension AppEnvironment {
    /// Preview 用的假环境，不会真的连网。
    static let preview = AppEnvironment(name: "Preview", apiBase: URL(string: "http://localhost:8787")!)
}
