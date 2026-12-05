import type { Meta, StoryObj } from "@storybook/react-vite";
import { AgentIcon, ModelIcon } from "./provider-icon.tsx";

const meta: Meta = {
  title: "Components/ProviderIcon",
};

export default meta;
type Story = StoryObj;

export const Agents: Story = {
  render: () => (
    <div className="flex flex-wrap items-center gap-4 p-4 text-sm">
      {(["agy", "grok", "claude", "codex", "pi", "custom"] as const).map((id) => (
        <span key={id} className="inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1">
          <AgentIcon presetId={id} />
          <span>{id}</span>
        </span>
      ))}
    </div>
  ),
};

export const Models: Story = {
  render: () => (
    <div className="flex flex-wrap items-center gap-4 p-4 text-sm">
      {[
        { id: "gemini-4-neon", name: "Gemini 4 Neon" },
        { id: "gemini-pro-orchestrator-neon", name: "Orchestrator (Neon)" },
        { id: "claude-opus-5-5", name: "Claude Opus 5.5" },
        { id: "grok-4.7", name: "Grok 4.7" },
        { id: "gpt-5-codex", name: "GPT-5 Codex" },
        { id: "deepseek/deepseek-v4-pro", name: "DeepSeek V4 Pro" },
      ].map((m) => (
        <span key={m.id} className="inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1">
          <ModelIcon modelId={m.id} modelName={m.name} />
          <span>{m.name}</span>
        </span>
      ))}
    </div>
  ),
};
