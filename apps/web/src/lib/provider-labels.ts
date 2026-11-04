/**
 * Provider 在界面上怎么显示：厂商名、状态文字、错误说明。纯函数，方便测试。
 */
import type { ProviderErrorCode, ProviderKind, ProviderView } from "@sololab/protocol";

export const KIND_OPTIONS: { kind: ProviderKind; label: string; initial: string }[] = [
  { kind: "deepseek", label: "DeepSeek", initial: "D" },
  { kind: "openai", label: "OpenAI", initial: "O" },
  { kind: "anthropic", label: "Claude", initial: "C" },
  { kind: "openai_compatible", label: "中转站", initial: "中" },
];

export function kindLabel(kind: ProviderKind): string {
  return KIND_OPTIONS.find((o) => o.kind === kind)?.label ?? kind;
}

export function kindInitial(kind: ProviderKind): string {
  return KIND_OPTIONS.find((o) => o.kind === kind)?.initial ?? "?";
}

const ERROR_TEXT: Record<ProviderErrorCode, string> = {
  unauthorized: "Key 不对或没有权限",
  unreachable: "连不上这个地址",
  bad_response: "返回的不是模型列表",
  bad_base_url: "Base URL 要以 https:// 开头",
};

export function errorText(code: ProviderErrorCode): string {
  return ERROR_TEXT[code];
}

/** 列表里第二行：官方接口还是中转站地址，加上 Key 提示。 */
export function detailLine(p: Pick<ProviderView, "baseUrl" | "keyHint">): string {
  const where = p.baseUrl ? new URL(p.baseUrl).host : "官方接口";
  return `${where} · ${p.keyHint}`;
}

export type StatusTone = "done" | "failed" | "neutral";

/** 列表里第三行：连接状态。 */
export function statusLine(p: Pick<ProviderView, "status" | "lastError" | "models">): {
  tone: StatusTone;
  text: string;
} {
  if (p.status === "ok") return { tone: "done", text: `正常 · ${p.models.length} 个模型` };
  if (p.status === "failed") {
    return {
      tone: "failed",
      text: `连接失败 · ${p.lastError ? errorText(p.lastError) : "原因未知"}`,
    };
  }
  return { tone: "neutral", text: "还没测试过" };
}
