import type { GitChangedFile, GitRefEntry } from "@sololab/desktop/api";

export type BranchTreeNode =
  | {
      type: "folder";
      /** 树内唯一路径，用来记折叠状态。 */
      id: string;
      name: string;
      children: BranchTreeNode[];
    }
  | {
      type: "branch";
      id: string;
      name: string;
      refEntry: GitRefEntry;
    };

type MutableBranchFolder = {
  id: string;
  name: string;
  folders: Map<string, MutableBranchFolder>;
  branches: Extract<BranchTreeNode, { type: "branch" }>[];
};

function createMutableBranchFolder(id: string, name: string): MutableBranchFolder {
  return { id, name, folders: new Map(), branches: [] };
}

function finalizeBranchFolder(folder: MutableBranchFolder): BranchTreeNode[] {
  const folderNodes: BranchTreeNode[] = [...folder.folders.values()]
    .sort((a, b) => a.name.localeCompare(b.name, "en", { sensitivity: "base", numeric: true }))
    .map((child) => ({
      type: "folder",
      id: child.id,
      name: child.name,
      children: finalizeBranchFolder(child),
    }));

  const branchNodes = [...folder.branches].sort((a, b) =>
    a.name.localeCompare(b.name, "en", { sensitivity: "base", numeric: true }),
  );

  return [...folderNodes, ...branchNodes];
}

function insertBranchPath(
  root: MutableBranchFolder,
  segments: string[],
  refEntry: GitRefEntry,
  prefixId: string,
) {
  let cursor = root;
  let pathAcc = prefixId;
  for (let i = 0; i < segments.length - 1; i += 1) {
    const seg = segments[i];
    if (!seg) continue;
    pathAcc = `${pathAcc}/${seg}`;
    let next = cursor.folders.get(seg);
    if (!next) {
      next = createMutableBranchFolder(pathAcc, seg);
      cursor.folders.set(seg, next);
    }
    cursor = next;
  }
  const leafName = segments.at(-1) || refEntry.name;
  cursor.branches.push({
    type: "branch",
    id: refEntry.fullRef,
    name: leafName,
    refEntry,
  });
}

/**
 * 把本地分支（按 `/` 分组）或远端分支（先按 remote 如 `origin` 分组，再按 `/` 分组）
 * 转成可折叠的树结构，同级目录排前、分支排后。
 */
export function buildBranchTree(
  refs: readonly GitRefEntry[],
  kind: "local" | "remote",
): BranchTreeNode[] {
  const root = createMutableBranchFolder(kind, kind);

  for (const refEntry of refs) {
    if (kind === "remote") {
      const remoteName = refEntry.remote || refEntry.name.split("/")[0] || "remote";
      const shortName =
        refEntry.shortName ||
        (refEntry.name.startsWith(`${remoteName}/`)
          ? refEntry.name.slice(remoteName.length + 1)
          : refEntry.name);
      let remoteFolder = root.folders.get(remoteName);
      if (!remoteFolder) {
        remoteFolder = createMutableBranchFolder(`remote/${remoteName}`, remoteName);
        root.folders.set(remoteName, remoteFolder);
      }
      const segments = shortName.split("/").filter(Boolean);
      insertBranchPath(
        remoteFolder,
        segments.length > 0 ? segments : [shortName],
        refEntry,
        `remote/${remoteName}`,
      );
    } else {
      const segments = refEntry.name.split("/").filter(Boolean);
      insertBranchPath(root, segments.length > 0 ? segments : [refEntry.name], refEntry, "local");
    }
  }

  return finalizeBranchFolder(root);
}

/** 收集分支树里所有目录的 ID，方便搜索时自动全部展开。 */
export function collectBranchFolderIds(nodes: readonly BranchTreeNode[]): string[] {
  const ids: string[] = [];
  for (const node of nodes) {
    if (node.type === "folder") {
      ids.push(node.id, ...collectBranchFolderIds(node.children));
    }
  }
  return ids;
}

export type ChangedFileTreeNode =
  | {
      type: "dir";
      /** 压缩合并后的相对目录路径，如 `apps/web`。 */
      path: string;
      /** 展示给用户的名称，单个子目录会自动压缩成 `lib/coding` 这样。 */
      name: string;
      /** 该目录下所有后代改动文件总数。 */
      fileCount: number;
      children: ChangedFileTreeNode[];
    }
  | {
      type: "file";
      path: string;
      name: string;
      file: GitChangedFile;
    };

type MutableFileDir = {
  path: string;
  name: string;
  dirs: Map<string, MutableFileDir>;
  files: GitChangedFile[];
};

function createMutableFileDir(path: string, name: string): MutableFileDir {
  return { path, name, dirs: new Map(), files: [] };
}

function finalizeCompressedDir(dir: MutableFileDir): Extract<ChangedFileTreeNode, { type: "dir" }> {
  let current = dir;
  let mergedName = dir.name;

  // 只有一个子目录且本层没有直接文件时，顺手把目录压成一行，少点几次展开箭头。
  while (current.files.length === 0 && current.dirs.size === 1) {
    const onlyChild = [...current.dirs.values()][0];
    if (!onlyChild) break;
    mergedName = `${mergedName}/${onlyChild.name}`;
    current = onlyChild;
  }

  const childDirs = [...current.dirs.values()]
    .sort((a, b) => a.name.localeCompare(b.name, "en", { sensitivity: "base", numeric: true }))
    .map(finalizeCompressedDir);

  const childFiles: Extract<ChangedFileTreeNode, { type: "file" }>[] = [...current.files]
    .sort((a, b) => {
      const aName = a.path.slice(a.path.lastIndexOf("/") + 1);
      const bName = b.path.slice(b.path.lastIndexOf("/") + 1);
      return aName.localeCompare(bName, "en", { sensitivity: "base", numeric: true });
    })
    .map((file) => ({
      type: "file",
      path: file.path,
      name: file.path.slice(file.path.lastIndexOf("/") + 1),
      file,
    }));

  const fileCount =
    childFiles.length + childDirs.reduce((sum, folder) => sum + folder.fileCount, 0);

  return {
    type: "dir",
    path: current.path,
    name: mergedName,
    fileCount,
    children: [...childDirs, ...childFiles],
  };
}

/**
 * 把单次提交改动的文件列表建成带单链压缩的目录树，根目录直属文件直接列在最外层。
 */
export function buildChangedFileTree(files: readonly GitChangedFile[]): ChangedFileTreeNode[] {
  const root = createMutableFileDir("", "");

  for (const file of files) {
    const parts = file.path.split("/").filter(Boolean);
    if (parts.length <= 1) {
      root.files.push(file);
      continue;
    }
    let cursor = root;
    let accPath = "";
    for (let i = 0; i < parts.length - 1; i += 1) {
      const segment = parts[i];
      if (!segment) continue;
      accPath = accPath ? `${accPath}/${segment}` : segment;
      let next = cursor.dirs.get(segment);
      if (!next) {
        next = createMutableFileDir(accPath, segment);
        cursor.dirs.set(segment, next);
      }
      cursor = next;
    }
    cursor.files.push(file);
  }

  const topDirs = [...root.dirs.values()]
    .sort((a, b) => a.name.localeCompare(b.name, "en", { sensitivity: "base", numeric: true }))
    .map(finalizeCompressedDir);

  const rootFiles: Extract<ChangedFileTreeNode, { type: "file" }>[] = [...root.files]
    .sort((a, b) => a.path.localeCompare(b.path, "en", { sensitivity: "base", numeric: true }))
    .map((file) => ({
      type: "file",
      path: file.path,
      name: file.path.slice(file.path.lastIndexOf("/") + 1),
      file,
    }));

  return [...topDirs, ...rootFiles];
}

/** 收集压缩后文件树里所有目录路径，用来控制默认全展开或一键折叠。 */
export function collectDirectoryPaths(nodes: readonly ChangedFileTreeNode[]): string[] {
  const paths: string[] = [];
  for (const node of nodes) {
    if (node.type === "dir") {
      paths.push(node.path, ...collectDirectoryPaths(node.children));
    }
  }
  return paths;
}
