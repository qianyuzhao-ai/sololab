# 打包和发布

2026-11-14 开始

这份文档管 Mac App 怎么从代码变成装在「应用程序」里的 SoloLab，以及以后怎么更新。分两部分：

- **A. 本机发布**：在这台 Mac 上构建、签名，装进「应用程序」。V1 用这个。
- **B. 云端发布**：公证、上传到一个地址，已经装好的 App 自己发现新版本、提示更新。要在第二台 Mac 上装，或者想让 App 自己更新时再做。

V1 的施工状态记在 `docs/v1.md` 第 6 块，这里只写流程本身。以后每次发版都照这份文档走，踩了坑记在最后一节。

---

## 一、整条流程和几个名词

```text
改版本号 → 构建（electron-vite 打主进程，apps/web 打界面）→ electron-builder 打包成 SoloLab.app
        → 签名 →（B 才有）公证 → 订票 → 出 dmg 和 zip → 上传 → 已装的 App 发现新版本 → 你点「重启更新」
```

- **签名**：用苹果发的「Developer ID Application」证书给 App 盖章，证明是你做的、没被改过。
- **公证**：把 App 传给苹果扫一遍恶意软件，扫完发一张「票」。从网上下载的 App 没公证，macOS 会拦着不让开。
- **订票（staple）**：把公证的票钉在 App 上，离线也能验证。
- **asar**：Electron 把 App 的代码打成一个只读的归档文件。原生模块（比如 node-pty）不能放在里面，要解出来。
- **自动更新**：App 里的 electron-updater 定期去一个地址读 `latest-mac.yml`，发现版本更高就下载 zip、换掉自己。macOS 上必须签名才能自动更新，新旧版本要用同一张证书签。

工具版本（2026-11-14 选定，都发布满两周）：

| 工具 | 版本 | 干什么 |
| --- | --- | --- |
| electron-builder | 26.18.1 | 打包、签名、公证、出 dmg 和 zip、上传。v27 还是 alpha，不用 |
| electron-updater | 6.8.12 | App 里的自动更新（只在 B 用） |

为什么签名在 A 就做：不签名的话，每次重新构建，macOS 都当成一个新 App，文件夹访问、钥匙串这些授权会反复弹窗。

---

## 二、A. 本机发布

### 1. 准备（只做一次）

#### 申请 Developer ID Application 证书

这张证书是「在 App Store 外面分发 Mac App」用的。只有开发者账号的**账户持有人**（Account Holder，就是付年费的那个人）能建。

**方法一：用 Xcode（推荐，最省事）**

Xcode 会自己生成私钥、申请证书、装进钥匙串，一步到位。

1. 打开 Xcode → 菜单「Xcode」→「Settings…」（设置）→「Accounts」（账户）。
2. 左下角「+」登录你的 Apple ID（登过就跳过）。
3. 选中你的账号，右边选你的团队（Team），点「Manage Certificates…」（管理证书）。
4. 左下角「+」→ 选「Developer ID Application」。
5. 等几秒，列表里出现一张新证书就好了。

**方法二：在网页上申请**

要自己先做一个「证书签名请求」（CSR，一个带着你公钥的小文件，私钥留在本机钥匙串里）。

1. 打开「钥匙串访问」（Keychain Access）→ 菜单「钥匙串访问」→「证书助理」→「从证书颁发机构请求证书…」。
2. 填你的邮箱和名字，「CA 电子邮件地址」留空，选「存储到磁盘」，存下 `CertificateSigningRequest.certSigningRequest`。
3. 打开 [developer.apple.com → Certificates](https://developer.apple.com/account/resources/certificates/add)，点「+」。
4. 选「Developer ID Application」→「Continue」。
5. Profile Type 选 **G2 Sub-CA (Xcode 11.4.1 or later)**，上传刚才的 CSR 文件。
6. 下载生成的 `.cer` 文件，双击，装进「登录」钥匙串。

#### 检查装好了没有

在终端跑：

```bash
security find-identity -v -p codesigning
```

能看到一行 `Developer ID Application: 你的名字 (团队 ID)`，后面写着 `1 valid identities found`，就好了。

要是显示 0 个，或者证书在钥匙串里标着「不受信任」，一般是缺苹果的中间证书。去 [Apple PKI](https://www.apple.com/certificateauthority/) 下载 **Developer ID - G2** 那张，双击装上，再查一次。

#### 备份证书（重要）

私钥只在生成它的这台 Mac 上，苹果那边没有。Mac 坏了、重装了，私钥就没了，只能重新申请一张。Developer ID 证书数量有上限，而且换证书以后，旧版本 App 的自动更新会断（B 部分）。

1. 「钥匙串访问」里找到「Developer ID Application: …」，展开能看到下面挂着一把私钥。
2. 右键证书（不是私钥）→「导出…」→ 格式选 `.p12`，设一个密码。
3. `.p12` 文件和密码存进密码管理器。**不要放进仓库，也不要发给任何人。**

B 部分在 GitHub Actions 上构建时，也是用这个 `.p12`。

### 2. 怎么发布（命令做好以后）

```bash
pnpm release:local
```

它会依次：

1. 构建主进程、预加载脚本和界面；
2. electron-builder 打包成 `SoloLab.app` 并签名（只出 App，不出 dmg，不公证）；
3. 退出正在跑的 SoloLab；
4. 用新的换掉 `/Applications/SoloLab.app`；
5. 重新打开。

这就是 A 阶段的「更新」：改完代码，跑一次这个命令。

版本号写在 `apps/desktop/package.json`。A 阶段可以不改，B 阶段每次发版都要改。

### 3. 这个项目要特别处理的地方

| 问题 | 原因 | 打算怎么做 |
| --- | --- | --- |
| 正式版加载不了界面 | 开发时窗口加载 Vite 的 `http://localhost:5173`。正式版要加载打包进去的网页；用 `file://` 打开时地址变成 `/Users/.../index.html`，路由（TanStack Router）认不出来 | 注册一个自己的协议 `app://sololab/`，主进程从包里读 `apps/web` 的构建产物；找不到的路径都回 `index.html`。主进程的安全检查（`isAppUrl`）跟着改成认这个协议 |
| 开发版和正式版会互相挡 | 两个都叫 SoloLab、用同一个数据目录；「只能开一个」的锁是按数据目录算的，开着正式版就起不来开发版。自用阶段正是要「用正式版开发 SoloLab」 | 开发版改名 SoloLab Dev，用自己的数据目录；本机 ACP CLI（如 `agy`）由系统共用 |
| pnpm 跟 electron-builder 不太合 | pnpm 的 `node_modules` 全是软链接，electron-builder 26 收集依赖时出过好几次 bug | 主进程、预加载脚本已经被 electron-vite 打成单文件，运行时只剩 `node-pty` 一个原生依赖。`@sololab/agent-protocol` 已经打进主进程，打包只收 `node-pty`。先试 electron-builder 自己收；不行就退到「临时目录 + npm 装 node-pty」 |
| node-pty 是原生模块 | `.node` 文件和 `spawn-helper` 不能放在 asar 里 | `asarUnpack` 解出 node-pty；electron-builder 会给解出来的二进制也签名。只留 `darwin-arm64` 的预编译文件 |
| 从 Finder 启动拿不到 PATH | 从 Finder、Dock 打开的 App 只有系统默认的 PATH，没有 Homebrew、nvm、`~/.local/bin` 这些。终端是登录 shell 不受影响，但拉起 ACP CLI（如 `agy`）或跑命令时可能找不到 | 启动时跑一次 `$SHELL -ilc env`，把 PATH 并进主进程的环境变量，同时在查找本机 CLI 时兜底检查 `~/.local/bin` |
| 签名的权限声明 | 开了「强化运行时」（hardened runtime，公证必须开）以后，App 能做的事要事先声明 | electron-builder 26 的默认声明（允许 JIT）对普通 Electron App 就够了。先不写自己的声明文件，出问题再加 |
| 签名太慢 | 签名时默认每个文件都去苹果的时间戳服务器盖一个时间戳，一个大约 3.5 秒。Electron 有几百个要签的文件，第一次打包签了 18 分钟还没完 | 本机发布不要时间戳：`electron-builder.json` 里 `mac.timestamp` 设成 `"none"`，打包降到大约 11 秒。时间戳只有公证才要，B 部分发布时去掉这个设置 |
| 图标 | 新版 macOS 的图标是 Icon Composer 做的 `.icon` 文件，要用苹果的 `actool` 编译 | `apps/desktop/resources/sololab-logo.icon`（Hugo 用 Icon Composer 做的）。electron-builder 26.18.1 认 `.icon`：打包时调 `actool` 编出 `Assets.car`（macOS 26 以上用，带玻璃效果）和一份 `icon.icns`（老系统用）。要装 Xcode 26 以上 |
| ACP CLI 本体（如 `agy`） | 不打进安装包 | v2.0 起直接调用用户本机安装的官方未修改 CLI，SoloLab 不下载也不打包任何厂商的二进制 |

### 4. 现在的做法（2026-11-14）

| 文件 | 干什么 |
| --- | --- |
| `apps/desktop/electron-builder.json` | 打包配置：App 名字和 id、只收 `out/` 和 node-pty、界面放进 `Resources/renderer`、只解出 node-pty、只留中英文语言包、签名不加时间戳、不公证 |
| `apps/desktop/scripts/release-local.mjs` | `pnpm release:local` 的脚本。加 `--no-install` 只打包不安装 |
| `apps/desktop/src/main/app-identity.ts` | 开发版叫 SoloLab Dev，数据在 `~/Library/Application Support/SoloLab Dev`；正式版叫 SoloLab |
| `apps/desktop/src/main/renderer-protocol.ts` | `app://sololab/` 协议：从安装包读界面，前端路由的地址回 `index.html`，页面加 CSP |
| `apps/desktop/src/main/shell-path.ts` | 正式版启动时读登录 shell 的 PATH |

打包结果：`apps/desktop/release/mac-arm64/SoloLab.app`，大约 265 MB，大头是 Electron 本身。

发布时「退出旧版、换新版、重新打开」交给一个脱离终端的后台进程做。因为你很可能在 SoloLab 自己的终端里跑这个命令，SoloLab 一退出，它的终端连同脚本就没了。后台进程的日志在 `~/Library/Logs/SoloLab/release-local.log`。SoloLab 30 秒内没退出（比如卡住了），就放弃安装，新版本留在 `release/` 里。

### 5. 状态

- [x] 申请 Developer ID Application 证书并备份（Hugo，2026-11-14）
- [x] 正式版用 `app://sololab/` 加载界面
- [x] 开发版改名 SoloLab Dev，用自己的数据目录
- [x] 启动时读登录 shell 的 PATH
- [x] electron-builder 配置：签名、asarUnpack node-pty、图标
- [x] `pnpm release:local` 脚本（`--no-install` 跑通：构建、打包、签名、检查签名）
- [x] 第一次真的安装：从 Finder 打开装好的 App，四个面板都试一遍（Hugo，2026-11-14，没发现问题）
- [x] 换上新图标 `sololab-logo.icon`

---

## 三、B. 云端发布

A 跑顺以后再做。下面是现在定的方向，开工前再细化。

### 1. 还要准备的（只做一次）

**App Store Connect API Key**：给公证用。比「Apple ID + 专用密码」好：不过期，也不用两步验证。

1. 打开 [App Store Connect → 用户和访问 → 集成 → App Store Connect API](https://appstoreconnect.apple.com/access/integrations/api)。第一次用要账户持有人先点「申请访问」。
2. 「团队密钥」→「+」，名字随便起（比如 SoloLab 公证），权限选 **Developer**。
3. 下载 `AuthKey_XXXXXXXXXX.p8`。**只能下载一次**，下完马上存进密码管理器。
4. 记下页面上的 **Key ID** 和 **Issuer ID**。

electron-builder 读这三个环境变量：

```bash
APPLE_API_KEY=/path/to/AuthKey_XXXXXXXXXX.p8   # 也可以是文件内容 base64 后的一行
APPLE_API_KEY_ID=XXXXXXXXXX
APPLE_API_ISSUER=xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx
```

本机发布时写在 `apps/desktop/.env.release`（不提交，`.gitignore` 已经忽略 `.env.*`）。

**放更新文件的地方**：见下面「待定」。

### 2. 流程

1. 改 `apps/desktop/package.json` 的版本号，提交，打 `v0.x.y` 的 tag。
2. `pnpm release`：构建 → 打包签名 → 公证、订票 → 出 dmg 和 zip、`latest-mac.yml` → 上传。
3. 已经装好的 App 在下次检查时发现新版本。

### 3. App 里的自动更新

- 用 electron-updater：启动时查一次，之后每 4 小时查一次。
- 有新版本就在后台下载，下载完在界面上提示「有新版本，重启更新」。不自动重启，因为 ACP Agent 可能正在跑一轮。
- 点「重启更新」走正常的退出流程：先停 ACP Agent、关终端，再换版本。

### 4. 在哪构建

- 先在本机跑 `pnpm release`。
- 以后需要再挪到 GitHub Actions 的 macOS 机器，按 tag 触发。证书（`.p12` 的 base64 和密码）和 API Key 放进仓库的 Secrets。
- 注意：私有仓库的 macOS 机器按 10 倍算分钟数，免费的 2000 分钟只够大约 200 分钟 macOS。一次构建加公证大约 10 到 15 分钟。

### 5. 待定：更新文件放哪

仓库是私有的，GitHub Releases 不能直接用：私有仓库的 Release 要带 token 才能下载，token 就得放在 App 里。

| 选项 | 好处 | 代价 |
| --- | --- | --- |
| Cloudflare R2（推荐） | electron-builder 直接支持上传；已经有 Cloudflare 账号；有免费额度 | 安装包放在一个公开地址上，知道地址的人都能下 |
| 单独开一个公开仓库放 Release | 最省事，GitHub 免费 | 安装包公开，谁都能在 GitHub 上看到 |
| 不做自动更新 | 什么都不用配 | 每台机器都要手动装 |

安装包公开的意思是：打包后的 JS 能被解开，等于代码半公开。App 里没有任何密钥，各家 ACP CLI 的登录态由用户本机各自维护，笔记 AI 密钥存在 macOS 钥匙串里，都不在包里。

---

## 四、密钥清单

| 东西 | 干什么 | 存在哪 | 丢了怎么办 |
| --- | --- | --- | --- |
| Developer ID Application 证书 + 私钥 | 签名 | 本机「登录」钥匙串；`.p12` 备份在密码管理器 | 有 `.p12` 就重新导入；没有就重新申请一张，旧版本 App 的自动更新会断 |
| `.p12` 的密码 | 导入证书 | 密码管理器 | 只能重新导出一份 |
| App Store Connect API Key（`.p8`） | 公证（B） | 密码管理器；本机 `apps/desktop/.env.release` | 在 App Store Connect 吊销，再建一个 |

都不进仓库。

---

## 五、踩坑记录

- 钥匙串里同一张证书列出了两次（`security find-identity` 显示 2 个，指纹一样）。新版 macOS 会在登录钥匙串之外再记一份。试过按名字签名，不会报「ambiguous」，不用管。
- 第一次打包签了 18 分钟还没完。原因是每个文件都要去苹果服务器盖时间戳，一个大约 3.5 秒。本机发布关掉时间戳以后，整个打包大约 11 秒。见第二节第 3 小节。
- pnpm 装的 node_modules 是软链接，担心 electron-builder 收不全。实际 26.18.1 能认出 pnpm 工作区，只收了 node-pty 一个依赖（`app.asar` 只有 440 KB），没出问题。
- 改图标：在 Icon Composer 里改 `apps/desktop/resources/sololab-logo.icon`，再跑一次 `pnpm release:local` 就行。图标的背景（Fill）设成透明时，macOS 会垫一块系统默认的浅灰底（深色模式下是深灰）。
- electron-builder 带了一个只给 Windows 用的 `electron-winstaller`，pnpm 每次装依赖都提示它的安装脚本被拦了。加进 `pnpm-workspace.yaml` 的 `ignoredBuiltDependencies`。
- **装好的 App 一启动就弹「Cannot find package 'react'」（2026-11-14）。** 笔记用的 `@blocknote/server-util` 依赖 `@blocknote/react`，后者要 `react`，但只写成「请使用方自己装」（peerDependencies），不算它自己的依赖。开发时从仓库的 node_modules 里找得到；打包只带 `apps/desktop` 的 dependencies 列出来的那些，`react` 不在里面，装好的 App 主进程一加载就崩。修法：`apps/desktop` 的 dependencies 里加上 `react`、`react-dom`（版本跟 `apps/web` 一样）。
- **为了不再把坏的 App 装进「应用程序」，`release:local` 多了一步检查。** 打完包、装之前，用打好的 App 自己的程序跑 `scripts/check-packaged.mjs`：把主进程运行时才去找的库挨个加载一遍，有一个加载不了就停下，不往下装。它查的是「包里有没有」，查不出「界面能不能用」。
- **笔记 AI 打包验证（2026-11-14）。** 接入 `@blocknote/xl-ai@0.57.0`、AI SDK 6 和四家 Provider 后，跑 `release-local.mjs --no-install` 通过。签名有效，包内 12 个主进程依赖入口都能加载，包括 AI 插件的 server 导出。没有安装；开发版的 DeepSeek 编辑与保存已验，正式包的完整界面流程仍待验。
