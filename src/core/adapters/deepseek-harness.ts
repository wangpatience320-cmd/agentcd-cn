import fs from "node:fs";
import path from "node:path";
import {
  decodeDshFolderName,
  homeDir,
  parseEpochMs,
  readTextMaybeCompressed,
  safeWorkspaceLabel,
  walkFiles
} from "../fsutil.js";
import { estimateCost } from "../pricing.js";
import type { AdapterResult, AssistantAdapter, SourceMeta, UsageRecord } from "../types.js";

export const DEEPSEEK_HARNESS_META: SourceMeta = {
  id: "deepseek-harness",
  region: "domestic",
  name: "DeepSeek Harness",
  nameZh: "DeepSeek Harness (dsh)",
  vendor: "DeepSeek",
  vendorZh: "深度求索",
  accentColor: "#4d6bfe",
  supportsQuota: false,
  defaultPrecision: "exact",
  descriptionZh: "读取 ~/.dsh/sessions 下的本地会话日志（支持 .jsonl.zstd 与 .jsonl），精确统计输入/输出/前缀缓存命中。",
  descriptionEn: "Reads local append-only session logs under ~/.dsh/sessions (.jsonl.zstd & .jsonl) with exact prefix-cache metrics."
};

export function getDefaultDeepSeekHarnessPaths(): string[] {
  const candidates: string[] = [];
  if (process.env.DSH_HOME) {
    candidates.push(path.join(process.env.DSH_HOME, "sessions"));
  }
  candidates.push(path.join(homeDir(), ".dsh", "sessions"));
  return [...new Set(candidates)];
}

export function parseDeepSeekHarnessContent(
  text: string,
  filePath: string,
  fallbackMtimeMs: number
): UsageRecord[] {
  const records: UsageRecord[] = [];
  const lines = text.split(/\r?\n/);

  const sessionFolder = path.basename(path.dirname(filePath));
  const workspaceFolder = path.basename(path.dirname(path.dirname(filePath)));
  let sessionId = sessionFolder || path.basename(filePath);
  let workspaceName = workspaceFolder.startsWith("--")
    ? decodeDshFolderName(workspaceFolder)
    : safeWorkspaceLabel(workspaceFolder, "default");
  let currentModel = "deepseek-unknown";
  let currentProvider = "deepseek";

  for (let idx = 0; idx < lines.length; idx++) {
    const line = lines[idx];
    if (!line || line[0] !== "{") continue;

    let obj: Record<string, any>;
    try {
      obj = JSON.parse(line);
    } catch {
      continue;
    }

    if (obj.type === "session") {
      if (typeof obj.id === "string" && obj.id) sessionId = obj.id;
      if (typeof obj.cwd === "string" && obj.cwd) {
        workspaceName = safeWorkspaceLabel(obj.cwd, workspaceName);
      }
      continue;
    }

    if (obj.type === "model/selection" || obj.type === "request/context") {
      if (typeof obj.data?.model === "string" && obj.data.model) currentModel = obj.data.model;
      if (typeof obj.data?.provider === "string" && obj.data.provider) currentProvider = obj.data.provider;
      continue;
    }

    const usage = obj.data?.usage ?? obj.usage;
    if (!usage || typeof usage !== "object") continue;

    const rawInput = Number(usage.inputTokens ?? usage.input_tokens ?? usage.prompt_tokens ?? 0);
    const outputTokens = Math.max(0, Number(usage.outputTokens ?? usage.output_tokens ?? usage.completion_tokens ?? 0));
    const cacheReadTokens = Math.max(
      0,
      Number(usage.cacheReadTokens ?? usage.cache_read_input_tokens ?? usage.prompt_cache_hit_tokens ?? 0)
    );
    const cacheWriteTokens = Math.max(
      0,
      Number(usage.cacheWriteTokens ?? usage.cache_creation_input_tokens ?? usage.prompt_cache_write_tokens ?? 0)
    );
    const thinkingTokens = Math.max(
      0,
      Number(usage.reasoningTokens ?? usage.reasoning_tokens ?? usage.thinkingTokens ?? 0)
    );
    const reportedTotal = Number(usage.totalTokens ?? usage.total_tokens ?? 0);

    // In DeepSeek Harness v4 logs: totalTokens = inputTokens (uncached) + cacheReadTokens + cacheWriteTokens + outputTokens.
    // Guard against formats where rawInput already includes cacheReadTokens.
    let uncachedInput = Math.max(0, rawInput);
    if (
      reportedTotal > 0 &&
      Math.abs(rawInput + outputTokens - reportedTotal) <= 2 &&
      cacheReadTokens > 0 &&
      rawInput >= cacheReadTokens
    ) {
      uncachedInput = Math.max(0, rawInput - cacheReadTokens - cacheWriteTokens);
    }

    const totalTokens =
      reportedTotal > 0 ? reportedTotal : uncachedInput + cacheReadTokens + cacheWriteTokens + outputTokens;
    if (totalTokens <= 0) continue;

    const sourceInfo = obj.data?.message?.source;
    const model =
      (typeof sourceInfo?.model === "string" && sourceInfo.model) ||
      (typeof obj.data?.model === "string" && obj.data.model) ||
      currentModel;
    const provider =
      (typeof sourceInfo?.provider === "string" && sourceInfo.provider) ||
      (typeof obj.data?.provider === "string" && obj.data.provider) ||
      currentProvider;

    const timestampMs = parseEpochMs(obj.time ?? obj.timestamp ?? obj.createdAt, fallbackMtimeMs);
    const { costCny, costUsd, hasPricing } = estimateCost(model, {
      inputTokens: uncachedInput,
      outputTokens,
      cacheReadTokens,
      cacheWriteTokens
    });

    const recordId =
      typeof obj.data?.message?.id === "string"
        ? `dsh:${obj.data.message.id}`
        : `dsh:${sessionId}:${obj.seq ?? idx}`;

    records.push({
      id: recordId,
      source: "deepseek-harness",
      timestampMs,
      sessionId,
      workspaceName,
      model,
      provider,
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

export const deepseekHarnessAdapter: AssistantAdapter = {
  meta: DEEPSEEK_HARNESS_META,
  scan(options = {}): AdapterResult {
    const roots = options.customPaths?.length ? options.customPaths : getDefaultDeepSeekHarnessPaths();
    const scannedPaths: string[] = [];
    const warnings: string[] = [];
    const records: UsageRecord[] = [];
    let filesScanned = 0;
    let detected = false;
    let zstdWarned = false;

    for (const root of roots) {
      if (!fs.existsSync(root)) continue;
      detected = true;
      scannedPaths.push(root);

      const files = walkFiles(root, {
        maxDepth: 5,
        filter: (_p, name) =>
          name.endsWith(".jsonl.zstd") ||
          name.endsWith(".jsonl.zst") ||
          name.endsWith(".jsonl.gz") ||
          name.endsWith(".jsonl")
      });

      for (const file of files) {
        filesScanned++;
        let mtimeMs = options.nowMs ?? Date.now();
        try {
          mtimeMs = fs.statSync(file).mtimeMs;
        } catch {
          // ignore
        }
        const { text, warning } = readTextMaybeCompressed(file);
        if (warning) {
          if (warning.includes("zstd")) {
            if (!zstdWarned) {
              warnings.push(warning);
              zstdWarned = true;
            }
          } else if (warnings.length < 5) {
            warnings.push(warning);
          }
          continue;
        }
        if (!text) continue;
        records.push(...parseDeepSeekHarnessContent(text, file, mtimeMs));
      }
    }

    return {
      source: "deepseek-harness",
      detected,
      scannedPaths,
      filesScanned,
      warnings,
      records
    };
  }
};
