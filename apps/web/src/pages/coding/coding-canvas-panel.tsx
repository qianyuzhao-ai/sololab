import { useNavigate } from "@tanstack/react-router";
import { List, MessageSquareQuote, PenTool } from "lucide-react";
import { type ReactNode, useState } from "react";
import { Button } from "../../components/ui/button.tsx";
import { DropdownMenuItem } from "../../components/ui/dropdown-menu.tsx";
import { mentionRequests } from "../../lib/coding/panel-requests.ts";
import { isDesktop } from "../../lib/platform.ts";
import { cn } from "../../lib/utils.ts";
import { useActiveModule } from "../app-shell.tsx";
import { CanvasWorkspace, type SelectedCanvasInfo } from "../canvas/canvas-page.tsx";
import { type CodingPanelControls, CodingPanelHeader } from "./coding-panel-header.tsx";

/**
 * Coding 右侧的「画布」面板：对话在中间，画布在右边，边聊边画、边改。
 *
 * 里面复用独立画布页那套「画布列表 + Excalidraw 画板」，读写同一份本机 SQLite 画布数据。
 * 画布不属于任何项目，所以不管现在在哪个项目的会话里都能打开。
 */
export function CodingCanvasPanel({
  visible = true,
  showHeader = true,
  headerTabs,
  onCanvasChange,
  ...controls
}: CodingPanelControls & {
  visible?: boolean;
  showHeader?: boolean;
  headerTabs?: ReactNode;
  onCanvasChange?: (canvas?: SelectedCanvasInfo) => void;
}) {
  const module = useActiveModule();
  const navigate = useNavigate();
  // 右边栏空间比较窄，默认先把画布列表收起来让 Excalidraw 占满画面，需要时再点顶栏按钮展开。
  const [listOpen, setListOpen] = useState(false);
  const [current, setCurrent] = useState<SelectedCanvasInfo>();
  const title = current?.title;

  return (
    <aside id="coding-canvas" aria-label="画布" className="h-full min-h-0 bg-background">
      <div className="flex h-full min-h-0 flex-col">
        {showHeader && (
          <CodingPanelHeader
            title="画布"
            closeLabel="收起右边栏"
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
            actions={
              <>
                <Button
                  type="button"
                  size="icon-xs"
                  variant="ghost"
                  aria-label="把这张画布引用到对话"
                  title="引用到对话"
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
                  size="icon-xs"
                  variant="ghost"
                  aria-label="画布列表"
                  aria-pressed={listOpen}
                  title="画布列表"
                  className={cn(listOpen && "bg-accent")}
                  onClick={() => setListOpen((open) => !open)}
                >
                  <List aria-hidden="true" />
                </Button>
              </>
            }
            menu={
              <DropdownMenuItem onSelect={() => void navigate({ to: "/canvas" })}>
                在画布页里打开
              </DropdownMenuItem>
            }
          />
        )}
        {/* 切到独立画布页时这里不渲染：Coding 页只是藏起来没卸载，两个 Excalidraw 同时开同一张画布会互相盖掉。 */}
        {module === "coding" && (
          <CanvasWorkspace
            sidebarOpen={listOpen}
            sidebarClassName="w-52"
            visible={visible}
            refreshKey={controls.expanded}
            onSelectedChange={(canvas) => {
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
