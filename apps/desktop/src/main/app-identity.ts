/**
 * 开发版和装在「应用程序」里的正式版要分开：名字不同，数据目录不同。
 *
 * 为什么：「只能开一个」的锁（requestSingleInstanceLock）是按数据目录算的。两个都叫 SoloLab 的话，
 * 开着正式版就起不来开发版。V1 正是要用正式版写 SoloLab，同时跑开发版看改动，所以必须分开。
 *
 * 分开的：数据目录（会话发起方记录、内置浏览器的登录状态这些）。
 * 共用的：Codex 运行时（路径是写死的 app.sololab.desktop/codex，见 index.ts），不用下载两份。
 *
 * 必须在用到 app.getPath("userData") 之前、也在 requestSingleInstanceLock 之前调用。
 */
import { join } from "node:path";
import { app } from "electron";

export function setAppIdentity(): void {
  const name = app.isPackaged ? "SoloLab" : "SoloLab Dev";
  app.setName(name);
  app.setPath("userData", join(app.getPath("appData"), name));
}
