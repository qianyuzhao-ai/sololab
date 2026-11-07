import type { LocalMcpView } from "@sololab/protocol";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Dialog } from "../../components/dialog.tsx";
import { TextArea } from "../../components/text-area.tsx";
import { TextField } from "../../components/text-field.tsx";
import { Button } from "../../components/ui/button.tsx";
import { Switch } from "../../components/ui/switch.tsx";
import { localMcpApi } from "../../lib/api.ts";
import { type LocalConfig, type LocalDraft, localMcp, mcpErrorText } from "../../lib/local-mcp.ts";
import { isDesktop } from "../../lib/platform.ts";
import { useLocalMcp } from "../../lib/use-local-mcp.tsx";

export function LocalMcpSection() {
  const { owner, publish, error } = useLocalMcp();
  const client = useQueryClient();
  const online = useQuery({ queryKey: ["local-mcp"], queryFn: localMcpApi.list });
  const local = useQuery({
    queryKey: ["local-mcp-config", owner],
    queryFn: () => localMcp.list(owner),
    enabled: isDesktop,
  });
  const [editing, setEditing] = useState<LocalConfig | "new">();
  const [removing, setRemoving] = useState<LocalConfig>();
  const refresh = async () => {
    await publish();
    await client.invalidateQueries({ queryKey: ["local-mcp-config", owner] });
    await client.invalidateQueries({ queryKey: ["local-mcp"] });
  };
  const remove = useMutation({
    mutationFn: (id: string) => localMcp.remove(owner, id),
    onSuccess: async () => {
      await refresh();
      setRemoving(undefined);
    },
  });
  const stored = local.data ?? [];
  const servers = online.data?.servers ?? [];
  const others = servers.filter((server) => !stored.some((config) => config.id === server.id));
  const failure = online.error ?? local.error;
  return (
    <section aria-label="本机 MCP" className="flex flex-col gap-3 border-border border-t pt-4">
      <header className="flex items-start justify-between gap-3">
        <div>
          <h2 className="m-0 text-lg font-semibold">本机 MCP</h2>
          <p className="mt-1 mb-0 text-sm text-muted-foreground">
            {isDesktop
              ? "工具在配置它的 Mac 上运行。"
              : "在 SoloLab 的 Mac 客户端添加和编辑本机连接。"}
          </p>
        </div>
        {isDesktop && (
          <Button
            type="button"
            onClick={() => setEditing("new")}
            disabled={!local.data || stored.length >= 20}
          >
            添加本机连接
          </Button>
        )}
      </header>
      {(failure || error) && (
        <p role="alert" className="m-0 text-sm text-status-failed">
          {failure ? mcpErrorText(failure) : error}
        </p>
      )}
      {(online.isPending || (isDesktop && local.isPending)) && (
        <p role="status" className="m-0 text-sm text-muted-foreground">
          正在读取本机连接…
        </p>
      )}
      {online.data && !stored.length && !others.length && (
        <p className="m-0 rounded-md bg-muted p-4 text-sm text-muted-foreground">
          还没有本机 MCP 连接。
        </p>
      )}
      {stored.map((config) => (
        <LocalServerRow
          key={config.id}
          server={
            servers.find((item) => item.id === config.id) ?? {
              ...config,
              deviceId: "",
              deviceName: "这台 Mac",
              online: false,
            }
          }
          actions={
            <>
              <Button type="button" variant="outline" size="sm" onClick={() => setEditing(config)}>
                编辑本机连接
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => {
                  remove.reset();
                  setRemoving(config);
                }}
              >
                删除本机连接
              </Button>
            </>
          }
        />
      ))}
      {others.map((server) => (
        <LocalServerRow key={server.id} server={server} />
      ))}
      {editing && (
        <LocalMcpEditor
          owner={owner}
          existing={editing === "new" ? undefined : editing}
          onClose={() => setEditing(undefined)}
          onSaved={async () => {
            await refresh();
            setEditing(undefined);
          }}
        />
      )}
      <Dialog
        size="s"
        open={!!removing}
        onOpenChange={(open) => {
          if (!open && !remove.isPending) setRemoving(undefined);
        }}
        title={`删除「${removing?.name ?? ""}」？`}
        description="会停掉本机进程并取消所有 agent 对这个连接的使用权限。"
        footer={
          <div className="ml-auto flex gap-3">
            <Button
              type="button"
              variant="outline"
              disabled={remove.isPending}
              onClick={() => setRemoving(undefined)}
            >
              取消
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={remove.isPending}
              onClick={() => removing && remove.mutate(removing.id)}
            >
              删除
            </Button>
          </div>
        }
      >
        {remove.error && (
          <p role="alert" className="text-sm text-status-failed">
            {mcpErrorText(remove.error)}
          </p>
        )}
      </Dialog>
    </section>
  );
}

function LocalServerRow({ server, actions }: { server: LocalMcpView; actions?: React.ReactNode }) {
  return (
    <article className="flex flex-col gap-2 rounded-md border border-border bg-muted p-4">
      <h3 className="m-0 text-base font-semibold">{server.name}</h3>
      <p className="m-0 text-sm text-muted-foreground">
        {server.deviceName} · {server.online ? "在线" : "离线"} ·{" "}
        {server.enabled ? "已启用" : "已停用"} · {server.tools.length} 个工具
      </p>
      {server.tools.length > 0 && (
        <details>
          <summary className="cursor-pointer text-sm text-primary">查看工具</summary>
          <ul className="my-2 space-y-1 ps-5 text-sm">
            {server.tools.map((tool) => (
              <li key={tool.name}>
                {tool.name}
                {tool.confirm ? " · 每次确认" : ""}
              </li>
            ))}
          </ul>
        </details>
      )}
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </article>
  );
}

function LocalMcpEditor({
  owner,
  existing,
  onClose,
  onSaved,
}: {
  owner: string;
  existing?: LocalConfig;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const [name, setName] = useState(existing?.name ?? "");
  const [command, setCommand] = useState(existing?.command ?? "");
  const [args, setArgs] = useState(existing?.args.join("\n") ?? "");
  const [env, setEnv] = useState("");
  const [enabled, setEnabled] = useState(existing?.enabled ?? true);
  const [confirmations, setConfirmations] = useState(existing?.confirmations ?? {});
  const save = useMutation({
    mutationFn: () => {
      const draft: LocalDraft = {
        id: existing?.id,
        name,
        command,
        args: args ? args.split("\n") : [],
        enabled,
        confirmations,
      };
      if (env.trim()) {
        const parsed: unknown = JSON.parse(env);
        if (
          typeof parsed !== "object" ||
          !parsed ||
          Array.isArray(parsed) ||
          Object.values(parsed).some((v) => typeof v !== "string")
        ) {
          throw new Error("环境变量应是 JSON 对象，值必须是字符串");
        }
        draft.env = parsed as Record<string, string>;
      }
      return localMcp.save(owner, draft);
    },
    onSuccess: onSaved,
  });

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !save.isPending) onClose();
      }}
      title={existing ? "编辑本机 MCP" : "添加本机 MCP"}
      description="命令会在这台 Mac 上运行。密钥请填写到环境变量中。"
    >
      <form
        className="flex flex-col gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          if (!save.isPending) save.mutate();
        }}
      >
        <fieldset
          disabled={save.isPending}
          className="m-0 flex min-w-0 flex-col gap-3 border-0 p-0"
        >
          <TextField
            label="连接名称"
            value={name}
            required
            maxLength={40}
            onChange={(e) => setName(e.target.value)}
          />
          <TextField
            label="命令"
            value={command}
            required
            placeholder="例如 npx"
            onChange={(e) => setCommand(e.target.value)}
          />
          <TextArea
            label="参数"
            value={args}
            helper="每行一个参数，路径有空格时也不用加引号。"
            onChange={(e) => setArgs(e.target.value)}
          />
          <TextArea
            label="环境变量 JSON"
            value={env}
            placeholder={'{"TOKEN":"…"}'}
            autoComplete="off"
            helper={
              existing?.envNames.length
                ? `已保存 ${existing.envNames.join("、")}。留空保留，填写 {} 可清空。`
                : "值保存在这台 Mac 的钥匙串。"
            }
            onChange={(e) => setEnv(e.target.value)}
          />
          <div className="flex items-center justify-between gap-3">
            <span className="text-sm">启用此连接</span>
            <Switch aria-label="启用此连接" checked={enabled} onCheckedChange={setEnabled} />
          </div>
          {existing?.tools.length ? (
            <div className="flex flex-col gap-2">
              <p className="m-0 text-sm font-semibold">每次调用前确认</p>
              {existing.tools.map((tool) => (
                <div key={tool.name} className="flex items-center justify-between gap-3">
                  <span className="break-all text-sm">{tool.name}</span>
                  <Switch
                    aria-label={`调用 ${tool.name} 前确认`}
                    checked={confirmations[tool.name] ?? tool.confirm}
                    onCheckedChange={(checked) =>
                      setConfirmations((old) => ({ ...old, [tool.name]: checked }))
                    }
                  />
                </div>
              ))}
            </div>
          ) : null}
        </fieldset>
        {save.error && (
          <p role="alert" className="m-0 text-sm text-status-failed">
            {mcpErrorText(save.error)}
          </p>
        )}
        <div className="flex justify-end gap-3">
          <Button type="button" variant="outline" disabled={save.isPending} onClick={onClose}>
            取消
          </Button>
          <Button type="submit" disabled={save.isPending}>
            {save.isPending ? "正在保存…" : enabled ? "保存并连接" : "保存"}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
