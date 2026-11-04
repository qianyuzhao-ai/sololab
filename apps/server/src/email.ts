/**
 * 发登录验证码邮件，走 Resend 的接口。
 *
 * 直接用 fetch 调 REST 接口，不装 Resend 的 SDK：只用到「发一封信」这一个功能。
 * 本地开发不走这里，验证码打印在日志里（见 dev-otp.ts）。
 */

export interface OtpEmail {
  from: string;
  to: string;
  subject: string;
  text: string;
  html: string;
}

/** 验证码邮件的内容。验证码不放在标题里，免得锁屏通知上就能看到。 */
export function buildOtpEmail(from: string, to: string, otp: string): OtpEmail {
  return {
    from,
    to,
    subject: "你的 SoloLab 登录验证码",
    text: `你的登录验证码是 ${otp}，10 分钟内有效。\n\n如果不是你本人在登录，忽略这封邮件就好。`,
    html: [
      "<div style=\"font-family:-apple-system,BlinkMacSystemFont,'PingFang SC',sans-serif;font-size:15px;line-height:1.6;color:#18181a\">",
      "<p>你的 SoloLab 登录验证码是：</p>",
      `<p style="font-size:28px;font-weight:600;letter-spacing:6px;margin:16px 0">${otp}</p>`,
      "<p>10 分钟内有效。如果不是你本人在登录，忽略这封邮件就好。</p>",
      "</div>",
    ].join(""),
  };
}

/**
 * 发出去。失败时抛错，错误会出现在 Worker 日志里。
 *
 * 注意：Better Auth 会把这个错误吞掉，接口照样返回成功（它故意这么做，免得别人
 * 从返回结果判断邮箱存不存在）。所以发信失败时登录页不会报错，用户只能点「重新发送」。
 * 排查时看 `wrangler tail --env staging`。
 *
 * 日志里不写验证码，也不写 API Key。
 */
export async function sendWithResend(
  apiKey: string,
  email: OtpEmail,
  fetchImpl: typeof fetch = fetch,
): Promise<void> {
  const res = await fetchImpl("https://api.resend.com/emails", {
    method: "POST",
    headers: { authorization: `Bearer ${apiKey}`, "content-type": "application/json" },
    body: JSON.stringify({ ...email, to: [email.to] }),
  });
  if (!res.ok) {
    const detail = (await res.text()).slice(0, 300);
    console.error(`Resend 发信失败（${res.status}）：${detail}`);
    throw new Error("邮件发送失败");
  }
}
