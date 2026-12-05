/**
 * 桌面端系统通知在主进程、预加载脚本和界面（apps/web）之间共享的类型定义。
 *
 * 只放纯类型，不依赖 Node 或 Electron，让前端渲染进程也能安全引用。
 */

export type DesktopNotificationKind = "completed" | "failed" | "permission" | "decision" | "test";

export type DesktopNotificationInput = {
  /** 同一类通知的去重与关闭标识，比如 `session:<id>` 或 `perm:<requestId>`。 */
  tag?: string;
  kind: DesktopNotificationKind;
  title: string;
  subtitle?: string;
  body: string;
  /** 关联的 Coding 会话 ID，点击通知时用来跳回对应对话。 */
  sessionId?: string;
  /** 界面当前是否正停留在这一条对话且没被右侧全屏遮住。 */
  isSessionActiveInUi?: boolean;
  /** 为 true 时静音弹出，不播放系统提示音。 */
  silent?: boolean;
  /** 强制弹出（比如设置页测试通知），跳过"窗口在前台且正看当前对话"的抑制判断。 */
  force?: boolean;
  /** 同一个 tag 在本次应用运行期间只弹一次（防止刷新页面重连时重复弹旧审批）。 */
  oncePerTag?: boolean;
};

export type DesktopNotificationResult = {
  shown: boolean;
  reason?: "unsupported" | "focused" | "duplicate";
};

export type DesktopNotificationClickEvent = {
  tag?: string;
  sessionId?: string;
};
