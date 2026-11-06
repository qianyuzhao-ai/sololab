import type { ProviderKind, ProviderView } from "@sololab/protocol";
import type { FormEvent } from "react";
import { Dialog } from "../../components/dialog.tsx";
import { Button } from "../../components/ui/button.tsx";
import { Spinner } from "../../components/ui/spinner.tsx";
import { ProviderFields, useProviderForm } from "./provider-form.tsx";

export interface ProviderDialogProps {
  open: boolean;
  initialKind?: ProviderKind;
  onOpenChange: (open: boolean) => void;
  /** 传了就是编辑，没传就是新加。 */
  provider?: ProviderView;
  /** 编辑时点「删除这个 Provider」。 */
  onDelete?: (provider: ProviderView) => void;
}

/** 添加 / 编辑 Provider 的弹窗。表单本身和引导页共用，见 provider-form.tsx。 */
export function ProviderDialog({
  open,
  onOpenChange,
  provider,
  onDelete,
  initialKind,
}: ProviderDialogProps) {
  const form = useProviderForm({ provider, resetKey: open, initialKind });

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (await form.save()) onOpenChange(false);
  }

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={provider ? `编辑 ${provider.name}` : "添加 Provider"}
      description={
        provider ? undefined : "用你自己的 API Key。Key 加密保存，界面上只显示末尾 4 位。"
      }
    >
      <form id="provider-form" onSubmit={submit}>
        <ProviderFields form={form} />
      </form>

      <div className="flex items-center gap-3 pt-2">
        {provider && onDelete ? (
          <Button
            type="button"
            variant="link"
            onClick={() => onDelete(provider)}
            className="mr-auto h-auto p-0 text-destructive"
          >
            删除这个 Provider
          </Button>
        ) : (
          <span className="mr-auto" />
        )}
        <Button
          variant="outline"
          onClick={form.runTest}
          title={form.testHint}
          disabled={form.testing || !form.canTest}
          type="button"
        >
          {form.testing && <Spinner data-icon="inline-start" />}
          测试连接
        </Button>
        <Button type="submit" form="provider-form" disabled={form.saving || !form.canSave}>
          {form.saving && <Spinner data-icon="inline-start" />}
          保存
        </Button>
      </div>
    </Dialog>
  );
}
