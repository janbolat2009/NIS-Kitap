<template>
  <figure class="score-bars">
    <figcaption class="chart-title">{{ title }} <span v-if="unit" class="unit">· {{ unit }}</span></figcaption>
    <p v-if="!rows.length" class="chart-empty">{{ emptyText }}</p>
    <ol v-else class="bars" :aria-label="title">
      <li
        v-for="row in rows"
        :key="row.id || row.label"
        class="bar-row"
        :class="{ mine: row.mine }"
        tabindex="0"
        :title="tipOf(row)"
        :aria-label="tipOf(row)"
      >
        <span class="bar-label">{{ row.label }}</span>
        <span class="bar-track" aria-hidden="true">
          <span class="bar-fill" :style="{ '--w': `${maxValue ? (row.value / maxValue) * 100 : 0}%` }"></span>
        </span>
        <span class="bar-value">{{ fmt(row.value) }}</span>
        <span v-if="row.note" class="bar-note">{{ row.note }}</span>
      </li>
    </ol>
  </figure>
</template>

<script setup>
import { computed } from 'vue';

// Horizontal bars for the quiz ranking. Unlike BarList it keeps zero values
// (a class with 0 points still took part) and states the unit.
const props = defineProps({
  title: { type: String, required: true },
  data: { type: Array, default: () => [] }, // [{ id, label, value, note?, tip?, mine? }]
  unit: { type: String, default: '' },
  limit: { type: Number, default: 30 },
  emptyText: { type: String, default: '—' },
});
const rows = computed(() => props.data.slice(0, props.limit));
const maxValue = computed(() => Math.max(0, ...rows.value.map((r) => r.value)));
const fmt = (n) => (Number.isInteger(n) ? String(n) : Number(n).toFixed(1));
const tipOf = (row) => row.tip || `${row.label}: ${fmt(row.value)} ${props.unit}`.trim();
</script>

<style scoped>
.score-bars { margin: 0; }
.chart-title { font-size: 15px; font-weight: 600; margin-bottom: 14px; color: var(--text-1); }
.unit { font-weight: 400; color: var(--text-3); font-size: 13px; }
.chart-empty { margin: 0; font-size: 14px; color: var(--text-3); }
.bars { list-style: none; margin: 0; padding: 0; display: grid; gap: 9px; }
.bar-row {
  display: grid;
  grid-template-columns: minmax(64px, 30%) minmax(0, 1fr) auto;
  align-items: center;
  column-gap: 10px;
  border-radius: 8px;
  outline-offset: 2px;
}
.bar-row:hover .bar-fill, .bar-row:focus-visible .bar-fill { filter: brightness(1.15); }
.bar-label { font-size: 13px; color: var(--text-2); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.mine .bar-label { color: var(--text-1); font-weight: 700; }
.bar-track { height: 12px; border-radius: 4px; background: var(--surface-2); overflow: hidden; }
.bar-fill {
  display: block;
  height: 100%;
  width: var(--w);
  min-width: 2px;
  border-radius: 0 4px 4px 0;
  background: var(--series-1);
  transform-origin: left;
  animation: grow 0.6s ease-out both;
  transition: width 0.4s ease, filter 0.2s;
}
.mine .bar-fill { background: var(--series-2); }
.bar-value { font-size: 13px; font-weight: 600; color: var(--text-1); font-variant-numeric: tabular-nums; min-width: 3ch; text-align: right; }
.bar-note { grid-column: 2 / 4; font-size: 12px; color: var(--text-3); margin-top: -4px; }
@keyframes grow { from { transform: scaleX(0); } to { transform: scaleX(1); } }
@media (prefers-reduced-motion: reduce) { .bar-fill { animation: none; transition: none; } }
</style>
