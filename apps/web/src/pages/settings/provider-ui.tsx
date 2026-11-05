import type { ProviderView } from "@sololab/protocol";
import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";

export const panelClass = "flex flex-col gap-4 rounded-lg bg-surface p-5";
export function ProviderBreadcrumb({
  provider,
  model,
}: {
  provider?: ProviderView;
  model?: string;
}) {
  return (
    <nav
      aria-label="当前位置"
      className="flex min-w-0 flex-wrap items-center gap-2 text-footnote text-fg-muted"
    >
      <Link to="/settings/providers" className="hover:text-fg">
        模型配置
      </Link>
      {provider && (
        <>
          <span>/</span>
          <Link
            to="/settings/providers/$providerId"
            params={{ providerId: provider.id }}
            search={{ tab: model ? "models" : "connection" }}
            className="hover:text-fg"
          >
            {provider.name}
          </Link>
        </>
      )}
      {model && (
        <>
          <span>/</span>
          <span className="break-all">{model}</span>
        </>
      )}
    </nav>
  );
}
export function PageHeading({
  title,
  description,
  action,
}: {
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <header className="flex flex-wrap items-center justify-between gap-4">
      <div className="flex min-w-0 flex-col gap-1">
        <h1 className="m-0 break-words text-headline font-semibold">{title}</h1>
        <p className="m-0 text-footnote text-fg-muted">{description}</p>
      </div>
      {action}
    </header>
  );
}
export function DetailRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-1 gap-2 py-2 text-footnote sm:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
      <dt className="text-fg-muted">{label}</dt>
      <dd className="m-0 min-w-0 break-words">{children}</dd>
    </div>
  );
}
export function Capability({ value }: { value: boolean | null | undefined }) {
  return (
    <span className={value === true ? "text-status-done" : "text-fg-muted"}>
      {value === true ? "支持" : value === false ? "不支持" : "未知"}
    </span>
  );
}
export function formatTokens(n: number | null | undefined) {
  return n
    ? n >= 1_048_576 && n % 1_048_576 === 0
      ? `${n / 1_048_576}M`
      : n >= 1024 && n % 1024 === 0
        ? `${n / 1024}K`
        : n.toLocaleString("zh-CN")
    : "未知";
}
