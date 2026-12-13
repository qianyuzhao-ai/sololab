/**
 * iOS 配对页：支持相机直接扫 Mac 设置页二维码，也支持通用剪贴板一键粘贴 `sololab://pair?...` 链接。
 */
import { CameraView, useCameraPermissions } from "expo-camera";
import * as Clipboard from "expo-clipboard";
import * as Haptics from "expo-haptics";
import { useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { IosSection, IosSymbol } from "../src/components/ios-grouped.tsx";
import { useRemote } from "../src/lib/remote-client.tsx";
import { iosColors } from "../src/theme/ios-colors.ts";

export default function PairScreen() {
  const { controller } = useRemote();
  const [permission, requestPermission] = useCameraPermissions();
  const [deviceName, setDeviceName] = useState("我的 iPhone");
  const [manualLink, setManualLink] = useState("");
  const [showManualInput, setShowManualInput] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const scanLockRef = useRef(false);

  async function submitPairing(raw: string) {
    if (submitting) return;
    setSubmitting(true);
    try {
      await controller.pairWithInput(raw, deviceName);
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    } catch (error) {
      scanLockRef.current = false;
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {});
      Alert.alert("配对未能完成", error instanceof Error ? error.message : String(error));
    } finally {
      setSubmitting(false);
    }
  }

  async function handlePasteFromClipboard() {
    try {
      const text = (await Clipboard.getStringAsync()).trim();
      if (!text) {
        Alert.alert("剪贴板为空", "请先在 Mac 端「设置 → 远程操控」点击复制配对链接。");
        return;
      }
      await submitPairing(text);
    } catch (error) {
      Alert.alert("读取剪贴板失败", error instanceof Error ? error.message : String(error));
    }
  }

  const cameraGranted = Boolean(permission?.granted);

  return (
    <SafeAreaView style={styles.safeArea}>
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
        >
          <View style={styles.hero}>
            <View style={styles.heroIconWrap}>
              <IosSymbol
                name="laptopcomputer.and.iphone"
                size={34}
                tintColor={iosColors.tint}
                fallbackText=""
              />
            </View>
            <Text style={styles.heroTitle}>连接你的 Mac</Text>
            <Text style={styles.heroSubtitle}>
              在 Mac 端 SoloLab 打开「设置 → 远程操控」，开启隧道并点击「配对新手机」。
            </Text>
          </View>

          <View style={styles.scannerOuter}>
            {cameraGranted ? (
              <View style={styles.cameraBox}>
                <CameraView
                  style={StyleSheet.absoluteFill}
                  facing="back"
                  barcodeScannerSettings={{ barcodeTypes: ["qr"] }}
                  onBarcodeScanned={(result) => {
                    if (scanLockRef.current || submitting || !result.data) return;
                    if (!result.data.includes("sololab://pair") && !result.data.startsWith("{")) {
                      return;
                    }
                    scanLockRef.current = true;
                    void submitPairing(result.data);
                  }}
                />
                <View style={styles.reticle} pointerEvents="none" />
                {submitting ? (
                  <View style={styles.cameraLoadingOverlay}>
                    <ActivityIndicator color="#FFFFFF" />
                    <Text style={styles.cameraLoadingText}>正在握手验证…</Text>
                  </View>
                ) : null}
              </View>
            ) : (
              <View style={styles.permissionPlaceholder}>
                <IosSymbol
                  name="qrcode.viewfinder"
                  size={40}
                  tintColor={iosColors.secondaryLabel}
                  fallbackText="[QR]"
                />
                <Text style={styles.permissionText}>开启相机权限即可直接扫描配对二维码</Text>
                <Pressable
                  onPress={() => void requestPermission()}
                  style={({ pressed }) => [styles.primaryPillButton, pressed && styles.pressed]}
                >
                  <Text style={styles.primaryPillText}>允许访问相机</Text>
                </Pressable>
              </View>
            )}
          </View>

          <IosSection header="设备标识">
            <View style={styles.inputRow}>
              <Text style={styles.inputLabel}>此手机名称</Text>
              <TextInput
                value={deviceName}
                onChangeText={setDeviceName}
                placeholder="例如：Hugo 的 iPhone"
                placeholderTextColor={iosColors.tertiaryLabel}
                style={styles.textInput}
                returnKeyType="done"
              />
            </View>
          </IosSection>

          <View style={styles.actionsWrap}>
            <Pressable
              disabled={submitting}
              onPress={() => void handlePasteFromClipboard()}
              style={({ pressed }) => [
                styles.pasteButton,
                (pressed || submitting) && styles.pressed,
              ]}
            >
              <IosSymbol name="doc.on.clipboard" size={18} tintColor="#FFFFFF" fallbackText="📋" />
              <Text style={styles.pasteButtonText}>从剪贴板粘贴配对链接</Text>
            </Pressable>

            <Pressable
              onPress={() => setShowManualInput((prev) => !prev)}
              style={styles.manualToggle}
            >
              <Text style={styles.manualToggleText}>
                {showManualInput ? "收起手动输入" : "手动粘贴配对链接（模拟器调试）"}
              </Text>
            </Pressable>

            {showManualInput ? (
              <View style={styles.manualCard}>
                <TextInput
                  value={manualLink}
                  onChangeText={setManualLink}
                  placeholder="sololab://pair?v=1&url=..."
                  placeholderTextColor={iosColors.tertiaryLabel}
                  autoCapitalize="none"
                  autoCorrect={false}
                  style={styles.manualInput}
                />
                <Pressable
                  disabled={submitting || !manualLink.trim()}
                  onPress={() => void submitPairing(manualLink)}
                  style={({ pressed }) => [
                    styles.manualSubmitButton,
                    (!manualLink.trim() || submitting || pressed) && styles.pressed,
                  ]}
                >
                  <Text style={styles.manualSubmitText}>连接</Text>
                </Pressable>
              </View>
            ) : null}
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: iosColors.groupedBackground,
  },
  flex: {
    flex: 1,
  },
  scrollContent: {
    paddingVertical: 20,
    paddingBottom: 36,
  },
  hero: {
    alignItems: "center",
    paddingHorizontal: 28,
    marginBottom: 20,
  },
  heroIconWrap: {
    width: 64,
    height: 64,
    borderRadius: 18,
    borderCurve: "continuous",
    backgroundColor: iosColors.cardBackground,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 12,
  },
  heroTitle: {
    fontSize: 26,
    fontWeight: "700",
    color: iosColors.label,
    marginBottom: 6,
  },
  heroSubtitle: {
    fontSize: 14,
    lineHeight: 20,
    textAlign: "center",
    color: iosColors.secondaryLabel,
  },
  scannerOuter: {
    paddingHorizontal: 16,
    marginBottom: 22,
  },
  cameraBox: {
    height: 250,
    borderRadius: 18,
    borderCurve: "continuous",
    overflow: "hidden",
    backgroundColor: "#000000",
    alignItems: "center",
    justifyContent: "center",
  },
  reticle: {
    width: 170,
    height: 170,
    borderRadius: 20,
    borderWidth: 2,
    borderColor: "rgba(255, 255, 255, 0.8)",
  },
  cameraLoadingOverlay: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: "rgba(0, 0, 0, 0.55)",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  cameraLoadingText: {
    color: "#FFFFFF",
    fontSize: 14,
    fontWeight: "600",
  },
  permissionPlaceholder: {
    height: 220,
    borderRadius: 18,
    borderCurve: "continuous",
    backgroundColor: iosColors.cardBackground,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 24,
    gap: 12,
  },
  permissionText: {
    fontSize: 14,
    textAlign: "center",
    color: iosColors.secondaryLabel,
  },
  primaryPillButton: {
    backgroundColor: iosColors.tint,
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: 20,
    borderCurve: "continuous",
  },
  primaryPillText: {
    color: "#FFFFFF",
    fontSize: 15,
    fontWeight: "600",
  },
  inputRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 16,
    minHeight: 48,
    gap: 12,
  },
  inputLabel: {
    fontSize: 16,
    color: iosColors.label,
  },
  textInput: {
    flex: 1,
    fontSize: 16,
    color: iosColors.label,
    textAlign: "right",
    paddingVertical: 10,
  },
  actionsWrap: {
    paddingHorizontal: 16,
    gap: 12,
  },
  pasteButton: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    backgroundColor: iosColors.tint,
    borderRadius: 14,
    borderCurve: "continuous",
    height: 50,
  },
  pasteButtonText: {
    color: "#FFFFFF",
    fontSize: 16,
    fontWeight: "600",
  },
  manualToggle: {
    alignItems: "center",
    paddingVertical: 6,
  },
  manualToggleText: {
    fontSize: 14,
    color: iosColors.tint,
  },
  manualCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: iosColors.cardBackground,
    borderRadius: 12,
    borderCurve: "continuous",
    padding: 8,
  },
  manualInput: {
    flex: 1,
    fontSize: 13,
    color: iosColors.label,
    paddingHorizontal: 8,
    paddingVertical: 8,
  },
  manualSubmitButton: {
    backgroundColor: iosColors.tint,
    borderRadius: 9,
    borderCurve: "continuous",
    paddingHorizontal: 14,
    paddingVertical: 9,
  },
  manualSubmitText: {
    color: "#FFFFFF",
    fontSize: 14,
    fontWeight: "600",
  },
  pressed: {
    opacity: 0.65,
  },
});
