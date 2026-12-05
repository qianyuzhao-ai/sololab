/**
 * 主进程 Skill 管理中心：
 * - 直接扫描并读写 `~/.agents/skills/`（全局）与 `<projectPath>/.agents/skills/`（项目级），
 *   与支持 Agent Skills 规范的其他命令行工具互通；
 * - 启停开关独立持久化在 SoloLab 数据目录 `skills-config.json`，不修改共享目录里的原始文件；
 * - 支持查看详情、新建 `SKILL.md`、从本地文件夹导入与删除（软链接仅取消链接，不动原目录）。
 */
import { randomUUID } from "node:crypto";
import type { Stats } from "node:fs";
import {
  copyFile,
  lstat,
  mkdir,
  readdir,
  readFile,
  realpath,
  rename,
  rm,
  stat,
  unlink,
  writeFile,
} from "node:fs/promises";
import { homedir } from "node:os";
import { basename, dirname, extname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { z } from "zod";
import {
  buildSkillMarkdown,
  formatSkillsPrompt,
  isValidSkillSlug,
  normalizeSkillSlug,
  parseSkillMarkdown,
  type SkillDetail,
  type SkillEntry,
  type SkillEvent,
  type SkillExtraFile,
  type SkillImportInspectResult,
  type SkillScope,
  type SkillsSnapshot,
} from "../shared/skills.ts";

export type SkillManagerOptions = {
  configFile: string;
  /** 可选：覆盖全局 Skill 目录（默认 `~/.agents/skills`，主要便于测试）。 */
  globalDir?: string;
};

const MAX_SKILL_FILE_BYTES = 512 * 1024;
const MAX_EXTRA_FILES = 200;
const MAX_WALK_DEPTH = 6;
const MAX_IMPORT_FILES = 500;
const MAX_IMPORT_TOTAL_BYTES = 50 * 1024 * 1024;
const MAX_DESCRIPTION_CHARS = 500;
const MAX_BODY_CHARS = 200_000;
const IGNORED_ENTRY_NAMES = new Set([".git", "node_modules", ".DS_Store"]);

const storedConfigSchema = z.object({
  version: z.literal(1).optional(),
  disabledIds: z.array(z.string()).optional(),
});

const createInputSchema = z.object({
  scope: z.enum(["global", "project"]),
  projectPath: z.string().optional(),
  slug: z.string(),
  name: z.string().optional(),
  description: z.string(),
  body: z.string(),
});

const importInputSchema = z.object({
  sourcePath: z.string(),
  scope: z.enum(["global", "project"]),
  projectPath: z.string().optional(),
  slug: z.string().optional(),
  overwrite: z.boolean().optional(),
});

type PersistedSkillsConfig = {
  version: 1;
  disabledIds: string[];
};

type ParsedSkillId =
  | {
      scope: "global";
      dirName: string;
      skillsRoot: string;
      dirPath: string;
    }
  | {
      scope: "project";
      projectPath: string;
      dirName: string;
      skillsRoot: string;
      dirPath: string;
    };

function defaultConfig(): PersistedSkillsConfig {
  return { version: 1, disabledIds: [] };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function getErrorCode(error: unknown): string | undefined {
  return isRecord(error) && typeof error.code === "string" ? error.code : undefined;
}

function isWithinPath(candidatePath: string, rootPath: string): boolean {
  const rel = relative(rootPath, candidatePath);
  return rel === "" || (!rel.startsWith("..") && !isAbsolute(rel));
}

function validateDirName(dirName: string): void {
  if (
    !dirName ||
    dirName === "." ||
    dirName === ".." ||
    dirName.includes("/") ||
    dirName.includes("\\") ||
    dirName.includes("\0")
  ) {
    throw new Error("无效的 Skill ID");
  }
}

export function buildSkillId(scope: SkillScope, dirName: string, projectPath?: string): string {
  if (scope === "global") {
    return `global:${encodeURIComponent(dirName)}`;
  }
  if (!projectPath) {
    throw new Error("项目级 Skill 必须提供 projectPath");
  }
  return `project:${encodeURIComponent(resolve(projectPath))}:${encodeURIComponent(dirName)}`;
}

async function safeLstat(targetPath: string): Promise<Stats | null> {
  try {
    return await lstat(targetPath);
  } catch {
    return null;
  }
}

async function safeStat(targetPath: string): Promise<Stats | null> {
  try {
    return await stat(targetPath);
  } catch {
    return null;
  }
}

async function findSkillFile(dirPath: string): Promise<{ path: string; stat: Stats } | null> {
  for (const filename of ["SKILL.md", "skill.md"]) {
    const candidate = join(dirPath, filename);
    const candidateStat = await safeStat(candidate);
    if (candidateStat?.isFile()) {
      return { path: candidate, stat: candidateStat };
    }
  }
  return null;
}

async function collectExtraFiles(dirPath: string): Promise<{
  files: SkillExtraFile[];
  truncated: boolean;
}> {
  const files: SkillExtraFile[] = [];
  let truncated = false;
  const visitedRealDirs = new Set<string>();
  const realRoot = await realpath(dirPath).catch(() => resolve(dirPath));
  visitedRealDirs.add(realRoot);

  async function walk(currentDir: string, prefix: string, depth: number): Promise<void> {
    if (truncated) return;
    if (depth > MAX_WALK_DEPTH) {
      truncated = true;
      return;
    }
    const entries = await readdir(currentDir, { withFileTypes: true }).catch(() => []);
    entries.sort((a, b) => a.name.localeCompare(b.name));

    for (const entry of entries) {
      if (truncated) return;
      if (IGNORED_ENTRY_NAMES.has(entry.name)) continue;
      if (depth === 0 && entry.name.toLowerCase() === "skill.md") continue;

      const fullPath = join(currentDir, entry.name);
      const relPath = prefix ? `${prefix}/${entry.name}` : entry.name;
      const targetStat = entry.isSymbolicLink()
        ? await safeStat(fullPath)
        : await safeLstat(fullPath);
      if (!targetStat) continue;

      if (targetStat.isDirectory()) {
        if (entry.isSymbolicLink()) {
          const realSubdir = await realpath(fullPath).catch(() => "");
          if (!realSubdir || visitedRealDirs.has(realSubdir)) continue;
          visitedRealDirs.add(realSubdir);
        }
        await walk(fullPath, relPath, depth + 1);
      } else if (targetStat.isFile()) {
        if (files.length >= MAX_EXTRA_FILES) {
          truncated = true;
          return;
        }
        files.push({ relativePath: relPath, size: targetStat.size });
      }
    }
  }

  await walk(dirPath, "", 0);
  files.sort((a, b) => a.relativePath.localeCompare(b.relativePath));
  return { files, truncated };
}

async function copyDirectorySafely(
  sourceDir: string,
  realSourceRoot: string,
  destDir: string,
  state: { files: number; bytes: number },
  visitedRealDirs: Set<string>,
): Promise<void> {
  await mkdir(destDir, { recursive: true });
  const entries = await readdir(sourceDir, { withFileTypes: true });
  for (const entry of entries) {
    if (IGNORED_ENTRY_NAMES.has(entry.name)) continue;
    const srcEntry = join(sourceDir, entry.name);
    const destEntry = join(destDir, entry.name);

    let entryRealPath = srcEntry;
    let entryStat: Stats;
    if (entry.isSymbolicLink()) {
      const resolvedReal = await realpath(srcEntry).catch(() => null);
      if (!resolvedReal) continue; // 跳过失效的符号链接。
      if (!isWithinPath(resolvedReal, realSourceRoot)) {
        throw new Error(`导入目录包含指向外部的符号链接：${entry.name}`);
      }
      entryRealPath = resolvedReal;
      const targetStat = await safeStat(srcEntry);
      if (!targetStat) continue;
      entryStat = targetStat;
    } else {
      const currentStat = await safeLstat(srcEntry);
      if (!currentStat) continue;
      entryStat = currentStat;
    }

    if (entryStat.isDirectory()) {
      const dirKey = entry.isSymbolicLink()
        ? entryRealPath
        : await realpath(srcEntry).catch(() => resolve(srcEntry));
      if (visitedRealDirs.has(dirKey)) continue;
      visitedRealDirs.add(dirKey);
      await copyDirectorySafely(srcEntry, realSourceRoot, destEntry, state, visitedRealDirs);
    } else if (entryStat.isFile()) {
      state.files += 1;
      if (state.files > MAX_IMPORT_FILES) {
        throw new Error(`导入目录文件数超过上限（最多 ${MAX_IMPORT_FILES} 个文件）`);
      }
      state.bytes += entryStat.size;
      if (state.bytes > MAX_IMPORT_TOTAL_BYTES) {
        throw new Error("导入目录总大小超过 50 MB 上限");
      }
      await copyFile(srcEntry, destEntry);
    }
  }
}

export class SkillManager {
  readonly #configFile: string;
  readonly #globalDir: string;
  readonly #listeners = new Set<(event: SkillEvent) => void>();
  #writes: Promise<void> = Promise.resolve();

  constructor(options: SkillManagerOptions) {
    this.#configFile = resolve(options.configFile);
    this.#globalDir = options.globalDir
      ? resolve(options.globalDir)
      : join(homedir(), ".agents", "skills");
  }

  get globalDir(): string {
    return this.#globalDir;
  }

  subscribe(listener: (event: SkillEvent) => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  /** 扫描全局与当前项目 `.agents/skills/` 目录，返回汇总快照（不主动创建目录）。 */
  async snapshot(projectPath?: string): Promise<SkillsSnapshot> {
    const config = await this.#readConfig();
    const disabledSet = new Set(config.disabledIds);

    const globalStat = await safeStat(this.#globalDir);
    const globalDirExists = Boolean(globalStat?.isDirectory());
    const globalEntries = globalDirExists
      ? await this.#scanRoot(this.#globalDir, "global", undefined, disabledSet)
      : [];

    const trimmedProject = projectPath?.trim();
    const normalizedProject =
      trimmedProject && isAbsolute(trimmedProject) ? resolve(trimmedProject) : undefined;
    const projectDir = normalizedProject ? join(normalizedProject, ".agents", "skills") : undefined;
    const projectStat = projectDir ? await safeStat(projectDir) : null;
    const projectDirExists = Boolean(projectStat?.isDirectory());
    const projectEntries =
      projectDir && projectDirExists && normalizedProject
        ? await this.#scanRoot(projectDir, "project", normalizedProject, disabledSet)
        : [];

    projectEntries.sort((a, b) => a.name.localeCompare(b.name, "zh-CN"));
    globalEntries.sort((a, b) => a.name.localeCompare(b.name, "zh-CN"));

    const enabledProjectNames = new Set(
      projectEntries
        .filter((entry) => entry.enabled)
        .map((entry) => entry.name.trim().toLowerCase()),
    );
    const annotatedGlobal = globalEntries.map((entry) =>
      enabledProjectNames.has(entry.name.trim().toLowerCase())
        ? { ...entry, shadowedByProject: true }
        : entry,
    );

    return {
      globalDir: this.#globalDir,
      globalDirExists,
      ...(normalizedProject ? { projectPath: normalizedProject } : {}),
      ...(projectDir ? { projectDir } : {}),
      projectDirExists,
      skills: [...projectEntries, ...annotatedGlobal],
    };
  }

  /** 返回当前对话生效的已启用 Skill（同名时项目级覆盖全局级）。 */
  async getEffectiveSkills(cwd?: string): Promise<SkillEntry[]> {
    const snap = await this.snapshot(cwd);
    const seen = new Set<string>();
    const result: SkillEntry[] = [];
    for (const skill of snap.skills) {
      if (!skill.enabled || skill.shadowedByProject) continue;
      const key = skill.name.trim().toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      result.push(skill);
    }
    return result;
  }

  /** 生成注入 ACP 会话的渐进式 Skill 索引文本。 */
  async promptContext(cwd?: string): Promise<string> {
    const effective = await this.getEffectiveSkills(cwd);
    return formatSkillsPrompt(effective);
  }

  /** 读取单个 Skill 的完整 `SKILL.md` 内容与附属文件清单。 */
  async read(id: string): Promise<SkillDetail> {
    const parsedId = this.#parseSkillId(id);
    const entryLstat = await safeLstat(parsedId.dirPath);
    if (!entryLstat) {
      throw new Error("未找到对应的 Skill 目录");
    }
    const dirStat = await safeStat(parsedId.dirPath);
    if (!dirStat?.isDirectory()) {
      throw new Error("Skill 目录不存在或符号链接已失效");
    }

    const found = await findSkillFile(parsedId.dirPath);
    if (!found) {
      throw new Error("Skill 目录中缺少 SKILL.md");
    }
    if (found.stat.size > MAX_SKILL_FILE_BYTES) {
      throw new Error("SKILL.md 文件过大（超过 512 KB）");
    }

    const rawContent = await readFile(found.path, "utf8");
    const parsedMd = parseSkillMarkdown(rawContent, parsedId.dirName);
    const { files: extraFiles, truncated: extraFilesTruncated } = await collectExtraFiles(
      parsedId.dirPath,
    );
    const config = await this.#readConfig();

    return {
      id,
      dirName: parsedId.dirName,
      name: parsedMd.name,
      description: parsedMd.description,
      scope: parsedId.scope,
      ...(parsedId.scope === "project" ? { projectPath: parsedId.projectPath } : {}),
      dirPath: parsedId.dirPath,
      skillFilePath: found.path,
      isSymlink: entryLstat.isSymbolicLink(),
      enabled: !config.disabledIds.includes(id),
      extraFileCount: extraFiles.length,
      updatedAt: new Date(found.stat.mtimeMs).toISOString(),
      rawContent,
      body: parsedMd.body,
      frontmatter: parsedMd.frontmatter,
      extraFiles,
      extraFilesTruncated,
    };
  }

  /** 切换单个 Skill 在 SoloLab 中的启用状态（仅写本地配置，不修改 `.agents/skills/`）。 */
  async setEnabled(id: string, enabled: boolean, projectPath?: string): Promise<SkillsSnapshot> {
    this.#parseSkillId(id);
    await this.#mutateConfig((config) => {
      const next = config.disabledIds.filter((item) => item !== id);
      if (!enabled) next.push(id);
      config.disabledIds = next;
    });
    this.#emitChanged();
    return this.snapshot(projectPath);
  }

  /** 在全局或项目 `.agents/skills/` 中新建一份标准 `SKILL.md`。 */
  async create(rawInput: unknown): Promise<SkillEntry> {
    const parsed = createInputSchema.safeParse(rawInput);
    if (!parsed.success) {
      throw new Error("新建 Skill 参数不合法");
    }
    const input = parsed.data;
    const slug = input.slug.trim();
    if (!isValidSkillSlug(slug)) {
      throw new Error("Skill 目录名只能包含小写字母、数字、连字符或下划线，且须以字母或数字开头");
    }
    const description = input.description.trim();
    if (!description) {
      throw new Error("请填写 Skill 简介（用于触发判断）");
    }
    if (description.length > MAX_DESCRIPTION_CHARS) {
      throw new Error(`Skill 简介不能超过 ${MAX_DESCRIPTION_CHARS} 个字符`);
    }
    const body = input.body.trim();
    if (!body) {
      throw new Error("请填写 Skill 指令正文");
    }
    if (body.length > MAX_BODY_CHARS) {
      throw new Error("Skill 指令正文过长");
    }

    const { skillsRoot, projectPath } = await this.#resolveTargetRoot(
      input.scope,
      input.projectPath,
    );
    await mkdir(skillsRoot, { recursive: true });

    const dirPath = join(skillsRoot, slug);
    try {
      await mkdir(dirPath, { recursive: false });
    } catch (error) {
      if (getErrorCode(error) === "EEXIST") {
        throw new Error(`已存在同名 Skill 目录「${slug}」`);
      }
      throw error;
    }

    const displayName = input.name?.trim() || slug;
    const markdown = buildSkillMarkdown({ name: displayName, description, body });
    const skillFilePath = join(dirPath, "SKILL.md");
    try {
      await writeFile(skillFilePath, markdown, { encoding: "utf8" });
    } catch (error) {
      await rm(dirPath, { recursive: true, force: true }).catch(() => {});
      throw error;
    }

    const id = buildSkillId(input.scope, slug, projectPath);
    await this.#removeDisabledId(id);

    const entry = await this.#readSingleSkillDir(
      dirPath,
      slug,
      input.scope,
      projectPath,
      new Set(),
    );
    if (!entry) {
      throw new Error("新建后无法读取 Skill 文件");
    }
    this.#emitChanged();
    return entry;
  }

  /** 校验本地文件夹或 `.md` 文件是否符合导入规范，并给出推荐目录名与预览摘要。 */
  async inspectImportSource(sourcePath: string): Promise<SkillImportInspectResult> {
    if (typeof sourcePath !== "string" || !sourcePath.trim()) {
      return { valid: false, error: "请选择要导入的本地路径" };
    }
    const trimmed = sourcePath.trim();
    if (!isAbsolute(trimmed)) {
      return { valid: false, error: "导入路径必须是绝对路径" };
    }
    const resolvedSource = resolve(trimmed);
    const sourceStat = await safeStat(resolvedSource);
    if (!sourceStat) {
      return { valid: false, error: "选择的路径不存在或无法访问" };
    }

    if (sourceStat.isDirectory()) {
      const found = await findSkillFile(resolvedSource);
      if (!found) {
        return { valid: false, error: "所选文件夹内未找到 SKILL.md" };
      }
      if (found.stat.size > MAX_SKILL_FILE_BYTES) {
        return { valid: false, error: "SKILL.md 文件过大（超过 512 KB）" };
      }
      try {
        const raw = await readFile(found.path, "utf8");
        const dirBase = basename(resolvedSource);
        const parsedMd = parseSkillMarkdown(raw, dirBase);
        const { files: extraFiles } = await collectExtraFiles(resolvedSource);
        const suggestedSlug =
          normalizeSkillSlug(parsedMd.name) || normalizeSkillSlug(dirBase) || "imported-skill";
        return {
          valid: true,
          sourceKind: "directory",
          suggestedSlug,
          name: parsedMd.name,
          description: parsedMd.description,
          extraFileCount: extraFiles.length,
        };
      } catch (error) {
        return {
          valid: false,
          error: error instanceof Error ? error.message : "读取 SKILL.md 失败",
        };
      }
    }

    if (sourceStat.isFile()) {
      if (extname(resolvedSource).toLowerCase() !== ".md") {
        return { valid: false, error: "仅支持导入包含 SKILL.md 的文件夹或 .md 文件" };
      }
      if (sourceStat.size > MAX_SKILL_FILE_BYTES) {
        return { valid: false, error: "Markdown 文件过大（超过 512 KB）" };
      }
      try {
        const raw = await readFile(resolvedSource, "utf8");
        const stem = basename(resolvedSource, extname(resolvedSource));
        const parsedMd = parseSkillMarkdown(raw, stem);
        const suggestedSlug =
          normalizeSkillSlug(parsedMd.name) || normalizeSkillSlug(stem) || "imported-skill";
        return {
          valid: true,
          sourceKind: "file",
          suggestedSlug,
          name: parsedMd.name,
          description: parsedMd.description,
          extraFileCount: 0,
        };
      } catch (error) {
        return {
          valid: false,
          error: error instanceof Error ? error.message : "读取文件失败",
        };
      }
    }

    return { valid: false, error: "请选择包含 SKILL.md 的本地文件夹或 .md 文件" };
  }

  /** 从本地文件夹（或单个 `.md` 文件）复制导入 Skill 到 `.agents/skills/`。 */
  async importSkill(rawInput: unknown): Promise<SkillEntry> {
    const parsed = importInputSchema.safeParse(rawInput);
    if (!parsed.success) {
      throw new Error("导入 Skill 参数不合法");
    }
    const input = parsed.data;
    const inspect = await this.inspectImportSource(input.sourcePath);
    if (!inspect.valid) {
      throw new Error(inspect.error);
    }

    const finalSlug = input.slug !== undefined ? input.slug.trim() : inspect.suggestedSlug;
    if (!isValidSkillSlug(finalSlug)) {
      throw new Error("目标目录名只能包含小写字母、数字、连字符或下划线，且须以字母或数字开头");
    }

    const resolvedSource = resolve(input.sourcePath.trim());
    const { skillsRoot, projectPath } = await this.#resolveTargetRoot(
      input.scope,
      input.projectPath,
    );
    await mkdir(skillsRoot, { recursive: true });

    const realSource = await realpath(resolvedSource);
    const realTargetRoot = await realpath(skillsRoot);
    const targetDir = join(skillsRoot, finalSlug);
    const canonicalTargetDir = join(realTargetRoot, finalSlug);

    if (
      realSource === canonicalTargetDir ||
      realSource === realTargetRoot ||
      isWithinPath(canonicalTargetDir, realSource) ||
      isWithinPath(realSource, canonicalTargetDir)
    ) {
      throw new Error("不能把 Skill 目录导入到自身或包含它的目录中");
    }

    const existingBeforeCopy = await safeLstat(targetDir);
    if (existingBeforeCopy && !input.overwrite) {
      throw new Error(`已存在同名 Skill「${finalSlug}」，可勾选“覆盖已有同名 Skill”或修改目录名`);
    }

    const tempDir = join(skillsRoot, `.sololab-import-${randomUUID().slice(0, 8)}`);
    try {
      if (inspect.sourceKind === "directory") {
        const visitedDirs = new Set<string>([realSource]);
        await copyDirectorySafely(
          resolvedSource,
          realSource,
          tempDir,
          { files: 0, bytes: 0 },
          visitedDirs,
        );
      } else {
        await mkdir(tempDir, { recursive: true });
        await copyFile(resolvedSource, join(tempDir, "SKILL.md"));
      }

      const existing = await safeLstat(targetDir);
      if (existing) {
        if (!input.overwrite) {
          throw new Error(
            `已存在同名 Skill「${finalSlug}」，可勾选“覆盖已有同名 Skill”或修改目录名`,
          );
        }
        if (existing.isSymbolicLink()) {
          await unlink(targetDir);
        } else {
          await rm(targetDir, { recursive: true, force: false });
        }
      }
      await rename(tempDir, targetDir);
    } catch (error) {
      await rm(tempDir, { recursive: true, force: true }).catch(() => {});
      throw error;
    }

    const id = buildSkillId(input.scope, finalSlug, projectPath);
    await this.#removeDisabledId(id);

    const entry = await this.#readSingleSkillDir(
      targetDir,
      finalSlug,
      input.scope,
      projectPath,
      new Set(),
    );
    if (!entry) {
      throw new Error("导入完成但未检测到有效的 SKILL.md");
    }
    this.#emitChanged();
    return entry;
  }

  /**
   * 删除 Skill：
   * - 若为符号链接，仅取消链接本身（绝不删除原目录文件）；
   * - 若为真实目录，删除该 Skill 目录。
   */
  async remove(id: string): Promise<void> {
    const parsedId = this.#parseSkillId(id);
    const entryLstat = await safeLstat(parsedId.dirPath);
    if (!entryLstat) {
      throw new Error("未找到要删除的 Skill 目录");
    }
    if (entryLstat.isSymbolicLink()) {
      await unlink(parsedId.dirPath);
    } else if (entryLstat.isDirectory()) {
      await rm(parsedId.dirPath, { recursive: true, force: false });
    } else {
      throw new Error("目标路径不是有效的 Skill 目录");
    }
    await this.#removeDisabledId(id);
    this.#emitChanged();
  }

  async #resolveTargetRoot(
    scope: SkillScope,
    projectPath?: string,
  ): Promise<{ skillsRoot: string; projectPath?: string }> {
    if (scope === "global") {
      return { skillsRoot: this.#globalDir };
    }
    const trimmed = projectPath?.trim();
    if (!trimmed || !isAbsolute(trimmed)) {
      throw new Error("项目级 Skill 必须指定有效的项目目录");
    }
    const normalizedProject = resolve(trimmed);
    const projectStat = await safeStat(normalizedProject);
    if (!projectStat?.isDirectory()) {
      throw new Error("指定的项目目录不存在");
    }
    return {
      skillsRoot: join(normalizedProject, ".agents", "skills"),
      projectPath: normalizedProject,
    };
  }

  #parseSkillId(id: string): ParsedSkillId {
    if (typeof id !== "string" || !id) {
      throw new Error("无效的 Skill ID");
    }
    if (id.startsWith("global:")) {
      let dirName: string;
      try {
        dirName = decodeURIComponent(id.slice("global:".length));
      } catch {
        throw new Error("无效的 Skill ID");
      }
      validateDirName(dirName);
      const dirPath = resolve(this.#globalDir, dirName);
      const rel = relative(this.#globalDir, dirPath);
      if (!rel || rel !== dirName || rel.includes(sep)) {
        throw new Error("无效的 Skill ID");
      }
      return { scope: "global", dirName, skillsRoot: this.#globalDir, dirPath };
    }

    if (id.startsWith("project:")) {
      const parts = id.slice("project:".length).split(":");
      if (parts.length !== 2) {
        throw new Error("无效的 Skill ID");
      }
      let rawProject: string;
      let dirName: string;
      try {
        rawProject = decodeURIComponent(parts[0] ?? "");
        dirName = decodeURIComponent(parts[1] ?? "");
      } catch {
        throw new Error("无效的 Skill ID");
      }
      if (!rawProject || rawProject.includes("\0") || !isAbsolute(rawProject)) {
        throw new Error("无效的 Skill ID");
      }
      validateDirName(dirName);
      const normalizedProject = resolve(rawProject);
      const skillsRoot = join(normalizedProject, ".agents", "skills");
      const dirPath = resolve(skillsRoot, dirName);
      const rel = relative(skillsRoot, dirPath);
      if (!rel || rel !== dirName || rel.includes(sep)) {
        throw new Error("无效的 Skill ID");
      }
      return {
        scope: "project",
        projectPath: normalizedProject,
        dirName,
        skillsRoot,
        dirPath,
      };
    }

    throw new Error("无效的 Skill ID");
  }

  async #scanRoot(
    skillsRoot: string,
    scope: SkillScope,
    projectPath: string | undefined,
    disabledSet: ReadonlySet<string>,
  ): Promise<SkillEntry[]> {
    const names = await readdir(skillsRoot).catch(() => []);
    const entries: SkillEntry[] = [];
    for (const dirName of names) {
      if (!dirName || dirName.startsWith(".")) continue;
      const dirPath = join(skillsRoot, dirName);
      const entry = await this.#readSingleSkillDir(
        dirPath,
        dirName,
        scope,
        projectPath,
        disabledSet,
      );
      if (entry) entries.push(entry);
    }
    return entries;
  }

  async #readSingleSkillDir(
    dirPath: string,
    dirName: string,
    scope: SkillScope,
    projectPath: string | undefined,
    disabledSet: ReadonlySet<string>,
  ): Promise<SkillEntry | null> {
    const entryLstat = await safeLstat(dirPath);
    if (!entryLstat) return null;
    const isSymlink = entryLstat.isSymbolicLink();
    const targetStat = isSymlink ? await safeStat(dirPath) : entryLstat;
    if (!targetStat?.isDirectory()) return null;

    const found = await findSkillFile(dirPath);
    if (!found || found.stat.size > MAX_SKILL_FILE_BYTES) return null;

    let rawContent: string;
    try {
      rawContent = await readFile(found.path, "utf8");
    } catch {
      return null;
    }

    const parsedMd = parseSkillMarkdown(rawContent, dirName);
    const { files: extraFiles } = await collectExtraFiles(dirPath);
    const id = buildSkillId(scope, dirName, projectPath);

    return {
      id,
      dirName,
      name: parsedMd.name,
      description: parsedMd.description,
      scope,
      ...(projectPath ? { projectPath } : {}),
      dirPath,
      skillFilePath: found.path,
      isSymlink,
      enabled: !disabledSet.has(id),
      extraFileCount: extraFiles.length,
      updatedAt: new Date(found.stat.mtimeMs).toISOString(),
    };
  }

  async #readConfig(): Promise<PersistedSkillsConfig> {
    try {
      const raw: unknown = JSON.parse(await readFile(this.#configFile, "utf8"));
      const parsed = storedConfigSchema.safeParse(raw);
      if (!parsed.success) return defaultConfig();
      const seen = new Set<string>();
      const disabledIds: string[] = [];
      for (const id of parsed.data.disabledIds ?? []) {
        if (!seen.has(id)) {
          seen.add(id);
          disabledIds.push(id);
        }
      }
      return { version: 1, disabledIds };
    } catch {
      return defaultConfig();
    }
  }

  async #removeDisabledId(id: string): Promise<void> {
    const current = await this.#readConfig();
    if (!current.disabledIds.includes(id)) return;
    await this.#mutateConfig((config) => {
      config.disabledIds = config.disabledIds.filter((item) => item !== id);
    });
  }

  async #mutateConfig(
    mutate: (config: PersistedSkillsConfig) => void,
  ): Promise<PersistedSkillsConfig> {
    let result!: PersistedSkillsConfig;
    const run = this.#writes.then(async () => {
      const config = await this.#readConfig();
      mutate(config);
      await mkdir(dirname(this.#configFile), { recursive: true });
      const temp = `${this.#configFile}.${process.pid}.${randomUUID().slice(0, 8)}.tmp`;
      await writeFile(temp, JSON.stringify(config, null, 2), { mode: 0o600 });
      await rename(temp, this.#configFile);
      result = config;
    });
    this.#writes = run.catch(() => {});
    await run;
    return result;
  }

  #emitChanged(): void {
    for (const listener of this.#listeners) listener({ kind: "changed" });
  }
}
