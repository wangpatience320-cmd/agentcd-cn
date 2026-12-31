import fs from "node:fs";
import path from "node:path";
import { homeDir, parseEpochMs, safeWorkspaceLabel, walkFiles } from "../fsutil.js";
import { estimateCost } from "../pricing.js";
import type { AdapterResult, AssistantAdapter, SourceId, SourceMeta, UsageRecord } from "../types.js";

export const WORKBUDDY_META: SourceMeta = {
  id: "workbuddy",
  region: "domestic",
  name: "WorkBuddy",
  nameZh: "腾讯 WorkBuddy",
  vendor: "Tencent",
  vendorZh: "腾讯",
  accentColor: "#006eff",
  supportsQuota: true,
  defaultPrecision: "exact",
  descriptionZh: "读取 ~/.workbuddy/projects 会话日志，精确统计 Token、思考深度、积分消耗，并实时读取模型周期额度与重置倒计时。",
  descriptionEn: "Reads ~/.workbuddy/projects session logs for exact token, thinking, credit usage, and live quota reset countdowns."
};

export const CODEBUDDY_META: SourceMeta = {
  id: "codebuddy",
  region: "domestic",
  name: "CodeBuddy",
  nameZh: "腾讯 CodeBuddy",
  vendor: "Tencent",
  vendorZh: "腾讯代码助手",
  accentColor: "#14b8a6",
  supportsQuota: true,
  defaultPrecision: "exact",
  descriptionZh: "读取 ~/.codebuddy/projects 与 traces 日志，精确统计 Token、缓存命中、积分以及周期额度重置倒计时。",
  descriptionEn: "Reads ~/.codebuddy/projects & traces for exact token, cache, credit usage, and live quota windows."
};

function parseQuotaField(rawQuota: unknown, observedAtMs: number): UsageRecord["quota"] | undefined {
  if (!rawQuota || typeof rawQuota !== "object") return undefined;
  const q = rawQuota as Record<string, unknown>;
  const model = typeof q.model === "string" && q.model.trim() ? q.model.trim() : null;
  const percent = Number(q.percent);
  if (!model || !Number.isFinite(percent) || percent < 0 || percent > 100) return undefined;

  const rawReset = q.reset_at ?? q.resetAt;
  let resetsAtMs: number | null = null;
  if (rawReset !== undefined && rawReset !== null && String(rawReset).trim() !== "") {
    const parsed = parseEpochMs(rawReset, 0);
    if (parsed > 0) resetsAtMs = parsed;
  }

  const sharedModels = Array.isArray(q.shared_models)
    ? q.shared_models.filter((m): m is string => typeof m === "string")
    : [];

  return {
    model,
    usedPercent: percent,
    resetsAtMs,
    observedAtMs,
    sharedModels
  };
}

export function parseTencentBuddyProjectFile(
  text: string,
  source: "workbuddy" | "codebuddy",
  filePath: string,
  fallbackMtimeMs: number,
  seenKeys: Set<string>
): UsageRecord[] {
  const records: UsageRecord[] = [];
  const lines = text.split(/\r?\n/);
  const defaultSessionId = path.basename(filePath, ".jsonl");
  const defaultWorkspace = safeWorkspaceLabel(path.basename(path.dirname(filePath)), "default");

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!line || line[0] !== "{") continue;
    if (!line.includes("rawUsage") && !line.includes('"usage"')) continue;

    let obj: Record<string, any>;
    try {
      obj = JSON.parse(line);
    } catch {
      continue;
    }

    const pd = obj.providerData;
    const rawUsage = pd?.rawUsage;
    const fallbackUsage = pd?.usage ?? obj.message?.usage;
    if (!rawUsage && !fallbackUsage) continue;

    const dedupKey = pd?.messageId
      ? `${source}:msg:${pd.messageId}`
      : pd?.conversationRequestId && pd?.stepSeq !== undefined
        ? `${source}:req:${pd.conversationRequestId}:${pd.stepSeq}`
        : `${source}:line:${defaultSessionId}:${obj.id ?? i}`;

    if (seenKeys.has(dedupKey)) continue;
    seenKeys.add(dedupKey);

    const promptTokens = Math.max(
      0,
      Number(rawUsage?.prompt_tokens ?? fallbackUsage?.inputTokens ?? fallbackUsage?.input_tokens ?? 0)
    );
    const completionTokens = Math.max(
      0,
      Number(rawUsage?.completion_tokens ?? fallbackUsage?.outputTokens ?? fallbackUsage?.output_tokens ?? 0)
    );
    const cacheReadTokens = Math.max(
      0,
      Number(
        rawUsage?.prompt_cache_hit_tokens ??
          rawUsage?.prompt_tokens_details?.cached_tokens ??
          rawUsage?.cache_read_input_tokens ??
          0
      )
    );
    const cacheWriteTokens = Math.max(
      0,
      Number(rawUsage?.prompt_cache_write_tokens ?? rawUsage?.cache_creation_input_tokens ?? 0)
    );

    const uncachedInput =
      rawUsage?.prompt_cache_miss_tokens !== undefined
        ? Math.max(0, Number(rawUsage.prompt_cache_miss_tokens))
        : Math.max(0, promptTokens - cacheReadTokens);

    const thinkingTokens = Math.max(
      0,
      Number(
        rawUsage?.completion_thinking_tokens ??
          rawUsage?.completion_tokens_details?.reasoning_tokens ??
          0
      )
    );

    const totalTokens = Math.max(
      Number(rawUsage?.total_tokens ?? fallbackUsage?.totalTokens ?? fallbackUsage?.total_tokens ?? 0),
      promptTokens + completionTokens
    );

    if (totalTokens <= 0) continue;

    const timestampMs = parseEpochMs(obj.timestamp ?? obj.createdAt, fallbackMtimeMs);
    const model =
      (typeof pd?.requestModelName === "string" && pd.requestModelName.trim()) ||
      (typeof pd?.model === "string" && pd.model.trim()) ||
      (typeof pd?.requestModelId === "string" && pd.requestModelId.trim()) ||
      "hunyuan";

    const sessionId = typeof obj.sessionId === "string" && obj.sessionId ? obj.sessionId : defaultSessionId;
    const workspaceName = safeWorkspaceLabel(obj.cwd, defaultWorkspace);

    const credit = rawUsage?.credit !== undefined ? Number(rawUsage.credit) || 0 : 0;
    const originalCredit =
      rawUsage?.original_credit !== undefined ? Number(rawUsage.original_credit) || 0 : 0;

    const quota = parseQuotaField(rawUsage?.quota, timestampMs);
    const { costCny, costUsd, hasPricing } = estimateCost(model, {
      inputTokens: uncachedInput,
      outputTokens: completionTokens,
      cacheReadTokens,
      cacheWriteTokens
    });

    records.push({
      id: dedupKey,
      source,
      timestampMs,
      sessionId,
      workspaceName,
      model,
      provider: source === "workbuddy" ? "tencent-workbuddy" : "tencent-codebuddy",
      precision: "exact",
      inputTokens: uncachedInput,
      outputTokens: completionTokens,
      cacheReadTokens,
      cacheWriteTokens,
      thinkingTokens,
      totalTokens,
      credit,
      originalCredit,
      costCny,
      costUsd,
      hasPricing,
      quota
    });
  }

  return records;
}

export function parseTencentBuddyTraceFile(
  text: string,
  source: "workbuddy" | "codebuddy",
  filePath: string,
  fallbackMtimeMs: number,
  seenKeys: Set<string>
): UsageRecord[] {
  const records: UsageRecord[] = [];
  const lines = text.split(/\r?\n/);
  const traceId = path.basename(filePath, ".jsonl");
  let sessionId = traceId;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!line || line[0] !== "{") continue;

    let obj: Record<string, any>;
    try {
      obj = JSON.parse(line);
    } catch {
      continue;
    }

    if (obj.type === "trace_start" && typeof obj.trace?.agent?.sessionId === "string") {
      sessionId = obj.trace.agent.sessionId;
      continue;
    }

    if (obj.type !== "span_end" || obj.span?.type !== "generation") continue;
    const span = obj.span;
    const inputTokens = Math.max(0, Number(span.inputTokens ?? 0));
    const outputTokens = Math.max(0, Number(span.outputTokens ?? 0));
    const totalTokens = inputTokens + outputTokens;
    if (totalTokens <= 0) continue;

    const dedupKey = `${source}:span:${span.spanId ?? `${traceId}:${i}`}`;
    if (seenKeys.has(dedupKey)) continue;
    seenKeys.add(dedupKey);

    const model = typeof span.model === "string" && span.model ? span.model : "hunyuan";
    const timestampMs = parseEpochMs(span.endedAt ?? span.startedAt, fallbackMtimeMs);
    const { costCny, costUsd, hasPricing } = estimateCost(model, {
      inputTokens,
      outputTokens
    });

    records.push({
      id: dedupKey,
      source,
      timestampMs,
      sessionId,
      workspaceName: "trace",
      model,
      provider: source === "workbuddy" ? "tencent-workbuddy" : "tencent-codebuddy",
      precision: "exact",
      inputTokens,
      outputTokens,
      cacheReadTokens: 0,
      cacheWriteTokens: 0,
      thinkingTokens: 0,
      totalTokens,
      costCny,
      costUsd,
      hasPricing
    });
  }

  return records;
}

function createTencentBuddyAdapter(
  source: "workbuddy" | "codebuddy",
  meta: SourceMeta,
  dotDirName: string
): AssistantAdapter {
  return {
    meta,
    scan(options = {}): AdapterResult {
      const baseDir = path.join(homeDir(), dotDirName);
      const projectRoots = options.customPaths?.length
        ? options.customPaths
        : [path.join(baseDir, "projects"), path.join(baseDir, "usage-archive")];

      const scannedPaths: string[] = [];
      const warnings: string[] = [];
      const records: UsageRecord[] = [];
      const seenKeys = new Set<string>();
      let filesScanned = 0;
      let detected = fs.existsSync(baseDir);

      for (const root of projectRoots) {
        if (!fs.existsSync(root)) continue;
        detected = true;
        scannedPaths.push(root);
        const files = walkFiles(root, {
          maxDepth: 5,
          filter: (_p, name) => name.endsWith(".jsonl")
        });
        for (const file of files) {
          filesScanned++;
          try {
            const mtimeMs = fs.statSync(file).mtimeMs;
            const text = fs.readFileSync(file, "utf8");
            records.push(...parseTencentBuddyProjectFile(text, source, file, mtimeMs, seenKeys));
          } catch (err) {
            if (warnings.length < 5) {
              warnings.push(`Failed to parse ${path.basename(file)}: ${err instanceof Error ? err.message : String(err)}`);
            }
          }
        }
      }

      // Only fall back to traces if projects directory yielded zero records (avoids double-counting
      // because traces mirror the same generations as projects/*.jsonl).
      if (records.length === 0 && !options.customPaths?.length) {
        const traceRoot = path.join(baseDir, "traces");
        if (fs.existsSync(traceRoot)) {
          detected = true;
          scannedPaths.push(traceRoot);
          const files = walkFiles(traceRoot, {
            maxDepth: 4,
            filter: (_p, name) => name.endsWith(".jsonl")
          });
          for (const file of files) {
            filesScanned++;
            try {
              const mtimeMs = fs.statSync(file).mtimeMs;
              const text = fs.readFileSync(file, "utf8");
              records.push(...parseTencentBuddyTraceFile(text, source, file, mtimeMs, seenKeys));
            } catch {
              // ignore individual corrupt trace file
            }
          }
        }
      }

      return {
        source: source as SourceId,
        detected,
        scannedPaths,
        filesScanned,
        warnings,
        records
      };
    }
  };
}

export const workbuddyAdapter = createTencentBuddyAdapter("workbuddy", WORKBUDDY_META, ".workbuddy");
export const codebuddyAdapter = createTencentBuddyAdapter("codebuddy", CODEBUDDY_META, ".codebuddy");
