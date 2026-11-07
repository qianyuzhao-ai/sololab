import { type FormEvent, useId } from "react";
import { Button } from "../../components/ui/button.tsx";
import { Input } from "../../components/ui/input.tsx";

export function CodexLoginPanel({
  busy,
  waiting,
  onChatgpt,
  onCancel,
  onApiKey,
}: {
  busy: boolean;
  waiting: boolean;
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
    <section aria-label="登录 Codex" className="flex max-w-sm flex-col items-start gap-4">
      <p className="text-muted-foreground">登录 Codex 以使用 Coding 工作台。</p>
      {waiting ? (
        <div className="flex flex-col items-start gap-2">
          <p role="status">请在浏览器里完成 ChatGPT 登录。</p>
          <Button variant="outline" disabled={busy} onClick={onCancel}>
            取消登录
          </Button>
        </div>
      ) : (
        <Button disabled={busy} onClick={onChatgpt}>
          使用 ChatGPT 登录
        </Button>
      )}
      <form className="flex w-full flex-col items-start gap-2" onSubmit={submit}>
        <label htmlFor={keyId} className="text-sm font-medium">
          OpenAI API Key
        </label>
        <Input
          id={keyId}
          name="apiKey"
          type="password"
          autoComplete="off"
          spellCheck={false}
          required
          disabled={busy || waiting}
        />
        <Button type="submit" variant="outline" disabled={busy || waiting}>
          使用 API Key 登录
        </Button>
      </form>
    </section>
  );
}
