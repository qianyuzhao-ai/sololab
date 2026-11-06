import type { Meta, StoryObj } from "@storybook/react-vite";
import {
  CodeBlock,
  CodeBlockActions,
  CodeBlockContent,
  CodeBlockCopyButton,
  CodeBlockHeader,
  CodeBlockLine,
  CodeBlockTitle,
} from "../../components/ui/code-block.tsx";

const meta = { title: "shadcn/Code Block 代码块", component: CodeBlock } satisfies Meta<
  typeof CodeBlock
>;
export default meta;
type Story = StoryObj<typeof meta>;
const lines = ["const a = 1", "const b = 2", "const old = 0", "console.log(a + b)"];
const code = lines.join("\n");
function Example({
  size = "default",
  variant = "default",
  numbered = false,
}: {
  size?: "default" | "sm";
  variant?: "default" | "destructive";
  numbered?: boolean;
}) {
  return (
    <CodeBlock className="w-96" size={size} variant={variant}>
      <CodeBlockHeader>
        <CodeBlockTitle>example.ts</CodeBlockTitle>
        <CodeBlockActions>
          <CodeBlockCopyButton value={code} />
        </CodeBlockActions>
      </CodeBlockHeader>
      <CodeBlockContent lineNumbers={numbered}>
        {(["default", "added", "removed", "highlighted"] as const).map((variant, index) => (
          <CodeBlockLine key={variant} variant={variant}>
            {lines[index]}
          </CodeBlockLine>
        ))}
      </CodeBlockContent>
    </CodeBlock>
  );
}
export const Default: Story = { render: () => <Example /> };
export const LineVariants: Story = { render: () => <Example numbered /> };
export const Small: Story = { render: () => <Example size="sm" numbered /> };
export const Destructive: Story = { render: () => <Example variant="destructive" numbered /> };
