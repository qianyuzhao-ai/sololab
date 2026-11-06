import { useQuery } from "@tanstack/react-query";
import { useNavigate, useRouter } from "@tanstack/react-router";
import { AgentAvatar } from "../../components/agent-avatar.tsx";
import { Button } from "../../components/ui/button.tsx";
import { accountApi } from "../../lib/api.ts";
import { OnboardingFrame } from "./frame.tsx";

/** 引导完成：大头像加一句话，进入对话。 */
export function DonePage() {
  const navigate = useNavigate();
  const router = useRouter();
  const { data: agents } = useQuery({ queryKey: ["agents"], queryFn: accountApi.agents });
  const primary = agents?.find((a) => a.isPrimary);

  return (
    <OnboardingFrame>
      <div className="flex flex-col items-center gap-3 text-center">
        {primary && <AgentAvatar color={primary.color} size="xl" primary />}
        <h1 className="m-0 mt-2 text-2xl font-semibold">
          {primary ? `${primary.name}准备好了` : "准备好了"}
        </h1>
        <p className="m-0 text-muted-foreground">跟它说说你今天想做什么吧。</p>
        <Button
          onClick={async () => {
            await router.invalidate();
            await navigate({ to: "/" });
          }}
          className="mt-4 px-10"
          type="button"
        >
          开始对话
        </Button>
      </div>
    </OnboardingFrame>
  );
}
