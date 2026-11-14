/** 仅手动运行：读取本机配置，用合成笔记验收已授权的 DeepSeek Flash。 */
import assert from "node:assert/strict";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { ServerBlockNoteEditor } from "@blocknote/server-util";
import { getDocument } from "@blocknote/server-util/dom";
import {
  aiDocumentFormats,
  streamToolsToToolSet,
  toolSetToToolDefinitions,
} from "@blocknote/xl-ai/server";
import { NotesAIKeychain } from "../src/main/notes-ai-keychain.ts";
import { notesAIModel } from "../src/main/notes-ai-model.ts";
import { NotesAISettingsStore } from "../src/main/notes-ai-settings.ts";
import { streamNotesAI } from "../src/main/notes-ai-stream.ts";

const cache = join(import.meta.dirname, "../../../.pnpm-store");
const ledgerPath = join(cache, "notes-ai-acceptance-2026-11-14.json");
await mkdir(cache, { recursive: true });
let ledger: { calls: number; reservedCny: number; actualUpperCny: number };
try {
  ledger = JSON.parse(await readFile(ledgerPath, "utf8"));
} catch (error) {
  if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  ledger = { calls: 0, reservedCny: 0, actualUpperCny: 0 };
}
assert(ledger.calls < 5 && ledger.reservedCny < 1, "本轮 ¥1 测试预算已用完");
const store = new NotesAISettingsStore(
  join(homedir(), "Library/Application Support/SoloLab Dev/notes-ai.json"),
  new NotesAIKeychain("SoloLab Dev.notes-ai"),
);
const config = await store.credentials();
assert.equal(config.provider, "deepseek");
assert.equal(config.model, "deepseek-flash");
assert.equal(config.baseURL.replace(/\/$/, ""), "https://api.deepseek.com");
const editor = ServerBlockNoteEditor.create({}, getDocument()).editor;
const tools = aiDocumentFormats.html
  .getStreamToolsProvider({ withDelays: false })
  .getStreamTools(editor);
const request = {
  messages: [
    {
      id: "acceptance",
      role: "user" as const,
      parts: [
        {
          type: "text" as const,
          text: "只把第一段改成：今天完成了笔记 AI 接入验证。第二段原样保留。请调用编辑工具。",
        },
      ],
      metadata: {
        documentState: {
          selection: false,
          isEmptyDocument: false,
          blocks: [
            { id: "test-first$", block: "<p>今天做了测试。</p>", cursor: true },
            { id: "test-keep$", block: "<p>这段不要修改。</p>" },
          ],
        },
      },
    },
  ],
  toolDefinitions: await toolSetToToolDefinitions(streamToolsToToolSet(tools)),
};
let sent = false;
const model = notesAIModel(config, async (input, init) => {
  assert(!sent, "禁止自动重试或追加请求");
  assert.equal(new URL(String(input)).origin, "https://api.deepseek.com");
  assert(typeof init?.body === "string" && Buffer.byteLength(init.body) <= 40_000, "测试请求过大");
  const body = JSON.parse(init.body);
  assert(body.max_tokens <= 1024, "输出限制未生效");
  sent = true;
  ledger.calls++;
  ledger.reservedCny = Number((ledger.reservedCny + 0.2).toFixed(2));
  await writeFile(ledgerPath, JSON.stringify(ledger, null, 2));
  return fetch(input, init);
});
const chunks = [];
const stream = await streamNotesAI(model, request, AbortSignal.timeout(60_000), {
  maxOutputTokens: 1024,
  onUsage: (usage) => {
    ledger.actualUpperCny +=
      ((usage.inputTokens ?? 0) * 2 + (usage.outputTokens ?? 0) * 8) / 1_000_000;
    console.log(
      JSON.stringify({ inputTokens: usage.inputTokens, outputTokens: usage.outputTokens }),
    );
  },
});
for await (const chunk of stream) chunks.push(chunk);
await writeFile(ledgerPath, JSON.stringify(ledger, null, 2));
await writeFile(join(cache, "notes-ai-acceptance-chunks.json"), JSON.stringify(chunks, null, 2));
assert(!chunks.some((chunk) => chunk.type === "error"), "模型请求失败（密钥和原始错误未输出）");
const tool = chunks.find((chunk) => chunk.type === "tool-input-available");
assert(
  tool?.type === "tool-input-available" && tool.toolName === "applyDocumentOperations",
  "没有返回官方编辑工具调用",
);
const input = tool.input as { operations: { type: string; id?: string; block?: string }[] };
assert(
  input.operations.some(
    (op) =>
      op.type === "update" && op.id === "test-first$" && op.block?.includes("笔记 AI 接入验证"),
  ),
  "修改操作不符合要求",
);
assert(!input.operations.some((op) => op.id === "test-keep$"), "模型修改了应保留的段落");
console.log(
  JSON.stringify({
    passed: true,
    calls: ledger.calls,
    reservedCny: ledger.reservedCny,
    actualUpperCny: ledger.actualUpperCny,
  }),
);
