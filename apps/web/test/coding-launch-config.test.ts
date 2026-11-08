import { describe, expect, it } from "vitest";
import {
  normalizeAddress,
  parseLaunchConfig,
  serializeLaunchConfig,
  serverCommand,
  splitCommandLine,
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
    expect(normalizeAddress("example.com")).toBe("https://example.com");
    expect(normalizeAddress("http://a.test")).toBe("http://a.test");
    expect(normalizeAddress("随便写写")).toBeUndefined();
  });
});
