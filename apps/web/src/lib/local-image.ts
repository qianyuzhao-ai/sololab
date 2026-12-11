/**
 * 桌面端本地图片读取 Hook：
 * - 通过 Electron 主进程的 readWorkspaceFile 读取绝对路径图片；
 * - 对同一路径的并发请求做去重，并保留短 TTL 缓存，既避免反复展开步骤重复读盘，
 *   也能在 Agent 重新覆写同名图片后及时拿到新图；
 * - 优先构造 Blob URL（节省 base64 DOM 字符串开销），带引用计数确保使用期间不会被提前回收。
 */
import { useEffect, useState } from "react";
import { imageMimeFromPath } from "./coding/media.ts";
import { decodeBase64Bytes } from "./coding/project-files.ts";
import { readWorkspaceFile } from "./desktop.ts";
import { isDesktop } from "./platform.ts";

const CACHE_TTL_MS = 3_000;
const MAX_CACHE_ENTRIES = 48;
const MAX_CACHE_BYTES = 40 * 1024 * 1024;

type CacheEntry = {
  url: string;
  isBlobUrl: boolean;
  bytes: number;
  loadedAt: number;
  refCount: number;
};

const imageCache = new Map<string, CacheEntry>();
const pendingLoads = new Map<string, Promise<CacheEntry>>();

function revokeEntry(entry: CacheEntry): void {
  if (entry.isBlobUrl && typeof URL.revokeObjectURL === "function") {
    URL.revokeObjectURL(entry.url);
  }
}

function totalCachedBytes(): number {
  let total = 0;
  for (const entry of imageCache.values()) total += entry.bytes;
  return total;
}

function pruneCache(): void {
  if (imageCache.size <= MAX_CACHE_ENTRIES && totalCachedBytes() <= MAX_CACHE_BYTES) return;
  for (const [key, entry] of imageCache) {
    if (entry.refCount > 0) continue;
    imageCache.delete(key);
    revokeEntry(entry);
    if (imageCache.size <= MAX_CACHE_ENTRIES && totalCachedBytes() <= MAX_CACHE_BYTES) break;
  }
}

function createImageUrl(dataBase64: string, mimeType: string): { url: string; isBlobUrl: boolean } {
  if (typeof URL.createObjectURL === "function") {
    const bytes = decodeBase64Bytes(dataBase64);
    const url = URL.createObjectURL(new Blob([bytes], { type: mimeType }));
    return { url, isBlobUrl: true };
  }
  return { url: `data:${mimeType};base64,${dataBase64}`, isBlobUrl: false };
}

async function loadLocalImageEntry(path: string, mimeType?: string): Promise<CacheEntry> {
  const existing = imageCache.get(path);
  const now = Date.now();
  if (existing && now - existing.loadedAt <= CACHE_TTL_MS) {
    // 刷新 LRU 顺序
    imageCache.delete(path);
    imageCache.set(path, existing);
    return existing;
  }

  const inflight = pendingLoads.get(path);
  if (inflight) return inflight;

  const task = (async () => {
    const { dataBase64, bytes } = await readWorkspaceFile(path);
    const resolvedMime =
      (mimeType?.startsWith("image/") ? mimeType : undefined) ??
      imageMimeFromPath(path) ??
      "image/png";
    const { url, isBlobUrl } = createImageUrl(dataBase64, resolvedMime);
    const next: CacheEntry = {
      url,
      isBlobUrl,
      bytes,
      loadedAt: Date.now(),
      refCount: 0,
    };
    const previous = imageCache.get(path);
    if (previous) {
      imageCache.delete(path);
      if (previous.refCount <= 0) revokeEntry(previous);
    }
    imageCache.set(path, next);
    pruneCache();
    return next;
  })();

  pendingLoads.set(path, task);
  try {
    return await task;
  } finally {
    pendingLoads.delete(path);
  }
}

export type LocalImageState = {
  src?: string;
  loading: boolean;
  error: boolean;
};

/** 桌面端按绝对路径异步读取本地图片并返回可渲染 URL。 */
export function useLocalImage(path: string | undefined, mimeType?: string): LocalImageState {
  const [state, setState] = useState<LocalImageState>(() => ({
    loading: Boolean(path && isDesktop),
    error: false,
  }));

  useEffect(() => {
    if (!path || !isDesktop) {
      setState({ loading: false, error: Boolean(path && !isDesktop) });
      return;
    }

    let cancelled = false;
    let acquired: CacheEntry | undefined;
    setState({ loading: true, error: false });

    void loadLocalImageEntry(path, mimeType).then(
      (entry) => {
        if (cancelled) return;
        entry.refCount += 1;
        acquired = entry;
        setState({ src: entry.url, loading: false, error: false });
      },
      () => {
        if (cancelled) return;
        setState({ loading: false, error: true });
      },
    );

    return () => {
      cancelled = true;
      if (acquired) {
        acquired.refCount = Math.max(0, acquired.refCount - 1);
        // 如果该旧条目已被刷新替换出缓存，等最后一个持有者卸载后立即回收 Blob URL。
        if (acquired.refCount === 0 && imageCache.get(path) !== acquired) {
          revokeEntry(acquired);
        } else {
          pruneCache();
        }
      }
    };
  }, [path, mimeType]);

  return state;
}
