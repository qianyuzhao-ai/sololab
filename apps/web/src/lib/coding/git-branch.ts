import type { GitBranchEntry, GitBranchesInfo, GitRemoteBranchEntry } from "@sololab/desktop/api";
import { t } from "../i18n/index.ts";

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

/** 前端即时校验新建分支名，返回错误提示；合法时返回 undefined。 */
export function validateNewBranchName(
  raw: string,
  existingLocalNames: readonly string[],
): string | undefined {
  const name = raw.trim();
  if (!name) return t("git.branch.validate.empty");
  if (name.length > MAX_BRANCH_NAME_LENGTH) {
    return t("git.branch.validate.tooLong");
  }
  if (name.startsWith("-")) {
    return t("git.branch.validate.leadingDash");
  }
  if (name === "HEAD" || name === "@") {
    return t("git.branch.validate.reserved");
  }
  if (name.startsWith("/") || name.endsWith("/")) {
    return t("git.branch.validate.edgeSlash");
  }
  if (name.startsWith(".") || name.endsWith(".")) {
    return t("git.branch.validate.edgeDot");
  }
  if (name.includes("//")) {
    return t("git.branch.validate.doubleSlash");
  }
  if (name.includes("..")) {
    return t("git.branch.validate.doubleDot");
  }
  if (name.includes("@{")) {
    return t("git.branch.validate.atBrace");
  }
  if (hasControlOrForbiddenChars(name)) {
    return t("git.branch.validate.forbiddenChars");
  }
  for (const segment of name.split("/")) {
    if (!segment || segment.startsWith(".") || segment.endsWith(".lock")) {
      return t("git.branch.validate.badSegment");
    }
  }
  if (existingLocalNames.includes(name)) {
    return t("git.branch.validate.exists", { name });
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
