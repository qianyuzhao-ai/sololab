/**
 * 使用 iOS 系统钥匙串（expo-secure-store）持久化已配对 Mac 的连接地址与访问令牌。
 */
import * as SecureStore from "expo-secure-store";

const CREDENTIALS_STORAGE_KEY = "sololab.remote.credentials.v1";

export type PairedHostCredentials = {
  baseUrl: string;
  accessToken: string;
  deviceId: string;
  hostName: string;
  pairedAt: string;
};

export async function loadPairedCredentials(): Promise<PairedHostCredentials | null> {
  try {
    const raw = await SecureStore.getItemAsync(CREDENTIALS_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PairedHostCredentials>;
    if (
      typeof parsed.baseUrl !== "string" ||
      typeof parsed.accessToken !== "string" ||
      typeof parsed.deviceId !== "string"
    ) {
      return null;
    }
    return {
      baseUrl: parsed.baseUrl,
      accessToken: parsed.accessToken,
      deviceId: parsed.deviceId,
      hostName: typeof parsed.hostName === "string" && parsed.hostName ? parsed.hostName : "Mac",
      pairedAt:
        typeof parsed.pairedAt === "string" && parsed.pairedAt
          ? parsed.pairedAt
          : new Date().toISOString(),
    };
  } catch {
    return null;
  }
}

export async function savePairedCredentials(credentials: PairedHostCredentials): Promise<void> {
  await SecureStore.setItemAsync(CREDENTIALS_STORAGE_KEY, JSON.stringify(credentials));
}

export async function clearPairedCredentials(): Promise<void> {
  try {
    await SecureStore.deleteItemAsync(CREDENTIALS_STORAGE_KEY);
  } catch {
    // 钥匙串条目不存在时静默忽略。
  }
}
