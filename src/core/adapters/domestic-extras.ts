import fs from "node:fs";
import path from "node:path";
import { homeDir, parseEpochMs, roamingAppDataDir, safeWorkspaceLabel, walkFiles } from "../fsutil.js";
import { estimateCost } from "../pricing.js";
import type { AdapterResult, AssistantAdapter, SourceId, SourceMeta, UsageRecord } from "../types.js";

export const QWEN_CODE_META: SourceMeta = {
  id: "qwen-code",
  region: "domestic",
  name: "Qwen Code",
  nameZh: "通义 Qwen Code",
  vendor: "Alibaba",
  vendorZh: "阿里云",
  accentColor: "#7c3aed",
  supportsQuota: false,
  defaultPrecision: "exact",
  descriptionZh: "读取 ~/.qwen 本地会话与聊天记录中的 Token 用量。",
  descriptionEn: "Reads local session & chat token telemetry under ~/.qwen."
};

export const KIMI_CLI_META: SourceMeta = {
  id: "kimi-cli",
  region: "domestic",
  name: "Kimi CLI",
  nameZh: "月之暗面 Kimi CLI",
  vendor: "Moonshot",
  vendorZh: "月之暗面",
  accentColor: "#ec4899",
  supportsQuota: false,
  defaultPrecision: "exact",
  descriptionZh: "读取 ~/.kimi 本地会话记录中的 Token 与缓存消耗。",
  descriptionEn: "Reads local session logs under ~/.kimi for token and cache metrics."
};

export const TRAE_META: SourceMeta = {
  id: "trae",
  region: "domestic",
  name: "Trae / Trae CN",
  nameZh: "字节 Trae / Trae CN",
  vendor: "ByteDance",
  vendorZh: "字节跳动",
  accentColor: "#10b981",
  supportsQuota: false,
  defaultPrecision: "exact",
  descriptionZh: "扫描 Trae / Trae CN 本地可读 JSONL 导出或日志目录（不触碰加密凭据）。",
  descriptionEn: "Scans readable JSONL usage logs or exports from Trae / Trae CN without touching encrypted credentials."
};

export const CUSTOM_META: SourceMeta = {
  id: "custom",
  region: "domestic",
  name: "Custom JSONL",
  nameZh: "自定义 JSONL 目录",
  vendor: "Custom",
  vendorZh: "自定义扩展",
  accentColor: "#f59e0b",
  supportsQuota: false,
  defaultPrecision: "exact",
  descriptionZh: "通过 ~/.agentcd-cn/config.json 配置任意符合 OpenAI/Anthropic usage 格式的本地 JSONL 日志目录。",
  descriptionEn: "Reads any custom OpenAI/Anthropic-compatible JSONL log directories configured in ~/.agentcd-cn/config.json."
};

/**
 * Generic OpenAI / Anthropic / Gemini-style JSONL usage extractor.
 * Safely extracts nested `usage`, `token_usage`, `usageMetadata`, or `message.usage` objects.
 */
export function parseGenericUsageJsonl(
  text: string,
  source: SourceId,
  filePath: string,
  fallbackMtimeMs: number,
  defaultModel: string
): UsageRecord[] {
  const records: UsageRecord[] = [];
  const lines = text.split(/\r?\n/);
  const sessionId = path.basename(filePath, path.extname(filePath));
  const workspaceName = safeWorkspaceLabel(path.basename(path.dirname(filePath)), source);

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!line || line[0] !== "{") continue;
    if (!/usage|tokens/i.test(line)) continue;

    let obj: Record<string, any>;
    try {
      obj = JSON.parse(line);
    } catch {
      continue;
    }

    const usage =
      obj.usage ??
      obj.token_usage ??
      obj.usageMetadata ??
      obj.message?.usage ??
      obj.data?.usage ??
      obj.payload?.info?.last_token_usage;

    if (!usage || typeof usage !== "object") continue;

    const rawInput = Math.max(
      0,
      Number(
        usage.prompt_tokens ??
          usage.input_tokens ??
          usage.inputTokens ??
          usage.promptTokenCount ??
          0
      )
    );
    const outputTokens = Math.max(
      0,
      Number(
        usage.completion_tokens ??
          usage.output_tokens ??
          usage.outputTokens ??
          usage.candidatesTokenCount ??
          0
      )
    );
    const cacheReadTokens = Math.max(
      0,
      Number(
        usage.prompt_cache_hit_tokens ??
          usage.cache_read_input_tokens ??
          usage.cached_tokens ??
          usage.prompt_tokens_details?.cached_tokens ??
          usage.cachedContentTokenCount ??
          usage.cacheReadTokens ??
          0
      )
    );
    const cacheWriteTokens = Math.max(
      0,
      Number(usage.cache_creation_input_tokens ?? usage.cacheWriteTokens ?? 0)
    );
    const thinkingTokens = Math.max(
      0,
      Number(
        usage.reasoning_tokens ??
          usage.completion_tokens_details?.reasoning_tokens ??
          usage.thoughtsTokenCount ??
          0
      )
    );

    const reportedTotal = Number(usage.total_tokens ?? usage.totalTokens ?? usage.totalTokenCount ?? 0);
    const uncachedInput =
      rawInput >= cacheReadTokens && reportedTotal <= rawInput + outputTokens + 2
        ? Math.max(0, rawInput - cacheReadTokens)
        : rawInput;
    const totalTokens = Math.max(reportedTotal, uncachedInput + cacheReadTokens + cacheWriteTokens + outputTokens);
    if (totalTokens <= 0) continue;

    const model =
      (typeof obj.model === "string" && obj.model) ||
      (typeof obj.message?.model === "string" && obj.message.model) ||
      (typeof obj.data?.model === "string" && obj.data.model) ||
      defaultModel;

    const timestampMs = parseEpochMs(obj.timestamp ?? obj.created_at ?? obj.createdAt ?? obj.time, fallbackMtimeMs);
    const { costCny, costUsd, hasPricing } = estimateCost(model, {
      inputTokens: uncachedInput,
      outputTokens,
      cacheReadTokens,
      cacheWriteTokens
    });

    records.push({
      id: `${source}:${sessionId}:${obj.id ?? i}`,
      source,
      timestampMs,
      sessionId: typeof obj.sessionId === "string" ? obj.sessionId : sessionId,
      workspaceName: safeWorkspaceLabel(obj.cwd, workspaceName),
      model,
      provider: source,
      precision: "exact",
      inputTokens: uncachedInput,
      outputTokens,
      cacheReadTokens,
      cacheWriteTokens,
      thinkingTokens,
      totalTokens,
      costCny,
      costUsd,
      hasPricing
    });
  }

  return records;
}

function createGenericJsonlAdapter(
  meta: SourceMeta,
  getDefaultPaths: () => string[],
  defaultModel: string
): AssistantAdapter {
  return {
    meta,
    scan(options = {}): AdapterResult {
      const roots = options.customPaths?.length ? options.customPaths : getDefaultPaths();
      const scannedPaths: string[] = [];
      const warnings: string[] = [];
      const records: UsageRecord[] = [];
      let filesScanned = 0;
      let detected = false;

      for (const root of roots) {
        if (!fs.existsSync(root)) continue;
        detected = true;
        scannedPaths.push(root);
        const files = walkFiles(root, {
          maxDepth: 5,
          filter: (_p, name) => name.endsWith(".jsonl") || name.endsWith(".ndjson")
        });
        for (const file of files) {
          filesScanned++;
          try {
            const mtimeMs = fs.statSync(file).mtimeMs;
            const text = fs.readFileSync(file, "utf8");
            records.push(...parseGenericUsageJsonl(text, meta.id, file, mtimeMs, defaultModel));
          } catch (err) {
            if (warnings.length < 3) {
              warnings.push(`Failed to read ${path.basename(file)}: ${err instanceof Error ? err.message : String(err)}`);
            }
          }
        }
      }

      return {
        source: meta.id,
        detected,
        scannedPaths,
        filesScanned,
        warnings,
        records
      };
    }
  };
}

export const qwenCodeAdapter = createGenericJsonlAdapter(
  QWEN_CODE_META,
  () => [path.join(homeDir(), ".qwen", "projects"), path.join(homeDir(), ".qwen", "tmp")],
  "qwen3-coder"
);

export const kimiCliAdapter = createGenericJsonlAdapter(
  KIMI_CLI_META,
  () => [path.join(homeDir(), ".kimi", "sessions"), path.join(homeDir(), ".kimi", "projects")],
  "kimi-k2"
);

export const traeAdapter = createGenericJsonlAdapter(
  TRAE_META,
  () => [
    path.join(roamingAppDataDir(), "Trae CN", "logs"),
    path.join(roamingAppDataDir(), "Trae", "logs"),
    path.join(homeDir(), ".trae", "usage")
  ],
  "trae-model"
);

export const customJsonlAdapter = createGenericJsonlAdapter(CUSTOM_META, () => [], "custom-model");
