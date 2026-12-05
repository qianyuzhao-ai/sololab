import type { GitBranchEntry, GitBranchesInfo, GitRemoteBranchEntry } from "@sololab/desktop/api";

const MAX_BRANCH_NAME_LENGTH = 255;

/** 返回按钮上要显示的分支名；游离 HEAD 时显示短提交号。 */
export function branchDisplayLabel(info: GitBranchesInfo): string {
  if (info.current) return info.current;
  return info.detachedCommit ?? "HEAD";
}

function hasControlOrForbiddenChars(value: string): boolean {
  if (/[\s~^:?*[\\]/.test(value)) return true;
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code < 0x20 || code === 0x7f) return true;
  }
  return false;
}

/** 前端即时校验新建分支名，返回中文错误提示；合法时返回 undefined。 */
export function validateNewBranchName(
  raw: string,
  existingLocalNames: readonly string[],
): string | undefined {
  const name = raw.trim();
  if (!name) return "请输入分支名称。";
  if (name.length > MAX_BRANCH_NAME_LENGTH) {
    return "分支名称过长，请控制在 255 个字符以内。";
  }
  if (name.startsWith("-")) {
    return "分支名称不能以「-」开头。";
  }
  if (name === "HEAD" || name === "@") {
    return "不能使用保留名称作为分支名。";
  }
  if (name.startsWith("/") || name.endsWith("/")) {
    return "分支名称不能以「/」开头或结尾。";
  }
  if (name.startsWith(".") || name.endsWith(".")) {
    return "分支名称不能以「.」开头或结尾。";
  }
  if (name.includes("//")) {
    return "分支名称不能包含连续的「/」。";
  }
  if (name.includes("..")) {
    return "分支名称不能包含「..」。";
  }
  if (name.includes("@{")) {
    return "分支名称不能包含「@{」。";
  }
  if (hasControlOrForbiddenChars(name)) {
    return "分支名称不能包含空格或 ~ ^ : ? * [ \\ 等特殊字符。";
  }
  for (const segment of name.split("/")) {
    if (!segment || segment.startsWith(".") || segment.endsWith(".lock")) {
      return "分支名称的路径分段不能以「.」开头或以「.lock」结尾。";
    }
  }
  if (existingLocalNames.includes(name)) {
    return `分支「${name}」已存在，请换一个名称。`;
  }
  return undefined;
}

/** 按搜索词过滤本地与远端分支（忽略大小写）。 */
export function filterGitBranches(
  info: GitBranchesInfo,
  query: string,
): { branches: GitBranchEntry[]; remoteBranches: GitRemoteBranchEntry[] } {
  const trimmed = query.trim().toLowerCase();
  if (!trimmed) {
    return {
      branches: info.branches,
      remoteBranches: info.remoteBranches,
    };
  }
  return {
    branches: info.branches.filter((entry) => entry.name.toLowerCase().includes(trimmed)),
    remoteBranches: info.remoteBranches.filter(
      (entry) =>
        entry.ref.toLowerCase().includes(trimmed) || entry.name.toLowerCase().includes(trimmed),
    ),
  };
}

/** 搜索词本身是个合法且不重名的新分支名时，直接用来预填「新建分支」。 */
export function quickCreateBranchName(query: string, info: GitBranchesInfo): string | undefined {
  const candidate = query.trim();
  if (!candidate) return undefined;
  const error = validateNewBranchName(
    candidate,
    info.branches.map((entry) => entry.name),
  );
  return error ? undefined : candidate;
}
