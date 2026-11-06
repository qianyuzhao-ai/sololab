/**
 * 把 tokens/*.json 转成 CSS。导出脚本和测试共用这里的函数。
 *
 * 输出两个文件：
 * - tokens.css：所有 token 的 CSS 变量（--sl-*），带深浅色切换
 * - tailwind-theme.css：把 token 映射成 Tailwind 的主题变量，比如 bg-muted、text-muted-foreground
 */
import { readFileSync } from "node:fs";
import StyleDictionary from "style-dictionary";

const tokensDir = new URL("../tokens/", import.meta.url);
const path = (name: string) => new URL(name, tokensDir).pathname;

const HEADER = "/* 由 packages/tokens 自动生成，不要手改。改 tokens/*.json 后跑 pnpm build。 */\n";

interface TokenInfo {
  /** CSS 变量名（不带 --），比如 sl-color-bg */
  name: string;
  /** token 路径，比如 ["color", "bg"] */
  path: string[];
}

async function render(sources: string[], selector: string) {
  const sd = new StyleDictionary({
    source: sources,
    log: { verbosity: "silent" },
    platforms: {
      css: {
        transformGroup: "css",
        prefix: "sl",
        files: [
          {
            destination: "unused.css",
            format: "css/variables",
            options: { selector, showFileHeader: false, outputReferences: false },
          },
        ],
      },
    },
  });
  const [file] = await sd.formatPlatform("css");
  const { allTokens } = await sd.getPlatformTokens("css");
  return {
    css: String(file?.output ?? "").trim(),
    tokens: allTokens.map((t): TokenInfo => ({ name: t.name, path: t.path })),
  };
}

/** 读出一个颜色文件里的所有 key，比如 ["bg", "surface", ...] */
function colorKeys(file: string): string[] {
  const json = JSON.parse(readFileSync(path(file), "utf8")) as { color: Record<string, unknown> };
  return Object.keys(json.color)
    .filter((k) => !k.startsWith("$"))
    .sort();
}

/** 比较深浅色两份颜色的 key，返回各自多出来的。两个都为空才算对得上。 */
export function diffColorModes(light: string[], dark: string[]) {
  return {
    onlyLight: light.filter((k) => !dark.includes(k)),
    onlyDark: dark.filter((k) => !light.includes(k)),
  };
}

/** 深浅色两份颜色的 key 必须一模一样，不然某个模式下会缺颜色。 */
export function checkColorModes(): void {
  const { onlyLight, onlyDark } = diffColorModes(
    colorKeys("color.light.json"),
    colorKeys("color.dark.json"),
  );
  if (onlyLight.length || onlyDark.length) {
    throw new Error(
      `深浅色的颜色对不上。只在浅色里有：${onlyLight.join(", ") || "无"}；只在深色里有：${onlyDark.join(", ") || "无"}`,
    );
  }
}

const indent = (css: string) =>
  css
    .split("\n")
    .map((line) => (line ? `  ${line}` : line))
    .join("\n");

export async function buildTokensCss(): Promise<{ tokensCss: string; tailwindCss: string }> {
  checkColorModes();

  const light = await render([path("base.json"), path("color.light.json")], ":root");
  const darkAuto = await render([path("color.dark.json")], ':root:not([data-theme="light"])');
  const darkManual = await render([path("color.dark.json")], ':root[data-theme="dark"]');

  const tokensCss = [
    HEADER,
    "/* 浅色 + 和深浅色无关的 token */",
    light.css,
    "",
    "/* 深色：跟随系统设置。用户手动选了浅色（data-theme=light）时不生效。 */",
    "@media (prefers-color-scheme: dark) {",
    indent(darkAuto.css),
    "}",
    "",
    "/* 深色：用户手动选了深色 */",
    darkManual.css,
    "",
    buildShadcnAliases(light.tokens),
    "",
  ].join("\n");

  const tailwindCss = [HEADER, buildTailwindTheme(light.tokens), ""].join("\n");
  return { tokensCss, tailwindCss };
}

/**
 * shadcn/ui 的组件代码里有少数地方直接写 var(--primary)、var(--radius) 这种原始变量名，
 * 不走 Tailwind class。这里给每个颜色起一个同名别名，指向我们的 --sl-* 变量。
 * --radius 是 shadcn 的圆角基准，对应我们的 lg。
 */
function buildShadcnAliases(tokens: TokenInfo[]): string {
  const lines = tokens
    .filter((t) => t.path[0] === "color")
    .map((t) => `  --${t.path.slice(1).join("-")}: var(--${t.name});`);
  return [
    "/* shadcn/ui 的原始变量名（var(--primary) 这种），指向上面的 token */",
    ":root {",
    ...lines,
    "  --radius: var(--sl-radius-lg);",
    "}",
  ].join("\n");
}

/**
 * 生成 Tailwind 主题。
 * 先用 `--color-*: initial` 这类写法清空 Tailwind 自带的颜色、圆角等，
 * 这样代码里只能用我们的 token，写不出 bg-blue-500 这种设计稿里没有的值。
 */
function buildTailwindTheme(tokens: TokenInfo[]): string {
  const lines: string[] = [];
  const add = (group: string, tailwindPrefix: string) => {
    for (const t of tokens.filter((t) => t.path[0] === group)) {
      lines.push(`  --${tailwindPrefix}-${t.path.slice(1).join("-")}: var(--${t.name});`);
    }
  };

  lines.push("  /* 颜色：bg-muted、text-muted-foreground、border-border …… */");
  lines.push("  --color-*: initial;");
  lines.push("  --color-transparent: transparent;");
  lines.push("  --color-current: currentColor;");
  add("color", "color");

  lines.push("", "  /* 字体：font-sans、font-mono */");
  lines.push("  --font-*: initial;");
  add("font", "font");

  lines.push("", "  /* 字号：text-base、text-xs …… 每级自动带上 leading 里的行高 */");
  lines.push("  --text-*: initial;");
  for (const t of tokens.filter((t) => t.path[0] === "text")) {
    const key = t.path.slice(1).join("-");
    lines.push(`  --text-${key}: var(--${t.name});`);
    const leading = tokens.find(
      (l) => l.path[0] === "leading" && l.path.slice(1).join("-") === key,
    );
    if (leading) lines.push(`  --text-${key}--line-height: var(--${leading.name});`);
  }

  lines.push("", "  /* 间距：p-4 = 4 × 4px = 16px，跟 4pt 网格一一对应 */");
  lines.push("  --spacing: var(--sl-space-unit);");

  lines.push("", "  /* 圆角：rounded-md、rounded-bubble …… */");
  lines.push("  --radius-*: initial;");
  add("radius", "radius");

  return `@theme inline {\n${lines.join("\n")}\n}`;
}
