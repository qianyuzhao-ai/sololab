import { installMockDesktop } from "./mock-desktop/index.ts";

// 必须在动态加载任何 apps/web 模块前同步挂载 window.sololab，确保 platform.ts 的 isDesktop === true
installMockDesktop();

void import("./boot.tsx");
