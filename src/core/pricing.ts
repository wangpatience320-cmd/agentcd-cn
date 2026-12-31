/**
 * Reference API pricing (CNY per 1M tokens) for Chinese & common coding models.
 * Used strictly for local "estimated API value" display, never authoritative billing.
 */
export interface ModelPriceRule {
  pattern: RegExp;
  label: string;
  /** CNY per 1M uncached input tokens */
  inputPerM: number;
  /** CNY per 1M cache-read input tokens */
  cacheReadPerM: number;
  /** CNY per 1M cache-write input tokens */
  cacheWritePerM: number;
  /** CNY per 1M output tokens (including thinking tokens) */
  outputPerM: number;
}

export const DEFAULT_CNY_PER_USD = 7.25;

export const MODEL_PRICING_RULES: ModelPriceRule[] = [
  // DeepSeek family (official DeepSeek API CNY pricing reference)
  {
    pattern: /deepseek[-_]?r1|deepseek[-_]?reasoner/i,
    label: "DeepSeek Reasoner",
    inputPerM: 4.0,
    cacheReadPerM: 1.0,
    cacheWritePerM: 4.0,
    outputPerM: 16.0
  },
  {
    pattern: /deepseek[-_]?flash|deepseek[-_]?v4.*flash/i,
    label: "DeepSeek Flash",
    inputPerM: 1.0,
    cacheReadPerM: 0.2,
    cacheWritePerM: 1.0,
    outputPerM: 3.0
  },
  {
    pattern: /deepseek/i,
    label: "DeepSeek Chat/V3",
    inputPerM: 2.0,
    cacheReadPerM: 0.5,
    cacheWritePerM: 2.0,
    outputPerM: 8.0
  },

  // Tencent Hunyuan / WorkBuddy / CodeBuddy models
  {
    pattern: /hy4.*flash|hunyuan[-_]?flash|hunyuan[-_]?lite/i,
    label: "Hunyuan Flash",
    inputPerM: 0.8,
    cacheReadPerM: 0.2,
    cacheWritePerM: 0.8,
    outputPerM: 2.0
  },
  {
    pattern: /^hy4(\.|\b)|hunyuan[-_]?t1|hunyuan[-_]?turbo|hunyuan[-_]?pro/i,
    label: "Hunyuan Pro/Hy4",
    inputPerM: 4.0,
    cacheReadPerM: 1.0,
    cacheWritePerM: 4.0,
    outputPerM: 12.0
  },
  {
    pattern: /^hy3\b|hunyuan/i,
    label: "Hunyuan",
    inputPerM: 2.5,
    cacheReadPerM: 0.6,
    cacheWritePerM: 2.5,
    outputPerM: 8.0
  },

  // ByteDance Doubao / Seed family (Volcengine Ark CNY reference)
  {
    pattern: /doubao.*lite|doubao.*flash|seed.*lite/i,
    label: "Doubao Lite/Flash",
    inputPerM: 0.3,
    cacheReadPerM: 0.08,
    cacheWritePerM: 0.3,
    outputPerM: 0.6
  },
  {
    pattern: /doubao|seed[-_]?1|volc/i,
    label: "Doubao Pro/Seed",
    inputPerM: 0.8,
    cacheReadPerM: 0.2,
    cacheWritePerM: 0.8,
    outputPerM: 2.0
  },

  // Alibaba Qwen / Tongyi family
  {
    pattern: /qwen.*coder|qwen3|qwen[-_]?max|qwen[-_]?plus/i,
    label: "Qwen Coder/Plus",
    inputPerM: 2.0,
    cacheReadPerM: 0.4,
    cacheWritePerM: 2.0,
    outputPerM: 8.0
  },
  {
    pattern: /qwen/i,
    label: "Qwen",
    inputPerM: 1.0,
    cacheReadPerM: 0.2,
    cacheWritePerM: 1.0,
    outputPerM: 3.0
  },

  // Moonshot Kimi family
  {
    pattern: /kimi[-_]?k2|kimi|moonshot/i,
    label: "Kimi",
    inputPerM: 4.0,
    cacheReadPerM: 1.0,
    cacheWritePerM: 4.0,
    outputPerM: 16.0
  },

  // Zhipu GLM family
  {
    pattern: /glm[-_]?4|glm[-_]?5|chatglm/i,
    label: "Zhipu GLM",
    inputPerM: 4.0,
    cacheReadPerM: 1.0,
    cacheWritePerM: 4.0,
    outputPerM: 16.0
  },

  // MiniMax family
  {
    pattern: /minimax|abab/i,
    label: "MiniMax",
    inputPerM: 2.0,
    cacheReadPerM: 0.4,
    cacheWritePerM: 2.0,
    outputPerM: 8.0
  },

  // Multi-model routes sometimes invoked through DeepSeek Harness / Trae / WorkBuddy
  {
    pattern: /claude.*opus/i,
    label: "Claude Opus",
    inputPerM: 108.75,
    cacheReadPerM: 10.88,
    cacheWritePerM: 135.9,
    outputPerM: 543.75
  },
  {
    pattern: /claude.*sonnet/i,
    label: "Claude Sonnet",
    inputPerM: 21.75,
    cacheReadPerM: 2.18,
    cacheWritePerM: 27.19,
    outputPerM: 108.75
  },
  {
    pattern: /gpt[-_]?5|gpt[-_]?6|codex\/gpt/i,
    label: "GPT / Codex",
    inputPerM: 18.0,
    cacheReadPerM: 1.8,
    cacheWritePerM: 18.0,
    outputPerM: 72.0
  },
  {
    pattern: /grok/i,
    label: "Grok",
    inputPerM: 21.75,
    cacheReadPerM: 5.4,
    cacheWritePerM: 21.75,
    outputPerM: 108.75
  },
  {
    pattern: /gemini/i,
    label: "Gemini",
    inputPerM: 9.0,
    cacheReadPerM: 2.25,
    cacheWritePerM: 9.0,
    outputPerM: 36.0
  },
  {
    pattern: /composer/i,
    label: "Composer",
    inputPerM: 14.5,
    cacheReadPerM: 1.8,
    cacheWritePerM: 14.5,
    outputPerM: 58.0
  }
];

export function matchModelPrice(model: string): ModelPriceRule | null {
  if (!model) return null;
  for (const rule of MODEL_PRICING_RULES) {
    if (rule.pattern.test(model)) return rule;
  }
  return null;
}

export function estimateCost(
  model: string,
  tokens: {
    inputTokens: number;
    outputTokens: number;
    cacheReadTokens?: number;
    cacheWriteTokens?: number;
  },
  cnyPerUsd = DEFAULT_CNY_PER_USD
): { costCny: number; costUsd: number; hasPricing: boolean } {
  const rule = matchModelPrice(model);
  if (!rule) {
    return { costCny: 0, costUsd: 0, hasPricing: false };
  }
  const cacheRead = Math.max(0, tokens.cacheReadTokens ?? 0);
  const cacheWrite = Math.max(0, tokens.cacheWriteTokens ?? 0);
  const uncachedInput = Math.max(0, tokens.inputTokens);
  const output = Math.max(0, tokens.outputTokens);

  const costCny =
    (uncachedInput * rule.inputPerM +
      cacheRead * rule.cacheReadPerM +
      cacheWrite * rule.cacheWritePerM +
      output * rule.outputPerM) /
    1_000_000;

  return {
    costCny,
    costUsd: costCny / cnyPerUsd,
    hasPricing: true
  };
}
