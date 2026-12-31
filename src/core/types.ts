export type SourceId =
  | "codex"
  | "claude"
  | "antigravity"
  | "deepseek-harness"
  | "workbuddy"
  | "codebuddy"
  | "doubaowork"
  | "qwen-code"
  | "kimi-cli"
  | "trae"
  | "custom";

export type SourceRegion = "domestic" | "global";

export type DataPrecision = "exact" | "estimated" | "mixed";

export interface TokenMetrics {
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  thinkingTokens: number;
  totalTokens: number;
}

export interface QuotaWindow {
  /** Model or pool identifier reported by the assistant */
  model: string;
  /** Used percentage 0..100 */
  usedPercent: number;
  /** Remaining percentage 0..100 */
  remainingPercent: number;
  /** Epoch milliseconds when this quota window resets, if known */
  resetsAtMs: number | null;
  /** Epoch milliseconds when this quota snapshot was observed */
  observedAtMs: number;
  /** Other models sharing the same quota pool */
  sharedModels: string[];
  /** True when current time has already passed resetsAtMs */
  isExpired: boolean;
}

export interface UsageRecord {
  id: string;
  source: SourceId;
  timestampMs: number;
  sessionId: string;
  workspaceName: string;
  model: string;
  provider?: string;
  precision: "exact" | "estimated";
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  thinkingTokens: number;
  totalTokens: number;
  /** Platform-reported credit deduction, if any */
  credit?: number;
  /** Platform-reported original credit before free-tier/discount */
  originalCredit?: number;
  /** Tool call count in this turn (especially useful for agent trajectories) */
  toolCalls?: number;
  /** Estimated API equivalent cost in CNY (¥) */
  costCny: number;
  /** Estimated API equivalent cost in USD ($) */
  costUsd: number;
  /** True when a known pricing entry matched this model */
  hasPricing: boolean;
  /** Optional quota snapshot attached to this event */
  quota?: Omit<QuotaWindow, "remainingPercent" | "isExpired">;
}

export interface DailyBucket {
  date: string; // YYYY-MM-DD in local time
  calls: number;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  thinkingTokens: number;
  totalTokens: number;
  credit: number;
  originalCredit: number;
  costCny: number;
  costUsd: number;
  bySource: Partial<Record<SourceId, number>>;
}

export interface ModelStat {
  model: string;
  source: SourceId;
  calls: number;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  thinkingTokens: number;
  totalTokens: number;
  cacheHitRate: number; // 0..100
  thinkingRatio: number; // 0..100
  credit: number;
  originalCredit: number;
  costCny: number;
  costUsd: number;
  hasPricing: boolean;
  precision: DataPrecision;
}

export interface SessionSummary {
  sessionId: string;
  source: SourceId;
  workspaceName: string;
  primaryModel: string;
  startedAtMs: number;
  lastActivityMs: number;
  calls: number;
  totalTokens: number;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  thinkingTokens: number;
  cacheHitRate: number;
  costCny: number;
  precision: DataPrecision;
}

export interface SourceMeta {
  id: SourceId;
  region: SourceRegion;
  name: string;
  nameZh: string;
  vendor: string;
  vendorZh: string;
  accentColor: string;
  supportsQuota: boolean;
  defaultPrecision: DataPrecision;
  descriptionZh: string;
  descriptionEn: string;
}

export interface SourceSnapshot {
  meta: SourceMeta;
  detected: boolean;
  scannedPaths: string[];
  filesScanned: number;
  warnings: string[];
  precision: DataPrecision;
  lastActivityMs: number | null;
  calls: number;
  todayCalls: number;
  tokens: TokenMetrics;
  todayTokens: TokenMetrics;
  cacheHitRate: number; // 0..100
  credit: number;
  originalCredit: number;
  costCny: number;
  costUsd: number;
  todayCostCny: number;
  quotas: QuotaWindow[];
  topModels: string[];
}

export interface DashboardSnapshot {
  generatedAtMs: number;
  rangeDays: number;
  hostname: string;
  platform: string;
  totals: {
    calls: number;
    todayCalls: number;
    activeSources: number;
    detectedSources: number;
    tokens: TokenMetrics;
    todayTokens: TokenMetrics;
    cacheHitRate: number;
    credit: number;
    originalCredit: number;
    costCny: number;
    costUsd: number;
    todayCostCny: number;
    todayCostUsd: number;
  };
  sources: SourceSnapshot[];
  daily: DailyBucket[];
  models: ModelStat[];
  topSessions: SessionSummary[];
}

export type ReportRange = "day" | "week" | "month" | "all";

export interface BattleReport {
  range: ReportRange;
  sourceFilter: SourceId | "all";
  generatedAtMs: number;
  periodStart: string;
  periodEnd: string;
  titleZh: string;
  titleEn: string;
  subtitleZh: string;
  subtitleEn: string;
  calls: number;
  activeDays: number;
  streakDays: number;
  tokens: TokenMetrics;
  cacheHitRate: number;
  costCny: number;
  costUsd: number;
  credit: number;
  originalCredit: number;
  precision: DataPrecision;
  topSource: { id: SourceId; nameZh: string; nameEn: string; sharePercent: number } | null;
  topModels: Array<{ model: string; source: SourceId; totalTokens: number; calls: number; sharePercent: number }>;
  peakDay: { date: string; totalTokens: number } | null;
  sourceBreakdown: Array<{ id: SourceId; nameZh: string; nameEn: string; totalTokens: number; calls: number; color: string }>;
}

export interface CustomSourceConfig {
  enabled?: boolean;
  paths?: Partial<Record<SourceId, string[]>>;
  customJsonlDirs?: string[];
  exchangeRateCnyPerUsd?: number;
}

export interface AdapterResult {
  source: SourceId;
  detected: boolean;
  scannedPaths: string[];
  filesScanned: number;
  warnings: string[];
  records: UsageRecord[];
  /** Direct quota windows reported by quota-only sources (e.g. Antigravity agy /usage, Claude .claude.json) */
  directQuotas?: Array<Omit<QuotaWindow, "remainingPercent" | "isExpired">>;
}

export interface AssistantAdapter {
  readonly meta: SourceMeta;
  scan(options?: { customPaths?: string[]; nowMs?: number }): AdapterResult;
}
