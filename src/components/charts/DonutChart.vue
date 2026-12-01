<template>
  <figure class="donut-chart">
    <figcaption class="chart-title">{{ title }}</figcaption>
    <p v-if="!total" class="chart-empty">{{ emptyText }}</p>
    <div v-else class="donut-body">
      <svg class="donut" viewBox="0 0 120 120" role="img" :aria-label="ariaText" @mouseleave="active = -1">
        <circle cx="60" cy="60" :r="R" class="track" />
        <circle
          v-for="(s, i) in segments"
          :key="s.key"
          cx="60"
          cy="60"
          :r="R"
          class="seg"
          :class="{ dim: active !== -1 && active !== i }"
          :stroke="colorOf(i)"
          :stroke-dasharray="`${s.len} ${C - s.len}`"
          :stroke-dashoffset="-s.offset"
          tabindex="0"
          @mouseenter="active = i"
          @focus="active = i"
          @blur="active = -1"
        />
        <text x="60" y="57" class="center-value">{{ active === -1 ? total : segments[active].value }}</text>
        <text x="60" y="73" class="center-label">{{ active === -1 ? totalLabel : percentOf(segments[active].value) }}</text>
      </svg>
      <ul class="legend">
        <li
          v-for="(s, i) in segments"
          :key="s.key"
          :class="{ dim: active !== -1 && active !== i }"
          @mouseenter="active = i"
          @mouseleave="active = -1"
        >
          <i class="swatch" :style="{ background: colorOf(i) }" aria-hidden="true" />
          <span class="l-label">{{ s.label }}</span>
          <b class="tabular">{{ s.value }}</b>
          <span class="muted tabular">{{ percentOf(s.value) }}</span>
        </li>
      </ul>
    </div>
  </figure>
</template>

<script setup>
import { computed, ref } from 'vue';

// Part-to-whole with few parts (≤ 4): a ring with a legend that always names each
// part, so colour is never the only cue. Values and % are in the legend as text.
const props = defineProps({
  title: { type: String, required: true },
  data: { type: Array, default: () => [] }, // [{ key, label, value }]
  totalLabel: { type: String, default: '' },
  emptyText: { type: String, default: '—' },
});
const R = 46;
const C = 2 * Math.PI * R;
const GAP = 1.6; // surface gap between segments
const active = ref(-1);
// Colour follows the entity (its position in `data`), not its rank or presence.
const colorOf = (i) => `var(--series-${((segments.value[i]?.index ?? i) % 4) + 1})`;
const total = computed(() => props.data.reduce((s, d) => s + (Number(d.value) || 0), 0));
const segments = computed(() => {
  let offset = 0;
  const shown = props.data.map((d, index) => ({ ...d, index })).filter((d) => Number(d.value) > 0);
  return shown.map((d) => {
    const full = (Number(d.value) / total.value) * C;
    const len = shown.length > 1 ? Math.max(0.5, full - GAP) : full;
    const seg = { ...d, len, offset };
    offset += full;
    return seg;
  });
});
const percentOf = (v) => `${total.value ? Math.round((v / total.value) * 100) : 0}%`;
const ariaText = computed(() => `${props.title}: ${segments.value.map((s) => `${s.label} ${s.value}`).join(', ')}`);
</script>

<style scoped>
.donut-chart { margin: 0; }
.chart-title { font-size: 15px; font-weight: 600; margin-bottom: 14px; color: var(--text-1); }
.chart-empty { margin: 0; font-size: 14px; color: var(--text-3); }
.donut-body { display: flex; align-items: center; gap: 18px; flex-wrap: wrap; }
.donut { width: 132px; height: 132px; flex: none; transform: rotate(-90deg); }
.donut text { transform: rotate(90deg); transform-origin: 60px 60px; text-anchor: middle; }
.track { fill: none; stroke: var(--surface-2); stroke-width: 14; }
.seg { fill: none; stroke-width: 14; transition: opacity 0.2s, stroke-width 0.2s; cursor: default; outline: none; }
.seg:focus-visible { stroke-width: 17; }
.seg.dim, .legend li.dim { opacity: 0.4; }
.center-value { font-size: 22px; font-weight: 700; fill: var(--text-1); font-variant-numeric: tabular-nums; }
.center-label { font-size: 10px; fill: var(--text-3); }
.legend { list-style: none; margin: 0; padding: 0; display: grid; gap: 8px; min-width: 0; flex: 1 1 160px; }
.legend li { display: grid; grid-template-columns: 12px minmax(0, 1fr) auto auto; gap: 8px; align-items: center; font-size: 13px; transition: opacity 0.2s; }
.swatch { width: 12px; height: 12px; border-radius: 3px; }
.l-label { color: var(--text-2); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.legend b { color: var(--text-1); }
@media (prefers-reduced-motion: reduce) { .seg { transition: none; } }
</style>
