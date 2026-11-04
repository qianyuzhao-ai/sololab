import { describe, expect, it } from "vitest";
import { buildOtpEmail, sendWithResend } from "../src/email.ts";

describe("验证码邮件", () => {
  const mail = buildOtpEmail("SoloLab <login@example.com>", "you@example.com", "482916");

  it("正文里有验证码，标题里没有（免得锁屏通知直接露出来）", () => {
    expect(mail.text).toContain("482916");
    expect(mail.html).toContain("482916");
    expect(mail.subject).not.toContain("482916");
  });

  it("按 Resend 的格式发出去：收件人是数组，带上 Bearer", async () => {
    let sent: { url: string; init: RequestInit } | undefined;
    const fakeFetch = (async (url: string, init: RequestInit) => {
      sent = { url, init };
      return new Response(JSON.stringify({ id: "1" }), { status: 200 });
    }) as unknown as typeof fetch;

    await sendWithResend("re_test", mail, fakeFetch);
    if (!sent) throw new Error("没有发出请求");
    expect(sent.url).toBe("https://api.resend.com/emails");
    expect((sent.init.headers as Record<string, string>).authorization).toBe("Bearer re_test");
    expect(JSON.parse(String(sent.init.body)).to).toEqual(["you@example.com"]);
  });

  it("Resend 拒绝时抛错，不假装发出去了", async () => {
    const fakeFetch = (async () =>
      new Response('{"message":"domain not verified"}', {
        status: 403,
      })) as unknown as typeof fetch;
    await expect(sendWithResend("re_test", mail, fakeFetch)).rejects.toThrow("邮件发送失败");
  });
});
