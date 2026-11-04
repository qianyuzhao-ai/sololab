/**
 * 登录流程里不依赖界面的小逻辑，单独放出来方便测试。
 */

/** 验证码位数、最多能试几次、多久后能重发。跟服务端 src/auth.ts 保持一致。 */
export const OTP_LENGTH = 6;
export const OTP_ALLOWED_ATTEMPTS = 5;
export const RESEND_COOLDOWN_MS = 60_000;

/** 验证码页的几种状态，对应设计稿「输入中 / 错误 / 过期」，再加一个次数用完。 */
export type OtpStatus = "typing" | "verifying" | "error" | "expired" | "locked";

/** 把服务端的错误码翻成验证码页的状态。认不出的错误按「验证码不对」处理。 */
export function otpErrorStatus(
  code: string | undefined,
): Exclude<OtpStatus, "typing" | "verifying"> {
  switch (code) {
    case "OTP_EXPIRED":
      return "expired";
    case "TOO_MANY_ATTEMPTS":
      return "locked";
    default:
      return "error";
  }
}

/** 发验证码失败时给用户看的话。429 是服务端限流（同一个 IP 一分钟最多发 3 次）。 */
export function sendErrorMessage(status: number): string {
  if (status === 429) return "发得太频繁了，等一分钟再试";
  return "验证码没发出去，稍后再试";
}

/** 只留数字，最多 6 位。粘贴「482 916」这种带空格的也能用。 */
export function normalizeCode(input: string): string {
  return input.replace(/\D/g, "").slice(0, OTP_LENGTH);
}

/** 离能重发还有几秒，向上取整，最小 0。 */
export function secondsUntil(at: number, now: number): number {
  return Math.max(0, Math.ceil((at - now) / 1000));
}

/** 简单检查邮箱格式。真正有没有这个邮箱，以收没收到验证码为准。 */
export function isEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());
}

/**
 * 登录后要回到的页面。只接受站内路径，防止被人拼一个外部网址骗用户跳过去。
 */
export function safeRedirect(target: unknown): string {
  if (typeof target !== "string") return "/";
  if (!target.startsWith("/") || target.startsWith("//") || target.startsWith("/\\")) return "/";
  if (target.startsWith("/login")) return "/";
  return target;
}
