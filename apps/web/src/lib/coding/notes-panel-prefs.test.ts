import { describe, expect, it } from "vitest";
import {
  DEFAULT_NOTES_PANEL_PREFS,
  NOTES_PANEL_PREFS_KEY,
  readNotesPanelPrefs,
  resolveNotesListSide,
  writeNotesPanelPrefs,
} from "./notes-panel-prefs.ts";

function createMemoryStorage(): Storage {
  const data = new Map<string, string>();
  return {
    get length() {
      return data.size;
    },
    clear() {
      data.clear();
    },
    getItem(key: string) {
      return data.get(key) ?? null;
    },
    key(index: number) {
      return [...data.keys()][index] ?? null;
    },
    removeItem(key: string) {
      data.delete(key);
    },
    setItem(key: string, value: string) {
      data.set(key, value);
    },
  };
}

describe("notes-panel-prefs", () => {
  it("本地没存过数据时返回默认偏好", () => {
    const storage = createMemoryStorage();
    expect(readNotesPanelPrefs(storage)).toEqual(DEFAULT_NOTES_PANEL_PREFS);
  });

  it("能保存并读回有效偏好", () => {
    const storage = createMemoryStorage();
    writeNotesPanelPrefs({ listOpen: false, listPosition: "right" }, storage);
    expect(readNotesPanelPrefs(storage)).toEqual({
      listOpen: false,
      listPosition: "right",
    });
  });

  it("JSON 坏掉或字段值非法时回退默认值", () => {
    const storage = createMemoryStorage();
    storage.setItem(NOTES_PANEL_PREFS_KEY, "{broken json");
    expect(readNotesPanelPrefs(storage)).toEqual(DEFAULT_NOTES_PANEL_PREFS);

    storage.setItem(
      NOTES_PANEL_PREFS_KEY,
      JSON.stringify({ listOpen: "yes", listPosition: "top" }),
    );
    expect(readNotesPanelPrefs(storage)).toEqual(DEFAULT_NOTES_PANEL_PREFS);

    storage.setItem(NOTES_PANEL_PREFS_KEY, JSON.stringify(["array"]));
    expect(readNotesPanelPrefs(storage)).toEqual(DEFAULT_NOTES_PANEL_PREFS);
  });

  it("能部分保留合法字段并修掉非法字段", () => {
    const storage = createMemoryStorage();
    storage.setItem(
      NOTES_PANEL_PREFS_KEY,
      JSON.stringify({ listOpen: false, listPosition: "invalid" }),
    );
    expect(readNotesPanelPrefs(storage)).toEqual({
      listOpen: false,
      listPosition: "auto",
    });
  });

  it("按位置偏好算出实际停靠在哪一侧", () => {
    expect(resolveNotesListSide("auto")).toBe("left");
    expect(resolveNotesListSide("left")).toBe("left");
    expect(resolveNotesListSide("right")).toBe("right");
  });
});
