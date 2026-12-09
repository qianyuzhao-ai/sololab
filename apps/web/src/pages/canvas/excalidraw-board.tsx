import "@excalidraw/excalidraw/index.css";
import { Excalidraw, getSceneVersion, MainMenu } from "@excalidraw/excalidraw";
import type { CanvasAppState, CanvasElement, CanvasFiles } from "@sololab/desktop/api";
import { type ComponentProps, useEffect, useMemo, useRef, useState } from "react";
import { useLocale } from "../../lib/i18n/index.ts";

type ExcalidrawProps = ComponentProps<typeof Excalidraw>;
type ExcalidrawApi = Parameters<NonNullable<ExcalidrawProps["excalidrawAPI"]>>[0];
type ExcalidrawInitialData = NonNullable<
  Awaited<Exclude<ExcalidrawProps["initialData"], (...args: never[]) => unknown>>
>;

/**
 * 画布界面选项：
 * - 数据由本地 SQLite 自动保存，隐藏会造成困惑的「保存到原文件」。
 * - 深浅色统一跟 SoloLab 走，关闭画布内部的独立主题开关。
 */
const EXCALIDRAW_UI_OPTIONS: ExcalidrawProps["UIOptions"] = {
  canvasActions: {
    saveToActiveFile: false,
    toggleTheme: false,
    loadScene: true,
    export: { saveFileToDisk: true },
    saveAsImage: true,
    clearCanvas: true,
    changeViewBackgroundColor: true,
  },
};

/** 固定引用的精简菜单，去掉官方社区外链与协作入口，避免破坏 Excalidraw.memo 的浅比较。 */
const EXCALIDRAW_MAIN_MENU = (
  <MainMenu>
    <MainMenu.DefaultItems.LoadScene />
    <MainMenu.DefaultItems.SaveAsImage />
    <MainMenu.DefaultItems.Export />
    <MainMenu.Separator />
    <MainMenu.DefaultItems.SearchMenu />
    <MainMenu.DefaultItems.CommandPalette />
    <MainMenu.DefaultItems.Help />
    <MainMenu.Separator />
    <MainMenu.DefaultItems.ClearCanvas />
    <MainMenu.Separator />
    <MainMenu.DefaultItems.ChangeCanvasBackground />
  </MainMenu>
);

export type CanvasExternalSync = {
  revision: number;
  elements: CanvasElement[];
  appState: CanvasAppState;
  files?: CanvasFiles;
  fitToContent?: boolean;
};

function readDarkTheme(): boolean {
  return typeof document !== "undefined" && document.documentElement.classList.contains("dark");
}

/** 从 Excalidraw 的完整 appState 里只抽取可持久化且不会破坏协同状态的字段。 */
function pickSafeAppState(appState: Record<string, unknown> | undefined): CanvasAppState {
  if (!appState) return {};
  const next: CanvasAppState = {};
  if (typeof appState.viewBackgroundColor === "string") {
    next.viewBackgroundColor = appState.viewBackgroundColor;
  }
  if (typeof appState.gridSize === "number") {
    next.gridSize = appState.gridSize;
  }
  return next;
}

function buildSceneFingerprint(
  elements: readonly Record<string, unknown>[],
  appState: CanvasAppState,
  files: CanvasFiles,
): string {
  const version = getSceneVersion(elements as Parameters<typeof getSceneVersion>[0]);
  const bg = typeof appState.viewBackgroundColor === "string" ? appState.viewBackgroundColor : "";
  const grid = typeof appState.gridSize === "number" ? appState.gridSize : "";
  const fileKeys = Object.keys(files).sort().join(",");
  return `${version}|${bg}|${grid}|${fileKeys}`;
}

export default function ExcalidrawBoard({
  title,
  initialElements,
  initialAppState,
  initialFiles,
  externalSync,
  visible = true,
  compact = false,
  floatingChrome = false,
  viewModeEnabled = false,
  refreshKey,
  onSceneChange,
}: {
  title?: string;
  initialElements: CanvasElement[];
  initialAppState: CanvasAppState;
  initialFiles: CanvasFiles;
  externalSync?: CanvasExternalSync;
  visible?: boolean;
  /** 窄面板（例如 Coding 右边栏）启用紧凑工具栏与留白。 */
  compact?: boolean;
  /** 独立画布页收起侧栏时顶部为悬浮胶囊，左上角画布控件需要避让。 */
  floatingChrome?: boolean;
  /** 只读预览模式：隐藏画图工具，避免看图拖拽时误触修改。 */
  viewModeEnabled?: boolean;
  refreshKey?: string | number | boolean;
  onSceneChange: (payload: {
    elements: CanvasElement[];
    appState: CanvasAppState;
    files: CanvasFiles;
  }) => void;
}) {
  const locale = useLocale();
  const [dark, setDark] = useState(readDarkTheme);
  const apiRef = useRef<ExcalidrawApi | null>(null);
  const visibleRef = useRef(visible);
  visibleRef.current = visible;
  const pendingFitElementsRef = useRef<CanvasElement[] | null>(null);
  const onSceneChangeRef = useRef(onSceneChange);
  onSceneChangeRef.current = onSceneChange;

  const safeInitialAppState = useMemo(() => pickSafeAppState(initialAppState), [initialAppState]);
  const lastFingerprintRef = useRef(
    buildSceneFingerprint(initialElements, safeInitialAppState, initialFiles),
  );
  const lastAppliedRevisionRef = useRef(externalSync?.revision ?? 0);

  useEffect(() => {
    const observer = new MutationObserver(() => setDark(readDarkTheme()));
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["class"],
    });
    return () => observer.disconnect();
  }, []);

  // MCP 外部写入时同步到画布并自动居中视图，避免回写保存循环。
  useEffect(() => {
    if (!externalSync || externalSync.revision === lastAppliedRevisionRef.current) return;
    lastAppliedRevisionRef.current = externalSync.revision;

    const api = apiRef.current;
    if (!api) return;

    const nextAppState = pickSafeAppState(externalSync.appState);
    const nextFiles = externalSync.files ?? {};
    lastFingerprintRef.current = buildSceneFingerprint(
      externalSync.elements,
      nextAppState,
      nextFiles,
    );

    if (externalSync.files && Object.keys(externalSync.files).length > 0) {
      api.addFiles(Object.values(externalSync.files) as Parameters<ExcalidrawApi["addFiles"]>[0]);
    }

    api.updateScene({
      elements: externalSync.elements as unknown as Parameters<
        ExcalidrawApi["updateScene"]
      >[0]["elements"],
      appState: nextAppState as unknown as Parameters<ExcalidrawApi["updateScene"]>[0]["appState"],
    });

    if (externalSync.elements.length > 0 && externalSync.fitToContent !== false) {
      if (visibleRef.current) {
        pendingFitElementsRef.current = null;
        api.scrollToContent(
          externalSync.elements as unknown as Parameters<ExcalidrawApi["scrollToContent"]>[0],
          { fitToContent: true },
        );
      } else {
        // 面板隐藏时容器宽高为 0，先把居中对齐延后到切回可见后再算坐标。
        pendingFitElementsRef.current = externalSync.elements;
      }
    } else {
      pendingFitElementsRef.current = null;
    }
  }, [externalSync]);

  // 从隐藏切回可见或外层侧栏/全屏布局变化时，刷新画布尺寸并补齐之前延后的居中视图。
  // biome-ignore lint/correctness/useExhaustiveDependencies: refreshKey 仅用于触发画布重算尺寸。
  useEffect(() => {
    if (!visible) return;
    const frame = requestAnimationFrame(() => {
      const api = apiRef.current;
      if (!api) return;
      api.refresh();
      const pending = pendingFitElementsRef.current;
      if (pending?.length) {
        pendingFitElementsRef.current = null;
        api.scrollToContent(pending as unknown as Parameters<ExcalidrawApi["scrollToContent"]>[0], {
          fitToContent: true,
        });
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [visible, refreshKey]);

  const initialData = useMemo<ExcalidrawInitialData>(
    () => ({
      elements: initialElements as unknown as ExcalidrawInitialData["elements"],
      appState: safeInitialAppState as unknown as ExcalidrawInitialData["appState"],
      files: initialFiles as unknown as ExcalidrawInitialData["files"],
      scrollToContent: initialElements.length > 0,
    }),
    [initialElements, initialFiles, safeInitialAppState],
  );

  return (
    <div
      data-canvas-board=""
      data-compact={compact ? "true" : undefined}
      data-floating-chrome={floatingChrome ? "true" : undefined}
      className="h-full w-full min-h-0 min-w-0"
    >
      <Excalidraw
        name={title}
        theme={dark ? "dark" : "light"}
        langCode={locale === "en" ? "en" : "zh-CN"}
        viewModeEnabled={viewModeEnabled}
        UIOptions={EXCALIDRAW_UI_OPTIONS}
        initialData={initialData}
        excalidrawAPI={(api) => {
          apiRef.current = api;
        }}
        onChange={(elements, appState, files) => {
          const safeAppState = pickSafeAppState(appState as unknown as Record<string, unknown>);
          const plainFiles = (files ?? {}) as unknown as CanvasFiles;
          const fingerprint = buildSceneFingerprint(
            elements as unknown as readonly Record<string, unknown>[],
            safeAppState,
            plainFiles,
          );
          if (fingerprint === lastFingerprintRef.current) return;
          lastFingerprintRef.current = fingerprint;
          onSceneChangeRef.current({
            elements: elements as unknown as CanvasElement[],
            appState: safeAppState,
            files: plainFiles,
          });
        }}
      >
        {EXCALIDRAW_MAIN_MENU}
      </Excalidraw>
    </div>
  );
}
