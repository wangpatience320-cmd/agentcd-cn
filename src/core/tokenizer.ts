/**
 * Calibrated CJK / Latin / Code token estimator.
 * Only used for assistants (such as DoubaoWork local trajectories) that persist
 * conversation transcripts without server-side token counters.
 * All records produced with this estimator are explicitly tagged `precision: "estimated"`.
 */
export function estimateTextTokens(text: string): number {
  if (!text) return 0;
  let cjkChars = 0;
  let asciiWordChars = 0;
  let otherChars = 0;

  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (
      (code >= 0x4e00 && code <= 0x9fff) ||
      (code >= 0x3400 && code <= 0x4dbf) ||
      (code >= 0x3000 && code <= 0x303f) ||
      (code >= 0xff00 && code <= 0xffef)
    ) {
      cjkChars++;
    } else if (
      (code >= 0x30 && code <= 0x39) ||
      (code >= 0x41 && code <= 0x5a) ||
      (code >= 0x61 && code <= 0x7a) ||
      code === 0x5f
    ) {
      asciiWordChars++;
    } else {
      otherChars++;
    }
  }

  // Empirical BPE ratios for Chinese LLMs (DeepSeek / Doubao / Qwen / Hunyuan):
  // ~0.62 tokens per CJK character, ~0.27 tokens per ASCII word char, ~0.35 per punctuation/symbol
  const est = cjkChars * 0.62 + asciiWordChars * 0.27 + otherChars * 0.35;
  return Math.max(1, Math.round(est));
}

export function estimateAnyTokens(value: unknown): number {
  if (value === null || value === undefined) return 0;
  if (typeof value === "string") return estimateTextTokens(value);
  if (typeof value === "number" || typeof value === "boolean") return 1;
  if (Array.isArray(value)) {
    let sum = 0;
    for (const item of value) sum += estimateAnyTokens(item);
    return sum;
  }
  if (typeof value === "object") {
    let sum = 0;
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      sum += Math.ceil(k.length / 4) + estimateAnyTokens(v);
    }
    return sum;
  }
  return 0;
}
