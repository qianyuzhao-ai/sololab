import Foundation
import Security

/// 存登录 token 的地方。真机和模拟器用钥匙串，测试用内存版。
public protocol TokenStore: Sendable {
    func load() -> String?
    func save(_ token: String?)
}

/// 钥匙串：iOS 加密保存，App 删掉重装前都在。跟 Mac 端一样，token 不放 UserDefaults（那是明文）。
public struct KeychainTokenStore: TokenStore {
    let service: String
    let account: String

    /// account 按环境分开：本地和 staging 的账号不是同一个，切 Scheme 不会串号。
    public init(service: String = "ai.sololab.SoloLab", account: String) {
        self.service = service
        self.account = account
    }

    private var query: [String: Any] {
        [kSecClass as String: kSecClassGenericPassword,
         kSecAttrService as String: service,
         kSecAttrAccount as String: account]
    }

    public func load() -> String? {
        var q = query
        q[kSecReturnData as String] = true
        q[kSecMatchLimit as String] = kSecMatchLimitOne
        var out: CFTypeRef?
        guard SecItemCopyMatching(q as CFDictionary, &out) == errSecSuccess, let data = out as? Data else {
            return nil
        }
        return String(data: data, encoding: .utf8)
    }

    public func save(_ token: String?) {
        SecItemDelete(query as CFDictionary)
        guard let token else { return }
        var q = query
        q[kSecValueData as String] = Data(token.utf8)
        // 开机后第一次解锁之前读不到；之后锁屏也能读（以后后台刷新要用）
        q[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlock
        SecItemAdd(q as CFDictionary, nil)
    }
}

/// 测试和 Preview 用。
public final class InMemoryTokenStore: TokenStore, @unchecked Sendable {
    private let lock = NSLock()
    private var token: String?

    public init(_ token: String? = nil) { self.token = token }

    public func load() -> String? { lock.withLock { token } }
    public func save(_ token: String?) { lock.withLock { self.token = token } }
}
