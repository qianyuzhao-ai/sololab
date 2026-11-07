import { MAX_SKILL_DOCUMENT_BYTES, type SkillView } from "@sololab/protocol";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { Dialog } from "../../components/dialog.tsx";
import { SkillCard } from "../../components/skill-card.tsx";
import { TextArea } from "../../components/text-area.tsx";
import { Button } from "../../components/ui/button.tsx";
import { skillApi } from "../../lib/api.ts";

const template = "---\nname: \ndescription: \n---\n\n";

export function SkillSection() {
  const client = useQueryClient();
  const query = useQuery({ queryKey: ["skills"], queryFn: skillApi.list });
  const [draft, setDraft] = useState<{ id?: string; markdown: string }>();
  const [removing, setRemoving] = useState<SkillView>();
  const [fileError, setFileError] = useState<string>();
  const fileInput = useRef<HTMLInputElement>(null);
  const refresh = () => client.invalidateQueries({ queryKey: ["skills"] });
  const edit = useMutation({
    mutationFn: skillApi.get,
    onSuccess: (skill) => openEditor(skill),
  });
  const save = useMutation({
    mutationFn: (input: { id?: string; markdown: string }) =>
      skillApi.save(input.markdown, input.id),
    onSuccess: async () => {
      await refresh();
      setDraft(undefined);
    },
  });
  const toggle = useMutation({
    mutationFn: ({ id, enabled }: { id: string; enabled: boolean }) => skillApi.toggle(id, enabled),
    onSuccess: refresh,
  });
  const remove = useMutation({
    mutationFn: skillApi.remove,
    onSuccess: async () => {
      await refresh();
      await client.invalidateQueries({ queryKey: ["agent"] });
      setRemoving(undefined);
    },
  });
  const busy = edit.isPending || save.isPending || remove.isPending || toggle.isPending;
  const error = query.error ?? edit.error ?? toggle.error;

  function openEditor(input: { id?: string; markdown: string }) {
    save.reset();
    setFileError(undefined);
    setDraft(input);
  }

  async function importFile(file?: File) {
    if (!file) return;
    if (!/\.md$/i.test(file.name)) {
      setFileError("请选择 .md 文件");
      return;
    }
    if (file.size > MAX_SKILL_DOCUMENT_BYTES) {
      setFileError("Skill 文件过大，正文最多 64 KB");
      return;
    }
    try {
      openEditor({ markdown: await file.text() });
    } catch {
      setFileError("读不到这个文件，请重新选择");
    }
  }

  return (
    <section aria-label="Skill 管理" className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="m-0 text-muted-foreground text-sm">给 agent 写一份说明，需要时再加载。</p>
        <div className="flex gap-2">
          <input
            ref={fileInput}
            type="file"
            accept=".md"
            hidden
            onChange={(event) => {
              const file = event.currentTarget.files?.[0];
              event.currentTarget.value = "";
              void importFile(file);
            }}
          />
          <Button
            type="button"
            variant="outline"
            disabled={busy}
            onClick={() => fileInput.current?.click()}
          >
            导入 .md
          </Button>
          <Button type="button" disabled={busy} onClick={() => openEditor({ markdown: template })}>
            新建 Skill
          </Button>
        </div>
      </div>
      {(error || fileError) && (
        <p className="m-0 text-sm text-status-failed" role="alert">
          {error?.message ?? fileError}
        </p>
      )}
      {query.isPending && (
        <p className="m-0 text-muted-foreground text-sm" role="status">
          正在读取 Skill…
        </p>
      )}
      {query.data?.skills.length === 0 && (
        <p className="m-0 rounded-md bg-muted px-4 py-3 text-muted-foreground text-sm">
          还没有 Skill。可以新建一份，或导入已有的 SKILL.md。
        </p>
      )}
      <ul className="m-0 flex list-none flex-col gap-3 p-0">
        {query.data?.skills.map((skill) => (
          <SkillCard
            key={skill.id}
            skill={skill}
            busy={busy}
            onEdit={() => edit.mutate(skill.id)}
            onToggle={(enabled) => toggle.mutate({ id: skill.id, enabled })}
            onRemove={() => {
              remove.reset();
              setRemoving(skill);
            }}
          />
        ))}
      </ul>
      <Dialog
        size="m"
        open={!!draft}
        onOpenChange={(open) => {
          if (!open && !save.isPending) setDraft(undefined);
        }}
        title={draft?.id ? "编辑 Skill" : "新建 Skill"}
        description="在顶部填写 name 和 description，接着写正文。"
        footer={
          <div className="ml-auto flex gap-3">
            <Button
              type="button"
              variant="outline"
              disabled={save.isPending}
              onClick={() => setDraft(undefined)}
            >
              取消
            </Button>
            <Button
              type="button"
              disabled={save.isPending || !draft?.markdown.trim()}
              onClick={() => draft && save.mutate(draft)}
            >
              {save.isPending ? "正在保存…" : "保存"}
            </Button>
          </div>
        }
      >
        <TextArea
          label="SKILL.md"
          value={draft?.markdown ?? ""}
          spellCheck={false}
          disabled={save.isPending}
          maxLength={MAX_SKILL_DOCUMENT_BYTES}
          onChange={(event) => setDraft({ id: draft?.id, markdown: event.target.value })}
          error={save.error?.message}
        />
      </Dialog>
      <Dialog
        size="s"
        open={!!removing}
        onOpenChange={(open) => {
          if (!open && !remove.isPending) setRemoving(undefined);
        }}
        title={`删除「${removing?.name ?? ""}」？`}
        description="会同时取消所有 agent 对这份 Skill 的使用权限。"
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
              {remove.isPending ? "正在删除…" : "删除"}
            </Button>
          </div>
        }
      >
        {remove.error && (
          <p className="m-0 text-sm text-status-failed" role="alert">
            {remove.error.message}
          </p>
        )}
      </Dialog>
    </section>
  );
}
