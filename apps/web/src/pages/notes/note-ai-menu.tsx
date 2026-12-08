import { AIExtension, AIMenu, type AIMenuProps, getDefaultAIMenuItems } from "@blocknote/xl-ai";
import { type MessageKey, t } from "../../lib/i18n/index.ts";
import { noteAITools } from "./note-ai-tools.ts";

const promptKeys: Record<string, MessageKey> = {
  improve_writing: "notes.ai.prompt.improve",
  fix_spelling: "notes.ai.prompt.fixSpelling",
  simplify: "notes.ai.prompt.simplify",
  continue_writing: "notes.ai.prompt.continue",
  summarize: "notes.ai.prompt.summarize",
  action_items: "notes.ai.prompt.actionItems",
};
const items: NonNullable<AIMenuProps["items"]> = (editor, status) => {
  const defaults = getDefaultAIMenuItems(editor, status);
  const ai = editor.getExtension(AIExtension);
  if (!ai || status !== "user-input") return defaults;
  const selection = defaults.some((item) => item.key === "improve_writing");
  const run = (prompt: string) => {
    void ai.invokeAI({
      userPrompt: prompt,
      useSelection: selection,
      streamToolsProvider: noteAITools,
    });
  };
  const result = defaults.map((item) => {
    const promptKey = promptKeys[item.key];
    return promptKey ? { ...item, onItemClick: () => run(t(promptKey)) } : item;
  });
  if (selection)
    result.push(
      {
        key: "shorten",
        title: t("notes.ai.shorten"),
        size: "small",
        icon: defaults[0]?.icon,
        onItemClick: () => run(t("notes.ai.prompt.shorten")),
      },
      {
        key: "expand",
        title: t("notes.ai.expand"),
        size: "small",
        icon: defaults[0]?.icon,
        onItemClick: () => run(t("notes.ai.prompt.expand")),
      },
    );
  return result;
};

/** 沿用官方菜单，命令统一经过自定义块保护。 */
export function NoteAIMenu(props: AIMenuProps) {
  return <AIMenu {...props} items={items} />;
}
