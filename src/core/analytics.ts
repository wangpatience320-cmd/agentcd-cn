import os from "node:os";
import { toLocalDateString } from "./fsutil.js";
import type {
  AdapterResult,
  BattleReport,
  DailyBucket,
  DashboardSnapshot,
  DataPrecision,
  ModelStat,
  QuotaWindow,
  ReportRange,
  SessionSummary,
  SourceId,
  SourceMeta,
  SourceSnapshot,
  TokenMetrics,
  UsageRecord
} from "./types.js";

function emptyTokens(): TokenMetrics {
  return {
    inputTokens: 0,
    outputTokens: 0,
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
    thinkingTokens: 0,
    totalTokens: 0
  };
}

function addTokens(target: TokenMetrics, rec: UsageRecord) {
  target.inputTokens += rec.inputTokens;
  target.outputTokens += rec.outputTokens;
  target.cacheReadTokens += rec.cacheReadTokens;
  target.cacheWriteTokens += rec.cacheWriteTokens;
  target.thinkingTokens += rec.thinkingTokens;
  target.totalTokens += rec.totalTokens;
}

export function calcCacheHitRate(tokens: Pick<TokenMetrics, "inputTokens" | "cacheReadTokens">): number {
  const denom = tokens.inputTokens + tokens.cacheReadTokens;
  if (denom <= 0) return 0;
  return Number(((tokens.cacheReadTokens / denom) * 100).toFixed(1));
}

function combinePrecision(records: UsageRecord[], fallback: DataPrecision): DataPrecision {
  if (records.length === 0) return fallback;
  let hasExact = false;
  let hasEst = false;
  for (const r of records) {
    if (r.precision === "exact") hasExact = true;
    else hasEst = true;
    if (hasExact && hasEst) return "mixed";
  }
  return hasExact ? "exact" : "estimated";
}

function extractLatestQuotas(
  records: UsageRecord[],
  directQuotas: Array<Omit<QuotaWindow, "remainingPercent" | "isExpired">> | undefined,
  nowMs: number
): QuotaWindow[] {
  const byModel = new Map<string, NonNullable<UsageRecord["quota"]>>();
  const push = (q: NonNullable<UsageRecord["quota"]>) => {
    const prev = byModel.get(q.model);
    if (!prev || q.observedAtMs >= prev.observedAtMs) {
      byModel.set(q.model, q);
    }
  };
  for (const rec of records) {
    if (rec.quota) push(rec.quota);
  }
  if (directQuotas) {
    for (const q of directQuotas) push(q);
  }

  return [...byModel.values()]
    .map((q) => {
      const isExpired = q.resetsAtMs !== null && nowMs >= q.resetsAtMs;
      const effectiveUsed = isExpired ? 0 : q.usedPercent;
      return {
        ...q,
        usedPercent: effectiveUsed,
        remainingPercent: Number(Math.max(0, Math.min(100, 100 - effectiveUsed)).toFixed(1)),
        isExpired
      };
    })
    .sort((a, b) => {
      if (a.isExpired !== b.isExpired) return a.isExpired ? 1 : -1;
      if (a.usedPercent !== b.usedPercent) return b.usedPercent - a.usedPercent;
      return a.model.localeCompare(b.model);
    });
}

export function buildDashboardSnapshot(
  results: Array<{ meta: SourceMeta; result: AdapterResult }>,
  options: { rangeDays?: number; nowMs?: number } = {}
): DashboardSnapshot {
  const nowMs = options.nowMs ?? Date.now();
  const rangeDays = Math.max(1, Math.min(365, options.rangeDays ?? 30));
  const todayStr = toLocalDateString(nowMs);
  const cutoffMs = nowMs - (rangeDays - 1) * 86_400_000;
  const cutoffDateStr = toLocalDateString(cutoffMs);

  const allRecords: UsageRecord[] = [];
  const sources: SourceSnapshot[] = [];

  for (const { meta, result } of results) {
    const recs = result.records;
    allRecords.push(...recs);

    const tokens = emptyTokens();
    const todayTokens = emptyTokens();
    let calls = 0;
    let todayCalls = 0;
    let credit = 0;
    let originalCredit = 0;
    let costCny = 0;
    let costUsd = 0;
    let todayCostCny = 0;
    let lastActivityMs: number | null = null;
    const modelCounts = new Map<string, number>();

    for (const r of recs) {
      calls++;
      addTokens(tokens, r);
      credit += r.credit ?? 0;
      originalCredit += r.originalCredit ?? 0;
      costCny += r.costCny;
      costUsd += r.costUsd;
      if (lastActivityMs === null || r.timestampMs > lastActivityMs) {
        lastActivityMs = r.timestampMs;
      }
      modelCounts.set(r.model, (modelCounts.get(r.model) ?? 0) + r.totalTokens);

      if (toLocalDateString(r.timestampMs) === todayStr) {
        todayCalls++;
        addTokens(todayTokens, r);
        todayCostCny += r.costCny;
      }
    }

    const topModels = [...modelCounts.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
      .map(([m]) => m);

    const quotas = extractLatestQuotas(recs, result.directQuotas, nowMs);
    if (lastActivityMs === null && quotas.length > 0) {
      lastActivityMs = Math.max(...quotas.map((q) => q.observedAtMs));
    }

    sources.push({
      meta,
      detected: result.detected,
      scannedPaths: result.scannedPaths,
      filesScanned: result.filesScanned,
      warnings: result.warnings,
      precision: combinePrecision(recs, meta.defaultPrecision),
      lastActivityMs,
      calls,
      todayCalls,
      tokens,
      todayTokens,
      cacheHitRate: calcCacheHitRate(tokens),
      credit: Number(credit.toFixed(2)),
      originalCredit: Number(originalCredit.toFixed(2)),
      costCny: Number(costCny.toFixed(2)),
      costUsd: Number(costUsd.toFixed(2)),
      todayCostCny: Number(todayCostCny.toFixed(2)),
      quotas,
      topModels
    });
  }

  // Sort sources: active (calls or live quotas) first, then detected, then undetected
  sources.sort((a, b) => {
    const aActive = a.calls > 0 || a.quotas.length > 0;
    const bActive = b.calls > 0 || b.quotas.length > 0;
    if (aActive !== bActive) return aActive ? -1 : 1;
    if (a.tokens.totalTokens !== b.tokens.totalTokens) return b.tokens.totalTokens - a.tokens.totalTokens;
    if (a.quotas.length !== b.quotas.length) return b.quotas.length - a.quotas.length;
    if (a.detected !== b.detected) return a.detected ? -1 : 1;
    return a.meta.name.localeCompare(b.meta.name);
  });

  // Build daily buckets for the requested rangeDays
  const dailyMap = new Map<string, DailyBucket>();
  for (let i = rangeDays - 1; i >= 0; i--) {
    const dStr = toLocalDateString(nowMs - i * 86_400_000);
    dailyMap.set(dStr, {
      date: dStr,
      calls: 0,
      inputTokens: 0,
      outputTokens: 0,
      cacheReadTokens: 0,
      cacheWriteTokens: 0,
      thinkingTokens: 0,
      totalTokens: 0,
      credit: 0,
      originalCredit: 0,
      costCny: 0,
      costUsd: 0,
      bySource: {}
    });
  }

  const totalsTokens = emptyTokens();
  const totalsTodayTokens = emptyTokens();
  let totalCalls = 0;
  let todayCalls = 0;
  let totalCredit = 0;
  let totalOrigCredit = 0;
  let totalCostCny = 0;
  let totalCostUsd = 0;
  let todayCostCny = 0;
  let todayCostUsd = 0;

  const modelMap = new Map<string, ModelStat & { exactCount: number; estCount: number }>();
  const sessionMap = new Map<
    string,
    SessionSummary & { modelTokens: Map<string, number>; exactCount: number; estCount: number }
  >();

  for (const r of allRecords) {
    totalCalls++;
    addTokens(totalsTokens, r);
    totalCredit += r.credit ?? 0;
    totalOrigCredit += r.originalCredit ?? 0;
    totalCostCny += r.costCny;
    totalCostUsd += r.costUsd;

    const dStr = toLocalDateString(r.timestampMs);
    if (dStr === todayStr) {
      todayCalls++;
      addTokens(totalsTodayTokens, r);
      todayCostCny += r.costCny;
      todayCostUsd += r.costUsd;
    }

    if (dStr >= cutoffDateStr) {
      const bucket = dailyMap.get(dStr);
      if (bucket) {
        bucket.calls++;
        bucket.inputTokens += r.inputTokens;
        bucket.outputTokens += r.outputTokens;
        bucket.cacheReadTokens += r.cacheReadTokens;
        bucket.cacheWriteTokens += r.cacheWriteTokens;
        bucket.thinkingTokens += r.thinkingTokens;
        bucket.totalTokens += r.totalTokens;
        bucket.credit += r.credit ?? 0;
        bucket.originalCredit += r.originalCredit ?? 0;
        bucket.costCny += r.costCny;
        bucket.costUsd += r.costUsd;
        bucket.bySource[r.source] = (bucket.bySource[r.source] ?? 0) + r.totalTokens;
      }
    }

    // Model aggregation
    const mKey = `${r.source}::${r.model}`;
    let mEntry = modelMap.get(mKey);
    if (!mEntry) {
      mEntry = {
        model: r.model,
        source: r.source,
        calls: 0,
        inputTokens: 0,
        outputTokens: 0,
        cacheReadTokens: 0,
        cacheWriteTokens: 0,
        thinkingTokens: 0,
        totalTokens: 0,
        cacheHitRate: 0,
        thinkingRatio: 0,
        credit: 0,
        originalCredit: 0,
        costCny: 0,
        costUsd: 0,
        hasPricing: r.hasPricing,
        precision: r.precision,
        exactCount: 0,
        estCount: 0
      };
      modelMap.set(mKey, mEntry);
    }
    mEntry.calls++;
    mEntry.inputTokens += r.inputTokens;
    mEntry.outputTokens += r.outputTokens;
    mEntry.cacheReadTokens += r.cacheReadTokens;
    mEntry.cacheWriteTokens += r.cacheWriteTokens;
    mEntry.thinkingTokens += r.thinkingTokens;
    mEntry.totalTokens += r.totalTokens;
    mEntry.credit += r.credit ?? 0;
    mEntry.originalCredit += r.originalCredit ?? 0;
    mEntry.costCny += r.costCny;
    mEntry.costUsd += r.costUsd;
    mEntry.hasPricing = mEntry.hasPricing || r.hasPricing;
    if (r.precision === "exact") mEntry.exactCount++;
    else mEntry.estCount++;

    // Session aggregation
    const sKey = `${r.source}::${r.sessionId}`;
    let sEntry = sessionMap.get(sKey);
    if (!sEntry) {
      sEntry = {
        sessionId: r.sessionId,
        source: r.source,
        workspaceName: r.workspaceName,
        primaryModel: r.model,
        startedAtMs: r.timestampMs,
        lastActivityMs: r.timestampMs,
        calls: 0,
        totalTokens: 0,
        inputTokens: 0,
        outputTokens: 0,
        cacheReadTokens: 0,
        thinkingTokens: 0,
        cacheHitRate: 0,
        costCny: 0,
        precision: r.precision,
        modelTokens: new Map(),
        exactCount: 0,
        estCount: 0
      };
      sessionMap.set(sKey, sEntry);
    }
    sEntry.calls++;
    sEntry.totalTokens += r.totalTokens;
    sEntry.inputTokens += r.inputTokens;
    sEntry.outputTokens += r.outputTokens;
    sEntry.cacheReadTokens += r.cacheReadTokens;
    sEntry.thinkingTokens += r.thinkingTokens;
    sEntry.costCny += r.costCny;
    if (r.timestampMs < sEntry.startedAtMs) sEntry.startedAtMs = r.timestampMs;
    if (r.timestampMs > sEntry.lastActivityMs) sEntry.lastActivityMs = r.timestampMs;
    sEntry.modelTokens.set(r.model, (sEntry.modelTokens.get(r.model) ?? 0) + r.totalTokens);
    if (r.precision === "exact") sEntry.exactCount++;
    else sEntry.estCount++;
  }

  const models: ModelStat[] = [...modelMap.values()]
    .map(({ exactCount, estCount, ...m }) => ({
      ...m,
      cacheHitRate: calcCacheHitRate(m),
      thinkingRatio: m.outputTokens > 0 ? Number(((m.thinkingTokens / m.outputTokens) * 100).toFixed(1)) : 0,
      credit: Number(m.credit.toFixed(2)),
      originalCredit: Number(m.originalCredit.toFixed(2)),
      costCny: Number(m.costCny.toFixed(2)),
      costUsd: Number(m.costUsd.toFixed(2)),
      precision: (exactCount > 0 && estCount > 0 ? "mixed" : exactCount > 0 ? "exact" : "estimated") as DataPrecision
    }))
    .sort((a, b) => b.totalTokens - a.totalTokens);

  const topSessions: SessionSummary[] = [...sessionMap.values()]
    .map(({ modelTokens, exactCount, estCount, ...s }) => {
      let primaryModel = s.primaryModel;
      let maxTok = -1;
      for (const [m, tok] of modelTokens) {
        if (tok > maxTok) {
          maxTok = tok;
          primaryModel = m;
        }
      }
      return {
        ...s,
        primaryModel,
        cacheHitRate: calcCacheHitRate(s),
        costCny: Number(s.costCny.toFixed(2)),
        precision: (exactCount > 0 && estCount > 0 ? "mixed" : exactCount > 0 ? "exact" : "estimated") as DataPrecision
      };
    })
    .sort((a, b) => b.totalTokens - a.totalTokens)
    .slice(0, 30);

  const daily = [...dailyMap.values()].map((d) => ({
    ...d,
    credit: Number(d.credit.toFixed(2)),
    originalCredit: Number(d.originalCredit.toFixed(2)),
    costCny: Number(d.costCny.toFixed(2)),
    costUsd: Number(d.costUsd.toFixed(2))
  }));

  return {
    generatedAtMs: nowMs,
    rangeDays,
    hostname: os.hostname(),
    platform: process.platform,
    totals: {
      calls: totalCalls,
      todayCalls,
      activeSources: sources.filter((s) => s.calls > 0 || s.quotas.length > 0).length,
      detectedSources: sources.filter((s) => s.detected).length,
      tokens: totalsTokens,
      todayTokens: totalsTodayTokens,
      cacheHitRate: calcCacheHitRate(totalsTokens),
      credit: Number(totalCredit.toFixed(2)),
      originalCredit: Number(totalOrigCredit.toFixed(2)),
      costCny: Number(totalCostCny.toFixed(2)),
      costUsd: Number(totalCostUsd.toFixed(2)),
      todayCostCny: Number(todayCostCny.toFixed(2)),
      todayCostUsd: Number(todayCostUsd.toFixed(2))
    },
    sources,
    daily,
    models,
    topSessions
  };
}

function pickReportTitle(totalTokens: number, cacheHitRate: number, activeSources: number): {
  titleZh: string;
  titleEn: string;
  subtitleZh: string;
  subtitleEn: string;
} {
  if (totalTokens >= 100_000_000) {
    return {
      titleZh: "亿级算力指挥官",
      titleEn: "100M+ Token Commander",
      subtitleZh: cacheHitRate >= 80 ? "缓存命中拉满，把国产模型跑出工业级吞吐" : "火力全开，人机协同进入工业化阶段",
      subtitleEn: "Industrial-scale throughput across your local AI stack"
    };
  }
  if (cacheHitRate >= 85 && totalTokens >= 5_000_000) {
    return {
      titleZh: "前缀缓存炼金师",
      titleEn: "Prefix Cache Alchemist",
      subtitleZh: `高达 ${cacheHitRate.toFixed(1)}% 的缓存命中率，精打细算每一枚 Token`,
      subtitleEn: `${cacheHitRate.toFixed(1)}% cache hit efficiency across sessions`
    };
  }
  if (activeSources >= 3) {
    return {
      titleZh: "多端智能体调度官",
      titleEn: "Multi-Agent Orchestrator",
      subtitleZh: `同时驾驭 ${activeSources} 款国产 AI 助手，各取所长`,
      subtitleEn: `Orchestrating ${activeSources} domestic AI assistants seamlessly`
    };
  }
  if (totalTokens >= 10_000_000) {
    return {
      titleZh: "高能代码吟游者",
      titleEn: "High-Voltage Builder",
      subtitleZh: "千万级 Token 持续输出，灵感不掉线",
      subtitleEn: "10M+ tokens shipped in local workflows"
    };
  }
  if (totalTokens >= 1_000_000) {
    return {
      titleZh: "效率加速先锋",
      titleEn: "Velocity Pioneer",
      subtitleZh: "百万级上下文协作，工作流全面提速",
      subtitleEn: "Million-token collaboration powering daily work"
    };
  }
  return {
    titleZh: "轻量探索者",
    titleEn: "Focused Explorer",
    subtitleZh: "精准提问，步步为营",
    subtitleEn: "Crisp prompts, steady progress"
  };
}

export function buildBattleReport(
  results: Array<{ meta: SourceMeta; result: AdapterResult }>,
  options: { range: ReportRange; sourceFilter?: SourceId | "all"; nowMs?: number }
): BattleReport {
  const nowMs = options.nowMs ?? Date.now();
  const sourceFilter = options.sourceFilter ?? "all";
  const todayStr = toLocalDateString(nowMs);
  const metaById = new Map<SourceId, SourceMeta>(results.map((r) => [r.meta.id, r.meta]));

  let startStr = "1970-01-01";
  if (options.range === "day") startStr = todayStr;
  else if (options.range === "week") startStr = toLocalDateString(nowMs - 6 * 86_400_000);
  else if (options.range === "month") startStr = toLocalDateString(nowMs - 29 * 86_400_000);

  const filtered: UsageRecord[] = [];
  for (const { result } of results) {
    if (sourceFilter !== "all" && result.source !== sourceFilter) continue;
    for (const r of result.records) {
      const d = toLocalDateString(r.timestampMs);
      if (d >= startStr && d <= todayStr) {
        filtered.push(r);
      }
    }
  }

  const tokens = emptyTokens();
  let costCny = 0;
  let costUsd = 0;
  let credit = 0;
  let originalCredit = 0;
  const byDay = new Map<string, number>();
  const bySource = new Map<SourceId, { totalTokens: number; calls: number }>();
  const byModel = new Map<string, { model: string; source: SourceId; totalTokens: number; calls: number }>();

  let minDate = todayStr;
  let maxDate = todayStr;

  for (const r of filtered) {
    addTokens(tokens, r);
    costCny += r.costCny;
    costUsd += r.costUsd;
    credit += r.credit ?? 0;
    originalCredit += r.originalCredit ?? 0;

    const d = toLocalDateString(r.timestampMs);
    if (d < minDate) minDate = d;
    if (d > maxDate) maxDate = d;
    byDay.set(d, (byDay.get(d) ?? 0) + r.totalTokens);

    const sCur = bySource.get(r.source) ?? { totalTokens: 0, calls: 0 };
    sCur.totalTokens += r.totalTokens;
    sCur.calls++;
    bySource.set(r.source, sCur);

    const mKey = `${r.source}::${r.model}`;
    const mCur = byModel.get(mKey) ?? { model: r.model, source: r.source, totalTokens: 0, calls: 0 };
    mCur.totalTokens += r.totalTokens;
    mCur.calls++;
    byModel.set(mKey, mCur);
  }

  // Compute longest consecutive streak within filtered active days
  const sortedDays = [...byDay.keys()].sort();
  let streakDays = 0;
  let curStreak = 0;
  let prevDayMs: number | null = null;
  for (const d of sortedDays) {
    const ms = Date.parse(`${d}T00:00:00Z`);
    if (prevDayMs !== null && ms - prevDayMs === 86_400_000) {
      curStreak++;
    } else {
      curStreak = 1;
    }
    if (curStreak > streakDays) streakDays = curStreak;
    prevDayMs = ms;
  }

  let peakDay: { date: string; totalTokens: number } | null = null;
  for (const [date, totalTokens] of byDay) {
    if (!peakDay || totalTokens > peakDay.totalTokens) {
      peakDay = { date, totalTokens };
    }
  }

  const sourceBreakdown = [...bySource.entries()]
    .map(([id, s]) => {
      const m = metaById.get(id)!;
      return {
        id,
        nameZh: m.nameZh,
        nameEn: m.name,
        totalTokens: s.totalTokens,
        calls: s.calls,
        color: m.accentColor
      };
    })
    .sort((a, b) => b.totalTokens - a.totalTokens);

  const topSourceRaw = sourceBreakdown[0] ?? null;
  const topSource = topSourceRaw
    ? {
        id: topSourceRaw.id,
        nameZh: topSourceRaw.nameZh,
        nameEn: topSourceRaw.nameEn,
        sharePercent:
          tokens.totalTokens > 0 ? Number(((topSourceRaw.totalTokens / tokens.totalTokens) * 100).toFixed(1)) : 0
      }
    : null;

  const topModels = [...byModel.values()]
    .sort((a, b) => b.totalTokens - a.totalTokens)
    .slice(0, 5)
    .map((m) => ({
      ...m,
      sharePercent: tokens.totalTokens > 0 ? Number(((m.totalTokens / tokens.totalTokens) * 100).toFixed(1)) : 0
    }));

  const cacheHitRate = calcCacheHitRate(tokens);
  const titleInfo = pickReportTitle(tokens.totalTokens, cacheHitRate, sourceBreakdown.length);

  return {
    range: options.range,
    sourceFilter,
    generatedAtMs: nowMs,
    periodStart: options.range === "all" ? (filtered.length ? minDate : todayStr) : startStr,
    periodEnd: todayStr,
    ...titleInfo,
    calls: filtered.length,
    activeDays: byDay.size,
    streakDays,
    tokens,
    cacheHitRate,
    costCny: Number(costCny.toFixed(2)),
    costUsd: Number(costUsd.toFixed(2)),
    credit: Number(credit.toFixed(2)),
    originalCredit: Number(originalCredit.toFixed(2)),
    precision: combinePrecision(filtered, "exact"),
    topSource,
    topModels,
    peakDay,
    sourceBreakdown
  };
}
