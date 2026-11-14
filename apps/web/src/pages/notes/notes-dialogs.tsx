import type { NoteTreeNode } from "@sololab/desktop/api";
import { useEffect, useState } from "react";
import { Dialog } from "../../components/dialog.tsx";
import { FileTreeRow } from "../../components/file-tree.tsx";
import { TextField } from "../../components/text-field.tsx";
import { Button } from "../../components/ui/button.tsx";

/** 要挪的东西：一篇笔记，或者一个文件夹。 */
export type MoveItem = { kind: "note" | "folder"; path: string };

/** 路径的最后一段：笔记的标题，或者文件夹的名字。 */
export const lastSegment = (path: string) => path.slice(path.lastIndexOf("/") + 1);
/** 在哪个文件夹里。最外层是 ""。 */
export const parentOf = (path: string) =>
  path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "";

/** 这个东西能不能挪到这个文件夹：已经在里面的不用挪；文件夹不能挪进自己或者自己里面。 */
export function canMoveTo(item: MoveItem, folder: string): boolean {
  if (parentOf(item.path) === folder) return false;
  if (item.kind === "folder" && (folder === item.path || folder.startsWith(`${item.path}/`))) {
    return false;
  }
  return true;
}

/** 填一个名字的弹窗：新建文件夹、文件夹改名都用它。出错（重名、名字不能用）时把原因显示在输入框下面。 */
export function NameDialog({
  open,
  title,
  initial,
  submitLabel,
  onSubmit,
  onOpenChange,
}: {
  open: boolean;
  title: string;
  initial: string;
  submitLabel: string;
  onSubmit: (name: string) => Promise<void>;
  onOpenChange: (open: boolean) => void;
}) {
  const [name, setName] = useState(initial);
  const [error, setError] = useState<string>();
  const [saving, setSaving] = useState(false);
  // biome-ignore lint/correctness/useExhaustiveDependencies: 每次打开都从头来。
  useEffect(() => {
    setName(initial);
    setError(undefined);
  }, [open, initial]);
  const submit = async () => {
    const trimmed = name.trim();
    if (!trimmed) return setError("名字不能为空。");
    setSaving(true);
    try {
      await onSubmit(trimmed);
      onOpenChange(false);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setSaving(false);
    }
  };
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      size="s"
      title={title}
      footer={
        <>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            取消
          </Button>
          <Button type="submit" form="notes-name" disabled={saving}>
            {submitLabel}
          </Button>
        </>
      }
    >
      <form
        id="notes-name"
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        <TextField
          label="名字"
          value={name}
          autoFocus
          onChange={(event) => setName(event.target.value)}
          error={error}
        />
      </form>
    </Dialog>
  );
}

/** 「移到…」弹窗：列出能去的文件夹，点一个就挪过去。 */
export function MoveDialog({
  item,
  tree,
  onMove,
  onOpenChange,
}: {
  /** 要挪的东西。不传就是关着。 */
  item?: MoveItem;
  tree: NoteTreeNode[];
  onMove: (item: MoveItem, folder: string) => Promise<void>;
  onOpenChange: (open: boolean) => void;
}) {
  const [error, setError] = useState<string>();
  // biome-ignore lint/correctness/useExhaustiveDependencies: 换一个要挪的东西就清掉上次的报错。
  useEffect(() => setError(undefined), [item?.path]);

  const targets: { path: string; name: string; depth: number }[] = [];
  const walk = (nodes: NoteTreeNode[], depth: number) => {
    for (const node of nodes) {
      if (node.kind !== "folder") continue;
      targets.push({ path: node.path, name: node.name, depth });
      walk(node.children, depth + 1);
    }
  };
  walk(tree, 1);

  const move = async (folder: string) => {
    if (!item) return;
    try {
      await onMove(item, folder);
      onOpenChange(false);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    }
  };

  return (
    <Dialog
      open={Boolean(item)}
      onOpenChange={onOpenChange}
      size="s"
      title={item ? `把「${lastSegment(item.path)}」移到…` : "移到…"}
      footer={
        <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
          取消
        </Button>
      }
    >
      <div className="flex max-h-80 flex-col overflow-auto">
        {item &&
          [{ path: "", name: "最外层", depth: 0 }, ...targets].map((target) => (
            <FileTreeRow
              key={target.path}
              name={target.name}
              path={target.path || "最外层"}
              depth={target.depth}
              isDirectory
              expanded
              disabled={!canMoveTo(item, target.path)}
              className="disabled:opacity-50"
              onClick={() => void move(target.path)}
            />
          ))}
      </div>
      {error && <p className="pt-2 text-sm text-destructive">{error}</p>}
    </Dialog>
  );
}
