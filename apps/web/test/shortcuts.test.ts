import { describe, expect, it } from "vitest";
import { matchAppShortcut } from "../src/lib/shortcuts.ts";

function keyEvent(overrides: Partial<Parameters<typeof matchAppShortcut>[0]> = {}) {
  return {
    key: "",
    code: "",
    metaKey: true,
    ctrlKey: false,
    altKey: false,
    shiftKey: false,
    defaultPrevented: false,
    repeat: false,
    isComposing: false,
    keyCode: 0,
    ...overrides,
  };
}

describe("matchAppShortcut", () => {
  it("matches all 5 shortcuts by key", () => {
    expect(matchAppShortcut(keyEvent({ key: "[" }))).toBe("toggle-left-sidebar");
    expect(matchAppShortcut(keyEvent({ key: "]" }))).toBe("toggle-right-sidebar");
    expect(matchAppShortcut(keyEvent({ key: "," }))).toBe("toggle-settings");
    expect(matchAppShortcut(keyEvent({ key: "1" }))).toBe("switch-coding");
    expect(matchAppShortcut(keyEvent({ key: "2" }))).toBe("switch-notes");
    expect(matchAppShortcut(keyEvent({ key: "3" }))).toBe("switch-canvas");
  });

  it("matches via physical key code when Chinese IME maps punctuation", () => {
    expect(matchAppShortcut(keyEvent({ key: "【", code: "BracketLeft" }))).toBe(
      "toggle-left-sidebar",
    );
    expect(matchAppShortcut(keyEvent({ key: "】", code: "BracketRight" }))).toBe(
      "toggle-right-sidebar",
    );
    expect(matchAppShortcut(keyEvent({ key: "，", code: "Comma" }))).toBe("toggle-settings");
    expect(matchAppShortcut(keyEvent({ key: "1", code: "Digit1" }))).toBe("switch-coding");
    expect(matchAppShortcut(keyEvent({ key: "2", code: "Digit2" }))).toBe("switch-notes");
    expect(matchAppShortcut(keyEvent({ key: "3", code: "Digit3" }))).toBe("switch-canvas");
  });

  it("ignores events without metaKey or with extra modifiers", () => {
    expect(
      matchAppShortcut(keyEvent({ key: "[", code: "BracketLeft", metaKey: false })),
    ).toBeUndefined();
    expect(
      matchAppShortcut(keyEvent({ key: "[", code: "BracketLeft", ctrlKey: true })),
    ).toBeUndefined();
    expect(
      matchAppShortcut(keyEvent({ key: "[", code: "BracketLeft", altKey: true })),
    ).toBeUndefined();
    expect(
      matchAppShortcut(keyEvent({ key: "[", code: "BracketLeft", shiftKey: true })),
    ).toBeUndefined();
  });

  it("ignores prevented, repeated, or IME composition events", () => {
    expect(matchAppShortcut(keyEvent({ key: "[", defaultPrevented: true }))).toBeUndefined();
    expect(matchAppShortcut(keyEvent({ key: "[", repeat: true }))).toBeUndefined();
    expect(matchAppShortcut(keyEvent({ key: "[", isComposing: true }))).toBeUndefined();
    expect(matchAppShortcut(keyEvent({ key: "[", keyCode: 229 }))).toBeUndefined();
  });
});
