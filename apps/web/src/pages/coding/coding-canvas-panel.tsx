import { useNavigate } from "@tanstack/react-router";
import { Eye, List, MessageSquareQuote, PenTool } from "lucide-react";
import { type ReactNode, useRef, useState } from "react";
import { Button } from "../../components/ui/button.tsx";
import { DropdownMenuItem } from "../../components/ui/dropdown-menu.tsx";
import { mentionRequests } from "../../lib/coding/panel-requests.ts";
import { useT } from "../../lib/i18n/index.ts";
import { isDesktop } from "../../lib/platform.ts";
import { cn } from "../../lib/utils.ts";
import { useActiveModule } from "../app-shell.tsx";
import {
  CanvasWorkspace,
  type SelectedCanvasInfo,
  writeLastCanvasId,
} from "../canvas/canvas-page.tsx";
import { type CodingPanelControls, CodingPanelHeader } from "./coding-panel-header.tsx";

/**
 * Coding 右侧的「画布」面板：对话在中间，画布在右边，边聊边画、边改。
 *
 * 里面复用独立画布页那套「画布列表 + Excalidraw 画板」，读写同一份本机 SQLite 画布数据，支持多开画布标签。
 * 画布不属于任何项目，所以不管现在在哪个项目的会话里都能打开。
 */
export function CodingCanvasPanel({
  visible = true,
  showHeader = true,
  headerTabs,
  initialCanvasId,
  initialListOpen,
  avoidCanvasIds,
  onCanvasChange,
  ...controls
}: CodingPanelControls & {
  visible?: boolean;
  showHeader?: boolean;
  headerTabs?: ReactNode;
  initialCanvasId?: string;
  initialListOpen?: boolean;
  avoidCanvasIds?: readonly string[];
  onCanvasChange?: (canvas?: SelectedCanvasInfo) => void;
}) {
  const { t } = useT();
  const module = useActiveModule();
  const navigate = useNavigate();
  // 右边栏空间比较窄，默认先把画布列表收起来让 Excalidraw 占满画面，需要时再点顶栏按钮展开；多开第 2+ 个画布时默认展开方便挑画布。
  const [listOpen, setListOpen] = useState(() => initialListOpen ?? false);
  const [viewMode, setViewMode] = useState(false);
  const lastCanvasIdRef = useRef<string | undefined>(initialCanvasId);
  const [current, setCurrent] = useState<SelectedCanvasInfo>();
  const title = current?.title;

  return (
    <aside
      id={showHeader ? "coding-canvas" : undefined}
      aria-label={t("coding.canvasPanel.title")}
      className="h-full min-h-0 bg-background"
    >
      <div className="flex h-full min-h-0 flex-col">
        {showHeader && (
          <CodingPanelHeader
            title={t("coding.canvasPanel.title")}
            closeLabel={t("coding.panelHeader.collapseRight")}
            {...controls}
            tabs={
              headerTabs ??
              (title ? (
                <h2 className="flex min-w-0 items-center gap-1.5 text-sm font-medium" title={title}>
                  <PenTool aria-hidden="true" className="size-3.5 shrink-0" />
                  <span className="truncate">{title}</span>
                </h2>
              ) : undefined)
            }
            menu={
              <DropdownMenuItem
                onSelect={() => {
                  if (current?.id) writeLastCanvasId(current.id);
                  void navigate({ to: "/canvas" });
                }}
              >
                {t("coding.canvasPanel.openInPage")}
              </DropdownMenuItem>
            }
          />
        )}
        {/* 画布面板工具栏：展示当前画布标题，右侧放 @引用、只读预览、画布列表等控制按钮。 */}
        <div className="flex h-9 shrink-0 items-center justify-between gap-2 border-b border-border/60 px-2.5">
          <div
            className="flex min-w-0 items-center gap-1.5 text-[13px] font-medium text-foreground"
            title={title ?? t("coding.canvasPanel.title")}
          >
            <PenTool aria-hidden="true" className="size-3.5 shrink-0 text-muted-foreground" />
            <span className="truncate">{title ?? t("coding.canvasPanel.title")}</span>
          </div>
          <div className="flex shrink-0 items-center gap-0.5">
            <Button
              type="button"
              size="icon-sm"
              variant="ghost"
              className="text-muted-foreground hover:text-foreground"
              aria-label={t("coding.canvasPanel.mentionAria")}
              title={t("coding.canvasPanel.mentionTitle")}
              disabled={!isDesktop || !current}
              onClick={() => {
                // 把当前画布作为 @ 内联标签插入到输入框正文，发送时自动带上画布 id 让 Agent 走画布 MCP 读写。
                if (current) {
                  mentionRequests.send({
                    kind: "canvas",
                    id: current.id,
                    title: current.title,
                  });
                }
              }}
            >
              <MessageSquareQuote aria-hidden="true" />
            </Button>
            <Button
              type="button"
              size="icon-sm"
              variant="ghost"
              aria-label={
                viewMode
                  ? t("coding.canvasPanel.previewDisable")
                  : t("coding.canvasPanel.previewEnable")
              }
              aria-pressed={viewMode}
              title={
                viewMode
                  ? t("coding.canvasPanel.previewDisable")
                  : t("coding.canvasPanel.previewEnable")
              }
              className={cn(
                "text-muted-foreground hover:text-foreground",
                viewMode && "bg-accent text-foreground",
              )}
              onClick={() => setViewMode((enabled) => !enabled)}
            >
              <Eye aria-hidden="true" />
            </Button>
            <Button
              type="button"
              size="icon-sm"
              variant="ghost"
              aria-label={t("coding.canvasPanel.list")}
              aria-pressed={listOpen}
              title={t("coding.canvasPanel.list")}
              className={cn(
                "text-muted-foreground hover:text-foreground",
                listOpen && "bg-accent text-foreground",
              )}
              onClick={() => setListOpen((open) => !open)}
            >
              <List aria-hidden="true" />
            </Button>
          </div>
        </div>
        {/* 切到独立画布页时这里不渲染：Coding 页只是藏起来没卸载，切回来时按本标签记住的画布重读最新内容。 */}
        {module === "coding" && (
          <CanvasWorkspace
            sidebarOpen={listOpen}
            sidebarClassName="w-52 border-border/60"
            visible={visible}
            compact={!controls.expanded}
            viewModeEnabled={viewMode}
            refreshKey={controls.expanded}
            initialCanvasId={lastCanvasIdRef.current}
            avoidCanvasIds={avoidCanvasIds}
            onSelectedChange={(canvas) => {
              lastCanvasIdRef.current = canvas?.id;
              setCurrent((prev) =>
                prev?.id === canvas?.id && prev?.title === canvas?.title ? prev : canvas,
              );
              onCanvasChange?.(canvas);
            }}
          />
        )}
      </div>
    </aside>
  );
}
