import type { Meta, StoryObj } from "@storybook/react-vite";
import { ScreenshotToolbar } from "./screenshot-toolbar.tsx";
import { ANNOTATION_COLORS } from "./types.ts";

const meta = {
  title: "截屏/悬浮工具栏",
  component: ScreenshotToolbar,
  args: {
    activeTool: null,
    color: ANNOTATION_COLORS[0],
    strokeWidthIndex: 1,
    mosaicSizeIndex: 1,
    fontSizeIndex: 1,
    canUndo: false,
    hasTranslateAiKey: true,
    translation: {
      status: "idle",
      visible: false,
      targetLanguage: "auto",
      blocks: [],
    },
    onSelectTool: () => {},
    onChangeColor: () => {},
    onChangeSizeIndex: () => {},
    onTranslate: () => {},
    onCancelTranslate: () => {},
    onToggleTranslationVisible: () => {},
    onChangeTargetLanguage: () => {},
    onRetranslate: () => {},
    onOpenAiSettings: () => {},
    onUndo: () => {},
    onDownload: () => {},
    onCancel: () => {},
    onConfirm: () => {},
  },
} satisfies Meta<typeof ScreenshotToolbar>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const DrawingPen: Story = {
  args: {
    activeTool: "pen",
    canUndo: true,
  },
};

export const Translating: Story = {
  args: {
    translation: {
      status: "loading",
      visible: false,
      targetLanguage: "auto",
      blocks: [],
    },
  },
};

export const TranslatedReady: Story = {
  args: {
    canUndo: true,
    translation: {
      status: "ready",
      visible: true,
      targetLanguage: "zh-CN",
      blocks: [
        {
          id: "block-0",
          originalText: "Hello world",
          translatedText: "你好世界",
          bbox: { x: 0.1, y: 0.1, width: 0.3, height: 0.1 },
          lineCount: 1,
        },
      ],
    },
  },
};

export const TranslationError: Story = {
  args: {
    hasTranslateAiKey: false,
    translation: {
      status: "error",
      visible: false,
      targetLanguage: "auto",
      blocks: [],
      error: "请先在「偏好设置 → AI 模型」中配置 API Key",
    },
  },
};
