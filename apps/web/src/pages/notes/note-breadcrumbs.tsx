import { Fragment } from "react";
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "../../components/ui/breadcrumb.tsx";
import { useT } from "../../lib/i18n/index.ts";
import { PageIcon } from "./page-icon.tsx";
import { pageTitle } from "./page-tree.ts";

/** 顶部的面包屑：上级页面一路排过来，最后是当前这一页。点上级页面就打开它。 */
export function NoteBreadcrumbs({
  trail,
  onSelect,
}: {
  /** 从最外层到当前页：前面是上级页面，最后一个是当前页。 */
  trail: { id: string; title: string; icon?: string | null }[];
  onSelect: (id: string) => void;
}) {
  const { t } = useT();
  const current = trail.at(-1);
  const label = trail.map((page) => pageTitle(page.title)).join(" / ");
  return (
    <Breadcrumb aria-label={t("notes.breadcrumbs.aria")} className="min-w-0 flex-1" title={label}>
      <BreadcrumbList className="flex-nowrap gap-1 overflow-hidden">
        {trail.slice(0, -1).map((page) => (
          <Fragment key={page.id}>
            <BreadcrumbItem className="min-w-0 shrink">
              <BreadcrumbLink asChild>
                <button
                  type="button"
                  className="flex min-w-0 items-center gap-1.5 rounded-sm px-1 py-1 focus-visible:outline-2 focus-visible:outline-ring"
                  onClick={() => onSelect(page.id)}
                >
                  <PageIcon icon={page.icon} />
                  <span className="truncate">{pageTitle(page.title)}</span>
                </button>
              </BreadcrumbLink>
            </BreadcrumbItem>
            <BreadcrumbSeparator className="shrink-0">/</BreadcrumbSeparator>
          </Fragment>
        ))}
        {current && (
          <BreadcrumbItem className="min-w-12 flex-1">
            <BreadcrumbPage className="flex min-w-0 items-center gap-1.5">
              <PageIcon icon={current.icon} />
              <span className="truncate">{pageTitle(current.title)}</span>
            </BreadcrumbPage>
          </BreadcrumbItem>
        )}
      </BreadcrumbList>
    </Breadcrumb>
  );
}
