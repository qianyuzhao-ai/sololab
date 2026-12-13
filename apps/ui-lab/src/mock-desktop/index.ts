import type { DesktopApi } from "@sololab/desktop/api";
import { createMockAgentApi } from "./mock-agent.ts";
import { createMockFilesApi } from "./mock-git-files.ts";
import { createMockServices } from "./mock-services.ts";

export function createMockDesktopApi(): DesktopApi {
  return {
    agent: createMockAgentApi(),
    files: createMockFilesApi(),
    ...createMockServices(),
  };
}

/**
 * 在加载任何 apps/web 业务模块前挂载 window.sololab，
 * 让 apps/web/src/lib/platform.ts 的 isDesktop 识别为桌面环境并解锁全站所有页面能力。
 */
export function installMockDesktop(): void {
  if (typeof window === "undefined") return;
  if (!window.sololab) {
    window.sololab = createMockDesktopApi();
  }
}
