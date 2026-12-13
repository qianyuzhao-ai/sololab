import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";

// renderer-protocol.ts 引用了 electron；这里只测不碰 electron 的两个函数。
vi.mock("electron", () => ({}));
const { isAppProtocolUrl, resolveAppPath } = await import("../src/main/renderer-protocol.ts");
const { mergePath, parseShellPath, readShellPath } = await import("../src/main/shell-path.ts");

describe("app://sololab/ 协议", () => {
  const root = "/Applications/SoloLab.app/Contents/Resources/renderer";

  it("把地址换成界面目录里的文件", () => {
    expect(resolveAppPath(root, "app://sololab/")).toBe(`${root}/`);
    expect(resolveAppPath(root, "app://sololab/assets/index-abc.js")).toBe(
      `${root}/assets/index-abc.js`,
    );
    expect(resolveAppPath(root, "app://sololab/settings/general")).toBe(`${root}/settings/general`);
    expect(resolveAppPath(root, "app://sololab/%E4%B8%AD%E6%96%87.png")).toBe(`${root}/中文.png`);
  });

  it("想跳出界面目录的一律拒绝", () => {
    // URL 本身会把 .. 和 %2e%2e 先消掉，落回目录里面，不算逃出去。
    expect(resolveAppPath(root, "app://sololab/../../../../etc/passwd")).toBe(`${root}/etc/passwd`);
    expect(resolveAppPath(root, "app://sololab/%2e%2e/%2e%2e/secret")).toBe(`${root}/secret`);
    // 编码过的斜杠 URL 不管，解码以后才变成 ../..，这种要靠我们拦。
    expect(resolveAppPath(root, "app://sololab/assets/%2e%2e%2f%2e%2e%2fsecret")).toBeUndefined();
    expect(resolveAppPath(root, "app://sololab/%E0%A4%A")).toBeUndefined();
  });

  it("只认 app://sololab", () => {
    expect(isAppProtocolUrl("app://sololab/settings")).toBe(true);
    expect(isAppProtocolUrl("app://other/")).toBe(false);
    expect(isAppProtocolUrl("http://localhost:5173/")).toBe(false);
    expect(isAppProtocolUrl("不是网址")).toBe(false);
  });
});

describe("登录 shell 的 PATH", () => {
  it("从带杂音的输出里取出 PATH", () => {
    expect(
      parseShellPath("欢迎回来！\n__SOLOLAB_PATH__/opt/homebrew/bin:/usr/bin\n__SOLOLAB_PATH__"),
    ).toBe("/opt/homebrew/bin:/usr/bin");
    expect(parseShellPath("没有标记")).toBeUndefined();
    expect(parseShellPath("__SOLOLAB_PATH____SOLOLAB_PATH__")).toBeUndefined();
  });

  it("登录 shell 的在前，原来的在后，去重", () => {
    expect(mergePath("/opt/homebrew/bin:/usr/bin", "/usr/bin:/bin")).toBe(
      "/opt/homebrew/bin:/usr/bin:/bin",
    );
    expect(mergePath("/a", undefined)).toBe("/a");
  });

  it("真实拉起 shell 时能正确取出 PATH（不会被标记拼坏变量名）", async () => {
    const customDir = "/tmp/sololab-shell-path-probe-bin";
    const env: NodeJS.ProcessEnv = {
      ...process.env,
      PATH: `${customDir}:/usr/bin:/bin`,
    };
    const shPath = await readShellPath({ shell: "/bin/sh", env });
    expect(shPath).toBeTruthy();
    expect(shPath?.split(":")).toContain(customDir);

    if (existsSync("/bin/zsh")) {
      const fakeHome = mkdtempSync(join(tmpdir(), "sololab-zsh-home-"));
      try {
        const zshBinDir = join(fakeHome, ".nvm", "versions", "node", "v24.0.0", "bin");
        writeFileSync(join(fakeHome, ".zshrc"), `export PATH="${zshBinDir}:$PATH"\n`);
        const zshPath = await readShellPath({
          shell: "/bin/zsh",
          env: {
            HOME: fakeHome,
            ZDOTDIR: fakeHome,
            PATH: "/usr/bin:/bin:/usr/sbin:/sbin",
          },
        });
        expect(zshPath).toBeTruthy();
        expect(zshPath?.split(":")).toContain(zshBinDir);
      } finally {
        rmSync(fakeHome, { recursive: true, force: true });
      }
    }
  });

  it("交互登录 shell 失败时会退回非交互登录 shell 兜底", async () => {
    const dir = mkdtempSync(join(tmpdir(), "sololab-fake-shell-"));
    try {
      const fakeShell = join(dir, "fake-shell.sh");
      writeFileSync(
        fakeShell,
        ["#!/bin/sh", 'if [ "$1" = "-ilc" ]; then', "  exit 1", "fi", 'exec /bin/sh -c "$2"'].join(
          "\n",
        ),
      );
      chmodSync(fakeShell, 0o755);

      const path = await readShellPath({
        shell: fakeShell,
        env: { PATH: "/custom/fallback/bin:/usr/bin:/bin" },
      });
      expect(path).toBe("/custom/fallback/bin:/usr/bin:/bin");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

type ReleaseConfigResult = {
  appId: string;
  extraResources: Array<{ from: string; to: string }>;
  asarUnpack: string[];
  mac: {
    entitlements: string;
    target: Array<{ target: string; arch: string[] }>;
    artifactName: string;
    notarize: boolean;
    timestamp?: string;
  };
  dmg: {
    title: string;
    artifactName: string;
    sign: boolean;
  };
  publish: Array<{
    provider: string;
    owner: string;
    repo: string;
    releaseType: string;
  }>;
};

describe("正式发布打包配置 electron-builder.release.mjs", () => {
  it("未配置签名与公证凭据时输出 arm64 dmg/zip 且禁用 notarize 与 dmg.sign", async () => {
    const releaseConfigUrl = new URL("../electron-builder.release.mjs", import.meta.url).href;
    const mod = (await import(releaseConfigUrl)) as {
      buildReleaseConfig: (env?: Record<string, string | undefined>) => ReleaseConfigResult;
    };

    const cfg = mod.buildReleaseConfig({});
    expect(cfg.appId).toBe("app.sololab.desktop");
    expect(cfg.extraResources).toEqual(
      expect.arrayContaining([
        { from: "resources/en.lproj", to: "en.lproj" },
        { from: "resources/zh_CN.lproj", to: "zh_CN.lproj" },
      ]),
    );
    const enStrings = readFileSync(
      new URL("../resources/en.lproj/InfoPlist.strings", import.meta.url),
      "utf8",
    );
    const zhStrings = readFileSync(
      new URL("../resources/zh_CN.lproj/InfoPlist.strings", import.meta.url),
      "utf8",
    );
    expect(enStrings).toContain("NSMicrophoneUsageDescription");
    expect(enStrings).toContain("NSScreenCaptureUsageDescription");
    expect(zhStrings).toContain("NSMicrophoneUsageDescription");
    expect(zhStrings).toContain("NSScreenCaptureUsageDescription");
    expect(cfg.asarUnpack).toContain("node_modules/node-pty/**");
    expect(cfg.mac.entitlements).toBe("resources/entitlements.mac.plist");
    expect(cfg.mac.target).toEqual([
      { target: "dmg", arch: ["arm64"] },
      { target: "zip", arch: ["arm64"] },
    ]);
    // biome-ignore lint/suspicious/noTemplateCurlyInString: electron-builder 宏语法断言
    expect(cfg.mac.artifactName).toBe("SoloLab-${version}-${arch}.${ext}");
    expect(cfg.mac.notarize).toBe(false);
    expect(cfg.mac.timestamp).toBeUndefined();
    expect(cfg.dmg).toEqual({
      // biome-ignore lint/suspicious/noTemplateCurlyInString: electron-builder 宏语法断言
      title: "SoloLab ${version}",
      // biome-ignore lint/suspicious/noTemplateCurlyInString: electron-builder 宏语法断言
      artifactName: "SoloLab-${version}-${arch}.${ext}",
      sign: false,
    });
    expect(cfg.publish).toEqual([
      {
        provider: "github",
        owner: "qianyuzhao-ai",
        repo: "sololab",
        releaseType: "draft",
      },
    ]);
  });

  it("仅配齐签名证书与密码时不开启公证", async () => {
    const releaseConfigUrl = new URL("../electron-builder.release.mjs", import.meta.url).href;
    const mod = (await import(releaseConfigUrl)) as {
      buildReleaseConfig: (env?: Record<string, string | undefined>) => ReleaseConfigResult;
    };

    const cfg = mod.buildReleaseConfig({
      CSC_LINK: "base64-cert",
      CSC_KEY_PASSWORD: "secret",
    });
    expect(cfg.mac.notarize).toBe(false);
    expect(cfg.mac.timestamp).toBeUndefined();
  });

  it("证书与 Apple API Key 凭据齐全时开启公证并去掉本机 timestamp=none", async () => {
    const releaseConfigUrl = new URL("../electron-builder.release.mjs", import.meta.url).href;
    const mod = (await import(releaseConfigUrl)) as {
      buildReleaseConfig: (env?: Record<string, string | undefined>) => ReleaseConfigResult;
    };

    const cfg = mod.buildReleaseConfig({
      CSC_LINK: "base64-cert",
      CSC_KEY_PASSWORD: "secret",
      APPLE_API_KEY: "/tmp/AuthKey_ABC123.p8",
      APPLE_API_KEY_ID: "ABC123",
      APPLE_API_ISSUER: "00000000-0000-0000-0000-000000000000",
    });
    expect(cfg.mac.notarize).toBe(true);
    expect(cfg.mac.timestamp).toBeUndefined();
  });
});

describe("打包依赖检查脚本 check-packaged.mjs", () => {
  const checkPackagedUrl = new URL("../scripts/check-packaged.mjs", import.meta.url).href;

  it("提取静态、重导出和动态导入，并去重排序", async () => {
    const { extractExternalModules } = (await import(checkPackagedUrl)) as {
      extractExternalModules: (source: string) => string[];
    };

    const source = `
      import "zod";
      import { z } from "zod";
      import { streamText } from "ai";
      export { createOpenAI } from "@ai-sdk/openai";
      const updater = await import("electron-updater");
      const pty = await import(\`node-pty\`);
    `;

    expect(extractExternalModules(source)).toEqual([
      "@ai-sdk/openai",
      "ai",
      "electron-updater",
      "node-pty",
      "zod",
    ]);
  });

  it("过滤相对路径、绝对路径、Node 内置模块与 electron", async () => {
    const { extractExternalModules } = (await import(checkPackagedUrl)) as {
      extractExternalModules: (source: string) => string[];
    };

    const source = `
      import "./local.js";
      import "../parent.js";
      import "/abs/path.js";
      import fs from "node:fs";
      import path from "path";
      import { app } from "electron";
      import { createDeepSeek } from "@ai-sdk/deepseek";
    `;

    expect(extractExternalModules(source)).toEqual(["@ai-sdk/deepseek"]);
  });

  it("不把字符串、模板字符串、注释或对象方法调用误判为模块", async () => {
    const { extractExternalModules } = (await import(checkPackagedUrl)) as {
      extractExternalModules: (source: string) => string[];
    };

    const source = `
      const channels = {
        skillsImport: "skills:import",
        skillsRemove: "skills:remove",
      };
      const doc = 'from "fake-string-pkg" import("fake-dynamic-pkg")';
      const tpl = \`import "fake-template-pkg"\`;
      // import "fake-comment-pkg"
      obj.import("fake-method-pkg");
      import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
    `;

    expect(extractExternalModules(source)).toEqual(["@modelcontextprotocol/sdk/server/mcp.js"]);
  });
});
