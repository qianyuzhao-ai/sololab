import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { LaunchSplash } from "./launch-splash.tsx";
import { Button } from "./ui/button.tsx";

const meta = {
  title: "组件/启动动画页",
  component: LaunchSplash,
  parameters: {
    layout: "fullscreen",
  },
} satisfies Meta<typeof LaunchSplash>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Connecting: Story = {
  args: {
    stage: "connecting",
    className: "relative h-[520px]",
  },
};

export const LoadingSessions: Story = {
  args: {
    stage: "loadingSessions",
    className: "relative h-[520px]",
  },
};

export const SlowWithSkip: Story = {
  args: {
    stage: "loadingSessions",
    showSkipAction: true,
    onSkip: () => {},
    className: "relative h-[520px]",
  },
};

export const InteractiveTransition: Story = {
  args: {
    stage: "connecting",
  },
  render: () => {
    const [stage, setStage] = useState<"connecting" | "loadingSessions">("connecting");
    const [exiting, setExiting] = useState(false);
    const [done, setDone] = useState(false);

    const replay = () => {
      setDone(false);
      setExiting(false);
      setStage("connecting");
    };

    const triggerExit = () => {
      setExiting(true);
      setTimeout(() => setDone(true), 320);
    };

    return (
      <div className="relative flex h-[540px] flex-col items-center justify-center gap-4 bg-background text-foreground">
        <p className="text-sm text-muted-foreground">这里模拟底下已经就绪的工作台页面</p>
        <div className="flex gap-2">
          <Button type="button" variant="outline" size="sm" onClick={replay}>
            重播启动动画
          </Button>
        </div>

        {!done && (
          <LaunchSplash
            stage={stage}
            exiting={exiting}
            showSkipAction
            onSkip={triggerExit}
            className="absolute"
          />
        )}

        {!done && (
          <div className="absolute right-4 bottom-4 z-50 flex gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() =>
                setStage((current) => (current === "connecting" ? "loadingSessions" : "connecting"))
              }
            >
              切换阶段（当前：{stage === "connecting" ? "连接中" : "读对话"}）
            </Button>
            <Button type="button" size="sm" onClick={triggerExit}>
              模拟读取完成
            </Button>
          </div>
        )}
      </div>
    );
  },
};
