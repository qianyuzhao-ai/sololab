/**
 * iOS 首页：按项目分组展示 Coding 会话列表，置顶显示需要人工审批的紧急任务。
 */
import type { RemoteProjectSummary, RemoteSessionSummary } from "@sololab/remote-protocol";
import * as Haptics from "expo-haptics";
import { Stack, useRouter } from "expo-router";
import { useMemo, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { IosRow, IosSection, IosSymbol } from "../src/components/ios-grouped.tsx";
import { showIosActionSheet } from "../src/lib/action-sheet.ios.ts";
import { useRemote } from "../src/lib/remote-client.tsx";
import { iosColors } from "../src/theme/ios-colors.ts";

function formatRelativeTime(iso?: string | null): string {
  if (!iso) return "";
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return "";
  const diffSec = Math.max(0, Math.floor((Date.now() - ms) / 1000));
  if (diffSec < 60) return "刚刚";
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)} 分钟前`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)} 小时前`;
  return `${Math.floor(diffSec / 86400)} 天前`;
}

export default function HomeScreen() {
  const { state, controller } = useRemote();
  const router = useRouter();
  const [refreshing, setRefreshing] = useState(false);
  const [creating, setCreating] = useState(false);

  const agentNameById = useMemo(() => {
    const map: Record<string, string> = {};
    for (const agent of state.agents) {
      map[agent.presetId] = agent.name;
    }
    return map;
  }, [state.agents]);

  const permissionSessionIds = useMemo(
    () => new Set(state.pendingPermissions.map((p) => p.sessionId)),
    [state.pendingPermissions],
  );

  const groupedProjects = useMemo(() => {
    const byCwd = new Map<string, RemoteSessionSummary[]>();
    const scratchSessions: RemoteSessionSummary[] = [];

    const sortedSessions = [...state.sessions].sort((a, b) => {
      if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
      const ta = a.updatedAt ? Date.parse(a.updatedAt) : 0;
      const tb = b.updatedAt ? Date.parse(b.updatedAt) : 0;
      return tb - ta;
    });

    for (const session of sortedSessions) {
      if (!session.cwd || session.cwd === state.scratchCwd) {
        scratchSessions.push(session);
        continue;
      }
      const list = byCwd.get(session.cwd) ?? [];
      list.push(session);
      byCwd.set(session.cwd, list);
    }

    const orderedProjects: Array<{
      project: RemoteProjectSummary;
      sessions: RemoteSessionSummary[];
    }> = [];

    const sortedProjects = [...state.projects].sort((a, b) => {
      if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
      return a.name.localeCompare(b.name);
    });

    for (const proj of sortedProjects) {
      orderedProjects.push({
        project: proj,
        sessions: byCwd.get(proj.path) ?? [],
      });
      byCwd.delete(proj.path);
    }

    for (const [cwd, list] of byCwd.entries()) {
      const folderName = cwd.split("/").filter(Boolean).at(-1) || cwd;
      orderedProjects.push({
        project: { path: cwd, name: folderName, pinned: false },
        sessions: list,
      });
    }

    return { orderedProjects, scratchSessions };
  }, [state.projects, state.scratchCwd, state.sessions]);

  async function handleRefresh() {
    setRefreshing(true);
    try {
      await controller.refreshBootstrap();
    } finally {
      setRefreshing(false);
    }
  }

  function navigateToSession(params: {
    sessionId: string;
    cwd: string;
    presetId?: string;
    title?: string;
  }) {
    const query = new URLSearchParams({
      cwd: params.cwd,
      ...(params.presetId ? { presetId: params.presetId } : {}),
      ...(params.title ? { title: params.title } : {}),
    });
    router.push(`/session/${encodeURIComponent(params.sessionId)}?${query.toString()}`);
  }

  async function createAndOpenSession(cwd?: string, presetId?: string) {
    if (creating) return;
    setCreating(true);
    try {
      const created = await controller.createSession({ cwd, presetId });
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
      navigateToSession({
        sessionId: created.sessionId,
        cwd: created.cwd,
        presetId: created.presetId,
        title: "新对话",
      });
    } catch (error) {
      Alert.alert("新建会话失败", error instanceof Error ? error.message : String(error));
    } finally {
      setCreating(false);
    }
  }

  function promptAgentThenCreate(cwd?: string) {
    const readyAgents = state.agents.filter((a) => a.installed);
    if (readyAgents.length <= 1 || Platform.OS !== "ios") {
      void createAndOpenSession(cwd, state.activePresetId);
      return;
    }
    showIosActionSheet({
      title: "选择 Coding Agent",
      options: readyAgents.map((a) => `${a.name}${a.isDefault ? "（默认）" : ""}`),
      onSelect: (idx) => {
        const picked = readyAgents[idx];
        if (picked) {
          void createAndOpenSession(cwd, picked.presetId);
        }
      },
    });
  }

  function handleHeaderNewPress() {
    if (Platform.OS !== "ios" || state.projects.length === 0) {
      promptAgentThenCreate(undefined);
      return;
    }
    const topProjects = state.projects.slice(0, 8);
    showIosActionSheet({
      title: "在哪个项目中新建对话？",
      options: [
        "无项目草稿对话",
        ...topProjects.map((p) => (p.branch ? `${p.name} (${p.branch})` : p.name)),
      ],
      onSelect: (idx) => {
        if (idx === 0) {
          promptAgentThenCreate(undefined);
        } else {
          const proj = topProjects[idx - 1];
          if (proj) promptAgentThenCreate(proj.path);
        }
      },
    });
  }

  const isOnline = state.phase === "online";

  return (
    <>
      <Stack.Screen
        options={{
          title: state.hostName || "SoloLab",
          headerLeft: () => (
            <Pressable
              onPress={() => router.push("/connection")}
              hitSlop={8}
              style={styles.statusPill}
            >
              <View
                style={[
                  styles.statusDot,
                  { backgroundColor: isOnline ? iosColors.green : iosColors.orange },
                ]}
              />
              <Text style={styles.statusPillText}>{isOnline ? "已连接" : "重连中"}</Text>
            </Pressable>
          ),
          headerRight: () => (
            <Pressable
              disabled={creating}
              onPress={handleHeaderNewPress}
              hitSlop={10}
              style={({ pressed }) => [pressed && { opacity: 0.5 }]}
            >
              {creating ? (
                <ActivityIndicator size="small" />
              ) : (
                <IosSymbol
                  name="square.and.pencil"
                  size={21}
                  tintColor={iosColors.tint}
                  fallbackText="+"
                />
              )}
            </Pressable>
          ),
        }}
      />

      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={styles.scrollContent}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={handleRefresh} />}
      >
        {state.lastError ? (
          <View style={styles.errorBanner}>
            <IosSymbol
              name="wifi.exclamationmark"
              size={16}
              tintColor={iosColors.red}
              fallbackText="!"
            />
            <Text numberOfLines={2} style={styles.errorBannerText}>
              {state.lastError}
            </Text>
          </View>
        ) : null}

        {state.pendingPermissions.length > 0 ? (
          <IosSection header="待你审批">
            {state.pendingPermissions.map((perm, idx) => {
              const matchedSession = state.sessions.find((s) => s.sessionId === perm.sessionId);
              return (
                <IosRow
                  key={perm.requestId}
                  title={perm.toolCall.title || perm.toolCall.name || "请求执行工具"}
                  subtitle={matchedSession ? matchedSession.title : `会话 ${perm.sessionId}`}
                  leading={
                    <IosSymbol
                      name="exclamationmark.shield.fill"
                      size={20}
                      tintColor={iosColors.orange}
                      fallbackText="⚠️"
                    />
                  }
                  showChevron
                  isLast={idx === state.pendingPermissions.length - 1}
                  onPress={() =>
                    navigateToSession({
                      sessionId: perm.sessionId,
                      cwd: matchedSession?.cwd || state.scratchCwd,
                      presetId: matchedSession?.presetId,
                      title: matchedSession?.title,
                    })
                  }
                />
              );
            })}
          </IosSection>
        ) : null}

        {groupedProjects.orderedProjects.map(({ project, sessions }) => {
          const headerTitle = project.branch ? `${project.name} · ${project.branch}` : project.name;
          return (
            <IosSection key={project.path} header={headerTitle}>
              {sessions.map((session) => {
                const needsApproval = permissionSessionIds.has(session.sessionId);
                const isRunning =
                  session.isRunning ||
                  Boolean(state.sessionSnapshots[session.sessionId]?.isRunning);
                const agentLabel = agentNameById[session.presetId] || session.presetId;
                const timeLabel = formatRelativeTime(session.updatedAt);

                return (
                  <IosRow
                    key={`${session.presetId}:${session.sessionId}`}
                    title={session.title}
                    subtitle={[agentLabel, timeLabel].filter(Boolean).join(" · ")}
                    leading={
                      needsApproval ? (
                        <IosSymbol
                          name="exclamationmark.shield.fill"
                          size={19}
                          tintColor={iosColors.orange}
                          fallbackText="⚠️"
                        />
                      ) : isRunning ? (
                        <ActivityIndicator size="small" />
                      ) : session.pinned ? (
                        <IosSymbol
                          name="pin.fill"
                          size={16}
                          tintColor={iosColors.tint}
                          fallbackText="📌"
                        />
                      ) : (
                        <IosSymbol
                          name="bubble.left.and.bubble.right"
                          size={17}
                          tintColor={iosColors.secondaryLabel}
                          fallbackText="💬"
                        />
                      )
                    }
                    showChevron
                    onPress={() =>
                      navigateToSession({
                        sessionId: session.sessionId,
                        cwd: session.cwd,
                        presetId: session.presetId,
                        title: session.title,
                      })
                    }
                  />
                );
              })}
              <IosRow
                title="在此项目中新建对话…"
                leading={
                  <IosSymbol
                    name="plus.circle.fill"
                    size={18}
                    tintColor={iosColors.tint}
                    fallbackText="+"
                  />
                }
                isLast
                onPress={() => promptAgentThenCreate(project.path)}
              />
            </IosSection>
          );
        })}

        {groupedProjects.scratchSessions.length > 0 ? (
          <IosSection header="无项目快速对话">
            {groupedProjects.scratchSessions.map((session, idx) => {
              const agentLabel = agentNameById[session.presetId] || session.presetId;
              const timeLabel = formatRelativeTime(session.updatedAt);
              return (
                <IosRow
                  key={`${session.presetId}:${session.sessionId}`}
                  title={session.title}
                  subtitle={[agentLabel, timeLabel].filter(Boolean).join(" · ")}
                  leading={
                    <IosSymbol
                      name="sparkles"
                      size={17}
                      tintColor={iosColors.secondaryLabel}
                      fallbackText="✦"
                    />
                  }
                  showChevron
                  isLast={idx === groupedProjects.scratchSessions.length - 1}
                  onPress={() =>
                    navigateToSession({
                      sessionId: session.sessionId,
                      cwd: session.cwd || state.scratchCwd,
                      presetId: session.presetId,
                      title: session.title,
                    })
                  }
                />
              );
            })}
          </IosSection>
        ) : null}

        {groupedProjects.orderedProjects.length === 0 &&
        groupedProjects.scratchSessions.length === 0 ? (
          <View style={styles.emptyWrap}>
            <IosSymbol
              name="terminal"
              size={38}
              tintColor={iosColors.tertiaryLabel}
              fallbackText=">_"
            />
            <Text style={styles.emptyTitle}>暂无活跃会话</Text>
            <Text style={styles.emptySubtitle}>
              点击右上角按钮，随时远程在你的 Mac 上拉起新的 Coding 任务。
            </Text>
          </View>
        ) : null}
      </ScrollView>
    </>
  );
}

const styles = StyleSheet.create({
  scrollContent: {
    paddingTop: 12,
    paddingBottom: 40,
  },
  statusPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 14,
    backgroundColor: iosColors.tertiaryFill,
  },
  statusDot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
  },
  statusPillText: {
    fontSize: 13,
    fontWeight: "600",
    color: iosColors.label,
  },
  errorBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginHorizontal: 16,
    marginBottom: 16,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 12,
    borderCurve: "continuous",
    backgroundColor: "rgba(255, 59, 48, 0.12)",
  },
  errorBannerText: {
    flex: 1,
    fontSize: 13,
    color: iosColors.red,
  },
  emptyWrap: {
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 36,
    paddingVertical: 64,
    gap: 10,
  },
  emptyTitle: {
    fontSize: 18,
    fontWeight: "600",
    color: iosColors.label,
  },
  emptySubtitle: {
    fontSize: 14,
    lineHeight: 20,
    textAlign: "center",
    color: iosColors.secondaryLabel,
  },
});
