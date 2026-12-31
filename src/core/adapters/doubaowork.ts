import fs from "node:fs";
import path from "node:path";
import { homeDir, localAppDataDir, parseEpochMs, walkFiles } from "../fsutil.js";
import { estimateCost } from "../pricing.js";
import { estimateAnyTokens, estimateTextTokens } from "../tokenizer.js";
import type { AdapterResult, AssistantAdapter, SourceMeta, UsageRecord } from "../types.js";

export const DOUBAOWORK_META: SourceMeta = {
  id: "doubaowork",
  region: "domestic",
  name: "DoubaoWork",
  nameZh: "豆包工作台 (DoubaoWork)",
  vendor: "ByteDance",
  vendorZh: "字节跳动",
  accentColor: "#06b6d4",
  supportsQuota: false,
  defaultPrecision: "estimated",
  descriptionZh: "读取豆包工作台本地 Agent 会话轨迹（trajectory.jsonl）；若含精确 usage 字段则直接读取，否则按中英校准分词器估算并标注「估算」。",
  descriptionEn: "Reads local DoubaoWork agent trajectories (trajectory.jsonl). Uses exact usage when present; otherwise calibrated CJK/ASCII estimation."
};

export function getDefaultDoubaoWorkPaths(): string[] {
  const candidates = [
    path.join(
      localAppDataDir(),
      "DoubaoWork",
      "User Data",
      "Default",
      ".doubaowork",
      "agent_mode",
      "workspace",
      ".sessions"
    ),
    path.join(homeDir(), ".doubaowork", "agent_mode", "workspace", ".sessions"),
    path.join(homeDir(), ".doubaowork", "sessions")
  ];
  return [...new Set(candidates)];
}

export function parseDoubaoTrajectoryFile(
  text: string,
  filePath: string,
  mtimeMs: number,
  assignmentText = ""
): UsageRecord[] {
  const lines = text.split(/\r?\n/).filter((l) => l.trim().startsWith("{"));
  if (lines.length === 0) return [];

  // Extract session id from path: .../.sessions/<sessionId>/agents/<agentId>/system/trajectory.jsonl
  const normalized = filePath.replace(/\\/g, "/");
  const sessionMatch = normalized.match(/\.sessions\/([^/]+)/);
  const agentMatch = normalized.match(/agents\/([^/]+)/);
  const sessionId = sessionMatch ? sessionMatch[1] : path.basename(path.dirname(filePath));
  const agentLabel = agentMatch ? agentMatch[1] : "agent";

  const records: UsageRecord[] = [];
  let exactFound = false;

  // First pass: check if any line already contains exact usage counters (future-proof)
  for (let i = 0; i < lines.length; i++) {
    let obj: Record<string, any>;
    try {
      obj = JSON.parse(lines[i]);
    } catch {
      continue;
    }
    const usage = obj.usage ?? obj.token_usage ?? obj.metrics?.usage;
    if (usage && typeof usage === "object") {
      const inputTokens = Math.max(0, Number(usage.prompt_tokens ?? usage.input_tokens ?? usage.inputTokens ?? 0));
      const outputTokens = Math.max(
        0,
        Number(usage.completion_tokens ?? usage.output_tokens ?? usage.outputTokens ?? 0)
      );
      const cacheReadTokens = Math.max(
        0,
        Number(usage.cached_tokens ?? usage.prompt_tokens_details?.cached_tokens ?? usage.cache_read_tokens ?? 0)
      );
      const thinkingTokens = Math.max(
        0,
        Number(usage.reasoning_tokens ?? usage.completion_tokens_details?.reasoning_tokens ?? 0)
      );
      const totalTokens = Math.max(Number(usage.total_tokens ?? usage.totalTokens ?? 0), inputTokens + outputTokens);
      if (totalTokens > 0) {
        exactFound = true;
        const model = typeof obj.model === "string" && obj.model ? obj.model : "doubao-seed";
        const ts = parseEpochMs(obj.timestamp ?? obj.created_at ?? obj.time, mtimeMs);
        const uncachedInput = Math.max(0, inputTokens - cacheReadTokens);
        const { costCny, costUsd, hasPricing } = estimateCost(model, {
          inputTokens: uncachedInput,
          outputTokens,
          cacheReadTokens
        });
        records.push({
          id: `doubao:${sessionId}:${agentLabel}:${i}`,
          source: "doubaowork",
          timestampMs: ts,
          sessionId,
          workspaceName: `doubao-${sessionId.slice(-6)}`,
          model,
          provider: "bytedance-doubao",
          precision: "exact",
          inputTokens: uncachedInput,
          outputTokens,
          cacheReadTokens,
          cacheWriteTokens: 0,
          thinkingTokens,
          totalTokens,
          costCny,
          costUsd,
          hasPricing
        });
      }
    }
  }

  if (exactFound) return records;

  // Second pass: calibrated estimation from trajectory transcript (marked `precision: "estimated"`)
  let inputTokens = assignmentText ? estimateTextTokens(assignmentText) : 0;
  let outputTokens = 0;
  let toolCalls = 0;
  let model = "doubao-seed (est.)";
  let timestampMs = mtimeMs;

  for (const line of lines) {
    let obj: Record<string, any>;
    try {
      obj = JSON.parse(line);
    } catch {
      continue;
    }

    if (typeof obj.model === "string" && obj.model) model = obj.model;
    if (obj.timestamp || obj.created_at || obj.time) {
      timestampMs = parseEpochMs(obj.timestamp ?? obj.created_at ?? obj.time, timestampMs);
    }

    const role = String(obj.role ?? "").toLowerCase();
    const contentTokens = estimateAnyTokens(obj.content);
    const toolCallTokens = Array.isArray(obj.tool_calls) ? estimateAnyTokens(obj.tool_calls) : 0;

    if (Array.isArray(obj.tool_calls)) {
      toolCalls += obj.tool_calls.length;
    }

    if (role === "assistant") {
      outputTokens += contentTokens + toolCallTokens;
    } else {
      // user / tool / system messages contribute to prompt input
      inputTokens += contentTokens;
    }
  }

  const totalTokens = inputTokens + outputTokens;
  if (totalTokens <= 0) return [];

  const { costCny, costUsd, hasPricing } = estimateCost(model, {
    inputTokens,
    outputTokens
  });

  records.push({
    id: `doubao:est:${sessionId}:${agentLabel}`,
    source: "doubaowork",
    timestampMs,
    sessionId,
    workspaceName: `session-${sessionId.slice(-6)}`,
    model,
    provider: "bytedance-doubao",
    precision: "estimated",
    inputTokens,
    outputTokens,
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
    thinkingTokens: 0,
    totalTokens,
    toolCalls,
    costCny,
    costUsd,
    hasPricing
  });

  return records;
}

export const doubaoworkAdapter: AssistantAdapter = {
  meta: DOUBAOWORK_META,
  scan(options = {}): AdapterResult {
    const roots = options.customPaths?.length ? options.customPaths : getDefaultDoubaoWorkPaths();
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
        maxDepth: 6,
        filter: (_p, name) => name === "trajectory.jsonl" || name.endsWith(".jsonl")
      });

      for (const file of files) {
        if (path.basename(file) === "findings.jsonl") continue;
        filesScanned++;
        try {
          const stat = fs.statSync(file);
          if (stat.size === 0) continue;
          const text = fs.readFileSync(file, "utf8");
          const assignmentPath = path.join(path.dirname(file), "assignment.md");
          const assignmentText = fs.existsSync(assignmentPath) ? fs.readFileSync(assignmentPath, "utf8") : "";
          records.push(...parseDoubaoTrajectoryFile(text, file, stat.mtimeMs, assignmentText));
        } catch (err) {
          if (warnings.length < 5) {
            warnings.push(`Failed to read ${path.basename(file)}: ${err instanceof Error ? err.message : String(err)}`);
          }
        }
      }
    }

    if (detected && records.some((r) => r.precision === "estimated")) {
      warnings.push("DoubaoWork local trajectories do not include server token counters; counts are CJK/ASCII estimates.");
    }

    return {
      source: "doubaowork",
      detected,
      scannedPaths,
      filesScanned,
      warnings,
      records
    };
  }
};
