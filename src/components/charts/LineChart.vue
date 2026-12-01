<template>
  <figure class="line-chart">
    <figcaption class="chart-title">{{ title }}</figcaption>
    <p v-if="!hasData" class="chart-empty">{{ emptyText }}</p>
    <template v-else>
      <ul v-if="series.length > 1" class="legend">
        <li v-for="(s, i) in series" :key="s.key"><i :style="{ background: colorOf(i) }" aria-hidden="true" />{{ s.label }}</li>
      </ul>
      <div class="plot" @mouseleave="active = -1">
        <svg :viewBox="`0 0 ${W} ${H}`" role="img" :aria-label="title">
          <g class="grid">
            <line v-for="t in ticks" :key="t" :x1="PAD_L" :x2="W - PAD_R" :y1="y(t)" :y2="y(t)" />
          </g>
          <g class="axis">
            <text v-for="t in ticks" :key="`t${t}`" :x="PAD_L - 6" :y="y(t) + 4" text-anchor="end">{{ t }}</text>
            <text v-for="(p, i) in points" :key="p.month" :x="x(i)" :y="H - 6" text-anchor="middle" :class="{ thin: points.length > 8 && i % 2 }">{{ monthLabel(p.month) }}</text>
          </g>
          <line v-if="active !== -1" class="cross" :x1="x(active)" :x2="x(active)" :y1="PAD_T" :y2="H - PAD_B" />
          <g v-for="(s, si) in series" :key="s.key">
            <path :d="pathOf(s.key)" class="line" :stroke="colorOf(si)" />
            <circle
              v-for="(p, i) in points"
              v-show="active === i"
              :key="`${s.key}${p.month}`"
              :cx="x(i)"
              :cy="y(p[s.key] || 0)"
              r="4"
              class="dot"
              :fill="colorOf(si)"
            />
          </g>
          <rect
            v-for="(p, i) in points"
            :key="`h${p.month}`"
            :x="x(i) - step / 2"
            :y="PAD_T"
            :width="step"
            :height="H - PAD_T - PAD_B"
            class="hit"
            @mouseenter="active = i"
          />
        </svg>
        <div v-if="active !== -1" class="tip" :style="{ left: `${(x(active) / W) * 100}%` }" role="status">
          <strong>{{ monthLabel(points[active].month, true) }}</strong>
          <span v-for="(s, si) in series" :key="s.key"><i :style="{ background: colorOf(si) }" />{{ s.label }}: <b>{{ points[active][s.key] || 0 }}</b></span>
        </div>
      </div>
      <!-- Keyboard / screen-reader access to the same numbers. -->
      <details class="as-table">
        <summary>Таблица</summary>
        <div class="table-wrap">
          <table class="table"><thead><tr><th>Месяц</th><th v-for="s in series" :key="s.key" class="num">{{ s.label }}</th></tr></thead>
            <tbody><tr v-for="p in points" :key="p.month"><td>{{ monthLabel(p.month, true) }}</td><td v-for="s in series" :key="s.key" class="num">{{ p[s.key] || 0 }}</td></tr></tbody></table>
        </div>
      </details>
    </template>
  </figure>
</template>

<script setup>
import { computed, ref } from 'vue';

// Change over time for 1–4 series on one axis, with a crosshair tooltip.
const props = defineProps({
  title: { type: String, required: true },
  points: { type: Array, default: () => [] }, // [{ month: 'YYYY-MM', [key]: number }]
  series: { type: Array, default: () => [] }, // [{ key, label }]
  emptyText: { type: String, default: '—' },
});
const W = 640;
const H = 230;
const PAD_L = 34;
const PAD_R = 12;
const PAD_T = 12;
const PAD_B = 26;
const active = ref(-1);
const colorOf = (i) => `var(--series-${(i % 4) + 1})`;
const hasData = computed(() => props.points.some((p) => props.series.some((s) => Number(p[s.key]) > 0)));
const maxValue = computed(() => {
  const m = Math.max(1, ...props.points.flatMap((p) => props.series.map((s) => Number(p[s.key]) || 0)));
  return m <= 4 ? 4 : Math.ceil(m / 4) * 4;
});
const ticks = computed(() => [0, maxValue.value / 2, maxValue.value]);
const step = computed(() => (W - PAD_L - PAD_R) / Math.max(1, props.points.length));
const x = (i) => PAD_L + step.value * (i + 0.5);
const y = (v) => PAD_T + (1 - v / maxValue.value) * (H - PAD_T - PAD_B);
const pathOf = (key) => props.points.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(Number(p[key]) || 0).toFixed(1)}`).join(' ');
const MONTHS = ['Янв', 'Фев', 'Мар', 'Апр', 'Май', 'Июн', 'Июл', 'Авг', 'Сен', 'Окт', 'Ноя', 'Дек'];
const MONTHS_LONG = ['январь', 'февраль', 'март', 'апрель', 'май', 'июнь', 'июль', 'август', 'сентябрь', 'октябрь', 'ноябрь', 'декабрь'];
function monthLabel(key, long = false) {
  const [yy, mm] = String(key).split('-').map(Number);
  if (!yy || !mm) return key;
  return long ? `${MONTHS_LONG[mm - 1]} ${yy}` : MONTHS[mm - 1];
}
</script>

<style scoped>
.line-chart { margin: 0; min-width: 0; }
.chart-title { font-size: 15px; font-weight: 600; margin-bottom: 10px; color: var(--text-1); }
.chart-empty { margin: 0; font-size: 14px; color: var(--text-3); }
.legend { list-style: none; margin: 0 0 8px; padding: 0; display: flex; flex-wrap: wrap; gap: 6px 16px; font-size: 13px; color: var(--text-2); }
.legend li { display: inline-flex; align-items: center; gap: 6px; }
.legend i, .tip i { display: inline-block; width: 12px; height: 3px; border-radius: 2px; }
.plot { position: relative; }
svg { width: 100%; height: auto; display: block; overflow: visible; }
.grid line { stroke: var(--line); stroke-width: 1; vector-effect: non-scaling-stroke; }
.axis text { font-size: 11px; fill: var(--text-3); font-variant-numeric: tabular-nums; }
.line { fill: none; stroke-width: 2; stroke-linejoin: round; stroke-linecap: round; vector-effect: non-scaling-stroke; }
.dot { stroke: var(--surface); stroke-width: 2; }
.cross { stroke: var(--line-strong); stroke-width: 1; stroke-dasharray: 3 3; vector-effect: non-scaling-stroke; }
.hit { fill: transparent; }
.tip {
  position: absolute; top: 0; transform: translateX(-50%); z-index: 2; pointer-events: none;
  padding: 8px 10px; border-radius: 10px; background: var(--surface); border: 1px solid var(--line-strong); box-shadow: var(--shadow-2);
  font-size: 12px; display: grid; gap: 3px; white-space: nowrap; color: var(--text-2);
}
.tip strong { color: var(--text-1); }
.tip b { color: var(--text-1); font-variant-numeric: tabular-nums; }
.as-table { margin-top: 8px; font-size: 13px; }
.as-table summary { cursor: pointer; color: var(--text-3); }
@media (max-width: 640px) { .axis text.thin { display: none; } }
</style>
