import { useNavigate } from "@tanstack/react-router";
import { type FormEvent, type ReactNode, useState } from "react";
import { AuthButton } from "../components/auth-button.tsx";
import { TextField } from "../components/text-field.tsx";
import { Button } from "../components/ui/button.tsx";
import { Spinner } from "../components/ui/spinner.tsx";
import { authClient } from "../lib/auth-client.ts";
import { isEmail, sendErrorMessage } from "../lib/login-flow.ts";
import { isDesktop } from "../lib/platform.ts";

/** 登录页：Apple、Google（还没接），或者邮箱收验证码。 */
export function LoginPage({ redirect }: { redirect?: string }) {
  const navigate = useNavigate();
  const [email, setEmail] = useState("");
  const [error, setError] = useState<string>();
  const [sending, setSending] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const value = email.trim();
    if (!isEmail(value)) {
      setError("邮箱格式不对，再检查一下");
      return;
    }
    setSending(true);
    const { error } = await authClient.emailOtp.sendVerificationOtp({
      email: value,
      type: "sign-in",
    });
    setSending(false);
    if (error) {
      setError(sendErrorMessage(error.status));
      return;
    }
    await navigate({ to: "/login/verify", search: { email: value, redirect } });
  }

  return (
    <CenteredPage>
      <div className="flex w-[360px] max-w-full flex-col items-center gap-3">
        <h1 className="m-0 text-2xl font-semibold">SoloLab</h1>
        <p className="m-0 text-muted-foreground">一个主 agent 陪你聊，一群 agent 帮你干活</p>

        <div className="mt-5 flex w-full flex-col gap-3">
          <AuthButton provider="apple" disabled title="即将支持" />
          <AuthButton provider="google" disabled title="即将支持" />
        </div>

        <div className="flex w-full items-center gap-3 py-2 text-xs text-muted-foreground">
          <span className="h-px flex-1 bg-border" />或<span className="h-px flex-1 bg-border" />
        </div>

        <form onSubmit={submit} noValidate className="flex w-full flex-col gap-3">
          <TextField
            label="邮箱"
            type="email"
            autoComplete="email"
            placeholder="you@example.com"
            value={email}
            onChange={(e) => {
              setEmail(e.target.value);
              setError(undefined);
            }}
            error={error}
            autoFocus
          />
          <Button type="submit" size="lg" className="w-full" disabled={sending}>
            {sending && <Spinner data-icon="inline-start" />}
            发送验证码
          </Button>
        </form>

        <p className="mt-3 text-xs text-muted-foreground">
          继续即表示你同意《用户协议》和《隐私政策》
        </p>
      </div>
    </CenteredPage>
  );
}

/** 登录相关页面共享居中内容和顶部操作区。 */
export function CenteredPage({
  children,
  backAction,
  windowTitle,
}: {
  children: ReactNode;
  backAction?: ReactNode;
  windowTitle?: string;
}) {
  return (
    <main className="relative flex min-h-dvh items-center justify-center px-4 py-12">
      {(isDesktop || backAction) && (
        <header
          data-tauri-drag-region={isDesktop ? "" : undefined}
          className={`absolute inset-x-0 top-0 z-10 flex h-10.75 items-center ${isDesktop ? "pl-24" : "pl-4"} ${windowTitle ? "border-b border-border bg-background select-none" : ""}`}
        >
          {backAction}
          {windowTitle && (
            <span data-tauri-drag-region className="text-sm text-muted-foreground">
              {windowTitle}
            </span>
          )}
        </header>
      )}
      {children}
    </main>
  );
}
