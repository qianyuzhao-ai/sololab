/**
 * 轻量纯本地 Token 估算函数：不依赖第三方大体积分词器，按中英文、空白与 JSON 符号混合折算近似值。
 *
 * 主进程与前端界面共用，展示时统一加 `~` 提示为估算值。
 */

const CJK_OR_FULLWIDTH_RE =
  /[\u3000-\u303f\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff\uff00-\uffef]/;
const WHITESPACE_RE = /\s/;
const CODE_OR_JSON_SYMBOL_RE = /[{}[\]:,"'()=<>\\/|;]/;

export type McpToolSchemaLike = {
  name: string;
  title?: string;
  description?: string;
  inputSchema?: unknown;
  outputSchema?: unknown;
};

/** 计算文本的字符加权浮点总分，供预算累加判断使用（空串返回 0）。 */
export function estimateTokenScore(text: string): number {
  if (!text) return 0;
  let score = 0;
  for (const ch of text) {
    const code = ch.codePointAt(0) ?? 0;
    if (CJK_OR_FULLWIDTH_RE.test(ch)) {
      score += 0.65;
    } else if (WHITESPACE_RE.test(ch)) {
      score += 0.2;
    } else if (CODE_OR_JSON_SYMBOL_RE.test(ch)) {
      score += 0.4;
    } else if (code <= 0x7f) {
      score += 0.26;
    } else {
      score += 0.6;
    }
  }
  return score;
}

/** 估算任意文本占用的近似 Token 数（空串返回 0，非空至少返回 1）。 */
export function estimateTokens(text: string): number {
  if (!text) return 0;
  return Math.max(1, Math.ceil(estimateTokenScore(text)));
}

/** 将单个 MCP 工具的名称、说明与 JSON Schema 序列化后估算占用 Token。 */
export function estimateMcpToolTokens(tool: McpToolSchemaLike): number {
  const normalized: McpToolSchemaLike = {
    name: tool.name,
    ...(tool.title ? { title: tool.title } : {}),
    ...(tool.description ? { description: tool.description } : {}),
    ...(tool.inputSchema !== undefined ? { inputSchema: tool.inputSchema } : {}),
    ...(tool.outputSchema !== undefined ? { outputSchema: tool.outputSchema } : {}),
  };
  return estimateTokens(JSON.stringify(normalized));
}
