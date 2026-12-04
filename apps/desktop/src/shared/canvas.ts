export type CanvasElement = Record<string, unknown>;
export type CanvasAppState = Record<string, unknown>;
export type CanvasFiles = Record<string, unknown>;

export type CanvasSummary = {
  id: string;
  title: string;
  elementCount: number;
  createdAt: string;
  updatedAt: string;
};

export type CanvasDocument = CanvasSummary & {
  elements: CanvasElement[];
  appState: CanvasAppState;
  files: CanvasFiles;
};

export type CanvasSaveInput = {
  title?: string;
  elements: CanvasElement[];
  appState?: CanvasAppState;
  files?: CanvasFiles;
};

export type CanvasEvent =
  | { kind: "listChanged" }
  | { kind: "changed"; id: string; source: "user" | "mcp" };
