import type { CodexConnection } from "@sololab/codex-protocol";
import { describe, expect, it } from "vitest";
import {
  addMcpServer,
  createSkill,
  importSkill,
  mcpServerConfig,
  parseEnvLines,
  removeMcpServer,
  skillMarkdown,
  splitCommandLine,
  validateMcpDraft,
  validateSkillDraft,
} from "../src/lib/coding/codex-plugins.ts";

type Call = { method: string; params: unknown };

/** 假的 Codex：记下每次请求，config/read 返回给定的 mcp_servers，fs/getMetadata 只认 existing 里的路径。 */
function fakeClient(options: { servers?: Record<string, unknown>; existing?: string[] } = {}) {
  const calls: Call[] = [];
  const existing = new Set(options.existing ?? []);
  const client = {
    request: async (method: string, params: unknown) => {
      calls.push({ method, params });
      if (method === "config/read")
        return {
          config: {},
          origins: {},
          layers: [
            {
              name: { type: "user", file: "/Users/me/.codex/config.toml", profile: null },
              version: "v1",
              config: { model: "gpt", mcp_servers: options.servers ?? {} },
              disabledReason: null,
            },
          ],
        };
      if (method === "fs/getMetadata") {
        const { path } = params as { path: string };
        if (!existing.has(path)) throw new Error("not found");
        return {};
      }
      return {};
    },
  } as unknown as CodexConnection;
  return { client, calls, methods: () => calls.map((call) => call.method) };
}

describe("MCP 表单", () => {
  it("命令按空格拆，引号里的空格不拆", () => {
    expect(splitCommandLine(`npx -y "@scope/server name" --root '/a b'`)).toEqual([
      "npx",
      "-y",
      "@scope/server name",
      "--root",
      "/a b",
    ]);
    expect(splitCommandLine(`  echo ""  `)).toEqual(["echo", ""]);
  });

  it("环境变量一行一个，格式不对时指出那一行", () => {
    expect(parseEnvLines("A=1\n\n B = x=y ")).toEqual({ env: { A: "1", B: "x=y" } });
    expect(parseEnvLines("A=1\nnot-valid")).toEqual({ badLine: "not-valid" });
  });

  it("检查名字、重名、命令和 URL", () => {
    const stdio = { name: "gh", transport: "stdio", commandLine: "npx gh", env: "" } as const;
    expect(validateMcpDraft(stdio, [])).toBeUndefined();
    expect(validateMcpDraft({ ...stdio, name: "a.b" }, [])).toMatch("名字只能");
    expect(validateMcpDraft(stdio, ["gh"])).toMatch("已经有");
    expect(validateMcpDraft({ ...stdio, commandLine: "  " }, [])).toMatch("命令不能为空");
    const http = { name: "r", transport: "http", url: "ftp://x", bearerTokenEnvVar: "" } as const;
    expect(validateMcpDraft(http, [])).toMatch("https://");
    expect(validateMcpDraft({ ...http, url: "https://x.com/mcp" }, [])).toBeUndefined();
    expect(
      validateMcpDraft({ ...http, url: "https://x.com/mcp", bearerTokenEnvVar: "MY-TOKEN" }, []),
    ).toMatch("token");
  });

  it("写进 config.toml 的字段跟 codex mcp add 一样", () => {
    expect(
      mcpServerConfig({
        name: "local",
        transport: "stdio",
        commandLine: "npx -y server",
        env: "FOO=bar",
      }),
    ).toEqual({ command: "npx", args: ["-y", "server"], env: { FOO: "bar" } });
    expect(
      mcpServerConfig({ name: "solo", transport: "stdio", commandLine: "server", env: "" }),
    ).toEqual({ command: "server" });
    expect(
      mcpServerConfig({
        name: "remote",
        transport: "http",
        url: " https://x.com/mcp ",
        bearerTokenEnvVar: "TOKEN",
      }),
    ).toEqual({ url: "https://x.com/mcp", bearer_token_env_var: "TOKEN" });
  });
});

describe("添加和删除 MCP", () => {
  it("带版本号写进 mcp_servers.<名字>，然后让 Codex 重新加载", async () => {
    const fake = fakeClient();
    await addMcpServer(fake.client, {
      name: "gh",
      transport: "stdio",
      commandLine: "npx gh",
      env: "",
    });
    expect(fake.methods()).toEqual(["config/read", "config/batchWrite", "config/mcpServer/reload"]);
    expect(fake.calls[1]?.params).toEqual({
      edits: [
        {
          keyPath: "mcp_servers.gh",
          value: { command: "npx", args: ["gh"] },
          mergeStrategy: "replace",
        },
      ],
      expectedVersion: "v1",
      reloadUserConfig: true,
    });
  });

  it("重名时不写", async () => {
    const fake = fakeClient({ servers: { gh: { command: "x" } } });
    await expect(
      addMcpServer(fake.client, { name: "gh", transport: "stdio", commandLine: "x", env: "" }),
    ).rejects.toThrow("已经有");
    expect(fake.methods()).toEqual(["config/read"]);
  });

  it("删除时把整张表换成去掉它之后的样子，别的服务不动", async () => {
    const fake = fakeClient({ servers: { gh: { command: "x" }, keep: { url: "https://k" } } });
    await removeMcpServer(fake.client, "gh");
    expect(fake.calls[1]?.params).toMatchObject({
      edits: [{ keyPath: "mcp_servers", value: { keep: { url: "https://k" } } }],
      expectedVersion: "v1",
    });
  });

  it("不在用户 config.toml 里的删不了", async () => {
    const fake = fakeClient({ servers: {} });
    await expect(removeMcpServer(fake.client, "plugin-one")).rejects.toThrow("删不了");
  });
});

describe("Skill", () => {
  it("名字和说明必填，名字只能小写加横线", () => {
    expect(
      validateSkillDraft({ name: "fix-bug", description: "修 bug", body: "" }),
    ).toBeUndefined();
    expect(validateSkillDraft({ name: "Fix Bug", description: "x", body: "" })).toMatch("小写");
    expect(validateSkillDraft({ name: "fix-bug", description: " ", body: "" })).toMatch("说明");
  });

  it("SKILL.md 开头写 name 和 description，说明里的引号、换行不会弄坏格式", () => {
    expect(
      skillMarkdown({ name: "fix-bug", description: '修 "bug"：\n先复现', body: "步骤一\n" }),
    ).toBe('---\nname: fix-bug\ndescription: "修 \\"bug\\"： 先复现"\n---\n\n步骤一\n');
  });

  it("新建时在 Codex 目录的 skills/ 下建文件夹、写 SKILL.md、再让 Codex 重新扫描", async () => {
    const fake = fakeClient();
    await createSkill(fake.client, { name: "fix-bug", description: "修 bug", body: "" });
    expect(fake.methods()).toEqual([
      "config/read",
      "fs/getMetadata",
      "fs/createDirectory",
      "fs/writeFile",
      "skills/list",
    ]);
    const write = fake.calls[3]?.params as { path: string; dataBase64: string };
    expect(write.path).toBe("/Users/me/.codex/skills/fix-bug/SKILL.md");
    const text = new TextDecoder().decode(
      Uint8Array.from(atob(write.dataBase64), (char) => char.charCodeAt(0)),
    );
    expect(text).toContain('description: "修 bug"');
    expect(fake.calls[4]?.params).toEqual({ cwds: [], forceReload: true });
  });

  it("同名文件夹已经存在时不新建", async () => {
    const fake = fakeClient({ existing: ["/Users/me/.codex/skills/fix-bug"] });
    await expect(
      createSkill(fake.client, { name: "fix-bug", description: "x", body: "" }),
    ).rejects.toThrow("已经有");
    expect(fake.methods()).not.toContain("fs/writeFile");
  });

  it("导入时整个文件夹复制过去，文件夹里要有 SKILL.md", async () => {
    const fake = fakeClient({ existing: ["/tmp/my-skill/SKILL.md"] });
    expect(await importSkill(fake.client, "/tmp/my-skill/")).toBe("my-skill");
    expect(fake.calls.find((call) => call.method === "fs/copy")?.params).toEqual({
      sourcePath: "/tmp/my-skill/",
      destinationPath: "/Users/me/.codex/skills/my-skill",
      recursive: true,
    });
    const empty = fakeClient();
    await expect(importSkill(empty.client, "/tmp/other")).rejects.toThrow("没有 SKILL.md");
  });
});
