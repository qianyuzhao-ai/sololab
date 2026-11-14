import { useId, useState } from "react";
import { Dialog } from "../../components/dialog.tsx";
import { TextField } from "../../components/text-field.tsx";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "../../components/ui/alert-dialog.tsx";
import { Button } from "../../components/ui/button.tsx";
import { Field, FieldDescription, FieldError, FieldLabel } from "../../components/ui/field.tsx";
import { Textarea } from "../../components/ui/textarea.tsx";
import { ToggleGroup, ToggleGroupItem } from "../../components/ui/toggle-group.tsx";
import {
  type McpDraft,
  type SkillDraft,
  validateMcpDraft,
  validateSkillDraft,
} from "../../lib/coding/codex-plugins.ts";

/** 提交中、出错这两件事每个表单都要管。onSubmit 抛错时把错误显示在表单里，弹窗不关。 */
function useSubmit(onDone: () => void) {
  const [error, setError] = useState<string>();
  const [saving, setSaving] = useState(false);
  const submit = async (check: () => string | undefined, run: () => Promise<void>) => {
    const problem = check();
    if (problem) return setError(problem);
    setError(undefined);
    setSaving(true);
    try {
      await run();
      onDone();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "保存失败，请重试。");
    } finally {
      setSaving(false);
    }
  };
  return { error, setError, saving, submit };
}

function MultilineField({
  label,
  helper,
  value,
  onChange,
  placeholder,
  rows = 3,
}: {
  label: string;
  helper?: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  rows?: number;
}) {
  const id = useId();
  return (
    <Field>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <Textarea
        id={id}
        rows={rows}
        value={value}
        placeholder={placeholder}
        aria-describedby={helper ? `${id}-note` : undefined}
        className="font-mono"
        onChange={(event) => onChange(event.target.value)}
      />
      {helper && <FieldDescription id={`${id}-note`}>{helper}</FieldDescription>}
    </Field>
  );
}

function Footer({
  form,
  saving,
  onCancel,
}: {
  form: string;
  saving: boolean;
  onCancel: () => void;
}) {
  return (
    <>
      <Button type="button" variant="outline" onClick={onCancel}>
        取消
      </Button>
      <Button type="submit" form={form} disabled={saving}>
        {saving ? "正在添加…" : "添加"}
      </Button>
    </>
  );
}

/** 添加 MCP 服务：本机命令或远程地址，写进 ~/.codex/config.toml。 */
export function AddMcpDialog({
  open,
  onOpenChange,
  existing,
  onSubmit,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** 已有的服务名，重名时直接提示。 */
  existing: string[];
  onSubmit: (draft: McpDraft) => Promise<void>;
}) {
  const [transport, setTransport] = useState<McpDraft["transport"]>("stdio");
  const [name, setName] = useState("");
  const [commandLine, setCommandLine] = useState("");
  const [env, setEnv] = useState("");
  const [url, setUrl] = useState("");
  const [token, setToken] = useState("");
  const reset = () => {
    setTransport("stdio");
    setName("");
    setCommandLine("");
    setEnv("");
    setUrl("");
    setToken("");
  };
  const close = (next: boolean) => {
    if (!next) {
      reset();
      form.setError(undefined);
    }
    onOpenChange(next);
  };
  const form = useSubmit(() => close(false));
  const draft = (): McpDraft =>
    transport === "stdio"
      ? { name, transport, commandLine, env }
      : { name, transport, url, bearerTokenEnvVar: token };
  return (
    <Dialog
      open={open}
      onOpenChange={close}
      title="添加 MCP 服务"
      description="写进 ~/.codex/config.toml，命令行里的 Codex 也会用到。"
      footer={<Footer form="add-mcp" saving={form.saving} onCancel={() => close(false)} />}
    >
      <form
        id="add-mcp"
        className="flex flex-col gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          void form.submit(
            () => validateMcpDraft(draft(), existing),
            () => onSubmit(draft()),
          );
        }}
      >
        <ToggleGroup
          type="single"
          variant="outline"
          aria-label="连接方式"
          value={transport}
          onValueChange={(value) => value && setTransport(value as McpDraft["transport"])}
        >
          <ToggleGroupItem value="stdio">本机命令</ToggleGroupItem>
          <ToggleGroupItem value="http">远程</ToggleGroupItem>
        </ToggleGroup>
        <TextField
          label="名字"
          helper="英文字母、数字、- 和 _，比如 github。"
          value={name}
          autoFocus
          onChange={(event) => setName(event.target.value)}
        />
        {transport === "stdio" ? (
          <>
            <TextField
              label="命令"
              helper="启动这个服务的整行命令，含空格的参数用引号包起来。"
              placeholder="npx -y @modelcontextprotocol/server-github"
              className="font-mono"
              value={commandLine}
              onChange={(event) => setCommandLine(event.target.value)}
            />
            <MultilineField
              label="环境变量（可选）"
              helper="一行一个，写成 KEY=VALUE。"
              placeholder="GITHUB_TOKEN=..."
              value={env}
              onChange={setEnv}
            />
          </>
        ) : (
          <>
            <TextField
              label="URL"
              placeholder="https://example.com/mcp"
              className="font-mono"
              value={url}
              onChange={(event) => setUrl(event.target.value)}
            />
            <TextField
              label="token 环境变量（可选）"
              helper="服务要 Bearer token 时，填存 token 的环境变量名。要 OAuth 登录的，添加后在列表里点「登录」。"
              className="font-mono"
              value={token}
              onChange={(event) => setToken(event.target.value)}
            />
          </>
        )}
        {form.error && <FieldError>{form.error}</FieldError>}
      </form>
    </Dialog>
  );
}

/** 新建 Skill：生成 ~/.codex/skills/<名字>/SKILL.md。 */
export function CreateSkillDialog({
  open,
  onOpenChange,
  onSubmit,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSubmit: (draft: SkillDraft) => Promise<void>;
}) {
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [body, setBody] = useState("");
  const close = (next: boolean) => {
    if (!next) {
      setName("");
      setDescription("");
      setBody("");
      form.setError(undefined);
    }
    onOpenChange(next);
  };
  const form = useSubmit(() => close(false));
  const draft = { name, description, body };
  return (
    <Dialog
      open={open}
      onOpenChange={close}
      title="新建 Skill"
      description="放在 ~/.codex/skills/ 下，所有项目都能用。"
      footer={<Footer form="create-skill" saving={form.saving} onCancel={() => close(false)} />}
    >
      <form
        id="create-skill"
        className="flex flex-col gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          void form.submit(
            () => validateSkillDraft(draft),
            () => onSubmit(draft),
          );
        }}
      >
        <TextField
          label="名字"
          helper="小写英文字母、数字和 -，同时是文件夹名，比如 fix-bug。"
          value={name}
          autoFocus
          onChange={(event) => setName(event.target.value)}
        />
        <TextField
          label="说明"
          helper="一句话说清楚它做什么、什么时候用。Codex 靠这句话决定要不要用它。"
          value={description}
          onChange={(event) => setDescription(event.target.value)}
        />
        <MultilineField
          label="正文（可选）"
          helper="具体步骤和注意事项，Markdown 格式。以后也可以直接改 SKILL.md。"
          rows={8}
          value={body}
          onChange={setBody}
        />
        {form.error && <FieldError>{form.error}</FieldError>}
      </form>
    </Dialog>
  );
}

/** 删除 MCP 服务前确认。 */
export function RemoveMcpDialog({
  name,
  onOpenChange,
  onConfirm,
}: {
  /** 要删的服务名，undefined 时弹窗关着。 */
  name?: string;
  onOpenChange: (open: boolean) => void;
  onConfirm: (name: string) => void;
}) {
  return (
    <AlertDialog open={Boolean(name)} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>删除 MCP 服务？</AlertDialogTitle>
          <AlertDialogDescription>
            「{name}」会从 ~/.codex/config.toml 里删掉，命令行里的 Codex 也用不了它了。
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>取消</AlertDialogCancel>
          <AlertDialogAction variant="destructive" onClick={() => name && onConfirm(name)}>
            删除
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
