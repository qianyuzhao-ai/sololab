import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import {
  type ComposerInlineToken,
  insertComposerToken,
  remapComposerTokensForTextEdit,
} from "../lib/coding/composer-tokens.ts";
import { ComposerTokenInput, type ComposerTokenInputProps } from "./composer-token-input.tsx";

function makeInitialMix(): { text: string; tokens: ComposerInlineToken[] } {
  let state: { text: string; tokens: ComposerInlineToken[] } = {
    text: "请用  结合  查看 ",
    tokens: [],
  };
  const step1 = insertComposerToken({
    text: state.text,
    tokens: state.tokens,
    replaceFrom: 2,
    replaceTo: 2,
    token: {
      kind: "slash",
      slash: {
        kind: "localSkill",
        skill: {
          id: "global:release-check",
          dirName: "release-check",
          name: "release-check",
          description: "发布前全量检查工作流",
          dirPath: "~/.agents/skills/release-check",
          skillFilePath: "~/.agents/skills/release-check/SKILL.md",
          isSymlink: false,
          enabled: true,
          extraFileCount: 1,
          updatedAt: "2026-12-05T00:00:00.000Z",
        },
      },
    },
    appendSpace: false,
    id: "tok-skill",
  });
  const step2 = insertComposerToken({
    text: step1.text,
    tokens: step1.tokens,
    replaceFrom: step1.cursor + 4,
    replaceTo: step1.cursor + 4,
    token: {
      kind: "mention",
      mention: { kind: "mcp", server: "sololab_notes", label: "笔记" },
    },
    appendSpace: false,
    id: "tok-mcp",
  });
  state = insertComposerToken({
    text: step2.text,
    tokens: step2.tokens,
    replaceFrom: step2.text.length,
    replaceTo: step2.text.length,
    token: {
      kind: "mention",
      mention: { kind: "note", id: "n1", title: "功能开发方案", icon: "📝", trail: "SoloLab" },
    },
    appendSpace: true,
    id: "tok-note",
  });
  return { text: `${state.text}并给出修改建议`, tokens: state.tokens };
}

function Demo(
  props: Partial<ComposerTokenInputProps> & { initialTokens?: readonly ComposerInlineToken[] },
) {
  const [value, setValue] = useState(props.value ?? "");
  const [tokens, setTokens] = useState<ComposerInlineToken[]>(() => [
    ...(props.initialTokens ?? []),
  ]);

  return (
    <div className="rounded-xl border border-border bg-muted px-3 py-1.5">
      <ComposerTokenInput
        value={value}
        tokens={tokens}
        canSend={Boolean(value.trim())}
        onChange={(nextValue, nextTokens) => {
          setValue(nextValue);
          setTokens(nextTokens);
        }}
        onSend={() => {
          setValue("");
          setTokens([]);
        }}
        {...props}
      />
    </div>
  );
}

const meta = {
  title: "组件/ComposerTokenInput 内联标签编辑器",
  component: ComposerTokenInput,
  args: {
    value: "",
    tokens: [],
    canSend: false,
    onChange: () => {},
    onSend: () => {},
  },
  decorators: [(Story) => <div className="w-[720px]">{Story()}</div>],
} satisfies Meta<typeof ComposerTokenInput>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Empty: Story = {
  render: () => (
    <Demo variant="coding" placeholder="输入 / 选命令或 Skill，@ 调用本地 MCP 或引用笔记" />
  ),
};

export const MixedMentionsAndSkill: Story = {
  render: () => {
    const initial = makeInitialMix();
    return <Demo variant="coding" value={initial.text} initialTokens={initial.tokens} />;
  },
};

export const MultilineWrapping: Story = {
  render: () => {
    const first = insertComposerToken({
      text: "",
      tokens: [],
      replaceFrom: 0,
      replaceTo: 0,
      token: {
        kind: "mention",
        mention: {
          kind: "note",
          id: "n-long",
          title: "Personal Agent 实现机制与长期记忆架构方案",
          icon: "📐",
          trail: "工作 / 架构",
        },
      },
      id: "tok-long",
    });
    const baseText = `${first.text}这里是一段比较长的说明文字，用来验证句子中间穿插内联标签、自动折行以及第二行继续输入时的排版效果：\n第二行依然可以继续引用 `;
    const second = insertComposerToken({
      text: baseText,
      tokens: remapComposerTokensForTextEdit(first.text, first.tokens, baseText),
      replaceFrom: baseText.length,
      replaceTo: baseText.length,
      token: {
        kind: "slash",
        slash: { kind: "agent", name: "plan", description: "先分析制定计划" },
      },
      id: "tok-plan",
    });
    return (
      <Demo
        variant="coding"
        value={`${second.text}来规划改动步骤。`}
        initialTokens={second.tokens}
      />
    );
  },
};

export const PendingVoiceText: Story = {
  render: () => {
    const initial = makeInitialMix();
    const prefix = `${initial.text}，`;
    const pending = "再顺便把语音转写这段还没定稿的话标灰展示";
    return (
      <Demo
        variant="coding"
        value={`${prefix}${pending}`}
        initialTokens={initial.tokens}
        pendingRange={{ start: prefix.length, end: prefix.length + pending.length }}
      />
    );
  },
};

export const Disabled: Story = {
  render: () => {
    const initial = makeInitialMix();
    return <Demo variant="coding" value={initial.text} initialTokens={initial.tokens} disabled />;
  },
};
