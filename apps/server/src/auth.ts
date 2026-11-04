/**
 * 登录：基于 Better Auth。
 *
 * Worker 和建表脚本（scripts/auth-migration.ts）共用这里的配置，
 * 这样生成出来的表结构一定跟线上用的配置对得上。
 *
 * 现在只开了邮箱验证码。Apple、Google 拿到开发者密钥后再加到 socialProviders。
 */
import { type BetterAuthOptions, betterAuth } from "better-auth";
import { bearer } from "better-auth/plugins/bearer";
import { emailOTP } from "better-auth/plugins/email-otp";

/** 验证码位数、有效期（秒）、最多能试几次。跟登录页设计稿对得上。 */
export const OTP_LENGTH = 6;
export const OTP_EXPIRES_IN = 10 * 60;
export const OTP_ALLOWED_ATTEMPTS = 5;

/** 会话 30 天有效；每天第一次用到时自动续期。 */
const SESSION_EXPIRES_IN = 30 * 24 * 60 * 60;
const SESSION_UPDATE_AGE = 24 * 60 * 60;

export interface AuthConfig {
  /** Worker 里传 env.DB（D1）；建表脚本传一个内存 SQLite。 */
  database: BetterAuthOptions["database"];
  secret: string;
  /** 当前请求的来源，比如 http://localhost:5173 */
  baseURL: string;
  /** 允许发起登录请求的网页来源。 */
  trustedOrigins: string[];
  /** 把验证码发给用户。不要在里面抛出邮箱是否存在之类的信息。 */
  sendOtp: (email: string, otp: string) => Promise<void>;
}

export function authOptions(config: AuthConfig) {
  return {
    database: config.database,
    secret: config.secret,
    baseURL: config.baseURL,
    basePath: "/api/auth",
    trustedOrigins: config.trustedOrigins,
    session: { expiresIn: SESSION_EXPIRES_IN, updateAge: SESSION_UPDATE_AGE },
    // 限流记录存数据库。Worker 有很多个实例，存内存的话每个实例各算各的，等于没限。
    rateLimit: { enabled: true, storage: "database" },
    // 限流按客户端 IP 算。Cloudflare 把真实 IP 放在这个请求头里，别的头可以被伪造。
    advanced: { ipAddress: { ipAddressHeaders: ["cf-connecting-ip"] } },
    telemetry: { enabled: false },
    plugins: [
      emailOTP({
        otpLength: OTP_LENGTH,
        expiresIn: OTP_EXPIRES_IN,
        allowedAttempts: OTP_ALLOWED_ATTEMPTS,
        // 数据库里只存哈希
        storeOTP: "hashed",
        sendVerificationOTP: async ({ email, otp, type }) => {
          if (type !== "sign-in") return;
          await config.sendOtp(email, otp);
        },
      }),
      // App 用 Authorization: Bearer 带会话；网页用 cookie，不受影响。
      bearer(),
    ],
  } satisfies BetterAuthOptions;
}

export function createAuth(config: AuthConfig) {
  return betterAuth(authOptions(config));
}

export type Auth = ReturnType<typeof createAuth>;
export type AuthSession = NonNullable<Awaited<ReturnType<Auth["api"]["getSession"]>>>;
