import ExpoModulesCore
import Foundation
#if canImport(ActivityKit)
import ActivityKit
#endif

public final class SoloLabLiveActivityModule: Module {
  private var observationTasks: [Task<Void, Never>] = []
  private var observedActivityIds = Set<String>()
  private var cachedPushToStartToken: String?

  public func definition() -> ModuleDefinition {
    Name("SoloLabLiveActivity")

    Events("onPushToStartToken", "onActivityPushToken")

    OnCreate {
      self.startGlobalObservers()
    }

    OnDestroy {
      for task in self.observationTasks {
        task.cancel()
      }
      self.observationTasks.removeAll()
      self.observedActivityIds.removeAll()
    }

    Function("areActivitiesEnabled") { () -> Bool in
      #if canImport(ActivityKit)
      if #available(iOS 16.2, *) {
        return ActivityAuthorizationInfo().areActivitiesEnabled
      }
      #endif
      return false
    }

    Function("getPushToStartToken") { () -> String? in
      #if canImport(ActivityKit)
      if #available(iOS 17.2, *) {
        if let tokenData = Activity<SoloLabTaskAttributes>.pushToStartToken {
          let hex = Self.hexString(from: tokenData)
          self.cachedPushToStartToken = hex
          return hex
        }
      }
      #endif
      return self.cachedPushToStartToken
    }

    Function("getActiveActivityTokens") { () -> [[String: String]] in
      var results: [[String: String]] = []
      #if canImport(ActivityKit)
      if #available(iOS 16.2, *) {
        for activity in Activity<SoloLabTaskAttributes>.activities where activity.activityState == .active {
          self.observeActivityPushTokensIfNeeded(activity)
          if let tokenData = activity.pushToken {
            results.append([
              "sessionId": activity.attributes.sessionId,
              "activityId": activity.id,
              "token": Self.hexString(from: tokenData)
            ])
          }
        }
      }
      #endif
      return results
    }

    AsyncFunction("startOrUpdateActivity") { (attributesDict: [String: String], stateDict: [String: Any]) -> String? in
      #if canImport(ActivityKit)
      if #available(iOS 16.2, *) {
        guard ActivityAuthorizationInfo().areActivitiesEnabled else {
          return nil
        }
        guard let sessionId = attributesDict["sessionId"], !sessionId.isEmpty else {
          return nil
        }
        let hostName = attributesDict["hostName"] ?? "Mac"
        let projectName = attributesDict["projectName"] ?? "SoloLab"
        let contentState = Self.parseContentState(stateDict)
        let content = ActivityContent(state: contentState, staleDate: nil)

        if let existing = Activity<SoloLabTaskAttributes>.activities.first(where: {
          $0.attributes.sessionId == sessionId && $0.activityState == .active
        }) {
          self.observeActivityPushTokensIfNeeded(existing)
          await existing.update(content)
          return existing.id
        }

        let attributes = SoloLabTaskAttributes(
          sessionId: sessionId,
          hostName: hostName,
          projectName: projectName
        )
        do {
          let created = try Activity.request(
            attributes: attributes,
            content: content,
            pushType: .token
          )
          self.observeActivityPushTokensIfNeeded(created)
          return created.id
        } catch {
          return nil
        }
      }
      #endif
      return nil
    }

    AsyncFunction("endActivity") { (sessionId: String, stateDict: [String: Any]?) in
      #if canImport(ActivityKit)
      if #available(iOS 16.2, *) {
        let matching = Activity<SoloLabTaskAttributes>.activities.filter {
          $0.attributes.sessionId == sessionId && $0.activityState == .active
        }
        for activity in matching {
          if let stateDict {
            let finalState = Self.parseContentState(stateDict)
            let finalContent = ActivityContent(state: finalState, staleDate: nil)
            await activity.end(
              finalContent,
              dismissalPolicy: .after(Date().addingTimeInterval(60))
            )
          } else {
            await activity.end(nil, dismissalPolicy: .immediate)
          }
        }
      }
      #endif
    }
  }

  private func startGlobalObservers() {
    #if canImport(ActivityKit)
    if #available(iOS 17.2, *) {
      let pushToStartTask = Task { [weak self] in
        for await tokenData in Activity<SoloLabTaskAttributes>.pushToStartTokenUpdates {
          guard let self, !Task.isCancelled else { break }
          let hex = Self.hexString(from: tokenData)
          self.cachedPushToStartToken = hex
          self.sendEvent("onPushToStartToken", ["token": hex])
        }
      }
      observationTasks.append(pushToStartTask)
    }

    if #available(iOS 16.2, *) {
      for existing in Activity<SoloLabTaskAttributes>.activities {
        observeActivityPushTokensIfNeeded(existing)
      }
      let updatesTask = Task { [weak self] in
        for await activity in Activity<SoloLabTaskAttributes>.activityUpdates {
          guard let self, !Task.isCancelled else { break }
          self.observeActivityPushTokensIfNeeded(activity)
        }
      }
      observationTasks.append(updatesTask)
    }
    #endif
  }

  #if canImport(ActivityKit)
  @available(iOS 16.2, *)
  private func observeActivityPushTokensIfNeeded(_ activity: Activity<SoloLabTaskAttributes>) {
    let activityId = activity.id
    if observedActivityIds.contains(activityId) {
      return
    }
    observedActivityIds.insert(activityId)

    let sessionId = activity.attributes.sessionId
    let tokenTask = Task { [weak self] in
      for await tokenData in activity.pushTokenUpdates {
        guard let self, !Task.isCancelled else { break }
        let hex = Self.hexString(from: tokenData)
        self.sendEvent("onActivityPushToken", [
          "sessionId": sessionId,
          "activityId": activityId,
          "token": hex
        ])
      }
    }
    observationTasks.append(tokenTask)
  }

  @available(iOS 16.2, *)
  private static func parseContentState(_ dict: [String: Any]) -> SoloLabTaskAttributes.ContentState {
    let title = (dict["title"] as? String) ?? "Coding 任务"
    let phase = (dict["phase"] as? String) ?? "running"
    let stepText = (dict["stepText"] as? String) ?? "正在执行…"
    let completedSteps = (dict["completedSteps"] as? NSNumber)?.intValue ?? (dict["completedSteps"] as? Int) ?? 0
    let totalSteps = (dict["totalSteps"] as? NSNumber)?.intValue ?? (dict["totalSteps"] as? Int) ?? 0
    return SoloLabTaskAttributes.ContentState(
      title: title,
      phase: phase,
      stepText: stepText,
      completedSteps: max(0, completedSteps),
      totalSteps: max(0, totalSteps)
    )
  }
  #endif

  private static func hexString(from data: Data) -> String {
    data.map { String(format: "%02x", $0) }.joined()
  }
}
