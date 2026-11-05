import type { Preview } from "@storybook/react-vite";
import "../src/styles.css";

type Theme = "system" | "light" | "dark";

/** 跟网页一样，用 <html data-theme> 切换深浅色；"跟随系统"就是不设这个属性。 */
function applyTheme(theme: Theme) {
  const root = document.documentElement;
  if (theme === "system") root.removeAttribute("data-theme");
  else root.setAttribute("data-theme", theme);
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
  },
  initialGlobals: { theme: "system" },
  decorators: [
    (Story, context) => {
      applyTheme(context.globals.theme as Theme);
      return <Story />;
    },
  ],
  parameters: {
    layout: "padded",
    // 背景色交给 token（body 是 bg-background），不用 Storybook 自带的背景切换
    backgrounds: { disable: true },
  },
};

export default preview;
