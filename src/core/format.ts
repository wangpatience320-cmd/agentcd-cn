export function formatTokens(n: number): string {
  if (!Number.isFinite(n) || n <= 0) return "0";
  if (n >= 1_000_000_000) return `${(n / 1_000_000_000).toFixed(2)}B`;
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 10_000) return `${(n / 1_000).toFixed(1)}K`;
  return Math.round(n).toLocaleString("en-US");
}

export function formatCny(n: number): string {
  if (!Number.isFinite(n) || n <= 0) return "¥0.00";
  if (n < 0.01) return "<¥0.01";
  return `¥${n.toFixed(2)}`;
}

export function formatUsd(n: number): string {
  if (!Number.isFinite(n) || n <= 0) return "$0.00";
  if (n < 0.01) return "<$0.01";
  return `$${n.toFixed(2)}`;
}

export function formatCountdown(resetsAtMs: number | null, nowMs = Date.now(), lang: "zh" | "en" = "zh"): string {
  if (!resetsAtMs) return lang === "zh" ? "未知" : "Unknown";
  const diff = resetsAtMs - nowMs;
  if (diff <= 0) return lang === "zh" ? "已重置" : "Reset";
  const totalMin = Math.floor(diff / 60_000);
  const days = Math.floor(totalMin / 1440);
  const hours = Math.floor((totalMin % 1440) / 60);
  const mins = totalMin % 60;
  if (lang === "zh") {
    if (days > 0) return `${days}天 ${hours}小时`;
    if (hours > 0) return `${hours}小时 ${mins}分`;
    return `${Math.max(1, mins)}分钟`;
  }
  if (days > 0) return `${days}d ${hours}h`;
  if (hours > 0) return `${hours}h ${mins}m`;
  return `${Math.max(1, mins)}m`;
}
