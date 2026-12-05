// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { CodingAttachmentCard } from "../src/pages/coding/coding-attachment-card.tsx";
import { CodingTimeline, UserAttachment } from "../src/pages/coding/coding-timeline.tsx";

const SAMPLE_PNG_BASE64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aV1cAAAAASUVORK5CYII=";

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

afterEach(() => {
  document.body.innerHTML = "";
});

describe("图片附件点击与双击大图预览", () => {
  it("已发送消息中的图片点击可打开大图预览弹窗，支持缩放、双击放大与关闭", () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);

    act(() => {
      root.render(
        <CodingTimeline
          items={[
            {
              type: "userMessage",
              id: "u-img",
              blocks: [
                { type: "text", text: "看看这张截图" },
                { type: "image", mimeType: "image/png", data: SAMPLE_PNG_BASE64 },
              ],
            },
          ]}
        />,
      );
    });

    const trigger = container.querySelector<HTMLButtonElement>('button[aria-label="预览图片"]');
    expect(trigger).not.toBeNull();
    expect(document.querySelector('[data-slot="dialog-content"]')).toBeNull();

    act(() => {
      trigger?.click();
    });

    const dialog = document.querySelector('[data-slot="dialog-content"]');
    expect(dialog).not.toBeNull();
    const previewImg = dialog?.querySelector<HTMLImageElement>("img");
    expect(previewImg?.getAttribute("src")).toBe(`data:image/png;base64,${SAMPLE_PNG_BASE64}`);

    // 双击图片在 100% 与 200% 之间切换
    const resetBtn = dialog?.querySelector<HTMLButtonElement>('button[aria-label="重置缩放"]');
    expect(resetBtn?.textContent).toBe("100%");
    act(() => {
      previewImg?.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
    });
    expect(resetBtn?.textContent).toBe("200%");
    act(() => {
      previewImg?.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
    });
    expect(resetBtn?.textContent).toBe("100%");

    // 点击放大/缩小按钮
    const zoomInBtn = dialog?.querySelector<HTMLButtonElement>('button[aria-label="放大图片"]');
    act(() => {
      zoomInBtn?.click();
    });
    expect(resetBtn?.textContent).toBe("125%");

    // 关闭弹窗
    const closeBtn = dialog?.querySelector<HTMLButtonElement>('button[aria-label="关闭预览"]');
    act(() => {
      closeBtn?.click();
    });
    expect(document.querySelector('[data-slot="dialog-content"]')).toBeNull();

    act(() => {
      root.unmount();
    });
  });

  it("输入框图片卡片点击缩略图可打开大图预览，点击移除按钮不会触发预览", () => {
    const onRemove = vi.fn();
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);

    act(() => {
      root.render(
        <CodingAttachmentCard
          name="截图.png"
          path="/tmp/截图.png"
          kind="image"
          onRemove={onRemove}
          preview={
            <UserAttachment
              part={{ type: "image", mimeType: "image/png", data: SAMPLE_PNG_BASE64 }}
              imageClassName="w-28!"
            />
          }
        />,
      );
    });

    const removeBtn = container.querySelector<HTMLButtonElement>(
      'button[aria-label="移除 截图.png"]',
    );
    expect(removeBtn).not.toBeNull();
    act(() => {
      removeBtn?.click();
    });
    expect(onRemove).toHaveBeenCalledTimes(1);
    expect(document.querySelector('[data-slot="dialog-content"]')).toBeNull();

    const trigger = container.querySelector<HTMLButtonElement>('button[aria-label="预览图片"]');
    expect(trigger).not.toBeNull();
    act(() => {
      trigger?.click();
    });
    expect(document.querySelector('[data-slot="dialog-content"]')).not.toBeNull();

    act(() => {
      root.unmount();
    });
  });
});
