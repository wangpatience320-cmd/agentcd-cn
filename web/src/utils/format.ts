export type Lang = "zh" | "en";
export type CurrencyMode = "cny" | "usd" | "hidden";

export function formatTokens(n: number): string {
  if (!Number.isFinite(n) || n <= 0) return "0";
  if (n >= 1_000_000_000) return `${(n / 1_000_000_000).toFixed(2)}B`;
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 10_000) return `${(n / 1_000).toFixed(1)}K`;
  return Math.round(n).toLocaleString("en-US");
}

export function formatCost(costCny: number, costUsd: number, mode: CurrencyMode): string {
  if (mode === "hidden") return "—";
  if (mode === "usd") {
    if (!Number.isFinite(costUsd) || costUsd <= 0) return "$0.00";
    return costUsd < 0.01 ? "<$0.01" : `$${costUsd.toFixed(2)}`;
  }
  if (!Number.isFinite(costCny) || costCny <= 0) return "¥0.00";
  return costCny < 0.01 ? "<¥0.01" : `¥${costCny.toFixed(2)}`;
}

export function formatCountdown(resetsAtMs: number | null, nowMs: number, lang: Lang): string {
  if (!resetsAtMs) return lang === "zh" ? "重置时间未知" : "Reset unknown";
  const diff = resetsAtMs - nowMs;
  if (diff <= 0) return lang === "zh" ? "周期已重置" : "Window reset";
  const totalMin = Math.floor(diff / 60_000);
  const days = Math.floor(totalMin / 1440);
  const hours = Math.floor((totalMin % 1440) / 60);
  const mins = totalMin % 60;
  if (lang === "zh") {
    if (days > 0) return `${days}天 ${hours}小时后重置`;
    if (hours > 0) return `${hours}小时 ${mins}分后重置`;
    return `${Math.max(1, mins)}分钟后重置`;
  }
  if (days > 0) return `resets in ${days}d ${hours}h`;
  if (hours > 0) return `resets in ${hours}h ${mins}m`;
  return `resets in ${Math.max(1, mins)}m`;
}

export function formatRelativeTime(tsMs: number | null, nowMs: number, lang: Lang): string {
  if (!tsMs) return lang === "zh" ? "无记录" : "No activity";
  const diffSec = Math.max(0, Math.floor((nowMs - tsMs) / 1000));
  if (diffSec < 60) return lang === "zh" ? "刚刚" : "just now";
  const min = Math.floor(diffSec / 60);
  if (min < 60) return lang === "zh" ? `${min} 分钟前` : `${min}m ago`;
  const hrs = Math.floor(min / 60);
  if (hrs < 24) return lang === "zh" ? `${hrs} 小时前` : `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  return lang === "zh" ? `${days} 天前` : `${days}d ago`;
}
