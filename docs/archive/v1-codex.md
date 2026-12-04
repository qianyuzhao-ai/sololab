# V1 执行文档：写代码（Codex 阶段，已归档）

2026-11-13 开始 · 2026-12-04 划界

> **新旧方案分界说明（`plan.md` v1.18）**：Hugo 已停掉 Codex 订阅，Coding 模块不再绑定 Codex app-server，改为接入标准 ACP（Agent Client Protocol）协议，默认走本机 Antigravity CLI（`agy acp`）。
>
> 本文档保留为 V1 第一阶段记录：第 0–6 块做完的 **Electron 壳、默认样式、深色配色、窗口毛玻璃、终端、内置浏览器、文件树、Diff 视图、拖拽附件、本机打包** 全部保留。Codex 引擎替换和后续改造从新文档 `docs/v1-acp.md` 开始。

方向和范围见 `docs/plan.md`。这份文档记录第一阶段具体怎么做。

## 一、目标与验收

V1 是一个纯本地的 Mac 应用，只做一件事：用自己的界面驱动固定版本的 Codex 写代码。

**验收**：连续两周用它开发 SoloLab 本身，期间不打开 Codex 桌面端。

**起点**：Coding 工作台在旧方案的 P2.5 里已经做完了大部分：项目和会话、流式对话、审批、模型和思考等级、/ 命令、文件、改动、终端、内置浏览器。所以 V1 不是从零做，而是四件事：

1. 把多 agent 的代码删干净，让 Coding 工作台独立出来。
2. 去掉自己定义的设计 token，样式改回 Tailwind 默认值和 shadcn/ui 原版组件。
3. 把 Mac 壳从 Tauri 换成 Electron。
4. 在新壳上打磨 Codex 体验，补上控制台报错发给 Codex。

Codex 协议要点、审批和沙箱、审核 agent、升级流程，旧文档 `docs/旧版方案/p2.5.md` 第六、十一、十二节写得很全。第 3 块施工时把还用得上的内容搬到本文档，搬完以后旧文档就不用再看了。

## 二、施工顺序

| 块 | 内容 | 做完的标志 | 状态 |
| --- | --- | --- | --- |
| 0 | 存档，删掉多 agent | 打好 tag；仓库里只剩 Coding 相关代码；还在 Tauri 上跑，Coding 工作台照常能用 | ✅ 完成，Mac App 里看过（2026-11-13） |
| 1 | 样式改回默认 | `packages/tokens` 删掉；`components/ui` 跟 shadcn 上游一致；Coding 工作台在浅色、深色下都正常 | ✅ 完成，Mac App 里看过浅色、深色（2026-11-13） |
| 2 | Electron 壳 | `pnpm dev:electron` 起来 Electron 窗口；Codex 能握手、读到登录状态 | ✅ 完成，Electron 窗口里看过（2026-11-13） |
| 3 | Codex 中心挪到主进程 | 对话、审批、打断、插话在 Electron 里全部正常；会话记下发起方 | ✅ 完成，Electron 窗口里看过（2026-11-13） |
| 4 | 终端、浏览器、文件这些原生能力 | 四个右侧面板在 Electron 里都能用；`dev:desktop` 换成 Electron，删掉 Tauri | ✅ 完成，Electron 里四个面板都看过，Tauri 已删（2026-11-14） |
| 5 | 控制台报错发给 Codex | 浏览器里的报错能一键填进输入框 | ✅ 完成，App 里看过（2026-11-14） |
| 6 | 打包（`docs/release.md` A 部分） | 签名的 App 装进「应用程序」，从 Finder 启动也能用。云端发布和自动更新（B 部分）不在 V1 | ✅ 完成，装进「应用程序」从 Finder 打开试过（2026-11-14） |
| 7 | 自用与打磨 | 达到上面的验收标准 | ⏸️ 中止（2026-12-04 停掉 Codex 订阅，转入 `docs/v1-acp.md`） |

为什么是这个顺序：

- **先删再改样式**：多 agent 的组件删掉以后，要改样式的文件少一大半。
- **样式放在换壳之前**：改样式还在熟悉的 Tauri 上做，出了问题只可能是样式的事。换壳的时候界面已经稳定，出了问题只可能是壳的事。
- 每一块做完都自己打开看一遍、跑一遍检查，再开下一块。

## 三、第 0 块：存档，删掉多 agent

### 存档

在 `main` 上打 tag `archive/multi-agent`，推到 GitHub。以后要翻旧代码，`git checkout archive/multi-agent` 就行。

### 删除清单

| 位置 | 删什么 |
| --- | --- |
| `apps/server` | 整个目录 |
| `apps/ios` | 整个目录 |
| `packages/protocol` | 整个目录 |
| `fixtures/` | 整个目录 |
| `apps/web/src/pages` | `chat/`（`app-shell.tsx` 里 Coding 用到的部分先挪出来）、`onboarding/`、`login-page.tsx`、`verify-page.tsx`、`connection-page.tsx`、`settings/` 里除 Coding 设置以外的页面 |
| `apps/web/src/lib` | 登录、API、对话状态、agent、任务、Provider、MCP、引导相关的文件 |
| `apps/web/src/components` | 只有多 agent 在用的组件和它们的 stories，比如 agent 头像、任务卡片、记忆列表、Provider、Skill、用量图 |
| `apps/desktop/src-tauri` | `local_mcp/`、钥匙串里的登录 token、开机自启 |
| 根目录 | `package.json` 里的 `dev`、`db:migrate` 等服务端脚本；CI 和 Renovate 里跟服务端、iOS 相关的配置 |
| `CLAUDE.md` | 服务端、iOS、协议、部署相关的说明 |

怎么判断一个文件该不该删：从 Coding 页面的入口开始顺着 import 找，用得到的留下，用不到的删掉。删完跑 `pnpm lint`、`pnpm typecheck`、`pnpm test`、Storybook 构建，全部通过。

### 删完以后界面的变化

- 不用登录，打开就是 Coding 工作台。
- 左边那列功能切换图标先只留 Coding 一个。以后加了新模块，再往这一列加图标。
- 设置页只留 Coding 相关的部分（编辑器、浏览器数据之类）。

### 做完的情况（2026-11-13）

- tag `archive/multi-agent` 打在旧 `main` 的最后一个提交（81015f5）上，已推到 GitHub。
- Coding 工作台从 `/coding` 挪到了 `/`，旧地址自动跳过去。设置弹窗只剩「外观与使用」和「Coding → 编辑器」，关掉回到打开前的页面。
- 「外观与使用」去掉了登录时启动和任务通知，这两个是给多 agent 用的。
- 窗口外框挪到 `apps/web/src/pages/app-shell.tsx`。左边一列只剩 Coding 图标和设置按钮。
- Rust 端删掉本机 MCP、钥匙串、开机自启、系统通知，还剩 Codex、终端、浏览器、文件四块。
- `packages/tokens` 去掉了给 iOS 生成颜色的部分。整个包留到第 1 块再删。
- `scripts/figma`（同步 Figma 变量的脚本）也留到第 1 块，跟 token 一起处理。
- Markdown 样例原来放在仓库根目录 `fixtures/`，现在挪到 `apps/web/src/components/markdown-samples.md`，Storybook 照常用。
- 检查：`pnpm lint`、`pnpm typecheck`、`pnpm test`、网页构建、Storybook 构建、`cargo check`、`cargo test` 都通过。
- 本机还剩 `apps/server/` 一个空壳目录，里面只有不提交的 `.env`、`.dev.vars`、`node_modules`、`.wrangler`。里面有密钥，不自动删，自己确认后再删。

## 四、第 1 块：样式改回默认

**为什么**：旧方案自己定了一整套 token：颜色、5 级字号、间距单位、圆角，从 Figma 导出，再生成 CSS。Tailwind 自带的色板、字号也清空了。结果每改一处样式都要走 Figma → json → 构建这条链，shadcn 组件和我们的 token 之间还有很多对不上的地方，修不动。这次先回到最普通的做法：Tailwind 默认值加 shadcn 原版。用出问题了，再在这个基础上一点点定制。

### 要做的事

1. **删 token**：删掉 `packages/tokens`，`apps/web` 去掉对它的依赖。`styles.css` 去掉两行 `@sololab/tokens` 的 import。这样 Tailwind 自带的色板、字号、间距、圆角就都回来了。
2. **主题换成 shadcn 默认的**：`styles.css` 里的主题变量（`--background`、`--primary` 这些）改用 shadcn 默认主题，底色按 `components.json` 里的 `neutral`。这一步允许重新生成 `styles.css`。旧规矩是「别在仓库里跑 `shadcn init`」，就是怕它改写 `styles.css`，这次正好要它改写。跑完把我们自己还要留的几段规则加回去（见下面「留下的」）。
3. **深浅色改回 shadcn 的做法**：用 `<html>` 上的 `.dark` class 切换。跟随系统时，由一小段脚本按系统设置加上或去掉这个 class。组件里可以照 shadcn 的写法用 `dark:`。
4. **组件换回原版**：在 `apps/web` 下用 `shadcn add <组件> --overwrite`，把 `components/ui` 里的组件逐个拉回上游版本。拉之前先用 `--diff` 看我们改过什么，改动要么挪到业务组件里，要么丢掉。
5. **业务组件的 class 改掉**：原来用到自定义 token 的地方，换成 shadcn 语义色或 Tailwind 默认值：
   - `status-failed` 换成 `destructive`；运行中、等待、完成这几个状态色换成 Tailwind 色板里的颜色。
   - `primary-soft`、`radius-bubble` 这类自己起的名字换成 Tailwind 自带的。
   - 字号回到 Tailwind 默认：`text-sm` 是 14px，`text-base` 是 16px，比原来大一号。界面会变松一点，这是预期中的，先这样用。
6. **Storybook** 跟着跑一遍，坏掉的 stories 修好，只剩多 agent 用的直接删。

### 留下的

- Mac App 的手感规则：可点的东西用手形光标、界面框架上的文字不能选、正文容器用 `data-selectable` 放开选择、系统滚动条。这些不是 token，是交互习惯，留着。
- 编辑器、diff、终端里的等宽字体照旧。

### 去掉的

- 窗口毛玻璃（`data-glass` 和 Tauri 的 `windowEffects`）。它要求页面背景透明，跟 shadcn 默认的不透明背景冲突。先不要，以后想加再在 Electron 里用 `vibrancy` 做。
- Figma 到代码的同步。Figma 不再是样式的源头，代码里的 shadcn 默认主题才是。

### 怎么验收

- `pnpm lint`、`pnpm typecheck`、`pnpm test`、Storybook 构建都通过。
- 仓库里搜不到 `@sololab/tokens`、`--sl-`、`status-failed` 这些旧名字。
- 在 Mac App 里把 Coding 工作台的每个面板在浅色、深色下都打开看一遍。

### 做完的情况（2026-11-13）

- 删掉 `packages/tokens` 和 `scripts/figma`。
- `styles.css` 里的主题变量照 shadcn 官方 registry 的 neutral 抄过来，没有用 `shadcn init`。`init` 会连 `components.json` 和依赖一起改，抄变量更可控。
- `components/ui` 里 63 个组件，用 `shadcn add --dry-run` 对了一遍：12 个跟上游不一样，全部用 `-o` 拉回上游，其余的本来就一样。不一样的地方都是为了迁就旧 token，比如 `rounded-4xl` 改成了 `rounded-full`、遮罩 `bg-black/10` 改成了 `bg-foreground/10`。sonner 原来读我们自己的主题设置，上游版本用 `next-themes`，所以加了这个依赖（写死 0.4.6）。sonner 现在只在 Storybook 里用。
- 深浅色改成 `.dark` class。终端读的颜色变量从 `--sl-color-*` 换成 shadcn 的 `--foreground`、`--background`，监听的属性从 `data-theme` 换成 `class`。
- 自定义 class 的换法：
  - diff 增删改：绿、红、琥珀，加 `dark:` 配色。
  - 等待、警告：琥珀；失败：`destructive`。
  - `rounded-bubble`：`rounded-2xl`。
  - 危险按钮上的字：`text-white`。
  - 写在 `calc()` 里的 `var(--sl-space-unit)`：Tailwind 的 `var(--spacing)`，两个都是 4px。
- 窗口毛玻璃去掉了：外框改用 `bg-sidebar`，Tauri 去掉 `transparent`、`windowEffects`、`macOSPrivateApi`。
- 看得出来的变化：主色从品牌紫变成 shadcn 默认的近黑色（深色模式下是近白色）；字号整体大一号；外框不再透明。
- 检查：`pnpm lint`、`pnpm typecheck`、`pnpm test`、网页构建、Storybook 构建、`cargo check` 都通过。

## 五、第 2 块：Electron 壳

### 工程结构

`apps/desktop` 改成 Electron 应用，`apps/web` 继续当界面：

```text
apps/desktop/
  src/main/      主进程：窗口、Codex 中心、终端、浏览器、文件、设置
  src/preload/   预加载脚本，用 contextBridge 暴露白名单接口
apps/web/        界面（React + Vite），开发时 Electron 加载 Vite 的地址，打包时加载构建产物
```

构建工具倾向用 electron-vite（一套配置同时管主进程、预加载和界面，支持热更新）。开工时先验证它能不能直接指向 `apps/web` 的 Vite 配置，不行就只用它构建主进程和预加载，界面照旧用 `apps/web` 自己的 Vite。

Electron 选开工时最新的稳定版，同样要发布满两周、写死版本号。

### Tauri 的东西换成什么

| 现在（Tauri / Rust） | 换成（Electron / Node） | 备注 |
| --- | --- | --- |
| `codex/`：拉起 app-server，按行转发 | 主进程直接用 `packages/codex-protocol` 的 `NodeTransport` 和 `CodexClient` | 第 3 块细说 |
| `codex/runtime.rs`：下载、校验 Codex | 复用 `packages/codex-protocol/scripts` 里已有的 TS 下载逻辑 | 地址只读 `codex.json` |
| `terminal.rs`：portable-pty | node-pty | 原生模块，打包时要重新编译 |
| `browser.rs`：子 WebView | `WebContentsView` | 见下面的安全要求 |
| `files.rs`：在 Finder 里显示、用其他应用打开 | `shell.showItemInFolder`；「用哪个应用打开」的应用列表 Electron 没有现成接口 | 先验证，做不了就只留「用默认应用打开」 |
| dialog 插件 | `dialog.showOpenDialog` | |
| notification 插件 | Electron 的 `Notification` | |
| opener 插件 | `shell.openExternal` | |
| 窗口透明 + 侧栏毛玻璃（私有 API） | 不迁移 | 第 1 块已经去掉；以后想要再用 `BrowserWindow` 的 `vibrancy` 做 |
| `tauri-transport.ts` | `electron-transport.ts`，走预加载脚本 | |

### 安全要求

- 界面所在的窗口开 `contextIsolation`、`sandbox`，关 `nodeIntegration`。界面只能调用 `window.api` 上的白名单方法。
- 主进程收到的每个 IPC 请求都要确认来自主窗口，并检查参数。文件路径必须在已经打开的项目目录里。
- 内置浏览器用独立的持久化分区（比如 `persist:browser`），不加预加载脚本，网页拿不到 `window.api`。
- 应用自己的界面不加载任何远程页面。对话里的普通链接交给系统浏览器打开。

### 做完的情况（2026-11-13）

**两种壳先并存。** 原计划第 2 块做完 `pnpm dev:desktop` 就换成 Electron。实际改成：Electron 用新命令 `pnpm dev:electron` 启动，`pnpm dev:desktop` 继续是 Tauri，等第 4 块把终端、浏览器、文件搬完再切过去、删掉 Tauri。为什么：第 2 块的 Electron 只有 Codex，没有终端、浏览器、文件。直接切过去的话，这几周天天用的工作台会缺一半功能。

- 版本：Electron 44.10.0（10 月 27 日发布）。45 是 10 月 21 日才出的新大版本，先不追。electron-vite 6.0.0，第一个支持 Vite 8 的版本。
- 结构：`apps/desktop/src/main`（主进程）、`src/preload`（预加载脚本）、`src/shared/api.ts`（两边和界面共用的接口类型，界面通过 `@sololab/desktop/api` 引用）。electron-vite 只构建主进程和预加载脚本。开发时窗口直接加载 `apps/web` 的 Vite 地址（5173），打包时怎么放界面留到第 6 块。
- Codex：主进程的 `CodexBridge` 照 Rust 版的规矩重写：单行、8 MB 上限、stderr 留 500 行、整个进程组一起停。`CodexRuntime` 管固定版本的下载、sha512 校验、解压和 `--version` 检查。装在 `~/Library/Application Support/app.sololab.desktop/codex`，跟 Tauri 版同一个目录，装过的不用重下。Rust 版的单元测试改写成了 Vitest（`apps/desktop/test`）。
- 界面这边新加 `src/lib/desktop.ts`，Codex 运行时、选项目、选附件、打开登录链接、同步窗口深浅色，都按当前的壳走 Tauri 或 Electron。新的 `ElectronCodexTransport` 跟 Tauri 版用同一组测试。终端、浏览器、文件还直接调 Tauri，在 Electron 里暂时用不了（第 4 块）。
- 安全：窗口开 `contextIsolation` 和 `sandbox`，关 `nodeIntegration`。每个 IPC 请求都检查是不是主窗口自己的页面发的。跳到别的地址、`window.open` 一律交给系统浏览器。应用页面的权限请求（摄像头、通知这些）一律拒绝。
- 窗口拖动：Electron 里给 `data-tauri-drag-region` 加了 CSS 的 `app-region: drag`，里面的按钮设成 `no-drag`。
- CI 装依赖时跳过 Electron 本体下载（`ELECTRON_SKIP_BINARY_DOWNLOAD`）。
- 检查：`pnpm lint`、`pnpm typecheck`、`pnpm test`、网页构建、Storybook 构建、`electron-vite build`、`cargo check` 都通过。另外用主进程的代码连了真的 Codex 0.164.0：握手成功，读到 ChatGPT 登录，停得干净（不调模型，不花额度）。

## 六、第 3 块：Codex 中心挪到主进程

现在 `CodexClient` 跑在界面里，Rust 只负责转发每一行。换到 Electron 以后，主进程本身就是 Node，可以把 `CodexClient` 直接放到主进程里。

**为什么要挪**：总计划里定了以后 personal agent 要能调用 Codex。Codex 进程和会话放在主进程统一管，界面和以后的 agent 就是同一个「Codex 中心」的两个使用方，不用再起第二份 Codex，也不会互相抢。

要做的事：

- 主进程里只有一份 app-server，所有会话都在这一份里跑。
- 「Codex 中心」对外提供：开会话、恢复会话、发消息、插话、打断、回复审批、订阅事件。界面通过 IPC 用它。
- 审批请求由中心暂存，按原来的请求 ID 回给 app-server。审批一律推给界面，由人决定。
- 每个会话记下发起方（V1 只有「人」这一种），存在本地设置里。界面上先不显示，等真有第二个使用方再做。
- 流式增量事件很密，主进程按大约 16ms 合并一次再发给界面，避免每个 token 都触发一次重渲染。
- 进程崩溃后退避重启，最多 5 次；正在跑的会话标成「已断开」，由人决定要不要恢复。

**不做的事**：不给 agent 写调用接口，不做远程控制。只把结构摆对。

### 做完的情况（2026-11-13）

三层，各管一件事：

| 在哪 | 是什么 | 干什么 |
| --- | --- | --- |
| `packages/codex-protocol/src/client.ts` | `CodexConnection` 接口 | 用 Codex 的一方依赖的方法（`request`、`on`、`handle`……）。`CodexClient` 实现它 |
| `packages/codex-protocol/src/center.ts` | `RemoteCodexClient` 替身 | 也实现 `CodexConnection`，调用经一个 port 转给中心。不依赖 Electron，单独能测 |
| `apps/desktop/src/main/codex-center.ts` | Codex 中心 | 一份 app-server、一个真正的 `CodexClient`，审批、重启、记发起方都在这 |

- **界面几乎没改**：七个文件里的类型从 `CodexClient` 换成 `CodexConnection`，调用一行没动。Electron 里 `use-codex` 拿到的是替身，Tauri 里还是原来的 `CodexClient`。第 2 块写的 `ElectronCodexTransport` 删了，被替身取代。
- **审批**：中心用 `CodexClient.handleAny`（这次新加的）接住所有服务端请求，先存着，推给订阅方，等人回答。页面刷新后重新订阅，中心会把还没回答的再发一遍。替身收到时如果审批组件还没挂上，会等最多 5 秒，等它注册了 handler 再交给它，超时才回「方法不存在」。这个坑是写测试时发现的：一开始替身马上回「方法不存在」，刷新页面会把正在等的审批直接弄失败。
- **合并增量**：`event-batcher.ts` 把通知攒 16ms 再一批发给界面。审批请求、断开、就绪这类事件马上发，并且先带上攒着的通知。请求的结果回给界面之前也先清一次，顺序跟 app-server 发的一样。
- **崩溃重启**：app-server 意外退出，中心按 0.5、1、2、4、8 秒退避重启，连续 5 次还不行就停，等用户手动重连。跑满 60 秒再退出不算「连续」。重启好了中心发 `ready`，界面自动重连。主动重启（重新读登录）不算崩溃。
- **发起方**：`thread/start`、`thread/fork` 成功后，记到应用数据目录的 `codex-thread-origins.json`。界面发的记 `user`。中心的 `request` 带一个 `origin` 参数，以后 agent 调的时候传 `agent`。
- **错误跨进程**：Electron 的 IPC 传不了错误类型。`CodexError`（带 code，比如服务端忙 `-32001`）和断开错误拆成普通对象传过去，到界面再拼回来，界面原来按 code 判断的逻辑照常工作。
- 顺手修的旧问题：Codex 的「异步提问」（`request_user_input_async`）问完通常还会再补一句话。原来选择列表只挂在这一轮的最后一条消息上，所以一补话列表就没了，刷新后也回不来；问题还会显示两遍（消息正文里已经排好了一份）。现在挂在「这一轮最后一个还没回答的提问」上（`lib/coding/async-question.ts`），带提问的消息不再重复显示正文。Storybook 里加了这个场景。这个跟审批不是一回事：异步提问不是服务端请求，Codex 不等你回答，你之后的回答就是一条新消息。
- 测试：替身 7 个（错误还原、通知分发、审批、补发、等 handler、断开），中心 6 个（用一个 Node 写的假 app-server：握手、记发起方、审批补发、崩溃重启、次数上限、主动重启、合并增量）。
- 检查：`pnpm lint`、`pnpm typecheck`、`pnpm test`、`electron-vite build` 都通过。另外用中心 + 替身连了真的 Codex 0.164.0：读到登录、拉到模型列表和会话列表，错误码照原样传回来（不调模型，不花额度）。

## 七、第 4 块：右侧面板的原生能力

四个面板的界面代码保留，只换掉底下调原生能力的那一层：

- **终端**：node-pty，一个标签一个进程，关标签或退出应用时把整个进程组都杀掉。
- **浏览器**：`WebContentsView` 按界面上占位元素的位置摆放（用 `ResizeObserver` 量尺寸，发给主进程调 `setBounds`）。弹窗、命令面板这类浮层打开时，先隐藏视图、换成截图占位，关掉浮层再恢复。原来的标签页、`.claude/launch.json` 一键启动服务都保留。
- **文件和改动**：继续走 app-server 自带的 `fs/*` 和 `command/exec`，跟壳没关系，应该不用改。

### 做完的情况（2026-11-14）

- **顺序**：先搬、再看、再删。三块原生能力搬到 Electron，你在 Electron 里把四个面板都用一遍，没问题了再把 `pnpm dev:desktop` 换成 Electron、删掉 `src-tauri`。
- **界面**：三个面板里直接调 Tauri 的地方都改成调 `lib/desktop.ts`，按当前的壳走 Tauri 或 Electron。面板自己的逻辑没动。
- **终端**（`main/terminal.ts`）：node-pty 1.1.0。它用 N-API（Node 给原生模块的稳定接口），自带的 Apple 芯片预编译文件在 Electron 里直接能用，不用按 Electron 版本重新编译。跑用户自己的 shell，当登录 shell 启动；关标签、退出 App 时给整个进程组发 SIGHUP，终端里起的 dev server 也会一起退。Electron 版推给界面的是文字，Tauri 版是字节，xterm 两种都能直接写。
- **浏览器**（`main/browser.ts`）：每个标签一个 `WebContentsView`，所有标签共用持久化分区 `persist:browser`。不加预加载脚本、开沙箱；只开 http、https；网页开新窗口交给界面开成新标签；权限只放行写剪贴板。「清除浏览数据」清整个 `persist:browser` 分区，不碰 App 自己的数据。Tauri 版要求 macOS 14，Electron 版没有这个限制。
- **文件**（`main/files.ts`）：跟 Rust 版一样用系统的 `open` 命令，「打开方式」的应用只能从固定列表里选。原来担心 Electron 列不出应用，其实 Rust 版本来就是写死的列表，照搬就行。
- **安全**：每个参数在主进程里都检查类型；终端、浏览器标签的 id 只认字母、数字和横线。
- 测试：真开一个 pty 写入、读输出、读退出码；参数检查；网址只认 http(s)；端口检测；文件操作的拒绝规则。共 5 个。
- 检查：`pnpm lint`、`pnpm typecheck`、`pnpm test`、`electron-vite build` 都通过。
- **切过去、删掉 Tauri**（四个面板在 Electron 里看过以后）：
  - `pnpm dev:desktop` 现在启动的就是 Electron，`dev:electron` 这个临时命令删了。
  - 删了 `apps/desktop/src-tauri`（连同本机约 15 GB 的 Rust 编译缓存）、`@tauri-apps/*` 依赖、界面里 Tauri 那一路（`tauri-transport.ts`、`desktop.ts` 和 `use-codex` 里的分支）。`desktop.ts` 现在每个函数就是一行，转给 `window.sololab`。
  - App 图标挪到 `apps/desktop/resources/`，第 6 块打包时用。
  - 拖动窗口的属性从 `data-tauri-drag-region` 改名成 `data-drag-region`，样式不再只在 Electron 里生效（浏览器里本来也拖不了窗口，没影响）。
  - 原来 `apps/web` 的 `build:desktop`（给 Tauri 打包用的）删了，第 6 块重新定打包流程。

## 八、第 5 块：控制台报错发给 Codex

- 主进程监听浏览器视图的 `console-message`，收集 error 级别的消息，还有页面加载失败和未捕获的异常。
- 每次页面跳转就清空列表。
- 浏览器工具栏上显示报错数量，点开是列表。每条有「发给 Codex」，另有「全部发送」。
- 点了以后把报错内容、页面地址、源文件和行号填进当前会话的输入框，由人确认后再发。不自动发，因为要不要打断 Codex 手上的活，由人决定。

### 做完的情况（2026-11-14）

- **收集**（`main/browser.ts`）：每个标签的网页视图监听三种报错：控制台 error 级别的消息、没接住的异常（在 Chromium 里也是一条 error 消息）、页面加载失败（「已取消」不算，那是用户点了停止或者又跳走了）。主框架跳到新页面时发一个「清空」，页内跳转（单页应用改地址）不清。
- **显示**：报错跟着标签走，每个标签最多留最近 100 条。地址栏右边出一个红色角标，写着报错数，点开是列表：每条有内容、出错的文件和行号、「发给 Codex」按钮，上面有「全部发给 Codex」和「清空」。弹出层是 dialog，开着的时候原生网页视图会藏起来，不会挡住它。
- **发给 Codex**：把报错整理成一段话（页面地址、每条报错、位置，`lib/coding/console-errors.ts`），经面板之间的信箱（`panel-requests.ts` 新加的 `composerRequests`）交给对话区，接在草稿后面，光标放进输入框。不自动发，要不要打断 Codex 手上的活由人决定。
- `Composer` 加了一个可选的 `focusKey`：值一变就把光标放进输入框、移到最后。
- 测试：报错整理成文字的格式（一条、多条、多行、不同页面）、最多 100 条。共 5 个。
- 检查：`pnpm lint`、`pnpm typecheck`、`pnpm test`、`electron-vite build`、Storybook 构建都通过。

## 九、第 6 块：打包、发布、更新

流程和细节单独写在 `docs/release.md`，分两部分：

- **A. 本机发布**：签名打包，一条 `pnpm release:local` 装进「应用程序」。V1 做这个，第 7 块自用靠它。
- **B. 云端发布**：公证、上传、App 里自动更新。要在第二台 Mac 上装，或者想让 App 自己更新时再做，不算进 V1 的验收。

为什么分开：A 已经能满足「天天用它写 SoloLab」。公证每次要等几分钟、要联网；自动更新要多一个放文件的地方和一套密钥管理。这些等真的需要再加，不影响 A。

进度看 `docs/release.md` 第二节最后的「状态」清单。

## 十、第 7 块：自用与打磨

开始用它写 SoloLab 以后，遇到的问题都记在下面，按影响大小排。

旧版里已知还没做的：

- [ ] 在对话里点文件路径，直接在文件面板打开。

自用中发现的问题：

- [x] 深色主题看久了刺眼（2026-11-14，Hugo 指定色值）。侧栏背景 `#202020`、常规文字 `#B0B0B0`、选中文字 `#F0EFED`；主区背景 `#191919`、正文 `#F0EFED`。在 `styles.css` 转为 OKLCH，浅色不变。Coding、笔记、设置和外框侧栏统一使用这套配色；BlockNote 自带的正文颜色也接到应用语义变量。

- [x] 安全模式去掉「只读」，只剩请求批准、自动、完全访问三种，默认「自动」（2026-11-14，Hugo 定）。不在项目里的聊天原来强制只读，现在也用默认的「自动」：只读下 Codex 连笔记这类工具都用不了。以前存下来的「只读」会按「自动」算。验收脚本里只读那一项也去掉了。代码还没在 App 里看过。
- [ ] Codex 回复里的文件引用没渲染，直接露出 `:codex-file-citation{path="..." purpose="output"}` 这串原文（2026-11-14，在笔记文件夹里用时看到）。

## 十一、踩坑记录

- node-pty 1.1.0 发布包里的 `spawn-helper` 没有可执行权限，开终端会报 `posix_spawnp failed`。`apps/desktop` 加了 postinstall 脚本（`scripts/fix-node-pty.mjs`），每次装完依赖补上权限。node-pty 修好以后可以删掉。

- 测第 3 块时以为「选择列表刷新后没了」是审批补发的问题，查了 `~/.codex/sessions` 里的会话记录才发现：那是 Codex 的异步提问，工具调用马上返回 `{"accepted":true}`，轮次接着跑完，根本没走审批。排查 Codex 行为时，先看这份记录，比猜快。

- 删 iOS 时顺手去掉了 `.gitignore` 里 Xcode 的忽略规则，结果本机残留的 `apps/ios/**/.build` 编译缓存被 Biome 扫到，`pnpm lint` 报了几十个错。删目录的时候要连本机的缓存一起删，不能只删提交的文件。
- 删 `fixtures/` 以后 Storybook 构建挂了，`markdown.stories.tsx` 还在引用 `fixtures/markdown/samples.md`。光靠类型检查查不出来，因为 `?raw` 导入不在 tsc 的检查范围里，要跑一遍 Storybook 构建才看得到。

## 十二、深色配色调整（2026-11-14）

深色变量调整明细（`apps/web/src/styles.css`）：

| 变量 | 原值 | 新值 | 用途 |
| --- | --- | --- | --- |
| `--background` | `oklch(0.145 0 0)` | `oklch(0.213423 0 0)` | 主区 `#191919` |
| `--foreground` | `oklch(0.985 0 0)` | `oklch(0.952339 0.00288 84.559)` | 正文 `#F0EFED`，保留指定色的轻微暖色 |
| `--sidebar` | `oklch(0.205 0 0)` | `oklch(0.243535 0 0)` | 侧栏 `#202020` |
| `--sidebar-foreground` | `oklch(0.985 0 0)` | `oklch(0.757207 0 0)` | 侧栏常规文字 `#B0B0B0` |
| `--card`、`--popover` | `oklch(0.205 0 0)` | `var(--sidebar)` | 卡片和弹层沿用侧栏表面色 |
| `--card-foreground`、`--popover-foreground`、`--secondary-foreground`、`--accent-foreground` | `oklch(0.985 0 0)` | `var(--foreground)` | 表面文字同步正文色 |
| `--sidebar-primary-foreground`、`--sidebar-accent-foreground` | `oklch(0.985 0 0)` | `var(--foreground)` | 选中或强调的侧栏文字 |

侧栏用 `data-surface="sidebar"` 标记，在深色下把局部 `foreground`、`muted-foreground` 映射到 `sidebar-foreground`，避免旧组件里的主区文字色覆盖侧栏规则。选中项根据已有的 `aria-current`、`aria-pressed` 和 `data-active` 状态使用 `sidebar-accent-foreground`。外侧功能栏选中按钮也改用深色侧栏强调色，避免浅色底块。

BlockNote 深色变量映射（保留用户给正文单独设置的文字颜色）：编辑器背景 `#1F1F1F` → `background`，编辑器文字 `#CFCFCF` → `foreground`；菜单背景 `#1F1F1F` → `popover`、文字 `#CFCFCF` → `popover-foreground`；提示背景 `#161616` → `popover`、文字 `#CFCFCF` → `popover-foreground`；悬停背景 `#161616` → `accent`、文字 `#CFCFCF` → `accent-foreground`；选中文字 `#CFCFCF` → `foreground`。代码编辑器和终端已读取全局语义变量，无需再定义一套颜色。

开发版已目视检查笔记页、Coding 工作台和设置页：主区、侧栏、正文与选中导航的颜色统一，BlockNote 不再出现另一块独立的灰底。浅色变量保持原值。

## 十三、Mac 窗口外框毛玻璃（2026-11-14）

Hugo 最终确认：只有侧栏和主区外围的窗口外框带 macOS 背景模糊。内部侧栏保持 #202020、主内容区保持 #191919 实色，文字配色不变。

- Electron 主窗口仅在 macOS 使用 `vibrancy: "under-window"`、`visualEffectState: "active"`，开启透明窗口并把窗口底色设为透明。保持材质活跃，避免失焦时退化为不明显的底色。接口依据 [Electron BrowserWindow 文档](https://www.electronjs.org/docs/latest/api/browser-window/#winsetvibrancytype-options-macos)。
- 原生窗口中的 html、body 和包住侧栏与主区的框架不再铺不透明底色。`data-window-shell` 叠加 12% 的 sidebar 语义色；只有标记 `data-window-chrome` 的标题栏、左侧功能栏，以及外围窄边透出材质。内部侧栏仍使用不透明的 sidebar 色；外框的最终颜色则随背后内容变化。
- Coding 主面板和笔记正文单独保留 `bg-background`；未选笔记库的空状态也有实色背景，避免正文区透出桌面。页面里的卡片、设置弹窗等继续按原来的内容表面处理。
- CSS 仅针对 `data-platform="macos"` 生效；本地浏览器保留实色。在支持的系统中，`prefers-reduced-transparency: reduce` 会把外框底色恢复成不透明 sidebar 色。
- lint、类型检查和主进程构建通过。已重启开发版，检查正常启动、窗口布局和主区实色边界。Hugo 已确认当前背景模糊效果可以，随后收窄了作用范围；正式版未安装或替换。

- macOS 27.2.1 补充排查：原生查询确认 Reduce Transparency 和 Increase Contrast 均为 false。旧方案 sidebar + 50% 底色的效果不明显，改用 under-window + active、12% 染色层和显式透明色 `#00000000`。彩色背景对照中，单窗口截图仍为均匀材质灰；随后 Hugo 在实时窗口中确认模糊效果可以，并要求内部侧栏恢复实色。网页根 color-scheme 的临时实验已撤回，诊断日志已移除。

## 十四、Coding 聊天区域拖放附件（2026-11-14）

- 图片、普通文件和文件夹可以拖入整个聊天主区域，包括消息列表、空白区和输入框；左右侧栏不接收附件。拖入时覆盖聊天区域显示提示，放下后进入已有待发送附件列表，按路径去重并聚焦输入框，不自动发送，不改草稿。点击选择附件继续可用。
- 预加载用 Electron `webUtils.getPathForFile` 获取本机路径，白名单 IPC 在主进程检查文件并分类。选择器和拖放复用同一分类函数，不读取文件内容、不新增网络上传。没有本机路径的网页虚拟文件返回错误，提示改用附件选择器。
- 禁用或发送处理中不添加拖入附件，并拦截浏览器默认打开文件的行为；普通文字拖放保留默认处理。
- 6 项回归通过：文件分类与去重、非法路径、多个文件拖放及嵌套区域提示、离开与文字拖放、禁用状态、聊天区域与两侧栏的范围及事件去重。lint、类型检查通过；前端和桌面构建在首次接入时通过，开发版已重启加载新预加载接口。Finder 到聊天区的实际跨窗口拖放尚未实测，没有发送真实 Codex 请求。
- 待发送附件移到输入框内部上方：图片复用已发送附件的本机预览逻辑，显示缩略图和移除按钮，普通文件保留名称。输入框随附件撑高，移除后恢复；附件卡片保持单排，超出输入框宽度时横向滚动，不换行。开发版用提供的截图验证了读取、显示和移除，测试附件已移除，没有发送给 Codex。输入框和已发送附件共 7 项回归、lint、类型检查通过。
- 常见格式附件卡片：PDF、Word／Pages、表格、演示文稿、Markdown、文本、代码、配置、压缩包、音频、视频和其他图片格式各有图标、格式标签与配色；文件夹采用横向卡片，未知格式显示通用文件。现有可预览图片仍显示真实缩略图，其他格式只做类型样式，不读取内容生成缩略图。长文件名省略，完整路径保留在提示中。新增常见格式和长文件名 Storybook 示例，格式与附件相关 24 项测试、lint、类型检查通过；本轮目视检查因浏览器操作超时未完成。
