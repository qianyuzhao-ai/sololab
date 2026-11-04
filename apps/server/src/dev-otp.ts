/**
 * 本地开发时的「发邮件」：不真发，打印到日志，再记住最近一次的验证码，
 * 给冒烟脚本通过 /api/dev/last-otp 拿（这个接口挂了 localOnly）。
 *
 * 存在模块变量里就够了：wrangler dev 只跑一个实例。
 */
const lastOtp = new Map<string, string>();

export async function sendOtpToLog(email: string, otp: string): Promise<void> {
  lastOtp.set(email.toLowerCase(), otp);
  console.log(`[本地] ${email} 的登录验证码：${otp}`);
}

export function readLastOtp(email: string): string | undefined {
  return lastOtp.get(email.toLowerCase());
}
