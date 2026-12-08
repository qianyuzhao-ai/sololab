/**
 * 内置 Excalidraw 画布的本地 SQLite 存储。
 *
 * - 使用 Node 内置 `node:sqlite`（`DatabaseSync`），不引 Electron，单元测试可直接运行。
 * - 每次改动（用户编辑或 MCP 工具写入）都会推给订阅者，界面可实时刷新。
 */
import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type {
  CanvasAppState,
  CanvasDocument,
  CanvasElement,
  CanvasEvent,
  CanvasFiles,
  CanvasSaveInput,
  CanvasSummary,
} from "../shared/canvas.ts";
import { mt } from "./i18n/index.ts";

const SCHEMA = `
CREATE TABLE IF NOT EXISTS canvases (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  elements_json TEXT NOT NULL,
  app_state_json TEXT NOT NULL,
  files_json TEXT NOT NULL,
  element_count INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS canvases_updated_idx ON canvases(updated_at DESC);
`;

type CanvasRow = {
  id: string;
  title: string;
  elements_json: string;
  app_state_json: string;
  files_json: string;
  element_count: number;
  created_at: string;
  updated_at: string;
};

type CanvasSummaryRow = Omit<CanvasRow, "elements_json" | "app_state_json" | "files_json">;

function normalizeTitle(raw: string | undefined): string {
  const trimmed = raw?.trim();
  return trimmed ? trimmed : mt("canvas.untitled");
}

function countActiveElements(elements: CanvasElement[]): number {
  let count = 0;
  for (const el of elements) {
    if (el && typeof el === "object" && el.isDeleted !== true) count++;
  }
  return count;
}

function parseJson<T>(raw: string, fallback: T): T {
  try {
    const parsed = JSON.parse(raw);
    return (parsed ?? fallback) as T;
  } catch {
    return fallback;
  }
}

function toSummary(row: CanvasSummaryRow): CanvasSummary {
  return {
    id: row.id,
    title: row.title,
    elementCount: row.element_count,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function toDocument(row: CanvasRow): CanvasDocument {
  return {
    ...toSummary(row),
    elements: parseJson<CanvasElement[]>(row.elements_json, []),
    appState: parseJson<CanvasAppState>(row.app_state_json, {}),
    files: parseJson<CanvasFiles>(row.files_json, {}),
  };
}

export class CanvasStore {
  readonly #db: DatabaseSync;
  readonly #listeners = new Set<(event: CanvasEvent) => void>();

  constructor(dir: string) {
    mkdirSync(dir, { recursive: true });
    this.#db = new DatabaseSync(join(dir, "canvases.sqlite"));
    this.#db.exec(SCHEMA);
  }

  subscribe(listener: (event: CanvasEvent) => void): () => void {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  }

  #emit(event: CanvasEvent): void {
    for (const listener of this.#listeners) listener(event);
  }

  list(): CanvasSummary[] {
    const rows = this.#db
      .prepare(
        "SELECT id, title, element_count, created_at, updated_at FROM canvases ORDER BY updated_at DESC",
      )
      .all() as CanvasSummaryRow[];
    return rows.map(toSummary);
  }

  read(id: string): CanvasDocument | null {
    const row = this.#db
      .prepare(
        "SELECT id, title, elements_json, app_state_json, files_json, element_count, created_at, updated_at FROM canvases WHERE id = ?",
      )
      .get(id) as CanvasRow | undefined;
    return row ? toDocument(row) : null;
  }

  create(
    input?: {
      title?: string;
      elements?: CanvasElement[];
      appState?: CanvasAppState;
      files?: CanvasFiles;
    },
    source: "user" | "mcp" = "user",
  ): CanvasDocument {
    const id = randomUUID();
    const now = new Date().toISOString();
    const title = normalizeTitle(input?.title);
    const elements = Array.isArray(input?.elements) ? input.elements : [];
    const appState = input?.appState ?? {};
    const files = input?.files ?? {};
    const elementCount = countActiveElements(elements);

    this.#db
      .prepare(
        `INSERT INTO canvases (id, title, elements_json, app_state_json, files_json, element_count, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        title,
        JSON.stringify(elements),
        JSON.stringify(appState),
        JSON.stringify(files),
        elementCount,
        now,
        now,
      );

    this.#emit({ kind: "listChanged" });
    this.#emit({ kind: "changed", id, source });

    return {
      id,
      title,
      elementCount,
      createdAt: now,
      updatedAt: now,
      elements,
      appState,
      files,
    };
  }

  save(id: string, input: CanvasSaveInput, source: "user" | "mcp" = "user"): CanvasSummary {
    const existing = this.read(id);
    if (!existing) throw new Error(mt("canvas.notFound", { id }));

    const now = new Date().toISOString();
    const title = input.title !== undefined ? normalizeTitle(input.title) : existing.title;
    const elements = Array.isArray(input.elements) ? input.elements : existing.elements;
    const appState = input.appState !== undefined ? input.appState : existing.appState;
    const files = input.files !== undefined ? input.files : existing.files;
    const elementCount = countActiveElements(elements);

    this.#db
      .prepare(
        `UPDATE canvases
         SET title = ?, elements_json = ?, app_state_json = ?, files_json = ?, element_count = ?, updated_at = ?
         WHERE id = ?`,
      )
      .run(
        title,
        JSON.stringify(elements),
        JSON.stringify(appState),
        JSON.stringify(files),
        elementCount,
        now,
        id,
      );

    this.#emit({ kind: "changed", id, source });
    this.#emit({ kind: "listChanged" });

    return {
      id,
      title,
      elementCount,
      createdAt: existing.createdAt,
      updatedAt: now,
    };
  }

  rename(id: string, title: string, source: "user" | "mcp" = "user"): CanvasSummary {
    const existing = this.read(id);
    if (!existing) throw new Error(mt("canvas.notFound", { id }));

    const nextTitle = normalizeTitle(title);
    const now = new Date().toISOString();
    this.#db
      .prepare("UPDATE canvases SET title = ?, updated_at = ? WHERE id = ?")
      .run(nextTitle, now, id);

    this.#emit({ kind: "changed", id, source });
    this.#emit({ kind: "listChanged" });

    return {
      id,
      title: nextTitle,
      elementCount: existing.elementCount,
      createdAt: existing.createdAt,
      updatedAt: now,
    };
  }

  remove(id: string): void {
    const result = this.#db.prepare("DELETE FROM canvases WHERE id = ?").run(id);
    if (result.changes > 0) {
      this.#emit({ kind: "listChanged" });
    }
  }

  close(): void {
    this.#db.close();
  }
}
