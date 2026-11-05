/**
 * 测试连接：请求厂商的「模型列表」接口。能拿到列表，说明 Key 和地址都对。
 * 不调模型，不花钱。
 */
import type {
  ProviderErrorCode,
  ProviderKind,
  ProviderModel,
  TestProviderResponse,
} from "@sololab/protocol";

import { readModelMetadata } from "./model-metadata.ts";

const TIMEOUT_MS = 10_000;

/** 官方厂商的默认地址。中转站用用户填的。 */
const OFFICIAL_BASE: Record<Exclude<ProviderKind, "openai_compatible">, string> = {
  deepseek: "https://api.deepseek.com",
  openai: "https://api.openai.com/v1",
  anthropic: "https://api.anthropic.com/v1",
};

export const KIND_LABEL: Record<ProviderKind, string> = {
  deepseek: "DeepSeek",
  openai: "OpenAI",
  anthropic: "Claude",
  openai_compatible: "自定义配置",
};

export interface ProviderTarget {
  kind: ProviderKind;
  baseUrl?: string | null;
  apiKey: string;
}

/**
 * 整理 Base URL：只接受 https，去掉末尾的斜杠。
 * 服务端会去请求这个地址，只放行 https 能挡掉一部分乱填的情况。
 */
export function normalizeBaseUrl(input: string): string | null {
  let url: URL;
  try {
    url = new URL(input.trim());
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || url.username || url.password) return null;
  return url.toString().replace(/\/+$/, "");
}

function fail(error: ProviderErrorCode, detail: string): TestProviderResponse {
  return { ok: false, error, detail };
}

export async function checkProvider(
  target: ProviderTarget,
  fetchImpl: typeof fetch = fetch,
): Promise<TestProviderResponse> {
  let base: string;
  if (target.kind === "openai_compatible") {
    const normalized = target.baseUrl ? normalizeBaseUrl(target.baseUrl) : null;
    if (!normalized) return fail("bad_base_url", "Base URL 要以 https:// 开头");
    base = normalized;
  } else {
    base = OFFICIAL_BASE[target.kind];
  }

  const headers: Record<string, string> =
    target.kind === "anthropic"
      ? { "x-api-key": target.apiKey, "anthropic-version": "2023-06-01" }
      : { authorization: `Bearer ${target.apiKey}` };

  let res: Response;
  try {
    res = await fetchImpl(`${base}/models`, {
      headers,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    return fail("unreachable", "连不上这个地址，或者 10 秒内没有响应");
  }

  if (res.status === 401 || res.status === 403) {
    return fail("unauthorized", `服务返回 ${res.status}，Key 不对或者没有权限`);
  }
  if (!res.ok) return fail("bad_response", `服务返回 ${res.status}`);

  const catalog = await readModelIds(res, `${base}/models`);
  if (!catalog) return fail("bad_response", "地址是通的，但返回的不是模型列表");
  return { ok: true, ...catalog };
}

/** 各家的模型列表都是 `{ data: [{ id: "..." }, ...] }` 这个形状。 */
async function readModelIds(
  res: Response,
  sourceUrl: string,
): Promise<{ models: string[]; modelDetails?: ProviderModel[] } | null> {
  try {
    const body = (await res.json()) as { data?: unknown };
    if (!Array.isArray(body.data)) return null;
    const ids = body.data
      .map((m) => (m && typeof m === "object" && "id" in m ? m.id : null))
      .filter((id): id is string => typeof id === "string" && id.length > 0 && id.length <= 128);
    const details = body.data.flatMap((value) => {
      if (!value || typeof value !== "object") return [];
      const model = readModelMetadata(value as Record<string, unknown>, sourceUrl, Date.now());
      return model ? [model] : [];
    });
    return {
      models: [...new Set(ids)].sort(),
      ...(details.length ? { modelDetails: details } : {}),
    };
  } catch {
    return null;
  }
}
