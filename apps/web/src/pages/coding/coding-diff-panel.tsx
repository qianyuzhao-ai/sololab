import { useQuery } from "@tanstack/react-query";
import { ArrowRight, ChevronRight, GitBranch, List } from "lucide-react";
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import {
  DEFAULT_DIFF_VIEW,
  DiffFileList,
  DiffFileSection,
  type DiffListOptions,
  type DiffViewOptions,
  groupDiffFiles,
} from "../../components/diff-view.tsx";
import { Button } from "../../components/ui/button.tsx";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "../../components/ui/collapsible.tsx";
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
import { parseFilePatch, splitUnifiedDiff } from "../../lib/coding/diff.ts";
import { gitExec } from "../../lib/desktop.ts";
import { isDesktop } from "../../lib/platform.ts";
import { cn } from "../../lib/utils.ts";

import { type CodingPanelControls, CodingPanelHeader } from "./coding-panel-header.tsx";

const COMMIT_LIMIT = 30;
// 默认展开的上限：单个文件行数太多、或者累计太多时先收起，免得一次渲染几万行。
const OPEN_FILE_LINES = 1000;
const OPEN_TOTAL_LINES = 4000;

/** 工作区里看哪一份：未提交的、相对主分支的全部、还是某一次提交。 */
type GitView = { type: "uncommitted" } | { type: "all" } | { type: "commit"; sha: string };
type Commit = { short: string; sha: string; subject: string; author: string; time: number };

const DIFF_OPTIONS = ["--no-ext-diff", "--no-textconv", "--no-color"];

type ListPosition = "auto" | "left" | "right";
/** 「更多」菜单里的显示选项，记在本机，下次打开还是这样。 */
type DiffPanelPrefs = DiffViewOptions &
  DiffListOptions & { listOpen: boolean; listPosition: ListPosition; ignoreWhitespace: boolean };

const PREFS_KEY = "sololab.coding.diff-panel";
const DEFAULT_PREFS: DiffPanelPrefs = {
  ...DEFAULT_DIFF_VIEW,
  groupByFolder: false,
  separateKinds: false,
  listOpen: true,
  listPosition: "auto",
  ignoreWhitespace: false,
};

function readPrefs(): DiffPanelPrefs {
  try {
    const saved = JSON.parse(localStorage.getItem(PREFS_KEY) ?? "null");
    if (!saved || typeof saved !== "object") return DEFAULT_PREFS;
    const prefs = { ...DEFAULT_PREFS };
    for (const key of Object.keys(DEFAULT_PREFS) as (keyof DiffPanelPrefs)[])
      if (typeof saved[key] === typeof DEFAULT_PREFS[key])
        Object.assign(prefs, { [key]: saved[key] });
    if (!["auto", "left", "right"].includes(prefs.listPosition)) prefs.listPosition = "auto";
    return prefs;
  } catch {
    return DEFAULT_PREFS;
  }
}

const LIST_POSITION_LABEL: Record<ListPosition, string> = {
  auto: "自动",
  left: "左侧",
  right: "右侧",
};

function gitViewKey(view: GitView) {
  return view.type === "commit" ? `commit:${view.sha}` : view.type;
}

/** 只看项目工作区的 git 改动。标题栏显示「主分支 → 当前分支」。 */
export function CodingDiffPanel({
  project,
  showHeader = true,
  headerTabs,
  ...controls
}: {
  project?: string;
  showHeader?: boolean;
  headerTabs?: ReactNode;
} & CodingPanelControls) {
  const [gitView, setGitView] = useState<GitView>({ type: "uncommitted" });
  const [prefs, setPrefs] = useState(readPrefs);
  const setPref = <K extends keyof DiffPanelPrefs>(key: K, value: DiffPanelPrefs[K]) =>
    setPrefs((previous) => ({ ...previous, [key]: value }));
  useEffect(() => {
    try {
      localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
    } catch {
      // 存不了就只在这次生效。
    }
  }, [prefs]);
  const listOpen = prefs.listOpen;
  const viewOptions: DiffViewOptions = {
    sideBySide: prefs.sideBySide,
    wrap: prefs.wrap,
    wordDiff: prefs.wordDiff,
  };
  const listOptions: DiffListOptions = {
    groupByFolder: prefs.groupByFolder,
    separateKinds: prefs.separateKinds,
  };
  const [openOverrides, setOpenOverrides] = useState<Record<string, boolean>>({});
  const scroller = useRef<HTMLDivElement>(null);

  const git = async (args: string[], error: string) => {
    if (!project) throw new Error(error);
    const result = await gitExec(project, args);
    if (result.exitCode !== 0) throw new Error(error);
    return result.stdout;
  };

  const gitEnabled = isDesktop && Boolean(project);
  const branch = useQuery({
    queryKey: ["workspace", "diff-branch", project],
    enabled: gitEnabled,
    retry: false,
    queryFn: async () => {
      const name = (await git(["rev-parse", "--abbrev-ref", "HEAD"], "无法读取当前分支。")).trim();
      // 游离 HEAD（detached）时没有分支名，显示提交短号。
      return name === "HEAD" ? (await git(["rev-parse", "--short", "HEAD"], "")).trim() : name;
    },
  });
  // 主分支跟当前分支的分叉点，「所有更改」从这里算。找不到（没有远端、也没有 main/master）就不显示这一项。
  const base = useQuery({
    queryKey: ["workspace", "diff-base", project],
    enabled: gitEnabled,
    retry: false,
    queryFn: async () => {
      for (const ref of ["origin/HEAD", "main", "master"]) {
        const sha = (await git(["merge-base", "HEAD", ref], "").catch(() => "")).trim();
        if (!sha) continue;
        const name =
          ref === "origin/HEAD"
            ? (await git(["rev-parse", "--abbrev-ref", ref], "").catch(() => "origin/HEAD"))
                .trim()
                .replace(/^origin\//, "")
            : ref;
        return { sha, name };
      }
      return null;
    },
  });
  const commits = useQuery({
    queryKey: ["workspace", "diff-commits", project],
    enabled: gitEnabled,
    retry: false,
    queryFn: async () => {
      const out = await git(
        ["log", `-n${COMMIT_LIMIT}`, "--no-color", "--format=%h%x1f%H%x1f%s%x1f%an%x1f%ct"],
        "无法读取提交记录。",
      );
      return out
        .split("\n")
        .filter(Boolean)
        .map((row): Commit => {
          const [short = "", sha = "", subject = "", author = "", time = "0"] = row.split("\x1f");
          return { short, sha, subject, author, time: Number(time) * 1000 };
        });
    },
  });
  const workspace = useQuery({
    queryKey: [
      "workspace",
      "diff-content",
      project,
      gitViewKey(gitView),
      base.data?.sha,
      prefs.ignoreWhitespace,
    ],
    enabled: gitEnabled && (gitView.type !== "all" || Boolean(base.data)),
    retry: false,
    queryFn: () => {
      const error = "无法读取 Git 改动。";
      const options = prefs.ignoreWhitespace ? [...DIFF_OPTIONS, "-w"] : DIFF_OPTIONS;
      if (gitView.type === "commit")
        return git(
          ["show", "--format=", "--diff-merges=first-parent", ...options, gitView.sha, "--"],
          error,
        );
      const from = gitView.type === "all" ? (base.data?.sha ?? "HEAD") : "HEAD";
      return git(["diff", ...options, from, "--"], error);
    },
  });

  // 改动区按文件清单的分组顺序排，两边对得上。
  const { groupByFolder, separateKinds } = prefs;
  const files = useMemo(() => {
    const parsed = splitUnifiedDiff(workspace.data ?? "").map((file) => ({
      path: file.path,
      file,
      diff: parseFilePatch(file),
    }));
    const ordered = groupDiffFiles(parsed, { groupByFolder, separateKinds }).flatMap((section) =>
      section.folders.flatMap((folder) => folder.files),
    );
    let total = 0;
    return ordered.map(({ file, diff }) => {
      const lines = diff.hunks.reduce((sum, hunk) => sum + hunk.lines.length, 0);
      total += lines;
      return { file, diff, defaultOpen: lines <= OPEN_FILE_LINES && total <= OPEN_TOTAL_LINES };
    });
  }, [workspace.data, groupByFolder, separateKinds]);

  const viewKey = gitViewKey(gitView);
  const isOpen = (path: string, fallback: boolean) =>
    openOverrides[`${viewKey}\0${path}`] ?? fallback;
  const setOpen = (path: string, open: boolean) =>
    setOpenOverrides((previous) => ({ ...previous, [`${viewKey}\0${path}`]: open }));

  const setAllOpen = (open: boolean) =>
    setOpenOverrides((previous) => {
      const next = { ...previous };
      for (const { file } of files) next[`${viewKey}\0${file.path}`] = open;
      return next;
    });

  const jumpTo = (path: string) => {
    setOpen(path, true);
    const target = scroller.current?.querySelector(`[data-diff-path="${CSS.escape(path)}"]`);
    target?.scrollIntoView({ block: "start" });
  };

  const selectGitView = (view: GitView) => {
    setGitView(view);
    scroller.current?.scrollTo({ top: 0 });
  };

  return (
    <aside id="coding-diff" aria-label="改动" className="h-full min-h-0 bg-background">
      <div className="flex h-full min-h-0 flex-col">
        {showHeader && (
          <CodingPanelHeader
            title="改动"
            closeLabel="收起右边栏"
            {...controls}
            tabs={
              headerTabs ??
              (branch.data ? (
                <BranchLabel base={base.data?.name} branch={branch.data} />
              ) : undefined)
            }
            actions={
              <Button
                type="button"
                size="icon-xs"
                variant="ghost"
                aria-label="改动文件列表"
                aria-pressed={listOpen}
                title="文件列表"
                className={cn(listOpen && "bg-accent")}
                onClick={() => setPref("listOpen", !listOpen)}
              >
                <List aria-hidden="true" />
              </Button>
            }
            menu={
              <>
                <DropdownMenuCheckboxItem
                  checked={listOpen}
                  onCheckedChange={(checked) => setPref("listOpen", checked === true)}
                >
                  显示文件
                </DropdownMenuCheckboxItem>
                <DropdownMenuSub>
                  <DropdownMenuSubTrigger>
                    文件列表位置
                    <span className="flex-1 pl-4 text-right text-muted-foreground">
                      {LIST_POSITION_LABEL[prefs.listPosition]}
                    </span>
                  </DropdownMenuSubTrigger>
                  <DropdownMenuSubContent>
                    <DropdownMenuRadioGroup
                      value={prefs.listPosition}
                      onValueChange={(value) =>
                        setPref(
                          "listPosition",
                          value === "left" || value === "right" ? value : "auto",
                        )
                      }
                    >
                      {(["auto", "left", "right"] as const).map((position) => (
                        <DropdownMenuRadioItem key={position} value={position}>
                          {LIST_POSITION_LABEL[position]}
                        </DropdownMenuRadioItem>
                      ))}
                    </DropdownMenuRadioGroup>
                  </DropdownMenuSubContent>
                </DropdownMenuSub>
                <DropdownMenuCheckboxItem
                  checked={prefs.groupByFolder}
                  onCheckedChange={(checked) => setPref("groupByFolder", checked === true)}
                >
                  按文件夹分组文件
                </DropdownMenuCheckboxItem>
                <DropdownMenuCheckboxItem
                  checked={prefs.separateKinds}
                  onCheckedChange={(checked) => setPref("separateKinds", checked === true)}
                >
                  分离测试文件、构建文件和生成的文件
                </DropdownMenuCheckboxItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem disabled={!files.length} onSelect={() => setAllOpen(false)}>
                  折叠所有文件
                </DropdownMenuItem>
                <DropdownMenuItem disabled={!files.length} onSelect={() => setAllOpen(true)}>
                  展开所有文件
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuCheckboxItem
                  checked={prefs.sideBySide}
                  onCheckedChange={(checked) => setPref("sideBySide", checked === true)}
                >
                  并排
                </DropdownMenuCheckboxItem>
                <DropdownMenuCheckboxItem
                  checked={prefs.wrap}
                  onCheckedChange={(checked) => setPref("wrap", checked === true)}
                >
                  自动换行
                </DropdownMenuCheckboxItem>
                <DropdownMenuCheckboxItem
                  checked={prefs.wordDiff}
                  onCheckedChange={(checked) => setPref("wordDiff", checked === true)}
                >
                  突出显示更改的字词
                </DropdownMenuCheckboxItem>
                <DropdownMenuCheckboxItem
                  checked={prefs.ignoreWhitespace}
                  onCheckedChange={(checked) => setPref("ignoreWhitespace", checked === true)}
                >
                  隐藏空白字符更改
                </DropdownMenuCheckboxItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  disabled={!project || workspace.isFetching}
                  onSelect={() => {
                    void branch.refetch();
                    void base.refetch();
                    void commits.refetch();
                    void workspace.refetch();
                  }}
                >
                  刷新
                </DropdownMenuItem>
              </>
            }
          />
        )}
        {headerTabs && branch.data && (
          <div className="flex h-9 shrink-0 items-center border-b border-border px-3">
            <BranchLabel base={base.data?.name} branch={branch.data} />
          </div>
        )}
        <div className="@container relative flex min-h-0 flex-1">
          <div ref={scroller} className="min-h-0 min-w-0 flex-1 overflow-auto overscroll-contain">
            {!project ? (
              <PanelNote>打开项目后可查看改动。</PanelNote>
            ) : workspace.isFetching && !workspace.data ? (
              <PanelNote role="status">正在读取工作区改动…</PanelNote>
            ) : workspace.isError ? (
              <PanelNote role="alert" className="text-destructive">
                无法读取工作区改动。请确认项目是已有提交的 Git 仓库。
              </PanelNote>
            ) : files.length ? (
              files.map(({ file, diff, defaultOpen }) => (
                <DiffFileSection
                  key={file.path}
                  data-diff-path={file.path}
                  file={file}
                  diff={diff}
                  options={viewOptions}
                  open={isOpen(file.path, defaultOpen)}
                  onOpenChange={(open) => setOpen(file.path, open)}
                />
              ))
            ) : (
              <PanelNote>
                {gitView.type === "uncommitted"
                  ? "没有未提交的改动。只统计已跟踪的文件。"
                  : "这里没有改动。"}
              </PanelNote>
            )}
          </div>
          {listOpen && (
            <nav
              aria-label="改动导航"
              className={cn(
                "absolute inset-y-0 z-20 flex w-64 flex-col border-border bg-background @2xl:static",
                prefs.listPosition === "left"
                  ? "left-0 order-first border-r"
                  : "right-0 order-last border-l",
              )}
            >
              <div className="min-h-0 flex-1 overflow-auto overscroll-contain">
                {files.length ? (
                  <DiffFileList
                    files={files.map(({ file, diff }) => ({
                      path: file.path,
                      additions: diff.additions,
                      deletions: diff.deletions,
                    }))}
                    onSelect={jumpTo}
                    options={listOptions}
                  />
                ) : (
                  <PanelNote>没有改动文件。</PanelNote>
                )}
              </div>
              {project && (
                <CommitList
                  commits={commits.data ?? []}
                  hasBase={Boolean(base.data)}
                  view={gitView}
                  onSelect={selectGitView}
                />
              )}
            </nav>
          )}
        </div>
      </div>
    </aside>
  );
}

/** 标题栏里的「主分支 → 当前分支」。就在主分支上、或找不到主分支时只显示当前分支。 */
function BranchLabel({ base, branch }: { base?: string; branch: string }) {
  return (
    <h2 className="flex min-w-0 items-center gap-1.5 text-sm font-medium" title={branch}>
      {base && base !== branch ? (
        <>
          <span className="shrink-0 text-muted-foreground">{base}</span>
          <ArrowRight aria-hidden="true" className="size-3.5 shrink-0 text-muted-foreground" />
          <span className="sr-only">到</span>
        </>
      ) : (
        <GitBranch aria-hidden="true" className="size-3.5 shrink-0 text-muted-foreground" />
      )}
      <span className="min-w-0 truncate">{branch}</span>
    </h2>
  );
}

function PanelNote({
  className,
  ...props
}: {
  className?: string;
  role?: string;
  children: ReactNode;
}) {
  return <p className={cn("px-4 py-3 text-sm text-muted-foreground", className)} {...props} />;
}

const relativeTime = new Intl.RelativeTimeFormat("zh-CN", { numeric: "auto" });
const TIME_UNITS: [Intl.RelativeTimeFormatUnit, number][] = [
  ["year", 365 * 24 * 3600],
  ["month", 30 * 24 * 3600],
  ["day", 24 * 3600],
  ["hour", 3600],
  ["minute", 60],
];

function timeAgo(time: number) {
  const seconds = (time - Date.now()) / 1000;
  for (const [unit, size] of TIME_UNITS) {
    if (Math.abs(seconds) >= size) return relativeTime.format(Math.round(seconds / size), unit);
  }
  return "刚刚";
}

/** 提交记录：所有更改（相对主分支）、未提交的更改，再往下是最近的提交。 */
function CommitList({
  commits,
  hasBase,
  view,
  onSelect,
}: {
  commits: Commit[];
  hasBase: boolean;
  view: GitView;
  onSelect: (view: GitView) => void;
}) {
  const [open, setOpen] = useState(true);
  const key = gitViewKey(view);
  return (
    <Collapsible
      open={open}
      onOpenChange={setOpen}
      className="flex max-h-1/2 shrink-0 flex-col border-t border-border"
    >
      <CollapsibleTrigger className="group/commits flex h-9 shrink-0 items-center gap-1.5 px-3 text-sm font-medium outline-none focus-visible:bg-accent">
        <ChevronRight
          aria-hidden="true"
          className="size-3.5 text-muted-foreground transition-transform group-data-[state=open]/commits:rotate-90"
        />
        提交记录
        <span className="ml-auto text-xs font-normal text-muted-foreground tabular-nums">
          {commits.length}
        </span>
      </CollapsibleTrigger>
      <CollapsibleContent className="min-h-0 overflow-auto overscroll-contain px-1 pb-1">
        <ul aria-label="提交记录" className="flex flex-col">
          {hasBase && (
            <CommitRow selected={key === "all"} onClick={() => onSelect({ type: "all" })}>
              所有更改
            </CommitRow>
          )}
          <CommitRow
            selected={key === "uncommitted"}
            onClick={() => onSelect({ type: "uncommitted" })}
          >
            未提交的更改
          </CommitRow>
          {commits.map((commit) => (
            <CommitRow
              key={commit.sha}
              selected={key === `commit:${commit.sha}`}
              onClick={() => onSelect({ type: "commit", sha: commit.sha })}
              meta={`${commit.short} · ${commit.author} · ${timeAgo(commit.time)}`}
            >
              {commit.subject}
            </CommitRow>
          ))}
        </ul>
      </CollapsibleContent>
    </Collapsible>
  );
}

function CommitRow({
  selected,
  onClick,
  meta,
  children,
}: {
  selected: boolean;
  onClick: () => void;
  meta?: string;
  children: string;
}) {
  return (
    <li>
      <button
        type="button"
        aria-current={selected || undefined}
        onClick={onClick}
        title={children}
        className={cn(
          "flex w-full min-w-0 flex-col items-start gap-0.5 rounded-md px-2 py-1.5 text-left text-sm outline-none hover:bg-accent focus-visible:bg-accent",
          selected && "bg-accent",
        )}
      >
        <span className="w-full truncate">{children}</span>
        {meta && <span className="w-full truncate text-xs text-muted-foreground">{meta}</span>}
      </button>
    </li>
  );
}
