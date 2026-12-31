<script setup lang="ts">
import { onMounted, ref, watch } from "vue";
import type { BattleReport, ReportRange, SourceId, SourceSnapshot } from "../../../src/core/types";
import type { CurrencyMode, Lang } from "../utils/format";
import { renderShareCardDataUrl } from "../utils/shareCard";

const props = defineProps<{
  sources: SourceSnapshot[];
  lang: Lang;
  currency: CurrencyMode;
  dark: boolean;
}>();

const emit = defineEmits<{ close: [] }>();

const range = ref<ReportRange>("week");
const sourceFilter = ref<SourceId | "all">("all");
const hideCost = ref(props.currency === "hidden");
const cardDark = ref(props.dark);
const previewUrl = ref<string>("");
const report = ref<BattleReport | null>(null);
const loading = ref(false);
const copied = ref(false);

async function loadReport() {
  loading.value = true;
  try {
    const res = await fetch(`/api/report?range=${range.value}&source=${sourceFilter.value}`);
    const data = (await res.json()) as BattleReport;
    report.value = data;
    redraw();
  } finally {
    loading.value = false;
  }
}

function redraw() {
  if (!report.value) return;
  previewUrl.value = renderShareCardDataUrl({
    report: report.value,
    lang: props.lang,
    currency: hideCost.value ? "hidden" : props.currency === "hidden" ? "cny" : props.currency,
    dark: cardDark.value
  });
}

function downloadPng() {
  if (!previewUrl.value) return;
  const a = document.createElement("a");
  a.href = previewUrl.value;
  a.download = `agentcd-cn-${range.value}-${sourceFilter.value}.png`;
  a.click();
}

async function copyPng() {
  if (!previewUrl.value) return;
  try {
    const blob = await (await fetch(previewUrl.value)).blob();
    await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
    copied.value = true;
    setTimeout(() => (copied.value = false), 2000);
  } catch {
    downloadPng();
  }
}

watch([range, sourceFilter], () => void loadReport());
watch([hideCost, cardDark, () => props.lang], redraw);
onMounted(() => void loadReport());
</script>

<template>
  <div class="modal-scrim" @click.self="emit('close')">
    <div class="modal">
      <div class="modal__head">
        <h3>{{ lang === "zh" ? "分享战绩卡片 (PNG)" : "Share Battle Report Card (PNG)" }}</h3>
        <button class="btn" @click="emit('close')">✕</button>
      </div>

      <div style="display: flex; gap: 10px; flex-wrap: wrap; align-items: center; justify-content: space-between">
        <div class="segmented">
          <button :class="{ active: range === 'day' }" @click="range = 'day'">
            {{ lang === "zh" ? "日报" : "Day" }}
          </button>
          <button :class="{ active: range === 'week' }" @click="range = 'week'">
            {{ lang === "zh" ? "周报" : "Week" }}
          </button>
          <button :class="{ active: range === 'month' }" @click="range = 'month'">
            {{ lang === "zh" ? "月报" : "Month" }}
          </button>
          <button :class="{ active: range === 'all' }" @click="range = 'all'">
            {{ lang === "zh" ? "生涯" : "All-Time" }}
          </button>
        </div>

        <div style="display: flex; gap: 8px; flex-wrap: wrap; align-items: center">
          <select
            v-model="sourceFilter"
            class="btn"
            style="padding: 5px 10px"
          >
            <option value="all">{{ lang === "zh" ? "全部国产助手" : "All Assistants" }}</option>
            <option v-for="s in sources.filter((x) => x.calls > 0)" :key="s.meta.id" :value="s.meta.id">
              {{ lang === "zh" ? s.meta.nameZh : s.meta.name }}
            </option>
          </select>

          <label style="display: inline-flex; align-items: center; gap: 5px; font-size: 12px; cursor: pointer">
            <input v-model="hideCost" type="checkbox" />
            {{ lang === "zh" ? "隐藏费用" : "Hide cost" }}
          </label>

          <label style="display: inline-flex; align-items: center; gap: 5px; font-size: 12px; cursor: pointer">
            <input v-model="cardDark" type="checkbox" />
            {{ lang === "zh" ? "深色卡片" : "Dark card" }}
          </label>
        </div>
      </div>

      <div class="share-preview">
        <div v-if="loading && !previewUrl" style="padding: 60px; color: var(--muted)">
          {{ lang === "zh" ? "正在本地生成战绩图..." : "Rendering report card locally..." }}
        </div>
        <img v-else-if="previewUrl" :src="previewUrl" alt="AgentCD-CN Battle Report" />
      </div>

      <div style="display: flex; justify-content: flex-end; gap: 8px">
        <button class="btn" @click="copyPng">
          {{ copied ? (lang === "zh" ? "已复制到剪贴板 ✓" : "Copied ✓") : (lang === "zh" ? "复制图片" : "Copy PNG") }}
        </button>
        <button class="btn btn--primary" @click="downloadPng">
          {{ lang === "zh" ? "保存 PNG" : "Download PNG" }}
        </button>
      </div>
    </div>
  </div>
</template>
