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
      className={className ? `flex flex-col gap-2 ${className}` : "flex flex-col gap-2"}
    >
      <div className="flex items-center justify-between gap-3 px-0.5">
        <h2 className="m-0 text-xs font-semibold text-muted-foreground">{title}</h2>
        {action && <div className="shrink-0">{action}</div>}
      </div>
      <Card className="gap-0 overflow-hidden rounded-xl border border-border/75 bg-surface-elevated/60 py-0 shadow-none ring-0">
        <CardContent className="divide-y divide-border/60 px-0">{children}</CardContent>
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
  description?: ReactNode;
  children: ReactNode;
}) {
  return (
    <Item className="gap-4 rounded-none border-0 px-4 py-3">
      <ItemContent className="min-w-40 gap-0.5">
        <ItemTitle className="line-clamp-none text-[13px] font-medium">{title}</ItemTitle>
        {description && (
          <ItemDescription className="line-clamp-none text-xs leading-relaxed">
            {description}
          </ItemDescription>
        )}
      </ItemContent>
      <ItemActions className="ml-auto shrink-0">{children}</ItemActions>
    </Item>
  );
}
