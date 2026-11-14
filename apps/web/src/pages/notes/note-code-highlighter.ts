import { createBundledHighlighter } from "shiki/core";
import { createJavaScriptRegexEngine } from "shiki/engine/javascript";

export const createNoteHighlighter = createBundledHighlighter({
  langs: {
    javascript: () => import("shiki/langs/javascript.mjs"),
    typescript: () => import("shiki/langs/typescript.mjs"),
    jsx: () => import("shiki/langs/jsx.mjs"),
    tsx: () => import("shiki/langs/tsx.mjs"),
    python: () => import("shiki/langs/python.mjs"),
    shellscript: () => import("shiki/langs/shellscript.mjs"),
    json: () => import("shiki/langs/json.mjs"),
    html: () => import("shiki/langs/html.mjs"),
    css: () => import("shiki/langs/css.mjs"),
    markdown: () => import("shiki/langs/markdown.mjs"),
    sql: () => import("shiki/langs/sql.mjs"),
    yaml: () => import("shiki/langs/yaml.mjs"),
    rust: () => import("shiki/langs/rust.mjs"),
    go: () => import("shiki/langs/go.mjs"),
  },
  themes: {
    "github-light": () => import("shiki/themes/github-light.mjs"),
    "github-dark": () => import("shiki/themes/github-dark.mjs"),
  },
  engine: () => createJavaScriptRegexEngine({ forgiving: true }),
});
