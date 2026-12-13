# SoloLab UI Lab

独立的 UI 原型与交互实验台，用来脱离 Electron 客户端做界面改版、新功能交互原型和视觉细节评审。

它和 `apps/web` 完全隔离：实验代码放在这里，不影响正式应用的代码复杂度、打包和发版；但又可以直接 `import` `apps/web/src` 里的真实 React 组件、Tailwind Token 和主题偏好，改完评审通过后，直接照着还原回 `apps/web`。

## 启动方式

在仓库根目录执行：

```bash
pnpm dev:ui
```

默认打开 `http://localhost:5174`（独立端口，跟 `pnpm dev` / `pnpm dev:desktop` 的 `5173` 不冲突）。

## 日常协作流程

1. **新建原型**：在 `apps/ui-lab/src/prototypes/<feature-name>/` 下建一个独立目录，放你的原型组件和假数据（可以直接用 `@/` 引入 `apps/web/src` 的现有组件做基线，也可以复制一份出来大改做对照）。
2. **注册到侧栏**：在 `apps/ui-lab/src/prototypes/registry.ts` 里加一条记录，填好名称、状态（`baseline` / `draft` / `review`）和对应的 `targetHint`。
3. **调样式与交互**：用顶栏快速切浅/深色、中/英文、字号、内容宽度和 Mac 样式，对照假数据打磨细节。
4. **还原到正式代码**：审查通过后，让 Agent 参考该原型目录把最终方案落地到 `apps/web`。

## 注意事项

- 这里的组件跑在纯浏览器环境，`desktop()`（Electron IPC）不可用。需要用到客户端数据时，在原型目录里用假数据或 mock 回调代替。
- 本子项目纳入了全仓 `pnpm lint`（Biome）与 `pnpm typecheck`，保持代码整洁，方便长期维护。
