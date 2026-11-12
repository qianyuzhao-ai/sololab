/**
 * 把 tokens 里 iOS 要用的颜色生成 Xcode 的颜色资源（Asset Catalog 里的 .colorset）。
 *
 * iOS 只用品牌色、状态色、agent 身份色、diff 色，背景、文字这些用系统颜色（architecture.html 第 11 节）。
 * 每个颜色一个 .colorset 文件夹，里面的 Contents.json 同时写浅色和深色两个值，系统自动切换。
 * 品牌紫同时写进 AccentColor，它是整个 App 的强调色（按钮、开关、链接）。
 *
 * 导出脚本和测试共用这里的函数。
 */
import { readFileSync } from "node:fs";

const tokensDir = new URL("../tokens/", import.meta.url);

/**
 * iOS 要的颜色：按前缀挑。
 * 品牌紫（primary）不单独出一份：它就是 AccentColor，Swift 里用 Color.accentColor 或 .tint。
 * 单独出的话，资源名 primary 会跟 SwiftUI 自带的 Color.primary（主文字色）撞名，Xcode 报警告。
 */
const IOS_COLOR = /^(primary-foreground|on-agent|status-.+|agent-.+|diff-.+)$/;

/** iOS 工程的 Asset Catalog。 */
export const IOS_ASSETS_DIR = new URL(
  "../../../apps/ios/SoloLab/Assets.xcassets/",
  import.meta.url,
);
/** 输出到 Assets.xcassets 下的哪个文件夹。 */
export const IOS_COLORS_DIR = "Colors";
/** 整个 App 的强调色，Xcode 新建工程时自带这个名字。 */
const ACCENT = "AccentColor";

function readColors(file: string): Record<string, string> {
  const json = JSON.parse(readFileSync(new URL(file, tokensDir), "utf8")) as {
    color: Record<string, { $value?: string }>;
  };
  const out: Record<string, string> = {};
  for (const [key, token] of Object.entries(json.color)) {
    if (key.startsWith("$") || typeof token.$value !== "string") continue;
    out[key] = token.$value;
  }
  return out;
}

/** "#6b3ad6" 或 "#6b3ad6cc" 转成 Xcode colorset 的 components。 */
export function hexComponents(hex: string) {
  const m = /^#([0-9a-f]{6})([0-9a-f]{2})?$/i.exec(hex);
  if (!m?.[1]) throw new Error(`颜色格式不对：${hex}`);
  const rgb = m[1].toUpperCase();
  const alpha = m[2] ? (Number.parseInt(m[2], 16) / 255).toFixed(3) : "1.000";
  return {
    alpha,
    blue: `0x${rgb.slice(4, 6)}`,
    green: `0x${rgb.slice(2, 4)}`,
    red: `0x${rgb.slice(0, 2)}`,
  };
}

function colorset(light: string, dark: string): string {
  const entry = (hex: string) => ({
    color: { "color-space": "srgb", components: hexComponents(hex) },
    idiom: "universal",
  });
  const json = {
    colors: [
      entry(light),
      { appearances: [{ appearance: "luminosity", value: "dark" }], ...entry(dark) },
    ],
    info: { author: "sololab-tokens", version: 1 },
  };
  return `${JSON.stringify(json, null, 2)}\n`;
}

/**
 * 生成所有文件。key 是相对 Assets.xcassets 的路径，value 是文件内容。
 */
export function buildIosColors(): Map<string, string> {
  const light = readColors("color.light.json");
  const dark = readColors("color.dark.json");
  const files = new Map<string, string>();

  // 文件夹本身的 Contents.json：不当命名空间，Swift 里直接写 Color(.statusRunning)。
  files.set(
    `${IOS_COLORS_DIR}/Contents.json`,
    `${JSON.stringify({ info: { author: "sololab-tokens", version: 1 } }, null, 2)}\n`,
  );

  for (const key of Object.keys(light).sort()) {
    if (!IOS_COLOR.test(key)) continue;
    const darkValue = dark[key];
    const lightValue = light[key];
    if (!darkValue || !lightValue) throw new Error(`深色里缺颜色：${key}`);
    files.set(`${IOS_COLORS_DIR}/${key}.colorset/Contents.json`, colorset(lightValue, darkValue));
  }

  const primaryLight = light.primary;
  const primaryDark = dark.primary;
  if (!primaryLight || !primaryDark) throw new Error("缺少 primary 颜色");
  files.set(`${ACCENT}.colorset/Contents.json`, colorset(primaryLight, primaryDark));
  return files;
}
