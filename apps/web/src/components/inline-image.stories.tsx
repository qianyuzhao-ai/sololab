import type { Meta, StoryObj } from "@storybook/react-vite";
import { InlineImage } from "./inline-image.tsx";

const SAMPLE_SVG_DATA_URL = `data:image/svg+xml;base64,${btoa(
  `<svg xmlns="http://www.w3.org/2000/svg" width="480" height="270" viewBox="0 0 480 270">
    <rect width="480" height="270" fill="#18181b"/>
    <rect x="24" y="24" width="432" height="222" rx="14" fill="#27272a" stroke="#3f3f46" stroke-width="2"/>
    <circle cx="72" cy="70" r="18" fill="#38bdf8"/>
    <rect x="108" y="56" width="180" height="12" rx="6" fill="#e4e4e7"/>
    <rect x="108" y="78" width="120" height="10" rx="5" fill="#71717a"/>
    <rect x="54" y="116" width="372" height="102" rx="10" fill="#18181b" stroke="#3f3f46"/>
    <text x="240" y="174" fill="#a1a1aa" font-family="system-ui, sans-serif" font-size="18" text-anchor="middle">p_01_1.5s.jpg (16:9)</text>
  </svg>`,
)}`;

const meta = {
  title: "Components/InlineImage",
  component: InlineImage,
  parameters: { layout: "padded" },
} satisfies Meta<typeof InlineImage>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  args: {
    src: SAMPLE_SVG_DATA_URL,
    alt: "p_01_1.5s.jpg",
    caption: "p_01_1.5s.jpg",
    description: "/tmp/vim_frames_rec3/probe/p_01_1.5s.jpg",
  },
};

export const WithoutCaption: Story = {
  args: {
    src: SAMPLE_SVG_DATA_URL,
    alt: "界面截图",
  },
};

export const LoadFailed: Story = {
  args: {
    src: "data:image/png;base64,invalid",
    alt: "损坏的图片",
    caption: "broken.png",
  },
};
