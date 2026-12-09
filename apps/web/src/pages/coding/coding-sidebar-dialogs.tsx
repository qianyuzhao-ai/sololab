import { useEffect, useId, useState } from "react";
import { Dialog } from "../../components/dialog.tsx";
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
import { Input } from "../../components/ui/input.tsx";
import { projectDisplayName } from "../../lib/coding/project-grouping.ts";
import { useT } from "../../lib/i18n/index.ts";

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
  const { t } = useT();
  const hasConversations = Boolean(target && (target.activeCount > 0 || target.archivedCount > 0));

  return (
    <AlertDialog open={Boolean(target)} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{t("coding.sidebar.deleteProject.title")}</AlertDialogTitle>
          <AlertDialogDescription asChild>
            <div className="space-y-2 text-sm text-muted-foreground">
              <p>
                {t("coding.sidebar.deleteProject.confirmPrefix")}
                <strong className="font-medium text-foreground">
                  {target ? projectDisplayName(target.path) : ""}
                </strong>
                {t("coding.sidebar.deleteProject.confirmSuffix")}
              </p>
              {target && hasConversations ? (
                <p>
                  {t("coding.sidebar.deleteProject.impactPrefix")}
                  <strong className="font-medium text-foreground">
                    {t("coding.sidebar.deleteProject.activeCount", { count: target.activeCount })}
                  </strong>
                  {target.archivedCount > 0 && (
                    <>
                      {t("coding.sidebar.deleteProject.and")}
                      <strong className="font-medium text-foreground">
                        {t("coding.sidebar.deleteProject.archivedCount", {
                          count: target.archivedCount,
                        })}
                      </strong>
                    </>
                  )}
                  {t("coding.sidebar.deleteProject.impactSuffix")}
                </p>
              ) : (
                <p>{t("coding.sidebar.deleteProject.emptyDesc")}</p>
              )}
            </div>
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{t("common.cancel")}</AlertDialogCancel>
          <AlertDialogAction
            variant="destructive"
            onClick={() => {
              if (target) onConfirm(target.path);
            }}
          >
            {t("common.delete")}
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
  const { t } = useT();
  const formId = useId();
  const [value, setValue] = useState(initialTitle);

  useEffect(() => {
    if (open) setValue(initialTitle);
  }, [open, initialTitle]);

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      size="s"
      title={t("coding.sidebar.renameSession.title")}
      footer={
        <>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            {t("common.cancel")}
          </Button>
          <Button type="submit" form={formId}>
            {t("common.save")}
          </Button>
        </>
      }
    >
      <form
        id={formId}
        onSubmit={(event) => {
          event.preventDefault();
          onSave(value);
          onOpenChange(false);
        }}
      >
        <Input
          autoFocus
          value={value}
          onFocus={(event) => event.currentTarget.select()}
          onChange={(event) => setValue(event.target.value)}
          placeholder={t("coding.sidebar.renameSession.placeholder")}
          aria-label={t("coding.sidebar.renameSession.aria")}
        />
      </form>
    </Dialog>
  );
}
