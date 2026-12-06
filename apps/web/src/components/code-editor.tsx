import { defaultKeymap, history, historyKeymap, indentWithTab } from "@codemirror/commands";
import {
  bracketMatching,
  HighlightStyle,
  indentOnInput,
  indentUnit,
  type LanguageSupport,
  syntaxHighlighting,
} from "@codemirror/language";
import { highlightSelectionMatches, search, searchKeymap } from "@codemirror/search";
import {
  Compartment,
  EditorSelection,
  EditorState,
  type Extension,
  type Text,
} from "@codemirror/state";
import {
  drawSelection,
  EditorView,
  highlightActiveLine,
  highlightActiveLineGutter,
  highlightWhitespace,
  keymap,
  lineNumbers,
  scrollPastEnd,
} from "@codemirror/view";
import { tags } from "@lezer/highlight";
import { indentationMarkers } from "@replit/codemirror-indentation-markers";
import { useEffect, useRef } from "react";
import { cn } from "../lib/utils.ts";

export type CodeEditorOptions = {
  /** 长行折到下一行。 */
  wrap: boolean;
  /** 每级缩进画一条竖线。 */
  indentGuides: boolean;
  /** 空格和制表符画成淡淡的点和箭头。 */
  showWhitespace: boolean;
  /** 最后一行也能滚到编辑区顶部。 */
  scrollPastEnd: boolean;
  /** 一个制表符占几格，也是缩进一级的宽度。 */
  tabSize: 2 | 4 | 8;
  /** 按 Tab 缩进；关掉时 Tab 键用来切换焦点。 */
  tabIndents: boolean;
};

export const DEFAULT_EDITOR_OPTIONS: CodeEditorOptions = {
  wrap: true,
  indentGuides: true,
  showWhitespace: false,
  scrollPastEnd: false,
  tabSize: 4,
  tabIndents: true,
};

// 语言按扩展名懒加载，用到才下载。
const LANGUAGES: Record<string, () => Promise<LanguageSupport>> = {
  ts: () => import("@codemirror/lang-javascript").then((m) => m.javascript({ typescript: true })),
  mts: () => import("@codemirror/lang-javascript").then((m) => m.javascript({ typescript: true })),
  cts: () => import("@codemirror/lang-javascript").then((m) => m.javascript({ typescript: true })),
  tsx: () =>
    import("@codemirror/lang-javascript").then((m) =>
      m.javascript({ typescript: true, jsx: true }),
    ),
  js: () => import("@codemirror/lang-javascript").then((m) => m.javascript()),
  mjs: () => import("@codemirror/lang-javascript").then((m) => m.javascript()),
  cjs: () => import("@codemirror/lang-javascript").then((m) => m.javascript()),
  jsx: () => import("@codemirror/lang-javascript").then((m) => m.javascript({ jsx: true })),
  json: () => import("@codemirror/lang-json").then((m) => m.json()),
  jsonc: () => import("@codemirror/lang-json").then((m) => m.json()),
  css: () => import("@codemirror/lang-css").then((m) => m.css()),
  html: () => import("@codemirror/lang-html").then((m) => m.html()),
  md: () => import("@codemirror/lang-markdown").then((m) => m.markdown()),
  markdown: () => import("@codemirror/lang-markdown").then((m) => m.markdown()),
  mdown: () => import("@codemirror/lang-markdown").then((m) => m.markdown()),
  mkd: () => import("@codemirror/lang-markdown").then((m) => m.markdown()),
  mdx: () => import("@codemirror/lang-markdown").then((m) => m.markdown()),
  py: () => import("@codemirror/lang-python").then((m) => m.python()),
  rs: () => import("@codemirror/lang-rust").then((m) => m.rust()),
  yaml: () => import("@codemirror/lang-yaml").then((m) => m.yaml()),
  yml: () => import("@codemirror/lang-yaml").then((m) => m.yaml()),
};

function loadLanguage(path: string) {
  const ext = /\.([^./]+)$/.exec(path)?.[1]?.toLowerCase();
  return ext ? LANGUAGES[ext]?.() : undefined;
}

// 语法配色跟消息里的代码块（shiki 的 github-light / github-dark）保持一致。
// light-dark() 跟着根元素的 color-scheme 走，深浅色切换时不用重建编辑器。
const tone = (light: string, dark: string) => `light-dark(${light}, ${dark})`;
const highlight = HighlightStyle.define([
  {
    tag: [tags.keyword, tags.modifier, tags.operatorKeyword, tags.controlKeyword],
    color: tone("#cf222e", "#ff7b72"),
  },
  { tag: [tags.string, tags.special(tags.string), tags.regexp], color: tone("#0a3069", "#a5d6ff") },
  { tag: [tags.comment, tags.meta], color: tone("#6e7781", "#8b949e"), fontStyle: "italic" },
  { tag: [tags.number, tags.bool, tags.null, tags.atom], color: tone("#0550ae", "#79c0ff") },
  {
    tag: [
      tags.function(tags.variableName),
      tags.function(tags.propertyName),
      tags.className,
      tags.typeName,
    ],
    color: tone("#8250df", "#d2a8ff"),
  },
  { tag: [tags.propertyName, tags.attributeName], color: tone("#0550ae", "#79c0ff") },
  { tag: [tags.tagName, tags.heading], color: tone("#116329", "#7ee787"), fontWeight: "600" },
  { tag: [tags.definition(tags.variableName), tags.variableName], color: "inherit" },
  { tag: tags.link, color: tone("#0969da", "#58a6ff"), textDecoration: "underline" },
  { tag: tags.emphasis, fontStyle: "italic" },
  { tag: tags.strong, fontWeight: "600" },
  { tag: tags.invalid, color: tone("#82071e", "#ffa198") },
]);

// 编辑器自身的颜色、字体都用 token 的 CSS 变量。
const theme = EditorView.theme({
  "&": {
    height: "100%",
    color: "var(--foreground)",
    backgroundColor: "var(--background)",
    fontSize: "var(--text-xs)",
  },
  "&.cm-focused": { outline: "none" },
  ".cm-scroller": { fontFamily: "var(--font-mono)", lineHeight: "var(--text-xs--line-height)" },
  ".cm-content": { caretColor: "var(--foreground)" },
  ".cm-cursor, .cm-dropCursor": { borderLeftColor: "var(--foreground)" },
  ".cm-gutters": {
    backgroundColor: "var(--background)",
    color: "var(--muted-foreground)",
    border: "none",
  },
  ".cm-activeLine": { backgroundColor: "color-mix(in oklab, var(--muted) 50%, transparent)" },
  ".cm-activeLineGutter": { backgroundColor: "transparent", color: "var(--foreground)" },
  "&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground, ::selection":
    { backgroundColor: "color-mix(in oklab, var(--primary) 25%, transparent)" },
  ".cm-selectionMatch": { backgroundColor: "color-mix(in oklab, var(--primary) 15%, transparent)" },
  ".cm-matchingBracket": { backgroundColor: "var(--accent)", outline: "1px solid var(--border)" },
  ".cm-searchMatch": {
    backgroundColor: "color-mix(in oklab, var(--color-amber-500) 30%, transparent)",
  },
  ".cm-searchMatch.cm-searchMatch-selected": {
    backgroundColor: "color-mix(in oklab, var(--color-amber-500) 55%, transparent)",
  },
  ".cm-panels": { backgroundColor: "var(--muted)", color: "var(--foreground)" },
  ".cm-panels.cm-panels-top": { borderBottom: "1px solid var(--border)" },
  ".cm-highlightSpace": {
    backgroundImage:
      "radial-gradient(circle at 50% 55%, var(--muted-foreground) 8%, transparent 8%)",
  },
  ".cm-highlightTab": { color: "var(--muted-foreground)" },
});

function optionExtensions(options: CodeEditorOptions): Extension[] {
  return [
    EditorState.tabSize.of(options.tabSize),
    indentUnit.of(" ".repeat(options.tabSize)),
    options.wrap ? EditorView.lineWrapping : [],
    options.indentGuides
      ? indentationMarkers({
          colors: {
            light: "var(--border)",
            dark: "var(--border)",
            activeLight: "var(--muted-foreground)",
            activeDark: "var(--muted-foreground)",
          },
        })
      : [],
    options.showWhitespace ? highlightWhitespace() : [],
    options.scrollPastEnd ? scrollPastEnd() : [],
    options.tabIndents ? keymap.of([indentWithTab]) : [],
  ];
}

/**
 * CodeMirror 6 的 React 外壳。编辑器自己管内容，React 不跟着每次按键重渲染。
 * value 只在第一次和 revision 变化时（比如磁盘上的文件被别人改了、重新加载）写进去。
 */
export function CodeEditor({
  path,
  value,
  revision = 0,
  options = DEFAULT_EDITOR_OPTIONS,
  readOnly = false,
  revealLine,
  onChange,
  onSave,
  className,
}: {
  path: string;
  value: string;
  revision?: number;
  options?: CodeEditorOptions;
  readOnly?: boolean;
  /** 打开后滚到这一行并选中（搜索结果跳转用）。 */
  revealLine?: { line: number; nonce: number };
  onChange?: (doc: Text) => void;
  onSave?: () => void;
  className?: string;
}) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const lastRevealNonce = useRef<number>(undefined);
  const compartments = useRef({
    options: new Compartment(),
    language: new Compartment(),
    readOnly: new Compartment(),
  });
  const callbacks = useRef({ onChange, onSave });
  callbacks.current = { onChange, onSave };

  // biome-ignore lint/correctness/useExhaustiveDependencies: 编辑器只建一次，其余属性在下面的 effect 里增量更新。
  useEffect(() => {
    if (!host.current) return;
    const { options: optionSlot, language, readOnly: readOnlySlot } = compartments.current;
    const editor = new EditorView({
      parent: host.current,
      state: EditorState.create({
        doc: value,
        extensions: [
          lineNumbers(),
          highlightActiveLineGutter(),
          history(),
          drawSelection(),
          highlightActiveLine(),
          indentOnInput(),
          bracketMatching(),
          highlightSelectionMatches(),
          search({ top: true }),
          syntaxHighlighting(highlight),
          theme,
          keymap.of([
            {
              key: "Mod-s",
              preventDefault: true,
              run: () => {
                callbacks.current.onSave?.();
                return true;
              },
            },
            ...searchKeymap,
            ...historyKeymap,
            ...defaultKeymap,
          ]),
          optionSlot.of(optionExtensions(options)),
          language.of([]),
          readOnlySlot.of(EditorState.readOnly.of(readOnly)),
          EditorView.updateListener.of((update) => {
            if (update.docChanged && !update.transactions.every((tr) => tr.isUserEvent("reload")))
              callbacks.current.onChange?.(update.state.doc);
          }),
        ],
      }),
    });
    view.current = editor;
    return () => {
      editor.destroy();
      view.current = null;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    void loadLanguage(path)
      ?.then((support) => {
        if (!cancelled)
          view.current?.dispatch({ effects: compartments.current.language.reconfigure(support) });
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [path]);

  useEffect(() => {
    view.current?.dispatch({
      effects: compartments.current.options.reconfigure(optionExtensions(options)),
    });
  }, [options]);

  useEffect(() => {
    view.current?.dispatch({
      effects: compartments.current.readOnly.reconfigure(EditorState.readOnly.of(readOnly)),
    });
  }, [readOnly]);

  // 外部重新加载：整份替换，光标尽量留在原来的位置。
  // biome-ignore lint/correctness/useExhaustiveDependencies: 只在 revision 变化时写入 value。
  useEffect(() => {
    const editor = view.current;
    if (!editor || revision === 0) return;
    const current = editor.state.doc.toString();
    if (current === value) return;
    const head = Math.min(editor.state.selection.main.head, value.length);
    editor.dispatch({
      changes: { from: 0, to: editor.state.doc.length, insert: value },
      selection: EditorSelection.cursor(head),
      userEvent: "reload",
    });
  }, [revision]);

  useEffect(() => {
    const editor = view.current;
    if (!editor || !revealLine || lastRevealNonce.current === revealLine.nonce) return;
    // 同一次跳转只滚一次，免得从预览切回源码时又被拉回旧行号。
    lastRevealNonce.current = revealLine.nonce;
    const line = editor.state.doc.line(
      Math.min(Math.max(revealLine.line, 1), editor.state.doc.lines),
    );
    editor.dispatch({
      selection: EditorSelection.range(line.from, line.to),
      effects: EditorView.scrollIntoView(line.from, { y: "center" }),
    });
    editor.focus();
  }, [revealLine]);

  return (
    <div ref={host} data-selectable className={cn("h-full min-h-0 overflow-hidden", className)} />
  );
}
