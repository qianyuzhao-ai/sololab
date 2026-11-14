import type { NoteTreeNode } from "@sololab/desktop/api";
import { FileText, Folder } from "lucide-react";
import { Fragment } from "react";
import { ScrollShadow } from "../../components/scroll-shadow.tsx";
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "../../components/ui/breadcrumb.tsx";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "../../components/ui/dropdown-menu.tsx";

function FolderItems({
  nodes,
  onSelect,
}: {
  nodes: NoteTreeNode[];
  onSelect: (path: string) => void;
}) {
  if (!nodes.length) return <DropdownMenuItem disabled>文件夹为空</DropdownMenuItem>;
  return nodes.map((node) =>
    node.kind === "note" ? (
      <DropdownMenuItem key={node.path} onSelect={() => onSelect(node.path)}>
        <FileText aria-hidden="true" />
        <span className="truncate">{node.title}</span>
      </DropdownMenuItem>
    ) : (
      <DropdownMenuSub key={node.path}>
        <DropdownMenuSubTrigger>
          <Folder aria-hidden="true" />
          <span className="truncate">{node.name}</span>
        </DropdownMenuSubTrigger>
        <DropdownMenuSubContent>
          <ScrollShadow className="max-h-72 max-w-80 [--scroll-shadow-color:var(--popover)]">
            <FolderItems nodes={node.children} onSelect={onSelect} />
          </ScrollShadow>
        </DropdownMenuSubContent>
      </DropdownMenuSub>
    ),
  );
}

export function NoteBreadcrumbs({
  vaultName,
  path,
  tree,
  onSelect,
}: {
  vaultName: string;
  path: string;
  tree: NoteTreeNode[];
  onSelect: (path: string) => void;
}) {
  const segments = path.split("/");
  let nodes = tree;
  const parents = [{ name: vaultName, path: "", nodes }];
  for (const [index, name] of segments.slice(0, -1).entries()) {
    const folder = nodes.find((node) => node.kind === "folder" && node.name === name);
    nodes = folder?.kind === "folder" ? folder.children : [];
    parents.push({ name, path: segments.slice(0, index + 1).join("/"), nodes });
  }
  return (
    <Breadcrumb aria-label="笔记路径" className="min-w-0 flex-1" title={`${vaultName}/${path}`}>
      <BreadcrumbList className="flex-nowrap gap-1 overflow-hidden">
        {parents.map((parent) => (
          <Fragment key={parent.path}>
            <BreadcrumbItem className="min-w-0 shrink">
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <BreadcrumbLink asChild>
                    <button
                      type="button"
                      className="truncate rounded-sm px-1 py-1 focus-visible:outline-2 focus-visible:outline-ring"
                      title={parent.name}
                    >
                      {parent.name}
                    </button>
                  </BreadcrumbLink>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start">
                  <ScrollShadow className="max-h-72 max-w-80 [--scroll-shadow-color:var(--popover)]">
                    <FolderItems nodes={parent.nodes} onSelect={onSelect} />
                  </ScrollShadow>
                </DropdownMenuContent>
              </DropdownMenu>
            </BreadcrumbItem>
            <BreadcrumbSeparator className="shrink-0">/</BreadcrumbSeparator>
          </Fragment>
        ))}
        <BreadcrumbItem className="min-w-12 flex-1">
          <BreadcrumbPage className="truncate" title={segments.at(-1)}>
            {segments.at(-1)}
          </BreadcrumbPage>
        </BreadcrumbItem>
      </BreadcrumbList>
    </Breadcrumb>
  );
}
