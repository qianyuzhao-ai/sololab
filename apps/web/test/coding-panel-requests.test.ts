import { describe, expect, it } from "vitest";
import {
  attachmentRequests,
  browserRequests,
  composerRequests,
  fileRequests,
  terminalRequests,
} from "../src/lib/coding/panel-requests.ts";

describe("Coding 右侧面板联动信箱", () => {
  it("无活跃会话时由外层触发自动开草稿但不截留，输入框就绪后再消费浏览器报错与笔记引用", () => {
    const openedDrafts: (string | null)[] = [];
    const receivedTexts: string[] = [];

    // 模拟 CodingWorkspace 监听：返回 false 只负责自动开草稿，不消费消息。
    const offWorkspace = composerRequests.subscribe((request) => {
      openedDrafts.push(request.project ?? null);
      return false;
    });

    composerRequests.send({ project: "/repo/a", text: "页面报错：TypeError" });
    composerRequests.send({ text: "SoloLab 笔记「架构」（id：n1）：" });
    expect(openedDrafts).toEqual(["/repo/a", null]);

    // 模拟 CodingMain 挂载后订阅并消费。
    const offMain = composerRequests.subscribe((request) => {
      if (request.project !== undefined && request.project !== "/repo/a") return false;
      receivedTexts.push(request.text);
      return true;
    });

    expect(receivedTexts).toEqual(["页面报错：TypeError", "SoloLab 笔记「架构」（id：n1）："]);

    offMain();
    offWorkspace();
  });

  it("文件树右键附加按项目隔离，不匹配项目时不消费", () => {
    const receivedA: string[] = [];
    const receivedB: string[] = [];

    attachmentRequests.send({ project: "/repo/b", path: "/repo/b/src/index.ts", kind: "file" });

    const offA = attachmentRequests.subscribe((request) => {
      if (request.project !== "/repo/a") return false;
      receivedA.push(request.path);
      return true;
    });
    expect(receivedA).toEqual([]);

    const offB = attachmentRequests.subscribe((request) => {
      if (request.project !== "/repo/b") return false;
      receivedB.push(request.path);
      return true;
    });
    expect(receivedB).toEqual(["/repo/b/src/index.ts"]);

    offA();
    offB();
  });

  it("文件跳转、内置浏览器与终端启动请求支持先发后订阅缓冲", () => {
    const files: string[] = [];
    const urls: string[] = [];
    const commands: string[] = [];

    fileRequests.send({ project: "/repo/a", path: "src/app.ts", line: 42 });
    browserRequests.send({ url: "http://localhost:5173" });
    terminalRequests.send({ project: "/repo/a", title: "dev", command: "pnpm dev" });

    const offFile = fileRequests.subscribe((req) => {
      files.push(`${req.path}:${req.line}`);
      return true;
    });
    const offBrowser = browserRequests.subscribe((req) => {
      urls.push(req.url);
      return true;
    });
    const offTerm = terminalRequests.subscribe((req) => {
      commands.push(`${req.title}:${req.command}`);
      return true;
    });

    expect(files).toEqual(["src/app.ts:42"]);
    expect(urls).toEqual(["http://localhost:5173"]);
    expect(commands).toEqual(["dev:pnpm dev"]);

    offFile();
    offBrowser();
    offTerm();
  });
});
