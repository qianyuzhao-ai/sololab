import { t } from "../i18n/index.ts";

/**
 * Coding 输入框的占位文本（2026-11-08 定）：
 * - 模型回复中：提示 Enter 和 ⌘Enter 分别做什么，跟着「后续消息处理方式」偏好变；
 * - 新聊天（还没有任何对话）：「描述任务或提出问题」；
 * - 会话里、模型已经回复完：「输入 / 以使用命令」。
 */
export function composerPlaceholder({
  running,
  hasConversation,
  followUp,
}: {
  /** 模型正在回复。 */
  running: boolean;
  /** 会话里已经有对话。 */
  hasConversation: boolean;
  /** 偏好里「后续消息处理方式」：steer 是 Enter 直接发送（引导对话），queue 是 Enter 排队。 */
  followUp: "steer" | "queue";
}) {
  if (running) {
    return followUp === "queue"
      ? t("coding.composer.placeholder.runningQueue")
      : t("coding.composer.placeholder.runningSteer");
  }
  return hasConversation
    ? t("coding.composer.placeholder.conversation")
    : t("coding.composer.placeholder.new");
}
