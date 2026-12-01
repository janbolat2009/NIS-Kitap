<template>
  <section class="birge-progress" :aria-label="t('birge.progress.title')">
    <div class="head">
      <div>
        <h2 class="section-title">{{ t('birge.progress.title') }}</h2>
        <p class="muted">{{ t('birge.progress.ofTotal', { a: summary.finished, b: summary.total }) }}</p>
      </div>
      <strong class="pct tabular">{{ summary.percent }}%</strong>
    </div>
    <div class="bar" role="progressbar" :aria-valuenow="summary.percent" aria-valuemin="0" aria-valuemax="100" :aria-label="t('birge.progress.percent', { n: summary.percent })">
      <span :style="{ width: `${summary.percent}%` }" />
    </div>

    <div class="stats">
      <div class="stat"><strong>{{ summary.received }}</strong><span>{{ t('birge.progress.received') }}</span></div>
      <div class="stat"><strong>{{ summary.finished }}</strong><span>{{ t('birge.progress.finished') }}</span></div>
      <div class="stat"><strong>{{ summary.reading }}</strong><span>{{ t('birge.progress.reading') }}</span></div>
      <div class="stat"><strong>{{ summary.remaining }}</strong><span>{{ t('birge.progress.remaining') }}</span></div>
      <div class="stat"><strong :class="{ warn: summary.toReturn }">{{ summary.toReturn }}</strong><span>{{ t('birge.progress.toReturn') }}</span></div>
    </div>

    <div v-if="!sorted.length" class="empty">
      <p>{{ t('birge.progress.noHistory') }}</p>
      <router-link v-if="showLink" to="/nis-birge-oqiyq" class="btn btn-secondary">{{ t('birge.progress.openPage') }}</router-link>
    </div>
    <div v-else class="two">
      <ColumnChart :title="t('birge.progress.byMonth')" :data="monthData" :empty-text="t('birge.progress.noFinished')" />
      <div>
        <h3 class="sub">{{ t('birge.progress.history') }}</h3>
        <ul class="rows">
          <li v-for="r in sorted" :key="r.id" class="row-item">
            <div class="row-main">
              <div class="row-title">{{ r.bookTitle }}</div>
              <div class="row-meta">
                {{ r.bookAuthor }} · {{ monthName(r.programMonth, locale) }} {{ r.programYear }}
                <span v-if="r.finishedAt"> · {{ fmt(r.finishedAt) }}</span>
              </div>
            </div>
            <span class="badges">
              <span class="badge" :class="readingClass(r.readingStatus)">{{ t(`birge.readingShort.${r.readingStatus || 'none'}`) }}</span>
              <span v-if="r.loanStatus && r.loanStatus !== 'none'" class="badge" :class="r.loanStatus === 'issued' ? 'badge-warning' : 'badge-info'">{{ t(`birge.loan.${r.loanStatus}`) }}</span>
            </span>
          </li>
        </ul>
      </div>
    </div>
    <router-link v-if="showLink && sorted.length" to="/nis-birge-oqiyq" class="btn btn-ghost btn-sm open">{{ t('birge.progress.openPage') }} →</router-link>
  </section>
</template>

<script setup>
import { computed } from 'vue';
import ColumnChart from '@/components/charts/ColumnChart.vue';
import { t, currentLocale } from '@/i18n';
import { monthName } from '@/lib/birge';

const props = defineProps({
  records: { type: Array, default: () => [] },
  summary: { type: Object, required: true },
  showLink: { type: Boolean, default: false },
});
const locale = computed(() => currentLocale.value);
const sorted = computed(() => [...props.records].filter((r) => r.readingStatus).sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || ''))));
const monthData = computed(() => props.summary.byMonth.map((m) => ({ label: m.month, value: m.value })));
const readingClass = (s) => ({ finished: 'badge-success', reading: 'badge-info' }[s] || '');
const fmt = (iso) => new Date(iso).toLocaleDateString(locale.value === 'kz' ? 'kk-KZ' : locale.value === 'en' ? 'en-GB' : 'ru-RU', { day: 'numeric', month: 'short' });
</script>

<style scoped>
.birge-progress { display: grid; gap: 16px; }
.head { display: flex; justify-content: space-between; align-items: flex-end; gap: 12px; }
.head .section-title { margin: 0; }
.head p { margin: 4px 0 0; }
.pct { font-size: 2rem; font-weight: 750; color: var(--accent-text); line-height: 1; }
.bar { height: 10px; border-radius: 10px; background: var(--surface-2); overflow: hidden; }
.bar span { display: block; height: 100%; border-radius: 10px; background: var(--series-1); transition: width 0.6s var(--ease-out, ease-out); }
.stats { grid-template-columns: repeat(auto-fit, minmax(110px, 1fr)); }
.warn { color: var(--warning); }
.two { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 24px; align-items: start; }
.sub { font-size: 15px; font-weight: 600; margin: 0 0 10px; }
.badges { display: flex; gap: 6px; flex-wrap: wrap; justify-content: flex-end; }
.open { justify-self: start; }
@media (max-width: 860px) { .two { grid-template-columns: 1fr; } }
@media (prefers-reduced-motion: reduce) { .bar span { transition: none; } }
</style>
