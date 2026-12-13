/**
 * 核心会话操控页：实时展示 Agent 思考/回复/工具调用/Plan 清单，
 * 支持单手审批工具权限、发指令、中断生成，以及通过原生 ActionSheet 切换模型与 Mode。
 */
import type { PermissionOption, SessionConfigOption } from "@sololab/agent-protocol/types";
import type { RemoteTurn } from "@sololab/remote-protocol";
import { BlurView } from "expo-blur";
import * as Haptics from "expo-haptics";
import { Stack, useLocalSearchParams } from "expo-router";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  FlatList,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { IosSymbol } from "../../src/components/ios-grouped.tsx";
import {
  flattenSelectOptions,
  PermissionApprovalCard,
  PlanChecklistBanner,
  TurnCard,
} from "../../src/components/timeline-items.tsx";
import { showIosActionSheet } from "../../src/lib/action-sheet.ios.ts";
import { useRemote } from "../../src/lib/remote-client.tsx";
import { iosColors } from "../../src/theme/ios-colors.ts";

export default function SessionScreen() {
  const params = useLocalSearchParams<{
    sessionId: string;
    cwd?: string;
    presetId?: string;
    title?: string;
  }>();
  const sessionId = decodeURIComponent(params.sessionId ?? "");
  const { state, controller } = useRemote();
  const insets = useSafeAreaInsets();
  const listRef = useRef<FlatList<RemoteTurn>>(null);

  const [loadingInitial, setLoadingInitial] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [draftText, setDraftText] = useState("");
  const [sending, setSending] = useState(false);
  const [approving, setApproving] = useState(false);

  const sessionSummary = useMemo(
    () => state.sessions.find((s) => s.sessionId === sessionId),
    [sessionId, state.sessions],
  );
  const snapshot = state.sessionSnapshots[sessionId];
  const effectiveCwd = params.cwd || sessionSummary?.cwd || snapshot?.cwd || state.scratchCwd;
  const effectivePresetId = params.presetId || sessionSummary?.presetId || snapshot?.presetId;

  const sessionPermissions = useMemo(
    () => state.pendingPermissions.filter((p) => p.sessionId === sessionId),
    [sessionId, state.pendingPermissions],
  );
  const activePermission = sessionPermissions[0];

  useEffect(() => {
    if (!sessionId) return;
    const release = controller.retainSessionSubscription(sessionId);
    return release;
  }, [controller, sessionId]);

  useEffect(() => {
    if (!sessionId || !effectiveCwd) return;
    if (snapshot?.hydrated) return;

    let cancelled = false;
    setLoadingInitial(true);
    setLoadError(null);
    void controller
      .openSession({
        sessionId,
        cwd: effectiveCwd,
        presetId: effectivePresetId,
      })
      .catch((error) => {
        if (!cancelled) {
          setLoadError(error instanceof Error ? error.message : String(error));
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingInitial(false);
      });

    return () => {
      cancelled = true;
    };
  }, [controller, effectiveCwd, effectivePresetId, sessionId, snapshot?.hydrated]);

  const turns = snapshot?.turns ?? [];
  const isRunning = Boolean(snapshot?.isRunning);

  async function handleSend() {
    const trimmed = draftText.trim();
    if (!trimmed || sending) return;
    setSending(true);
    setDraftText("");
    try {
      await controller.sendPrompt({
        sessionId,
        text: trimmed,
        presetId: effectivePresetId,
      });
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
      setTimeout(() => listRef.current?.scrollToEnd({ animated: true }), 80);
    } catch (error) {
      setDraftText(trimmed);
      Alert.alert("发送失败", error instanceof Error ? error.message : String(error));
    } finally {
      setSending(false);
    }
  }

  async function handleCancelTurn() {
    try {
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
      await controller.cancelSession({ sessionId, presetId: effectivePresetId });
    } catch (error) {
      Alert.alert("中断任务失败", error instanceof Error ? error.message : String(error));
    }
  }

  async function handleSelectPermission(option: PermissionOption) {
    if (!activePermission || approving) return;
    setApproving(true);
    try {
      await controller.respondPermission(activePermission.requestId, {
        outcome: "selected",
        optionId: option.optionId,
      });
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    } catch (error) {
      Alert.alert("审批提交失败", error instanceof Error ? error.message : String(error));
    } finally {
      setApproving(false);
    }
  }

  async function handleRejectPermission() {
    if (!activePermission || approving) return;
    setApproving(true);
    try {
      await controller.respondPermission(activePermission.requestId, { outcome: "cancelled" });
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    } catch (error) {
      Alert.alert("拒绝操作失败", error instanceof Error ? error.message : String(error));
    } finally {
      setApproving(false);
    }
  }

  function showSelectOptionSheet(option: Extract<SessionConfigOption, { type: "select" }>) {
    const flat = flattenSelectOptions(option.options);
    if (flat.length === 0 || Platform.OS !== "ios") return;
    showIosActionSheet({
      title: option.name,
      options: flat.map((item) =>
        item.value === option.currentValue ? `✓ ${item.name}` : item.name,
      ),
      onSelect: (idx) => {
        const chosen = flat[idx];
        if (chosen && chosen.value !== option.currentValue) {
          void controller
            .setConfigOption({
              sessionId,
              configId: option.id,
              value: chosen.value,
              presetId: effectivePresetId,
            })
            .catch((err) =>
              Alert.alert("切换配置失败", err instanceof Error ? err.message : String(err)),
            );
        }
      },
    });
  }

  function showModeSheet() {
    const modes = snapshot?.modes;
    if (!modes || modes.availableModes.length === 0 || Platform.OS !== "ios") return;
    showIosActionSheet({
      title: "切换工作模式（Mode）",
      options: modes.availableModes.map((m) =>
        m.id === modes.currentModeId ? `✓ ${m.name}` : m.name,
      ),
      onSelect: (idx) => {
        const chosen = modes.availableModes[idx];
        if (chosen && chosen.id !== modes.currentModeId) {
          void controller
            .setMode({
              sessionId,
              modeId: chosen.id,
              presetId: effectivePresetId,
            })
            .catch((err) =>
              Alert.alert("切换模式失败", err instanceof Error ? err.message : String(err)),
            );
        }
      },
    });
  }

  function handleOpenSessionSettings() {
    if (Platform.OS !== "ios") return;
    const selectConfigs = (snapshot?.configOptions ?? []).filter(
      (opt): opt is Extract<SessionConfigOption, { type: "select" }> => opt.type === "select",
    );
    const hasDedicatedModes =
      Boolean(snapshot?.modes?.availableModes.length) &&
      !selectConfigs.some((opt) => opt.category === "mode" || opt.id === "mode");

    const entries: Array<{ label: string; run: () => void }> = [];
    for (const opt of selectConfigs) {
      const flat = flattenSelectOptions(opt.options);
      const curName = flat.find((i) => i.value === opt.currentValue)?.name ?? opt.currentValue;
      entries.push({
        label: `${opt.name}：${curName}`,
        run: () => showSelectOptionSheet(opt),
      });
    }
    if (hasDedicatedModes && snapshot?.modes) {
      const curMode =
        snapshot.modes.availableModes.find((m) => m.id === snapshot.modes?.currentModeId)?.name ??
        snapshot.modes.currentModeId;
      entries.push({
        label: `模式：${curMode}`,
        run: showModeSheet,
      });
    }

    if (entries.length === 0) {
      Alert.alert("暂无可调选项", "当前 Agent 会话未上报可切换的模型或模式选项。");
      return;
    }
    if (entries.length === 1) {
      entries[0]?.run();
      return;
    }

    showIosActionSheet({
      title: "会话配置",
      options: entries.map((e) => e.label),
      onSelect: (idx) => {
        entries[idx]?.run();
      },
    });
  }

  const headerTitle = snapshot?.title || sessionSummary?.title || params.title || "Coding 会话";

  return (
    <>
      <Stack.Screen
        options={{
          title: headerTitle,
          headerRight: () => (
            <Pressable
              onPress={handleOpenSessionSettings}
              hitSlop={10}
              style={({ pressed }) => [pressed && { opacity: 0.5 }]}
            >
              <IosSymbol
                name="slider.horizontal.3"
                size={20}
                tintColor={iosColors.tint}
                fallbackText="⚙"
              />
            </Pressable>
          ),
        }}
      />

      <KeyboardAvoidingView
        style={styles.container}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
        keyboardVerticalOffset={Platform.OS === "ios" ? 90 : 0}
      >
        <PlanChecklistBanner entries={snapshot?.latestPlan ?? []} />

        {loadingInitial && turns.length === 0 ? (
          <View style={styles.centerBox}>
            <ActivityIndicator size="small" />
            <Text style={styles.centerHint}>正在同步会话上下文…</Text>
          </View>
        ) : loadError && turns.length === 0 ? (
          <View style={styles.centerBox}>
            <Text style={styles.errorText}>{loadError}</Text>
          </View>
        ) : (
          <FlatList
            ref={listRef}
            data={turns}
            keyExtractor={(item) => item.id}
            renderItem={({ item }) => <TurnCard turn={item} />}
            contentContainerStyle={styles.listContent}
            keyboardDismissMode="interactive"
            keyboardShouldPersistTaps="handled"
            onContentSizeChange={() => {
              if (isRunning) {
                listRef.current?.scrollToEnd({ animated: false });
              }
            }}
            ListEmptyComponent={
              <View style={styles.emptySessionBox}>
                <Text style={styles.centerHint}>发送第一条指令开始远程编码</Text>
              </View>
            }
          />
        )}

        {activePermission ? (
          <PermissionApprovalCard
            permission={activePermission}
            busy={approving}
            onSelectOption={(opt) => void handleSelectPermission(opt)}
            onCancel={() => void handleRejectPermission()}
          />
        ) : null}

        <BlurView
          intensity={80}
          tint="systemChromeMaterial"
          style={[styles.composerBar, { paddingBottom: Math.max(10, insets.bottom) }]}
        >
          <View style={styles.composerInner}>
            <TextInput
              value={draftText}
              onChangeText={setDraftText}
              placeholder="发消息给 Mac 上的 Agent…"
              placeholderTextColor={iosColors.tertiaryLabel}
              multiline
              style={styles.composerInput}
            />

            {isRunning && !draftText.trim() ? (
              <Pressable
                onPress={() => void handleCancelTurn()}
                hitSlop={8}
                style={({ pressed }) => [
                  styles.actionCircle,
                  { backgroundColor: iosColors.red },
                  pressed && { opacity: 0.65 },
                ]}
              >
                <IosSymbol name="stop.fill" size={14} tintColor="#FFFFFF" fallbackText="■" />
              </Pressable>
            ) : (
              <Pressable
                disabled={!draftText.trim() || sending}
                onPress={() => void handleSend()}
                hitSlop={8}
                style={({ pressed }) => [
                  styles.actionCircle,
                  {
                    backgroundColor: draftText.trim() ? iosColors.tint : iosColors.fill,
                  },
                  (pressed || sending) && { opacity: 0.65 },
                ]}
              >
                <IosSymbol
                  name="arrow.up"
                  size={16}
                  tintColor={draftText.trim() ? "#FFFFFF" : iosColors.tertiaryLabel}
                  fallbackText="↑"
                />
              </Pressable>
            )}
          </View>
        </BlurView>
      </KeyboardAvoidingView>
    </>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: iosColors.groupedBackground,
  },
  listContent: {
    paddingVertical: 10,
    paddingBottom: 20,
  },
  centerBox: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 32,
    gap: 10,
  },
  emptySessionBox: {
    paddingVertical: 80,
    alignItems: "center",
  },
  centerHint: {
    fontSize: 14,
    color: iosColors.secondaryLabel,
    textAlign: "center",
  },
  errorText: {
    fontSize: 14,
    color: iosColors.red,
    textAlign: "center",
  },
  composerBar: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: iosColors.separator,
    paddingTop: 8,
    paddingHorizontal: 12,
  },
  composerInner: {
    flexDirection: "row",
    alignItems: "flex-end",
    gap: 8,
    backgroundColor: iosColors.cardBackground,
    borderRadius: 22,
    borderCurve: "continuous",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: iosColors.separator,
    paddingLeft: 14,
    paddingRight: 6,
    paddingVertical: 5,
  },
  composerInput: {
    flex: 1,
    fontSize: 16,
    lineHeight: 21,
    maxHeight: 120,
    paddingTop: 5,
    paddingBottom: 5,
    color: iosColors.label,
  },
  actionCircle: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
  },
});
