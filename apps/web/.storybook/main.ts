import type { StorybookConfig } from "@storybook/react-vite";

const config: StorybookConfig = {
  stories: ["../src/**/*.stories.tsx"],
  framework: { name: "@storybook/react-vite", options: {} },
  core: {
    // 不往 Storybook 官方发使用统计
    disableTelemetry: true,
    // 不弹"新版本有什么更新"的提示
    disableWhatsNewNotifications: true,
  },
};

export default config;
