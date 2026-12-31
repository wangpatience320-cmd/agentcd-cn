<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";
import type { DashboardSnapshot } from "../../src/core/types";
import HeatmapChart from "./components/HeatmapChart.vue";
import ShareDialog from "./components/ShareDialog.vue";
import SourceCard from "./components/SourceCard.vue";
import {
  formatCost,
  formatRelativeTime,
  formatTokens,
  type CurrencyMode,
  type Lang
} from "./utils/format";

type Tab = "overview" | "models" | "sources";
type ThemeMode = "system" | "light" | "dark";
type RegionFilter = "all" | "domestic" | "global";

const snapshot = ref<DashboardSnapshot | null>(null);
const loading = ref(true);
const refreshing = ref(false);
const error = ref<string | null>(null);

const tab = ref<Tab>("overview");
const regionFilter = ref<RegionFilter>("all");
const rangeDays = ref<number>(30);
const lang = ref<Lang>("zh");
const currency = ref<CurrencyMode>("cny");
const theme = ref<ThemeMode>("system");
const showShare = ref(false);
const nowMs = ref(Date.now());
const sseConnected = ref(false);

let clockTimer: number | null = null;
let eventSource: EventSource | null = null;

const isDark = computed(() => {
  if (theme.value === "dark") return true;
  if (theme.value === "light") return false;
  return window.matchMedia?.("(prefers-color-scheme: dark)").matches ?? false;
});

const visibleSources = computed(() => {
  if (!snapshot.value) return [];
  return snapshot.value.sources.filter((x) => {
    const activeOrDetected = x.detected || x.calls > 0 || x.quotas.length > 0;
    if (!activeOrDetected) return false;
    if (regionFilter.value === "all") return true;
    return x.meta.region === regionFilter.value;
  });
});

watch(theme, (val) => {
  if (val === "system") document.documentElement.removeAttribute("data-theme");
  else document.documentElement.setAttribute("data-theme", val);
});

async function fetchSnapshot(force = false) {
  if (force) refreshing.value = true;
  try {
    const res = await fetch(`/api/snapshot?days=${rangeDays.value}${force ? "&force=1" : ""}`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    snapshot.value = (await res.json()) as DashboardSnapshot;
    error.value = null;
  } catch (err) {
    error.value = err instanceof Error ? err.message : String(err);
  } finally {
    loading.value = false;
    refreshing.value = false;
  }
}

function cycleTheme() {
  theme.value = theme.value === "system" ? "dark" : theme.value === "dark" ? "light" : "system";
}

function cycleCurrency() {
  currency.value = currency.value === "cny" ? "usd" : currency.value === "usd" ? "hidden" : "cny";
}

watch(rangeDays, () => void fetchSnapshot(false));

onMounted(() => {
  void fetchSnapshot(false);
  clockTimer = window.setInterval(() => {
    nowMs.value = Date.now();
  }, 15_000);

  try {
    eventSource = new EventSource("/api/events");
    eventSource.addEventListener("ready", () => {
      sseConnected.value = true;
    });
    eventSource.addEventListener("update", () => {
      void fetchSnapshot(false);
    });
    eventSource.addEventListener("pulse", () => {
      void fetchSnapshot(false);
    });
    eventSource.onerror = () => {
      sseConnected.value = false;
    };
  } catch {
    // fallback if SSE unavailable
  }
});

onBeforeUnmount(() => {
  if (clockTimer) window.clearInterval(clockTimer);
  eventSource?.close();
});
</script>

<template>
  <div class="shell">
    <header class="topbar">
      <div class="brand">
        <div class="brand__logo">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none">
            <circle
              cx="12"
              cy="12"
              r="8"
              stroke="currentColor"
              stroke-width="2.6"
              stroke-dasharray="36 14"
              stroke-linecap="round"
            />
            <circle cx="12" cy="12" r="2.5" fill="currentColor" />
          </svg>
        </div>
        <div>
          <div class="brand__title">AgentCD-CN</div>
          <div class="brand__sub">
            <span v-if="sseConnected" class="live-dot" />
            {{
              lang === "zh"
                ? "海内外 AI 助手全生态额度与 Token 监控"
                : "Global & Domestic AI Quota & Token Monitor"
            }}
          </div>
        </div>
      </div>

      <div class="topbar__actions">
        <div class="segmented">
          <button :class="{ active: tab === 'overview' }" @click="tab = 'overview'">
            {{ lang === "zh" ? "概览" : "Overview" }}
          </button>
          <button :class="{ active: tab === 'models' }" @click="tab = 'models'">
            {{ lang === "zh" ? "模型与会话" : "Models" }}
          </button>
          <button :class="{ active: tab === 'sources' }" @click="tab = 'sources'">
            {{ lang === "zh" ? "数据源与隐私" : "Sources" }}
          </button>
        </div>

        <div class="segmented">
          <button v-for="d in [7, 14, 30, 90]" :key="d" :class="{ active: rangeDays === d }" @click="rangeDays = d">
            {{ d }}{{ lang === "zh" ? "天" : "d" }}
          </button>
        </div>

        <button class="btn" @click="cycleCurrency">
          {{ currency === "cny" ? "¥ CNY" : currency === "usd" ? "$ USD" : lang === "zh" ? "费用已隐藏" : "Cost Off" }}
        </button>

        <button class="btn" @click="lang = lang === 'zh' ? 'en' : 'zh'">
          {{ lang === "zh" ? "EN" : "中文" }}
        </button>

        <button class="btn" @click="cycleTheme">
          {{ theme === "system" ? "Auto" : theme === "dark" ? "Dark" : "Light" }}
        </button>

        <button class="btn" :disabled="refreshing" @click="fetchSnapshot(true)">
          {{ refreshing ? (lang === "zh" ? "扫描中..." : "Scanning...") : (lang === "zh" ? "刷新" : "Refresh") }}
        </button>

        <button class="btn btn--primary" :disabled="!snapshot" @click="showShare = true">
          {{ lang === "zh" ? "分享战绩" : "Share Card" }}
        </button>
      </div>
    </header>

    <main class="container">
      <div v-if="loading" class="card" style="text-align: center; padding: 48px; color: var(--muted)">
        {{ lang === "zh" ? "正在扫描本机国产 AI 助手本地日志..." : "Scanning local AI assistant logs..." }}
      </div>

      <div v-else-if="error" class="card" style="color: var(--danger)">
        {{ lang === "zh" ? "连接本地服务失败：" : "Failed to load local API: " }}{{ error }}
      </div>

      <template v-else-if="snapshot">
        <!-- Hero KPI Strip -->
        <section class="kpi-grid">
          <div class="kpi-card">
            <div class="kpi-card__label">
              <span>{{ lang === "zh" ? "累计总 Token" : "All-Time Tokens" }}</span>
            </div>
            <div class="kpi-card__value num">{{ formatTokens(snapshot.totals.tokens.totalTokens) }}</div>
            <div class="kpi-card__sub num">
              {{ lang === "zh" ? "输入" : "In" }} {{ formatTokens(snapshot.totals.tokens.inputTokens) }} ·
              {{ lang === "zh" ? "输出" : "Out" }} {{ formatTokens(snapshot.totals.tokens.outputTokens) }}
            </div>
          </div>

          <div class="kpi-card">
            <div class="kpi-card__label">
              <span>{{ lang === "zh" ? "今日消耗" : "Today's Tokens" }}</span>
            </div>
            <div class="kpi-card__value num" style="color: var(--accent)">
              {{ formatTokens(snapshot.totals.todayTokens.totalTokens) }}
            </div>
            <div class="kpi-card__sub num">
              {{ snapshot.totals.todayCalls }} {{ lang === "zh" ? "次调用" : "calls" }}
            </div>
          </div>

          <div class="kpi-card">
            <div class="kpi-card__label">
              <span>{{ lang === "zh" ? "总前缀缓存命中" : "Prefix Cache Hit" }}</span>
            </div>
            <div class="kpi-card__value num" style="color: var(--success)">
              {{ snapshot.totals.cacheHitRate.toFixed(1) }}%
            </div>
            <div class="kpi-card__sub num">
              {{ formatTokens(snapshot.totals.tokens.cacheReadTokens) }} {{ lang === "zh" ? "缓存读取" : "cached" }}
            </div>
          </div>

          <div class="kpi-card">
            <div class="kpi-card__label">
              <span>{{ lang === "zh" ? "深度思考 Token" : "Thinking Tokens" }}</span>
            </div>
            <div class="kpi-card__value num">{{ formatTokens(snapshot.totals.tokens.thinkingTokens) }}</div>
            <div class="kpi-card__sub num">
              {{ snapshot.totals.calls.toLocaleString("en-US") }} {{ lang === "zh" ? "总调用" : "total calls" }}
            </div>
          </div>

          <div class="kpi-card">
            <div class="kpi-card__label">
              <span>{{ lang === "zh" ? "预估 API 等值" : "Est. API Value" }}</span>
            </div>
            <div class="kpi-card__value num">
              {{ formatCost(snapshot.totals.costCny, snapshot.totals.costUsd, currency) }}
            </div>
            <div class="kpi-card__sub num">
              {{ lang === "zh" ? "今日" : "Today" }}
              {{ formatCost(snapshot.totals.todayCostCny, snapshot.totals.todayCostUsd, currency) }}
            </div>
          </div>
        </section>

        <!-- TAB 1: OVERVIEW -->
        <template v-if="tab === 'overview'">
          <div class="section-head">
            <h2>{{ lang === "zh" ? "AI 助手实时额度与 Token 消耗（海外 + 国内）" : "AI Assistants & Live Quotas (Global + Domestic)" }}</h2>
            <div style="display: flex; align-items: center; gap: 10px">
              <div class="segmented">
                <button :class="{ active: regionFilter === 'all' }" @click="regionFilter = 'all'">
                  {{ lang === "zh" ? "全部" : "All" }}
                </button>
                <button :class="{ active: regionFilter === 'domestic' }" @click="regionFilter = 'domestic'">
                  {{ lang === "zh" ? "国内" : "Domestic" }}
                </button>
                <button :class="{ active: regionFilter === 'global' }" @click="regionFilter = 'global'">
                  {{ lang === "zh" ? "海外 (AgentCD)" : "Global" }}
                </button>
              </div>
              <span class="section-head__meta">
                {{ lang === "zh" ? "活跃" : "Active" }} {{ snapshot.totals.activeSources }} /
                {{ snapshot.sources.length }}
              </span>
            </div>
          </div>

          <section class="source-grid">
            <SourceCard
              v-for="s in visibleSources"
              :key="s.meta.id"
              :source="s"
              :now-ms="nowMs"
              :lang="lang"
              :currency="currency"
            />
          </section>

          <HeatmapChart :daily="snapshot.daily" :lang="lang" :currency="currency" />
        </template>

        <!-- TAB 2: MODELS & SESSIONS -->
        <template v-if="tab === 'models'">
          <section class="card">
            <div class="section-head" style="margin-bottom: 12px">
              <h2>{{ lang === "zh" ? "模型维度统计" : "Model Breakdown" }}</h2>
              <span class="section-head__meta">{{ snapshot.models.length }} {{ lang === "zh" ? "个模型" : "models" }}</span>
            </div>
            <div class="table-wrap">
              <table class="data-table">
                <thead>
                  <tr>
                    <th>{{ lang === "zh" ? "模型" : "Model" }}</th>
                    <th>{{ lang === "zh" ? "助手" : "Assistant" }}</th>
                    <th class="right">{{ lang === "zh" ? "调用" : "Calls" }}</th>
                    <th class="right">{{ lang === "zh" ? "未命中输入" : "Input" }}</th>
                    <th class="right">{{ lang === "zh" ? "缓存命中" : "Cache Read" }}</th>
                    <th class="right">{{ lang === "zh" ? "输出" : "Output" }}</th>
                    <th class="right">{{ lang === "zh" ? "缓存率" : "Cache %" }}</th>
                    <th class="right">{{ lang === "zh" ? "总 Token" : "Total" }}</th>
                    <th v-if="currency !== 'hidden'" class="right">{{ lang === "zh" ? "预估等值" : "Est. Value" }}</th>
                  </tr>
                </thead>
                <tbody>
                  <tr v-for="m in snapshot.models" :key="`${m.source}-${m.model}`">
                    <td class="mono" style="font-weight: 500">{{ m.model }}</td>
                    <td><span class="pill">{{ m.source }}</span></td>
                    <td class="right num">{{ m.calls.toLocaleString("en-US") }}</td>
                    <td class="right num">{{ formatTokens(m.inputTokens) }}</td>
                    <td class="right num">{{ formatTokens(m.cacheReadTokens) }}</td>
                    <td class="right num">{{ formatTokens(m.outputTokens) }}</td>
                    <td class="right num" style="color: var(--success)">{{ m.cacheHitRate.toFixed(1) }}%</td>
                    <td class="right num" style="font-weight: 600">{{ formatTokens(m.totalTokens) }}</td>
                    <td v-if="currency !== 'hidden'" class="right num">
                      {{ formatCost(m.costCny, m.costUsd, currency) }}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </section>

          <section class="card">
            <div class="section-head" style="margin-bottom: 12px">
              <h2>{{ lang === "zh" ? "高消耗会话 TOP 30（仅显示工作区目录名，绝不读取对话正文）" : "Top 30 Sessions (Workspace Basename Only)" }}</h2>
            </div>
            <div class="table-wrap">
              <table class="data-table">
                <thead>
                  <tr>
                    <th>{{ lang === "zh" ? "工作区" : "Workspace" }}</th>
                    <th>{{ lang === "zh" ? "助手" : "Assistant" }}</th>
                    <th>{{ lang === "zh" ? "主力模型" : "Model" }}</th>
                    <th class="right">{{ lang === "zh" ? "轮次" : "Calls" }}</th>
                    <th class="right">{{ lang === "zh" ? "缓存率" : "Cache %" }}</th>
                    <th class="right">{{ lang === "zh" ? "总 Token" : "Total" }}</th>
                    <th class="right">{{ lang === "zh" ? "最近活跃" : "Last Active" }}</th>
                  </tr>
                </thead>
                <tbody>
                  <tr v-for="s in snapshot.topSessions" :key="`${s.source}-${s.sessionId}`">
                    <td style="font-weight: 500">{{ s.workspaceName }}</td>
                    <td><span class="pill">{{ s.source }}</span></td>
                    <td class="mono" style="color: var(--muted)">{{ s.primaryModel }}</td>
                    <td class="right num">{{ s.calls }}</td>
                    <td class="right num">{{ s.cacheHitRate.toFixed(1) }}%</td>
                    <td class="right num" style="font-weight: 600">{{ formatTokens(s.totalTokens) }}</td>
                    <td class="right" style="color: var(--muted)">
                      {{ formatRelativeTime(s.lastActivityMs, nowMs, lang) }}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </section>
        </template>

        <!-- TAB 3: SOURCES & PRIVACY -->
        <template v-if="tab === 'sources'">
          <div class="privacy-banner">
            <div>
              <strong>{{ lang === "zh" ? "100% 本地只读 · 零网络外发" : "100% Local Read-Only · Zero Telemetry" }}</strong>
              <span style="margin-left: 8px">
                {{
                  lang === "zh"
                    ? "仅读取各 AI 客户端原本写入磁盘的本地会话日志；绝不读取密码、Cookie、API Key 或登录 Token，不调用任何厂商接口。"
                    : "Reads only local session logs written by your AI apps. Never touches credentials, cookies, API keys, or vendor endpoints."
                }}
              </span>
            </div>
            <span class="mono">127.0.0.1</span>
          </div>

          <section class="card">
            <div class="section-head" style="margin-bottom: 12px">
              <h2>{{ lang === "zh" ? "适配器扫描状态" : "Adapter Scan Status" }}</h2>
              <span class="section-head__meta mono">~/.agentcd-cn/config.json</span>
            </div>
            <div class="table-wrap">
              <table class="data-table">
                <thead>
                  <tr>
                    <th>{{ lang === "zh" ? "助手" : "Assistant" }}</th>
                    <th>{{ lang === "zh" ? "状态" : "Status" }}</th>
                    <th>{{ lang === "zh" ? "精度" : "Precision" }}</th>
                    <th class="right">{{ lang === "zh" ? "文件数" : "Files" }}</th>
                    <th class="right">{{ lang === "zh" ? "记录数" : "Records" }}</th>
                    <th>{{ lang === "zh" ? "已扫描路径" : "Scanned Paths" }}</th>
                  </tr>
                </thead>
                <tbody>
                  <tr v-for="s in snapshot.sources" :key="s.meta.id">
                    <td style="font-weight: 500">
                      <span
                        class="source-dot"
                        style="display: inline-block; margin-right: 7px"
                        :style="{ background: s.meta.accentColor }"
                      />
                      {{ lang === "zh" ? s.meta.nameZh : s.meta.name }}
                    </td>
                    <td>
                      <span class="pill" :class="s.calls > 0 ? 'pill--exact' : ''">
                        {{
                          s.calls > 0
                            ? lang === "zh"
                              ? "正常读取"
                              : "Active"
                            : s.detected
                              ? lang === "zh"
                                ? "已检测目录"
                                : "Detected"
                              : lang === "zh"
                                ? "未安装/无目录"
                                : "Not found"
                        }}
                      </span>
                    </td>
                    <td>
                      <span class="pill" :class="s.precision === 'exact' ? 'pill--exact' : 'pill--estimated'">
                        {{ s.precision }}
                      </span>
                    </td>
                    <td class="right num">{{ s.filesScanned }}</td>
                    <td class="right num">{{ s.calls }}</td>
                    <td class="mono" style="font-size: 11px; color: var(--muted)">
                      {{ s.scannedPaths.join(" ; ") || "—" }}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </section>
        </template>
      </template>
    </main>

    <ShareDialog
      v-if="showShare && snapshot"
      :sources="snapshot.sources"
      :lang="lang"
      :currency="currency"
      :dark="isDark"
      @close="showShare = false"
    />
  </div>
</template>
