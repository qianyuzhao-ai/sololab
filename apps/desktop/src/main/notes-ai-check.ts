import { ServerBlockNoteEditor } from "@blocknote/server-util";
import { getDocument } from "@blocknote/server-util/dom";
import {
  aiDocumentFormats,
  streamToolsToToolSet,
  toolSetToToolDefinitions,
} from "@blocknote/xl-ai/server";
import type { LanguageModel } from "ai";
import { mt } from "./i18n/index.ts";
import { streamNotesAI } from "./notes-ai-stream.ts";

/** 固定的短测试笔记，不读取用户文档。 */
export async function checkNotesAI(model: LanguageModel) {
  const editor = ServerBlockNoteEditor.create({}, getDocument()).editor;
  const tools = aiDocumentFormats.html
    .getStreamToolsProvider({ withDelays: false })
    .getStreamTools(editor);
  const stream = await streamNotesAI(
    model,
    {
      messages: [
        {
          id: "connection-check",
          role: "user",
          parts: [{ type: "text", text: "调用编辑工具，把 test$ 的正文替换成：连接成功。" }],
          metadata: {
            documentState: {
              selection: false,
              isEmptyDocument: false,
              blocks: [{ id: "test$", block: "<p>连接测试。</p>", cursor: true }],
            },
          },
        },
      ],
      toolDefinitions: await toolSetToToolDefinitions(streamToolsToToolSet(tools)),
    },
    AbortSignal.timeout(30_000),
    { maxOutputTokens: 512 },
  );
  let valid = false;
  for await (const chunk of stream) {
    if (chunk.type === "error") throw new Error(chunk.errorText);
    if (chunk.type === "tool-input-available" && chunk.toolName === "applyDocumentOperations") {
      const input = chunk.input as {
        operations?: { type?: string; id?: string; block?: string }[];
      };
      valid =
        Array.isArray(input.operations) &&
        input.operations.some(
          (op) =>
            op.type === "update" &&
            op.id === "test$" &&
            typeof op.block === "string" &&
            op.block.includes("连接成功"),
        );
    }
  }
  if (!valid) throw new Error(mt("notesAi.checkNoValidEdit"));
}
