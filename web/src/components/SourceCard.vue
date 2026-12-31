<script setup lang="ts">
import { computed } from "vue";
import type { SourceSnapshot } from "../../../src/core/types";
import {
  formatCost,
  formatCountdown,
  formatRelativeTime,
  formatTokens,
  type CurrencyMode,
  type Lang
} from "../utils/format";

const props = defineProps<{
  source: SourceSnapshot;
  nowMs: number;
  lang: Lang;
  currency: CurrencyMode;
}>();

const precisionLabel = computed(() => {
  if (props.source.precision === "exact") return props.lang === "zh" ? "精确日志" : "Exact";
  if (props.source.precision === "estimated") return props.lang === "zh" ? "轨迹估算" : "Estimated";
  return props.lang === "zh" ? "混合" : "Mixed";
});

function quotaColor(remaining: number): string {
  if (remaining <= 15) return "var(--danger)";
  if (remaining <= 35) return "var(--warning)";
  return "var(--accent)";
}

const inputShare = computed(() => {
  const t = props.source.tokens.totalTokens || 1;
  return Math.max(0, (props.source.tokens.inputTokens / t) * 100);
});

const cacheShare = computed(() => {
  const t = props.source.tokens.totalTokens || 1;
  return Math.max(0, (props.source.tokens.cacheReadTokens / t) * 100);
});

const outputShare = computed(() => {
  const t = props.source.tokens.totalTokens || 1;
  return Math.max(0, (props.source.tokens.outputTokens / t) * 100);
});
</script>

<template>
  <article class="card source-card" :class="{ 'source-card--dim': !source.detected && source.calls === 0 && source.quotas.length === 0 }">
    <div class="source-card__top">
      <div class="source-card__id">
        <span class="source-dot" :style="{ background: source.meta.accentColor }" />
        <div>
          <div class="source-card__name">
            {{ lang === "zh" ? source.meta.nameZh : source.meta.name }}
          </div>
          <div class="source-card__vendor">
            {{ source.meta.region === "global" ? (lang === "zh" ? "海外 · " : "Global · ") : (lang === "zh" ? "国内 · " : "CN · ") }}{{ lang === "zh" ? source.meta.vendorZh : source.meta.vendor }} ·
            {{ formatRelativeTime(source.lastActivityMs, nowMs, lang) }}
          </div>
        </div>
      </div>

      <span
        class="pill"
        :class="
          source.calls === 0 && source.quotas.length === 0
            ? ''
            : source.precision === 'exact'
              ? 'pill--exact'
              : 'pill--estimated'
        "
      >
        {{
          source.calls === 0 && source.quotas.length === 0
            ? source.detected
              ? lang === "zh"
                ? "暂无用量"
                : "No logs"
              : lang === "zh"
                ? "未检测到"
                : "Not found"
            : source.calls === 0 && source.quotas.length > 0
              ? lang === "zh"
                ? "实时额度"
                : "Live Quota"
              : precisionLabel
        }}
      </span>
    </div>

    <!-- Live Quota Windows (AgentCD signature view for Codex / Claude / Antigravity / WorkBuddy / CodeBuddy) -->
    <div v-if="source.quotas.length > 0" class="quota-list">
      <div v-for="q in source.quotas.slice(0, 4)" :key="q.model" class="quota-row">
        <div class="quota-row__head">
          <span class="quota-row__model mono">{{ q.model }}</span>
          <span class="quota-row__right">
            <span class="num" :style="{ color: quotaColor(q.remainingPercent), fontWeight: 600 }">
              {{ q.remainingPercent.toFixed(0) }}% {{ lang === "zh" ? "剩余" : "left" }}
            </span>
            <span style="color: var(--muted); font-size: 11px">
              {{ formatCountdown(q.resetsAtMs, nowMs, lang) }}
            </span>
          </span>
        </div>
        <div class="quota-bar">
          <div
            class="quota-bar__fill"
            :style="{ width: `${q.remainingPercent}%`, background: quotaColor(q.remainingPercent) }"
          />
        </div>
      </div>
    </div>

    <template v-if="source.calls > 0">
      <div class="metric-row">
        <div>
          <div class="metric-mini__label">{{ lang === "zh" ? "累计 Token" : "Total Tokens" }}</div>
          <div class="metric-mini__val num">{{ formatTokens(source.tokens.totalTokens) }}</div>
        </div>
        <div>
          <div class="metric-mini__label">{{ lang === "zh" ? "今日消耗" : "Today" }}</div>
          <div class="metric-mini__val num">{{ formatTokens(source.todayTokens.totalTokens) }}</div>
        </div>
        <div>
          <div class="metric-mini__label">
            {{ currency === "hidden" ? (lang === "zh" ? "调用次数" : "Calls") : (lang === "zh" ? "预估等值" : "Est. Value") }}
          </div>
          <div class="metric-mini__val num">
            {{
              currency === "hidden"
                ? source.calls.toLocaleString("en-US")
                : formatCost(source.costCny, source.costUsd, currency)
            }}
          </div>
        </div>
      </div>

      <div class="cache-bar">
        <div class="cache-bar__head">
          <span>
            {{ lang === "zh" ? "缓存命中率" : "Cache Hit" }}:
            <strong class="num" style="color: var(--text)">{{ source.cacheHitRate.toFixed(1) }}%</strong>
          </span>
          <span class="num">
            {{ source.calls }} {{ lang === "zh" ? "次调用" : "calls" }}
            <template v-if="source.tokens.thinkingTokens > 0">
              · {{ lang === "zh" ? "思考" : "Think" }} {{ formatTokens(source.tokens.thinkingTokens) }}
            </template>
          </span>
        </div>
        <div class="stack-track" :title="`${lang === 'zh' ? '输入/缓存/输出比例' : 'Input/Cache/Output share'}`">
          <div :style="{ width: `${inputShare}%`, background: 'var(--tok-input)' }" />
          <div :style="{ width: `${cacheShare}%`, background: 'var(--tok-cache)' }" />
          <div :style="{ width: `${outputShare}%`, background: 'var(--tok-output)' }" />
        </div>
      </div>
    </template>

    <div v-else style="font-size: 12px; color: var(--muted)">
      {{ lang === "zh" ? source.meta.descriptionZh : source.meta.descriptionEn }}
    </div>
  </article>
</template>
