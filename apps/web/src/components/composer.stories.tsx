import type { Meta, StoryObj } from "@storybook/react-vite";
import { Plus, X } from "lucide-react";
import { useState } from "react";
import { type ComposerInlineToken, insertComposerToken } from "../lib/coding/composer-tokens.ts";
import { Composer, type ComposerProps } from "./composer.tsx";
import { Attachment, AttachmentMedia } from "./ui/attachment.tsx";
import { Button } from "./ui/button.tsx";
import { InputGroupButton } from "./ui/input-group.tsx";

function Demo(props: Partial<ComposerProps>) {
  const [value, setValue] = useState(props.value ?? "");
  return (
    <Composer
      value={value}
      onChange={setValue}
      onSend={() => setValue("")}
      onStop={() => {}}
      generating={false}
      placeholder="给 管家 发消息"
      {...props}
    />
  );
}

const meta = {
  title: "组件/Composer 输入框",
  component: Composer,
  args: {
    value: "",
    onChange: () => {},
    onSend: () => {},
    onStop: () => {},
    generating: false,
  },
  decorators: [(Story) => <div className="w-[720px]">{Story()}</div>],
} satisfies Meta<typeof Composer>;

export default meta;
type Story = StoryObj<typeof meta>;

/** 空的时候发送键是灰的。能真的输入：Enter 发送，Shift+Enter 换行。 */
export const Empty: Story = { render: () => <Demo /> };

export const Typing: Story = {
  render: () => <Demo value="帮我把周报再精简一下，控制在 200 字以内" />,
};

/** agent 正在回复：主按钮变成停止。 */
export const Responding: Story = { render: () => <Demo generating /> };

/** 多行：往上长，最高 192 后滚动。 */
export const Multiline: Story = {
  render: () => <Demo value={"第一行\n第二行\n第三行\n第四行\n第五行"} />,
};

export const Disabled: Story = { render: () => <Demo disabled /> };

export const ImagePreview: Story = {
  render: () => {
    const [visible, setVisible] = useState(true);
    return (
      <Demo
        variant="coding"
        hasAttachments={visible}
        attachments={
          visible && (
            <div className="relative w-fit">
              <Attachment size="sm" className="min-w-0">
                <AttachmentMedia variant="image" className="w-28!">
                  <img src="/avatars/shadcn-demo.jpg" alt="示例图片" />
                </AttachmentMedia>
              </Attachment>
              <Button
                variant="secondary"
                size="icon-xs"
                className="absolute right-1 top-1 rounded-full"
                aria-label="移除示例图片"
                onClick={() => setVisible(false)}
              >
                <X />
              </Button>
            </div>
          )
        }
      />
    );
  },
};

export const DropFiles: Story = {
  render: () => {
    const [names, setNames] = useState<string[]>([]);
    return (
      <div className="flex flex-col gap-2">
        <Demo variant="coding" onFilesDrop={(files) => setNames(files.map((file) => file.name))} />
        <output>{names.join("、")}</output>
      </div>
    );
  },
};

/** 语音识别出的未处理文字以灰色显示，整理完成后恢复正常颜色。 */
export const PendingVoiceText: Story = {
  render: () => {
    const prefix = "帮我改一下这个组件，";
    const pending = "嗯那个就是把 voice input 的按钮加上然后去掉口水词";
    return (
      <Demo
        variant="coding"
        value={`${prefix}${pending}`}
        pendingRange={{ start: prefix.length, end: prefix.length + pending.length }}
      />
    );
  },
};

/** 选中后的 `@` 引用与 `/` 命令直接在输入框内渲染成内联标签，保留句子语序。 */
export const InlineMentionsAndSlashes: Story = {
  render: () => {
    const step1 = insertComposerToken({
      text: "",
      tokens: [],
      replaceFrom: 0,
      replaceTo: 0,
      token: {
        kind: "slash",
        slash: { kind: "agent", name: "plan", description: "先分析制定计划，再动手修改" },
      },
      id: "story-slash",
    });
    const draft = `${step1.text}把记忆方案通过 `;
    const step2 = insertComposerToken({
      text: draft,
      tokens: step1.tokens,
      replaceFrom: draft.length,
      replaceTo: draft.length,
      token: {
        kind: "mention",
        mention: { kind: "mcp", server: "sololab_notes", label: "笔记" },
      },
      id: "story-mcp",
    });
    const draft2 = `${step2.text}写进 `;
    const step3 = insertComposerToken({
      text: draft2,
      tokens: step2.tokens,
      replaceFrom: draft2.length,
      replaceTo: draft2.length,
      token: {
        kind: "mention",
        mention: { kind: "note", id: "n1", title: "功能开发方案", icon: "📝", trail: "SoloLab" },
      },
      id: "story-note",
    });

    const [value, setValue] = useState(`${step3.text}的子页面中。`);
    const [tokens, setTokens] = useState<ComposerInlineToken[]>(step3.tokens);

    return (
      <Composer
        variant="coding"
        value={value}
        tokens={tokens}
        onChange={setValue}
        onTokensChange={(nextValue, nextTokens) => {
          setValue(nextValue);
          setTokens(nextTokens);
        }}
        onSend={() => {
          setValue("");
          setTokens([]);
        }}
        onStop={() => {}}
        generating={false}
        leadingAction={
          <InputGroupButton type="button" variant="ghost" size="icon-sm" aria-label="添加附件">
            <Plus />
          </InputGroupButton>
        }
        placeholder="输入 / 选命令，@ 引用笔记或 MCP"
      />
    );
  },
};
