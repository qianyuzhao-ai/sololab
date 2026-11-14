import { FileText } from "lucide-react";
import { cn } from "../../lib/utils.ts";

/** 页面各处共用同一个回退：没设置或已移除时显示文件图标。 */
export function PageIcon({ icon, className }: { icon?: string | null; className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "inline-flex size-4 shrink-0 items-center justify-center text-base leading-none",
        className,
      )}
    >
      {icon || <FileText className="size-full text-muted-foreground" />}
    </span>
  );
}
