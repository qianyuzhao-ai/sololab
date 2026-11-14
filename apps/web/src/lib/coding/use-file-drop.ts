import { type DragEvent, useRef, useState } from "react";

export function useFileDrop(onFilesDrop: ((files: File[]) => void) | undefined, enabled: boolean) {
  const depth = useRef(0);
  const [dragging, setDragging] = useState(false);
  const canDrop = Boolean(onFilesDrop) && enabled;
  const accepts = (event: DragEvent) => onFilesDrop && event.dataTransfer.types.includes("Files");

  return {
    draggingFiles: dragging && canDrop,
    dropHandlers: {
      onDragEnter(event: DragEvent) {
        if (!accepts(event)) return;
        event.preventDefault();
        depth.current += 1;
        if (canDrop) setDragging(true);
      },
      onDragOver(event: DragEvent) {
        if (!accepts(event)) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = canDrop ? "copy" : "none";
      },
      onDragLeave() {
        depth.current = Math.max(0, depth.current - 1);
        if (!depth.current) setDragging(false);
      },
      onDrop(event: DragEvent) {
        if (!accepts(event)) return;
        event.preventDefault();
        event.stopPropagation();
        depth.current = 0;
        setDragging(false);
        const files = Array.from(event.dataTransfer.files);
        if (canDrop && files.length) onFilesDrop?.(files);
      },
    },
  };
}
