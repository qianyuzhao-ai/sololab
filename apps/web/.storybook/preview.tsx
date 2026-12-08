import type { LocalePreference } from "@sololab/desktop/api";
import type { Preview } from "@storybook/react-vite";
import "../src/styles.css";
import { getPreferences, setPreferences } from "../src/lib/preferences.ts";
import { initAutoHideScrollbars } from "../src/lib/scrollbar.ts";

if (typeof document !== "undefined") {
  initAutoHideScrollbars();
}

type Theme = "system" | "light" | "dark";

/** 跟网页一样，深色就给 <html> 加 .dark；"跟随系统"看系统当前的深浅色。 */
function applyTheme(theme: Theme) {
  const systemDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
  document.documentElement.classList.toggle(
    "dark",
    theme === "dark" || (theme === "system" && systemDark),
  );
}

const preview: Preview = {
  globalTypes: {
    theme: {
      description: "深浅色",
      toolbar: {
        title: "主题",
        icon: "mirror",
        items: [
          { value: "system", title: "跟随系统" },
          { value: "light", title: "浅色" },
          { value: "dark", title: "深色" },
        ],
        dynamicTitle: true,
      },
    },
    locale: {
      description: "界面语言",
      toolbar: {
        title: "语言",
        icon: "globe",
        items: [
          { value: "zh-CN", title: "简体中文" },
          { value: "en", title: "English" },
          { value: "system", title: "跟随系统" },
        ],
        dynamicTitle: true,
      },
    },
  },
  initialGlobals: { theme: "system", locale: "zh-CN" },
  decorators: [
    (Story, context) => {
      applyTheme(context.globals.theme as Theme);
      const nextLocale = (context.globals.locale as LocalePreference | undefined) ?? "zh-CN";
      if (getPreferences().locale !== nextLocale) {
        setPreferences({ locale: nextLocale });
      }
      return <Story />;
    },
  ],
  parameters: {
    layout: "padded",
    // 背景色交给主题（body 是 bg-background），不用 Storybook 自带的背景切换
    backgrounds: { disable: true },
  },
};

export default preview;
