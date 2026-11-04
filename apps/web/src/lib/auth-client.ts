/**
 * 登录客户端：Better Auth 自带的，负责调 /api/auth/* 的接口。
 * 网页的会话放在 HttpOnly cookie 里，这里不用管 token。
 */
import { emailOTPClient } from "better-auth/client/plugins";
import { createAuthClient } from "better-auth/react";

export const authClient = createAuthClient({
  basePath: "/api/auth",
  plugins: [emailOTPClient()],
});
