import { useEffect, useState } from "react";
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
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "../../components/ui/dialog.tsx";
import { Input } from "../../components/ui/input.tsx";
import { projectDisplayName } from "../../lib/coding/project-grouping.ts";

export type DeleteProjectTarget = {
  path: string;
  activeCount: number;
  archivedCount: number;
};

export function DeleteProjectDialog({
  target,
  onOpenChange,
  onConfirm,
}: {
  target?: DeleteProjectTarget;
  onOpenChange: (open: boolean) => void;
  onConfirm: (path: string) => void;
}) {
  const hasConversations = Boolean(target && (target.activeCount > 0 || target.archivedCount > 0));

  return (
    <AlertDialog open={Boolean(target)} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>删除项目</AlertDialogTitle>
          <AlertDialogDescription asChild>
            <div className="space-y-2 text-sm text-muted-foreground">
              <p>
                确定要删除项目{" "}
                <strong className="font-medium text-foreground">
                  {target ? projectDisplayName(target.path) : ""}
                </strong>{" "}
                吗？
              </p>
              {target && hasConversations ? (
                <p>
                  这将永久删除该项目下的{" "}
                  <strong className="font-medium text-foreground">
                    {target.activeCount} 个活跃对话
                  </strong>
                  {target.archivedCount > 0 && (
                    <>
                      {" "}
                      和{" "}
                      <strong className="font-medium text-foreground">
                        {target.archivedCount} 个已归档对话
                      </strong>
                    </>
                  )}
                  。本地文件夹和代码不会被删除。
                </p>
              ) : (
                <p>该项目下暂无对话，将直接从项目列表中移除。本地文件夹和代码不会被删除。</p>
              )}
            </div>
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>取消</AlertDialogCancel>
          <AlertDialogAction
            variant="destructive"
            onClick={() => {
              if (target) onConfirm(target.path);
            }}
          >
            删除
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

export function RenameSessionDialog({
  open,
  initialTitle,
  onOpenChange,
  onSave,
}: {
  open: boolean;
  initialTitle: string;
  onOpenChange: (open: boolean) => void;
  onSave: (title: string) => void;
}) {
  const [value, setValue] = useState(initialTitle);

  useEffect(() => {
    if (open) setValue(initialTitle);
  }, [open, initialTitle]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <form
          onSubmit={(event) => {
            event.preventDefault();
            onSave(value);
            onOpenChange(false);
          }}
        >
          <DialogHeader>
            <DialogTitle>重命名对话</DialogTitle>
          </DialogHeader>
          <div className="py-4">
            <Input
              autoFocus
              value={value}
              onFocus={(event) => event.currentTarget.select()}
              onChange={(event) => setValue(event.target.value)}
              placeholder="输入新标题（留空恢复默认标题）"
              aria-label="对话标题"
            />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              取消
            </Button>
            <Button type="submit">保存</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
