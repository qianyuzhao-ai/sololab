import type {
  SkillCreateInput,
  SkillDetail,
  SkillEntry,
  SkillImportInput,
  SkillImportInspectResult,
  SkillsSnapshot,
} from "@sololab/desktop/api";
import { Plus, RefreshCw, Upload } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { Button } from "../../components/ui/button.tsx";
import { fileReveal } from "../../lib/desktop.ts";
import { t as translateStatic, useT } from "../../lib/i18n/index.ts";
import { desktop, isDesktop } from "../../lib/platform.ts";
import {
  CreateSkillDialog,
  ImportSkillDialog,
  RemoveSkillDialog,
  SkillDetailDialog,
} from "../coding/coding-skill-dialogs.tsx";
import {
  CodingSkillsSection,
  CodingSkillsToolbar,
  type SkillStatusFilter,
} from "../coding/coding-skills-section.tsx";
import { useHasSettingsHeaderSlot, useSettingsHeaderAction } from "./settings-layout.tsx";

function buildBrowserPreviewSkillsSnapshot(): SkillsSnapshot {
  return {
    globalDir: "~/.agents/skills",
    globalDirExists: true,
    skills: [
      {
        id: "global:code-review",
        dirName: "code-review",
        name: "code-review",
        description: translateStatic("plugins.preview.skillDesc"),
        dirPath: "~/.agents/skills/code-review",
        skillFilePath: "~/.agents/skills/code-review/SKILL.md",
        isSymlink: false,
        enabled: true,
        extraFileCount: 1,
        updatedAt: "2026-12-05T00:00:00.000Z",
        indexTokens: 42,
        fullTokens: 680,
      },
    ],
  };
}

export type SkillsSettingsViewProps = {
  skillsSnapshot?: SkillsSnapshot;
  skillsLoading?: boolean;
  skillsError?: string;
  busySkillIds?: ReadonlySet<string>;
  onRefreshSkills?: () => void;
  onToggleSkill?: (skill: SkillEntry, enabled: boolean) => void;
  onReadSkillDetail?: (id: string) => Promise<SkillDetail>;
  onRevealSkillPath?: (targetPath: string) => void;
  onCreateSkill?: (input: SkillCreateInput) => Promise<void>;
  onPickSkillImportSource?: () => Promise<string | null>;
  onInspectSkillImportSource?: (sourcePath: string) => Promise<SkillImportInspectResult>;
  onImportSkill?: (input: SkillImportInput) => Promise<void>;
  onRemoveSkill?: (skill: SkillEntry) => void;
};

/** 设置页 · Skills：独立管理 `~/.agents/skills/` 全局技能目录。 */
export function SkillsSettingsPage() {
  const { t } = useT();
  const [skillsSnapshot, setSkillsSnapshot] = useState<SkillsSnapshot | undefined>(() =>
    isDesktop ? undefined : buildBrowserPreviewSkillsSnapshot(),
  );
  const [skillsLoading, setSkillsLoading] = useState(isDesktop);
  const [skillsError, setSkillsError] = useState("");
  const [busySkillIds, setBusySkillIds] = useState<Set<string>>(() => new Set());

  const reloadSkills = useCallback(async () => {
    if (!isDesktop) return;
    try {
      const next = await desktop().skills.snapshot();
      setSkillsSnapshot(next);
      setSkillsError("");
    } catch (reason) {
      setSkillsError(reason instanceof Error ? reason.message : t("plugins.page.errLoadSkills"));
    } finally {
      setSkillsLoading(false);
    }
  }, [t]);

  useEffect(() => {
    if (!isDesktop) return;
    void reloadSkills();
    const unsubscribe = desktop().skills.onEvent(() => {
      void reloadSkills();
    });
    return unsubscribe;
  }, [reloadSkills]);

  const handleToggleSkill = async (skill: SkillEntry, enabled: boolean) => {
    if (!isDesktop) return;
    setBusySkillIds((prev) => new Set(prev).add(skill.id));
    try {
      const next = await desktop().skills.setEnabled(skill.id, enabled);
      setSkillsSnapshot(next);
    } catch (reason) {
      toast.error(reason instanceof Error ? reason.message : t("plugins.page.errToggleSkill"));
    } finally {
      setBusySkillIds((prev) => {
        const next = new Set(prev);
        next.delete(skill.id);
        return next;
      });
    }
  };

  const handleRevealSkillPath = (targetPath: string) => {
    if (!isDesktop) return;
    void fileReveal(targetPath).catch((reason) => {
      toast.error(reason instanceof Error ? reason.message : t("plugins.page.errRevealFinder"));
    });
  };

  const handleCreateSkill = async (input: SkillCreateInput) => {
    if (!isDesktop) return;
    const created = await desktop().skills.create(input);
    await reloadSkills();
    toast.success(t("plugins.page.toastCreatedSkill", { name: created.name }));
  };

  const handleImportSkill = async (input: SkillImportInput) => {
    if (!isDesktop) return;
    const imported = await desktop().skills.importSkill(input);
    await reloadSkills();
    toast.success(t("plugins.page.toastImportedSkill", { name: imported.name }));
  };

  const handleRemoveSkill = async (skill: SkillEntry) => {
    if (!isDesktop) return;
    setBusySkillIds((prev) => new Set(prev).add(skill.id));
    try {
      await desktop().skills.remove(skill.id);
      await reloadSkills();
      toast.success(
        skill.isSymlink
          ? t("plugins.page.toastRemovedSymlink", { name: skill.name })
          : t("plugins.page.toastDeletedSkill", { name: skill.name }),
      );
    } catch (reason) {
      toast.error(reason instanceof Error ? reason.message : t("plugins.page.errRemoveSkill"));
    } finally {
      setBusySkillIds((prev) => {
        const next = new Set(prev);
        next.delete(skill.id);
        return next;
      });
    }
  };

  return (
    <SkillsSettingsView
      skillsSnapshot={skillsSnapshot}
      skillsLoading={skillsLoading}
      skillsError={skillsError}
      busySkillIds={busySkillIds}
      onRefreshSkills={() => void reloadSkills()}
      onToggleSkill={(skill, enabled) => void handleToggleSkill(skill, enabled)}
      onReadSkillDetail={(id) => desktop().skills.read(id)}
      onRevealSkillPath={handleRevealSkillPath}
      onCreateSkill={handleCreateSkill}
      onPickSkillImportSource={() => desktop().skills.pickImportSource()}
      onInspectSkillImportSource={(sourcePath) => desktop().skills.inspectImportSource(sourcePath)}
      onImportSkill={handleImportSkill}
      onRemoveSkill={(skill) => void handleRemoveSkill(skill)}
    />
  );
}

export function SkillsSettingsView({
  skillsSnapshot,
  skillsLoading = false,
  skillsError = "",
  busySkillIds = new Set<string>(),
  onRefreshSkills,
  onToggleSkill,
  onReadSkillDetail,
  onRevealSkillPath,
  onCreateSkill,
  onPickSkillImportSource,
  onInspectSkillImportSource,
  onImportSkill,
  onRemoveSkill,
}: SkillsSettingsViewProps) {
  const { t } = useT();
  const hasHeaderSlot = useHasSettingsHeaderSlot();
  const [skillStatusFilter, setSkillStatusFilter] = useState<SkillStatusFilter>("all");
  const [skillsKeyword, setSkillsKeyword] = useState("");
  const [detailState, setDetailState] = useState<{
    open: boolean;
    loading: boolean;
    detail?: SkillDetail;
    error: string;
  }>({ open: false, loading: false, error: "" });
  const [createSkillOpen, setCreateSkillOpen] = useState(false);
  const [importSkillOpen, setImportSkillOpen] = useState(false);
  const [removeSkillTarget, setRemoveSkillTarget] = useState<SkillEntry | undefined>();

  const skillsList = skillsSnapshot?.skills ?? [];
  const enabledSkillCount = skillsList.filter((item) => item.enabled).length;
  const disabledSkillCount = skillsList.length - enabledSkillCount;
  const canMutateSkills = isDesktop || Boolean(onCreateSkill || onImportSkill || onToggleSkill);

  const openSkillDetail = async (skill: SkillEntry) => {
    if (!onReadSkillDetail) return;
    setDetailState({ open: true, loading: true, error: "" });
    try {
      const detail = await onReadSkillDetail(skill.id);
      setDetailState({ open: true, loading: false, detail, error: "" });
    } catch (reason) {
      setDetailState({
        open: true,
        loading: false,
        error: reason instanceof Error ? reason.message : t("plugins.page.errReadSkill"),
      });
    }
  };

  const copyText = (value: string, successLabel?: string) => {
    void navigator.clipboard
      .writeText(value)
      .then(() => {
        if (successLabel) toast.success(successLabel);
      })
      .catch(() => {});
  };

  const headerControls = useMemo(
    () => (
      <>
        {!skillsLoading && skillsSnapshot && (
          <span className="font-mono text-[11px] text-muted-foreground">
            {t("plugins.page.skillsBadge", {
              enabled: enabledSkillCount,
              total: skillsList.length,
            })}
          </span>
        )}
        <Button
          type="button"
          variant="outline"
          size="xs"
          disabled={!canMutateSkills}
          onClick={() => setImportSkillOpen(true)}
        >
          <Upload aria-hidden="true" className="size-3" />
          {t("plugins.page.importFolder")}
        </Button>
        <Button
          type="button"
          size="xs"
          disabled={!canMutateSkills}
          onClick={() => setCreateSkillOpen(true)}
        >
          <Plus aria-hidden="true" className="size-3" />
          {t("plugins.page.newSkill")}
        </Button>
        {onRefreshSkills && (
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            aria-label={t("plugins.page.refreshSkillsAria")}
            title={t("plugins.page.refreshSkillsTitle")}
            onClick={onRefreshSkills}
          >
            <RefreshCw aria-hidden="true" className="size-3" />
          </Button>
        )}
      </>
    ),
    [
      canMutateSkills,
      enabledSkillCount,
      onRefreshSkills,
      skillsList.length,
      skillsLoading,
      skillsSnapshot,
      t,
    ],
  );
  useSettingsHeaderAction(headerControls);

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <header className="flex min-w-0 flex-1 flex-col gap-1">
          <h1 className="m-0 text-xl font-semibold tracking-tight">
            {t("plugins.settings.skillsTitle")}
          </h1>
          <p className="m-0 text-[13px] text-muted-foreground">
            {t("plugins.settings.skillsSubtitle")}
          </p>
        </header>
        {!hasHeaderSlot && (
          <div className="flex shrink-0 flex-wrap items-center gap-2">{headerControls}</div>
        )}
      </div>

      <CodingSkillsToolbar
        globalDir={skillsSnapshot?.globalDir}
        globalDirExists={Boolean(skillsSnapshot?.globalDirExists)}
        statusFilter={skillStatusFilter}
        onStatusFilterChange={setSkillStatusFilter}
        totalCount={skillsList.length}
        enabledCount={enabledSkillCount}
        disabledCount={disabledSkillCount}
        keyword={skillsKeyword}
        onKeywordChange={setSkillsKeyword}
        onRevealDir={onRevealSkillPath}
      />

      {!isDesktop && !onCreateSkill && (
        <p className="m-0 rounded-xl border border-border/75 bg-surface-elevated/60 px-3.5 py-2.5 text-xs text-muted-foreground">
          {t("plugins.page.browserPreviewNotice")}
        </p>
      )}

      <CodingSkillsSection
        snapshot={skillsSnapshot}
        loading={skillsLoading}
        error={skillsError}
        statusFilter={skillStatusFilter}
        keyword={skillsKeyword}
        busyIds={busySkillIds}
        canMutate={canMutateSkills}
        onToggleEnabled={onToggleSkill}
        onOpenDetail={(skill) => void openSkillDetail(skill)}
        onRevealPath={onRevealSkillPath}
        onCopyCommand={(skill) =>
          copyText(`/${skill.name}`, t("plugins.page.copiedCommand", { name: skill.name }))
        }
        onCopyPath={(skill) => copyText(skill.dirPath, t("plugins.page.copiedPath"))}
        onRemove={(skill) => setRemoveSkillTarget(skill)}
        onOpenCreate={() => setCreateSkillOpen(true)}
        onOpenImport={() => setImportSkillOpen(true)}
      />

      <SkillDetailDialog
        open={detailState.open}
        onOpenChange={(open) => setDetailState((prev) => ({ ...prev, open }))}
        detail={detailState.detail}
        loading={detailState.loading}
        error={detailState.error}
        onRevealPath={onRevealSkillPath}
      />

      <CreateSkillDialog
        open={createSkillOpen}
        onOpenChange={setCreateSkillOpen}
        onCreate={async (input) => {
          if (onCreateSkill) {
            await onCreateSkill(input);
          }
        }}
      />

      <ImportSkillDialog
        open={importSkillOpen}
        onOpenChange={setImportSkillOpen}
        onPickSource={onPickSkillImportSource}
        onInspectSource={onInspectSkillImportSource}
        onImport={async (input) => {
          if (onImportSkill) {
            await onImportSkill(input);
          }
        }}
      />

      <RemoveSkillDialog
        target={removeSkillTarget}
        onOpenChange={(open) => {
          if (!open) setRemoveSkillTarget(undefined);
        }}
        onConfirm={(skill) => {
          setRemoveSkillTarget(undefined);
          onRemoveSkill?.(skill);
        }}
      />
    </div>
  );
}
