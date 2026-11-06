import { Link } from "@tanstack/react-router";
import { McpSection } from "./mcp-section.tsx";

export type CustomizeTab = "mcp" | "skill";

/**
 * 偏好设置 → 自定义：给整个应用接的能力（架构文档 v0.10 第 7 节）。
 * agent 只拿使用权限，在各自的编辑页里勾。两栏：Skill、MCP；地址上带 ?tab=，刷新不丢。
 */
export function CustomizePage({ tab }: { tab: CustomizeTab }) {
  return (
    <div className="flex flex-col gap-5">
      <header className="flex flex-col gap-1">
        <h1 className="m-0 text-2xl font-semibold">自定义</h1>
        <p className="m-0 text-muted-foreground">
          接给整个应用的能力。哪个 agent 能用，在它的编辑页里单独勾选。
        </p>
      </header>
      <nav aria-label="自定义" className="flex gap-1 border-border border-b">
        <TabLink tab="skill" current={tab}>
          Skill
        </TabLink>
        <TabLink tab="mcp" current={tab}>
          MCP
        </TabLink>
      </nav>
      {tab === "mcp" ? (
        <McpSection />
      ) : (
        <div className="rounded-lg bg-muted p-6 text-center">
          <p className="m-0 text-lg">Skill（即将支持）</p>
          <p className="mt-2 mb-0 text-muted-foreground">
            Skill 是一份写好的做事说明，按需交给 agent。做好以后也在这里统一管理，按 agent 授权。
          </p>
        </div>
      )}
    </div>
  );
}

function TabLink({
  tab,
  current,
  children,
}: {
  tab: CustomizeTab;
  current: CustomizeTab;
  children: string;
}) {
  const active = tab === current;
  return (
    <Link
      to="/settings/customize"
      search={{ tab }}
      aria-current={active ? "page" : undefined}
      className={`-mb-px border-b-2 px-3 py-2 no-underline ${
        active
          ? "border-primary text-foreground"
          : "border-transparent text-muted-foreground hover:text-foreground"
      }`}
    >
      {children}
    </Link>
  );
}
