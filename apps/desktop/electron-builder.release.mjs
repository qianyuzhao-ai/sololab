/**
 * GitHub Actions 正式打包配置（产出 Apple Silicon dmg + zip，并按环境凭据决定签名与公证）。
 *
 * 与本机快速迭代配置 electron-builder.json 的差异：
 * 1. 保留同一套 files / extraResources / asarUnpack / entitlements / icon；
 * 2. 去掉本机加速用的 timestamp: "none"（正式签名和公证必须走 Apple 默认时间戳）；
 * 3. 输出 arm64 的 dmg + zip，其中 dmg 不单独签名（app-builder-lib 要求与公证兼容）；
 * 4. 仅在完整配置证书和密码与 App Store Connect API Key 时启用 notarize。
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const baseConfigPath = fileURLToPath(new URL("./electron-builder.json", import.meta.url));
const baseConfig = JSON.parse(readFileSync(baseConfigPath, "utf8"));

export function buildReleaseConfig(env = process.env) {
  const hasSigning = Boolean(env.CSC_LINK?.trim() && env.CSC_KEY_PASSWORD?.trim());
  const hasNotarize =
    hasSigning &&
    Boolean(
      env.APPLE_API_KEY?.trim() && env.APPLE_API_KEY_ID?.trim() && env.APPLE_API_ISSUER?.trim(),
    );

  // 正式打包不能沿用本机的 timestamp: "none"，移除后让 codesign 使用默认时间戳服务器。
  const { timestamp: _omitTimestamp, ...macBase } = baseConfig.mac ?? {};

  return {
    ...baseConfig,
    mac: {
      ...macBase,
      target: [
        { target: "dmg", arch: ["arm64"] },
        { target: "zip", arch: ["arm64"] },
      ],
      // biome-ignore lint/suspicious/noTemplateCurlyInString: electron-builder artifactName 宏语法
      artifactName: "SoloLab-${version}-${arch}.${ext}",
      notarize: hasNotarize,
    },
    dmg: {
      // biome-ignore lint/suspicious/noTemplateCurlyInString: electron-builder dmg title 宏语法
      title: "SoloLab ${version}",
      // biome-ignore lint/suspicious/noTemplateCurlyInString: electron-builder artifactName 宏语法
      artifactName: "SoloLab-${version}-${arch}.${ext}",
      // 仅签名并公证内部的 .app；不对 dmg 外壳签名以免与公证冲突。
      sign: false,
    },
    publish: [
      {
        provider: "github",
        owner: "qianyuzhao-ai",
        repo: "sololab",
        releaseType: "draft",
      },
    ],
  };
}

export default function loadReleaseConfig() {
  return buildReleaseConfig(process.env);
}
