import type { PendingPermission } from "@sololab/desktop/api";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ApprovalCard } from "../src/pages/coding/coding-approval.tsx";

describe("ACP ApprovalCard", () => {
  it("渲染命令详情、位置以及按习惯排好顺序的审批按钮", () => {
    const permission: PendingPermission = {
      requestId: "req-1",
      sessionId: "sess-1",
      toolCall: {
        toolCallId: "tc-1",
        title: "运行测试",
        kind: "execute",
        rawInput: { command: "pnpm test" },
        locations: [{ path: "/repo/package.json", line: 10 }],
      },
      options: [
        { optionId: "opt-allow", name: "Allow once", kind: "allow_once" },
        { optionId: "opt-always", name: "Allow always", kind: "allow_always" },
        { optionId: "opt-reject", name: "Reject once", kind: "reject_once" },
      ],
    };

    const html = renderToStaticMarkup(
      <ApprovalCard permission={permission} onRespond={async () => {}} />,
    );

    expect(html).toContain("允许运行命令？");
    expect(html).toContain("pnpm test");
    expect(html).toContain("/repo/package.json:10");
    const rejectPos = html.indexOf("拒绝");
    const alwaysPos = html.indexOf("始终同意");
    const allowPos = html.indexOf(">同意<");
    expect(rejectPos).toBeGreaterThan(-1);
    expect(alwaysPos).toBeGreaterThan(rejectPos);
    expect(allowPos).toBeGreaterThan(alwaysPos);
  });
});
