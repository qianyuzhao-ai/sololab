import { useNavigate } from "@tanstack/react-router";
import { AgentAvatar } from "../../components/agent-avatar.tsx";
import { Button } from "../../components/button.tsx";
import { OnboardingFrame } from "./frame.tsx";

const STEPS = [
  ["接一个模型", "用你自己的 API Key，DeepSeek、OpenAI、Claude 或中转站都行"],
  ["说说你自己", "称呼、背景、偏好，agent 会按你的习惯回答"],
  ["创建第一个 agent", "起个名字、挑个颜色、定个性格"],
] as const;

/** 引导第 1 步：欢迎。 */
export function WelcomePage() {
  const navigate = useNavigate();
  return (
    <OnboardingFrame step={1}>
      <div className="flex items-end justify-center gap-3 pb-3" aria-hidden="true">
        <AgentAvatar color="green" size="l" />
        <AgentAvatar color="blue" size="l" />
        <AgentAvatar color="purple" size="xl" primary />
        <AgentAvatar color="red" size="l" />
        <AgentAvatar color="orange" size="m" />
      </div>
      <div className="flex flex-col items-center gap-1.5 text-center">
        <h1 className="m-0 text-headline font-semibold">欢迎来到 SoloLab</h1>
        <p className="m-0 text-fg-muted">先花两分钟设置一下，接下来三步：</p>
      </div>
      <ol className="m-0 mt-2 flex list-none flex-col gap-2.5 p-0">
        {STEPS.map(([title, detail], i) => (
          <li key={title} className="flex items-center gap-3.5 rounded-lg bg-surface px-4 py-3.5">
            <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-accent-soft text-footnote">
              {i + 1}
            </span>
            <span className="flex flex-col gap-0.5">
              <span className="text-body">{title}</span>
              <span className="text-footnote text-fg-muted">{detail}</span>
            </span>
          </li>
        ))}
      </ol>
      <Button block className="mt-3" onClick={() => navigate({ to: "/onboarding/provider" })}>
        开始设置
      </Button>
    </OnboardingFrame>
  );
}
