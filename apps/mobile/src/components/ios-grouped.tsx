/**
 * iOS 原生 Inset Grouped 分组列表与 SF Symbols 轻量封装。
 *
 * 严格遵循 Apple Human Interface Guidelines：
 * - 16pt 左右内嵌外边距 + 10pt 连续圆角卡片（`borderCurve: "continuous"`）；
 * - 0.5pt 极细原生分割线（`StyleSheet.hairlineWidth`），左侧对齐文字起点；
 * - 按钮点击态模拟原生 `UITableViewCell` 按压高亮。
 */
import { type SFSymbol, SymbolView } from "expo-symbols";
import type { ReactNode } from "react";
import { type ColorValue, Pressable, StyleSheet, Text, View, type ViewStyle } from "react-native";
import { iosColors } from "../theme/ios-colors.ts";

export function IosSymbol({
  name,
  size = 18,
  tintColor = iosColors.tint,
  fallbackText,
}: {
  name: SFSymbol;
  size?: number;
  tintColor?: ColorValue;
  fallbackText?: string;
}) {
  return (
    <SymbolView
      name={name}
      size={size}
      tintColor={tintColor}
      type="hierarchical"
      fallback={
        fallbackText ? (
          <Text style={{ fontSize: size * 0.85, color: tintColor }}>{fallbackText}</Text>
        ) : null
      }
    />
  );
}

export function IosSection({
  header,
  footer,
  children,
  style,
}: {
  header?: string;
  footer?: string;
  children: ReactNode;
  style?: ViewStyle;
}) {
  return (
    <View style={[styles.sectionWrap, style]}>
      {header ? <Text style={styles.sectionHeader}>{header}</Text> : null}
      <View style={styles.card}>{children}</View>
      {footer ? <Text style={styles.sectionFooter}>{footer}</Text> : null}
    </View>
  );
}

export function IosRow({
  title,
  subtitle,
  leading,
  trailing,
  showChevron = false,
  isLast = false,
  destructive = false,
  onPress,
  disabled = false,
}: {
  title: string;
  subtitle?: string;
  leading?: ReactNode;
  trailing?: ReactNode;
  showChevron?: boolean;
  isLast?: boolean;
  destructive?: boolean;
  onPress?: () => void;
  disabled?: boolean;
}) {
  const content = (
    <View style={styles.rowOuter}>
      {leading ? <View style={styles.leadingWrap}>{leading}</View> : null}
      <View style={[styles.rowMain, !isLast && styles.rowDivider]}>
        <View style={styles.titleCol}>
          <Text
            numberOfLines={1}
            style={[
              styles.rowTitle,
              destructive && { color: iosColors.red },
              disabled && { opacity: 0.45 },
            ]}
          >
            {title}
          </Text>
          {subtitle ? (
            <Text numberOfLines={2} style={styles.rowSubtitle}>
              {subtitle}
            </Text>
          ) : null}
        </View>
        <View style={styles.trailingWrap}>
          {trailing}
          {showChevron ? (
            <IosSymbol
              name="chevron.right"
              size={13}
              tintColor={iosColors.tertiaryLabel}
              fallbackText="›"
            />
          ) : null}
        </View>
      </View>
    </View>
  );

  if (!onPress) {
    return content;
  }

  return (
    <Pressable
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [pressed && !disabled && styles.rowPressed]}
    >
      {content}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  sectionWrap: {
    marginBottom: 22,
    paddingHorizontal: 16,
  },
  sectionHeader: {
    fontSize: 13,
    fontWeight: "400",
    color: iosColors.secondaryLabel,
    textTransform: "uppercase",
    paddingHorizontal: 16,
    marginBottom: 6,
  },
  sectionFooter: {
    fontSize: 13,
    lineHeight: 18,
    color: iosColors.secondaryLabel,
    paddingHorizontal: 16,
    marginTop: 6,
  },
  card: {
    backgroundColor: iosColors.cardBackground,
    borderRadius: 12,
    borderCurve: "continuous",
    overflow: "hidden",
  },
  rowPressed: {
    backgroundColor: iosColors.tertiaryFill,
  },
  rowOuter: {
    flexDirection: "row",
    alignItems: "center",
    paddingLeft: 16,
    minHeight: 48,
  },
  leadingWrap: {
    marginRight: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  rowMain: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: 11,
    paddingRight: 16,
    gap: 10,
  },
  rowDivider: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: iosColors.separator,
  },
  titleCol: {
    flex: 1,
    gap: 2,
  },
  rowTitle: {
    fontSize: 17,
    lineHeight: 22,
    color: iosColors.label,
  },
  rowSubtitle: {
    fontSize: 13,
    lineHeight: 17,
    color: iosColors.secondaryLabel,
  },
  trailingWrap: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
});
