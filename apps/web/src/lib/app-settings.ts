import { isDesktop } from "./platform.ts";
import { getPreferences } from "./preferences.ts";

export async function readAutostart(): Promise<boolean> {
  if (!isDesktop) return false;
  return (await import("@tauri-apps/plugin-autostart")).isEnabled();
}
export async function changeAutostart(enabled: boolean): Promise<boolean> {
  const plugin = await import("@tauri-apps/plugin-autostart");
  await (enabled ? plugin.enable() : plugin.disable());
  return plugin.isEnabled();
}
export async function allowNotifications(): Promise<boolean> {
  if (isDesktop) {
    const plugin = await import("@tauri-apps/plugin-notification");
    return (await plugin.isPermissionGranted()) || (await plugin.requestPermission()) === "granted";
  }
  return "Notification" in window && (await Notification.requestPermission()) === "granted";
}
export async function notifyTask(title: string, needsReply: boolean): Promise<void> {
  if (!getPreferences().notifications) return;
  const body = needsReply
    ? "任务需要你回复，请打开 SoloLab 查看。"
    : "任务已完成，请打开 SoloLab 查看。";
  if (isDesktop) {
    const plugin = await import("@tauri-apps/plugin-notification");
    if (await plugin.isPermissionGranted()) plugin.sendNotification({ title, body });
  } else if ("Notification" in window && Notification.permission === "granted") {
    const notification = new Notification(title, { body });
    notification.onclick = () => {
      window.focus();
      notification.close();
    };
  }
}
