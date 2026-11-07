import type { Meta, StoryObj } from "@storybook/react-vite";
import { LocalMcpConfirm } from "./local-mcp-confirm.tsx";

const meta = {
  title: "组件/LocalMcpConfirm",
  component: LocalMcpConfirm,
  args: {
    call: {
      type: "local.call",
      callId: "12ae24a3-ab28-4583-a46b-703d94d3abb3",
      serverId: "36cd19e4-680d-4875-b54f-76fda20e1757",
      revision: "71c2ab06-708f-4eaa-8a20-de1d2b8cd129",
      agentName: "管家",
      tool: "write_file",
      args: { path: "/tmp/sololab-check/note.txt", content: "验收样本" },
      confirm: true,
    },
    onAnswer: () => {},
  },
} satisfies Meta<typeof LocalMcpConfirm>;
export default meta;
export const Default: StoryObj<typeof meta> = {};
