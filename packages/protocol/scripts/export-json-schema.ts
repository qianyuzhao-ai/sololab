/**
 * 把协议导出给 iOS 用：JSON Schema 和 Swift 代码。
 *
 * 用法：在 packages/protocol 目录下执行 `pnpm schema`
 * 输出（都提交进仓库，这样 iOS 构建时不需要装 Node）：
 * - generated/protocol.schema.json
 * - apps/ios/SoloLabKit/Sources/SoloLabProtocol/Generated/Protocol.swift
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { buildJsonSchema } from "./json-schema.ts";
import { buildSwift, SWIFT_OUT } from "./swift.ts";

const outFile = new URL("../generated/protocol.schema.json", import.meta.url);
mkdirSync(dirname(outFile.pathname), { recursive: true });
writeFileSync(outFile, buildJsonSchema());
console.log(`已生成 ${outFile.pathname}`);

mkdirSync(dirname(SWIFT_OUT.pathname), { recursive: true });
writeFileSync(SWIFT_OUT, buildSwift());
console.log(`已生成 ${SWIFT_OUT.pathname}`);
