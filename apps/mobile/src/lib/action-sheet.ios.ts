/**
 * iOS 原生 ActionSheet 选择菜单封装（放在 `.ios.ts` 文件中以遵循 RN 平台专属组件拆分规范）。
 */
import { ActionSheetIOS, Platform } from "react-native";

export function showIosActionSheet(params: {
  title: string;
  options: string[];
  onSelect: (index: number) => void;
}): void {
  if (Platform.OS !== "ios" || params.options.length === 0) return;
  const fullOptions = [...params.options, "取消"];
  ActionSheetIOS.showActionSheetWithOptions(
    {
      title: params.title,
      options: fullOptions,
      cancelButtonIndex: fullOptions.length - 1,
    },
    (buttonIndex) => {
      if (buttonIndex >= 0 && buttonIndex < params.options.length) {
        params.onSelect(buttonIndex);
      }
    },
  );
}
