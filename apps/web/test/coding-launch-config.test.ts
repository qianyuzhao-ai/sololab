import { describe, expect, it } from "vitest";
import {
  normalizeAddress,
  parseLaunchConfig,
  serializeLaunchConfig,
  serverCommand,
  splitCommandLine,
  upsertLaunchServer,
} from "../src/lib/coding/launch-config.ts";

describe("launch.json", () => {
  it("读出能用的服务，跳过格式不对的", () => {
    const servers = parseLaunchConfig(
      JSON.stringify({
        configurations: [
          { name: "dev", runtimeExecutable: "pnpm", runtimeArgs: ["dev"], port: 5173 },
          { name: "坏端口", runtimeExecutable: "pnpm", port: 70000 },
          { name: "", runtimeExecutable: "pnpm", port: 3000 },
          { name: "static", runtimeExecutable: "python3", port: 6007 },
        ],
      }),
    );
    expect(servers.map((server) => server.name)).toEqual(["dev", "static"]);
    expect(servers[1]?.runtimeArgs).toEqual([]);
    expect(parseLaunchConfig("不是 JSON")).toEqual([]);
    expect(parseLaunchConfig(serializeLaunchConfig(servers))).toEqual(servers);
  });

  it("命令行来回拆拼，带空格的参数加引号", () => {
    expect(splitCommandLine(`python3 -m http.server 6007 -d "my site"`)).toEqual([
      "python3",
      "-m",
      "http.server",
      "6007",
      "-d",
      "my site",
    ]);
    expect(
      serverCommand({
        name: "x",
        runtimeExecutable: "python3",
        runtimeArgs: ["-d", "my site", "it's"],
        port: 1,
      }),
    ).toBe(`python3 -d 'my site' 'it'\\''s'`);
  });

  it("地址栏输入补全成网址", () => {
    expect(normalizeAddress("localhost:5173/login")).toBe("http://localhost:5173/login");
    expect(normalizeAddress("3000")).toBe("http://localhost:3000/");
    expect(normalizeAddress(":3000")).toBe("http://localhost:3000/");
    expect(normalizeAddress(":5173/dashboard")).toBe("http://localhost:5173/dashboard");
    expect(normalizeAddress("3000/api/health")).toBe("http://localhost:3000/api/health");
    expect(normalizeAddress("app.localhost:3000/settings")).toBe(
      "http://app.localhost:3000/settings",
    );
    expect(normalizeAddress("demo.local:8080")).toBe("http://demo.local:8080");
    expect(normalizeAddress("70000")).toBeUndefined();
    expect(normalizeAddress("example.com")).toBe("https://example.com");
    expect(normalizeAddress("http://a.test")).toBe("http://a.test");
    expect(normalizeAddress("随便写写")).toBeUndefined();
  });

  it("添加服务时保留共用文件里的其它内容，同名的替换", () => {
    const original = JSON.stringify({
      version: "0.0.1",
      extra: true,
      configurations: [
        {
          name: "dev",
          runtimeExecutable: "pnpm",
          runtimeArgs: ["dev"],
          port: 5173,
          autoPort: true,
        },
        { name: "怪条目", type: "node" },
      ],
    });
    const next = JSON.parse(
      upsertLaunchServer(original, {
        name: "dev",
        runtimeExecutable: "pnpm",
        runtimeArgs: ["start"],
        port: 3000,
      }),
    );
    expect(next.extra).toBe(true);
    expect(next.configurations).toEqual([
      {
        name: "dev",
        runtimeExecutable: "pnpm",
        runtimeArgs: ["start"],
        port: 3000,
        autoPort: true,
      },
      { name: "怪条目", type: "node" },
    ]);
    const fresh = JSON.parse(
      upsertLaunchServer(undefined, {
        name: "a",
        runtimeExecutable: "x",
        runtimeArgs: [],
        port: 1,
      }),
    );
    expect(fresh.configurations).toHaveLength(1);
  });
});
