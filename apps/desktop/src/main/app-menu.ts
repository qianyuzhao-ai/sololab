/**
 * macOS 顶部应用菜单栏模板（支持简体中文与 English）。
 *
 * 为什么单独定义菜单而不是沿用 Electron 默认菜单：
 * - Electron 内置默认菜单只有固定英文（File / Edit / View / Window / Help），没法随应用内语言设置实时切换；
 * - 显式为标准原生 role 配上对应语言的 label，既能保留所有系统快捷键与原生行为，又能跟着用户选的语言即时刷新。
 */
import type { MenuItemConstructorOptions } from "electron";
import type { AppLocale } from "../shared/locale.ts";

export type AppMenuOptions = {
  appName: string;
  isMac?: boolean;
  locale?: AppLocale;
  onOpenSettings?: () => void;
};

type AppMenuLabels = {
  about: (appName: string) => string;
  settings: string;
  services: string;
  hide: (appName: string) => string;
  hideOthers: string;
  unhide: string;
  quit: (appName: string) => string;
  file: string;
  closeWindow: string;
  edit: string;
  undo: string;
  redo: string;
  cut: string;
  copy: string;
  paste: string;
  pasteAndMatchStyle: string;
  delete: string;
  selectAll: string;
  speech: string;
  startSpeaking: string;
  stopSpeaking: string;
  view: string;
  reload: string;
  forceReload: string;
  toggleDevTools: string;
  resetZoom: string;
  zoomIn: string;
  zoomOut: string;
  toggleFullscreen: string;
  window: string;
  minimize: string;
  zoom: string;
  front: string;
};

const MENU_LABELS: Record<AppLocale, AppMenuLabels> = {
  "zh-CN": {
    about: (appName) => `关于 ${appName}`,
    settings: "设置…",
    services: "服务",
    hide: (appName) => `隐藏 ${appName}`,
    hideOthers: "隐藏其他",
    unhide: "全部显示",
    quit: (appName) => `退出 ${appName}`,
    file: "文件",
    closeWindow: "关闭窗口",
    edit: "编辑",
    undo: "撤销",
    redo: "重做",
    cut: "剪切",
    copy: "复制",
    paste: "粘贴",
    pasteAndMatchStyle: "粘贴并匹配样式",
    delete: "删除",
    selectAll: "全选",
    speech: "语音",
    startSpeaking: "开始朗读",
    stopSpeaking: "停止朗读",
    view: "显示",
    reload: "重新加载",
    forceReload: "强制重新加载",
    toggleDevTools: "切换开发者工具",
    resetZoom: "实际大小",
    zoomIn: "放大",
    zoomOut: "缩小",
    toggleFullscreen: "切换全屏",
    window: "窗口",
    minimize: "最小化",
    zoom: "缩放",
    front: "前置全部窗口",
  },
  en: {
    about: (appName) => `About ${appName}`,
    settings: "Settings…",
    services: "Services",
    hide: (appName) => `Hide ${appName}`,
    hideOthers: "Hide Others",
    unhide: "Show All",
    quit: (appName) => `Quit ${appName}`,
    file: "File",
    closeWindow: "Close Window",
    edit: "Edit",
    undo: "Undo",
    redo: "Redo",
    cut: "Cut",
    copy: "Copy",
    paste: "Paste",
    pasteAndMatchStyle: "Paste and Match Style",
    delete: "Delete",
    selectAll: "Select All",
    speech: "Speech",
    startSpeaking: "Start Speaking",
    stopSpeaking: "Stop Speaking",
    view: "View",
    reload: "Reload",
    forceReload: "Force Reload",
    toggleDevTools: "Toggle Developer Tools",
    resetZoom: "Actual Size",
    zoomIn: "Zoom In",
    zoomOut: "Zoom Out",
    toggleFullscreen: "Toggle Full Screen",
    window: "Window",
    minimize: "Minimize",
    zoom: "Zoom",
    front: "Bring All to Front",
  },
};

/** 生成按当前语言本地化的应用菜单栏模板（纯函数，方便单元测试校验）。 */
export function buildAppMenuTemplate(options: AppMenuOptions): MenuItemConstructorOptions[] {
  const { appName, isMac = true, locale = "zh-CN", onOpenSettings } = options;
  const labels = MENU_LABELS[locale];

  const appSubmenu: MenuItemConstructorOptions[] = [
    { role: "about", label: labels.about(appName) },
    ...(onOpenSettings
      ? [
          { type: "separator" as const },
          {
            label: labels.settings,
            click: () => onOpenSettings(),
          },
        ]
      : []),
    { type: "separator" },
    { role: "services", label: labels.services },
    { type: "separator" },
    { role: "hide", label: labels.hide(appName) },
    { role: "hideOthers", label: labels.hideOthers },
    { role: "unhide", label: labels.unhide },
    { type: "separator" },
    { role: "quit", label: labels.quit(appName) },
  ];

  const fileSubmenu: MenuItemConstructorOptions[] = isMac
    ? [{ role: "close", label: labels.closeWindow }]
    : [{ role: "quit", label: labels.quit(appName) }];

  const editSubmenu: MenuItemConstructorOptions[] = [
    { role: "undo", label: labels.undo },
    { role: "redo", label: labels.redo },
    { type: "separator" },
    { role: "cut", label: labels.cut },
    { role: "copy", label: labels.copy },
    { role: "paste", label: labels.paste },
    ...(isMac
      ? [
          { role: "pasteAndMatchStyle" as const, label: labels.pasteAndMatchStyle },
          { role: "delete" as const, label: labels.delete },
          { role: "selectAll" as const, label: labels.selectAll },
          { type: "separator" as const },
          {
            label: labels.speech,
            submenu: [
              { role: "startSpeaking" as const, label: labels.startSpeaking },
              { role: "stopSpeaking" as const, label: labels.stopSpeaking },
            ],
          },
        ]
      : [
          { role: "delete" as const, label: labels.delete },
          { type: "separator" as const },
          { role: "selectAll" as const, label: labels.selectAll },
        ]),
  ];

  const viewSubmenu: MenuItemConstructorOptions[] = [
    { role: "reload", label: labels.reload },
    { role: "forceReload", label: labels.forceReload },
    { role: "toggleDevTools", label: labels.toggleDevTools },
    { type: "separator" },
    { role: "resetZoom", label: labels.resetZoom },
    { role: "zoomIn", label: labels.zoomIn },
    { role: "zoomOut", label: labels.zoomOut },
    { type: "separator" },
    { role: "togglefullscreen", label: labels.toggleFullscreen },
  ];

  const windowSubmenu: MenuItemConstructorOptions[] = isMac
    ? [
        { role: "minimize", label: labels.minimize },
        { role: "zoom", label: labels.zoom },
        { type: "separator" },
        { role: "front", label: labels.front },
      ]
    : [
        { role: "minimize", label: labels.minimize },
        { role: "close", label: labels.closeWindow },
      ];

  const template: MenuItemConstructorOptions[] = [];
  if (isMac) {
    template.push({
      label: appName,
      submenu: appSubmenu,
    });
  }
  template.push(
    { label: labels.file, submenu: fileSubmenu },
    { label: labels.edit, submenu: editSubmenu },
    { label: labels.view, submenu: viewSubmenu },
    { label: labels.window, role: "windowMenu", submenu: windowSubmenu },
  );
  return template;
}
