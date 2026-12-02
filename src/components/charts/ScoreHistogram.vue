<template>
  <figure class="histogram">
    <figcaption class="chart-title">{{ title }} <span v-if="unit" class="unit">· {{ unit }}</span></figcaption>
    <p v-if="!total" class="chart-empty">{{ emptyText }}</p>
    <div v-else class="plot">
      <div class="y-axis" aria-hidden="true">
        <span>{{ top }}</span>
        <span>{{ top / 2 }}</span>
        <span>0</span>
      </div>
      <div class="columns" role="list" :aria-label="title">
        <div
          v-for="(d, i) in data"
          :key="d.label"
          class="col"
          role="listitem"
          tabindex="0"
          :aria-label="`${d.label}: ${d.value} ${unit}`"
          @mouseenter="active = i"
          @mouseleave="active = -1"
          @focus="active = i"
          @blur="active = -1"
        >
          <span v-if="d.value" class="col-count" aria-hidden="true">{{ d.value }}</span>
          <div class="col-bar" :class="{ mine: d.mine, dim: active !== -1 && active !== i }" :style="{ '--h': `${(d.value / top) * 100}%` }"></div>
          <span class="col-label" aria-hidden="true">{{ d.short || d.label }}</span>
          <div v-if="active === i" class="tip" role="status"><strong>{{ d.value }} {{ unit }}</strong><span>{{ d.label }}</span></div>
        </div>
      </div>
    </div>
    <p v-if="axisLabel && total" class="axis-label">{{ axisLabel }}</p>
  </figure>
</template>

<script setup>
import { computed, ref } from 'vue';

// Distribution of total scores (bins of the board histogram): counts as column heights.
const props = defineProps({
  title: { type: String, required: true },
  data: { type: Array, default: () => [] }, // [{ label, short, value, mine? }]
  unit: { type: String, default: '' },
  axisLabel: { type: String, default: '' },
  emptyText: { type: String, default: '—' },
});
const active = ref(-1);
const total = computed(() => props.data.reduce((s, d) => s + d.value, 0));
const top = computed(() => {
  const m = Math.max(1, ...props.data.map((d) => d.value));
  return m <= 2 ? 2 : Math.ceil(m / 2) * 2;
});
</script>

<style scoped>
.histogram { margin: 0; }
.chart-title { font-size: 15px; font-weight: 600; margin-bottom: 14px; color: var(--text-1); }
.unit { font-weight: 400; color: var(--text-3); font-size: 13px; }
.chart-empty { margin: 0; font-size: 14px; color: var(--text-3); }
.plot { display: grid; grid-template-columns: auto 1fr; gap: 8px; height: 200px; }
.y-axis { display: flex; flex-direction: column; justify-content: space-between; font-size: 11px; color: var(--text-3); padding-bottom: 22px; text-align: right; font-variant-numeric: tabular-nums; }
.columns { display: grid; grid-auto-flow: column; grid-auto-columns: minmax(0, 1fr); gap: 6px; align-items: end; border-bottom: 1px solid var(--line); margin-bottom: 22px; }
.col { position: relative; height: 100%; display: flex; flex-direction: column; justify-content: flex-end; align-items: center; outline-offset: 2px; border-radius: 6px; }
.col-count { font-size: 11px; color: var(--text-2); font-variant-numeric: tabular-nums; margin-bottom: 2px; }
.col-bar { width: min(80%, 48px); height: var(--h); border-radius: 4px 4px 0 0; background: var(--series-1); transform-origin: bottom; animation: rise 0.6s ease-out both; transition: opacity 0.2s, height 0.4s ease; }
.col-bar.mine { background: var(--series-2); }
.col-bar.dim { opacity: 0.5; }
.col-label { position: absolute; bottom: -20px; font-size: 11px; color: var(--text-3); white-space: nowrap; font-variant-numeric: tabular-nums; }
.tip { position: absolute; top: 0; left: 50%; transform: translateX(-50%); z-index: 2; padding: 6px 10px; border-radius: 10px; background: var(--surface); border: 1px solid var(--line); box-shadow: var(--shadow-2); font-size: 12px; white-space: nowrap; display: flex; flex-direction: column; align-items: center; pointer-events: none; }
.tip strong { font-size: 13px; color: var(--text-1); }
.tip span { color: var(--text-2); }
.axis-label { font-size: 12px; color: var(--text-3); text-align: center; margin: 2px 0 0; }
@keyframes rise { from { transform: scaleY(0); } to { transform: scaleY(1); } }
@media (prefers-reduced-motion: reduce) { .col-bar { animation: none; transition: none; } }
</style>
