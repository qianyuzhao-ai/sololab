import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { SkillManager } from "../src/main/skill-manager.ts";
import {
  buildSkillMarkdown,
  formatSkillsPrompt,
  isValidSkillSlug,
  MAX_SKILLS_AND_MCP_BUDGET_TOKENS,
  normalizeSkillSlug,
  parseSkillMarkdown,
  type SkillEntry,
  stripInjectedSkillsText,
  wrapInjectedSkillsBlock,
  wrapSkillInvokeBlock,
} from "../src/shared/skills.ts";
import { estimateTokens } from "../src/shared/token-estimate.ts";

const tempDirs: string[] = [];

function makeTempDir(prefix = "sololab-skills-test-"): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) rmSync(dir, { recursive: true, force: true });
  }
});

describe("skills 纯函数与解析工具", () => {
  it("normalizeSkillSlug 与 isValidSkillSlug 规范化并校验目录名", () => {
    expect(isValidSkillSlug("code-review_v2")).toBe(true);
    expect(isValidSkillSlug("-bad")).toBe(false);
    expect(isValidSkillSlug("bad/path")).toBe(false);
    expect(normalizeSkillSlug("  My Skill: Check! ")).toBe("my-skill-check");
    expect(normalizeSkillSlug("___alpha___")).toBe("alpha___");
  });

  it("parseSkillMarkdown 兼容 BOM、引号转义、多行标量与嵌套 metadata", () => {
    const raw = `\uFEFF---
name: 'release-check'
description: >
  Verify build, typecheck,
  and tests before ship.
metadata:
  author: Hugo
  nested: true
notes: "Line 1\\n\\"Quoted\\""
---

# 标题不作为 fallback 描述

正文说明。
`;
    const parsed = parseSkillMarkdown(raw, "fallback");
    expect(parsed.name).toBe("release-check");
    expect(parsed.description).toBe("Verify build, typecheck, and tests before ship.");
    expect(parsed.frontmatter.notes).toBe('Line 1\n"Quoted"');
    expect(parsed.frontmatter.author).toBeUndefined();
    expect(parsed.body).toContain("# 标题不作为 fallback 描述");

    // 缺少 description 时回落到首段非标题正文。
    const minimal = parseSkillMarkdown("# 标题\n\n这是自动回落描述。\n", "demo-dir");
    expect(minimal.name).toBe("demo-dir");
    expect(minimal.description).toBe("这是自动回落描述。");
  });

  it("buildSkillMarkdown 往返特殊字符无损", () => {
    const built = buildSkillMarkdown({
      name: "demo:tool",
      description: 'Contains "quotes", #hash and: colon',
      body: "1. Step one\n2. Step two",
    });
    const parsed = parseSkillMarkdown(built, "fallback");
    expect(parsed.name).toBe("demo:tool");
    expect(parsed.description).toBe('Contains "quotes", #hash and: colon');
    expect(parsed.body.trim()).toBe("1. Step one\n2. Step two");
  });

  it("formatSkillsPrompt 过滤未启用项，并在超预算时截断", () => {
    const makeSkill = (overrides: Partial<SkillEntry>): SkillEntry => ({
      id: "global:s",
      dirName: "s",
      name: "s",
      description: "desc",
      dirPath: "/tmp/s",
      skillFilePath: "/tmp/s/SKILL.md",
      isSymlink: false,
      enabled: true,
      extraFileCount: 0,
      updatedAt: "2026-12-05T00:00:00.000Z",
      ...overrides,
    });

    expect(formatSkillsPrompt([makeSkill({ enabled: false })])).toBe("");
    const text = formatSkillsPrompt([
      makeSkill({ id: "global:a", name: "skill-a", description: "全局 Skill" }),
      makeSkill({ id: "global:b", name: "skill-b", enabled: false }),
    ]);
    expect(text).toContain("skill-a");
    expect(text).not.toContain("skill-b");

    const many = Array.from({ length: 420 }, (_, idx) =>
      makeSkill({
        id: `global:k-${idx}`,
        dirName: `k-${idx}`,
        name: `skill-${idx}`,
        description: "这是一段较长的说明文本，用于测试渐进式上下文 20K tokens 预算裁剪".repeat(3),
        skillFilePath: `/Users/hugo/.agents/skills/skill-${idx}/SKILL.md`,
      }),
    );
    const budgeted = formatSkillsPrompt(many);
    expect(estimateTokens(wrapInjectedSkillsBlock(budgeted))).toBeLessThanOrEqual(
      MAX_SKILLS_AND_MCP_BUDGET_TOKENS,
    );
    expect(budgeted).toContain("其余全局 Skill 因篇幅略过");

    // 模拟 MCP 占用剩余仅 500 tokens 时自动裁剪
    const tightBudget = formatSkillsPrompt(many.slice(0, 20), { maxTokens: 500 });
    expect(estimateTokens(wrapInjectedSkillsBlock(tightBudget))).toBeLessThanOrEqual(500);
    expect(tightBudget).toContain("其余全局 Skill 因篇幅略过");
  });

  it("stripInjectedSkillsText 清理完整的与半截的注入标签块", () => {
    const catalog = wrapInjectedSkillsBlock("- demo");
    const invoke = wrapSkillInvokeBlock(
      { name: "demo", skillFilePath: "/a/SKILL.md", dirPath: "/a" },
      "参数",
    );
    expect(stripInjectedSkillsText(`使用 Skill\n${catalog}\n${invoke}`)).toBe("使用 Skill");
    expect(stripInjectedSkillsText(`前半句\n<sololab_skill_invoke>\n未闭合`)).toBe("前半句");
  });
});

describe("SkillManager", () => {
  it("仅扫描全局 ~/.agents/skills/ 目录（含软链接与附属文件计数），不主动创建不存在的目录", async () => {
    const root = makeTempDir();
    const globalDir = join(root, "home-agents-skills");
    const configFile = join(root, "skills-config.json");

    const manager = new SkillManager({ configFile, globalDir });
    const emptySnap = await manager.snapshot();
    expect(emptySnap.globalDirExists).toBe(false);
    expect(emptySnap.skills).toEqual([]);
    expect(existsSync(globalDir)).toBe(false);

    // 准备真实全局 skill、外部软链 target、损坏的软链、隐藏目录
    const globalSkill = join(globalDir, "lint-helper");
    mkdirSync(join(globalSkill, "scripts"), { recursive: true });
    mkdirSync(join(globalSkill, ".git"), { recursive: true });
    writeFileSync(
      join(globalSkill, "SKILL.md"),
      "---\nname: lint-helper\ndescription: 全局 Lint 检查\n---\n正文\n",
    );
    writeFileSync(join(globalSkill, "scripts", "run.sh"), "echo ok");
    writeFileSync(join(globalSkill, ".git", "HEAD"), "ref: refs/heads/main");

    const externalTarget = join(root, "external-repo-skill");
    mkdirSync(externalTarget, { recursive: true });
    writeFileSync(
      join(externalTarget, "SKILL.md"),
      "---\nname: shared-review\ndescription: 全局软链版本\n---\n全局审查\n",
    );
    symlinkSync(externalTarget, join(globalDir, "shared-review"));
    symlinkSync(join(root, "does-not-exist"), join(globalDir, "broken-link"));
    mkdirSync(join(globalDir, ".hidden-dir"), { recursive: true });

    const snap = await manager.snapshot();
    expect(snap.globalDirExists).toBe(true);
    expect(snap.skills.map((s) => s.dirName)).toEqual(["lint-helper", "shared-review"]);

    const lintEntry = snap.skills.find((s) => s.dirName === "lint-helper");
    expect(lintEntry?.extraFileCount).toBe(1);
    expect(lintEntry?.isSymlink).toBe(false);

    const linkedEntry = snap.skills.find((s) => s.dirName === "shared-review");
    expect(linkedEntry?.isSymlink).toBe(true);

    const effective = await manager.getEffectiveSkills();
    expect(effective.map((s) => s.name)).toEqual(["lint-helper", "shared-review"]);

    // 停用某个 Skill 后仅写入 SoloLab 配置，不改动原始 SKILL.md 文件。
    expect(lintEntry).toBeDefined();
    if (!lintEntry) return;
    await manager.setEnabled(lintEntry.id, false);
    expect(statSync(configFile).mode & 0o777).toBe(0o600);
    const afterDisable = await manager.getEffectiveSkills();
    expect(afterDisable.map((s) => s.name)).toEqual(["shared-review"]);
    expect(readFileSync(join(globalSkill, "SKILL.md"), "utf8")).toContain("全局 Lint 检查");
  });

  it("新建、只读详情（含附属文件列表）、导入（含覆盖与防自导入）与软链安全删除", async () => {
    const root = makeTempDir();
    const globalDir = join(root, "global-skills");
    const manager = new SkillManager({
      configFile: join(root, "skills-config.json"),
      globalDir,
    });

    // 1. 新建与重名校验
    const created = await manager.create({
      slug: "api-design",
      name: "API 设计规范",
      description: "统一 REST 与 IPC 设计规约",
      body: "## 规则\n\n保持向后兼容。",
    });
    expect(created.dirName).toBe("api-design");
    await expect(
      manager.create({
        slug: "api-design",
        description: "dup",
        body: "dup",
      }),
    ).rejects.toThrow("已存在同名 Skill");

    const detail = await manager.read(created.id);
    expect(detail.body).toContain("保持向后兼容");
    expect(detail.frontmatter.name).toBe("API 设计规范");

    // 路径穿越与非法前缀 ID 拒绝
    await expect(manager.read("global:..")).rejects.toThrow("无效的 Skill ID");
    await expect(manager.read("global:..%2Fsecret")).rejects.toThrow("无效的 Skill ID");
    await expect(manager.read("project:%2Ftmp:demo")).rejects.toThrow("无效的 Skill ID");

    // 2. 导入检查与复制（含附属文件、跳过 .git/node_modules、拒绝缺少 SKILL.md 与自导入）
    const badSource = join(root, "no-skill-dir");
    mkdirSync(badSource, { recursive: true });
    const badInspect = await manager.inspectImportSource(badSource);
    expect(badInspect).toEqual({ valid: false, error: "所选文件夹内未找到 SKILL.md" });

    const importSource = join(root, "my-imported");
    mkdirSync(join(importSource, "references"), { recursive: true });
    mkdirSync(join(importSource, ".git"), { recursive: true });
    mkdirSync(join(importSource, "node_modules", "pkg"), { recursive: true });
    writeFileSync(
      join(importSource, "SKILL.md"),
      "---\nname: Imported Tool\ndescription: 导入测试\n---\n说明正文\n",
    );
    writeFileSync(join(importSource, "references", "guide.md"), "# Guide\n");
    writeFileSync(join(importSource, ".git", "config"), "ignored");
    writeFileSync(join(importSource, "node_modules", "pkg", "index.js"), "ignored");

    const goodInspect = await manager.inspectImportSource(importSource);
    expect(goodInspect).toEqual({
      valid: true,
      sourceKind: "directory",
      suggestedSlug: "imported-tool",
      name: "Imported Tool",
      description: "导入测试",
      extraFileCount: 1,
    });

    const imported = await manager.importSkill({
      sourcePath: importSource,
      slug: "imported-tool",
    });
    const importedDetail = await manager.read(imported.id);
    expect(importedDetail.extraFiles).toEqual([{ relativePath: "references/guide.md", size: 8 }]);
    expect(existsSync(join(imported.dirPath, ".git"))).toBe(false);
    expect(existsSync(join(imported.dirPath, "node_modules"))).toBe(false);

    // 重复导入未开 overwrite 应失败；开启 overwrite 应成功；禁止自导入
    await expect(
      manager.importSkill({
        sourcePath: importSource,
        slug: "imported-tool",
      }),
    ).rejects.toThrow("已存在同名 Skill");

    await expect(
      manager.importSkill({
        sourcePath: imported.dirPath,
        slug: "imported-tool",
        overwrite: true,
      }),
    ).rejects.toThrow("不能把 Skill 目录导入到自身或包含它的目录中");

    writeFileSync(
      join(importSource, "SKILL.md"),
      "---\nname: Imported Tool V2\ndescription: 覆盖版\n---\n新正文\n",
    );
    const overwritten = await manager.importSkill({
      sourcePath: importSource,
      slug: "imported-tool",
      overwrite: true,
    });
    expect(overwritten.name).toBe("Imported Tool V2");

    // 3. 删除符号链接时，绝不删除原目标目录文件；删除真实目录时彻底删除目录
    const linkedOrigin = join(root, "original-shared-skill");
    mkdirSync(linkedOrigin, { recursive: true });
    const originFile = join(linkedOrigin, "SKILL.md");
    writeFileSync(originFile, "---\nname: linked\ndescription: keep origin\n---\nhello\n");
    symlinkSync(linkedOrigin, join(globalDir, "linked"));

    await manager.remove("global:linked");
    expect(() => lstatSync(join(globalDir, "linked"))).toThrow();
    expect(existsSync(originFile)).toBe(true);

    await manager.remove(overwritten.id);
    expect(existsSync(overwritten.dirPath)).toBe(false);
  });

  it("promptContext 从 20K 预算扣除已启用 MCP 占用后自动略过超额 Skill", async () => {
    const root = makeTempDir();
    const globalDir = join(root, "home-agents-skills");
    const configFile = join(root, "skills-config.json");
    for (let idx = 0; idx < 15; idx += 1) {
      const dir = join(globalDir, `skill-${String(idx).padStart(2, "0")}`);
      mkdirSync(dir, { recursive: true });
      writeFileSync(
        join(dir, "SKILL.md"),
        `---\nname: skill-${String(idx).padStart(2, "0")}\ndescription: ${"用于联动扣减 MCP 预算的详细描述".repeat(4)}\n---\n正文\n`,
      );
    }

    const manager = new SkillManager({
      configFile,
      globalDir,
      getReservedMcpTokens: () => MAX_SKILLS_AND_MCP_BUDGET_TOKENS - 600,
    });
    const prompt = await manager.promptContext();
    expect(estimateTokens(wrapInjectedSkillsBlock(prompt))).toBeLessThanOrEqual(600);
    expect(prompt).toContain("skill-00");
    expect(prompt).toContain("其余全局 Skill 因篇幅略过");
  });
});
