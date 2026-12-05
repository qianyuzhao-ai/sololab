import { link, mkdir, mkdtemp, readFile, rm, rmdir, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import {
  MAX_RAW_PASTED_IMAGE_BYTES,
  resolveAttachments,
  resolvePastedAttachments,
  resolveRealAttachmentPath,
  savePastedImage,
} from "../src/main/attachments.ts";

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

it("拖入 Google Drive 同步临时硬链接（.tmp.driveupload/560）时反查还原为真实视频与图片路径", async () => {
  const driveRoot = await mkdtemp(join(tmpdir(), "sololab-gdrive-"));
  const notesDir = join(driveRoot, "笔记");
  const tempUploadDir = join(driveRoot, ".tmp.driveupload");
  const realVideo = join(notesDir, "工作能力强的人是如何复盘的.mp4");
  const realImage = join(notesDir, "截图.png");
  const tempVideoLink = join(tempUploadDir, "560");
  const tempImageLink = join(tempUploadDir, "561");
  const orphanTempFile = join(tempUploadDir, "562");
  try {
    await mkdir(notesDir, { recursive: true });
    await mkdir(tempUploadDir, { recursive: true });
    await writeFile(realVideo, "fake-mp4-data");
    await writeFile(realImage, "fake-png-data");
    await writeFile(orphanTempFile, "only-in-temp");
    await link(realVideo, tempVideoLink);
    await link(realImage, tempImageLink);

    expect(await resolveRealAttachmentPath(tempVideoLink)).toBe(realVideo);
    expect(await resolveAttachments([tempVideoLink, realVideo, tempImageLink])).toEqual([
      [realVideo, "file"],
      [realImage, "image"],
    ]);
    // 无外部硬链接时优雅回退为原路径
    expect(await resolveRealAttachmentPath(orphanTempFile)).toBe(orphanTempFile);
  } finally {
    await rm(driveRoot, { recursive: true, force: true });
  }
});

describe("savePastedImage / resolvePastedAttachments", () => {
  it("原始 PNG/JPEG/WebP/GIF 字节落盘生成唯一文件名并保持字节一致", async () => {
    const dir = await mkdtemp(join(tmpdir(), "sololab-pasted-formats-"));
    try {
      const samples = [
        { mimeType: "image/png", expectedExt: ".png", bytes: new Uint8Array([1, 2, 3, 4]) },
        { mimeType: "image/jpeg", expectedExt: ".jpg", bytes: new Uint8Array([5, 6, 7, 8]) },
        { mimeType: "image/webp", expectedExt: ".webp", bytes: new Uint8Array([9, 10, 11, 12]) },
        { mimeType: "image/gif", expectedExt: ".gif", bytes: new Uint8Array([13, 14, 15, 16]) },
      ];
      const names = new Set<string>();
      for (const sample of samples) {
        const [savedPath, kind] = await savePastedImage(dir, {
          bytes: sample.bytes,
          mimeType: sample.mimeType,
        });
        expect(kind).toBe("image");
        expect(savedPath.startsWith(dir)).toBe(true);
        expect(savedPath.endsWith(sample.expectedExt)).toBe(true);
        const fileName = basename(savedPath);
        expect(fileName).toMatch(/^pasted-\d{8}-\d{6}-[0-9a-f]{8}\.(png|jpg|webp|gif)$/);
        expect(names.has(fileName)).toBe(false);
        names.add(fileName);
        expect(new Uint8Array(await readFile(savedPath))).toEqual(sample.bytes);
      }
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("缺少 mimeType 时能通过文件头魔数识别 PNG 与 JPEG", async () => {
    const dir = await mkdtemp(join(tmpdir(), "sololab-pasted-magic-"));
    try {
      const pngMagic = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2]);
      const jpgMagic = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
      const [pngPath] = await savePastedImage(dir, { bytes: pngMagic });
      const [jpgPath] = await savePastedImage(dir, { bytes: jpgMagic });
      expect(pngPath.endsWith(".png")).toBe(true);
      expect(jpgPath.endsWith(".jpg")).toBe(true);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("非直出格式（如 image/tiff）经由 normalizeImage 转为 PNG 落盘", async () => {
    const dir = await mkdtemp(join(tmpdir(), "sololab-pasted-convert-"));
    try {
      const converted = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 42]);
      const normalizeImage = vi.fn().mockReturnValue({ bytes: converted, ext: ".png" as const });
      const [savedPath, kind] = await savePastedImage(
        dir,
        { bytes: new Uint8Array([0x49, 0x49, 0x2a, 0x00]), mimeType: "image/tiff", name: "a.png" },
        { normalizeImage },
      );
      expect(kind).toBe("image");
      expect(savedPath.endsWith(".png")).toBe(true);
      expect(normalizeImage).toHaveBeenCalledWith(expect.any(Uint8Array), {
        maxBytes: 5 * 1024 * 1024,
        requireConvert: true,
      });
      expect(new Uint8Array(await readFile(savedPath))).toEqual(converted);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("超限大图经由 normalizeImage 压缩落盘，压缩后仍超限时拒绝", async () => {
    const dir = await mkdtemp(join(tmpdir(), "sololab-pasted-compress-"));
    try {
      const big = new Uint8Array(1024);
      const small = new Uint8Array(128).fill(7);
      const normalizeOk = vi.fn().mockReturnValue({ bytes: small, ext: ".jpg" as const });
      const [savedPath] = await savePastedImage(
        dir,
        { bytes: big, mimeType: "image/png" },
        { maxBytes: 512, normalizeImage: normalizeOk },
      );
      expect(savedPath.endsWith(".jpg")).toBe(true);
      expect(normalizeOk).toHaveBeenCalledWith(big, { maxBytes: 512, requireConvert: false });
      expect(new Uint8Array(await readFile(savedPath))).toEqual(small);

      await expect(
        savePastedImage(
          dir,
          { bytes: big, mimeType: "image/png" },
          {
            maxBytes: 512,
            normalizeImage: () => ({ bytes: new Uint8Array(600), ext: ".jpg" }),
          },
        ),
      ).rejects.toThrow("自动压缩后仍超出限制");
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("拒绝空字节、非 Uint8Array 与超过 30 MB 的原始输入", async () => {
    const dir = await mkdtemp(join(tmpdir(), "sololab-pasted-invalid-"));
    try {
      await expect(savePastedImage(dir, { bytes: new Uint8Array(0) })).rejects.toThrow("空");
      await expect(
        savePastedImage(dir, { bytes: new Uint8Array(MAX_RAW_PASTED_IMAGE_BYTES + 1) }),
      ).rejects.toThrow("30 MB");
      await expect(resolvePastedAttachments([{ bytes: "not-bytes" }], { dir })).rejects.toThrow(
        "无法识别",
      );
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("resolvePastedAttachments 对受支持小图直接复用原路径，对超限或非直出本机图转换落盘并去重", async () => {
    const dir = await mkdtemp(join(tmpdir(), "sololab-pasted-resolve-"));
    const smallPng = join(dir, "small.png");
    const bigPng = join(dir, "big.png");
    const tiffFile = join(dir, "scan.tiff");
    try {
      await writeFile(smallPng, new Uint8Array([1, 2, 3, 4]));
      await writeFile(bigPng, new Uint8Array(1000).fill(9));
      await writeFile(tiffFile, new Uint8Array([0x49, 0x49, 0x2a, 0x00]));

      const memBytes = new Uint8Array([9, 8, 7, 6]);
      const normalizeImage = vi
        .fn()
        .mockImplementation((_bytes: Uint8Array, opts: { requireConvert: boolean }) =>
          opts.requireConvert
            ? { bytes: new Uint8Array([1, 1, 1]), ext: ".png" as const }
            : { bytes: new Uint8Array([2, 2, 2]), ext: ".jpg" as const },
        );

      const resolved = await resolvePastedAttachments(
        [
          { path: smallPng, mimeType: "image/png" },
          { path: smallPng, mimeType: "image/png" },
          { path: bigPng, mimeType: "image/png" },
          { path: tiffFile, mimeType: "image/tiff" },
          { bytes: memBytes, mimeType: "image/png" },
        ],
        { dir, maxBytes: 512, normalizeImage },
      );

      expect(resolved).toHaveLength(4);
      const [first, second, third, fourth] = resolved;
      expect(first).toEqual([smallPng, "image"]);
      expect(second?.[0]).not.toBe(bigPng);
      expect(second?.[0].endsWith(".jpg")).toBe(true);
      expect(third?.[0].endsWith(".png")).toBe(true);
      expect(fourth?.[0].endsWith(".png")).toBe(true);
      expect(normalizeImage).toHaveBeenCalledTimes(2);
      if (!fourth) throw new Error("预期包含第 4 项内存图片结果");
      const savedStat = await stat(fourth[0]);
      expect(savedStat.size).toBe(memBytes.byteLength);
      expect(await resolvePastedAttachments([], { dir })).toEqual([]);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
