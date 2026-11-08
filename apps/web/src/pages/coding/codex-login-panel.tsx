import { ChevronDown, CodeXml, KeyRound, Monitor } from "lucide-react";
import { type FormEvent, type ReactNode, useId } from "react";
import { Alert, AlertDescription } from "../../components/ui/alert.tsx";
import { Button } from "../../components/ui/button.tsx";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "../../components/ui/collapsible.tsx";
import { Field, FieldLabel } from "../../components/ui/field.tsx";
import { Input } from "../../components/ui/input.tsx";
import { Spinner } from "../../components/ui/spinner.tsx";

export function CodexLoginPanel({
  busy,
  waiting,
  error,
  localLoginStatus,
  onReuseLocalLogin,
  onChatgpt,
  onCancel,
  onApiKey,
}: {
  busy: boolean;
  waiting: boolean;
  error?: string;
  localLoginStatus?: string;
  onReuseLocalLogin: () => void;
  onChatgpt: () => void;
  onCancel: () => void;
  onApiKey: (key: string) => void;
}) {
  const keyId = useId();
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || waiting) return;
    const form = event.currentTarget;
    const key = String(new FormData(form).get("apiKey") ?? "").trim();
    form.reset();
    if (key) onApiKey(key);
  }

  return (
    <CodexLoginFrame>
      <div className="flex flex-col gap-3">
        {waiting ? (
          <div className="flex flex-col items-center gap-3 text-center">
            <p
              role="status"
              className="flex items-center justify-center gap-2 text-sm text-muted-foreground"
            >
              <Spinner aria-hidden="true" className="motion-reduce:animate-none" />
              请在浏览器里完成 ChatGPT 登录
            </p>
            <Button
              type="button"
              variant="outline"
              className="w-full"
              disabled={busy}
              onClick={onCancel}
            >
              取消登录
            </Button>
          </div>
        ) : (
          <>
            <Button type="button" size="lg" disabled={busy} onClick={onChatgpt}>
              使用 ChatGPT 登录
            </Button>
            <Button
              type="button"
              variant="outline"
              size="lg"
              disabled={busy}
              onClick={onReuseLocalLogin}
            >
              <Monitor aria-hidden="true" />
              复用本机 Codex 登录
            </Button>
            {localLoginStatus && (
              <Alert>
                <AlertDescription role="status">{localLoginStatus}</AlertDescription>
              </Alert>
            )}
            <Collapsible>
              <CollapsibleTrigger asChild>
                <Button
                  type="button"
                  variant="outline"
                  size="lg"
                  className="group w-full"
                  disabled={busy}
                >
                  <KeyRound aria-hidden="true" />
                  使用 API Key
                  <ChevronDown
                    aria-hidden="true"
                    className="text-muted-foreground group-aria-expanded:rotate-180"
                  />
                </Button>
              </CollapsibleTrigger>
              <CollapsibleContent>
                <form className="flex flex-col gap-3 pt-4" onSubmit={submit}>
                  <Field>
                    <FieldLabel htmlFor={keyId}>OpenAI API Key</FieldLabel>
                    <Input
                      id={keyId}
                      name="apiKey"
                      type="password"
                      autoComplete="off"
                      spellCheck={false}
                      placeholder="sk-…"
                      required
                      disabled={busy}
                    />
                  </Field>
                  <Button type="submit" variant="secondary" disabled={busy}>
                    使用 API Key 登录
                  </Button>
                </form>
              </CollapsibleContent>
            </Collapsible>
          </>
        )}
        {error && (
          <Alert variant="destructive" role="alert">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}
      </div>
    </CodexLoginFrame>
  );
}

export function CodexLoginFrame({ children }: { children: ReactNode }) {
  const titleId = useId();
  return (
    <div className="flex min-h-0 flex-1 overflow-y-auto px-6 py-8">
      <section aria-labelledby={titleId} className="m-auto flex w-full max-w-90 flex-col gap-6">
        <header className="flex flex-col items-center gap-3 text-center">
          <span className="grid size-12 place-items-center rounded-xl bg-muted text-foreground">
            <CodeXml aria-hidden="true" className="size-6" />
          </span>
          <div className="flex flex-col gap-1">
            <h1 id={titleId} className="text-2xl font-semibold">
              登录 Codex
            </h1>
            <p className="text-sm text-muted-foreground">连接账号，在 Coding 工作台中开始对话。</p>
          </div>
        </header>

        {children}
      </section>
    </div>
  );
}
