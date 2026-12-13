/**
 * 连接与设备管理半屏页（formSheet）：查看隧道延迟、各 Agent 状态、快速更换隧道域名或解除绑定。
 */
import * as Haptics from "expo-haptics";
import { useRouter } from "expo-router";
import { useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { IosRow, IosSection, IosSymbol } from "../src/components/ios-grouped.tsx";
import { useRemote } from "../src/lib/remote-client.tsx";
import { iosColors } from "../src/theme/ios-colors.ts";

export default function ConnectionSheetScreen() {
  const { state, controller } = useRemote();
  const router = useRouter();
  const [pinging, setPinging] = useState(false);
  const [urlDraft, setUrlDraft] = useState(state.credentials?.baseUrl ?? "");
  const [updatingUrl, setUpdatingUrl] = useState(false);

  async function handlePing() {
    setPinging(true);
    try {
      await controller.measurePing();
      void Haptics.selectionAsync().catch(() => {});
    } catch (error) {
      Alert.alert("测速失败", error instanceof Error ? error.message : String(error));
    } finally {
      setPinging(false);
    }
  }

  async function handleUpdateUrl() {
    if (!urlDraft.trim() || updatingUrl) return;
    setUpdatingUrl(true);
    try {
      await controller.updateBaseUrl(urlDraft);
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      Alert.alert("已切换隧道地址", "已重新连接至新的域名。");
    } catch (error) {
      Alert.alert("更新地址失败", error instanceof Error ? error.message : String(error));
    } finally {
      setUpdatingUrl(false);
    }
  }

  function confirmUnpair() {
    Alert.alert("解除与此 Mac 的连接？", "解除后需重新扫描 Mac 设置页的配对二维码才能连接。", [
      { text: "取消", style: "cancel" },
      {
        text: "解除配对",
        style: "destructive",
        onPress: () => {
          void controller.unpair().then(() => {
            router.replace("/pair");
          });
        },
      },
    ]);
  }

  const urlChanged =
    Boolean(urlDraft.trim()) && urlDraft.trim() !== (state.credentials?.baseUrl ?? "");

  return (
    <ScrollView contentContainerStyle={styles.scrollContent} keyboardShouldPersistTaps="handled">
      <IosSection header="当前连接主机">
        <IosRow
          title={state.hostName || "Mac"}
          subtitle={state.phase === "online" ? "WebSocket 实时通道在线" : "正在自动重连…"}
          leading={
            <IosSymbol
              name="laptopcomputer"
              size={20}
              tintColor={state.phase === "online" ? iosColors.green : iosColors.orange}
              fallbackText="💻"
            />
          }
        />
        <IosRow
          title="网络延迟"
          trailing={
            pinging ? (
              <ActivityIndicator size="small" />
            ) : (
              <Text style={styles.pingText}>
                {state.lastPingMs !== null ? `${state.lastPingMs} ms` : "点击测速"}
              </Text>
            )
          }
          isLast
          onPress={() => void handlePing()}
        />
      </IosSection>

      <IosSection
        header="隧道地址"
        footer="如果你使用的是快速临时隧道（trycloudflare.com），Mac 重启后可直接在此粘贴新域名而无需重新配对。"
      >
        <View style={styles.urlInputBox}>
          <TextInput
            value={urlDraft}
            onChangeText={setUrlDraft}
            autoCapitalize="none"
            autoCorrect={false}
            placeholder="https://..."
            placeholderTextColor={iosColors.tertiaryLabel}
            style={styles.urlInput}
          />
          {urlChanged ? (
            <Pressable
              disabled={updatingUrl}
              onPress={() => void handleUpdateUrl()}
              style={({ pressed }) => [
                styles.applyBtn,
                (pressed || updatingUrl) && { opacity: 0.6 },
              ]}
            >
              <Text style={styles.applyBtnText}>{updatingUrl ? "验证中…" : "更新"}</Text>
            </Pressable>
          ) : null}
        </View>
      </IosSection>

      {state.agents.length > 0 ? (
        <IosSection header="Mac 已启用的 ACP Agents">
          {state.agents.map((agent, idx) => (
            <IosRow
              key={agent.presetId}
              title={agent.name}
              subtitle={agent.installed ? `状态：${agent.state}` : "本机未安装对应 CLI"}
              trailing={agent.isDefault ? <Text style={styles.defaultBadge}>默认</Text> : undefined}
              isLast={idx === state.agents.length - 1}
            />
          ))}
        </IosSection>
      ) : null}

      <IosSection>
        <IosRow title="解除与此 Mac 的配对" destructive isLast onPress={confirmUnpair} />
      </IosSection>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scrollContent: {
    paddingTop: 20,
    paddingBottom: 40,
  },
  pingText: {
    fontSize: 15,
    color: iosColors.tint,
  },
  urlInputBox: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 14,
    paddingVertical: 8,
    gap: 8,
  },
  urlInput: {
    flex: 1,
    fontSize: 14,
    fontFamily: "Menlo",
    color: iosColors.label,
    paddingVertical: 6,
  },
  applyBtn: {
    backgroundColor: iosColors.tint,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 8,
    borderCurve: "continuous",
  },
  applyBtnText: {
    color: "#FFFFFF",
    fontSize: 13,
    fontWeight: "600",
  },
  defaultBadge: {
    fontSize: 13,
    color: iosColors.secondaryLabel,
  },
});
