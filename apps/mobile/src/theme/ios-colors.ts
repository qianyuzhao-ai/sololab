/**
 * iOS 原生动态语义色板（遵循 Apple Human Interface Guidelines）。
 *
 * 在 iOS 真机/模拟器上直接使用 `PlatformColor` 系统动态色，自动适配系统深浅色切换与高对比度模式；
 * 其他平台（或单测环境）回退到等效的苹果标准浅/深色 HEX。
 */
import { type ColorValue, Platform, PlatformColor } from "react-native";

function iosColor(name: string, fallback: string): ColorValue {
  if (Platform.OS === "ios") {
    return PlatformColor(name);
  }
  return fallback;
}

export const iosColors = {
  /** 分组列表底层灰/纯黑背景（类似 iOS 设置主页底色）。 */
  groupedBackground: iosColor("systemGroupedBackground", "#F2F2F7"),
  /** Inset Grouped 圆角卡片白色/深灰背景。 */
  cardBackground: iosColor("secondarySystemGroupedBackground", "#FFFFFF"),
  /** 卡片内嵌代码块或次级容器底色。 */
  tertiaryBackground: iosColor("tertiarySystemGroupedBackground", "#EFEFF4"),
  /** 普通非分组页面底色。 */
  systemBackground: iosColor("systemBackground", "#FFFFFF"),
  /** 气泡或填充块底色。 */
  fill: iosColor("secondarySystemFill", "rgba(120, 120, 128, 0.16)"),
  tertiaryFill: iosColor("tertiarySystemFill", "rgba(118, 118, 128, 0.12)"),

  /** 文字层级。 */
  label: iosColor("label", "#000000"),
  secondaryLabel: iosColor("secondaryLabel", "rgba(60, 60, 67, 0.6)"),
  tertiaryLabel: iosColor("tertiaryLabel", "rgba(60, 60, 67, 0.3)"),

  /** 0.5pt 原生极细分割线颜色。 */
  separator: iosColor("separator", "rgba(60, 60, 67, 0.29)"),
  opaqueSeparator: iosColor("opaqueSeparator", "#C6C6C8"),

  /** iOS 系统标准强调色与状态色。 */
  tint: iosColor("systemBlue", "#007AFF"),
  green: iosColor("systemGreen", "#34C759"),
  orange: iosColor("systemOrange", "#FF9500"),
  red: iosColor("systemRed", "#FF3B30"),
  indigo: iosColor("systemIndigo", "#5856D6"),
} as const;
