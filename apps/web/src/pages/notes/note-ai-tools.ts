import { aiDocumentFormats, type StreamToolsProvider } from "@blocknote/xl-ai";

function protectedBlock(
  block: { type: string; children?: { type: string }[] } | undefined,
): boolean {
  return Boolean(block && (block.type === "mindmap" || block.children?.some(protectedBlock)));
}

export const noteAITools: StreamToolsProvider<string> = {
  getStreamTools(editor, selection, onUpdate) {
    const [update, add, remove] = aiDocumentFormats.html
      .getStreamToolsProvider({ withDelays: false })
      .getStreamTools(editor, selection, onUpdate);
    const isProtected = (id?: string) =>
      Boolean(id && protectedBlock(editor.getBlock(id.replace(/\$$/, ""))));
    return [
      {
        ...update,
        validate: (op) =>
          isProtected(op.id) ? { ok: false, error: "AI 暂不修改思维导图" } : update.validate(op),
      },
      add,
      {
        ...remove,
        validate: (op) =>
          isProtected(op.id) ? { ok: false, error: "AI 暂不删除思维导图" } : remove.validate(op),
      },
    ];
  },
};
