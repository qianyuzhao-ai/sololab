import ActivityKit
import SwiftUI
import WidgetKit

@available(iOS 16.2, *)
private struct PhasePresentation {
  let symbolName: String
  let label: String
  let tint: Color

  static func from(_ phase: String) -> PhasePresentation {
    switch phase {
    case "approval":
      return PhasePresentation(
        symbolName: "exclamationmark.shield.fill",
        label: "等待审批",
        tint: .orange
      )
    case "completed":
      return PhasePresentation(
        symbolName: "checkmark.circle.fill",
        label: "已完成",
        tint: .green
      )
    case "failed":
      return PhasePresentation(
        symbolName: "xmark.octagon.fill",
        label: "执行异常",
        tint: .red
      )
    default:
      return PhasePresentation(
        symbolName: "sparkles",
        label: "执行中",
        tint: .blue
      )
    }
  }
}

@available(iOS 16.2, *)
struct SoloLabLiveActivityWidget: Widget {
  var body: some WidgetConfiguration {
    ActivityConfiguration(for: SoloLabTaskAttributes.self) { context in
      let style = PhasePresentation.from(context.state.phase)
      VStack(alignment: .leading, spacing: 10) {
        HStack(spacing: 8) {
          Image(systemName: style.symbolName)
            .foregroundStyle(style.tint)
            .font(.system(size: 16, weight: .semibold))
          Text(context.attributes.projectName)
            .font(.subheadline.weight(.semibold))
            .lineLimit(1)
          Text("· \(context.attributes.hostName)")
            .font(.caption)
            .foregroundStyle(.secondary)
            .lineLimit(1)
          Spacer()
          Text(style.label)
            .font(.caption.weight(.semibold))
            .foregroundStyle(style.tint)
            .padding(.horizontal, 8)
            .padding(.vertical, 3)
            .background(style.tint.opacity(0.16), in: Capsule())
        }

        Text(context.state.title)
          .font(.subheadline.weight(.medium))
          .lineLimit(1)

        Text(context.state.stepText)
          .font(.caption)
          .foregroundStyle(.secondary)
          .lineLimit(2)

        if context.state.totalSteps > 0 {
          HStack(spacing: 8) {
            ProgressView(
              value: Double(min(context.state.completedSteps, context.state.totalSteps)),
              total: Double(max(1, context.state.totalSteps))
            )
            .tint(style.tint)
            Text("\(context.state.completedSteps)/\(context.state.totalSteps)")
              .font(.caption2.monospacedDigit())
              .foregroundStyle(.secondary)
          }
        }
      }
      .padding(14)
      .activityBackgroundTint(Color(UIColor.secondarySystemBackground))
      .widgetURL(Self.deepLinkUrl(sessionId: context.attributes.sessionId))
    } dynamicIsland: { context in
      let style = PhasePresentation.from(context.state.phase)
      return DynamicIsland {
        DynamicIslandExpandedRegion(.leading) {
          HStack(spacing: 6) {
            Image(systemName: style.symbolName)
              .foregroundStyle(style.tint)
            Text(context.attributes.projectName)
              .font(.subheadline.weight(.semibold))
              .lineLimit(1)
          }
        }
        DynamicIslandExpandedRegion(.trailing) {
          if context.state.totalSteps > 0 {
            Text("\(context.state.completedSteps)/\(context.state.totalSteps)")
              .font(.subheadline.monospacedDigit().weight(.semibold))
              .foregroundStyle(style.tint)
          } else {
            Text(style.label)
              .font(.caption.weight(.semibold))
              .foregroundStyle(style.tint)
          }
        }
        DynamicIslandExpandedRegion(.bottom) {
          VStack(alignment: .leading, spacing: 6) {
            Text(context.state.title)
              .font(.caption.weight(.semibold))
              .lineLimit(1)
            Text(context.state.stepText)
              .font(.caption2)
              .foregroundStyle(.secondary)
              .lineLimit(1)
            if context.state.totalSteps > 0 {
              ProgressView(
                value: Double(min(context.state.completedSteps, context.state.totalSteps)),
                total: Double(max(1, context.state.totalSteps))
              )
              .tint(style.tint)
            }
          }
        }
      } compactLeading: {
        Image(systemName: style.symbolName)
          .foregroundStyle(style.tint)
      } compactTrailing: {
        if context.state.phase == "approval" {
          Text("审批")
            .font(.caption2.weight(.bold))
            .foregroundStyle(style.tint)
        } else if context.state.totalSteps > 0 {
          Text("\(context.state.completedSteps)/\(context.state.totalSteps)")
            .font(.caption2.monospacedDigit().weight(.semibold))
            .foregroundStyle(style.tint)
        } else {
          Text(style.label)
            .font(.caption2)
            .foregroundStyle(style.tint)
        }
      } minimal: {
        Image(systemName: style.symbolName)
          .foregroundStyle(style.tint)
      }
      .widgetURL(Self.deepLinkUrl(sessionId: context.attributes.sessionId))
    }
  }

  private static func deepLinkUrl(sessionId: String) -> URL? {
    var allowed = CharacterSet.urlPathAllowed
    allowed.remove(charactersIn: "/")
    let encoded = sessionId.addingPercentEncoding(withAllowedCharacters: allowed) ?? sessionId
    return URL(string: "sololab://session/\(encoded)")
  }
}

@main
struct SoloLabLiveActivityBundle: WidgetBundle {
  var body: some Widget {
    if #available(iOS 16.2, *) {
      SoloLabLiveActivityWidget()
    }
  }
}
