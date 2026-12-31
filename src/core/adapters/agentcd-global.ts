import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { homeDir, localAppDataDir, parseEpochMs, safeWorkspaceLabel, walkFiles } from "../fsutil.js";
import { estimateCost } from "../pricing.js";
import type { AdapterResult, AssistantAdapter, QuotaWindow, SourceMeta, UsageRecord } from "../types.js";

type RawQuota = Omit<QuotaWindow, "remainingPercent" | "isExpired">;

/* -------------------------------------------------------------------------- */
/*  1. OpenAI Codex (reused from AgentCD codex.rs + full rollout token stats) */
/* -------------------------------------------------------------------------- */

export const CODEX_META: SourceMeta = {
  id: "codex",
  region: "global",
  name: "Codex",
  nameZh: "OpenAI Codex",
  vendor: "OpenAI",
  vendorZh: "OpenAI",
  accentColor: "#10a37f",
  supportsQuota: true,
  defaultPrecision: "exact",
  descriptionZh: "复用 AgentCD 读取规则：读取 ~/.codex/sessions 下的 rollout 日志，同时解析 5h/7d 实时额度与每轮精确 Token 消耗。",
  descriptionEn: "Reuses AgentCD's Codex rollout reader (~/.codex/sessions): extracts 5h/7d rate_limits quotas and exact per-turn tokens."
};

function formatCodexWindowName(minutes: number): string {
  if (minutes >= 290 && minutes <= 310) return "Codex · 5h";
  if (minutes >= 10_000 && minutes <= 10_160) return "Codex · 7d";
  if (minutes >= 1400 && minutes <= 1480) return "Codex · 24h";
  return `Codex · ${Math.round(minutes)}m`;
}

export function parseCodexRolloutContent(
  text: string,
  filePath: string,
  fallbackMtimeMs: number
): { records: UsageRecord[]; quotas: RawQuota[] } {
  const records: UsageRecord[] = [];
  const quotas: RawQuota[] = [];
  const lines = text.split(/\r?\n/);

  let sessionId = path.basename(filePath, ".jsonl");
  let workspaceName = "codex";
  let currentModel = "codex/gpt-5";
  let prevTotalTokens = -1;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!line || line[0] !== "{") continue;

    let obj: Record<string, any>;
    try {
      obj = JSON.parse(line);
    } catch {
      continue;
    }

    if (obj.type === "session_meta") {
      if (typeof obj.payload?.id === "string") sessionId = obj.payload.id;
      if (typeof obj.payload?.cwd === "string") workspaceName = safeWorkspaceLabel(obj.payload.cwd, workspaceName);
      continue;
    }

    if (obj.type === "turn_context" && typeof obj.payload?.model === "string") {
      currentModel = obj.payload.model;
      continue;
    }

    if (obj.type !== "event_msg" || obj.payload?.type !== "token_count") continue;

    const observedMs = parseEpochMs(obj.timestamp, fallbackMtimeMs);
    const payload = obj.payload;

    // 1) Extract AgentCD-compatible rate_limits quota windows (primary 5h / secondary 7d)
    const limits = payload.rate_limits;
    if (limits && typeof limits === "object") {
      const limitId = limits.limit_id;
      if (limitId === undefined || limitId === null || limitId === "codex") {
        for (const key of ["primary", "secondary"] as const) {
          const w = limits[key];
          if (!w || typeof w !== "object") continue;
          const usedPercent = Number(w.used_percent);
          const windowMinutes = Number(w.window_minutes);
          if (!Number.isFinite(usedPercent) || usedPercent < 0 || usedPercent > 100) continue;
          if (!Number.isFinite(windowMinutes) || windowMinutes < 0.5) continue;

          let resetsAtMs: number | null = null;
          if (Number.isFinite(Number(w.resets_at)) && Number(w.resets_at) > 0) {
            resetsAtMs = parseEpochMs(w.resets_at, 0) || null;
          } else if (Number.isFinite(Number(w.resets_in_seconds)) && Number(w.resets_in_seconds) >= 0) {
            resetsAtMs = observedMs + Math.round(Number(w.resets_in_seconds) * 1000);
          }

          quotas.push({
            model: formatCodexWindowName(windowMinutes),
            usedPercent,
            resetsAtMs,
            observedAtMs: observedMs,
            sharedModels: []
          });
        }
      }
    }

    // 2) Extract exact per-turn token usage (skip duplicate cumulative emissions where total didn't change)
    const info = payload.info;
    const totalUsage = info?.total_token_usage;
    const lastUsage = info?.last_token_usage;
    if (!lastUsage || typeof lastUsage !== "object") continue;

    const curCumTotal = Number(totalUsage?.total_tokens ?? -1);
    if (curCumTotal >= 0 && curCumTotal === prevTotalTokens) continue;
    if (curCumTotal >= 0) prevTotalTokens = curCumTotal;

    const rawInput = Math.max(0, Number(lastUsage.input_tokens ?? 0));
    const cacheReadTokens = Math.max(0, Number(lastUsage.cached_input_tokens ?? 0));
    const cacheWriteTokens = Math.max(0, Number(lastUsage.cache_write_input_tokens ?? 0));
    const outputTokens = Math.max(0, Number(lastUsage.output_tokens ?? 0));
    const thinkingTokens = Math.max(0, Number(lastUsage.reasoning_output_tokens ?? 0));
    const uncachedInput = Math.max(0, rawInput - cacheReadTokens);
    const totalTokens = Math.max(Number(lastUsage.total_tokens ?? 0), rawInput + outputTokens);
    if (totalTokens <= 0) continue;

    const { costCny, costUsd, hasPricing } = estimateCost(currentModel, {
      inputTokens: uncachedInput,
      outputTokens,
      cacheReadTokens,
      cacheWriteTokens
    });

    records.push({
      id: `codex:${sessionId}:${obj.ordinal ?? i}`,
      source: "codex",
      timestampMs: observedMs,
      sessionId,
      workspaceName,
      model: currentModel,
      provider: "openai-codex",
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

  return { records, quotas };
}

export const codexAdapter: AssistantAdapter = {
  meta: CODEX_META,
  scan(options = {}): AdapterResult {
    const codexHome = process.env.CODEX_HOME || path.join(homeDir(), ".codex");
    const roots = options.customPaths?.length
      ? options.customPaths
      : [path.join(codexHome, "sessions"), path.join(codexHome, "archived_sessions")];

    const scannedPaths: string[] = [];
    const warnings: string[] = [];
    const records: UsageRecord[] = [];
    const directQuotas: RawQuota[] = [];
    let filesScanned = 0;
    let detected = fs.existsSync(codexHome);

    for (const root of roots) {
      if (!fs.existsSync(root)) continue;
      detected = true;
      scannedPaths.push(root);
      const files = walkFiles(root, {
        maxDepth: 6,
        filter: (_p, name) => name.startsWith("rollout-") && name.endsWith(".jsonl")
      });
      for (const file of files) {
        filesScanned++;
        try {
          const mtimeMs = fs.statSync(file).mtimeMs;
          const text = fs.readFileSync(file, "utf8");
          const parsed = parseCodexRolloutContent(text, file, mtimeMs);
          records.push(...parsed.records);
          directQuotas.push(...parsed.quotas);
        } catch (err) {
          if (warnings.length < 3) {
            warnings.push(`Failed to read ${path.basename(file)}: ${err instanceof Error ? err.message : String(err)}`);
          }
        }
      }
    }

    // Match AgentCD's codex::read exact rule: only emit windows from the single newest rate_limits snapshot.
    let newestQuotas: RawQuota[] = [];
    if (directQuotas.length > 0) {
      let maxObs = -1;
      for (const q of directQuotas) {
        if (q.observedAtMs > maxObs) maxObs = q.observedAtMs;
      }
      newestQuotas = directQuotas.filter((q) => q.observedAtMs === maxObs);
    }

    return {
      source: "codex",
      detected,
      scannedPaths,
      filesScanned,
      warnings,
      records,
      directQuotas: newestQuotas
    };
  }
};

/* -------------------------------------------------------------------------- */
/*  2. Claude Code / Desktop (reused from AgentCD claude_code.rs + projects)  */
/* -------------------------------------------------------------------------- */

export const CLAUDE_META: SourceMeta = {
  id: "claude",
  region: "global",
  name: "Claude Code / Desktop",
  nameZh: "Claude Code / Desktop",
  vendor: "Anthropic",
  vendorZh: "Anthropic",
  accentColor: "#d97757",
  supportsQuota: true,
  defaultPrecision: "exact",
  descriptionZh: "复用 AgentCD 读取规则：读取 ~/.claude.json 中的 cachedUsageUtilization（5h/7d 额度）及 ~/.claude/projects 精确 Token 日志。",
  descriptionEn: "Reuses AgentCD's Claude reader: parses ~/.claude.json cachedUsageUtilization (5h/7d quotas) and ~/.claude/projects JSONL tokens."
};

export function parseClaudeCachedQuota(jsonText: string): RawQuota[] {
  const clean = jsonText.replace(/^\uFEFF/, "");
  let cfg: Record<string, any>;
  try {
    cfg = JSON.parse(clean);
  } catch {
    return [];
  }
  const cache = cfg.cachedUsageUtilization;
  if (!cache || typeof cache !== "object") return [];
  const fetchedAtMs = Number(cache.fetchedAtMs);
  if (!Number.isFinite(fetchedAtMs) || fetchedAtMs <= 0) return [];

  // Same account check from AgentCD claude_code.rs
  const cachedAcc = typeof cache.accountUuid === "string" && cache.accountUuid ? cache.accountUuid : null;
  const currentAcc =
    typeof cfg.oauthAccount?.accountUuid === "string" && cfg.oauthAccount.accountUuid
      ? cfg.oauthAccount.accountUuid
      : null;
  if (cachedAcc && currentAcc && cachedAcc !== currentAcc) return [];

  const util = cache.utilization;
  if (!util || typeof util !== "object") return [];

  const quotas: RawQuota[] = [];
  const pushWindow = (label: string, obj: any) => {
    if (!obj || typeof obj !== "object") return;
    const used = Number(obj.utilization);
    if (!Number.isFinite(used) || used < 0 || used > 100) return;
    const resetsAtMs = obj.resets_at ? parseEpochMs(obj.resets_at, 0) || null : null;
    quotas.push({
      model: label,
      usedPercent: used,
      resetsAtMs,
      observedAtMs: Math.trunc(fetchedAtMs),
      sharedModels: []
    });
  };

  pushWindow("Claude · 5h", util.five_hour);
  pushWindow("Claude · 7d", util.seven_day);

  // Also support AgentCD claude_desktop/body.rs `limits[]` with kind === "weekly_scoped"
  const seenNames = new Set<string>();
  if (Array.isArray(util.limits)) {
    for (const limit of util.limits) {
      if (!limit || typeof limit !== "object" || limit.kind !== "weekly_scoped") continue;
      const used = Number(limit.percent);
      const name = typeof limit.scope?.model?.display_name === "string" ? limit.scope.model.display_name.trim() : "";
      if (!name || name.length > 64 || seenNames.has(name) || !Number.isFinite(used) || used < 0 || used > 100) {
        continue;
      }
      seenNames.add(name);
      quotas.push({
        model: `Claude ${name} · 7d`,
        usedPercent: used,
        resetsAtMs: limit.resets_at ? parseEpochMs(limit.resets_at, 0) || null : null,
        observedAtMs: Math.trunc(fetchedAtMs),
        sharedModels: []
      });
    }
  }

  if (!seenNames.has("Opus")) pushWindow("Claude Opus · 7d", util.seven_day_opus);
  if (!seenNames.has("Sonnet")) pushWindow("Claude Sonnet · 7d", util.seven_day_sonnet);
  return quotas;
}

export function parseClaudeProjectFile(text: string, filePath: string, fallbackMtimeMs: number): UsageRecord[] {
  const records: UsageRecord[] = [];
  const seen = new Set<string>();
  const lines = text.split(/\r?\n/);
  const defaultSession = path.basename(filePath, ".jsonl");
  const defaultWs = safeWorkspaceLabel(path.basename(path.dirname(filePath)), "claude");

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!line || line[0] !== "{" || !line.includes('"usage"')) continue;
    let obj: Record<string, any>;
    try {
      obj = JSON.parse(line);
    } catch {
      continue;
    }

    const msg = obj.message;
    const usage = msg?.usage ?? obj.usage;
    if (!usage || typeof usage !== "object") continue;

    const dedup = msg?.id ? `claude:${msg.id}` : `claude:${defaultSession}:${obj.uuid ?? i}`;
    if (seen.has(dedup)) continue;
    seen.add(dedup);

    const inputTokens = Math.max(0, Number(usage.input_tokens ?? 0));
    const cacheReadTokens = Math.max(0, Number(usage.cache_read_input_tokens ?? 0));
    const cacheWriteTokens = Math.max(0, Number(usage.cache_creation_input_tokens ?? 0));
    const outputTokens = Math.max(0, Number(usage.output_tokens ?? 0));
    const totalTokens = inputTokens + cacheReadTokens + cacheWriteTokens + outputTokens;
    if (totalTokens <= 0) continue;

    const model = typeof msg?.model === "string" && msg.model ? msg.model : "claude-sonnet";
    const timestampMs = parseEpochMs(obj.timestamp, fallbackMtimeMs);
    const { costCny, costUsd, hasPricing } = estimateCost(model, {
      inputTokens,
      outputTokens,
      cacheReadTokens,
      cacheWriteTokens
    });

    records.push({
      id: dedup,
      source: "claude",
      timestampMs,
      sessionId: typeof obj.sessionId === "string" ? obj.sessionId : defaultSession,
      workspaceName: safeWorkspaceLabel(obj.cwd, defaultWs),
      model,
      provider: "anthropic-claude",
      precision: "exact",
      inputTokens,
      outputTokens,
      cacheReadTokens,
      cacheWriteTokens,
      thinkingTokens: 0,
      totalTokens,
      costCny,
      costUsd,
      hasPricing
    });
  }

  return records;
}

export const claudeAdapter: AssistantAdapter = {
  meta: CLAUDE_META,
  scan(options = {}): AdapterResult {
    const configDir = process.env.CLAUDE_CONFIG_DIR || path.join(homeDir(), ".claude");
    const claudeJsonPath = process.env.CLAUDE_CONFIG_DIR
      ? path.join(process.env.CLAUDE_CONFIG_DIR, ".claude.json")
      : path.join(homeDir(), ".claude.json");
    const projectRoots = options.customPaths?.length ? options.customPaths : [path.join(configDir, "projects")];

    const scannedPaths: string[] = [];
    const warnings: string[] = [];
    const records: UsageRecord[] = [];
    const directQuotas: RawQuota[] = [];
    let filesScanned = 0;
    let detected = false;

    if (fs.existsSync(claudeJsonPath)) {
      detected = true;
      scannedPaths.push(claudeJsonPath);
      filesScanned++;
      try {
        directQuotas.push(...parseClaudeCachedQuota(fs.readFileSync(claudeJsonPath, "utf8")));
      } catch {
        // ignore unreadable config
      }
    }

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
          records.push(...parseClaudeProjectFile(fs.readFileSync(file, "utf8"), file, mtimeMs));
        } catch {
          // ignore
        }
      }
    }

    return {
      source: "claude",
      detected,
      scannedPaths,
      filesScanned,
      warnings,
      records,
      directQuotas
    };
  }
};

/* -------------------------------------------------------------------------- */
/*  3. Antigravity (reused from AgentCD antigravity/report.rs & summary.rs)   */
/* -------------------------------------------------------------------------- */

export const ANTIGRAVITY_META: SourceMeta = {
  id: "antigravity",
  region: "global",
  name: "Antigravity",
  nameZh: "Google Antigravity",
  vendor: "Google",
  vendorZh: "Google",
  accentColor: "#4285f4",
  supportsQuota: true,
  defaultPrecision: "exact",
  descriptionZh: "复用 AgentCD 读取规则：调用本地 agy -p /usage --output-format json（官方只读报告，不消耗额度）获取各模型组 5h/7d 剩余额度与倒计时。",
  descriptionEn: "Reuses AgentCD's Antigravity reader: runs `agy -p /usage --output-format json` (read-only, zero quota cost) for 5h/7d model-group quotas."
};

function normalizeAgyGroupName(raw: string): string {
  const s = raw.trim().toLowerCase();
  if (s === "gemini" || s === "gemini models") return "Gemini";
  if (s.includes("gemini") && s.includes("argon")) return "Gemini Argon";
  if (s === "claude/gpt" || s === "claude and gpt models" || s === "third-party models") return "Claude/GPT";
  return raw.trim().slice(0, 40);
}

function normalizeAgyWindowTag(bucket: Record<string, any>): string | null {
  const text = String(bucket.window ?? bucket.bucketId ?? bucket.id ?? bucket.displayName ?? bucket.name ?? "")
    .trim()
    .toLowerCase()
    .replace(/[_\s]+/g, "-");
  if (text.includes("week") || text.includes("7d") || text.includes("seven-day")) return "7d";
  if (text.includes("5h") || text.includes("5-hour") || text.includes("five-hour") || text.includes("session")) {
    return "5h";
  }
  return null;
}

export function parseAntigravityUsageJson(stdout: string, observedAtMs: number): RawQuota[] {
  const clean = stdout.replace(/^\uFEFF/, "").trim();
  if (!clean) return [];
  let report: Record<string, any>;
  try {
    report = JSON.parse(clean);
  } catch {
    return [];
  }
  if (report.status !== "SUCCESS" || report.command?.name !== "usage") return [];
  const groups = report.command?.data?.groups;
  if (!Array.isArray(groups)) return [];

  const quotas: RawQuota[] = [];
  for (const group of groups) {
    if (!group || typeof group !== "object") continue;
    const rawName = group.displayName ?? group.name;
    if (typeof rawName !== "string" || !rawName.trim()) continue;
    const groupLabel = normalizeAgyGroupName(rawName);
    const buckets = Array.isArray(group.buckets) ? group.buckets : [];

    for (const bucket of buckets) {
      if (!bucket || typeof bucket !== "object") continue;
      if (bucket.disabled === true) continue;
      const winTag = normalizeAgyWindowTag(bucket);
      if (!winTag) continue;

      const rem = Number(bucket.remainingFraction ?? bucket.remaining_fraction);
      if (!Number.isFinite(rem) || rem < 0 || rem > 1) continue;
      const usedPercent = Number(((1 - rem) * 100).toFixed(1));

      const rawReset = bucket.resetTime ?? bucket.reset_time;
      const resetsAtMs = rawReset ? parseEpochMs(rawReset, 0) || null : null;

      quotas.push({
        model: `${groupLabel} · ${winTag}`,
        usedPercent: Math.max(0, Math.min(100, usedPercent)),
        resetsAtMs,
        observedAtMs,
        sharedModels: []
      });
    }
  }
  return quotas;
}

function findAgyBinary(): string | null {
  const binName = process.platform === "win32" ? "agy.exe" : "agy";
  const candidates: string[] = [];
  if (process.platform === "win32") {
    candidates.push(path.join(localAppDataDir(), "agy", "bin", binName));
  }
  candidates.push(path.join(homeDir(), ".local", "bin", binName));

  const envPath = process.env.PATH || "";
  for (const dir of envPath.split(path.delimiter)) {
    if (dir) candidates.push(path.join(dir, binName));
  }

  for (const c of candidates) {
    try {
      if (fs.existsSync(c) && fs.statSync(c).isFile()) return c;
    } catch {
      // continue
    }
  }
  return null;
}

let cachedAgyResult: { ts: number; quotas: RawQuota[]; bin: string } | null = null;

export const antigravityAdapter: AssistantAdapter = {
  meta: ANTIGRAVITY_META,
  scan(options = {}): AdapterResult {
    const nowMs = options.nowMs ?? Date.now();
    const bin = findAgyBinary();
    if (!bin) {
      return {
        source: "antigravity",
        detected: false,
        scannedPaths: [],
        filesScanned: 0,
        warnings: [],
        records: [],
        directQuotas: []
      };
    }

    // Cache agy CLI invocation for 60s to keep dashboard refreshes snappy
    if (cachedAgyResult && cachedAgyResult.bin === bin && nowMs - cachedAgyResult.ts < 60_000) {
      return {
        source: "antigravity",
        detected: true,
        scannedPaths: [bin],
        filesScanned: 1,
        warnings: [],
        records: [],
        directQuotas: cachedAgyResult.quotas
      };
    }

    const warnings: string[] = [];
    let quotas: RawQuota[] = [];
    try {
      const stdout = execFileSync(bin, ["-p", "/usage", "--output-format", "json"], {
        encoding: "utf8",
        timeout: 15_000,
        windowsHide: true,
        stdio: ["ignore", "pipe", "ignore"]
      });
      quotas = parseAntigravityUsageJson(stdout, nowMs);
      cachedAgyResult = { ts: nowMs, quotas, bin };
    } catch (err) {
      warnings.push(`agy /usage failed: ${err instanceof Error ? err.message : String(err)}`);
    }

    return {
      source: "antigravity",
      detected: true,
      scannedPaths: [bin],
      filesScanned: 1,
      warnings,
      records: [],
      directQuotas: quotas
    };
  }
};
