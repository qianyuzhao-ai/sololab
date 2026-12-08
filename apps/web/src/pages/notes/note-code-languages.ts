import { SyntaxHighlightingExtension } from "@blocknote/core/extensions";

export const noteCodeLanguages = {
  text: "Plain Text",
  javascript: "JavaScript",
  typescript: "TypeScript",
  jsx: "JSX",
  tsx: "TSX",
  python: "Python",
  shellscript: "Shell",
  json: "JSON",
  html: "HTML",
  css: "CSS",
  markdown: "Markdown",
  sql: "SQL",
  yaml: "YAML",
  rust: "Rust",
  go: "Go",
} as const;

export const noteSyntaxHighlighting = SyntaxHighlightingExtension({
  createHighlighter: async () => {
    const { createNoteHighlighter } = await import("./note-code-highlighter.ts");
    return createNoteHighlighter({
      themes: ["github-light", "github-dark"],
      langs: [],
    });
  },
});
