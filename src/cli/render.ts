import { formatCny, formatCountdown, formatTokens } from "../core/format.js";
import type { DashboardSnapshot, QuotaWindow, SourceSnapshot } from "../core/types.js";

const C = {
  reset: "\x1b[0m",
  bold: "\x1b[1m",
  dim: "\x1b[2m",
  cyan: "\x1b[36m",
  indigo: "\x1b[38;5;105m",
  green: "\x1b[32m",
  yellow: "\x1b[33m",
  red: "\x1b[31m",
  gray: "\x1b[90m",
  white: "\x1b[97m"
};

function renderBar(remainingPercent: number, width = 18): string {
  const clamped = Math.max(0, Math.min(100, remainingPercent));
  const filled = Math.round((clamped / 100) * width);
  const color = clamped <= 15 ? C.red : clamped <= 35 ? C.yellow : C.green;
  return `${color}${"█".repeat(filled)}${C.gray}${"░".repeat(width - filled)}${C.reset}`;
}

function renderQuotaLine(q: QuotaWindow, nowMs: number): string {
  const bar = renderBar(q.remainingPercent, 16);
  const pctColor = q.remainingPercent <= 15 ? C.red : q.remainingPercent <= 35 ? C.yellow : C.green;
  const resetStr = q.isExpired
    ? `${C.green}已重置${C.reset}`
    : `${C.dim}${formatCountdown(q.resetsAtMs, nowMs, "zh")}后重置${C.reset}`;
  return `     ${C.dim}额度${C.reset} ${q.model.padEnd(16)} ${bar} ${pctColor}${q.remainingPercent.toFixed(0).padStart(3)}% 剩余${C.reset}  (${resetStr})`;
}

function renderSource(s: SourceSnapshot, nowMs: number): string[] {
  const lines: string[] = [];
  const badge =
    s.precision === "exact"
      ? `${C.green}[精确]${C.reset}`
      : s.precision === "estimated"
        ? `${C.yellow}[估算]${C.reset}`
        : `${C.cyan}[混合]${C.reset}`;

  const regionTag = s.meta.region === "global" ? `${C.dim}[海外]${C.reset}` : `${C.cyan}[国内]${C.reset}`;
  const hasData = s.calls > 0 || s.quotas.length > 0;
  const status = hasData
    ? `${C.bold}${C.white}${s.meta.nameZh}${C.reset} ${regionTag} ${badge}`
    : `${C.gray}${s.meta.nameZh} (已检测到目录，暂无用量记录)${C.reset}`;

  lines.push(`  ● ${status}`);
  if (s.calls > 0) {
    const cacheStr =
      s.tokens.cacheReadTokens > 0
        ? `  ${C.dim}缓存命中${C.reset} ${C.cyan}${s.cacheHitRate.toFixed(1)}%${C.reset} (${formatTokens(s.tokens.cacheReadTokens)})`
        : "";
    const thinkStr =
      s.tokens.thinkingTokens > 0
        ? `  ${C.dim}思考${C.reset} ${formatTokens(s.tokens.thinkingTokens)}`
        : "";
    lines.push(
      `     ${C.dim}累计${C.reset} ${C.bold}${formatTokens(s.tokens.totalTokens)}${C.reset} tok  ` +
        `${C.dim}今日${C.reset} ${formatTokens(s.todayTokens.totalTokens)}  ` +
        `${C.dim}调用${C.reset} ${s.calls}次  ` +
        `${C.dim}估算价值${C.reset} ${formatCny(s.costCny)}` +
        cacheStr +
        thinkStr
    );
  }
  if (s.quotas.length > 0) {
    for (const q of s.quotas.slice(0, 4)) {
      lines.push(renderQuotaLine(q, nowMs));
    }
  }
  return lines;
}

export function renderTerminalReport(snapshot: DashboardSnapshot): string {
  const out: string[] = [];
  const { totals } = snapshot;

  out.push("");
  out.push(
    `  ${C.bold}${C.indigo}AgentCD-CN${C.reset} ${C.dim}· 海内外 AI 助手全生态额度与 Token 监控面板  (${new Date(snapshot.generatedAtMs).toLocaleString("zh-CN")})${C.reset}`
  );
  out.push(`  ${C.gray}${"─".repeat(78)}${C.reset}`);

  out.push(
    `  ${C.dim}总消耗${C.reset} ${C.bold}${C.white}${formatTokens(totals.tokens.totalTokens)}${C.reset}   ` +
      `${C.dim}今日${C.reset} ${C.bold}${C.cyan}${formatTokens(totals.todayTokens.totalTokens)}${C.reset}   ` +
      `${C.dim}总缓存命中${C.reset} ${C.bold}${C.green}${totals.cacheHitRate.toFixed(1)}%${C.reset}   ` +
      `${C.dim}预估 API 等值${C.reset} ${C.bold}${formatCny(totals.costCny)}${C.reset}   ` +
      `${C.dim}活跃助手${C.reset} ${totals.activeSources}/${totals.detectedSources}`
  );
  out.push(`  ${C.gray}${"─".repeat(78)}${C.reset}`);

  const activeOrDetected = snapshot.sources.filter((s) => s.detected || s.calls > 0);
  if (activeOrDetected.length === 0) {
    out.push(`  ${C.yellow}未在默认路径检测到 DeepSeek Harness / WorkBuddy / CodeBuddy / DoubaoWork 等日志。${C.reset}`);
    out.push(`  ${C.dim}可在 ~/.agentcd-cn/config.json 中自定义日志目录。${C.reset}`);
  } else {
    for (const s of activeOrDetected) {
      out.push(...renderSource(s, snapshot.generatedAtMs));
    }
  }

  if (snapshot.models.length > 0) {
    out.push("");
    out.push(`  ${C.bold}Top 模型消耗${C.reset}`);
    out.push(
      `  ${C.gray}${"模型".padEnd(26)} ${"助手".padEnd(18)} ${"调用".padStart(7)} ${"总 Token".padStart(11)} ${"缓存率".padStart(8)} ${"估算价值".padStart(10)}${C.reset}`
    );
    for (const m of snapshot.models.slice(0, 8)) {
      const name = m.model.length > 24 ? `${m.model.slice(0, 23)}…` : m.model;
      out.push(
        `  ${name.padEnd(26)} ${m.source.padEnd(18)} ${String(m.calls).padStart(7)} ${formatTokens(m.totalTokens).padStart(11)} ${(m.cacheHitRate.toFixed(1) + "%").padStart(8)} ${formatCny(m.costCny).padStart(10)}`
      );
    }
  }

  out.push("");
  out.push(
    `  ${C.dim}提示：运行 ${C.reset}${C.cyan}agentcd-cn --web${C.reset}${C.dim} 打开可视化看板与「分享战绩 PNG」；100% 本地只读，零数据上传。${C.reset}`
  );
  out.push("");
  return out.join("\n");
}
