import { stat } from "node:fs/promises";
import { isAbsolute } from "node:path";
import type { AttachmentKind } from "../shared/api.ts";

/** 选择器和拖放共用本机文件检查与附件分类。 */
export async function resolveAttachments(paths: unknown): Promise<[string, AttachmentKind][]> {
  if (
    !Array.isArray(paths) ||
    paths.some((path) => typeof path !== "string" || !isAbsolute(path))
  ) {
    throw new Error("无法识别拖入的本机文件，请使用附件选择器。");
  }
  return Promise.all(
    [...new Set<string>(paths)].map(async (path): Promise<[string, AttachmentKind]> => {
      const info = await stat(path);
      if (info.isDirectory()) return [path, "folder"];
      if (!info.isFile()) throw new Error("只能添加普通文件或文件夹。");
      return [path, /\.(png|jpe?g|webp|gif)$/i.test(path) ? "image" : "file"];
    }),
  );
}
