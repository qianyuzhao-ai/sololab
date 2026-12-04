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

  it("将 Grok 的长英文审批选项归一为简洁中文并保留原始提示", () => {
    const permission: PendingPermission = {
      requestId: "req-grok-1",
      sessionId: "sess-grok-1",
      toolCall: {
        toolCallId: "tc-grok-1",
        title: "Execute `rm -f /tmp/demo`",
        kind: "execute",
        rawInput: { variant: "Bash", command: "rm -f /tmp/demo" },
      },
      options: [
        {
          optionId: "always-allow",
          name: "Yes, and don't ask again for bash commands",
          kind: "allow_always",
        },
        { optionId: "allow-once", name: "Yes, proceed", kind: "allow_once" },
        {
          optionId: "reject-once",
          name: "No, and tell Grok what to do differently",
          kind: "reject_once",
        },
        {
          optionId: "reject-always",
          name: "No, and don't ask again for this command",
          kind: "reject_always",
        },
      ],
    };

    const html = renderToStaticMarkup(
      <ApprovalCard permission={permission} onRespond={async () => {}} />,
    );

    expect(html).toContain(">始终拒绝<");
    expect(html).toContain(">拒绝<");
    expect(html).toContain(">始终同意<");
    expect(html).toContain(">同意<");
    expect(html).toContain('title="Yes, proceed"');
    expect(html).toContain("rm -f /tmp/demo");
  });
});
