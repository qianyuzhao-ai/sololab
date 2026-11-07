import type { Meta, StoryObj } from "@storybook/react-vite";
import { SkillCard } from "./skill-card.tsx";

const skill = {
  id: "50259c94-5401-466e-8e1f-65f267535924",
  name: "weekly-report",
  description: "整理进展、风险和下周安排。",
  enabled: true,
  hasScripts: false,
  agentCount: 1,
  updatedAt: 0,
};
const meta = {
  title: "组件/SkillCard",
  component: SkillCard,
  args: { skill, onEdit: () => {}, onToggle: () => {}, onRemove: () => {} },
  decorators: [
    (Story) => (
      <ul className="m-0 list-none p-0">
        <Story />
      </ul>
    ),
  ],
} satisfies Meta<typeof SkillCard>;
export default meta;
type Story = StoryObj<typeof meta>;
export const Enabled: Story = {};
export const ScriptReference: Story = {
  args: { skill: { ...skill, hasScripts: true, enabled: false } },
};
