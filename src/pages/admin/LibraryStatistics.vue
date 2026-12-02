<template>
  <section class="library-report" aria-labelledby="library-statistics-heading">
    <div class="report-head">
      <h2 id="library-statistics-heading" class="section-title">{{ t('libraryStat.title') }}</h2>
      <button v-if="report" type="button" class="btn btn-secondary btn-sm" @click="exportReport">{{ t('libraryStat.export') }}</button>
    </div>
    <form class="card filters" @submit.prevent="load">
      <label class="field">
        <span class="label">{{ t('libraryStat.from') }}</span>
        <input v-model="from" class="input" type="date" required />
      </label>
      <label class="field">
        <span class="label">{{ t('libraryStat.to') }}</span>
        <input v-model="to" class="input" type="date" :min="from" required />
      </label>
      <label class="field">
        <span class="label">{{ t('libraryStat.findBook') }}</span>
        <input v-model.trim="book" class="input" type="search" maxlength="120" />
      </label>
      <label class="field">
        <span class="label">{{ t('book.language') }}</span>
        <select v-model="lang" class="select">
          <option v-for="item in ['', 'kz', 'ru', 'en']" :key="item" :value="item">{{ t(`libraryStat.languages.${item || 'all'}`) }}</option>
        </select>
      </label>
      <button type="submit" class="btn btn-primary" :disabled="loading">{{ t('libraryStat.apply') }}</button>
    </form>
    <p v-if="loading" class="muted" role="status">{{ t('common.loading') }}</p>
    <p v-if="error" class="notice notice-warning" role="alert">{{ error }}</p>
    <template v-if="report">
      <p class="muted">{{ date(report.from) }} – {{ date(report.to) }}<span v-if="appliedLabel"> · {{ appliedLabel }}</span></p>
      <p v-if="report.limited" class="notice notice-warning" role="status">{{ t('libraryStat.limited') }}</p>
      <div class="metrics">
        <div v-for="key in ['booked', 'issued', 'returned', 'expired']" :key="key" class="card metric">
          <strong>{{ formatNumber(report.totals[key]) }}</strong>
          <span>{{ t(`libraryStat.metrics.${key}`) }}</span>
        </div>
      </div>
      <p class="muted">{{ t('libraryStat.expiryMetric', {
        n: report.totals.expired, prepared: report.totals.preparedExpired, all: report.totals.closed,
        share: report.totals.expiredShare === null ? t('libraryStat.noData') : formatNumber(report.totals.expiredShare, true),
      }) }}</p>

      <div class="two">
        <section v-for="block in rankings" :key="block.key" class="card report-block">
          <h3 class="h3">{{ t(`libraryStat.${block.key}`) }}</h3>
          <ol v-if="block.rows.length" class="report-list ranking-list">
            <li v-for="row in block.rows" :key="row.bookId">
              <span>{{ row.title }}</span><strong>{{ formatNumber(row.count) }}</strong>
            </li>
          </ol>
          <p v-else class="muted">{{ t('libraryStat.noData') }}</p>
        </section>
      </div>

      <section class="card report-block">
        <h3 class="h3">{{ t('libraryStat.demand') }}</h3>
        <p class="muted">{{ t('libraryStat.demandHint') }}</p>
        <ul v-if="report.demand.length" class="report-list">
          <li v-for="row in report.demand" :key="row.bookId" class="demand-row">
            <strong>{{ row.title }}</strong>
            <span>{{ t('waitlist.summary', row) }}</span>
            <span v-if="row.available !== null">{{ t('libraryStat.stock', { free: row.available, total: row.total }) }}</span>
          </li>
        </ul>
        <p v-else class="muted">{{ t('libraryStat.noDemand') }}</p>
      </section>

      <section class="card report-block">
        <h3 class="h3">{{ t('libraryStat.stages') }}</h3>
        <p class="muted">{{ t('libraryStat.stagesHint') }}</p>
        <dl class="stages">
          <div v-for="(stage, key) in report.delays" :key="key">
            <dt>{{ t(`libraryStat.delay.${key}`) }}</dt>
            <dd>{{ stage.minutes === null ? t('libraryStat.noData') : t('libraryStat.minutes', { n: stage.minutes, samples: stage.samples }) }}</dd>
          </div>
        </dl>
      </section>

      <div class="two">
        <section class="card report-block">
          <h3 class="h3">{{ t('libraryStat.due') }}</h3>
          <p>{{ t('libraryStat.returnSnapshot', { upcoming: report.totals.upcoming, overdue: report.totals.overdue }) }}</p>
          <ul v-if="report.schedule.length" class="report-list">
            <li v-for="row in report.schedule" :key="row.day"><span>{{ date(row.day) }}</span><strong>{{ row.count }}</strong></li>
          </ul>
          <p v-if="report.overdueBooks.length" class="muted">{{ t('libraryStat.overdueBooks') }}</p>
          <ul v-if="report.overdueBooks.length" class="report-list">
            <li v-for="row in report.overdueBooks" :key="row.bookId"><span>{{ row.title }}</span><strong>{{ row.count }}</strong></li>
          </ul>
        </section>
        <section class="card report-block">
          <h3 class="h3">100 кітап</h3>
          <dl class="stages">
            <div v-for="key in ['marked', 'pending', 'confirmed']" :key="key">
              <dt>{{ t(`libraryStat.metrics.${key}`) }}</dt><dd>{{ formatNumber(report.totals[key]) }}</dd>
            </div>
          </dl>
          <p class="muted">{{ t('libraryStat.readingHint') }}</p>
        </section>
      </div>

      <section class="card report-block timeline">
        <h3 class="h3">{{ t('libraryStat.weeks') }}</h3>
        <template v-if="hasActivity">
          <div class="table-wrap timeline-wide" tabindex="0" :aria-label="t('libraryStat.weeks')">
            <table class="table">
              <thead><tr><th scope="col">{{ t('libraryStat.week') }}</th><th v-for="metric in trendMetrics" :key="metric" scope="col">{{ t(`libraryStat.metrics.${metric}`) }}</th></tr></thead>
              <tbody>
                <tr v-for="week in report.weeks" :key="week.week">
                  <th scope="row">{{ date(week.week) }}</th><td v-for="metric in trendMetrics" :key="metric">{{ week[metric] }}</td>
                </tr>
              </tbody>
            </table>
          </div>
          <div class="timeline-mobile">
            <details v-for="(week, index) in [...report.weeks].reverse()" :key="week.week" :open="index === 0">
              <summary>{{ date(week.week) }}</summary>
              <dl class="stages">
                <div v-for="metric in trendMetrics" :key="metric"><dt>{{ t(`libraryStat.metrics.${metric}`) }}</dt><dd>{{ week[metric] }}</dd></div>
              </dl>
            </details>
          </div>
        </template>
        <p v-else class="muted">{{ t('libraryStat.noData') }}</p>
      </section>
    </template>
  </section>
</template>

<script setup>
import { computed, onMounted, ref } from 'vue';
import { t, currentLocale } from '@/i18n';
import { get, errorMessage } from '@/services/api';
import { session } from '@/stores/session';
import { schoolDateLabel, schoolDay, shiftDay } from '@/lib/schoolCalendar';
import { downloadCsv } from '@/lib/csv';

const currentDay = schoolDay(Date.now(), session.school?.utcOffset);
const from = ref(shiftDay(currentDay, -27));
const to = ref(currentDay);
const book = ref('');
const lang = ref('');
const applied = ref({ book: '', lang: '' });
const report = ref(null);
const loading = ref(false);
const error = ref('');
const trendMetrics = ['booked', 'issued', 'returned', 'expired', 'marked', 'confirmed'];
const appliedLabel = computed(() => [applied.value.book, applied.value.lang && t(`libraryStat.languages.${applied.value.lang}`)].filter(Boolean).join(' · '));
const rankings = computed(() => [
  { key: 'topBookings', rows: report.value?.topBookings || [] },
  { key: 'topIssues', rows: report.value?.topIssues || [] },
]);
const hasActivity = computed(() => report.value?.weeks.some((week) => trendMetrics.some((metric) => week[metric] > 0)));
const date = (day) => schoolDateLabel(`${day}T12:00:00Z`, '+00:00', currentLocale.value);
const formatNumber = (n, percent = false) => new Intl.NumberFormat(
  { kz: 'kk-KZ', ru: 'ru-RU', en: 'en-GB' }[currentLocale.value],
  percent ? { style: 'percent', maximumFractionDigits: 1 } : {},
).format(n);

async function load() {
  loading.value = true;
  error.value = '';
  const requested = { book: book.value, lang: lang.value };
  try {
    report.value = await get('admin/library-statistics', { from: from.value, to: to.value, book: requested.book, language: requested.lang });
    applied.value = requested;
  } catch (err) { error.value = errorMessage(err, currentLocale.value); }
  finally { loading.value = false; }
}

function exportReport() {
  const r = report.value;
  const metric = (key) => t(`libraryStat.metrics.${key}`);
  const rows = [
    { section: t('libraryStat.title'), item: t('libraryStat.period'), result: `${r.from} – ${r.to}` },
    ...(appliedLabel.value ? [{ section: t('libraryStat.title'), item: t('libraryStat.filters'), result: appliedLabel.value }] : []),
    ...(r.limited ? [{ section: t('libraryStat.title'), item: t('libraryStat.limited'), result: '' }] : []),
    ...Object.entries(r.totals).map(([key, value]) => ({
      section: t('libraryStat.title'), item: metric(key),
      result: key === 'expiredShare' && value !== null ? formatNumber(value, true) : value ?? '',
    })),
    ...rankings.value.flatMap((block) => block.rows.map((row) => ({ section: t(`libraryStat.${block.key}`), item: row.title, result: row.count }))),
    ...r.demand.map((row) => ({ section: t('libraryStat.demand'), item: row.title, result: t('waitlist.summary', row) })),
    ...Object.entries(r.delays).map(([key, row]) => ({
      section: t('libraryStat.stages'), item: t(`libraryStat.delay.${key}`),
      result: row.minutes === null ? '' : t('libraryStat.minutes', { n: row.minutes, samples: row.samples }),
    })),
    ...r.weeks.flatMap((row) => trendMetrics.map((key) => ({ section: row.week, item: metric(key), result: row[key] }))),
    ...r.schedule.map((row) => ({ section: t('libraryStat.due'), item: row.day, result: row.count })),
    ...r.overdueBooks.map((row) => ({ section: t('libraryStat.overdueBooks'), item: row.title, result: row.count })),
  ];
  const cell = (value) => typeof value === 'string' && /^[\s]*[=+@-]/.test(value) ? `'${value}` : value;
  downloadCsv(`library-${r.from}-${r.to}.csv`, rows, ['section', 'item', 'result'].map((key) => ({
    label: t(`libraryStat.csv.${key}`), value: (row) => cell(row[key]),
  })));
}

onMounted(load);
</script>

<style scoped>
.library-report { display: grid; gap: 16px; min-width: 0; }
.report-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
.filters { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 160px), 1fr)); align-items: end; gap: 10px; }
.filters .field { margin: 0; min-width: 0; }
.filters .input, .filters .select { min-width: 0; width: 100%; }
.metrics, .two { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 185px), 1fr)); gap: 12px; }
.two { grid-template-columns: repeat(auto-fit, minmax(min(100%, 330px), 1fr)); }
.metric { display: grid; gap: 4px; }
.metric strong { font-size: var(--fs-2xl); line-height: 1.1; }
.report-block { display: grid; gap: 10px; min-width: 0; }
.report-list, .stages { display: grid; gap: 8px; padding: 0; margin: 0; }
.report-list li, .stages > div { display: flex; justify-content: space-between; gap: 8px 14px; flex-wrap: wrap; padding-block: 6px; border-bottom: 1px solid var(--line); }
.ranking-list li { display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: baseline; overflow-wrap: anywhere; }
.stages dt { color: var(--text-2); }
.stages dd { margin: 0; }
.demand-row { overflow-wrap: anywhere; }
.timeline .table-wrap { min-width: 0; max-width: 100%; overflow-x: auto; }
.timeline .table { min-width: 630px; }
.timeline-mobile { display: none; }
.timeline-mobile summary { cursor: pointer; font-weight: 650; }
@media (max-width: 620px) {
  .timeline-wide { display: none; }
  .timeline-mobile { display: grid; gap: 10px; }
  .timeline-mobile .stages { margin: 6px 0 12px; }
}
@media (max-width: 420px) {
  .metrics { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .filters { grid-template-columns: 1fr 1fr; }
  .filters button { grid-column: 1 / -1; }
}
</style>
