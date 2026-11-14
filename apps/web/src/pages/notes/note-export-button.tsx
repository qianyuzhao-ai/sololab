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
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  async function run(format: NoteExportFormat) {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    try {
      await onExport(format);
    } catch (error) {
      toast.error(`导出失败：${error instanceof Error ? error.message : String(error)}`);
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
          aria-label={busy ? "正在导出笔记" : "导出笔记"}
          title={busy ? "正在导出…" : "导出笔记"}
        >
          {busy ? (
            <LoaderCircle aria-hidden="true" className="animate-spin motion-reduce:animate-none" />
          ) : (
            <Download aria-hidden="true" />
          )}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuLabel>导出当前页</DropdownMenuLabel>
        {formats.map(({ value, label }) => (
          <DropdownMenuItem key={value} onSelect={() => void run(value)}>
            {label}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
