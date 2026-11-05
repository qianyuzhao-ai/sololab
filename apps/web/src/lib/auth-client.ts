/**
 * 登录客户端：Better Auth 自带的，负责调 /api/auth/* 的接口。
 *
 * - 网页：会话放在 HttpOnly cookie 里，这里不用管 token。
 * - Mac App：跨源请求不带 cookie。登录成功时服务端在响应头 set-auth-token 里给会话 token，
 *   存进钥匙串；之后每个请求带 Authorization: Bearer。
 */
import { emailOTPClient } from "better-auth/client/plugins";
import { createAuthClient } from "better-auth/react";
import { API_BASE, getToken, isDesktop, setToken } from "./platform.ts";

export const authClient = createAuthClient({
  baseURL: API_BASE || undefined,
  basePath: "/api/auth",
  plugins: [emailOTPClient()],
  fetchOptions: isDesktop
    ? {
        // Better Auth 默认 credentials: "include"（带 cookie）。服务端的 CORS 故意不允许带凭证，
        // 带了浏览器会直接拦下请求。App 只用 Bearer，不要 cookie。
        credentials: "omit",
        auth: { type: "Bearer", token: async () => (await getToken()) ?? undefined },
        onSuccess: async (ctx) => {
          const token = ctx.response.headers.get("set-auth-token");
          if (token) await setToken(token);
        },
      }
    : undefined,
});

/** 退出登录。Mac App 还要把钥匙串里的 token 删掉。 */
export async function signOut(): Promise<void> {
  try {
    await authClient.signOut();
  } finally {
    await setToken(null);
  }
}
