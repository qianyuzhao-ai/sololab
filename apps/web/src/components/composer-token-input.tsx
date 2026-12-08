import {
  defaultKeymap,
  history,
  historyKeymap,
  insertNewline,
  invertedEffects,
} from "@codemirror/commands";
import {
  Compartment,
  EditorSelection,
  EditorState,
  Prec,
  RangeSetBuilder,
  StateEffect,
  StateField,
  type Transaction,
  type TransactionSpec,
} from "@codemirror/state";
import {
  Decoration,
  type DecorationSet,
  drawSelection,
  EditorView,
  keymap,
  placeholder as placeholderExtension,
  WidgetType,
} from "@codemirror/view";
import { type Ref, useEffect, useImperativeHandle, useRef } from "react";
import { extractPastedImageFiles, isClipboardDataEmpty } from "../lib/coding/clipboard-images.ts";
import {
  type ComposerInlineToken,
  composerTokenLabel,
  composerTokensEqual,
  composerTokenTooltip,
  removeComposerToken,
  sanitizeComposerTokens,
} from "../lib/coding/composer-tokens.ts";
import { findLocalMcp, type LocalMcpIconName } from "../lib/coding/local-mcps.ts";
import { t as translate, useT } from "../lib/i18n/index.ts";
import { isImeKey, shouldSendOnEnter } from "../lib/preferences.ts";
import { cn } from "../lib/utils.ts";

export type ComposerKeyEvent = Pick<
  globalThis.KeyboardEvent,
  "key" | "shiftKey" | "metaKey" | "ctrlKey" | "altKey"
>;

export interface ComposerTokenInputHandle {
  focus: () => void;
}

export interface ComposerTokenInputProps {
  ref?: Ref<ComposerTokenInputHandle>;
  value: string;
  tokens: readonly ComposerInlineToken[];
  onChange: (value: string, tokens: ComposerInlineToken[], selectionStart: number) => void;
  onCursorChange?: (selectionStart: number) => void;
  onKeyDownBefore?: (event: ComposerKeyEvent) => boolean;
  onImagesPaste?: (files: File[]) => void;
  onEmptyPaste?: () => void;
  onSend: () => void;
  onAlternateSend?: () => void;
  canSend: boolean;
  disabled?: boolean;
  placeholder?: string;
  variant?: "default" | "coding";
  focusKey?: number;
  cursorOffset?: number;
  pendingRange?: { start: number; end: number } | null;
  className?: string;
}

type SvgNodeSpec = {
  tag: "path" | "rect" | "circle";
  attrs: Record<string, string>;
};

const ICON_SVG_SPECS: Record<LocalMcpIconName | "file" | "x", readonly SvgNodeSpec[]> = {
  notes: [
    { tag: "path", attrs: { d: "M2 6h4" } },
    { tag: "path", attrs: { d: "M2 10h4" } },
    { tag: "path", attrs: { d: "M2 14h4" } },
    { tag: "path", attrs: { d: "M2 18h4" } },
    { tag: "rect", attrs: { width: "16", height: "20", x: "4", y: "2", rx: "2" } },
    { tag: "path", attrs: { d: "M9.5 8h5" } },
    { tag: "path", attrs: { d: "M9.5 12H16" } },
    { tag: "path", attrs: { d: "M9.5 16H14" } },
  ],
  memory: [
    {
      tag: "path",
      attrs: {
        d: "M12 5a3 3 0 1 0-5.997.125 4 4 0 0 0-2.526 5.77 4 4 0 0 0 .556 6.588A4 4 0 1 0 12 18Z",
      },
    },
    {
      tag: "path",
      attrs: {
        d: "M12 5a3 3 0 1 1 5.997.125 4 4 0 0 1 2.526 5.77 4 4 0 0 1-.556 6.588A4 4 0 1 1 12 18Z",
      },
    },
    { tag: "path", attrs: { d: "M15 13a4.5 4.5 0 0 1-3-4 4.5 4.5 0 0 1-3 4" } },
  ],
  canvas: [
    {
      tag: "path",
      attrs: {
        d: "M15.707 21.293a1 1 0 0 1-1.414 0l-1.586-1.586a1 1 0 0 1 0-1.414l5.586-5.586a1 1 0 0 1 1.414 0l1.586 1.586a1 1 0 0 1 0 1.414z",
      },
    },
    {
      tag: "path",
      attrs: {
        d: "m18 13-1.375-6.874a1 1 0 0 0-.746-.776L3.235 2.028a1 1 0 0 0-1.207 1.207L5.35 15.879a1 1 0 0 0 .776.746L13 18",
      },
    },
    { tag: "path", attrs: { d: "m2.3 2.3 7.286 7.286" } },
    { tag: "circle", attrs: { cx: "11", cy: "11", r: "2" } },
  ],
  browser: [
    { tag: "circle", attrs: { cx: "12", cy: "12", r: "10" } },
    { tag: "path", attrs: { d: "M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20" } },
    { tag: "path", attrs: { d: "M2 12h20" } },
  ],
  plug: [
    { tag: "path", attrs: { d: "M12 22v-5" } },
    { tag: "path", attrs: { d: "M9 8V2" } },
    { tag: "path", attrs: { d: "M15 8V2" } },
    { tag: "path", attrs: { d: "M18 8v5a4 4 0 0 1-4 4h-4a4 4 0 0 1-4-4V8Z" } },
  ],
  file: [
    { tag: "path", attrs: { d: "M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z" } },
    { tag: "path", attrs: { d: "M14 2v4a2 2 0 0 0 2 2h4" } },
    { tag: "path", attrs: { d: "M10 9H8" } },
    { tag: "path", attrs: { d: "M16 13H8" } },
    { tag: "path", attrs: { d: "M16 17H8" } },
  ],
  x: [
    { tag: "path", attrs: { d: "M18 6 6 18" } },
    { tag: "path", attrs: { d: "m6 6 12 12" } },
  ],
};

function createSvgIcon(name: keyof typeof ICON_SVG_SPECS, className: string): SVGSVGElement {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "2");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("class", className);
  for (const node of ICON_SVG_SPECS[name]) {
    const child = document.createElementNS(ns, node.tag);
    for (const [attr, value] of Object.entries(node.attrs)) {
      child.setAttribute(attr, value);
    }
    svg.appendChild(child);
  }
  return svg;
}

const setTokensEffect = StateEffect.define<ComposerInlineToken[]>();
const setPendingRangeEffect = StateEffect.define<{ start: number; end: number } | null>();

function buildTokenDecorations(tokens: readonly ComposerInlineToken[]): DecorationSet {
  const builder = new RangeSetBuilder<Decoration>();
  for (const token of tokens) {
    if (token.from < token.to) {
      builder.add(
        token.from,
        token.to,
        Decoration.replace({ widget: new InlineTokenWidget(token) }),
      );
    }
  }
  return builder.finish();
}

function buildPendingDecorations(
  docText: string,
  pendingRange: { start: number; end: number } | null | undefined,
): DecorationSet {
  if (
    !pendingRange ||
    pendingRange.start < 0 ||
    pendingRange.end <= pendingRange.start ||
    pendingRange.start >= docText.length
  ) {
    return Decoration.none;
  }
  const end = Math.min(pendingRange.end, docText.length);
  const builder = new RangeSetBuilder<Decoration>();
  builder.add(pendingRange.start, end, Decoration.mark({ class: "text-muted-foreground" }));
  return builder.finish();
}

function mapTokensAcrossTransaction(
  prevTokens: readonly ComposerInlineToken[],
  tr: Transaction,
): ComposerInlineToken[] {
  const explicit = tr.effects.find((effect) => effect.is(setTokensEffect));
  if (explicit) {
    return sanitizeComposerTokens(tr.newDoc.toString(), explicit.value);
  }
  if (!tr.docChanged) return [...prevTokens];

  const changedRanges: Array<[number, number]> = [];
  tr.changes.iterChangedRanges((fromA, toA) => {
    changedRanges.push([fromA, toA]);
  });

  const mapped: ComposerInlineToken[] = [];
  for (const token of prevTokens) {
    const touched = changedRanges.some(([fromA, toA]) => fromA < token.to && toA > token.from);
    if (touched) continue;
    const from = tr.changes.mapPos(token.from, 1);
    const to = tr.changes.mapPos(token.to, -1);
    if (from < to) {
      mapped.push({ ...token, from, to });
    }
  }
  return sanitizeComposerTokens(tr.newDoc.toString(), mapped);
}

const tokensField = StateField.define<ComposerInlineToken[]>({
  create: () => [],
  update: mapTokensAcrossTransaction,
});

const tokenDecorationsField = StateField.define<DecorationSet>({
  create: (state) => buildTokenDecorations(state.field(tokensField)),
  update(prev, tr) {
    const prevTokens = tr.startState.field(tokensField);
    const nextTokens = tr.state.field(tokensField);
    if (prevTokens === nextTokens && !tr.docChanged) return prev;
    return buildTokenDecorations(nextTokens);
  },
  provide: (field) => [
    EditorView.decorations.from(field),
    EditorView.atomicRanges.of((view) => view.state.field(field)),
  ],
});

const pendingRangeField = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(prev, tr) {
    const effect = tr.effects.find((item) => item.is(setPendingRangeEffect));
    if (effect) {
      return buildPendingDecorations(tr.newDoc.toString(), effect.value);
    }
    if (tr.docChanged && prev !== Decoration.none) {
      return prev.map(tr.changes);
    }
    return prev;
  },
  provide: (field) => EditorView.decorations.from(field),
});

class InlineTokenWidget extends WidgetType {
  readonly token: ComposerInlineToken;
  readonly label: string;
  readonly tooltip: string;

  constructor(token: ComposerInlineToken) {
    super();
    this.token = token;
    this.label = composerTokenLabel(token);
    this.tooltip = composerTokenTooltip(token);
  }

  private visualSignature(): string {
    if (this.token.kind === "mention") {
      if (this.token.mention.kind === "note") {
        return `note:${this.token.mention.id}:${this.token.mention.icon ?? ""}:${this.token.mention.trail ?? ""}`;
      }
      if (this.token.mention.kind === "canvas") {
        return `canvas:${this.token.mention.id}`;
      }
      return `mcp:${this.token.mention.server}`;
    }
    return `slash:${this.token.slash.kind}:${this.label}`;
  }

  override eq(other: InlineTokenWidget): boolean {
    return (
      this.token.id === other.token.id &&
      this.label === other.label &&
      this.tooltip === other.tooltip &&
      this.visualSignature() === other.visualSignature()
    );
  }

  override toDOM(view: EditorView): HTMLElement {
    const root = document.createElement("span");
    root.setAttribute("data-composer-token", this.token.id);
    root.setAttribute("data-token-kind", this.token.kind);
    root.setAttribute("contenteditable", "false");
    root.title = this.tooltip;
    root.className =
      this.token.kind === "mention"
        ? "inline-flex max-w-64 items-center gap-1 mx-0.5 rounded-md border border-border bg-background/85 px-1.5 py-0.5 align-baseline text-[0.92em] leading-[1.15] font-medium text-foreground select-none"
        : "inline-flex max-w-64 items-center gap-1 mx-0.5 rounded-md border border-sky-500/25 bg-sky-500/10 px-1.5 py-0.5 align-baseline text-[0.92em] leading-[1.15] font-medium text-sky-700 dark:border-sky-400/25 dark:bg-sky-400/15 dark:text-sky-300 select-none";

    if (this.token.kind === "mention") {
      const mention = this.token.mention;
      if (mention.kind === "mcp") {
        const iconName = findLocalMcp(mention.server)?.icon ?? "plug";
        root.appendChild(createSvgIcon(iconName, "size-3 shrink-0 text-muted-foreground"));
      } else if (mention.kind === "canvas") {
        root.appendChild(createSvgIcon("canvas", "size-3 shrink-0 text-muted-foreground"));
      } else if (mention.icon) {
        const emoji = document.createElement("span");
        emoji.setAttribute("aria-hidden", "true");
        emoji.className =
          "inline-flex size-3 shrink-0 items-center justify-center text-xs leading-none";
        emoji.textContent = mention.icon;
        root.appendChild(emoji);
      } else {
        root.appendChild(createSvgIcon("file", "size-3 shrink-0 text-muted-foreground"));
      }
    }

    const labelSpan = document.createElement("span");
    labelSpan.className = "min-w-0 truncate";
    labelSpan.textContent = this.label;
    root.appendChild(labelSpan);

    const removeButton = document.createElement("button");
    removeButton.type = "button";
    removeButton.tabIndex = -1;
    removeButton.setAttribute(
      "aria-label",
      translate("composer.removeTokenAria", { label: this.label }),
    );
    removeButton.className =
      "ml-0.5 inline-flex size-3.5 shrink-0 items-center justify-center rounded-sm text-current/60 transition-colors hover:bg-foreground/10 hover:text-current group-data-[disabled=true]/token-editor:hidden";
    removeButton.appendChild(createSvgIcon("x", "size-2.5"));

    removeButton.addEventListener("mousedown", (event) => {
      event.preventDefault();
      event.stopPropagation();
    });
    removeButton.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      if (view.state.readOnly) return;
      const currentDoc = view.state.doc.toString();
      const currentTokens = view.state.field(tokensField);
      const target = currentTokens.find((item) => item.id === this.token.id);
      if (!target) return;
      const collapseFollowing =
        currentDoc.slice(0, target.from).endsWith(" ") &&
        currentDoc.slice(target.to).startsWith(" ");
      const deleteFrom = target.from;
      const deleteTo = collapseFollowing ? target.to + 1 : target.to;
      const result = removeComposerToken(currentDoc, currentTokens, this.token.id);
      view.dispatch({
        changes: { from: deleteFrom, to: deleteTo, insert: "" },
        selection: EditorSelection.cursor(result.cursor),
        effects: setTokensEffect.of(result.tokens),
        scrollIntoView: true,
        userEvent: "delete",
      });
      view.focus();
    });

    root.appendChild(removeButton);
    return root;
  }

  override ignoreEvent(event: Event): boolean {
    return event.target instanceof Element && Boolean(event.target.closest("button"));
  }
}

function computeMinimalDiff(
  prev: string,
  next: string,
): {
  from: number;
  to: number;
  insert: string;
} {
  const minLen = Math.min(prev.length, next.length);
  let prefix = 0;
  while (prefix < minLen && prev[prefix] === next[prefix]) {
    prefix += 1;
  }
  let suffix = 0;
  while (
    suffix < minLen - prefix &&
    prev[prev.length - 1 - suffix] === next[next.length - 1 - suffix]
  ) {
    suffix += 1;
  }
  return {
    from: prefix,
    to: prev.length - suffix,
    insert: next.slice(prefix, next.length - suffix),
  };
}

const composerTheme = EditorView.theme({
  "&": {
    backgroundColor: "transparent",
    color: "inherit",
    fontFamily: "inherit",
    fontSize: "inherit",
  },
  "&.cm-focused": { outline: "none" },
  ".cm-scroller": {
    fontFamily: "inherit",
    fontSize: "inherit",
    lineHeight: "1.25rem",
    maxHeight: "12rem",
    overflow: "auto",
  },
  ".cm-content": {
    // 只在这里留上下内边距，水平内边距交给 .cm-line，和 CodeMirror 默认结构对齐。
    padding: "0.375rem 0",
    minHeight: "var(--composer-min-h, 2rem)",
    caretColor: "var(--foreground)",
    fontFamily: "inherit",
  },
  ".cm-line": {
    // 左右至少留 2px 内边距：CodeMirror 自绘光标有 -0.6px 偏移，贴边时会被 .cm-scroller 裁掉看不见；
    // 放在 .cm-line 上也能让多行选区背景紧贴文字边界。
    padding: "0 var(--composer-px, 2px)",
  },
  ".cm-cursor, .cm-dropCursor": { borderLeftColor: "var(--foreground)" },
  "&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground, ::selection":
    {
      backgroundColor: "color-mix(in oklab, var(--primary) 20%, transparent)",
    },
  ".cm-placeholder": {
    color: "var(--muted-foreground)",
    pointerEvents: "none",
  },
});

/**
 * 基于 CodeMirror 6 的内联标签输入框：
 * 把选中的 `@` 引用与 `/` 命令作为原子化内联标签留在正文光标位置，
 * 支持方向键整体跨越、Backspace 整体删除、`Cmd+Z` 撤销恢复及自然多行折行。
 */
export function ComposerTokenInput({
  ref,
  value,
  tokens,
  onChange,
  onCursorChange,
  onKeyDownBefore,
  onImagesPaste,
  onEmptyPaste,
  onSend,
  onAlternateSend,
  canSend,
  disabled = false,
  placeholder,
  variant = "default",
  focusKey,
  cursorOffset,
  pendingRange,
  className,
}: ComposerTokenInputProps) {
  const { t, locale } = useT();
  const effectivePlaceholder = placeholder ?? t("composer.placeholder");
  const hostRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<EditorView | null>(null);
  const suppressEmitRef = useRef(false);
  const compartmentsRef = useRef({
    editable: new Compartment(),
    placeholder: new Compartment(),
    contentAttrs: new Compartment(),
  });

  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const onCursorChangeRef = useRef(onCursorChange);
  onCursorChangeRef.current = onCursorChange;
  const onKeyDownBeforeRef = useRef(onKeyDownBefore);
  onKeyDownBeforeRef.current = onKeyDownBefore;
  const onImagesPasteRef = useRef(onImagesPaste);
  onImagesPasteRef.current = onImagesPaste;
  const onEmptyPasteRef = useRef(onEmptyPaste);
  onEmptyPasteRef.current = onEmptyPaste;
  const disabledRef = useRef(disabled);
  disabledRef.current = disabled;
  const onSendRef = useRef(onSend);
  onSendRef.current = onSend;
  const onAlternateSendRef = useRef(onAlternateSend);
  onAlternateSendRef.current = onAlternateSend;
  const canSendRef = useRef(canSend);
  canSendRef.current = canSend;
  const cursorOffsetRef = useRef(cursorOffset);
  cursorOffsetRef.current = cursorOffset;

  useImperativeHandle(
    ref,
    () => ({
      focus: () => viewRef.current?.focus(),
    }),
    [],
  );

  // biome-ignore lint/correctness/useExhaustiveDependencies: 编辑器仅挂载时建一次，其余受控 props 由下方 effect 同步。
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const {
      editable: editableSlot,
      placeholder: placeholderSlot,
      contentAttrs: contentAttrsSlot,
    } = compartmentsRef.current;
    const initialTokens = sanitizeComposerTokens(value, tokens);

    const view = new EditorView({
      parent: host,
      state: EditorState.create({
        doc: value,
        extensions: [
          tokensField.init(() => initialTokens),
          tokenDecorationsField,
          pendingRangeField.init((state) =>
            buildPendingDecorations(state.doc.toString(), pendingRange),
          ),
          history(),
          invertedEffects.of((tr) => {
            const prev = tr.startState.field(tokensField);
            const next = tr.state.field(tokensField);
            return composerTokensEqual(prev, next) ? [] : [setTokensEffect.of(prev)];
          }),
          drawSelection(),
          EditorView.lineWrapping,
          composerTheme,
          contentAttrsSlot.of(
            EditorView.contentAttributes.of({
              "aria-label": t("composer.messageAria"),
              "data-slot": "input-group-control",
              role: "textbox",
              "aria-multiline": "true",
              spellcheck: "false",
            }),
          ),
          editableSlot.of([EditorState.readOnly.of(disabled), EditorView.editable.of(!disabled)]),
          placeholderSlot.of(placeholderExtension(effectivePlaceholder)),
          Prec.highest(
            EditorView.domEventHandlers({
              keydown(event, editorView) {
                if (editorView.composing || isImeKey(event)) return false;
                if (onKeyDownBeforeRef.current?.(event)) return true;
                if (shouldSendOnEnter(event)) {
                  if (canSendRef.current) {
                    if (event.metaKey && onAlternateSendRef.current) {
                      onAlternateSendRef.current();
                    } else {
                      onSendRef.current();
                    }
                  }
                  return true;
                }
                return false;
              },
              dragover(event) {
                if (event.dataTransfer?.types.includes("Files")) {
                  event.preventDefault();
                  return true;
                }
                return false;
              },
              drop(event) {
                if (event.dataTransfer?.types.includes("Files")) {
                  event.preventDefault();
                  return true;
                }
                return false;
              },
              paste(event) {
                if (disabledRef.current) return false;
                const images = extractPastedImageFiles(event.clipboardData);
                if (images.length > 0 && onImagesPasteRef.current) {
                  event.preventDefault();
                  onImagesPasteRef.current(images);
                  return true;
                }
                if (onEmptyPasteRef.current && isClipboardDataEmpty(event.clipboardData)) {
                  onEmptyPasteRef.current();
                }
                return false;
              },
            }),
          ),
          keymap.of([
            { key: "Shift-Enter", run: insertNewline },
            ...historyKeymap,
            ...defaultKeymap,
          ]),
          EditorView.updateListener.of((update) => {
            if (suppressEmitRef.current) return;
            const tokensEffectDispatched = update.transactions.some((tr) =>
              tr.effects.some((effect) => effect.is(setTokensEffect)),
            );
            if (update.docChanged || tokensEffectDispatched) {
              onChangeRef.current(
                update.state.doc.toString(),
                update.state.field(tokensField),
                update.state.selection.main.head,
              );
              return;
            }
            if (update.selectionSet) {
              onCursorChangeRef.current?.(update.state.selection.main.head);
            }
          }),
        ],
      }),
    });

    viewRef.current = view;
    return () => {
      view.destroy();
      viewRef.current = null;
    };
  }, []);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const currentDoc = view.state.doc.toString();
    const currentTokens = view.state.field(tokensField);
    const normalized = sanitizeComposerTokens(value, tokens);
    const docChanged = value !== currentDoc;
    const tokensChanged = !composerTokensEqual(normalized, currentTokens);
    if (!docChanged && !tokensChanged) return;

    suppressEmitRef.current = true;
    try {
      const spec: TransactionSpec = {
        effects: setTokensEffect.of(normalized),
      };
      if (docChanged) {
        const diff = computeMinimalDiff(currentDoc, value);
        spec.changes = diff;
        if (cursorOffsetRef.current === undefined) {
          const prevHead = view.state.selection.main.head;
          const nextHead =
            prevHead > diff.to
              ? Math.min(value.length, prevHead + (diff.insert.length - (diff.to - diff.from)))
              : prevHead >= diff.from
                ? Math.min(value.length, diff.from + diff.insert.length)
                : Math.min(value.length, prevHead);
          spec.selection = EditorSelection.cursor(nextHead);
        }
      }
      view.dispatch(spec);
    } finally {
      suppressEmitRef.current = false;
    }
  }, [value, tokens]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view || !focusKey) return;
    const pos =
      cursorOffsetRef.current !== undefined
        ? Math.max(0, Math.min(cursorOffsetRef.current, view.state.doc.length))
        : view.state.doc.length;
    suppressEmitRef.current = true;
    try {
      view.dispatch({
        selection: EditorSelection.cursor(pos),
        scrollIntoView: true,
      });
      view.focus();
    } finally {
      suppressEmitRef.current = false;
    }
  }, [focusKey]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    view.dispatch({
      effects: setPendingRangeEffect.of(pendingRange ?? null),
    });
  }, [pendingRange]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    view.dispatch({
      effects: compartmentsRef.current.editable.reconfigure([
        EditorState.readOnly.of(disabled),
        EditorView.editable.of(!disabled),
      ]),
    });
  }, [disabled]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    view.dispatch({
      effects: compartmentsRef.current.placeholder.reconfigure(
        placeholderExtension(effectivePlaceholder),
      ),
    });
  }, [effectivePlaceholder]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: 切换界面语言时刷新编辑器无障碍标签。
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    view.dispatch({
      effects: compartmentsRef.current.contentAttrs.reconfigure(
        EditorView.contentAttributes.of({
          "aria-label": t("composer.messageAria"),
          "data-slot": "input-group-control",
          role: "textbox",
          "aria-multiline": "true",
          spellcheck: "false",
        }),
      ),
    });
  }, [locale, t]);

  return (
    <div
      ref={hostRef}
      data-disabled={disabled ? "true" : undefined}
      style={
        {
          // coding 模式也至少留 2px 水平内边距，防止空输入框或换行后行首的光标被裁掉。
          "--composer-px": variant === "coding" ? "2px" : "0.625rem",
          "--composer-min-h": variant === "coding" ? "2rem" : "2.25rem",
        } as React.CSSProperties
      }
      className={cn(
        "group/token-editor w-full min-w-0 bg-transparent text-base leading-5 text-foreground md:text-sm",
        disabled && "cursor-not-allowed opacity-75",
        className,
      )}
    />
  );
}
