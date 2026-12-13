# SoloLab UI Lab

脱离 Electron 客户端、在纯浏览器里 **1:1 零误差运行整套真实 SoloLab 前端** 的 UI 实验台。

## 核心原理

1. **真实整站，不用手拼页面**：启动前自动在 `window.sololab` 挂载浏览器内存版 Mock `DesktopApi`（`src/mock-desktop/`），然后直接渲染 `apps/web` 真实的 `Router` + `AgentProvider` + `QueryClientProvider`。Coding、分屏、右侧所有面板、插件页、笔记页、画布页、设置页开箱即用，与现网界面一像素不差。
2. **同名影子覆写（`src/overrides/`）**：Vite 会优先检查 `apps/ui-lab/src/overrides/<相对路径>` 是否存在同名文件——存在就用覆写副本，不存在就自动用 `apps/web/src/<相对路径>` 原文件，**全程不碰 `apps/web` 一行代码**。

## 启动方式

```bash
pnpm dev:ui
```

浏览器访问 `http://localhost:5174`（独立端口，不与 `5173` 冲突）。右下角带一个极简 `UI Lab` 胶囊（可隐藏，按 `Option + L` 呼出）。

## 修改 UI 与还原流程

1. **局部组件 / 页面改版**：把 `apps/web/src/<路径>` 复制到 `apps/ui-lab/src/overrides/<相同路径>` 直接修改（文件内部的相对路径 `import` 无需改动，会自动回退解析到 `apps/web/src`）。
2. **全局样式微调**：临时 CSS 变量或样式规则可直接写进 `apps/ui-lab/src/overrides.css`。
3. **原版对比**：有覆写文件时，点右下角 `UI Lab` 胶囊可一键热切换 **「覆写版 / 现网原版」** 原地对比。
4. **定稿还原**：审查通过后，把 `src/overrides/` 下的文件直接同步回 `apps/web/src/` 对应路径（并清空 `src/overrides/`）即可，零翻译走样。
