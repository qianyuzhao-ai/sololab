import type { ProviderView } from "@sololab/protocol";
import { Link } from "@tanstack/react-router";
import { useState } from "react";
import { Button } from "../../components/button.tsx";
import { Dialog } from "../../components/dialog.tsx";
import { IconButton } from "../../components/icon-button.tsx";
import { MoreIcon } from "../../components/icons.tsx";
import { Menu } from "../../components/menu.tsx";
import { ApiError } from "../../lib/api.ts";
import { detailLine, kindInitial, type StatusTone, statusLine } from "../../lib/provider-labels.ts";
import { useProviderActions, useProviders } from "../../lib/use-providers.ts";
import { ProviderDialog } from "./provider-dialog.tsx";

const toneClass: Record<StatusTone, string> = {
  done: "bg-status-done",
  failed: "bg-status-failed",
  neutral: "bg-fg-muted",
};

/** 设置 → 模型 Provider：列表、添加、编辑、删除、测试连接。 */
export function ProvidersPage() {
  const { data: providers, isPending, isError, refetch } = useProviders();
  const { update, remove, test } = useProviderActions();
  const [editing, setEditing] = useState<ProviderView | "new" | null>(null);
  const [deleting, setDeleting] = useState<ProviderView | null>(null);
  const [deleteError, setDeleteError] = useState<string>();

  return (
    <div className="flex flex-col gap-5">
      <header className="flex items-center gap-4">
        <div className="flex flex-1 flex-col gap-1">
          <h1 className="m-0 text-headline font-semibold">模型 Provider</h1>
          <p className="m-0 text-fg-muted">
            agent 用的模型从这里来。可以接多个，每个 agent 单独选。
          </p>
        </div>
        <Button onClick={() => setEditing("new")}>添加 Provider</Button>
      </header>

      {isPending && <p className="text-fg-muted">正在加载…</p>}

      {isError && (
        <div className="flex items-center gap-3 rounded-lg bg-surface px-5 py-4">
          <span className="flex-1 text-status-failed">列表没加载出来</span>
          <Button variant="secondary" onClick={() => refetch()}>
            重试
          </Button>
        </div>
      )}

      {providers && providers.length === 0 && (
        <div className="flex flex-col items-center gap-3 rounded-lg bg-surface px-6 py-10 text-center">
          <p className="m-0 text-title">还没有 Provider</p>
          <p className="m-0 text-fg-muted">接一个模型，agent 才能开始干活。</p>
          <Button onClick={() => setEditing("new")}>添加 Provider</Button>
        </div>
      )}

      {providers && providers.length > 0 && (
        <ul className="m-0 list-none overflow-hidden rounded-lg bg-surface p-0">
          {providers.map((p) => {
            const status = statusLine(p);
            const testingThis = test.isPending && test.variables === p.id;
            return (
              <li
                key={p.id}
                className="flex items-center gap-3.5 border-border border-t py-4 pr-3 pl-5 first:border-t-0"
              >
                <span
                  aria-hidden="true"
                  className="flex size-10 shrink-0 items-center justify-center rounded-md bg-surface-2 text-title"
                >
                  {kindInitial(p.kind)}
                </span>
                <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <div className="flex items-center gap-2">
                    <span className="truncate text-body">{p.name}</span>
                    {p.isDefault && (
                      <span className="rounded-sm bg-accent-soft px-1.5 text-caption">默认</span>
                    )}
                  </div>
                  <span className="truncate text-footnote text-fg-muted">{detailLine(p)}</span>
                  <Link
                    to="/settings/providers/$providerId/prices"
                    params={{ providerId: p.id }}
                    className="self-start py-1 text-footnote text-accent hover:underline"
                  >
                    模型单价
                  </Link>
                  <span className="flex items-center gap-1.5 text-caption">
                    <span
                      aria-hidden="true"
                      className={`size-1.5 rounded-full ${toneClass[status.tone]}`}
                    />
                    <span
                      className={status.tone === "failed" ? "text-status-failed" : "text-fg-muted"}
                    >
                      {testingThis ? "正在测试…" : status.text}
                    </span>
                  </span>
                </div>
                <Menu
                  trigger={
                    <IconButton label={`${p.name} 的更多操作`}>
                      <MoreIcon />
                    </IconButton>
                  }
                  items={[
                    { label: "编辑", onSelect: () => setEditing(p) },
                    { label: "测试连接", onSelect: () => test.mutate(p.id) },
                    {
                      label: "设为默认",
                      disabled: p.isDefault,
                      onSelect: () => update.mutate({ id: p.id, body: { isDefault: true } }),
                    },
                    { label: "删除", danger: true, onSelect: () => setDeleting(p) },
                  ]}
                />
              </li>
            );
          })}
        </ul>
      )}

      <p className="m-0 text-caption text-fg-muted">
        Key 加密保存在服务端，任何界面都只显示末尾 4 位。
      </p>

      <ProviderDialog
        open={editing !== null}
        onOpenChange={(open) => !open && setEditing(null)}
        provider={editing && editing !== "new" ? editing : undefined}
        onDelete={(p) => {
          setEditing(null);
          setDeleting(p);
        }}
      />

      <Dialog
        size="s"
        open={deleting !== null}
        onOpenChange={(open) => {
          if (!open) {
            setDeleting(null);
            setDeleteError(undefined);
          }
        }}
        title={`删除「${deleting?.name ?? ""}」？`}
        description={`保存的 Key 会一起删掉，没法恢复。${deleting?.isDefault && (providers?.length ?? 0) > 1 ? "它是默认 Provider，删掉后剩下最早加的那个会成为默认。" : ""}`}
        footer={
          <div className="ml-auto flex gap-3">
            <Button variant="secondary" onClick={() => setDeleting(null)}>
              取消
            </Button>
            <Button
              variant="danger"
              loading={remove.isPending}
              onClick={async () => {
                if (!deleting) return;
                try {
                  await remove.mutateAsync(deleting.id);
                  setDeleting(null);
                } catch (e) {
                  setDeleteError(e instanceof ApiError ? e.message : "没删掉，稍后再试");
                }
              }}
            >
              删除
            </Button>
          </div>
        }
      >
        {deleteError && <p className="m-0 text-footnote text-status-failed">{deleteError}</p>}
      </Dialog>
    </div>
  );
}
