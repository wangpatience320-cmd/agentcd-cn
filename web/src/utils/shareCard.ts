import type { BattleReport } from "../../../src/core/types";
import { formatCost, formatTokens, type CurrencyMode, type Lang } from "./format";

export interface ShareCardOptions {
  report: BattleReport;
  lang: Lang;
  currency: CurrencyMode;
  dark: boolean;
}

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

export function renderShareCardDataUrl(options: ShareCardOptions): string {
  const { report, lang, currency, dark } = options;
  const W = 1080;
  const H = 1320;
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d")!;

  const fontUI = `-apple-system, "PingFang SC", "Segoe UI", "Microsoft YaHei UI", sans-serif`;

  // Background gradient
  const bg = ctx.createLinearGradient(0, 0, W, H);
  if (dark) {
    bg.addColorStop(0, "#141522");
    bg.addColorStop(0.55, "#1a1c2e");
    bg.addColorStop(1, "#12131c");
  } else {
    bg.addColorStop(0, "#f5f6ff");
    bg.addColorStop(0.6, "#ffffff");
    bg.addColorStop(1, "#eef1ff");
  }
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  // Decorative radial glow
  const glow = ctx.createRadialGradient(W * 0.82, 160, 20, W * 0.82, 160, 440);
  glow.addColorStop(0, dark ? "rgba(110, 124, 255, 0.28)" : "rgba(79, 91, 213, 0.16)");
  glow.addColorStop(1, "rgba(79, 91, 213, 0)");
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, W, H);

  const textMain = dark ? "#f5f6fa" : "#18181b";
  const textMuted = dark ? "#a1a5bd" : "#626470";
  const cardBg = dark ? "rgba(255,255,255,0.055)" : "rgba(255,255,255,0.88)";
  const cardBorder = dark ? "rgba(255,255,255,0.1)" : "rgba(79,91,213,0.14)";
  const accent = dark ? "#8b95ff" : "#4f5bd5";

  // Header brand + range pill
  const pad = 72;
  ctx.fillStyle = accent;
  roundRect(ctx, pad, 64, 46, 46, 13);
  ctx.fill();
  ctx.strokeStyle = "#ffffff";
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(pad + 23, 87, 12, -Math.PI / 2, Math.PI * 1.15);
  ctx.stroke();

  ctx.fillStyle = textMain;
  ctx.font = `600 30px ${fontUI}`;
  ctx.fillText("AgentCD-CN", pad + 62, 97);

  const rangeMap: Record<string, [string, string]> = {
    day: ["今日战绩", "Daily Report"],
    week: ["近 7 天战绩", "Weekly Report"],
    month: ["近 30 天战绩", "Monthly Report"],
    all: ["生涯总战绩", "All-Time Report"]
  };
  const rangeLabel = lang === "zh" ? rangeMap[report.range][0] : rangeMap[report.range][1];

  ctx.font = `500 22px ${fontUI}`;
  const pillW = ctx.measureText(rangeLabel).width + 40;
  ctx.fillStyle = dark ? "rgba(139,149,255,0.18)" : "rgba(79,91,213,0.12)";
  roundRect(ctx, W - pad - pillW, 66, pillW, 42, 21);
  ctx.fill();
  ctx.fillStyle = accent;
  ctx.fillText(rangeLabel, W - pad - pillW + 20, 95);

  // Title & subtitle
  ctx.fillStyle = textMain;
  ctx.font = `700 54px ${fontUI}`;
  ctx.fillText(lang === "zh" ? report.titleZh : report.titleEn, pad, 196);

  ctx.fillStyle = textMuted;
  ctx.font = `400 25px ${fontUI}`;
  ctx.fillText(lang === "zh" ? report.subtitleZh : report.subtitleEn, pad, 240);

  ctx.font = `400 20px ${fontUI}`;
  ctx.fillText(`${report.periodStart} ~ ${report.periodEnd}`, pad, 276);

  // Hero Total Tokens Card
  const heroY = 314;
  ctx.fillStyle = cardBg;
  ctx.strokeStyle = cardBorder;
  ctx.lineWidth = 1.5;
  roundRect(ctx, pad, heroY, W - pad * 2, 236, 26);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = textMuted;
  ctx.font = `500 23px ${fontUI}`;
  ctx.fillText(lang === "zh" ? "总计消耗 Token" : "Total Tokens Consumed", pad + 36, heroY + 52);

  ctx.fillStyle = textMain;
  ctx.font = `700 84px ${fontUI}`;
  ctx.fillText(formatTokens(report.tokens.totalTokens), pad + 36, heroY + 148);

  const subMetrics = [
    `${lang === "zh" ? "输入" : "In"} ${formatTokens(report.tokens.inputTokens)}`,
    `${lang === "zh" ? "缓存命中" : "Cache"} ${formatTokens(report.tokens.cacheReadTokens)}`,
    `${lang === "zh" ? "输出" : "Out"} ${formatTokens(report.tokens.outputTokens)}`,
    report.tokens.thinkingTokens > 0
      ? `${lang === "zh" ? "思考" : "Think"} ${formatTokens(report.tokens.thinkingTokens)}`
      : null
  ].filter(Boolean);
  ctx.fillStyle = textMuted;
  ctx.font = `500 22px ${fontUI}`;
  ctx.fillText(subMetrics.join("   ·   "), pad + 36, heroY + 198);

  // 4 KPI mini cards
  const gridY = 576;
  const gap = 20;
  const boxW = (W - pad * 2 - gap * 3) / 4;
  const kpis = [
    {
      label: lang === "zh" ? "调用次数" : "LLM Calls",
      value: report.calls.toLocaleString("en-US")
    },
    {
      label: lang === "zh" ? "缓存命中率" : "Cache Hit",
      value: `${report.cacheHitRate.toFixed(1)}%`
    },
    {
      label: lang === "zh" ? "活跃天数" : "Active Days",
      value: `${report.activeDays}${lang === "zh" ? "天" : "d"}`
    },
    currency === "hidden"
      ? {
          label: lang === "zh" ? "最长连击" : "Best Streak",
          value: `${report.streakDays}${lang === "zh" ? "天" : "d"}`
        }
      : {
          label: lang === "zh" ? "预估 API 等值" : "Est. API Value",
          value: formatCost(report.costCny, report.costUsd, currency)
        }
  ];

  kpis.forEach((item, idx) => {
    const x = pad + idx * (boxW + gap);
    ctx.fillStyle = cardBg;
    ctx.strokeStyle = cardBorder;
    roundRect(ctx, x, gridY, boxW, 132, 20);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = textMuted;
    ctx.font = `500 20px ${fontUI}`;
    ctx.fillText(item.label, x + 22, gridY + 42);

    ctx.fillStyle = textMain;
    ctx.font = `700 36px ${fontUI}`;
    ctx.fillText(item.value, x + 22, gridY + 98);
  });

  // Source breakdown bar
  const srcY = 740;
  ctx.fillStyle = cardBg;
  ctx.strokeStyle = cardBorder;
  roundRect(ctx, pad, srcY, W - pad * 2, 168, 22);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = textMain;
  ctx.font = `600 24px ${fontUI}`;
  ctx.fillText(lang === "zh" ? "国产 AI 助手分布" : "Assistant Breakdown", pad + 32, srcY + 46);

  const barX = pad + 32;
  const barY = srcY + 72;
  const barW = W - pad * 2 - 64;
  const barH = 22;
  ctx.fillStyle = dark ? "rgba(255,255,255,0.08)" : "rgba(0,0,0,0.08)";
  roundRect(ctx, barX, barY, barW, barH, 11);
  ctx.fill();

  const totalTok = Math.max(1, report.tokens.totalTokens);
  let cursorX = barX;
  ctx.save();
  roundRect(ctx, barX, barY, barW, barH, 11);
  ctx.clip();
  for (const s of report.sourceBreakdown) {
    const segW = Math.max(6, (s.totalTokens / totalTok) * barW);
    ctx.fillStyle = s.color;
    ctx.fillRect(cursorX, barY, segW, barH);
    cursorX += segW;
  }
  ctx.restore();

  // Legend
  let legX = barX;
  const legY = srcY + 132;
  ctx.font = `500 20px ${fontUI}`;
  for (const s of report.sourceBreakdown.slice(0, 4)) {
    const pct = ((s.totalTokens / totalTok) * 100).toFixed(0);
    const label = `${lang === "zh" ? s.nameZh.split(" ")[0] : s.nameEn} ${pct}%`;
    ctx.fillStyle = s.color;
    ctx.beginPath();
    ctx.arc(legX + 7, legY - 7, 7, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = textMuted;
    ctx.fillText(label, legX + 22, legY);
    legX += ctx.measureText(label).width + 46;
  }

  // Top Models section
  const modY = 936;
  ctx.fillStyle = cardBg;
  ctx.strokeStyle = cardBorder;
  roundRect(ctx, pad, modY, W - pad * 2, 266, 22);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = textMain;
  ctx.font = `600 24px ${fontUI}`;
  ctx.fillText(lang === "zh" ? "主力模型 TOP 4" : "Top Models", pad + 32, modY + 46);

  report.topModels.slice(0, 4).forEach((m, idx) => {
    const rowY = modY + 92 + idx * 46;
    ctx.fillStyle = textMain;
    ctx.font = `500 22px ${fontUI}`;
    const name = m.model.length > 28 ? `${m.model.slice(0, 27)}…` : m.model;
    ctx.fillText(`${idx + 1}. ${name}`, pad + 32, rowY);

    ctx.fillStyle = textMuted;
    ctx.font = `500 21px ${fontUI}`;
    const rightTxt = `${formatTokens(m.totalTokens)} (${m.sharePercent}%)`;
    const rw = ctx.measureText(rightTxt).width;
    ctx.fillText(rightTxt, W - pad - 32 - rw, rowY);
  });

  // Footer watermark
  ctx.fillStyle = textMuted;
  ctx.font = `400 20px ${fontUI}`;
  ctx.fillText(
    lang === "zh"
      ? "由 AgentCD-CN 本地离线生成 · 不读取任何账号凭据"
      : "Generated locally by AgentCD-CN · 100% offline & privacy-first",
    pad,
    H - 46
  );

  return canvas.toDataURL("image/png");
}
