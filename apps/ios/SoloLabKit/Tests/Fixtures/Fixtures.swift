import Foundation

/// 仓库根目录 fixtures/ 下的共用样例（TS 和 Swift 用同一批）。说明见 fixtures/README.md。
public enum Fixtures {
    /// 这个文件在 apps/ios/SoloLabKit/Tests/Fixtures/，往上 5 层是仓库根目录。
    public static let root: URL = URL(filePath: #filePath)
        .deletingLastPathComponent() // Fixtures
        .deletingLastPathComponent() // Tests
        .deletingLastPathComponent() // SoloLabKit
        .deletingLastPathComponent() // ios
        .deletingLastPathComponent() // apps
        .deletingLastPathComponent() // 仓库根目录
        .appending(path: "fixtures")

    /// 某个子目录下所有 .json 文件，按文件名排序。
    public static func files(in folder: String) throws -> [URL] {
        let dir = root.appending(path: folder)
        return try FileManager.default.contentsOfDirectory(at: dir, includingPropertiesForKeys: nil)
            .filter { $0.pathExtension == "json" }
            .sorted { $0.lastPathComponent < $1.lastPathComponent }
    }

    public static func text(_ url: URL) throws -> String {
        try String(contentsOf: url, encoding: .utf8)
    }
}
