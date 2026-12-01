<template>
  <figure class="grouped-bars">
    <figcaption class="chart-title">{{ title }}</figcaption>
    <p v-if="!hasData" class="chart-empty">{{ emptyText }}</p>
    <template v-else>
      <ul v-if="series.length > 1" class="legend">
        <li v-for="(s, i) in series" :key="s.key"><i :style="{ background: colorOf(i) }" aria-hidden="true" />{{ s.label }}</li>
      </ul>
      <ol class="rows" :aria-label="title">
        <li
          v-for="(row, ri) in rows"
          :key="row.label"
          class="row"
          tabindex="0"
          :class="{ dim: active !== -1 && active !== ri }"
          @mouseenter="active = ri"
          @mouseleave="active = -1"
          @focus="active = ri"
          @blur="active = -1"
          @click="$emit('select', row)"
        >
          <span class="label" :title="row.label">{{ row.label }}</span>
          <span class="bars">
            <span v-for="(s, si) in series" :key="s.key" class="bar-line">
              <span class="bar" :style="{ '--w': `${((Number(row[s.key]) || 0) / maxValue) * 100}%`, background: colorOf(si) }" />
              <b class="tabular">{{ Number(row[s.key]) || 0 }}</b>
            </span>
          </span>
          <span v-if="active === ri" class="tip" role="status">
            <strong>{{ row.label }}</strong>
            <span v-for="(s, si) in series" :key="s.key"><i :style="{ background: colorOf(si) }" />{{ s.label }}: <b>{{ Number(row[s.key]) || 0 }}</b></span>
          </span>
        </li>
      </ol>
    </template>
  </figure>
</template>

<script setup>
import { computed, ref } from 'vue';

// Compare 1–4 measures across categories (classes, grades, books): horizontal
// grouped bars, values printed as text, a tooltip with every measure on hover.
const props = defineProps({
  title: { type: String, required: true },
  data: { type: Array, default: () => [] }, // [{ label, [key]: number }]
  series: { type: Array, default: () => [] }, // [{ key, label }]
  limit: { type: Number, default: 30 },
  emptyText: { type: String, default: '—' },
});
defineEmits(['select']);
const active = ref(-1);
const colorOf = (i) => `var(--series-${(i % 4) + 1})`;
const rows = computed(() => props.data.slice(0, props.limit));
const hasData = computed(() => rows.value.some((r) => props.series.some((s) => Number(r[s.key]) > 0)));
const maxValue = computed(() => Math.max(1, ...rows.value.flatMap((r) => props.series.map((s) => Number(r[s.key]) || 0))));
</script>

<style scoped>
.grouped-bars { margin: 0; min-width: 0; }
.chart-title { font-size: 15px; font-weight: 600; margin-bottom: 10px; color: var(--text-1); }
.chart-empty { margin: 0; font-size: 14px; color: var(--text-3); }
.legend { list-style: none; margin: 0 0 10px; padding: 0; display: flex; flex-wrap: wrap; gap: 6px 16px; font-size: 13px; color: var(--text-2); }
.legend li { display: inline-flex; align-items: center; gap: 6px; }
.legend i, .tip i { display: inline-block; width: 10px; height: 10px; border-radius: 3px; }
.rows { list-style: none; margin: 0; padding: 0; display: grid; gap: 10px; }
.row { position: relative; display: grid; grid-template-columns: minmax(0, 32%) minmax(0, 1fr); gap: 10px; align-items: center; border-radius: 8px; outline-offset: 2px; cursor: default; transition: opacity 0.2s; }
.row.dim { opacity: 0.5; }
.label { font-size: 13px; color: var(--text-2); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.bars { display: grid; gap: 2px; min-width: 0; }
.bar-line { display: grid; grid-template-columns: minmax(0, 1fr) 3ch; gap: 6px; align-items: center; }
.bar { display: block; height: 8px; width: var(--w); min-width: 2px; border-radius: 0 4px 4px 0; transform-origin: left; animation: grow 0.6s var(--ease-out, ease-out) both; }
.bar-line b { font-size: 12px; color: var(--text-1); text-align: right; }
.tip {
  position: absolute; right: 0; bottom: calc(100% + 4px); z-index: 3; pointer-events: none;
  padding: 8px 10px; border-radius: 10px; background: var(--surface); border: 1px solid var(--line-strong); box-shadow: var(--shadow-2);
  font-size: 12px; display: grid; gap: 3px; white-space: nowrap; color: var(--text-2);
}
.tip strong { color: var(--text-1); }
.tip b { color: var(--text-1); }
@keyframes grow { from { transform: scaleX(0); } to { transform: scaleX(1); } }
@media (prefers-reduced-motion: reduce) { .bar { animation: none; } }
</style>
