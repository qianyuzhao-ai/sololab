import { isPageIcon } from "@sololab/desktop/api";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "../../components/ui/button.tsx";
import { Popover, PopoverContent, PopoverTrigger } from "../../components/ui/popover.tsx";
import { type MessageKey, useT } from "../../lib/i18n/index.ts";
import { desktop, isDesktop } from "../../lib/platform.ts";
import { cn } from "../../lib/utils.ts";
import { PageIcon } from "./page-icon.tsx";

const commonIcons: readonly (readonly [string, MessageKey])[] = [
  ["📝", "notes.icon.item.note"],
  ["📚", "notes.icon.item.book"],
  ["📌", "notes.icon.item.pin"],
  ["📁", "notes.icon.item.folder"],
  ["💡", "notes.icon.item.idea"],
  ["🎯", "notes.icon.item.target"],
  ["✅", "notes.icon.item.done"],
  ["📅", "notes.icon.item.calendar"],
  ["📊", "notes.icon.item.stats"],
  ["🔍", "notes.icon.item.search"],
  ["💻", "notes.icon.item.computer"],
  ["🛠️", "notes.icon.item.tools"],
  ["🧠", "notes.icon.item.thinking"],
  ["🤖", "notes.icon.item.robot"],
  ["🎨", "notes.icon.item.design"],
  ["📷", "notes.icon.item.photo"],
  ["🎬", "notes.icon.item.video"],
  ["🎵", "notes.icon.item.music"],
  ["🌱", "notes.icon.item.growth"],
  ["🏠", "notes.icon.item.home"],
  ["✈️", "notes.icon.item.travel"],
  ["☕", "notes.icon.item.coffee"],
  ["⭐", "notes.icon.item.star"],
  ["❤️", "notes.icon.item.like"],
];

export function PageIconPicker({
  icon,
  onChange,
  hideAddUntilHover = false,
}: {
  icon?: string | null;
  onChange: (icon: string | null) => Promise<void>;
  /** 由外层 group/note-title 的标题与留白区域控制添加入口。 */
  hideAddUntilHover?: boolean;
}) {
  const { t } = useT();
  const [open, setOpen] = useState(false);
  const openNow = useRef(open);
  openNow.current = open;
  const [custom, setCustom] = useState("");
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  const composing = useRef(false);
  const input = useRef<HTMLInputElement>(null);
  const firstIcon = useRef<HTMLButtonElement>(null);
  const nativeButton = useRef<HTMLButtonElement>(null);
  async function openPanel() {
    if (running.current) return;
    composing.current = false;
    setCustom("");
    input.current?.focus();
    input.current?.select();
    if (!isDesktop) return;
    try {
      await desktop().app.showEmojiPanel();
    } catch (error) {
      nativeButton.current?.focus();
      toast.error(
        t("notes.icon.panelError", {
          message: error instanceof Error ? error.message : String(error),
        }),
      );
    }
  }
  async function choose(next: string | null) {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    try {
      await onChange(next);
      setOpen(false);
      setCustom("");
    } catch (error) {
      toast.error(
        t("notes.icon.saveError", {
          message: error instanceof Error ? error.message : String(error),
        }),
      );
    } finally {
      running.current = false;
      setBusy(false);
    }
  }
  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        if (!busy) {
          composing.current = false;
          setOpen(next);
          setCustom("");
        }
      }}
    >
      <PopoverTrigger asChild>
        {icon ? (
          <Button
            type="button"
            variant="ghost"
            className="size-18 p-2"
            disabled={busy}
            aria-label={t("notes.icon.changeAria")}
            title={t("notes.icon.changeTitle")}
          >
            <PageIcon icon={icon} className="size-14 text-5xl" />
          </Button>
        ) : (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={busy}
            className={cn(
              "text-muted-foreground",
              hideAddUntilHover &&
                "opacity-0 group-hover/note-title:opacity-100 focus-visible:opacity-100 data-[state=open]:opacity-100",
            )}
            aria-label={t("notes.icon.addAria")}
          >
            <PageIcon /> {t("notes.icon.add")}
          </Button>
        )}
      </PopoverTrigger>
      <PopoverContent
        align="start"
        className="w-72 p-3"
        aria-label={t("notes.icon.pickerAria")}
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          firstIcon.current?.focus();
        }}
        onFocusOutside={(event) => event.preventDefault()}
        onCloseAutoFocus={(event) => {
          // 快速关闭再打开时，上一次关闭的延迟焦点恢复不能抢走新的输入焦点。
          if (openNow.current) event.preventDefault();
        }}
      >
        <div className="mb-2 flex items-center justify-between">
          <span className="text-sm font-medium">{t("notes.icon.title")}</span>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={busy || !icon}
            onClick={() => void choose(null)}
          >
            {t("notes.icon.remove")}
          </Button>
        </div>
        <fieldset aria-label={t("notes.icon.commonLegend")} className="grid grid-cols-6 gap-1">
          <legend className="mb-2 text-xs text-muted-foreground">
            {t("notes.icon.commonLegend")}
          </legend>
          {commonIcons.map(([emoji, labelKey], index) => {
            const label = t(labelKey);
            return (
              <Button
                key={emoji}
                ref={index === 0 ? firstIcon : undefined}
                type="button"
                variant="ghost"
                size="icon"
                disabled={busy}
                aria-label={label}
                aria-pressed={icon === emoji}
                title={label}
                className={icon === emoji ? "bg-accent" : undefined}
                onClick={() => void choose(emoji)}
              >
                <PageIcon icon={emoji} className="size-6 text-2xl" />
              </Button>
            );
          })}
        </fieldset>
        {/* 系统面板通过当前输入焦点插入字符；只在主动打开系统面板时聚焦。 */}
        <input
          ref={input}
          className="sr-only"
          tabIndex={-1}
          aria-label={t("notes.icon.emojiInputAria")}
          value={custom}
          readOnly={busy}
          autoComplete="off"
          maxLength={64}
          onChange={(event) => {
            const value = event.target.value;
            setCustom(value);
            if (
              !composing.current &&
              !(event.nativeEvent as InputEvent).isComposing &&
              isPageIcon(value)
            )
              void choose(value);
          }}
          onCompositionStart={() => {
            composing.current = true;
          }}
          onCompositionEnd={(event) => {
            composing.current = false;
            const value = event.currentTarget.value;
            setCustom(value);
            if (isPageIcon(value)) void choose(value);
          }}
        />
        {isDesktop && (
          <Button
            ref={nativeButton}
            type="button"
            variant="ghost"
            size="sm"
            disabled={busy}
            onClick={() => void openPanel()}
          >
            {t("notes.icon.openSystemPanel")}
          </Button>
        )}
      </PopoverContent>
    </Popover>
  );
}
