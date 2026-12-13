import Foundation
#if canImport(ActivityKit)
import ActivityKit

/// 与 `@sololab/remote-protocol` 中的 `SoloLabLiveActivityAttributes` / `SoloLabLiveActivityContentState`
/// 字段名一一对齐，确保 Mac 端通过 APNs Push-to-Start / Push-to-Update 发送的 JSON 可被 iOS 系统直接解码。
@available(iOS 16.2, *)
public struct SoloLabTaskAttributes: ActivityAttributes {
  public struct ContentState: Codable, Hashable {
    public var title: String
    /// "running" | "approval" | "completed" | "failed"
    public var phase: String
    public var stepText: String
    public var completedSteps: Int
    public var totalSteps: Int

    public init(
      title: String,
      phase: String,
      stepText: String,
      completedSteps: Int,
      totalSteps: Int
    ) {
      self.title = title
      self.phase = phase
      self.stepText = stepText
      self.completedSteps = completedSteps
      self.totalSteps = totalSteps
    }
  }

  public var sessionId: String
  public var hostName: String
  public var projectName: String

  public init(sessionId: String, hostName: String, projectName: String) {
    self.sessionId = sessionId
    self.hostName = hostName
    self.projectName = projectName
  }
}
#endif
