/**
 * 会话详情页的原生消息流组件：执行计划清单、可折叠思考卡片、工具调用卡片、代码块复制与权限审批抽屉。
 */
import type {
  PendingPermission,
  PermissionOption,
  PlanEntry,
  SessionConfigSelectGroup,
  SessionConfigSelectOption,
} from "@sololab/agent-protocol/types";
import {
  type RemotePlanItem,
  type RemoteThoughtItem,
  type RemoteTimelineItem,
  type RemoteToolCallItem,
  type RemoteTurn,
  summarizeToolInput,
} from "@sololab/remote-protocol";
import * as Clipboard from "expo-clipboard";
import * as Haptics from "expo-haptics";
import { useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native";
import { iosColors } from "../theme/ios-colors.ts";
import { IosSymbol } from "./ios-grouped.tsx";

type MessageSegment =
  | { kind: "prose"; offset: number; text: string }
  | { kind: "code"; offset: number; language: string; code: string };

/** 把 Agent 回复里的三反引号代码块拆出来单独渲染，附带一键复制按钮。 */
export function splitMarkdownCodeBlocks(raw: string): MessageSegment[] {
  const segments: MessageSegment[] = [];
  const fenceRe = /```([a-zA-Z0-9_+-]*)\n([\s\S]*?)```/g;
  let lastIndex = 0;
  let match = fenceRe.exec(raw);

  while (match !== null) {
    if (match.index > lastIndex) {
      const prose = raw.slice(lastIndex, match.index).trim();
      if (prose) segments.push({ kind: "prose", offset: lastIndex, text: prose });
    }
    segments.push({
      kind: "code",
      offset: match.index,
      language: (match[1] ?? "").trim() || "code",
      code: (match[2] ?? "").replace(/\n$/, ""),
    });
    lastIndex = match.index + match[0].length;
    match = fenceRe.exec(raw);
  }

  const tail = raw.slice(lastIndex).trim();
  if (tail) {
    segments.push({ kind: "prose", offset: lastIndex, text: tail });
  }
  return segments;
}

/** 扁平化 SessionConfigOption 里的单选条目（兼容直接数组与分组结构）。 */
export function flattenSelectOptions(
  options: ReadonlyArray<SessionConfigSelectOption | SessionConfigSelectGroup>,
): SessionConfigSelectOption[] {
  const out: SessionConfigSelectOption[] = [];
  for (const entry of options) {
    if ("options" in entry && Array.isArray(entry.options)) {
      out.push(...entry.options);
    } else if ("value" in entry) {
      out.push(entry);
    }
  }
  return out;
}

export function PlanChecklistBanner({ entries }: { entries: readonly PlanEntry[] }) {
  const [expanded, setExpanded] = useState(false);
  if (entries.length === 0) return null;

  const doneCount = entries.filter((e) => e.status === "completed").length;
  const activeEntry = entries.find((e) => e.status === "in_progress");

  return (
    <View style={styles.planBanner}>
      <Pressable
        onPress={() => setExpanded((prev) => !prev)}
        style={({ pressed }) => [styles.planHeader, pressed && styles.pressed]}
      >
        <IosSymbol name="checklist" size={16} tintColor={iosColors.tint} fallbackText="✓" />
        <Text numberOfLines={1} style={styles.planHeaderTitle}>
          {activeEntry
            ? `${activeEntry.content} (${doneCount}/${entries.length})`
            : `执行计划 · 已完成 ${doneCount}/${entries.length}`}
        </Text>
        <IosSymbol
          name={expanded ? "chevron.up" : "chevron.down"}
          size={13}
          tintColor={iosColors.secondaryLabel}
          fallbackText={expanded ? "▲" : "▼"}
        />
      </Pressable>

      {expanded ? (
        <View style={styles.planBody}>
          {(() => {
            const seen = new Map<string, number>();
            return entries.map((entry) => {
              const count = (seen.get(entry.content) ?? 0) + 1;
              seen.set(entry.content, count);
              const entryKey = `${entry.content}-${count}`;
              const isDone = entry.status === "completed";
              const isActive = entry.status === "in_progress";
              return (
                <View key={entryKey} style={styles.planRow}>
                  <IosSymbol
                    name={
                      isDone
                        ? "checkmark.circle.fill"
                        : isActive
                          ? "arrow.triangle.2.circlepath.circle.fill"
                          : "circle"
                    }
                    size={15}
                    tintColor={
                      isDone ? iosColors.green : isActive ? iosColors.tint : iosColors.tertiaryLabel
                    }
                    fallbackText={isDone ? "✓" : isActive ? "●" : "○"}
                  />
                  <Text
                    style={[
                      styles.planRowText,
                      isDone && styles.planRowDoneText,
                      isActive && styles.planRowActiveText,
                    ]}
                  >
                    {entry.content}
                  </Text>
                </View>
              );
            });
          })()}
        </View>
      ) : null}
    </View>
  );
}

function CodeBlockCard({ language, code }: { language: string; code: string }) {
  const [copied, setCopied] = useState(false);

  async function handleCopy() {
    await Clipboard.setStringAsync(code);
    void Haptics.selectionAsync().catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  }

  return (
    <View style={styles.codeCard}>
      <View style={styles.codeHeader}>
        <Text style={styles.codeLang}>{language}</Text>
        <Pressable onPress={() => void handleCopy()} hitSlop={8}>
          <Text style={styles.codeCopyText}>{copied ? "已复制" : "复制"}</Text>
        </Pressable>
      </View>
      <Text selectable style={styles.codeText}>
        {code}
      </Text>
    </View>
  );
}

function ThoughtSection({ item }: { item: RemoteThoughtItem }) {
  const [open, setOpen] = useState(false);
  return (
    <View style={styles.thoughtWrap}>
      <Pressable
        onPress={() => setOpen((prev) => !prev)}
        style={({ pressed }) => [styles.thoughtHeader, pressed && styles.pressed]}
      >
        <IosSymbol
          name="sparkles"
          size={14}
          tintColor={iosColors.secondaryLabel}
          fallbackText="✦"
        />
        <Text style={styles.thoughtTitle}>思考过程</Text>
        <IosSymbol
          name={open ? "chevron.up" : "chevron.down"}
          size={12}
          tintColor={iosColors.tertiaryLabel}
          fallbackText={open ? "▲" : "▼"}
        />
      </Pressable>
      {open ? (
        <Text selectable style={styles.thoughtBody}>
          {item.text.trim()}
        </Text>
      ) : null}
    </View>
  );
}

function ToolCallSection({ item }: { item: RemoteToolCallItem }) {
  const [open, setOpen] = useState(false);
  const isRunning = item.status === "in_progress" || item.status === "pending";
  const isFailed = item.status === "failed";
  const hasDetails = Boolean(item.outputPreview || item.locations.length > 0);

  return (
    <View style={styles.toolCard}>
      <Pressable
        disabled={!hasDetails}
        onPress={() => setOpen((prev) => !prev)}
        style={({ pressed }) => [styles.toolHeader, pressed && hasDetails && styles.pressed]}
      >
        {isRunning ? (
          <ActivityIndicator size="small" />
        ) : (
          <IosSymbol
            name={isFailed ? "xmark.circle.fill" : "checkmark.circle.fill"}
            size={16}
            tintColor={isFailed ? iosColors.red : iosColors.green}
            fallbackText={isFailed ? "✕" : "✓"}
          />
        )}
        <View style={styles.toolTitleCol}>
          <Text numberOfLines={1} style={styles.toolTitle}>
            {item.title}
          </Text>
          {item.summary ? (
            <Text numberOfLines={1} style={styles.toolSummary}>
              {item.summary}
            </Text>
          ) : null}
        </View>
        {hasDetails ? (
          <IosSymbol
            name={open ? "chevron.up" : "chevron.down"}
            size={12}
            tintColor={iosColors.tertiaryLabel}
            fallbackText={open ? "▲" : "▼"}
          />
        ) : null}
      </Pressable>

      {open && hasDetails ? (
        <View style={styles.toolBody}>
          {item.locations.length > 0 ? (
            <Text selectable style={styles.toolLocation}>
              {item.locations.map((loc) => loc.path).join("\n")}
            </Text>
          ) : null}
          {item.outputPreview ? (
            <Text selectable style={styles.toolOutput}>
              {item.outputPreview}
            </Text>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

function InlinePlanSection({ item }: { item: RemotePlanItem }) {
  if (item.entries.length === 0) return null;
  const done = item.entries.filter((e) => e.status === "completed").length;
  return (
    <View style={styles.inlinePlanPill}>
      <IosSymbol name="checklist" size={14} tintColor={iosColors.secondaryLabel} fallbackText="✓" />
      <Text style={styles.inlinePlanText}>
        更新了执行计划（{done}/{item.entries.length}）
      </Text>
    </View>
  );
}

function TimelineItemView({ item }: { item: RemoteTimelineItem }) {
  switch (item.type) {
    case "userMessage":
      return (
        <View style={styles.userBubbleRow}>
          <View style={styles.userBubble}>
            {item.text ? (
              <Text selectable style={styles.userBubbleText}>
                {item.text}
              </Text>
            ) : null}
            {item.imageCount ? (
              <Text style={styles.userImageHint}>[附带 {item.imageCount} 张图片]</Text>
            ) : null}
          </View>
        </View>
      );

    case "thought":
      return <ThoughtSection item={item} />;

    case "toolCall":
      return <ToolCallSection item={item} />;

    case "plan":
      return <InlinePlanSection item={item} />;

    case "agentMessage": {
      const segments = splitMarkdownCodeBlocks(item.text);
      return (
        <View style={styles.agentMessageWrap}>
          {segments.map((seg) =>
            seg.kind === "code" ? (
              <CodeBlockCard key={`code-${seg.offset}`} language={seg.language} code={seg.code} />
            ) : (
              <Text key={`prose-${seg.offset}`} selectable style={styles.agentProseText}>
                {seg.text}
              </Text>
            ),
          )}
        </View>
      );
    }

    case "notice":
      return (
        <View style={styles.noticeBox}>
          <Text style={styles.noticeText}>{item.message}</Text>
        </View>
      );
  }
}

export function TurnCard({ turn }: { turn: RemoteTurn }) {
  return (
    <View style={styles.turnContainer}>
      {turn.items.map((item) => (
        <TimelineItemView key={item.id} item={item} />
      ))}
      {turn.status === "inProgress" ? (
        <View style={styles.streamingRow}>
          <ActivityIndicator size="small" />
          <Text style={styles.streamingText}>Agent 正在处理…</Text>
        </View>
      ) : null}
      {turn.status === "failed" && turn.error ? (
        <View style={styles.errorBox}>
          <Text selectable style={styles.errorText}>
            {turn.error}
          </Text>
        </View>
      ) : null}
      {turn.status === "cancelled" ? (
        <Text style={styles.cancelledText}>已手动停止生成</Text>
      ) : null}
    </View>
  );
}

export function PermissionApprovalCard({
  permission,
  busy,
  onSelectOption,
  onCancel,
}: {
  permission: PendingPermission;
  busy: boolean;
  onSelectOption: (option: PermissionOption) => void;
  onCancel: () => void;
}) {
  const rawInput =
    permission.toolCall.rawInput !== undefined
      ? permission.toolCall.rawInput
      : (permission.toolCall as { args?: unknown }).args;
  const detail = summarizeToolInput(rawInput, permission.toolCall.locations);

  return (
    <View style={styles.approvalSheet}>
      <View style={styles.approvalHeader}>
        <IosSymbol
          name="exclamationmark.shield.fill"
          size={18}
          tintColor={iosColors.orange}
          fallbackText="⚠️"
        />
        <Text style={styles.approvalHeaderText}>需要权限审批</Text>
      </View>

      <Text style={styles.approvalTitle}>
        {permission.toolCall.title || permission.toolCall.name || "执行工具操作"}
      </Text>
      {detail ? (
        <View style={styles.approvalCommandBox}>
          <Text selectable style={styles.approvalCommandText}>
            {detail}
          </Text>
        </View>
      ) : null}

      <View style={styles.approvalButtonsRow}>
        {permission.options.map((option) => {
          const isReject = option.kind.startsWith("reject");
          const isAlways = option.kind === "allow_always";
          return (
            <Pressable
              key={option.optionId}
              disabled={busy}
              onPress={() => onSelectOption(option)}
              style={({ pressed }) => [
                styles.approvalBtn,
                isReject
                  ? styles.approvalBtnReject
                  : isAlways
                    ? styles.approvalBtnSecondary
                    : styles.approvalBtnPrimary,
                (pressed || busy) && styles.pressed,
              ]}
            >
              <Text
                style={[
                  styles.approvalBtnText,
                  isReject
                    ? { color: iosColors.red }
                    : isAlways
                      ? { color: iosColors.tint }
                      : { color: "#FFFFFF" },
                ]}
              >
                {option.name}
              </Text>
            </Pressable>
          );
        })}
        {permission.options.length === 0 ? (
          <Pressable
            disabled={busy}
            onPress={onCancel}
            style={({ pressed }) => [
              styles.approvalBtn,
              styles.approvalBtnReject,
              (pressed || busy) && styles.pressed,
            ]}
          >
            <Text style={[styles.approvalBtnText, { color: iosColors.red }]}>拒绝</Text>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  turnContainer: {
    paddingHorizontal: 16,
    paddingVertical: 10,
    gap: 10,
  },
  userBubbleRow: {
    flexDirection: "row",
    justifyContent: "flex-end",
  },
  userBubble: {
    maxWidth: "84%",
    backgroundColor: iosColors.tint,
    borderRadius: 18,
    borderCurve: "continuous",
    paddingHorizontal: 14,
    paddingVertical: 10,
    gap: 4,
  },
  userBubbleText: {
    color: "#FFFFFF",
    fontSize: 16,
    lineHeight: 22,
  },
  userImageHint: {
    color: "rgba(255, 255, 255, 0.8)",
    fontSize: 12,
  },
  thoughtWrap: {
    borderRadius: 10,
    borderCurve: "continuous",
    backgroundColor: iosColors.tertiaryFill,
    paddingHorizontal: 12,
    paddingVertical: 8,
    gap: 6,
  },
  thoughtHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  thoughtTitle: {
    flex: 1,
    fontSize: 13,
    fontWeight: "500",
    color: iosColors.secondaryLabel,
  },
  thoughtBody: {
    fontSize: 13,
    lineHeight: 19,
    color: iosColors.secondaryLabel,
  },
  toolCard: {
    backgroundColor: iosColors.cardBackground,
    borderRadius: 12,
    borderCurve: "continuous",
    overflow: "hidden",
  },
  toolHeader: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 12,
    paddingVertical: 10,
    gap: 10,
  },
  toolTitleCol: {
    flex: 1,
    gap: 2,
  },
  toolTitle: {
    fontSize: 14,
    fontWeight: "600",
    color: iosColors.label,
  },
  toolSummary: {
    fontSize: 12,
    fontFamily: "Menlo",
    color: iosColors.secondaryLabel,
  },
  toolBody: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: iosColors.separator,
    paddingHorizontal: 12,
    paddingVertical: 8,
    backgroundColor: iosColors.tertiaryBackground,
    gap: 6,
  },
  toolLocation: {
    fontSize: 11,
    fontFamily: "Menlo",
    color: iosColors.tint,
  },
  toolOutput: {
    fontSize: 12,
    lineHeight: 17,
    fontFamily: "Menlo",
    color: iosColors.secondaryLabel,
  },
  inlinePlanPill: {
    flexDirection: "row",
    alignItems: "center",
    alignSelf: "flex-start",
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 12,
    backgroundColor: iosColors.tertiaryFill,
  },
  inlinePlanText: {
    fontSize: 12,
    color: iosColors.secondaryLabel,
  },
  agentMessageWrap: {
    gap: 10,
  },
  agentProseText: {
    fontSize: 16,
    lineHeight: 23,
    color: iosColors.label,
  },
  codeCard: {
    borderRadius: 12,
    borderCurve: "continuous",
    backgroundColor: iosColors.cardBackground,
    overflow: "hidden",
  },
  codeHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: iosColors.separator,
  },
  codeLang: {
    fontSize: 12,
    fontFamily: "Menlo",
    color: iosColors.secondaryLabel,
  },
  codeCopyText: {
    fontSize: 12,
    fontWeight: "600",
    color: iosColors.tint,
  },
  codeText: {
    padding: 12,
    fontSize: 12.5,
    lineHeight: 18,
    fontFamily: "Menlo",
    color: iosColors.label,
  },
  noticeBox: {
    padding: 10,
    borderRadius: 10,
    backgroundColor: iosColors.tertiaryFill,
  },
  noticeText: {
    fontSize: 13,
    color: iosColors.secondaryLabel,
  },
  streamingRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingVertical: 4,
  },
  streamingText: {
    fontSize: 13,
    color: iosColors.secondaryLabel,
  },
  errorBox: {
    padding: 10,
    borderRadius: 10,
    backgroundColor: "rgba(255, 59, 48, 0.12)",
  },
  errorText: {
    fontSize: 13,
    color: iosColors.red,
  },
  cancelledText: {
    fontSize: 12,
    color: iosColors.tertiaryLabel,
  },
  planBanner: {
    marginHorizontal: 16,
    marginTop: 8,
    marginBottom: 4,
    backgroundColor: iosColors.cardBackground,
    borderRadius: 12,
    borderCurve: "continuous",
    overflow: "hidden",
  },
  planHeader: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 12,
    paddingVertical: 10,
    gap: 8,
  },
  planHeaderTitle: {
    flex: 1,
    fontSize: 13.5,
    fontWeight: "600",
    color: iosColors.label,
  },
  planBody: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: iosColors.separator,
    paddingHorizontal: 12,
    paddingVertical: 8,
    gap: 7,
  },
  planRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  planRowText: {
    flex: 1,
    fontSize: 13,
    color: iosColors.secondaryLabel,
  },
  planRowDoneText: {
    textDecorationLine: "line-through",
    opacity: 0.7,
  },
  planRowActiveText: {
    color: iosColors.label,
    fontWeight: "600",
  },
  approvalSheet: {
    marginHorizontal: 12,
    marginBottom: 8,
    padding: 14,
    borderRadius: 16,
    borderCurve: "continuous",
    backgroundColor: iosColors.cardBackground,
    shadowColor: "#000000",
    shadowOpacity: 0.12,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
    gap: 10,
  },
  approvalHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  approvalHeaderText: {
    fontSize: 13,
    fontWeight: "700",
    color: iosColors.orange,
  },
  approvalTitle: {
    fontSize: 15,
    fontWeight: "600",
    color: iosColors.label,
  },
  approvalCommandBox: {
    padding: 10,
    borderRadius: 10,
    backgroundColor: iosColors.tertiaryBackground,
  },
  approvalCommandText: {
    fontSize: 12.5,
    fontFamily: "Menlo",
    color: iosColors.label,
  },
  approvalButtonsRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  approvalBtn: {
    flexGrow: 1,
    minHeight: 42,
    paddingHorizontal: 14,
    borderRadius: 11,
    borderCurve: "continuous",
    alignItems: "center",
    justifyContent: "center",
  },
  approvalBtnPrimary: {
    backgroundColor: iosColors.tint,
  },
  approvalBtnSecondary: {
    backgroundColor: iosColors.fill,
  },
  approvalBtnReject: {
    backgroundColor: "rgba(255, 59, 48, 0.14)",
  },
  approvalBtnText: {
    fontSize: 15,
    fontWeight: "600",
  },
  pressed: {
    opacity: 0.65,
  },
});
