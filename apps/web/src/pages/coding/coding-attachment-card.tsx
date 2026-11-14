import type { AttachmentKind } from "@sololab/desktop/api";
import {
  Archive,
  Braces,
  File,
  FileCode2,
  FileImage,
  FileSpreadsheet,
  FileText,
  Folder,
  type LucideIcon,
  Music2,
  Presentation,
  Video,
  X,
} from "lucide-react";
import type { ReactNode } from "react";
import {
  Attachment,
  AttachmentContent,
  AttachmentDescription,
  AttachmentMedia,
  AttachmentTitle,
} from "../../components/ui/attachment.tsx";
import { Button } from "../../components/ui/button.tsx";
import { type AttachmentFormatType, attachmentFormat } from "../../lib/coding/attachment-format.ts";

const styles: Record<AttachmentFormatType, { icon: LucideIcon; color: string }> = {
  pdf: { icon: FileText, color: "text-red-600 dark:text-red-400 bg-red-500/10" },
  document: { icon: FileText, color: "text-blue-600 dark:text-blue-400 bg-blue-500/10" },
  spreadsheet: {
    icon: FileSpreadsheet,
    color: "text-green-600 dark:text-green-400 bg-green-500/10",
  },
  presentation: {
    icon: Presentation,
    color: "text-orange-600 dark:text-orange-400 bg-orange-500/10",
  },
  markdown: { icon: FileCode2, color: "text-sky-600 dark:text-sky-400 bg-sky-500/10" },
  code: { icon: FileCode2, color: "text-violet-600 dark:text-violet-400 bg-violet-500/10" },
  config: { icon: Braces, color: "text-amber-600 dark:text-amber-400 bg-amber-500/10" },
  archive: { icon: Archive, color: "text-amber-600 dark:text-amber-400 bg-amber-500/10" },
  audio: { icon: Music2, color: "text-pink-600 dark:text-pink-400 bg-pink-500/10" },
  video: { icon: Video, color: "text-purple-600 dark:text-purple-400 bg-purple-500/10" },
  image: { icon: FileImage, color: "text-cyan-600 dark:text-cyan-400 bg-cyan-500/10" },
  text: { icon: FileText, color: "text-muted-foreground bg-muted" },
  folder: { icon: Folder, color: "text-muted-foreground bg-muted" },
  file: { icon: File, color: "text-muted-foreground bg-muted" },
};

export function CodingAttachmentCard({
  name,
  path,
  kind,
  preview,
  disabled,
  onRemove,
}: {
  name: string;
  path: string;
  kind: AttachmentKind;
  preview?: ReactNode;
  disabled?: boolean;
  onRemove: () => void;
}) {
  const format = attachmentFormat(name, kind);
  const { icon: Icon, color } = styles[format.type];
  return (
    <div className="relative w-fit max-w-full shrink-0" title={`${format.label} · ${path}`}>
      {preview ??
        (kind === "folder" ? (
          <Attachment size="sm" className="w-52 max-w-full pr-7">
            <AttachmentMedia>
              <Icon />
            </AttachmentMedia>
            <AttachmentContent>
              <AttachmentTitle>{name}</AttachmentTitle>
              <AttachmentDescription>文件夹</AttachmentDescription>
            </AttachmentContent>
          </Attachment>
        ) : (
          <Attachment orientation="vertical" className="w-40! gap-0 overflow-hidden p-0!">
            <AttachmentMedia className={`h-24 w-full! flex-col gap-1 rounded-none ${color}`}>
              <Icon aria-hidden="true" className="size-8!" />
              <span className="max-w-28 truncate text-xs font-medium uppercase">
                {format.extension || format.label}
              </span>
            </AttachmentMedia>
            <AttachmentContent className="w-full border-t px-2.5 py-2">
              <AttachmentTitle>{name}</AttachmentTitle>
              <AttachmentDescription>{format.label}</AttachmentDescription>
            </AttachmentContent>
          </Attachment>
        ))}
      <Button
        variant="secondary"
        size="icon-xs"
        className="absolute right-1 top-1 rounded-full shadow-sm"
        aria-label={`移除 ${name}`}
        disabled={disabled}
        onClick={onRemove}
      >
        <X />
      </Button>
    </div>
  );
}
