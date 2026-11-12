// swift-tools-version: 6.2
// SoloLabKit：iOS App 里不碰界面的代码（协议、网络、状态、缓存）。
// 这里的代码只 import Foundation 这类框架，不 import SwiftUI，
// 所以在 Mac 命令行里 `swift test` 就能直接跑测试，不用开模拟器。
import PackageDescription

let package = Package(
    name: "SoloLabKit",
    platforms: [.iOS(.v26), .macOS(.v26)],
    products: [
        .library(name: "SoloLabProtocol", targets: ["SoloLabProtocol"]),
        .library(name: "SoloLabCore", targets: ["SoloLabCore"]),
    ],
    targets: [
        // 协议的数据结构。第 2 块起由 packages/protocol 的 pnpm schema 生成。
        .target(name: "SoloLabProtocol"),
        // 网络、连接、状态。依赖协议。
        .target(name: "SoloLabCore", dependencies: ["SoloLabProtocol"]),
        .testTarget(name: "SoloLabProtocolTests", dependencies: ["SoloLabProtocol", "Fixtures"]),
        .testTarget(name: "SoloLabCoreTests", dependencies: ["SoloLabCore", "Fixtures"]),
        // 测试用的小工具：找到仓库根目录的 fixtures/（两端共用的样例）
        .target(name: "Fixtures", path: "Tests/Fixtures"),
    ],
    swiftLanguageModes: [.v6]
)
