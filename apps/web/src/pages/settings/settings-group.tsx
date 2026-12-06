import type { ReactNode } from "react";
import { Card, CardContent } from "../../components/ui/card.tsx";
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemTitle,
} from "../../components/ui/item.tsx";

export function SettingsGroup({
  id,
  title,
  action,
  className,
  children,
}: {
  id?: string;
  title: string;
  action?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  return (
    <section
      id={id}
      aria-label={title}
      className={className ? `flex flex-col gap-4 ${className}` : "flex flex-col gap-4"}
    >
      <div className="flex items-center justify-between gap-3">
        <h2 className="m-0 text-base font-medium">{title}</h2>
        {action && <div className="shrink-0">{action}</div>}
      </div>
      <Card className="gap-0 border border-border bg-muted py-0 ring-0">
        <CardContent className="divide-y divide-border">{children}</CardContent>
      </Card>
    </section>
  );
}

export function SettingRow({
  title,
  description,
  children,
}: {
  title: ReactNode;
  description: ReactNode;
  children: ReactNode;
}) {
  return (
    <Item className="gap-4 rounded-none border-0 px-0 py-3">
      <ItemContent className="min-w-40">
        <ItemTitle className="line-clamp-none">{title}</ItemTitle>
        <ItemDescription className="line-clamp-none">{description}</ItemDescription>
      </ItemContent>
      <ItemActions className="ml-auto shrink-0">{children}</ItemActions>
    </Item>
  );
}
