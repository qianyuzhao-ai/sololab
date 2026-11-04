/**
 * 生成登录相关的建表 SQL：按 src/auth.ts 的配置，让 Better Auth 算出需要哪些表。
 *
 * 用法：在 apps/server 下 `pnpm auth:migration`，输出到 migrations/0001_auth.sql。
 * 以后改了登录配置（加插件、加字段），再跑一次，把新增的 SQL 另存成下一个编号的迁移文件。
 */
import { writeFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { getMigrations } from "better-auth/db/migration";
import { authOptions } from "../src/auth.ts";

const options = authOptions({
  // 空的内存数据库：Better Auth 会认为所有表都还没建，输出完整的建表语句。
  database: new DatabaseSync(":memory:"),
  secret: "only-for-generating-sql-0123456789",
  baseURL: "http://localhost",
  trustedOrigins: [],
  sendOtp: async () => {},
});

const { compileMigrations } = await getMigrations(options);
// Better Auth 输出的语句之间只有空行，没有分号；wrangler 的 D1 迁移靠分号切分语句，补上。
const sql = (await compileMigrations())
  .split(/\n\s*\n/)
  .map((s) => s.trim())
  .filter(Boolean)
  .map((s) => (s.endsWith(";") ? s : `${s};`))
  .join("\n\n");
const header = "-- 由 scripts/auth-migration.ts 生成：Better Auth 需要的表。不要手改。\n";
const out = new URL("../migrations/0001_auth.sql", import.meta.url);
writeFileSync(out, `${header}${sql}\n`);
console.log(`已生成 ${out.pathname}`);
