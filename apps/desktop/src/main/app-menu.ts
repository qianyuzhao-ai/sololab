/**
 * macOS 顶部应用菜单栏的中文模板。
 *
 * 为什么单独定义菜单而不是沿用 Electron 默认菜单：
 * - Electron 内置默认菜单全部是英文（File / Edit / View / Window / Help）；
 * - 显式为标准原生 role 配上中文 label，可以保留所有系统快捷键与原生行为，同时让菜单栏全部显示中文。
 */
import type { MenuItemConstructorOptions } from "electron";

export type AppMenuOptions = {
  appName: string;
  isMac?: boolean;
  onOpenSettings?: () => void;
};

/** 生成中文化的应用菜单栏模板（纯函数，方便单元测试校验）。 */
export function buildAppMenuTemplate(options: AppMenuOptions): MenuItemConstructorOptions[] {
  const { appName, isMac = true, onOpenSettings } = options;

  const appSubmenu: MenuItemConstructorOptions[] = [
    { role: "about", label: `关于 ${appName}` },
    ...(onOpenSettings
      ? [
          { type: "separator" as const },
          {
            label: "设置…",
            click: () => onOpenSettings(),
          },
        ]
      : []),
    { type: "separator" },
    { role: "services", label: "服务" },
    { type: "separator" },
    { role: "hide", label: `隐藏 ${appName}` },
    { role: "hideOthers", label: "隐藏其他" },
    { role: "unhide", label: "全部显示" },
    { type: "separator" },
    { role: "quit", label: `退出 ${appName}` },
  ];

  const fileSubmenu: MenuItemConstructorOptions[] = isMac
    ? [{ role: "close", label: "关闭窗口" }]
    : [{ role: "quit", label: `退出 ${appName}` }];

  const editSubmenu: MenuItemConstructorOptions[] = [
    { role: "undo", label: "撤销" },
    { role: "redo", label: "重做" },
    { type: "separator" },
    { role: "cut", label: "剪切" },
    { role: "copy", label: "复制" },
    { role: "paste", label: "粘贴" },
    ...(isMac
      ? [
          { role: "pasteAndMatchStyle" as const, label: "粘贴并匹配样式" },
          { role: "delete" as const, label: "删除" },
          { role: "selectAll" as const, label: "全选" },
          { type: "separator" as const },
          {
            label: "语音",
            submenu: [
              { role: "startSpeaking" as const, label: "开始朗读" },
              { role: "stopSpeaking" as const, label: "停止朗读" },
            ],
          },
        ]
      : [
          { role: "delete" as const, label: "删除" },
          { type: "separator" as const },
          { role: "selectAll" as const, label: "全选" },
        ]),
  ];

  const viewSubmenu: MenuItemConstructorOptions[] = [
    { role: "reload", label: "重新加载" },
    { role: "forceReload", label: "强制重新加载" },
    { role: "toggleDevTools", label: "切换开发者工具" },
    { type: "separator" },
    { role: "resetZoom", label: "实际大小" },
    { role: "zoomIn", label: "放大" },
    { role: "zoomOut", label: "缩小" },
    { type: "separator" },
    { role: "togglefullscreen", label: "切换全屏" },
  ];

  const windowSubmenu: MenuItemConstructorOptions[] = isMac
    ? [
        { role: "minimize", label: "最小化" },
        { role: "zoom", label: "缩放" },
        { type: "separator" },
        { role: "front", label: "前置全部窗口" },
      ]
    : [
        { role: "minimize", label: "最小化" },
        { role: "close", label: "关闭窗口" },
      ];

  const template: MenuItemConstructorOptions[] = [];
  if (isMac) {
    template.push({
      label: appName,
      submenu: appSubmenu,
    });
  }
  template.push(
    { label: "文件", submenu: fileSubmenu },
    { label: "编辑", submenu: editSubmenu },
    { label: "显示", submenu: viewSubmenu },
    { label: "窗口", role: "windowMenu", submenu: windowSubmenu },
  );
  return template;
}
