import { getDocument } from "@blocknote/server-util/dom";
import { act } from "react";
import { afterEach, beforeAll, expect, it, vi } from "vitest";
import { Composer } from "../src/components/composer.tsx";
import { useFileDrop } from "../src/lib/coding/use-file-drop.ts";

const document = getDocument();
const window = document.defaultView;
if (!window) throw new Error("测试 DOM 缺少 window");
beforeAll(() => {
  vi.stubGlobal("window", window);
  vi.stubGlobal("document", document);
  vi.stubGlobal("navigator", window.navigator);
  vi.stubGlobal("HTMLElement", window.HTMLElement);
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
});
const cleanups: (() => void)[] = [];
afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup();
});

function ChatDropFixture({
  onFilesDrop,
  onSend,
}: {
  onFilesDrop: (files: File[]) => void;
  onSend: () => void;
}) {
  const { draggingFiles, dropHandlers } = useFileDrop(onFilesDrop, true);
  return (
    <div>
      <aside data-testid="left">项目列表</aside>
      <section {...dropHandlers}>
        <p data-testid="message">消息内容</p>
        {draggingFiles && <span>松开以添加</span>}
        <Composer
          value="保留草稿"
          onChange={() => {}}
          onSend={onSend}
          onStop={() => {}}
          generating={false}
        />
      </section>
      <aside data-testid="right">文件面板</aside>
    </div>
  );
}

async function fixture(disabled = false, chatArea = false, image = false) {
  const { createRoot } = await import("react-dom/client");
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const onFilesDrop = vi.fn();
  const onSend = vi.fn();
  await act(async () =>
    root.render(
      chatArea ? (
        <ChatDropFixture onFilesDrop={onFilesDrop} onSend={onSend} />
      ) : (
        <Composer
          value={image ? "" : "保留草稿"}
          onChange={() => {}}
          onSend={onSend}
          onStop={() => {}}
          generating={false}
          disabled={disabled}
          onFilesDrop={onFilesDrop}
          hasAttachments={image}
          attachments={
            image ? <img src="data:image/png;base64,aGVsbG8=" alt="待发送图片" /> : undefined
          }
        />
      ),
    ),
  );
  cleanups.push(() => {
    act(() => root.unmount());
    host.remove();
  });
  const input = host.querySelector("textarea");
  const group = host.querySelector('[aria-label="消息输入"]');
  if (!input || !group) throw new Error("输入框未渲染");
  return { host, input, group, onFilesDrop, onSend };
}

function drag(target: Element, type: string, files: File[] = [], types = ["Files"]) {
  if (!window) throw new Error("测试 DOM 缺少 window");
  const event = new window.Event(type, { bubbles: true, cancelable: true });
  Object.defineProperty(event, "dataTransfer", { value: { files, types, dropEffect: "none" } });
  act(() => {
    target.dispatchEvent(event);
  });
  return event;
}

it("拖入多个文件显示提示，放下后交给附件流程且不发送或改草稿", async () => {
  const { host, input, group, onFilesDrop, onSend } = await fixture();
  const files = [new window.File(["image"], "截图.png"), new window.File(["text"], "notes.md")];
  drag(group, "dragenter");
  drag(input, "dragenter");
  drag(input, "dragleave");
  expect(host.textContent).toContain("松开以添加");
  expect(drag(input, "drop", files).defaultPrevented).toBe(true);
  expect(onFilesDrop).toHaveBeenCalledWith(files);
  expect(onSend).not.toHaveBeenCalled();
  expect(input.value).toBe("保留草稿");
  expect(host.textContent).not.toContain("松开以添加");
});

it("聊天消息和输入框都接收附件，左右侧栏不接收，输入框不重复添加", async () => {
  const { host, input, onFilesDrop, onSend } = await fixture(false, true);
  const message = host.querySelector('[data-testid="message"]');
  const left = host.querySelector('[data-testid="left"]');
  const right = host.querySelector('[data-testid="right"]');
  if (!message || !left || !right) throw new Error("聊天区域未渲染");
  const files = [new window.File(["image"], "截图.png")];
  drag(message, "dragenter");
  expect(host.textContent).toContain("松开以添加");
  drag(message, "drop", files);
  expect(onFilesDrop).toHaveBeenCalledTimes(1);
  drag(input, "drop", files);
  expect(onFilesDrop).toHaveBeenCalledTimes(2);
  drag(left, "drop", files);
  drag(right, "drop", files);
  expect(onFilesDrop).toHaveBeenCalledTimes(2);
  expect(onSend).not.toHaveBeenCalled();
});

it("离开时取消提示，文字拖放不拦截", async () => {
  const { host, input, group, onFilesDrop } = await fixture();
  drag(group, "dragenter");
  drag(group, "dragleave");
  expect(host.textContent).not.toContain("松开以添加");
  expect(drag(input, "drop", [], ["text/plain"]).defaultPrevented).toBe(false);
  expect(onFilesDrop).not.toHaveBeenCalled();
});

it("禁用状态阻止文件默认打开，但不添加附件", async () => {
  const { group, onFilesDrop } = await fixture(true);
  expect(drag(group, "drop", [new window.File(["text"], "notes.md")]).defaultPrevented).toBe(true);
  expect(onFilesDrop).not.toHaveBeenCalled();
});

it("待发送图片在输入框内部、文字输入区上方，空草稿也能发送附件", async () => {
  const { group, input } = await fixture(false, false, true);
  const image = group.querySelector('img[alt="待发送图片"]');
  expect(image).not.toBeNull();
  expect(image && image.compareDocumentPosition(input) & 4).toBe(4);
  const send = group.querySelector('button[aria-label="发送"]');
  expect(send?.hasAttribute("disabled")).toBe(false);
});
