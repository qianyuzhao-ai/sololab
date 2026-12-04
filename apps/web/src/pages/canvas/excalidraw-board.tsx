import "@excalidraw/excalidraw/index.css";
import { Excalidraw, getSceneVersion } from "@excalidraw/excalidraw";
import type { CanvasAppState, CanvasElement, CanvasFiles } from "@sololab/desktop/api";
import { type ComponentProps, useEffect, useMemo, useRef, useState } from "react";

type ExcalidrawProps = ComponentProps<typeof Excalidraw>;
type ExcalidrawApi = Parameters<NonNullable<ExcalidrawProps["excalidrawAPI"]>>[0];
type ExcalidrawInitialData = NonNullable<
  Awaited<Exclude<ExcalidrawProps["initialData"], (...args: never[]) => unknown>>
>;

export type CanvasExternalSync = {
  revision: number;
  elements: CanvasElement[];
  appState: CanvasAppState;
  files?: CanvasFiles;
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
  initialElements,
  initialAppState,
  initialFiles,
  externalSync,
  onSceneChange,
}: {
  initialElements: CanvasElement[];
  initialAppState: CanvasAppState;
  initialFiles: CanvasFiles;
  externalSync?: CanvasExternalSync;
  onSceneChange: (payload: {
    elements: CanvasElement[];
    appState: CanvasAppState;
    files: CanvasFiles;
  }) => void;
}) {
  const [dark, setDark] = useState(readDarkTheme);
  const apiRef = useRef<ExcalidrawApi | null>(null);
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

    if (externalSync.elements.length > 0) {
      api.scrollToContent(
        externalSync.elements as unknown as Parameters<ExcalidrawApi["scrollToContent"]>[0],
        { fitToContent: true },
      );
    }
  }, [externalSync]);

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
    <div className="h-full w-full min-h-0 min-w-0">
      <Excalidraw
        theme={dark ? "dark" : "light"}
        langCode="zh-CN"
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
      />
    </div>
  );
}
