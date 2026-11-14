import { mkdir, mkdtemp, rm, rmdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { resolveAttachments } from "../src/main/attachments.ts";

it("选择和拖放共用图片、文件、目录分类，并去重", async () => {
  const root = await mkdtemp(join(tmpdir(), "sololab-attachments-"));
  const image = join(root, "截图.PNG");
  const file = join(root, "notes.md");
  const folder = join(root, "folder");
  try {
    await writeFile(image, "fixture");
    await writeFile(file, "fixture");
    await mkdir(folder);
    expect(await resolveAttachments([image, file, folder, image])).toEqual([
      [image, "image"],
      [file, "file"],
      [folder, "folder"],
    ]);
    await expect(resolveAttachments([join(root, "missing")])).rejects.toThrow();
  } finally {
    await rm(image, { force: true });
    await rm(file, { force: true });
    await rmdir(folder);
    await rmdir(root);
  }
});

it("拒绝网页虚拟文件的空路径和非本机路径", async () => {
  for (const paths of [[""], ["relative.png"], [null], "file.png"]) {
    await expect(resolveAttachments(paths)).rejects.toThrow("本机文件");
  }
  expect(await resolveAttachments([])).toEqual([]);
});
