import { existsSync } from "node:fs";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { SessionPastedImagesStore } from "../src/main/session-pasted-images.ts";

const tempDirs: string[] = [];

async function makeTempDir(prefix: string): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

describe("SessionPastedImagesStore", () => {
  it("仅回收 pasted-images 目录内且不再被其他会话引用的图片文件", async () => {
    const pastedDir = await makeTempDir("sololab-pasted-images-");
    const externalDir = await makeTempDir("sololab-external-images-");

    const imgOnlyS1 = join(pastedDir, "pasted-1.png");
    const imgShared = join(pastedDir, "pasted-shared.png");
    const externalPhoto = join(externalDir, "user-photo.png");

    await writeFile(imgOnlyS1, "png-1");
    await writeFile(imgShared, "png-shared");
    await writeFile(externalPhoto, "png-user");

    const store = new SessionPastedImagesStore(pastedDir);
    await store.record("agy:s1", [imgOnlyS1, imgShared, externalPhoto]);
    await store.record("agy:s2", [imgShared]);

    // 重新实例读取，确保索引已落盘
    const reloaded = new SessionPastedImagesStore(pastedDir);
    const deleted1 = await reloaded.release("agy:s1");
    expect(deleted1).toBe(1);
    expect(existsSync(imgOnlyS1)).toBe(false);
    // 仍被 s2 引用的图片以及目录外的用户照片都必须保留
    expect(existsSync(imgShared)).toBe(true);
    expect(existsSync(externalPhoto)).toBe(true);

    // 最后一个引用 s2 删除后，共享图片也被回收
    const deleted2 = await reloaded.release("agy:s2");
    expect(deleted2).toBe(1);
    expect(existsSync(imgShared)).toBe(false);
    expect(existsSync(externalPhoto)).toBe(true);
  });
});
