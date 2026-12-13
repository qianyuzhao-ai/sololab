/**
 * 正式版怎么加载界面：注册一个自己的协议 app://sololab/，从安装包里读 apps/web 的构建产物。
 *
 * 为什么不用 file://：用 file:// 打开时，页面地址是 /Applications/SoloLab.app/.../index.html，
 * 路由（TanStack Router）把它当成一个不存在的页面。用自己的协议，地址就是 app://sololab/，跟开发时的
 * http://localhost:5173/ 一样干净。
 *
 * 规矩：
 * - 只读界面目录里的文件，路径里有 .. 想跳出去的一律 404；
 * - 找不到文件、又不像静态文件（没有扩展名）的地址，都回 index.html，交给前端路由；
 * - 页面加内容安全策略（CSP）：只能加载自己的脚本，不能连外网，图片除外（笔记里要显示网上的图）。
 *   开发时（Vite）不加。
 */
import { stat } from "node:fs/promises";
import { extname, join, normalize, sep } from "node:path";
import { pathToFileURL } from "node:url";
import { net, protocol } from "electron";

export const APP_SCHEME = "app";
export const APP_HOST = "sololab";
export const APP_URL = `${APP_SCHEME}://${APP_HOST}/`;

/** 界面不连外网（图片除外）；ACP Agent、终端这些都走 IPC。 */
const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  // 图片放开到任何网址：笔记里会引用网上的图。别的（脚本、接口请求）还是只能用自己的。
  "img-src 'self' data: blob: https: http:",
  // 笔记和文件面板里的视频、音频、PDF 都是从本机读进来以后用 blob: 地址放的。
  "media-src 'self' blob:",
  "frame-src 'self' blob:",
  "object-src 'self' blob:",
  "font-src 'self' data:",
  "connect-src 'self'",
].join("; ");

/** 要在 app ready 之前调：告诉 Chromium 这个协议像 https 一样是安全的、标准的。 */
export function registerAppScheme(): void {
  protocol.registerSchemesAsPrivileged([
    {
      scheme: APP_SCHEME,
      privileges: { standard: true, secure: true, supportFetchAPI: true, codeCache: true },
    },
  ]);
}

/** 地址是不是我们自己的界面。app:// 不是浏览器认识的协议，URL 的 origin 是 "null"，所以比协议和主机。 */
export function isAppProtocolUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === `${APP_SCHEME}:` && parsed.host === APP_HOST;
  } catch {
    return false;
  }
}

/**
 * 把 app://sololab/ 下的地址换成界面目录里的文件路径。跳出目录的返回 undefined。
 * 拆出来是为了单独测试。
 */
export function resolveAppPath(root: string, url: string): string | undefined {
  const { pathname } = new URL(url);
  let relative: string;
  try {
    relative = decodeURIComponent(pathname);
  } catch {
    return undefined;
  }
  const file = normalize(join(root, relative));
  if (file !== root && !file.startsWith(root.endsWith(sep) ? root : root + sep)) return undefined;
  return file;
}

/** app ready 以后调。root 是界面构建产物的目录。 */
export function handleAppProtocol(root: string): void {
  const index = join(root, "index.html");
  protocol.handle(APP_SCHEME, async (request) => {
    if (!isAppProtocolUrl(request.url)) return new Response("Not Found", { status: 404 });
    const file = resolveAppPath(root, request.url);
    if (!file) return new Response("Not Found", { status: 404 });
    let target = file;
    const found = await stat(file).then(
      (info) => info.isFile(),
      () => false,
    );
    if (!found) {
      // 有扩展名的（.js、.png）是真的缺文件；没有的是前端路由的地址，回首页。
      if (extname(file)) return new Response("Not Found", { status: 404 });
      target = index;
    }
    const response = await net.fetch(pathToFileURL(target).toString());
    if (target !== index && extname(target) !== ".html") return response;
    const headers = new Headers(response.headers);
    headers.set("Content-Security-Policy", CSP);
    headers.set("Content-Type", "text/html; charset=utf-8");
    return new Response(response.body, { status: response.status, headers });
  });
}
