import { type ProviderModel, SaveProviderModel } from "@sololab/protocol";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Dialog } from "../../components/dialog.tsx";
import { Select } from "../../components/select.tsx";
import { TextField } from "../../components/text-field.tsx";
import { Button } from "../../components/ui/button.tsx";
import { Spinner } from "../../components/ui/spinner.tsx";
import { providersApi } from "../../lib/api.ts";

export function ProviderModelForm({
  providerId,
  model,
  onClose,
}: {
  providerId: string;
  model?: ProviderModel;
  onClose: () => void;
}) {
  const client = useQueryClient();
  const [draft, setDraft] = useState({
    id: model?.id ?? "",
    name: model?.name ?? "",
    contextWindow: model?.contextWindow?.toString() ?? "",
    maxOutputTokens: model?.maxOutputTokens?.toString() ?? "",
    toolCalling: encode(model?.toolCalling),
    vision: encode(model?.vision),
    reasoning: encode(model?.reasoning),
    jsonOutput: encode(model?.jsonOutput),
  });
  const [error, setError] = useState("");
  const save = useMutation({
    mutationFn: (value: SaveProviderModel) => providersApi.saveModel(providerId, value),
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: ["providers"] });
      onClose();
    },
  });
  function set(key: keyof typeof draft, value: string) {
    setDraft((d) => ({ ...d, [key]: value }));
    setError("");
  }
  return (
    <Dialog
      open
      title={model ? "编辑模型资料" : "添加模型"}
      onOpenChange={(open) => !open && !save.isPending && onClose()}
      description="手动填写的资料会保留，刷新模型列表不会覆盖。"
    >
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          const parsed = SaveProviderModel.safeParse({
            ...model,
            ...draft,
            name: draft.name.trim() || null,
            contextWindow: draft.contextWindow ? Number(draft.contextWindow) : null,
            maxOutputTokens: draft.maxOutputTokens ? Number(draft.maxOutputTokens) : null,
            ...Object.fromEntries(
              ["toolCalling", "vision", "reasoning", "jsonOutput"].map((k) => [
                k,
                decode(draft[k as "toolCalling"]),
              ]),
            ),
          });
          if (!parsed.success) {
            setError("请输入模型 ID；token 上限必须为正整数。");
            return;
          }
          save.mutate(parsed.data);
        }}
      >
        <fieldset
          disabled={save.isPending}
          className="m-0 flex min-w-0 flex-col gap-4 border-0 p-0"
        >
          <TextField
            label="模型 ID"
            value={draft.id}
            required
            readOnly={!!model}
            onChange={(e) => set("id", e.target.value)}
            maxLength={128}
          />
          <TextField
            label="显示名称"
            value={draft.name}
            onChange={(e) => set("name", e.target.value)}
            maxLength={120}
          />
          <div className="grid gap-3 sm:grid-cols-2">
            <TextField
              label="上下文长度（token）"
              type="number"
              min="1"
              step="1"
              placeholder="未知"
              value={draft.contextWindow}
              onChange={(e) => set("contextWindow", e.target.value)}
            />
            <TextField
              label="最大输出（token）"
              type="number"
              min="1"
              step="1"
              placeholder="未知"
              value={draft.maxOutputTokens}
              onChange={(e) => set("maxOutputTokens", e.target.value)}
            />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            {(
              [
                ["toolCalling", "工具调用"],
                ["vision", "视觉理解"],
                ["reasoning", "推理"],
                ["jsonOutput", "JSON 输出"],
              ] as const
            ).map(([key, label]) => (
              <Select
                key={key}
                label={label}
                value={draft[key]}
                onChange={(e) => set(key, e.target.value)}
                options={[
                  { value: "unknown", label: "未知" },
                  { value: "yes", label: "支持" },
                  { value: "no", label: "不支持" },
                ]}
              />
            ))}
          </div>
          {(error || save.error) && (
            <p role="alert" className="m-0 text-sm text-status-failed">
              {error || save.error?.message}
            </p>
          )}
          <div className="flex justify-end gap-3">
            <Button variant="outline" onClick={onClose} disabled={save.isPending} type="button">
              取消
            </Button>
            <Button type="submit" disabled={save.isPending}>
              {save.isPending && <Spinner data-icon="inline-start" />}
              保存资料
            </Button>
          </div>
        </fieldset>
      </form>
    </Dialog>
  );
}
function encode(value: boolean | null | undefined) {
  return value === true ? "yes" : value === false ? "no" : "unknown";
}
function decode(value: string) {
  return value === "yes" ? true : value === "no" ? false : null;
}
