import type { NoteExportFormat } from "@sololab/desktop/api";
import { Download, LoaderCircle } from "lucide-react";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "../../components/ui/button.tsx";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "../../components/ui/dropdown-menu.tsx";
import { useT } from "../../lib/i18n/index.ts";

const formats: { value: NoteExportFormat; label: string }[] = [
  { value: "md", label: "Markdown (.md)" },
  { value: "pdf", label: "PDF (.pdf)" },
  { value: "html", label: "HTML (.html)" },
  { value: "docx", label: "Word (.docx)" },
];

export function NoteExportButton({
  onExport,
}: {
  onExport: (format: NoteExportFormat) => Promise<void>;
}) {
  const { t } = useT();
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  async function run(format: NoteExportFormat) {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    try {
      await onExport(format);
    } catch (error) {
      toast.error(
        t("notes.export.error", {
          message: error instanceof Error ? error.message : String(error),
        }),
      );
    } finally {
      running.current = false;
      setBusy(false);
    }
  }
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon-sm"
          disabled={busy}
          aria-label={busy ? t("notes.export.busyAria") : t("notes.export.aria")}
          title={busy ? t("notes.export.busyTitle") : t("notes.export.aria")}
        >
          {busy ? (
            <LoaderCircle aria-hidden="true" className="animate-spin motion-reduce:animate-none" />
          ) : (
            <Download aria-hidden="true" />
          )}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuLabel>{t("notes.export.menuLabel")}</DropdownMenuLabel>
        {formats.map(({ value, label }) => (
          <DropdownMenuItem key={value} onSelect={() => void run(value)}>
            {label}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
