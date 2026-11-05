import type { StorybookConfig } from "@storybook/react-vite";

const config: StorybookConfig = {
  addons: [
    {
      name: "addon-storybook-sync",
      options: {
        port: Number(process.env.WEBSTORM_ADDON_STORYBOOK_SYNC_PORT) || undefined,
      },
    },
  ],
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
