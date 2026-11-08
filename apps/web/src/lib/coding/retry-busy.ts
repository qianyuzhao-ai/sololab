import { CodexError } from "@sololab/codex-protocol";

const delays = [250, 500];

export async function retryCodexBusy<T>(request: () => Promise<T>): Promise<T> {
  for (const delay of delays) {
    try {
      return await request();
    } catch (error) {
      if (!(error instanceof CodexError) || error.code !== -32001) throw error;
      await new Promise((resolve) => setTimeout(resolve, delay));
    }
  }
  return request();
}
