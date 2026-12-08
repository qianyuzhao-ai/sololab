import { defaultProps, parseDefaultProps } from "@blocknote/core";
import { createReactBlockSpec, type ReactCustomBlockRenderProps } from "@blocknote/react";
import { Check, Palette } from "lucide-react";
import { useState } from "react";
import { Button } from "../../components/ui/button.tsx";
import { Popover, PopoverContent, PopoverTrigger } from "../../components/ui/popover.tsx";
import { type MessageKey, useT } from "../../lib/i18n/index.ts";

export type NoteCalloutColor =
  | "default"
  | "gray"
  | "brown"
  | "red"
  | "orange"
  | "yellow"
  | "green"
  | "blue"
  | "purple"
  | "pink";

export const NOTE_CALLOUT_COLORS: readonly { value: NoteCalloutColor; labelKey: MessageKey }[] = [
  { value: "default", labelKey: "notes.callout.color.default" },
  { value: "gray", labelKey: "notes.callout.color.gray" },
  { value: "brown", labelKey: "notes.callout.color.brown" },
  { value: "red", labelKey: "notes.callout.color.red" },
  { value: "orange", labelKey: "notes.callout.color.orange" },
  { value: "yellow", labelKey: "notes.callout.color.yellow" },
  { value: "green", labelKey: "notes.callout.color.green" },
  { value: "blue", labelKey: "notes.callout.color.blue" },
  { value: "purple", labelKey: "notes.callout.color.purple" },
  { value: "pink", labelKey: "notes.callout.color.pink" },
];

const calloutBlockConfig = {
  type: "callout" as const,
  propSchema: {
    backgroundColor: defaultProps.backgroundColor,
    textColor: defaultProps.textColor,
  },
  content: "inline" as const,
};

function NoteCalloutBlock({
  block,
  editor,
  contentRef,
}: ReactCustomBlockRenderProps<typeof calloutBlockConfig>) {
  const { t } = useT();
  const [open, setOpen] = useState(false);
  const currentColor = block.props.backgroundColor || "default";

  return (
    <div className="note-callout" data-color-open={open ? "true" : undefined}>
      <p className="note-callout-body" ref={contentRef} />
      {editor.isEditable && (
        <div className="note-callout-actions" contentEditable={false}>
          <Popover open={open} onOpenChange={setOpen}>
            <PopoverTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                className="note-callout-color-trigger size-6 rounded-md text-muted-foreground/80 hover:bg-background/40 hover:text-foreground"
                aria-label={t("notes.callout.triggerAria")}
                title={t("notes.callout.triggerTitle")}
                onMouseDown={(event) => event.preventDefault()}
              >
                <Palette aria-hidden="true" className="size-3.5" />
              </Button>
            </PopoverTrigger>
            <PopoverContent
              align="end"
              sideOffset={6}
              className="w-auto gap-1.5 p-2"
              onOpenAutoFocus={(event) => event.preventDefault()}
            >
              <div className="px-0.5 text-xs font-medium text-muted-foreground">
                {t("notes.callout.heading")}
              </div>
              <div className="grid grid-cols-5 gap-1.5">
                {NOTE_CALLOUT_COLORS.map((color) => {
                  const selected = currentColor === color.value;
                  const label = t(color.labelKey);
                  return (
                    <button
                      key={color.value}
                      type="button"
                      aria-pressed={selected}
                      aria-label={t("notes.callout.colorAria", { color: label })}
                      title={label}
                      style={{ backgroundColor: `var(--note-highlight-${color.value})` }}
                      className={
                        selected
                          ? "flex size-6 items-center justify-center rounded-full border border-foreground/30 ring-2 ring-primary ring-offset-1 ring-offset-popover transition-transform hover:scale-105 focus-visible:outline-none"
                          : "flex size-6 items-center justify-center rounded-full border border-foreground/15 transition-transform hover:scale-105 hover:border-foreground/35 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                      }
                      onMouseDown={(event) => event.preventDefault()}
                      onClick={() => {
                        editor.updateBlock(block, {
                          props: { backgroundColor: color.value },
                        });
                      }}
                    >
                      {selected && (
                        <Check aria-hidden="true" className="size-3.5 text-foreground/85" />
                      )}
                    </button>
                  );
                })}
              </div>
            </PopoverContent>
          </Popover>
        </div>
      )}
    </div>
  );
}

/**
 * 类似 Notion 的高亮块：
 * - 回车自动在块内新建子段落（视觉上与首段左对齐），空子段再按回车退出高亮块；
 * - 复用 BlockNote 标准 backgroundColor / textColor，同时支持块右上角和拖拽菜单换色。
 */
export const noteCalloutBlock = createReactBlockSpec(calloutBlockConfig, {
  experimental_keyboard: {
    enter: "into-children",
    emptyEnterResets: true,
    emptyChildEnter: "outdent",
    splitKeepsType: false,
    splitKeepsChildren: true,
  },
  meta: {
    isolating: false,
    dropsIntoChildren: () => true,
  },
  parse(element) {
    if (element.tagName === "ASIDE" || element.hasAttribute("data-callout")) {
      const { backgroundColor, textColor } = parseDefaultProps(element);
      return { backgroundColor, textColor };
    }
    return undefined;
  },
  render: NoteCalloutBlock,
  toExternalHTML: ({ block, contentRef }) => (
    <aside
      data-callout=""
      data-background-color={
        block.props.backgroundColor === "default" ? undefined : block.props.backgroundColor
      }
      data-text-color={block.props.textColor === "default" ? undefined : block.props.textColor}
    >
      <p ref={contentRef} />
    </aside>
  ),
})();
