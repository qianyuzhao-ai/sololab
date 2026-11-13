/**
 * 假的 codex app-server，给 Codex 中心的测试用。一行一条 JSON，跟真的一样。
 *
 * - initialize：回握手结果；
 * - thread/start：回一个新会话 id；
 * - test/approve：先向客户端发一个审批请求，拿到回答后把回答原样当结果回去；
 * - test/crash：直接以退出码 3 退出。
 */
import { createInterface } from "node:readline";

let nextThread = 1;
let nextServerId = 100;
const waiting = new Map();
const write = (message) => process.stdout.write(`${JSON.stringify(message)}\n`);

createInterface({ input: process.stdin }).on("line", (line) => {
  const message = JSON.parse(line);
  if (message.method === undefined && waiting.has(message.id)) {
    const requestId = waiting.get(message.id);
    waiting.delete(message.id);
    write({ id: requestId, result: message.result ?? { error: message.error } });
    return;
  }
  switch (message.method) {
    case "initialize":
      write({ id: message.id, result: { userAgent: "fake/1.0" } });
      return;
    case "initialized":
      return;
    case "thread/start":
      write({ method: "thread/started", params: { thread: { id: `t${nextThread}` } } });
      write({ id: message.id, result: { thread: { id: `t${nextThread++}` } } });
      return;
    case "test/approve": {
      const id = nextServerId++;
      waiting.set(id, message.id);
      write({ id, method: "item/commandExecution/requestApproval", params: { itemId: "i" } });
      return;
    }
    case "test/crash":
      process.exit(3);
      return;
    default:
      write({ id: message.id, error: { code: -32601, message: `没有 ${message.method}` } });
  }
});
