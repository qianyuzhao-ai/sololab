import type { Text } from "@codemirror/state";
import type { GitExecResult } from "@sololab/desktop/api";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ChevronRight,
  ChevronsDownUp,
  Code2,
  ExternalLink,
  Eye,
  Folder,
  FolderOpen,
  List,
  Search,
  X,
} from "lucide-react";
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  CodeEditor,
  type CodeEditorOptions,
  DEFAULT_EDITOR_OPTIONS,
} from "../../components/code-editor.tsx";
import { FileIcon } from "../../components/file-icon.tsx";
import { FileTreeRow } from "../../components/file-tree.tsx";
import { Markdown } from "../../components/markdown.tsx";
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
import { CodeBlockContent, CodeBlockLine } from "../../components/ui/code-block.tsx";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "../../components/ui/collapsible.tsx";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger,
  ContextMenuTrigger,
} from "../../components/ui/context-menu.tsx";
import {
  DropdownMenuCheckboxItem,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
} from "../../components/ui/dropdown-menu.tsx";
import { InputGroup, InputGroupAddon, InputGroupInput } from "../../components/ui/input-group.tsx";
import { ToggleGroup, ToggleGroupItem } from "../../components/ui/toggle-group.tsx";
import { useHighlightedCode } from "../../hooks/use-highlighted-code.ts";
import { attachmentRequests, fileRequests } from "../../lib/coding/panel-requests.ts";
import {
  baseName,
  decodeFile,
  encodeText,
  type FilePreviewInfo,
  fileMark,
  filePreviewInfo,
  folderHasChanges,
  type GitStatus,
  isIgnored,
  isMarkdownPath,
  joinPath,
  MAX_EDITABLE_BYTES,
  MAX_PREVIEW_BYTES,
  parentPath,
  parseGitStatus,
  parseGrep,
  relativePath,
  sortEntries,
  splitMarkdownFrontmatter,
} from "../../lib/coding/project-files.ts";
import {
  fileOpenWith,
  fileOpenWithApps,
  fileReveal,
  gitExec,
  onWorkspaceFilesChanged,
  readDirectory,
  readWorkspaceFile,
  searchWorkspaceFiles,
  unwatchWorkspaceFiles,
  watchWorkspaceFiles,
  writeWorkspaceFile,
} from "../../lib/desktop.ts";
import { type MessageKey, useT } from "../../lib/i18n/index.ts";
import { isDesktop } from "../../lib/platform.ts";
import { cn } from "../../lib/utils.ts";
import { CodingFilePreview } from "./coding-file-preview.tsx";
import { type CodingPanelControls, CodingPanelHeader } from "./coding-panel-header.tsx";

type TreePosition = "auto" | "left" | "right";
type MarkdownViewMode = "source" | "preview";
type FilesPrefs = CodeEditorOptions & {
  treeOpen: boolean;
  treePosition: TreePosition;
  /** 单击打开的文件是「预览」：下一次单击别的文件会替换它，编辑或双击后才固定下来。 */
  previewTabs: boolean;
  autoSave: boolean;
  markdownView: MarkdownViewMode;
};

const PREFS_KEY = "sololab.coding.files-panel";
const DEFAULT_PREFS: FilesPrefs = {
  ...DEFAULT_EDITOR_OPTIONS,
  treeOpen: true,
  treePosition: "auto",
  previewTabs: true,
  autoSave: true,
  markdownView: "source",
};
const POSITION_LABEL_KEYS: Record<TreePosition, MessageKey> = {
  auto: "coding.panelPosition.auto",
  left: "coding.panelPosition.left",
  right: "coding.panelPosition.right",
};
const AUTO_SAVE_DELAY = 800;
const SEARCH_DELAY = 150;
const FS_REFRESH_DELAY = 300;

function readPrefs(): FilesPrefs {
  try {
    const saved = JSON.parse(localStorage.getItem(PREFS_KEY) ?? "null");
    if (!saved || typeof saved !== "object") return DEFAULT_PREFS;
    const prefs = { ...DEFAULT_PREFS };
    for (const key of Object.keys(DEFAULT_PREFS) as (keyof FilesPrefs)[])
      if (typeof saved[key] === typeof DEFAULT_PREFS[key])
        Object.assign(prefs, { [key]: saved[key] });
    if (![2, 4, 8].includes(prefs.tabSize)) prefs.tabSize = 4;
    if (!["auto", "left", "right"].includes(prefs.treePosition)) prefs.treePosition = "auto";
    if (!["source", "preview"].includes(prefs.markdownView)) prefs.markdownView = "source";
    return prefs;
  } catch {
    return DEFAULT_PREFS;
  }
}

type Tab = { path: string; preview: boolean };

/** 当前项目的文件：右边文件树，左边多标签编辑器。路径都用相对项目根的写法。 */
export function CodingFilesPanel({
  project,
  onOpenInTerminal,
  showHeader = true,
  headerTabs,
  ...controls
}: {
  project: string;
  /** 右键「在终端中打开」：在终端面板新开标签进到这个目录。 */
  onOpenInTerminal?: (dir: string) => void;
  showHeader?: boolean;
  headerTabs?: ReactNode;
} & CodingPanelControls) {
  const { t } = useT();
  const queryClient = useQueryClient();
  const [prefs, setPrefs] = useState(readPrefs);
  const setPref = <K extends keyof FilesPrefs>(key: K, value: FilesPrefs[K]) => {
    setPrefs((previous) => ({ ...previous, [key]: value }));
    try {
      localStorage.setItem(PREFS_KEY, JSON.stringify({ ...readPrefs(), [key]: value }));
    } catch {
      // 存不了就只在这次生效。
    }
  };
  const editorOptions = useMemo<CodeEditorOptions>(
    () => ({
      wrap: prefs.wrap,
      indentGuides: prefs.indentGuides,
      showWhitespace: prefs.showWhitespace,
      scrollPastEnd: prefs.scrollPastEnd,
      tabSize: prefs.tabSize,
      tabIndents: prefs.tabIndents,
    }),
    [
      prefs.wrap,
      prefs.indentGuides,
      prefs.showWhitespace,
      prefs.scrollPastEnd,
      prefs.tabSize,
      prefs.tabIndents,
    ],
  );

  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
  const [tabs, setTabs] = useState<Tab[]>([]);
  const [active, setActive] = useState<string>();
  const [dirty, setDirty] = useState<Set<string>>(() => new Set());
  const [reveal, setReveal] = useState<Record<string, { line: number; nonce: number }>>({});
  const [closing, setClosing] = useState<string>();
  const savers = useRef(new Map<string, () => Promise<void>>());
  const filterInput = useRef<HTMLInputElement>(null);
  const revealNonce = useRef(0);

  const git = async (args: string[]) => gitExec(project, args);

  const status = useQuery({
    queryKey: ["workspace", "fs-git-status", project],
    enabled: isDesktop,
    retry: false,
    queryFn: async (): Promise<GitStatus | null> => {
      const result = await git(["status", "--porcelain=v1", "-z", "--ignored=traditional"]);
      // 不是 git 仓库就不显示标记。
      return result.exitCode === 0 ? parseGitStatus(result.stdout) : null;
    },
  });

  // 监听整个项目目录。文件变了就刷新对应的目录、git 状态和打开的文件；短时间内的多次变化合并成一次。
  useEffect(() => {
    if (!isDesktop) return;
    const watchId = `files-${crypto.randomUUID()}`;
    const dirs = new Set<string>();
    const files = new Set<string>();
    let gitRefChanged = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const flush = () => {
      timer = undefined;
      for (const dir of dirs)
        void queryClient.invalidateQueries({ queryKey: ["workspace", "fs-dir", project, dir] });
      for (const file of files)
        void queryClient.invalidateQueries({ queryKey: ["workspace", "fs-file", project, file] });
      void queryClient.invalidateQueries({ queryKey: ["workspace", "fs-git-status", project] });
      if (gitRefChanged) {
        gitRefChanged = false;
        void queryClient.invalidateQueries({ queryKey: ["workspace", "git-branches", project] });
      }
      dirs.clear();
      files.clear();
    };
    const off = onWorkspaceFilesChanged((params) => {
      if (params.watchId !== watchId) return;
      for (const changed of params.changedPaths) {
        const relative = relativePath(project, changed);
        if (relative === undefined) continue;
        if (relative === ".git/HEAD" || relative.startsWith(".git/refs/")) {
          gitRefChanged = true;
        }
        files.add(relative);
        dirs.add(relative);
        dirs.add(parentPath(relative));
      }
      timer ??= setTimeout(flush, FS_REFRESH_DELAY);
    });
    watchWorkspaceFiles(watchId, project).catch(() => {});
    return () => {
      off();
      if (timer) clearTimeout(timer);
      unwatchWorkspaceFiles(watchId).catch(() => {});
    };
  }, [project, queryClient]);

  const openFile = (path: string, { pin = false, line }: { pin?: boolean; line?: number } = {}) => {
    setTabs((previous) => {
      const existing = previous.find((tab) => tab.path === path);
      if (existing)
        return pin && existing.preview
          ? previous.map((tab) => (tab.path === path ? { ...tab, preview: false } : tab))
          : previous;
      const preview = prefs.previewTabs && !pin;
      const replace = preview ? previous.findIndex((tab) => tab.preview) : -1;
      if (replace < 0) return [...previous, { path, preview }];
      return previous.map((tab, index) => (index === replace ? { path, preview } : tab));
    });
    setActive(path);
    if (line)
      setReveal((previous) => ({ ...previous, [path]: { line, nonce: ++revealNonce.current } }));
  };

  // 对话里点了文件链接：固定打开，带行号就跳过去，同时把上级目录展开方便定位。
  const openFileRef = useRef(openFile);
  openFileRef.current = openFile;
  useEffect(
    () =>
      fileRequests.subscribe((request) => {
        if (request.project !== project) return false;
        openFileRef.current(request.path, { pin: true, line: request.line });
        const ancestors: string[] = [];
        for (let dir = parentPath(request.path); dir; dir = parentPath(dir)) {
          ancestors.push(dir);
        }
        if (ancestors.length > 0) {
          setExpanded((previous) => {
            if (ancestors.every((dir) => previous.has(dir))) return previous;
            const next = new Set(previous);
            for (const dir of ancestors) next.add(dir);
            return next;
          });
        }
        return true;
      }),
    [project],
  );

  const pinTab = useCallback((path: string) => {
    setTabs((previous) =>
      previous.some((tab) => tab.path === path && tab.preview)
        ? previous.map((tab) => (tab.path === path ? { ...tab, preview: false } : tab))
        : previous,
    );
  }, []);

  const removeTab = (path: string) => {
    setTabs((previous) => {
      const index = previous.findIndex((tab) => tab.path === path);
      const next = previous.filter((tab) => tab.path !== path);
      if (active === path) setActive(next[Math.min(index, next.length - 1)]?.path);
      return next;
    });
    setDirty((previous) => {
      const next = new Set(previous);
      next.delete(path);
      return next;
    });
    savers.current.delete(path);
  };

  const closeTab = async (path: string) => {
    if (!dirty.has(path)) return removeTab(path);
    if (prefs.autoSave) {
      await savers.current.get(path)?.();
      return removeTab(path);
    }
    setClosing(path);
  };

  const setTabDirty = useCallback((path: string, value: boolean) => {
    setDirty((previous) => {
      if (previous.has(path) === value) return previous;
      const next = new Set(previous);
      if (value) next.add(path);
      else next.delete(path);
      return next;
    });
  }, []);

  const toggleDir = (path: string) =>
    setExpanded((previous) => {
      const next = new Set(previous);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });

  const [filter, setFilter] = useState("");
  const [query, setQuery] = useState("");
  useEffect(() => {
    const timer = setTimeout(() => setQuery(filter.trim()), SEARCH_DELAY);
    return () => clearTimeout(timer);
  }, [filter]);

  const focusFilter = () => {
    setPref("treeOpen", true);
    requestAnimationFrame(() => filterInput.current?.focus());
  };

  const treeLeft = prefs.treePosition === "left";

  return (
    <aside
      id={showHeader ? "coding-files" : undefined}
      aria-label={t("coding.files.title")}
      className="h-full min-h-0 bg-background"
    >
      <div className="flex h-full min-h-0 flex-col">
        {showHeader && (
          <CodingPanelHeader
            title={t("coding.files.title")}
            closeLabel={t("coding.panelHeader.collapseRight")}
            {...controls}
            tabs={headerTabs}
            actions={
              <>
                <Button
                  type="button"
                  size="icon-sm"
                  variant="ghost"
                  className="text-muted-foreground hover:text-foreground"
                  aria-label={t("coding.files.collapseAll")}
                  title={t("coding.files.collapseAll")}
                  disabled={!expanded.size}
                  onClick={() => setExpanded(new Set())}
                >
                  <ChevronsDownUp aria-hidden="true" />
                </Button>
                <Button
                  type="button"
                  size="icon-sm"
                  variant="ghost"
                  aria-label={t("coding.files.fileTree")}
                  aria-pressed={prefs.treeOpen}
                  title={t("coding.files.fileTree")}
                  className={cn(
                    "text-muted-foreground hover:text-foreground",
                    prefs.treeOpen && "bg-accent text-foreground",
                  )}
                  onClick={() => setPref("treeOpen", !prefs.treeOpen)}
                >
                  <List aria-hidden="true" />
                </Button>
              </>
            }
            menu={
              <>
                <DropdownMenuItem onSelect={focusFilter}>
                  {t("coding.files.goToFile")}
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuCheckboxItem
                  checked={prefs.treeOpen}
                  onCheckedChange={(checked) => setPref("treeOpen", checked === true)}
                >
                  {t("coding.files.showTree")}
                </DropdownMenuCheckboxItem>
                <DropdownMenuSub>
                  <DropdownMenuSubTrigger>
                    {t("coding.files.treePosition")}
                    <span className="flex-1 pl-4 text-right text-muted-foreground">
                      {t(POSITION_LABEL_KEYS[prefs.treePosition])}
                    </span>
                  </DropdownMenuSubTrigger>
                  <DropdownMenuSubContent>
                    <DropdownMenuRadioGroup
                      value={prefs.treePosition}
                      onValueChange={(value) =>
                        setPref(
                          "treePosition",
                          value === "left" || value === "right" ? value : "auto",
                        )
                      }
                    >
                      {(["auto", "left", "right"] as const).map((position) => (
                        <DropdownMenuRadioItem key={position} value={position}>
                          {t(POSITION_LABEL_KEYS[position])}
                        </DropdownMenuRadioItem>
                      ))}
                    </DropdownMenuRadioGroup>
                  </DropdownMenuSubContent>
                </DropdownMenuSub>
                <DropdownMenuSeparator />
                <DropdownMenuItem disabled={!expanded.size} onSelect={() => setExpanded(new Set())}>
                  {t("coding.files.collapseAll")}
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuCheckboxItem
                  checked={prefs.previewTabs}
                  onCheckedChange={(checked) => setPref("previewTabs", checked === true)}
                >
                  {t("coding.files.previewTabs")}
                </DropdownMenuCheckboxItem>
                <DropdownMenuCheckboxItem
                  checked={prefs.autoSave}
                  onCheckedChange={(checked) => setPref("autoSave", checked === true)}
                >
                  {t("coding.files.autoSave")}
                </DropdownMenuCheckboxItem>
                <DropdownMenuCheckboxItem
                  checked={prefs.tabIndents}
                  onCheckedChange={(checked) => setPref("tabIndents", checked === true)}
                >
                  {t("coding.files.tabIndents")}
                </DropdownMenuCheckboxItem>
                <DropdownMenuSeparator />
                <DropdownMenuCheckboxItem
                  checked={prefs.wrap}
                  onCheckedChange={(checked) => setPref("wrap", checked === true)}
                >
                  {t("coding.files.wordWrap")}
                </DropdownMenuCheckboxItem>
                <DropdownMenuCheckboxItem
                  checked={prefs.indentGuides}
                  onCheckedChange={(checked) => setPref("indentGuides", checked === true)}
                >
                  {t("coding.files.indentGuides")}
                </DropdownMenuCheckboxItem>
                <DropdownMenuCheckboxItem
                  checked={prefs.showWhitespace}
                  onCheckedChange={(checked) => setPref("showWhitespace", checked === true)}
                >
                  {t("coding.files.showWhitespace")}
                </DropdownMenuCheckboxItem>
                <DropdownMenuCheckboxItem
                  checked={prefs.scrollPastEnd}
                  onCheckedChange={(checked) => setPref("scrollPastEnd", checked === true)}
                >
                  {t("coding.files.scrollPastEnd")}
                </DropdownMenuCheckboxItem>
                <DropdownMenuSub>
                  <DropdownMenuSubTrigger>
                    {t("coding.files.tabSize")}
                    <span className="flex-1 pl-4 text-right text-muted-foreground">
                      {prefs.tabSize}
                    </span>
                  </DropdownMenuSubTrigger>
                  <DropdownMenuSubContent>
                    <DropdownMenuRadioGroup
                      value={String(prefs.tabSize)}
                      onValueChange={(value) =>
                        setPref("tabSize", value === "2" ? 2 : value === "8" ? 8 : 4)
                      }
                    >
                      {["2", "4", "8"].map((size) => (
                        <DropdownMenuRadioItem key={size} value={size}>
                          {size}
                        </DropdownMenuRadioItem>
                      ))}
                    </DropdownMenuRadioGroup>
                  </DropdownMenuSubContent>
                </DropdownMenuSub>
              </>
            }
          />
        )}
        <div className="@container relative flex min-h-0 flex-1">
          <div className="flex min-h-0 min-w-0 flex-1 flex-col">
            {tabs.length ? (
              <>
                <div
                  role="tablist"
                  aria-label={t("coding.files.openTabsAria")}
                  className="no-scrollbar flex h-9 shrink-0 items-center gap-1 overflow-x-auto border-b border-border/60 px-2"
                >
                  {tabs.map((tab) => (
                    <FileTabButton
                      key={tab.path}
                      tab={tab}
                      active={tab.path === active}
                      dirty={dirty.has(tab.path)}
                      onSelect={() => setActive(tab.path)}
                      onPin={() => pinTab(tab.path)}
                      onClose={() => void closeTab(tab.path)}
                    />
                  ))}
                </div>
                {tabs.map((tab) => (
                  <FileEditor
                    key={tab.path}
                    project={project}
                    path={tab.path}
                    visible={tab.path === active}
                    options={editorOptions}
                    autoSave={prefs.autoSave}
                    defaultMarkdownView={prefs.markdownView}
                    onMarkdownViewChange={(mode) => setPref("markdownView", mode)}
                    reveal={reveal[tab.path]}
                    onEdit={pinTab}
                    onDirtyChange={setTabDirty}
                    registerSave={(save) => {
                      if (save) savers.current.set(tab.path, save);
                      else savers.current.delete(tab.path);
                    }}
                  />
                ))}
              </>
            ) : (
              <div className="flex flex-1 flex-col items-center justify-center gap-2.5 px-6 text-center">
                <div className="flex size-10 items-center justify-center rounded-xl border border-border/70 bg-surface-elevated/60 text-muted-foreground">
                  <Folder aria-hidden="true" className="size-5" />
                </div>
                <div className="flex flex-col gap-1">
                  <p className="text-sm font-medium text-foreground">
                    {t("coding.files.emptyTitle")}
                  </p>
                  <p className="text-xs text-muted-foreground">{t("coding.files.emptyDesc")}</p>
                </div>
              </div>
            )}
          </div>
          {prefs.treeOpen && (
            <nav
              aria-label={t("coding.files.treeAria")}
              className={cn(
                "absolute inset-y-0 z-20 flex w-64 flex-col border-border/75 bg-background shadow-elevation-floating @2xl:static @2xl:shadow-none",
                treeLeft ? "left-0 order-first border-r" : "right-0 order-last border-l",
              )}
            >
              <div className="shrink-0 p-2">
                <InputGroup className="h-7 rounded-md border-border/75 bg-surface-elevated/55">
                  <InputGroupAddon>
                    <Search aria-hidden="true" className="size-3.5" />
                  </InputGroupAddon>
                  <InputGroupInput
                    ref={filterInput}
                    value={filter}
                    onChange={(event) => setFilter(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === "Escape") setFilter("");
                    }}
                    placeholder={t("coding.files.filterPlaceholder")}
                    aria-label={t("coding.files.filterAria")}
                    className="text-xs"
                  />
                </InputGroup>
              </div>
              <div className="min-h-0 flex-1 overflow-auto overscroll-contain px-1 pb-2">
                {query.startsWith("?") ? (
                  <ContentSearch
                    query={query.slice(1).trim()}
                    project={project}
                    git={git}
                    onOpen={(path, line) => openFile(path, { pin: true, line })}
                  />
                ) : query ? (
                  <NameSearch
                    query={query}
                    project={project}
                    status={status.data ?? undefined}
                    onOpen={(path, pin) => openFile(path, { pin })}
                  />
                ) : (
                  <DirectoryChildren
                    project={project}
                    dir=""
                    depth={0}
                    expanded={expanded}
                    status={status.data ?? undefined}
                    selected={active}
                    onToggle={toggleDir}
                    onOpen={(path, pin) => openFile(path, { pin })}
                    onOpenInTerminal={onOpenInTerminal}
                  />
                )}
              </div>
            </nav>
          )}
        </div>
      </div>
      <AlertDialog
        open={Boolean(closing)}
        onOpenChange={(open) => {
          if (!open) setClosing(undefined);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {t("coding.files.unsavedTitle", { name: closing ? baseName(closing) : "" })}
            </AlertDialogTitle>
            <AlertDialogDescription>{t("coding.files.unsavedDesc")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("common.cancel")}</AlertDialogCancel>
            <AlertDialogAction
              variant="outline"
              onClick={() => {
                if (closing) removeTab(closing);
              }}
            >
              {t("coding.files.dontSave")}
            </AlertDialogAction>
            <AlertDialogAction
              onClick={() => {
                const path = closing;
                if (!path) return;
                void savers.current
                  .get(path)?.()
                  .then(() => removeTab(path))
                  .catch(() => {});
              }}
            >
              {t("common.save")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </aside>
  );
}

function FileTabButton({
  tab,
  active,
  dirty,
  onSelect,
  onPin,
  onClose,
}: {
  tab: Tab;
  active: boolean;
  dirty: boolean;
  onSelect: () => void;
  onPin: () => void;
  onClose: () => void;
}) {
  const { t } = useT();
  return (
    <div
      className={cn(
        "group/tab flex h-7 shrink-0 items-center gap-1 rounded-md pr-1 pl-2.5 text-xs transition-colors",
        active
          ? "bg-muted/85 font-medium text-foreground shadow-[inset_0_0_0_1px_var(--border)] dark:bg-surface-elevated"
          : "text-muted-foreground hover:bg-accent/60 hover:text-foreground",
      )}
    >
      <button
        type="button"
        role="tab"
        aria-selected={active}
        title={tab.path}
        onClick={onSelect}
        onDoubleClick={onPin}
        onAuxClick={(event) => {
          if (event.button === 1) onClose();
        }}
        className="flex h-full min-w-0 items-center gap-1.5 outline-none focus-visible:underline"
      >
        <FileIcon path={tab.path} />
        <span className={cn("max-w-48 truncate", tab.preview && "italic")}>
          {baseName(tab.path)}
        </span>
      </button>
      <span className="relative flex size-5 items-center justify-center">
        {dirty && (
          <span className="size-1.5 rounded-full bg-amber-500 group-hover/tab:invisible dark:bg-amber-400">
            <span className="sr-only">{t("coding.files.unsavedSr")}</span>
          </span>
        )}
        <Button
          type="button"
          size="icon-xs"
          variant="ghost"
          aria-label={t("coding.files.closeTabAria", { name: baseName(tab.path) })}
          className={cn(
            "absolute inset-0 size-5 rounded-sm text-muted-foreground/75 transition-opacity hover:bg-background/80 hover:text-foreground [&_svg:not([class*='size-'])]:size-3",
            !active && "opacity-0 group-hover/tab:opacity-100 focus-visible:opacity-100",
            dirty && "opacity-0 group-hover/tab:opacity-100",
          )}
          onClick={onClose}
        >
          <X aria-hidden="true" />
        </Button>
      </span>
    </div>
  );
}

type LoadedWorkspaceFile =
  | { kind: "text"; text: string; bytes: number }
  | { kind: "media"; preview: FilePreviewInfo; dataBase64: string; bytes: number }
  | { kind: "binary"; bytes: number }
  | { kind: "tooLarge"; bytes: number };

/** 一个打开的文件：读内容、预览媒体/PDF、编辑文本并保存，处理磁盘上被别人改了的情况。 */
function FileEditor({
  project,
  path,
  visible,
  options,
  autoSave,
  defaultMarkdownView,
  onMarkdownViewChange,
  reveal,
  onEdit,
  onDirtyChange,
  registerSave,
}: {
  project: string;
  path: string;
  visible: boolean;
  options: CodeEditorOptions;
  autoSave: boolean;
  defaultMarkdownView: MarkdownViewMode;
  onMarkdownViewChange: (mode: MarkdownViewMode) => void;
  reveal?: { line: number; nonce: number };
  onEdit: (path: string) => void;
  onDirtyChange: (path: string, dirty: boolean) => void;
  registerSave: (save: (() => Promise<void>) | undefined) => void;
}) {
  const { t } = useT();
  const absolutePath = joinPath(project, path);
  const previewInfo = useMemo(() => filePreviewInfo(path), [path]);
  const isSvg = Boolean(previewInfo?.isSvg);
  const isBinaryMedia = Boolean(previewInfo && !previewInfo.isSvg);
  const isMarkdown = isMarkdownPath(path);
  const supportsPreviewToggle = isMarkdown || isSvg;

  const file = useQuery({
    queryKey: ["workspace", "fs-file", project, path],
    enabled: isDesktop,
    retry: false,
    staleTime: Number.POSITIVE_INFINITY,
    queryFn: async (): Promise<LoadedWorkspaceFile> => {
      const result = await readWorkspaceFile(absolutePath);
      if (isBinaryMedia && previewInfo) {
        if (result.bytes > MAX_PREVIEW_BYTES) {
          return { kind: "tooLarge", bytes: result.bytes };
        }
        return {
          kind: "media",
          preview: previewInfo,
          dataBase64: result.dataBase64,
          bytes: result.bytes,
        };
      }
      if (result.bytes > MAX_EDITABLE_BYTES) {
        return { kind: "tooLarge", bytes: result.bytes };
      }
      const decoded = decodeFile(result.dataBase64);
      if (decoded.kind === "text") {
        return { kind: "text", text: decoded.text, bytes: result.bytes };
      }
      if (decoded.kind === "tooLarge") {
        return decoded;
      }
      return { kind: "binary", bytes: result.bytes };
    },
  });
  const disk = file.data?.kind === "text" ? file.data.text : undefined;
  // 编辑器第一次拿到的内容、上次保存或加载的内容、当前文档。
  const [initial, setInitial] = useState<string>();
  const saved = useRef<string>(undefined);
  const doc = useRef<Text>(undefined);
  const [revision, setRevision] = useState(0);
  const [reloadValue, setReloadValue] = useState<string>();
  const [isDirty, setIsDirty] = useState(false);
  const [conflict, setConflict] = useState(false);
  const [saveError, setSaveError] = useState(false);
  const [viewMode, setViewMode] = useState<MarkdownViewMode>(() => {
    if (reveal) return "source";
    if (isSvg) return "preview";
    if (isMarkdown) return defaultMarkdownView;
    return "source";
  });
  // 切到预览时记下编辑器里的当前草稿，免得没保存的内容看不到。
  const [previewDraft, setPreviewDraft] = useState<string>();
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  useEffect(() => {
    if (disk === undefined) return;
    if (initial === undefined) {
      setInitial(disk);
      saved.current = disk;
      return;
    }
    if (disk === saved.current) return;
    if (!isDirty) {
      // 磁盘上变了、这边没改过：直接换成新内容。
      saved.current = disk;
      doc.current = undefined;
      setPreviewDraft(undefined);
      setReloadValue(disk);
      setRevision((value) => value + 1);
    } else if (doc.current?.toString() !== disk) setConflict(true);
  }, [disk, initial, isDirty]);

  // 带行号跳转过来时，自动切回源码才能定位到那一行。
  useEffect(() => {
    if (reveal) setViewMode("source");
  }, [reveal]);

  const markDirty = (value: boolean) => {
    setIsDirty(value);
    onDirtyChange(path, value);
  };

  const save = useCallback(async () => {
    if (timer.current) clearTimeout(timer.current);
    // 没改过（或刚从磁盘重新加载）就不用写。
    const text = doc.current?.toString();
    if (text === undefined || text === saved.current) return;
    try {
      await writeWorkspaceFile(joinPath(project, path), encodeText(text));
      saved.current = text;
      setSaveError(false);
      setConflict(false);
      if (doc.current?.toString() === text) {
        setIsDirty(false);
        onDirtyChange(path, false);
      }
    } catch (error) {
      setSaveError(true);
      throw error;
    }
  }, [onDirtyChange, path, project]);

  useEffect(() => {
    registerSave(save);
    return () => registerSave(undefined);
  }, [registerSave, save]);

  useEffect(() => () => clearTimeout(timer.current), []);

  const reload = () => {
    if (disk === undefined) return;
    saved.current = disk;
    doc.current = undefined;
    setPreviewDraft(undefined);
    setReloadValue(disk);
    setRevision((value) => value + 1);
    setConflict(false);
    markDirty(false);
  };

  const switchViewMode = (next: MarkdownViewMode) => {
    if (next === viewMode) return;
    if (next === "preview") setPreviewDraft(doc.current?.toString());
    setViewMode(next);
    if (isMarkdown) onMarkdownViewChange(next);
  };

  const showPreview = supportsPreviewToggle && viewMode === "preview";
  const previewText = previewDraft ?? reloadValue ?? initial ?? "";
  const svgPreviewBytes = useMemo(
    () => (isSvg && showPreview ? new TextEncoder().encode(previewText).byteLength : 0),
    [isSvg, showPreview, previewText],
  );
  const openInDefaultApp = () => void fileOpenWith(absolutePath, null).catch(() => {});
  const revealInFinder = () => void fileReveal(absolutePath).catch(() => {});

  return (
    <div
      role="tabpanel"
      hidden={!visible}
      onKeyDown={(event) => {
        if (
          showPreview &&
          isDirty &&
          (event.metaKey || event.ctrlKey) &&
          event.key.toLowerCase() === "s"
        ) {
          event.preventDefault();
          void save().catch(() => {});
        }
      }}
      className="flex min-h-0 flex-1 flex-col"
    >
      {conflict && (
        <div
          role="alert"
          className="flex shrink-0 items-center gap-2 border-b border-border bg-muted px-3 py-1.5 text-sm"
        >
          <span className="min-w-0 flex-1">{t("coding.files.conflictMessage")}</span>
          <Button type="button" size="sm" variant="outline" onClick={reload}>
            {t("coding.files.useDisk")}
          </Button>
          <Button type="button" size="sm" variant="ghost" onClick={() => setConflict(false)}>
            {t("coding.files.keepMine")}
          </Button>
        </div>
      )}
      {saveError && (
        <p
          role="alert"
          className="shrink-0 border-b border-border px-3 py-1.5 text-sm text-destructive"
        >
          {t("coding.files.saveFailed")}
        </p>
      )}
      <div className="relative flex min-h-0 flex-1 flex-col">
        {supportsPreviewToggle && initial !== undefined && (
          <div className="pointer-events-none absolute top-1.5 right-3 z-10 flex justify-end">
            <ToggleGroup
              type="single"
              size="sm"
              spacing={0}
              variant="outline"
              aria-label={
                isSvg ? t("coding.files.svgModeAria") : t("coding.files.markdownModeAria")
              }
              value={viewMode}
              onValueChange={(value) => {
                if (value === "source" || value === "preview") switchViewMode(value);
              }}
              className="pointer-events-auto rounded-lg border-border/80 bg-background/95 shadow-elevation-floating backdrop-blur-md"
            >
              <ToggleGroupItem
                value="source"
                title={t("coding.files.markdownSourceTitle")}
                className="h-6.5 gap-1 px-2 text-xs text-muted-foreground data-[state=on]:bg-muted data-[state=on]:text-foreground"
              >
                <Code2 aria-hidden="true" className="size-3.5" />
                {t("coding.files.markdownSource")}
              </ToggleGroupItem>
              <ToggleGroupItem
                value="preview"
                title={t("coding.files.markdownPreviewTitle")}
                className="h-6.5 gap-1 px-2 text-xs text-muted-foreground data-[state=on]:bg-muted data-[state=on]:text-foreground"
              >
                <Eye aria-hidden="true" className="size-3.5" />
                {t("coding.files.markdownPreview")}
              </ToggleGroupItem>
            </ToggleGroup>
          </div>
        )}
        {file.isLoading ? (
          <PanelNote role="status">{t("coding.files.reading")}</PanelNote>
        ) : file.isError ? (
          <UnsupportedFileNote
            role="alert"
            messageClassName={
              file.error instanceof Error && /10\s*MB/i.test(file.error.message)
                ? undefined
                : "text-destructive"
            }
            message={
              file.error instanceof Error && /10\s*MB/i.test(file.error.message)
                ? t("coding.files.tooLarge", { mb: 10 })
                : t("coding.files.readError")
            }
            onOpenExternal={isDesktop ? openInDefaultApp : undefined}
            onReveal={isDesktop ? revealInFinder : undefined}
          />
        ) : file.data?.kind === "media" ? (
          <CodingFilePreview
            path={path}
            absolutePath={absolutePath}
            preview={file.data.preview}
            dataBase64={file.data.dataBase64}
            bytes={file.data.bytes}
          />
        ) : file.data?.kind === "binary" ? (
          <UnsupportedFileNote
            message={t("coding.files.binary")}
            onOpenExternal={isDesktop ? openInDefaultApp : undefined}
            onReveal={isDesktop ? revealInFinder : undefined}
          />
        ) : file.data?.kind === "tooLarge" ? (
          <UnsupportedFileNote
            message={t("coding.files.tooLarge", {
              mb: Math.max(1, Math.round(file.data.bytes / 1024 / 1024)),
            })}
            onOpenExternal={isDesktop ? openInDefaultApp : undefined}
            onReveal={isDesktop ? revealInFinder : undefined}
          />
        ) : initial !== undefined ? (
          <>
            {showPreview &&
              (isSvg && previewInfo ? (
                <CodingFilePreview
                  path={path}
                  absolutePath={absolutePath}
                  preview={previewInfo}
                  svgText={previewText}
                  bytes={svgPreviewBytes}
                  reserveTopRightSpace
                />
              ) : (
                <MarkdownFilePreview text={previewText} baseDir={parentPath(absolutePath)} />
              ))}
            {/* 隐藏而不是卸载编辑器，这样切回源码时撤销栈、光标和滚动位置还在。 */}
            <CodeEditor
              className={cn("flex-1", showPreview && "hidden")}
              path={path}
              value={reloadValue ?? initial}
              revision={revision}
              options={options}
              revealLine={showPreview ? undefined : reveal}
              onChange={(next) => {
                doc.current = next;
                if (!isDirty) {
                  markDirty(true);
                  onEdit(path);
                }
                if (autoSave) {
                  if (timer.current) clearTimeout(timer.current);
                  timer.current = setTimeout(() => void save().catch(() => {}), AUTO_SAVE_DELAY);
                }
              }}
              onSave={() => void save().catch(() => {})}
            />
          </>
        ) : null}
      </div>
    </div>
  );
}

/** Markdown 文件的阅读视图：把 YAML frontmatter 折叠在顶部，正文按 GFM 渲染。 */
function MarkdownFilePreview({ text, baseDir }: { text: string; baseDir?: string }) {
  const { t } = useT();
  const { frontmatter, body } = useMemo(() => splitMarkdownFrontmatter(text), [text]);
  const hasBody = body.trim().length > 0;

  return (
    <div
      tabIndex={-1}
      className="min-h-0 flex-1 overflow-auto overscroll-contain bg-background outline-none"
    >
      <div className="mx-auto w-full max-w-3xl px-6 pt-12 pb-10 text-sm">
        {frontmatter && <MarkdownFrontmatterBlock yaml={frontmatter} defaultOpen={!hasBody} />}
        {hasBody ? (
          <Markdown text={body} baseDir={baseDir} />
        ) : (
          !frontmatter && (
            <p className="text-sm text-muted-foreground">{t("coding.files.markdownEmpty")}</p>
          )
        )}
      </div>
    </div>
  );
}

function MarkdownFrontmatterBlock({ yaml, defaultOpen }: { yaml: string; defaultOpen: boolean }) {
  const { t } = useT();
  const [open, setOpen] = useState(defaultOpen);
  const lineCount = yaml ? yaml.split(/\r?\n/).length : 0;

  return (
    <Collapsible
      open={open}
      onOpenChange={setOpen}
      className="mb-5 overflow-hidden rounded-xl border border-border/75 bg-surface-elevated/50"
    >
      <CollapsibleTrigger asChild>
        <button
          type="button"
          className="flex w-full items-center gap-2 px-3 py-2 text-left text-xs text-muted-foreground transition-colors hover:bg-muted/60 hover:text-foreground"
        >
          <ChevronRight
            aria-hidden="true"
            className={cn("size-3.5 shrink-0 transition-transform", open && "rotate-90")}
          />
          <span className="font-medium text-foreground">Frontmatter</span>
          <span className="tabular-nums">
            {t("coding.files.frontmatterLines", { count: lineCount })}
          </span>
        </button>
      </CollapsibleTrigger>
      <CollapsibleContent>
        <FrontmatterYamlCode yaml={yaml} />
      </CollapsibleContent>
    </Collapsible>
  );
}

function FrontmatterYamlCode({ yaml }: { yaml: string }) {
  const lines = useHighlightedCode(yaml, "yaml");
  return (
    <CodeBlockContent
      data-selectable
      className="max-h-80 border-t border-border bg-muted/20 text-xs"
    >
      {lines.map((line, index) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: YAML 行列表只随内容整体替换
        <CodeBlockLine key={index}>{line}</CodeBlockLine>
      ))}
    </CodeBlockContent>
  );
}

type DirectoryProps = {
  /** 在终端面板新开一个标签，进到这个目录（绝对路径）。 */
  onOpenInTerminal?: (dir: string) => void;
  project: string;
  dir: string;
  depth: number;
  expanded: Set<string>;
  status?: GitStatus;
  selected?: string;
  onToggle: (path: string) => void;
  onOpen: (path: string, pin: boolean) => void;
};

/** 一层目录的内容。展开的子目录递归渲染，每层各自读取。 */
function DirectoryChildren(props: DirectoryProps) {
  const { t } = useT();
  const { project, dir, depth, expanded, status, selected, onToggle, onOpen } = props;
  const listing = useQuery({
    queryKey: ["workspace", "fs-dir", project, dir],
    enabled: isDesktop,
    retry: false,
    staleTime: Number.POSITIVE_INFINITY,
    queryFn: async () => {
      const entries = await readDirectory(joinPath(project, dir));
      return sortEntries(
        entries
          .filter((entry) => entry.name !== ".git" && (entry.isDirectory || entry.isFile))
          .map((entry) => ({ name: entry.name, isDirectory: entry.isDirectory })),
      );
    },
  });
  if (listing.isLoading)
    return depth === 0 ? <PanelNote role="status">{t("coding.files.loadingDir")}</PanelNote> : null;
  if (listing.isError)
    return (
      <PanelNote role="alert" className="text-destructive">
        {t("coding.files.readDirError")}
      </PanelNote>
    );
  return (
    <>
      {listing.data?.map((entry) => {
        const path = dir ? `${dir}/${entry.name}` : entry.name;
        const open = entry.isDirectory && expanded.has(path);
        return (
          <div key={path}>
            <FileContextMenu
              project={project}
              path={path}
              isDirectory={entry.isDirectory}
              onOpen={() => onOpen(path, true)}
              onOpenInTerminal={props.onOpenInTerminal}
            >
              <FileTreeRow
                name={entry.name}
                path={path}
                depth={depth}
                isDirectory={entry.isDirectory}
                expanded={open}
                selected={!entry.isDirectory && selected === path}
                mark={entry.isDirectory ? undefined : fileMark(status, path)}
                changed={entry.isDirectory && folderHasChanges(status, path)}
                ignored={isIgnored(status, path)}
                onClick={() => (entry.isDirectory ? onToggle(path) : onOpen(path, false))}
                onDoubleClick={() => {
                  if (!entry.isDirectory) onOpen(path, true);
                }}
              />
            </FileContextMenu>
            {open && <DirectoryChildren {...props} dir={path} depth={depth + 1} />}
          </div>
        );
      })}
    </>
  );
}

const IMAGE = /\.(png|jpe?g|webp|gif)$/i;

/**
 * 文件树里一行的右键菜单：附加到输入框、复制路径、用别的应用打开、在 Finder 里显示、在终端里打开。
 * 后三个要 Mac App 才有，浏览器里开发时灰掉。
 */
function FileContextMenu({
  project,
  path,
  isDirectory,
  onOpen,
  onOpenInTerminal,
  children,
}: {
  project: string;
  path: string;
  isDirectory: boolean;
  onOpen: () => void;
  onOpenInTerminal?: (dir: string) => void;
  children: React.ReactNode;
}) {
  const { t } = useT();
  const absolute = joinPath(project, path);
  const apps = useQuery({
    queryKey: ["desktop", "open-with-apps"],
    enabled: isDesktop,
    staleTime: Number.POSITIVE_INFINITY,
    queryFn: fileOpenWithApps,
  });
  const copy = (text: string) => void navigator.clipboard.writeText(text).catch(() => {});
  const openWith = (app?: string) => void fileOpenWith(absolute, app ?? null).catch(() => {});
  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>{children}</ContextMenuTrigger>
      <ContextMenuContent className="w-52">
        {!isDirectory && (
          <ContextMenuItem onSelect={onOpen}>{t("coding.files.ctx.open")}</ContextMenuItem>
        )}
        <ContextMenuItem
          onSelect={() =>
            attachmentRequests.send({
              project,
              path: absolute,
              kind: isDirectory ? "folder" : IMAGE.test(path) ? "image" : "file",
            })
          }
        >
          {t("coding.files.ctx.attach")}
        </ContextMenuItem>
        <ContextMenuSub>
          <ContextMenuSubTrigger>{t("coding.files.ctx.copy")}</ContextMenuSubTrigger>
          <ContextMenuSubContent>
            <ContextMenuItem onSelect={() => copy(absolute)}>
              {t("coding.files.ctx.copyPath")}
            </ContextMenuItem>
            <ContextMenuItem onSelect={() => copy(path)}>
              {t("coding.files.ctx.copyRelativePath")}
            </ContextMenuItem>
            <ContextMenuItem onSelect={() => copy(baseName(path))}>
              {t("coding.files.ctx.copyName")}
            </ContextMenuItem>
          </ContextMenuSubContent>
        </ContextMenuSub>
        <ContextMenuSeparator />
        <ContextMenuSub>
          <ContextMenuSubTrigger disabled={!isDesktop}>
            {t("coding.files.ctx.openWith")}
          </ContextMenuSubTrigger>
          <ContextMenuSubContent>
            <ContextMenuItem onSelect={() => openWith()}>
              {t("coding.files.ctx.defaultApp")}
            </ContextMenuItem>
            {Boolean(apps.data?.length) && <ContextMenuSeparator />}
            {apps.data?.map((app) => (
              <ContextMenuItem key={app} onSelect={() => openWith(app)}>
                {app}
              </ContextMenuItem>
            ))}
          </ContextMenuSubContent>
        </ContextMenuSub>
        <ContextMenuItem
          disabled={!isDesktop}
          onSelect={() => void fileReveal(absolute).catch(() => {})}
        >
          {t("coding.files.ctx.revealInFinder")}
        </ContextMenuItem>
        <ContextMenuSeparator />
        <ContextMenuItem
          disabled={!isDesktop || !onOpenInTerminal}
          onSelect={() =>
            onOpenInTerminal?.(isDirectory ? absolute : joinPath(project, parentPath(path)))
          }
        >
          {t("coding.files.ctx.openInTerminal")}
        </ContextMenuItem>
      </ContextMenuContent>
    </ContextMenu>
  );
}

/** 按文件名模糊筛选，由主进程扫描项目文件（跳过 .git 和 .gitignore 里的文件）。 */
function NameSearch({
  query,
  project,
  status,
  onOpen,
}: {
  query: string;
  project: string;
  status?: GitStatus;
  onOpen: (path: string, pin: boolean) => void;
}) {
  const { t } = useT();
  const result = useQuery({
    queryKey: ["workspace", "fs-fuzzy", project, query],
    enabled: isDesktop,
    retry: false,
    queryFn: () => searchWorkspaceFiles(project, query),
  });
  if (result.isLoading)
    return <PanelNote role="status">{t("coding.files.search.finding")}</PanelNote>;
  if (result.isError)
    return (
      <PanelNote role="alert" className="text-destructive">
        {t("coding.files.search.nameError")}
      </PanelNote>
    );
  const files = result.data ?? [];
  if (!files.length) return <PanelNote>{t("coding.files.search.noMatches")}</PanelNote>;
  return (
    <ul aria-label={t("coding.files.search.matchedAria")}>
      {files.slice(0, 100).map((file) => {
        const dir = parentPath(file.path);
        return (
          <li key={file.path}>
            <button
              type="button"
              title={file.path}
              onClick={() => onOpen(file.path, false)}
              onDoubleClick={() => onOpen(file.path, true)}
              className="flex h-7 w-full min-w-0 items-center gap-1.5 rounded-sm px-2 text-left text-sm outline-none hover:bg-accent focus-visible:bg-accent"
            >
              <FileIcon path={file.path} />
              <span
                className={cn(
                  "shrink-0 truncate",
                  fileMark(status, file.path) && "text-amber-600 dark:text-amber-400",
                )}
              >
                {file.fileName}
              </span>
              {dir && <span className="min-w-0 truncate text-xs text-muted-foreground">{dir}</span>}
            </button>
          </li>
        );
      })}
    </ul>
  );
}

/** 「?关键词」搜文件内容：git grep，含没跟踪的文件，不含被忽略的。 */
function ContentSearch({
  query,
  project,
  git,
  onOpen,
}: {
  query: string;
  project: string;
  git: (args: string[]) => Promise<GitExecResult>;
  onOpen: (path: string, line: number) => void;
}) {
  const { t } = useT();
  const result = useQuery({
    queryKey: ["workspace", "fs-grep", project, query],
    enabled: isDesktop && Boolean(query),
    retry: false,
    queryFn: async () => {
      const out = await git([
        "grep",
        "-n",
        "-z",
        "-I",
        "-i",
        "-F",
        "--untracked",
        "--no-color",
        "-e",
        query,
        "--",
      ]);
      // 1 表示没找到，不算出错。
      if (out.exitCode > 1) throw new Error(t("coding.files.search.contentError"));
      return parseGrep(out.stdout);
    },
  });
  if (!query) return <PanelNote>{t("coding.files.search.contentPrompt")}</PanelNote>;
  if (result.isLoading)
    return <PanelNote role="status">{t("coding.files.search.searching")}</PanelNote>;
  if (result.isError)
    return (
      <PanelNote role="alert" className="text-destructive">
        {t("coding.files.search.contentError")}
      </PanelNote>
    );
  const matches = result.data ?? [];
  if (!matches.length) return <PanelNote>{t("coding.files.search.notFound")}</PanelNote>;
  const groups = new Map<string, typeof matches>();
  for (const match of matches) groups.set(match.path, [...(groups.get(match.path) ?? []), match]);
  return (
    <div className="flex flex-col gap-1">
      {[...groups].map(([path, lines]) => (
        <section key={path} aria-label={path}>
          <p className="flex h-7 min-w-0 items-center gap-1.5 px-2 text-sm" title={path}>
            <FileIcon path={path} />
            <span className="shrink-0 truncate">{baseName(path)}</span>
            <span className="min-w-0 truncate text-xs text-muted-foreground">
              {parentPath(path)}
            </span>
          </p>
          <ul>
            {lines.map((match) => (
              <li key={match.line}>
                <button
                  type="button"
                  onClick={() => onOpen(path, match.line)}
                  className="flex w-full min-w-0 items-baseline gap-2 rounded-sm py-1 pr-2 pl-7 text-left text-xs outline-none hover:bg-accent focus-visible:bg-accent"
                >
                  <span className="shrink-0 text-muted-foreground tabular-nums">{match.line}</span>
                  <span className="min-w-0 truncate font-mono">{match.text}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      ))}
      {matches.length >= 200 && <PanelNote>{t("coding.files.search.limitReached")}</PanelNote>}
    </div>
  );
}

function UnsupportedFileNote({
  message,
  role,
  messageClassName,
  onOpenExternal,
  onReveal,
}: {
  message: string;
  role?: string;
  messageClassName?: string;
  onOpenExternal?: () => void;
  onReveal?: () => void;
}) {
  const { t } = useT();
  return (
    <div className="flex flex-1 flex-col items-start gap-3 px-4 py-4">
      <p role={role} className={cn("text-sm text-muted-foreground", messageClassName)}>
        {message}
      </p>
      {(onOpenExternal || onReveal) && (
        <div className="flex flex-wrap items-center gap-2">
          {onOpenExternal && (
            <Button type="button" size="xs" variant="outline" onClick={onOpenExternal}>
              <ExternalLink aria-hidden="true" />
              {t("coding.files.preview.openExternal")}
            </Button>
          )}
          {onReveal && (
            <Button type="button" size="xs" variant="ghost" onClick={onReveal}>
              <FolderOpen aria-hidden="true" />
              {t("coding.files.preview.revealInFinder")}
            </Button>
          )}
        </div>
      )}
    </div>
  );
}

function PanelNote({
  className,
  ...props
}: {
  className?: string;
  role?: string;
  children: React.ReactNode;
}) {
  return <p className={cn("px-3 py-3 text-sm text-muted-foreground", className)} {...props} />;
}
