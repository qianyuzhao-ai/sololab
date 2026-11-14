import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { NotesVault } from "../src/main/notes-vault.ts";
import type { NotesEvent } from "../src/shared/notes.ts";

function makeDirs() {
  const dir = mkdtempSync(join(tmpdir(), "sololab-vault-"));
  return { config: join(dir, "data", "notes.json"), root: join(dir, "我的笔记") };
}

describe("NotesVault", () => {
  it("没选过笔记库：root 是 null，用笔记中心会报错", async () => {
    const { config } = makeDirs();
    const vault = new NotesVault(config);
    expect(await vault.root()).toBeNull();
    await expect(vault.center()).rejects.toThrow("还没有选笔记库文件夹");
  });

  it("选过以后记住，重开还是它", async () => {
    const { config, root } = makeDirs();
    const vault = new NotesVault(config);
    await vault.open(root);
    await (await vault.center()).create({ title: "想法" });

    const reopened = new NotesVault(config);
    expect(await reopened.root()).toBe(root);
    expect(await (await reopened.center()).tree()).toEqual([
      { kind: "note", title: "想法", path: "想法" },
    ]);
  });

  it("记的文件夹不在了，当成没选", async () => {
    const { config, root } = makeDirs();
    await new NotesVault(config).open(root);
    rmSync(root, { recursive: true });
    expect(await new NotesVault(config).root()).toBeNull();
  });

  it("换笔记库不用重新订阅，换的时候发一次 tree", async () => {
    const { config, root } = makeDirs();
    const vault = new NotesVault(config);
    const events: NotesEvent[] = [];
    vault.subscribe((event) => events.push(event));

    await vault.open(root);
    await (await vault.center()).create({ title: "甲" });
    await vault.open(`${root}-2`);
    await (await vault.center()).create({ title: "乙" });

    expect(events).toEqual([
      { kind: "tree" },
      { kind: "tree" },
      { kind: "tree" },
      { kind: "tree" },
    ]);
    expect(await (await vault.center()).tree()).toEqual([
      { kind: "note", title: "乙", path: "乙" },
    ]);
  });

  it("删除用传进来的 trash", async () => {
    const { config, root } = makeDirs();
    const trashed: string[] = [];
    const vault = new NotesVault(config, { trash: async (path) => void trashed.push(path) });
    await vault.open(root);
    const center = await vault.center();
    await center.create({ title: "想法" });
    await center.remove("想法");
    expect(trashed).toEqual([join(root, "想法.note.json")]);
  });
});
