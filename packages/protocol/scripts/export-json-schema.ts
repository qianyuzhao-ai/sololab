/**
 * 把协议导出成 JSON Schema，给 iOS（Swift）生成代码用。
 *
 * 用法：在 packages/protocol 目录下执行 `pnpm schema`
 * 输出：generated/protocol.schema.json（提交进仓库，这样 iOS 构建时不需要装 Node）
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { buildJsonSchema } from "./json-schema.ts";

const outFile = new URL("../generated/protocol.schema.json", import.meta.url);

mkdirSync(dirname(outFile.pathname), { recursive: true });
writeFileSync(outFile, buildJsonSchema());
console.log(`已生成 ${outFile.pathname}`);
