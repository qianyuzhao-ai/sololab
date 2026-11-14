import { AIExtension, AIMenu, type AIMenuProps, getDefaultAIMenuItems } from "@blocknote/xl-ai";
import { noteAITools } from "./note-ai-tools.ts";

const prompts: Record<string, string> = {
  improve_writing: "润色选中的文字，保持原意和原有语言。",
  fix_spelling: "修正选中文字的错别字、拼写和语法，保持原意。",
  simplify: "简化选中的文字，让表达更清楚。",
  continue_writing: "从光标位置继续写作，保持上下文的语言和风格。",
  summarize: "在当前内容后添加简短总结，保留原文。",
  action_items: "在当前内容后提取并添加待办事项，保留原文。",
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
    const prompt = prompts[item.key];
    return prompt ? { ...item, onItemClick: () => run(prompt) } : item;
  });
  if (selection)
    result.push(
      {
        key: "shorten",
        title: "缩短",
        size: "small",
        icon: defaults[0]?.icon,
        onItemClick: () => run("缩短选中的文字，保留关键信息和原有语言。"),
      },
      {
        key: "expand",
        title: "扩写",
        size: "small",
        icon: defaults[0]?.icon,
        onItemClick: () => run("扩写选中的文字，保持原意和原有语言，不编造事实。"),
      },
    );
  return result;
};

/** 沿用官方菜单，命令统一经过自定义块保护。 */
export function NoteAIMenu(props: AIMenuProps) {
  return <AIMenu {...props} items={items} />;
}
