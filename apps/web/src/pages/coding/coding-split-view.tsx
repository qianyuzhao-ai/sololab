import type { AgentPresetId, AgentSessionInfo } from "@sololab/desktop/api";
import {
  ArrowDown,
  ArrowLeft,
  ArrowLeftRight,
  ArrowRight,
  ArrowUp,
  Columns2,
  Folder,
  Rows2,
  X,
} from "lucide-react";
import { type DragEvent, type ReactNode, useEffect, useState } from "react";
import { Button } from "../../components/ui/button.tsx";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "../../components/ui/dropdown-menu.tsx";
import {
  ResizableHandle,
  ResizablePanel,
  ResizablePanelGroup,
} from "../../components/ui/resizable.tsx";
import type { SessionIndicator } from "../../lib/coding/session-unread.ts";
import {
  type ChatPane,
  countPanes,
  type DropZone,
  MAX_SPLIT_PANES,
  resolveDropZone,
  type SplitBranchNode,
  type SplitLayoutNode,
  type SplitWorkspaceState,
} from "../../lib/coding/split-layout.ts";
import { type MessageKey, type MessageParams, useT } from "../../lib/i18n/index.ts";
import { cn } from "../../lib/utils.ts";

/** 自定义拖拽 MIME：避免写 text/plain 或 Files，以免干扰输入框或文件附件拖放。 */
export const CHAT_DRAG_MIME = "application/x-sololab-chat-session";

export type ChatDragPayload =
  | {
      kind: "sidebar-session";
      session: {
        sessionId: string;
        cwd: string;
        project?: string;
        presetId?: AgentPresetId;
      };
      info: AgentSessionInfo;
      title: string;
    }
  | {
      kind: "sidebar-new-chat";
      project: string | null;
      title: string;
    }
  | {
      kind: "pane";
      paneId: string;
      title: string;
    };

export type PaneMeta = {
  title: string;
  projectLabel?: string;
  projectPath?: string;
  indicator?: SessionIndicator;
};

type CodingSplitViewProps = {
  workspace: SplitWorkspaceState;
  /** 侧栏展开时卡片顶部有 6px 留白，顶栏采用紧凑高度与红绿灯中心齐平。 */
  compactHeader?: boolean;
  /** 单屏模式下渲染在唯一窗格顶部的顶栏，放在窗格内部让拖拽分屏示意框能贴齐整张卡片上下边界。 */
  singlePaneHeader?: ReactNode;
  draggingPayload: ChatDragPayload | null;
  canSplitDrag: boolean;
  getPaneMeta: (pane: ChatPane) => PaneMeta;
  renderPane: (pane: ChatPane, context: { isFocused: boolean; isSplit: boolean }) => ReactNode;
  /** 多屏模式下注入到单个窗格顶栏最左侧的内容（例如侧栏收起时的展开按钮）。 */
  renderPaneHeaderLead?: (pane: ChatPane) => ReactNode;
  /** 多屏模式下注入到单个窗格顶栏最右侧的全局操作（例如会话面板、右侧工具栏按钮）。 */
  renderPaneHeaderActions?: (pane: ChatPane) => ReactNode;
  onFocusPane: (paneId: string) => void;
  onClosePane: (paneId: string) => void;
  onSplitNewDraft: (paneId: string, position: "right" | "bottom") => void;
  onBranchResize: (splitId: string, sizes: [number, number]) => void;
  onStartPaneDrag: (pane: ChatPane, event: DragEvent<HTMLElement>) => void;
  onEndDrag: () => void;
  onDropOnPane: (targetPaneId: string, zone: DropZone) => void;
};

function childPanelId(node: SplitLayoutNode): string {
  return node.type === "leaf" ? `coding-split-leaf-${node.paneId}` : `coding-split-node-${node.id}`;
}

function hasChatDragType(event: DragEvent<HTMLElement>): boolean {
  const types = event.dataTransfer?.types;
  if (!types) return false;
  return Array.from(types).includes(CHAT_DRAG_MIME);
}

function dropZonePreviewClass(zone: DropZone): string {
  switch (zone) {
    case "top":
      return "inset-x-0 top-0 h-[calc(50%-0.25rem)]";
    case "bottom":
      return "inset-x-0 bottom-0 h-[calc(50%-0.25rem)]";
    case "left":
      return "inset-y-0 left-0 w-[calc(50%-0.25rem)]";
    case "right":
      return "inset-y-0 right-0 w-[calc(50%-0.25rem)]";
    case "center":
      return "inset-0";
  }
}

function dropZoneHint(
  zone: DropZone,
  payload: ChatDragPayload,
  canSplit: boolean,
  t: (key: MessageKey, params?: MessageParams) => string,
): { icon: ReactNode; label: string } {
  switch (zone) {
    case "top":
      return {
        icon: <ArrowUp aria-hidden="true" className="size-3.5" />,
        label: t("coding.split.zone.top"),
      };
    case "bottom":
      return {
        icon: <ArrowDown aria-hidden="true" className="size-3.5" />,
        label: t("coding.split.zone.bottom"),
      };
    case "left":
      return {
        icon: <ArrowLeft aria-hidden="true" className="size-3.5" />,
        label: t("coding.split.zone.left"),
      };
    case "right":
      return {
        icon: <ArrowRight aria-hidden="true" className="size-3.5" />,
        label: t("coding.split.zone.right"),
      };
    case "center":
      if (payload.kind === "pane") {
        return {
          icon: <ArrowLeftRight aria-hidden="true" className="size-3.5" />,
          label: t("coding.split.zone.swap"),
        };
      }
      return {
        icon: <ArrowLeftRight aria-hidden="true" className="size-3.5" />,
        label: canSplit
          ? t("coding.split.zone.replace")
          : t("coding.split.zone.replaceMax", { max: MAX_SPLIT_PANES }),
      };
  }
}

function DropZoneOverlay({
  draggingPayload,
  canSplitDrag,
  onDropZone,
  onEndDrag,
  ariaLabel,
}: {
  draggingPayload: ChatDragPayload;
  canSplitDrag: boolean;
  onDropZone: (zone: DropZone) => void;
  onEndDrag: () => void;
  ariaLabel: string;
}) {
  const { t } = useT();
  const [activeZone, setActiveZone] = useState<DropZone | null>(null);

  const computeZone = (event: DragEvent<HTMLElement>): DropZone => {
    const rect = event.currentTarget.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) {
      return activeZone ?? "center";
    }
    return resolveDropZone({
      relX: (event.clientX - rect.left) / rect.width,
      relY: (event.clientY - rect.top) / rect.height,
      canSplit: canSplitDrag,
      allowCenter: true,
    });
  };

  const hint = activeZone ? dropZoneHint(activeZone, draggingPayload, canSplitDrag, t) : null;

  return (
    <section
      data-split-drop-overlay
      aria-label={ariaLabel}
      className="absolute inset-0 z-40"
      onDragEnter={(event) => {
        if (!hasChatDragType(event)) return;
        event.preventDefault();
        event.stopPropagation();
        setActiveZone(computeZone(event));
      }}
      onDragOver={(event) => {
        if (!hasChatDragType(event)) return;
        event.preventDefault();
        event.stopPropagation();
        if (event.dataTransfer) {
          event.dataTransfer.dropEffect = draggingPayload.kind === "pane" ? "move" : "copy";
        }
        const nextZone = computeZone(event);
        setActiveZone((current) => (current === nextZone ? current : nextZone));
      }}
      onDragLeave={(event) => {
        const nextTarget = event.relatedTarget as Node | null;
        if (nextTarget && event.currentTarget.contains(nextTarget)) return;
        setActiveZone(null);
      }}
      onDrop={(event) => {
        if (!hasChatDragType(event)) return;
        event.preventDefault();
        event.stopPropagation();
        const zone = computeZone(event);
        setActiveZone(null);
        onDropZone(zone);
        onEndDrag();
      }}
    >
      {activeZone && hint && (
        <div
          aria-hidden="true"
          className={cn(
            "pointer-events-none absolute flex items-center justify-center rounded-xl border-2 border-ring bg-accent/55 shadow-sm transition-all duration-75",
            dropZonePreviewClass(activeZone),
          )}
        >
          <span className="flex items-center gap-1.5 rounded-full border border-border bg-popover/95 px-3 py-1.5 text-xs font-medium text-popover-foreground shadow-elevation-floating">
            {hint.icon}
            <span>{hint.label}</span>
          </span>
        </div>
      )}
    </section>
  );
}

/** 打开插件页时如果从左侧栏拖过来会话，允许直接放下切回对话并分屏。 */
export function PluginsDropOverlay({
  draggingPayload,
  canSplitDrag,
  onDrop,
  onEndDrag,
}: {
  draggingPayload: ChatDragPayload | null;
  canSplitDrag: boolean;
  onDrop: (zone: DropZone) => void;
  onEndDrag: () => void;
}) {
  const { t } = useT();
  if (!draggingPayload || draggingPayload.kind === "pane") return null;
  return (
    <DropZoneOverlay
      draggingPayload={draggingPayload}
      canSplitDrag={canSplitDrag}
      onDropZone={onDrop}
      onEndDrag={onEndDrag}
      ariaLabel={t("coding.split.pluginsDropAria")}
    />
  );
}

function PaneStatusDot({
  indicator,
  isFocused,
}: {
  indicator?: SessionIndicator;
  isFocused: boolean;
}) {
  const { t } = useT();
  if (indicator === "approval") {
    return (
      <span
        role="img"
        aria-label={t("coding.sidebar.indicator.approval")}
        title={t("coding.sidebar.indicator.approval")}
        className="size-2 shrink-0 rounded-full bg-amber-600 dark:bg-amber-400"
      />
    );
  }
  if (indicator === "running") {
    return (
      <span
        role="img"
        aria-label={t("coding.sidebar.indicator.running")}
        title={t("coding.sidebar.indicator.running")}
        className="size-2 shrink-0 animate-pulse rounded-full bg-primary"
      />
    );
  }
  if (indicator === "unread") {
    return (
      <span
        role="img"
        aria-label={t("coding.sidebar.indicator.unreadAria")}
        title={t("coding.sidebar.indicator.unreadTitle")}
        className="size-2 shrink-0 rounded-full bg-green-600 dark:bg-green-400"
      />
    );
  }
  return (
    <span
      aria-hidden="true"
      className={cn(
        "size-1.5 shrink-0 rounded-full transition-colors",
        isFocused ? "bg-foreground/80" : "bg-muted-foreground/30",
      )}
    />
  );
}

function ChatPaneHeader({
  pane,
  meta,
  isFocused,
  compactHeader = false,
  canSplitMore,
  headerLead,
  headerActions,
  onSplitNewDraft,
  onClosePane,
  onStartPaneDrag,
  onEndDrag,
}: {
  pane: ChatPane;
  meta: PaneMeta;
  isFocused: boolean;
  compactHeader?: boolean;
  canSplitMore: boolean;
  headerLead?: ReactNode;
  headerActions?: ReactNode;
  onSplitNewDraft: (paneId: string, position: "right" | "bottom") => void;
  onClosePane: (paneId: string) => void;
  onStartPaneDrag: (pane: ChatPane, event: DragEvent<HTMLElement>) => void;
  onEndDrag: () => void;
}) {
  const { t } = useT();
  return (
    <header
      data-pane-header
      data-drag-region
      className={cn(
        "flex shrink-0 items-center gap-1.5 bg-background px-3 select-none",
        compactHeader ? "h-9 pb-1.5" : "h-11",
        isFocused ? "text-foreground" : "text-muted-foreground hover:text-foreground",
      )}
    >
      {headerLead}
      <button
        type="button"
        draggable
        onDragStart={(event) => onStartPaneDrag(pane, event)}
        onDragEnd={onEndDrag}
        aria-label={t("coding.split.dragOrFocusAria", { title: meta.title })}
        className="flex h-full min-w-0 flex-1 cursor-grab items-center gap-1.5 text-left outline-none focus-visible:underline active:cursor-grabbing"
      >
        <PaneStatusDot indicator={meta.indicator} isFocused={isFocused} />
        {meta.projectLabel && (
          <>
            <Folder aria-hidden="true" className="size-3.5 shrink-0 text-text-tertiary" />
            <span
              className="max-w-28 shrink-0 truncate text-[13px] text-text-tertiary"
              title={meta.projectPath}
            >
              {meta.projectLabel}
            </span>
            <span aria-hidden="true" className="text-[13px] text-text-placeholder">
              /
            </span>
          </>
        )}
        <span className="min-w-0 flex-1 truncate text-[13px] font-medium" title={meta.title}>
          {meta.title}
        </span>
      </button>
      <div className="ml-auto flex shrink-0 items-center gap-0.5">
        {canSplitMore && (
          <DropdownMenu modal={false}>
            <DropdownMenuTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                className="text-muted-foreground hover:text-foreground"
                aria-label={t("coding.split.actions")}
                title={t("coding.split.actions")}
              >
                <Columns2 aria-hidden="true" className="size-3.5" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-max whitespace-nowrap">
              <DropdownMenuItem onSelect={() => onSplitNewDraft(pane.id, "right")}>
                <Columns2 aria-hidden="true" />
                {t("coding.split.newRight")}
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => onSplitNewDraft(pane.id, "bottom")}>
                <Rows2 aria-hidden="true" />
                {t("coding.split.newBottom")}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        )}
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          className="text-muted-foreground hover:text-foreground"
          aria-label={t("coding.split.closePane")}
          title={t("coding.split.closePane")}
          onClick={() => onClosePane(pane.id)}
        >
          <X aria-hidden="true" className="size-3.5" />
        </Button>
        {headerActions && (
          <>
            <span aria-hidden="true" className="mx-1 h-4 w-px bg-border" />
            {headerActions}
          </>
        )}
      </div>
    </header>
  );
}

function PaneSlot({
  pane,
  meta,
  isFocused,
  isSplit,
  compactHeader,
  singlePaneHeader,
  canSplitMore,
  draggingPayload,
  canSplitDrag,
  renderPane,
  renderPaneHeaderLead,
  renderPaneHeaderActions,
  onFocusPane,
  onClosePane,
  onSplitNewDraft,
  onStartPaneDrag,
  onEndDrag,
  onDropOnPane,
}: {
  pane: ChatPane;
  meta: PaneMeta;
  isFocused: boolean;
  isSplit: boolean;
  compactHeader: boolean;
  singlePaneHeader?: ReactNode;
  canSplitMore: boolean;
  draggingPayload: ChatDragPayload | null;
  canSplitDrag: boolean;
  renderPane: (pane: ChatPane, context: { isFocused: boolean; isSplit: boolean }) => ReactNode;
  renderPaneHeaderLead?: (pane: ChatPane) => ReactNode;
  renderPaneHeaderActions?: (pane: ChatPane) => ReactNode;
  onFocusPane: (paneId: string) => void;
  onClosePane: (paneId: string) => void;
  onSplitNewDraft: (paneId: string, position: "right" | "bottom") => void;
  onStartPaneDrag: (pane: ChatPane, event: DragEvent<HTMLElement>) => void;
  onEndDrag: () => void;
  onDropOnPane: (targetPaneId: string, zone: DropZone) => void;
}) {
  const { t } = useT();
  const isSameSessionPane =
    draggingPayload?.kind === "sidebar-session" &&
    pane.content.kind === "session" &&
    pane.content.sessionId === draggingPayload.session.sessionId;
  const showOverlay =
    draggingPayload !== null &&
    !(draggingPayload.kind === "pane" && draggingPayload.paneId === pane.id) &&
    !isSameSessionPane;
  const [overlayKey, setOverlayKey] = useState(0);

  useEffect(() => {
    if (!showOverlay) setOverlayKey((n) => n + 1);
  }, [showOverlay]);

  return (
    <div
      data-pane-id={pane.id}
      data-pane-project={meta.projectPath ?? ""}
      data-focused={isFocused ? "true" : "false"}
      className={cn(
        "relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-background text-foreground",
        isSplit &&
          (isFocused
            ? "rounded-xl border border-foreground/20"
            : "rounded-xl border border-border"),
      )}
      onPointerDownCapture={() => onFocusPane(pane.id)}
      onFocusCapture={() => onFocusPane(pane.id)}
    >
      {isSplit ? (
        <ChatPaneHeader
          pane={pane}
          meta={meta}
          isFocused={isFocused}
          compactHeader={compactHeader}
          canSplitMore={canSplitMore}
          headerLead={renderPaneHeaderLead?.(pane)}
          headerActions={renderPaneHeaderActions?.(pane)}
          onSplitNewDraft={onSplitNewDraft}
          onClosePane={onClosePane}
          onStartPaneDrag={onStartPaneDrag}
          onEndDrag={onEndDrag}
        />
      ) : (
        singlePaneHeader
      )}
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        {renderPane(pane, { isFocused, isSplit })}
      </div>
      {showOverlay && draggingPayload && (
        <DropZoneOverlay
          key={overlayKey}
          draggingPayload={draggingPayload}
          canSplitDrag={canSplitDrag}
          onDropZone={(zone) => onDropOnPane(pane.id, zone)}
          onEndDrag={onEndDrag}
          ariaLabel={t("coding.split.dropOnPaneAria", { title: meta.title })}
        />
      )}
    </div>
  );
}

function SplitTreeNode({
  node,
  workspace,
  isSplit,
  compactHeader,
  singlePaneHeader,
  canSplitMore,
  draggingPayload,
  canSplitDrag,
  getPaneMeta,
  renderPane,
  renderPaneHeaderLead,
  renderPaneHeaderActions,
  onFocusPane,
  onClosePane,
  onSplitNewDraft,
  onBranchResize,
  onStartPaneDrag,
  onEndDrag,
  onDropOnPane,
}: {
  node: SplitLayoutNode;
  workspace: SplitWorkspaceState;
  isSplit: boolean;
  compactHeader: boolean;
  singlePaneHeader?: ReactNode;
  canSplitMore: boolean;
  draggingPayload: ChatDragPayload | null;
  canSplitDrag: boolean;
  getPaneMeta: (pane: ChatPane) => PaneMeta;
  renderPane: (pane: ChatPane, context: { isFocused: boolean; isSplit: boolean }) => ReactNode;
  renderPaneHeaderLead?: (pane: ChatPane) => ReactNode;
  renderPaneHeaderActions?: (pane: ChatPane) => ReactNode;
  onFocusPane: (paneId: string) => void;
  onClosePane: (paneId: string) => void;
  onSplitNewDraft: (paneId: string, position: "right" | "bottom") => void;
  onBranchResize: (splitId: string, sizes: [number, number]) => void;
  onStartPaneDrag: (pane: ChatPane, event: DragEvent<HTMLElement>) => void;
  onEndDrag: () => void;
  onDropOnPane: (targetPaneId: string, zone: DropZone) => void;
}) {
  if (node.type === "leaf") {
    const pane = workspace.panes[node.paneId];
    if (!pane) return null;
    return (
      <PaneSlot
        pane={pane}
        meta={getPaneMeta(pane)}
        isFocused={workspace.focusedPaneId === pane.id}
        isSplit={isSplit}
        compactHeader={compactHeader}
        singlePaneHeader={singlePaneHeader}
        canSplitMore={canSplitMore}
        draggingPayload={draggingPayload}
        canSplitDrag={canSplitDrag}
        renderPane={renderPane}
        renderPaneHeaderLead={renderPaneHeaderLead}
        renderPaneHeaderActions={renderPaneHeaderActions}
        onFocusPane={onFocusPane}
        onClosePane={onClosePane}
        onSplitNewDraft={onSplitNewDraft}
        onStartPaneDrag={onStartPaneDrag}
        onEndDrag={onEndDrag}
        onDropOnPane={onDropOnPane}
      />
    );
  }

  return (
    <SplitBranch
      branch={node}
      workspace={workspace}
      isSplit={isSplit}
      compactHeader={compactHeader}
      canSplitMore={canSplitMore}
      draggingPayload={draggingPayload}
      canSplitDrag={canSplitDrag}
      getPaneMeta={getPaneMeta}
      renderPane={renderPane}
      renderPaneHeaderLead={renderPaneHeaderLead}
      renderPaneHeaderActions={renderPaneHeaderActions}
      onFocusPane={onFocusPane}
      onClosePane={onClosePane}
      onSplitNewDraft={onSplitNewDraft}
      onBranchResize={onBranchResize}
      onStartPaneDrag={onStartPaneDrag}
      onEndDrag={onEndDrag}
      onDropOnPane={onDropOnPane}
    />
  );
}

function SplitBranch({
  branch,
  workspace,
  isSplit,
  compactHeader,
  canSplitMore,
  draggingPayload,
  canSplitDrag,
  getPaneMeta,
  renderPane,
  renderPaneHeaderLead,
  renderPaneHeaderActions,
  onFocusPane,
  onClosePane,
  onSplitNewDraft,
  onBranchResize,
  onStartPaneDrag,
  onEndDrag,
  onDropOnPane,
}: {
  branch: SplitBranchNode;
  workspace: SplitWorkspaceState;
  isSplit: boolean;
  compactHeader: boolean;
  canSplitMore: boolean;
  draggingPayload: ChatDragPayload | null;
  canSplitDrag: boolean;
  getPaneMeta: (pane: ChatPane) => PaneMeta;
  renderPane: (pane: ChatPane, context: { isFocused: boolean; isSplit: boolean }) => ReactNode;
  renderPaneHeaderLead?: (pane: ChatPane) => ReactNode;
  renderPaneHeaderActions?: (pane: ChatPane) => ReactNode;
  onFocusPane: (paneId: string) => void;
  onClosePane: (paneId: string) => void;
  onSplitNewDraft: (paneId: string, position: "right" | "bottom") => void;
  onBranchResize: (splitId: string, sizes: [number, number]) => void;
  onStartPaneDrag: (pane: ChatPane, event: DragEvent<HTMLElement>) => void;
  onEndDrag: () => void;
  onDropOnPane: (targetPaneId: string, zone: DropZone) => void;
}) {
  const { t } = useT();
  const firstId = childPanelId(branch.children[0]);
  const secondId = childPanelId(branch.children[1]);

  return (
    <ResizablePanelGroup
      key={branch.id}
      id={`coding-split-group-${branch.id}`}
      orientation={branch.direction}
      defaultLayout={{
        [firstId]: branch.sizes[0],
        [secondId]: branch.sizes[1],
      }}
      className="min-h-0 min-w-0 flex-1"
      onLayoutChanged={(layout, meta) => {
        if (!meta.isUserInteraction) return;
        const source = meta.requestedLayout ?? layout;
        const first = source[firstId];
        const second = source[secondId];
        if (typeof first === "number" && typeof second === "number") {
          onBranchResize(branch.id, [first, second]);
        }
      }}
    >
      <ResizablePanel
        key={firstId}
        id={firstId}
        defaultSize={`${branch.sizes[0]}%`}
        minSize="15%"
        className="flex min-h-0 min-w-0"
      >
        <SplitTreeNode
          node={branch.children[0]}
          workspace={workspace}
          isSplit={isSplit}
          compactHeader={compactHeader}
          canSplitMore={canSplitMore}
          draggingPayload={draggingPayload}
          canSplitDrag={canSplitDrag}
          getPaneMeta={getPaneMeta}
          renderPane={renderPane}
          renderPaneHeaderLead={renderPaneHeaderLead}
          renderPaneHeaderActions={renderPaneHeaderActions}
          onFocusPane={onFocusPane}
          onClosePane={onClosePane}
          onSplitNewDraft={onSplitNewDraft}
          onBranchResize={onBranchResize}
          onStartPaneDrag={onStartPaneDrag}
          onEndDrag={onEndDrag}
          onDropOnPane={onDropOnPane}
        />
      </ResizablePanel>

      <ResizableHandle
        variant="gap"
        aria-label={
          branch.direction === "horizontal"
            ? t("coding.split.resizeHorizontal")
            : t("coding.split.resizeVertical")
        }
      />

      <ResizablePanel
        key={secondId}
        id={secondId}
        defaultSize={`${branch.sizes[1]}%`}
        minSize="15%"
        className="flex min-h-0 min-w-0"
      >
        <SplitTreeNode
          node={branch.children[1]}
          workspace={workspace}
          isSplit={isSplit}
          compactHeader={compactHeader}
          canSplitMore={canSplitMore}
          draggingPayload={draggingPayload}
          canSplitDrag={canSplitDrag}
          getPaneMeta={getPaneMeta}
          renderPane={renderPane}
          renderPaneHeaderLead={renderPaneHeaderLead}
          renderPaneHeaderActions={renderPaneHeaderActions}
          onFocusPane={onFocusPane}
          onClosePane={onClosePane}
          onSplitNewDraft={onSplitNewDraft}
          onBranchResize={onBranchResize}
          onStartPaneDrag={onStartPaneDrag}
          onEndDrag={onEndDrag}
          onDropOnPane={onDropOnPane}
        />
      </ResizablePanel>
    </ResizablePanelGroup>
  );
}

/**
 * Coding 主对话区自由嵌套分屏容器（最多 4 屏）：
 * 单屏时不渲染分屏顶栏或嵌套外壳；2~4 屏时每屏各自作为独立圆角矩形卡片，卡片之间以透明缝隙与居中胶囊触控条调节比例。
 */
export function CodingSplitView({
  workspace,
  compactHeader = false,
  singlePaneHeader,
  draggingPayload,
  canSplitDrag,
  getPaneMeta,
  renderPane,
  renderPaneHeaderLead,
  renderPaneHeaderActions,
  onFocusPane,
  onClosePane,
  onSplitNewDraft,
  onBranchResize,
  onStartPaneDrag,
  onEndDrag,
  onDropOnPane,
}: CodingSplitViewProps) {
  const paneCount = countPanes(workspace.root);
  const isSplit = paneCount > 1;
  const canSplitMore = paneCount < MAX_SPLIT_PANES;

  return (
    <div className="flex min-h-0 min-w-0 flex-1 overflow-hidden">
      <SplitTreeNode
        node={workspace.root}
        workspace={workspace}
        isSplit={isSplit}
        compactHeader={compactHeader}
        singlePaneHeader={singlePaneHeader}
        canSplitMore={canSplitMore}
        draggingPayload={draggingPayload}
        canSplitDrag={canSplitDrag}
        getPaneMeta={getPaneMeta}
        renderPane={renderPane}
        renderPaneHeaderLead={renderPaneHeaderLead}
        renderPaneHeaderActions={renderPaneHeaderActions}
        onFocusPane={onFocusPane}
        onClosePane={onClosePane}
        onSplitNewDraft={onSplitNewDraft}
        onBranchResize={onBranchResize}
        onStartPaneDrag={onStartPaneDrag}
        onEndDrag={onEndDrag}
        onDropOnPane={onDropOnPane}
      />
    </div>
  );
}
