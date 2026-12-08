import { t } from "../i18n/index.ts";

export type NotesListPosition = "auto" | "left" | "right";

export type NotesPanelPrefs = {
  listOpen: boolean;
  listPosition: NotesListPosition;
};

export const NOTES_PANEL_PREFS_KEY = "sololab.coding.notes-panel";

export const DEFAULT_NOTES_PANEL_PREFS: NotesPanelPrefs = {
  listOpen: true,
  listPosition: "auto",
};

export const NOTES_LIST_POSITION_LABEL: Record<NotesListPosition, string> = {
  get auto() {
    return t("coding.panelPosition.auto");
  },
  get left() {
    return t("coding.panelPosition.left");
  },
  get right() {
    return t("coding.panelPosition.right");
  },
};

function isValidPosition(value: unknown): value is NotesListPosition {
  return value === "auto" || value === "left" || value === "right";
}

/** 读取 Coding 右侧笔记面板的界面偏好，存坏了或没存过就用默认值。 */
export function readNotesPanelPrefs(storage?: Storage): NotesPanelPrefs {
  try {
    const store = storage ?? globalThis.localStorage;
    const raw = store?.getItem(NOTES_PANEL_PREFS_KEY);
    if (!raw) return { ...DEFAULT_NOTES_PANEL_PREFS };
    const saved: unknown = JSON.parse(raw);
    if (!saved || typeof saved !== "object" || Array.isArray(saved)) {
      return { ...DEFAULT_NOTES_PANEL_PREFS };
    }
    const record = saved as Record<string, unknown>;
    return {
      listOpen:
        typeof record.listOpen === "boolean" ? record.listOpen : DEFAULT_NOTES_PANEL_PREFS.listOpen,
      listPosition: isValidPosition(record.listPosition)
        ? record.listPosition
        : DEFAULT_NOTES_PANEL_PREFS.listPosition,
    };
  } catch {
    return { ...DEFAULT_NOTES_PANEL_PREFS };
  }
}

/** 把笔记面板的偏好记到本地存储里，写不进去就算了。 */
export function writeNotesPanelPrefs(prefs: NotesPanelPrefs, storage?: Storage): void {
  try {
    const store = storage ?? globalThis.localStorage;
    store?.setItem(NOTES_PANEL_PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // 存不了就只在这次生效。
  }
}

/** 把「自动 / 左侧 / 右侧」转成实际渲染在哪一边。笔记列表默认在左侧。 */
export function resolveNotesListSide(position: NotesListPosition): "left" | "right" {
  return position === "right" ? "right" : "left";
}
