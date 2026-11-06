import { fileURLToPath } from "node:url";
import { getPlatformProxy } from "wrangler";

// 与 wrangler dev 共用绑定实现；不启动应用，不读取应用配置或持久化数据。
try {
  const proxy = await getPlatformProxy<{
    INDEX: { query(vector: number[], options: { topK: number }): Promise<unknown> };
  }>({
    configPath: fileURLToPath(new URL("./vectorize-local.json", import.meta.url)),
    envFiles: [],
    persist: false,
    remoteBindings: false,
  });
  try {
    console.log(await proxy.env.INDEX.query([1, 0, 0], { topK: 1 }));
  } finally {
    await proxy.dispose();
  }
  throw new Error("Vectorize 本地查询意外成功，请重新检查替身方案");
} catch (error) {
  if (
    !(error instanceof Error) ||
    !error.message.includes("Vectorize Index bindings do not support local development")
  )
    throw error;
  console.log(`已确认：${error.message}`);
}
