import { Fragment } from "react";
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "../../components/ui/breadcrumb.tsx";
import { pageTitle } from "./page-tree.ts";

/** 顶部的面包屑：上级页面一路排过来，最后是当前这一页。点上级页面就打开它。 */
export function NoteBreadcrumbs({
  trail,
  onSelect,
}: {
  /** 从最外层到当前页：前面是上级页面，最后一个是当前页。 */
  trail: { id: string; title: string }[];
  onSelect: (id: string) => void;
}) {
  const current = trail.at(-1);
  const label = trail.map((page) => pageTitle(page.title)).join(" / ");
  return (
    <Breadcrumb aria-label="页面位置" className="min-w-0 flex-1" title={label}>
      <BreadcrumbList className="flex-nowrap gap-1 overflow-hidden">
        {trail.slice(0, -1).map((page) => (
          <Fragment key={page.id}>
            <BreadcrumbItem className="min-w-0 shrink">
              <BreadcrumbLink asChild>
                <button
                  type="button"
                  className="truncate rounded-sm px-1 py-1 focus-visible:outline-2 focus-visible:outline-ring"
                  onClick={() => onSelect(page.id)}
                >
                  {pageTitle(page.title)}
                </button>
              </BreadcrumbLink>
            </BreadcrumbItem>
            <BreadcrumbSeparator className="shrink-0">/</BreadcrumbSeparator>
          </Fragment>
        ))}
        {current && (
          <BreadcrumbItem className="min-w-12 flex-1">
            <BreadcrumbPage className="truncate">{pageTitle(current.title)}</BreadcrumbPage>
          </BreadcrumbItem>
        )}
      </BreadcrumbList>
    </Breadcrumb>
  );
}
