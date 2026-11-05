import { type ProviderModel, ProviderModelFields } from "@sololab/protocol";

/** 只保留已声明的资料字段，不把厂商返回的任意内容传到客户端。 */
export function readModelMetadata(
  value: Record<string, unknown>,
  sourceUrl: string,
  at: number,
): ProviderModel | null {
  if (typeof value.id !== "string" || !value.id || value.id.length > 128) return null;
  const fields: Record<string, unknown> = {};
  const names: Record<string, keyof typeof ProviderModelFields.shape> = {
    name: "name",
    context_window: "contextWindow",
    max_output_tokens: "maxOutputTokens",
    input_modalities: "inputModalities",
    output_modalities: "outputModalities",
  };
  for (const [remote, local] of Object.entries(names)) {
    const parsed = ProviderModelFields.shape[local].safeParse(value[remote]);
    if (parsed.success && parsed.data !== undefined) fields[local] = parsed.data;
  }
  const effort = value.effort;
  if (effort && typeof effort === "object") {
    for (const [remote, local] of [
      ["supported_levels", "reasoningEfforts"],
      ["default_level", "defaultEffort"],
    ] as const) {
      const parsed = ProviderModelFields.shape[local].safeParse(
        (effort as Record<string, unknown>)[remote],
      );
      if (parsed.success && parsed.data !== undefined) fields[local] = parsed.data;
    }
  }
  if (Array.isArray(fields.inputModalities))
    fields.vision = fields.inputModalities.includes("image");
  if (Array.isArray(fields.reasoningEfforts) && fields.reasoningEfforts.length)
    fields.reasoning = true;
  if (!Object.keys(fields).length) return null;
  return { id: value.id, ...fields, source: "provider", sourceUrl, checkedAt: at };
}
