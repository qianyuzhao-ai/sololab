const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });

/** 一个完整 Emoji，包括肤色、旗帜和 ZWJ 组合。null 表示使用默认文件图标。 */
export function isPageIcon(value: unknown): value is string | null {
  return (
    value === null ||
    (typeof value === "string" &&
      value.length <= 64 &&
      [...graphemes.segment(value)].length === 1 &&
      /\p{Extended_Pictographic}|\p{Regional_Indicator}|[#*0-9]\uFE0F?\u20E3/u.test(value))
  );
}
