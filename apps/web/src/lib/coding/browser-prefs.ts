import { t } from "../i18n/index.ts";

/** 内置浏览器的显示选项，存在本机。单独放一个文件，对话区判断要不要拦链接时不用加载整个浏览器面板。 */
export type Viewport = "responsive" | "1280x800" | "1024x768" | "phone" | "tablet";
export const VIEWPORTS: {
  value: Viewport;
  label: string;
  note?: string;
  size?: [number, number];
}[] = [
  {
    value: "responsive",
    get label() {
      return t("coding.browser.viewport.responsive");
    },
  },
  { value: "1280x800", label: "1280 × 800", note: "16:10", size: [1280, 800] },
  { value: "1024x768", label: "1024 × 768", note: "4:3", size: [1024, 768] },
  {
    value: "phone",
    get label() {
      return t("coding.browser.viewport.phone");
    },
    note: "375 × 812",
    size: [375, 812],
  },
  {
    value: "tablet",
    get label() {
      return t("coding.browser.viewport.tablet");
    },
    note: "768 × 1024",
    size: [768, 1024],
  },
];

export type BrowserPrefs = { viewport: Viewport; openLinksInBrowser: boolean };
export const BROWSER_PREFS_KEY = "sololab.coding.browser";
const DEFAULT_PREFS: BrowserPrefs = { viewport: "responsive", openLinksInBrowser: true };

export function readBrowserPrefs(): BrowserPrefs {
  try {
    const saved = JSON.parse(localStorage.getItem(BROWSER_PREFS_KEY) ?? "null");
    return {
      viewport: VIEWPORTS.some((item) => item.value === saved?.viewport)
        ? saved.viewport
        : DEFAULT_PREFS.viewport,
      openLinksInBrowser:
        typeof saved?.openLinksInBrowser === "boolean"
          ? saved.openLinksInBrowser
          : DEFAULT_PREFS.openLinksInBrowser,
    };
  } catch {
    return DEFAULT_PREFS;
  }
}
