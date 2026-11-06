import type { Meta, StoryObj } from "@storybook/react-vite";
import { Circle, CircleCheck, File, OctagonX } from "lucide-react";
import { Spinner } from "../../components/ui/spinner.tsx";
import {
  Trace,
  TraceCollapsible,
  TraceCollapsibleContent,
  TraceCollapsibleTrigger,
  TraceDescription,
  TraceIcon,
  TraceLine,
  TraceTitle,
} from "../../components/ui/trace.tsx";

const meta = { title: "shadcn/Trace 执行步骤", component: Trace } satisfies Meta<typeof Trace>;
export default meta;
type Story = StoryObj<typeof meta>;
function Example({
  open = false,
  status,
}: {
  open?: boolean;
  status?: "running" | "error" | "pending";
}) {
  return (
    <Trace className="w-96">
      <TraceCollapsible defaultOpen={open}>
        <TraceCollapsibleTrigger>
          <TraceLine status={status}>
            <TraceIcon>
              {status === "running" ? (
                <Spinner />
              ) : status === "error" ? (
                <OctagonX />
              ) : status === "pending" ? (
                <Circle />
              ) : (
                <CircleCheck />
              )}
            </TraceIcon>
            <TraceTitle>读取文件</TraceTitle>
            <TraceDescription>0.2s</TraceDescription>
          </TraceLine>
        </TraceCollapsibleTrigger>
        <TraceCollapsibleContent>已读取 3 个文件。</TraceCollapsibleContent>
      </TraceCollapsible>
    </Trace>
  );
}
export const Default: Story = { render: () => <Example /> };
export const Expanded: Story = { render: () => <Example open /> };
export const States: Story = {
  render: () => (
    <div className="flex flex-col gap-4">
      <Example />
      <Example status="running" />
      <Example status="pending" />
      <Example status="error" />
    </div>
  ),
};
export const StaticLine: Story = {
  render: () => (
    <Trace>
      <TraceLine>
        <TraceIcon>
          <File />
        </TraceIcon>
        <TraceTitle>读取文件</TraceTitle>
        <TraceDescription>0.2s</TraceDescription>
      </TraceLine>
    </Trace>
  ),
};
