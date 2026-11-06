import { Link } from "@tanstack/react-router";
import { ChevronLeftIcon } from "lucide-react";
import type { ReactNode } from "react";
import { StepIndicator } from "../../components/step-indicator.tsx";
import { ONBOARDING_STEPS, type OnboardingPath } from "../../lib/onboarding.ts";

export interface OnboardingFrameProps {
  /** 第几步（1–4）。完成页不传，不显示进度条。 */
  step?: number;
  /** 左上角返回到哪。第一步没有。 */
  back?: OnboardingPath;
  children: ReactNode;
}

/** 引导页的外壳：整屏居中，顶上进度条，左上角返回，内容宽 480。 */
export function OnboardingFrame({ step, back, children }: OnboardingFrameProps) {
  return (
    <main className="relative flex min-h-dvh flex-col items-center px-4 pt-20 pb-12">
      {back && (
        <Link
          to={back}
          aria-label="返回上一步"
          className="absolute top-6 left-6 flex size-9 items-center justify-center rounded-full text-muted-foreground hover:bg-accent hover:text-foreground"
        >
          <ChevronLeftIcon size={20} aria-hidden="true" />
        </Link>
      )}
      {step && (
        <div className="absolute top-8">
          <StepIndicator current={step} steps={ONBOARDING_STEPS} />
        </div>
      )}
      <div className="my-auto flex w-full max-w-[480px] flex-col gap-4">{children}</div>
    </main>
  );
}

/** 页面标题和一句说明。 */
export function OnboardingHeading({ title, subtitle }: { title: string; subtitle: string }) {
  return (
    <div className="flex flex-col gap-1.5">
      <h1 className="m-0 text-2xl font-semibold">{title}</h1>
      <p className="m-0 text-muted-foreground">{subtitle}</p>
    </div>
  );
}
