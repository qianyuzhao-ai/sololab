import { useNavigate, useRouter } from "@tanstack/react-router";
import { ChevronLeftIcon } from "lucide-react";
import { useEffect, useState } from "react";
import { CodeInput } from "../components/code-input.tsx";
import { Button } from "../components/ui/button.tsx";
import { Spinner } from "../components/ui/spinner.tsx";
import { authClient } from "../lib/auth-client.ts";
import {
  OTP_ALLOWED_ATTEMPTS,
  type OtpStatus,
  otpErrorStatus,
  RESEND_COOLDOWN_MS,
  safeRedirect,
  secondsUntil,
  sendErrorMessage,
} from "../lib/login-flow.ts";
import { CenteredPage } from "./login-page.tsx";

/** 每秒刷新一次的当前时间，给倒计时用。 */
function useNow(): number {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  return now;
}

/** 验证码页：输入中、错误、过期、次数用完。输满 6 位自动提交。 */
export function VerifyPage({ email, redirect }: { email: string; redirect?: string }) {
  const navigate = useNavigate();
  const router = useRouter();
  const now = useNow();
  const [code, setCode] = useState("");
  const [status, setStatus] = useState<OtpStatus>("typing");
  const [attemptsLeft, setAttemptsLeft] = useState(OTP_ALLOWED_ATTEMPTS);
  const [resendAt, setResendAt] = useState(() => Date.now() + RESEND_COOLDOWN_MS);
  const [notice, setNotice] = useState<string>();
  const [resending, setResending] = useState(false);

  async function verify(otp: string) {
    setStatus("verifying");
    const { error } = await authClient.signIn.emailOtp({ email, otp });
    if (!error) {
      await router.invalidate();
      await navigate({ href: safeRedirect(redirect) });
      return;
    }
    const next = otpErrorStatus(error.code);
    if (next === "error") {
      const left = attemptsLeft - 1;
      setAttemptsLeft(left);
      setStatus(left <= 0 ? "locked" : "error");
    } else {
      setStatus(next);
    }
  }

  async function resend() {
    setResending(true);
    const { error } = await authClient.emailOtp.sendVerificationOtp({ email, type: "sign-in" });
    setResending(false);
    if (error) {
      setNotice(sendErrorMessage(error.status));
      return;
    }
    setCode("");
    setStatus("typing");
    setAttemptsLeft(OTP_ALLOWED_ATTEMPTS);
    setResendAt(Date.now() + RESEND_COOLDOWN_MS);
    setNotice("新的验证码已经发出");
  }

  const backToLogin = () => navigate({ to: "/login", search: { redirect } });
  const waitSeconds = secondsUntil(resendAt, now);
  const dead = status === "expired" || status === "locked";

  return (
    <CenteredPage>
      <div className="absolute top-6 left-6">
        <Button
          variant="ghost"
          aria-label="返回"
          title="返回"
          onClick={backToLogin}
          size="icon"
          type="button"
        >
          <ChevronLeftIcon size={20} aria-hidden="true" />
        </Button>
      </div>

      <div className="flex flex-col items-center gap-3">
        <h1 className="m-0 text-2xl font-semibold">输入验证码</h1>
        <p className="m-0 text-muted-foreground">
          已发到 <span className="text-foreground">{email}</span>，10 分钟内有效
        </p>

        <div className="mt-4 mb-2">
          <CodeInput
            value={code}
            onChange={(v) => {
              setCode(v);
              setNotice(undefined);
              if (status === "error") setStatus("typing");
            }}
            onComplete={verify}
            state={status === "error" ? "error" : dead ? "expired" : "default"}
            busy={status === "verifying"}
            autoFocus
          />
        </div>

        <div
          role="status"
          aria-live="polite"
          className="flex min-h-12 flex-col items-center gap-3 text-sm"
        >
          {status === "verifying" && <span className="text-muted-foreground">正在验证…</span>}

          {status === "error" && (
            <span className="flex items-center gap-2">
              <span aria-hidden="true" className="size-1.5 rounded-full bg-status-failed" />
              <span className="text-status-failed">验证码不对，再检查一下</span>
              <span className="text-muted-foreground">· 还能试 {attemptsLeft} 次</span>
            </span>
          )}

          {dead && (
            <>
              <span className="text-foreground">
                {status === "expired"
                  ? "这个验证码过期了，重新发一个吧"
                  : "试太多次了，重新发一个吧"}
              </span>
              <Button onClick={resend} disabled={resending} type="button">
                {resending && <Spinner data-icon="inline-start" />}
                重新发送
              </Button>
            </>
          )}

          {(status === "typing" || status === "error") &&
            (waitSeconds > 0 ? (
              <span className="text-muted-foreground">没收到？{waitSeconds} 秒后可以重新发送</span>
            ) : (
              <Button variant="ghost" onClick={resend} disabled={resending} type="button">
                {resending && <Spinner data-icon="inline-start" />}
                没收到？重新发送
              </Button>
            ))}

          {notice && <span className="text-muted-foreground">{notice}</span>}
        </div>

        <Button type="button" variant="link" onClick={backToLogin} className="mt-4 h-auto p-0">
          换个邮箱
        </Button>
      </div>
    </CenteredPage>
  );
}
