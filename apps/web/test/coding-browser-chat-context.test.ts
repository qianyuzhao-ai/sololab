import { describe, expect, it } from "vitest";
import {
  formatPickedElementForChat,
  formatScreenshotForChat,
} from "../src/lib/coding/browser-chat-context.ts";

describe("内置浏览器发往对话的元素与截图上下文格式化", () => {
  it("包含页面、框架组件名、源码行号、选择器、尺寸与关键样式", () => {
    const prompt = formatPickedElementForChat({
      pageUrl: "http://localhost:5173/pricing",
      tag: "button",
      classes: ["btn", "btn-primary"],
      selector: "#hero-cta",
      text: "立即开始",
      htmlPreview: '<button id="hero-cta" class="btn btn-primary">',
      rect: { x: 120, y: 340, width: 148, height: 44 },
      styles: {
        display: "inline-flex",
        padding: "10px 18px",
        fontSize: "14px",
        borderRadius: "8px",
      },
      componentName: "PricingHero",
      sourceFile: "src/components/pricing-hero.tsx",
      sourceLine: 42,
    });
    expect(prompt).toContain("http://localhost:5173/pricing");
    expect(prompt).toContain("`<PricingHero>`");
    expect(prompt).toContain("`src/components/pricing-hero.tsx:42`");
    expect(prompt).toContain("`#hero-cta`");
    expect(prompt).toContain("148 × 44 px");
    expect(prompt).toContain("borderRadius: 8px");
  });

  it("格式化整页截图附带视口尺寸与网址", () => {
    const text = formatScreenshotForChat({
      path: "/tmp/shot.png",
      pageUrl: "http://localhost:3000/",
      width: 780,
      height: 1688,
      viewportWidth: 390,
      viewportHeight: 844,
    });
    expect(text).toContain("390 × 844");
    expect(text).toContain("http://localhost:3000/");
  });
});
