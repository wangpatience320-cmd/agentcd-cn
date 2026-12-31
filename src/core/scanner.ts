import fs from "node:fs";
import path from "node:path";
import { antigravityAdapter, claudeAdapter, codexAdapter } from "./adapters/agentcd-global.js";
import { deepseekHarnessAdapter } from "./adapters/deepseek-harness.js";
import {
  customJsonlAdapter,
  kimiCliAdapter,
  qwenCodeAdapter,
  traeAdapter
} from "./adapters/domestic-extras.js";
import { doubaoworkAdapter } from "./adapters/doubaowork.js";
import { codebuddyAdapter, workbuddyAdapter } from "./adapters/tencent-buddy.js";
import { buildBattleReport, buildDashboardSnapshot } from "./analytics.js";
import { homeDir } from "./fsutil.js";
import type {
  AdapterResult,
  AssistantAdapter,
  BattleReport,
  CustomSourceConfig,
  DashboardSnapshot,
  ReportRange,
  SourceId,
  SourceMeta
} from "./types.js";

export const ALL_ADAPTERS: AssistantAdapter[] = [
  // Original AgentCD global assistants
  codexAdapter,
  claudeAdapter,
  antigravityAdapter,
  // Domestic Chinese AI assistants
  deepseekHarnessAdapter,
  workbuddyAdapter,
  codebuddyAdapter,
  doubaoworkAdapter,
  qwenCodeAdapter,
  kimiCliAdapter,
  traeAdapter,
  customJsonlAdapter
];

export function getConfigPath(): string {
  return path.join(homeDir(), ".agentcd-cn", "config.json");
}

export function loadUserConfig(): CustomSourceConfig {
  const cfgPath = getConfigPath();
  if (!fs.existsSync(cfgPath)) return {};
  try {
    const raw = fs.readFileSync(cfgPath, "utf8");
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

export interface ScanCacheEntry {
  scannedAtMs: number;
  results: Array<{ meta: SourceMeta; result: AdapterResult }>;
}

export class UsageScanner {
  private cache: ScanCacheEntry | null = null;
  private ttlMs: number;

  constructor(ttlMs = 10_000) {
    this.ttlMs = ttlMs;
  }

  public scanAll(options: { force?: boolean; sources?: SourceId[]; nowMs?: number } = {}): ScanCacheEntry {
    const nowMs = options.nowMs ?? Date.now();
    if (!options.force && this.cache && nowMs - this.cache.scannedAtMs < this.ttlMs) {
      if (!options.sources?.length) return this.cache;
      return {
        scannedAtMs: this.cache.scannedAtMs,
        results: this.cache.results.filter((r) => options.sources!.includes(r.meta.id))
      };
    }

    const config = loadUserConfig();
    const results: Array<{ meta: SourceMeta; result: AdapterResult }> = [];

    for (const adapter of ALL_ADAPTERS) {
      const customPaths =
        adapter.meta.id === "custom"
          ? config.customJsonlDirs
          : config.paths?.[adapter.meta.id];
      const result = adapter.scan({ customPaths, nowMs });
      results.push({ meta: adapter.meta, result });
    }

    this.cache = { scannedAtMs: nowMs, results };

    if (options.sources?.length) {
      return {
        scannedAtMs: nowMs,
        results: results.filter((r) => options.sources!.includes(r.meta.id))
      };
    }
    return this.cache;
  }

  public getDashboard(options: {
    force?: boolean;
    rangeDays?: number;
    sources?: SourceId[];
    nowMs?: number;
  } = {}): DashboardSnapshot {
    const { results } = this.scanAll(options);
    return buildDashboardSnapshot(results, {
      rangeDays: options.rangeDays,
      nowMs: options.nowMs
    });
  }

  public getBattleReport(options: {
    range: ReportRange;
    sourceFilter?: SourceId | "all";
    force?: boolean;
    nowMs?: number;
  }): BattleReport {
    const { results } = this.scanAll({ force: options.force, nowMs: options.nowMs });
    return buildBattleReport(results, {
      range: options.range,
      sourceFilter: options.sourceFilter,
      nowMs: options.nowMs
    });
  }
}
