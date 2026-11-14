import {
  existsSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmdirSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import { NotesCenter } from "../src/main/notes-center.ts";
import type { NotesEvent } from "../src/shared/notes.ts";

const directory = vi.hoisted(() => ({ notify: (_type: string, _filename: string) => {} }));

// 模拟递归监听在文件替换后不再发通知；watchFile 仍使用真实文件系统。
vi.mock("node:fs", async (importOriginal) => ({
  ...(await importOriginal<typeof import("node:fs")>()),
  watch: vi.fn((_path, _options, listener: (type: string, filename: string) => void) => {
    directory.notify = listener;
    return { on: vi.fn(), close: vi.fn() };
  }),
}));

it("扫描删除事件不会重新创建已经移走的笔记库", async () => {
  const root = mkdtempSync(join(tmpdir(), "sololab-notes-removed-"));
  const stop = new NotesCenter(root).watch();
  try {
    rmdirSync(root);
    directory.notify("rename", "removed.note.json");
    await new Promise((resolve) => setTimeout(resolve, 800));
    expect(existsSync(root)).toBe(false);
  } finally {
    stop();
  }
});

it("没有目录通知时仍能识别替换后修改，去重并在停止后释放监听", async () => {
  const root = mkdtempSync(join(tmpdir(), "sololab-notes-watch-"));
  const center = new NotesCenter(root);
  await center.create({ title: "想法" });
  const events: NotesEvent[] = [];
  center.subscribe((event) => events.push(event));
  const stop = center.watch();
  const externalEvents = () => events.filter((event) => event.kind === "note" && event.external);
  try {
    await center.save("想法", [{ type: "paragraph", content: "内部保存" }]);
    await new Promise((resolve) => setTimeout(resolve, 800));
    expect(externalEvents()).toEqual([]);

    const file = join(root, "想法.note.json");
    const content = JSON.parse(readFileSync(file, "utf8"));
    const temp = join(root, ".sync.tmp");
    writeFileSync(
      temp,
      JSON.stringify({ ...content, blocks: [{ type: "paragraph", content: "外部替换" }] }),
    );
    renameSync(temp, file);
    await expect
      .poll(() => externalEvents(), { timeout: 3000 })
      .toEqual([{ kind: "note", path: "想法", external: true }]);

    writeFileSync(
      file,
      JSON.stringify({ ...content, blocks: [{ type: "paragraph", content: "替换之后再次修改" }] }),
    );
    await expect.poll(() => externalEvents().length, { timeout: 3000 }).toBe(2);
    await new Promise((resolve) => setTimeout(resolve, 800));
    expect(externalEvents()).toHaveLength(2);
    stop();
    writeFileSync(file, JSON.stringify({ ...content, blocks: [] }));
    await new Promise((resolve) => setTimeout(resolve, 800));
    expect(externalEvents()).toHaveLength(2);
  } finally {
    stop();
  }
}, 10000);
