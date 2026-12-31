<script setup lang="ts">
import { computed, ref } from "vue";
import type { DailyBucket } from "../../../src/core/types";
import { formatCost, formatTokens, type CurrencyMode, type Lang } from "../utils/format";

const props = defineProps<{
  daily: DailyBucket[];
  lang: Lang;
  currency: CurrencyMode;
}>();

const selectedDate = ref<string | null>(null);

const maxTokens = computed(() => {
  let max = 1;
  for (const d of props.daily) {
    if (d.totalTokens > max) max = d.totalTokens;
  }
  return max;
});

function heatColor(tokens: number): string {
  if (tokens <= 0) return "var(--heat-0)";
  const ratio = tokens / maxTokens.value;
  if (ratio < 0.25) return "var(--heat-1)";
  if (ratio < 0.5) return "var(--heat-2)";
  if (ratio < 0.78) return "var(--heat-3)";
  return "var(--heat-4)";
}

const activeDay = computed(() => {
  if (selectedDate.value) {
    const found = props.daily.find((d) => d.date === selectedDate.value);
    if (found) return found;
  }
  // Default to the most recent day with activity, or the last day
  for (let i = props.daily.length - 1; i >= 0; i--) {
    if (props.daily[i].totalTokens > 0) return props.daily[i];
  }
  return props.daily[props.daily.length - 1] ?? null;
});

// Show up to last 30 bars cleanly in the stacked bar chart
const barDays = computed(() => props.daily.slice(-30));
</script>

<template>
  <section class="card heatmap-wrap">
    <div class="section-head">
      <div>
        <h2>{{ lang === "zh" ? "每日消耗热力图与构成趋势" : "Daily Activity Heatmap & Token Composition" }}</h2>
        <div class="section-head__meta">
          {{ lang === "zh" ? "点击任意日期查看当天明细" : "Click any day to inspect breakdown" }}
        </div>
      </div>

      <div class="legend-row">
        <span class="legend-item">
          <span class="legend-swatch" style="background: var(--tok-input)" />
          {{ lang === "zh" ? "输入" : "Input" }}
        </span>
        <span class="legend-item">
          <span class="legend-swatch" style="background: var(--tok-cache)" />
          {{ lang === "zh" ? "缓存命中" : "Cache Read" }}
        </span>
        <span class="legend-item">
          <span class="legend-swatch" style="background: var(--tok-output)" />
          {{ lang === "zh" ? "输出" : "Output" }}
        </span>
        <span class="legend-item">
          <span class="legend-swatch" style="background: var(--tok-think)" />
          {{ lang === "zh" ? "思考" : "Thinking" }}
        </span>
      </div>
    </div>

    <!-- Calendar heatmap strip -->
    <div class="heatmap-grid">
      <button
        v-for="d in daily"
        :key="d.date"
        type="button"
        class="heat-cell"
        :class="{ selected: activeDay?.date === d.date }"
        :style="{ background: heatColor(d.totalTokens) }"
        :title="`${d.date}: ${formatTokens(d.totalTokens)} tokens (${d.calls} calls)`"
        @click="selectedDate = d.date"
      />
    </div>

    <!-- Stacked SVG bar chart -->
    <div style="width: 100%; overflow-x: auto">
      <svg
        :viewBox="`0 0 ${Math.max(360, barDays.length * 26)} 136`"
        style="width: 100%; height: 136px; display: block"
      >
        <g v-for="(d, idx) in barDays" :key="d.date" @click="selectedDate = d.date" style="cursor: pointer">
          <rect
            :x="idx * 26 + 4"
            y="8"
            width="18"
            height="104"
            rx="4"
            :fill="activeDay?.date === d.date ? 'var(--accent-soft)' : 'transparent'"
          />
          <template v-if="d.totalTokens > 0">
            <!-- Cache read -->
            <rect
              :x="idx * 26 + 6"
              :y="110 - (d.totalTokens / maxTokens) * 98"
              width="14"
              :height="Math.max(2, (d.cacheReadTokens / maxTokens) * 98)"
              rx="2"
              fill="var(--tok-cache)"
            />
            <!-- Uncached input -->
            <rect
              :x="idx * 26 + 6"
              :y="110 - ((d.inputTokens + d.outputTokens) / maxTokens) * 98"
              width="14"
              :height="Math.max(1, (d.inputTokens / maxTokens) * 98)"
              fill="var(--tok-input)"
            />
            <!-- Output -->
            <rect
              :x="idx * 26 + 6"
              :y="110 - (d.outputTokens / maxTokens) * 98"
              width="14"
              :height="Math.max(2, (d.outputTokens / maxTokens) * 98)"
              rx="2"
              fill="var(--tok-output)"
            />
          </template>
          <text
            v-if="idx % 5 === 0 || idx === barDays.length - 1"
            :x="idx * 26 + 13"
            y="128"
            text-anchor="middle"
            font-size="9"
            fill="var(--muted)"
          >
            {{ d.date.slice(5) }}
          </text>
        </g>
      </svg>
    </div>

    <!-- Selected day inspector strip -->
    <div
      v-if="activeDay"
      style="
        display: flex;
        align-items: center;
        justify-content: space-between;
        flex-wrap: wrap;
        gap: 10px;
        padding: 10px 14px;
        background: var(--bg-subtle);
        border-radius: 10px;
        font-size: 12px;
      "
    >
      <div>
        <strong class="mono">{{ activeDay.date }}</strong>
        <span style="color: var(--muted); margin-left: 10px" class="num">
          {{ activeDay.calls }} {{ lang === "zh" ? "次调用" : "calls" }}
        </span>
      </div>
      <div style="display: flex; gap: 14px; flex-wrap: wrap" class="num">
        <span>{{ lang === "zh" ? "总计" : "Total" }} <strong>{{ formatTokens(activeDay.totalTokens) }}</strong></span>
        <span>{{ lang === "zh" ? "输入" : "In" }} {{ formatTokens(activeDay.inputTokens) }}</span>
        <span>{{ lang === "zh" ? "缓存" : "Cache" }} {{ formatTokens(activeDay.cacheReadTokens) }}</span>
        <span>{{ lang === "zh" ? "输出" : "Out" }} {{ formatTokens(activeDay.outputTokens) }}</span>
        <span v-if="activeDay.thinkingTokens > 0">
          {{ lang === "zh" ? "思考" : "Think" }} {{ formatTokens(activeDay.thinkingTokens) }}
        </span>
        <span v-if="currency !== 'hidden'">
          {{ formatCost(activeDay.costCny, activeDay.costUsd, currency) }}
        </span>
      </div>
    </div>
  </section>
</template>
