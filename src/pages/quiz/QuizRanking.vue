<template>
  <div class="page container quiz-ranking">
    <router-link :to="`/quiz/${workId}`" class="back">← {{ work?.title || t('quiz.back') }}</router-link>
    <header class="page-head">
      <div>
        <h1 class="page-title">{{ t('quiz.ranking.title') }}</h1>
        <p v-if="work" class="page-lead">{{ work.title }}<template v-if="work.author"> · {{ work.author }}</template></p>
      </div>
      <label v-if="runs.length > 1" class="field run-pick">
        <span class="label">{{ t('quiz.ranking.run') }}</span>
        <select v-model="runId" class="select">
          <option v-for="r in runs" :key="r.id" :value="r.id">{{ r.title || r.id }}</option>
        </select>
      </label>
    </header>

    <div v-if="loading" class="card skeleton-card" aria-hidden="true"><span class="skeleton sk-line" /><span class="skeleton sk-block" /></div>
    <div v-else-if="error" class="notice notice-warning" role="alert">
      <p>{{ error }}</p>
      <button type="button" class="btn btn-secondary btn-sm" @click="load">{{ t('common.retry') }}</button>
    </div>
    <p v-else-if="!runId" class="empty">{{ t('quiz.ranking.noRuns') }}</p>

    <template v-else>
      <p class="live muted" role="status">
        <span class="dot" aria-hidden="true" /> {{ t('quiz.ranking.live') }}
        <template v-if="board?.updatedAt"> · {{ t('quiz.ranking.updated', { at: fmtTime(board.updatedAt) }) }}</template>
      </p>
      <p v-if="totals.participants" class="summary">{{ t('quiz.ranking.summary', { n: totals.participants, avg: fmtNum(totals.avg), pct: fmtNum(totals.avgPercent) }) }}</p>

      <section class="charts" :aria-label="t('quiz.ranking.title')">
        <div class="card chart"><ScoreBars :title="t('quiz.ranking.chartClasses')" :unit="unitLabel" :data="classBars" :empty-text="t('quiz.ranking.empty')" /></div>
        <div class="card chart"><ScoreBars :title="t('quiz.ranking.chartShanyraks')" :unit="unitLabel" :data="shanyrakBars" :empty-text="t('quiz.ranking.empty')" /></div>
        <div class="card chart"><ScoreHistogram :title="t('quiz.ranking.chartDistribution')" :unit="t('quiz.ranking.studentsUnit')" :axis-label="t('quiz.ranking.pointsUnit')" :data="histogram" :empty-text="t('quiz.ranking.empty')" /></div>
      </section>

      <div class="controls">
        <div class="tabs" role="tablist" :aria-label="t('quiz.ranking.title')">
          <button v-for="v in ['students', 'classes', 'shanyraks']" :key="v" type="button" role="tab" class="tab" :aria-selected="view === v" @click="view = v">{{ t(`quiz.ranking.${v}`) }}</button>
        </div>
        <div class="filters">
          <div v-if="view !== 'students'" class="seg" role="group" :aria-label="t('quiz.ranking.mode')">
            <button type="button" class="btn btn-sm" :class="mode === 'sum' ? 'btn-primary' : 'btn-secondary'" :aria-pressed="mode === 'sum'" @click="mode = 'sum'">{{ t('quiz.ranking.sum') }}</button>
            <button type="button" class="btn btn-sm" :class="mode === 'avg' ? 'btn-primary' : 'btn-secondary'" :aria-pressed="mode === 'avg'" @click="mode = 'avg'">{{ t('quiz.ranking.avg') }}</button>
          </div>
          <input v-model.trim="search" type="search" class="input" :placeholder="t('quiz.ranking.search')" :aria-label="t('quiz.ranking.search')" />
          <select v-if="view !== 'shanyraks'" v-model="classFilter" class="select" :aria-label="t('quiz.ranking.allClasses')">
            <option value="">{{ t('quiz.ranking.allClasses') }}</option>
            <option v-for="c in board?.classes || []" :key="c.id" :value="c.id">{{ c.name }}</option>
          </select>
          <select v-model="shanyrakFilter" class="select" :aria-label="t('quiz.ranking.allShanyraks')">
            <option value="">{{ t('quiz.ranking.allShanyraks') }}</option>
            <option v-for="s in board?.shanyraks || []" :key="s.id" :value="s.id">{{ s.name }}</option>
          </select>
        </div>
      </div>

      <p v-if="!totals.participants" class="empty">{{ t('quiz.ranking.empty') }}</p>
      <p v-else-if="!rows.length" class="empty">{{ t('quiz.ranking.noMatch') }}</p>

      <div v-else-if="view === 'students'" class="table-wrap">
        <table class="table">
          <thead>
            <tr>
              <th scope="col" class="num">{{ t('quiz.ranking.place') }}</th>
              <th scope="col">{{ t('quiz.ranking.name') }}</th>
              <th scope="col">{{ t('quiz.result.class') }}</th>
              <th scope="col" class="hide-sm">{{ t('quiz.result.shanyrak') }}</th>
              <th scope="col" class="num hide-sm">{{ t('quiz.ranking.mcq', { n: mcqMax }) }}</th>
              <th scope="col" class="num hide-sm">{{ t('quiz.ranking.open', { n: openMax }) }}</th>
              <th scope="col" class="num">{{ t('quiz.ranking.total', { n: maxScore }) }}</th>
              <th scope="col" class="num hide-sm">{{ t('quiz.ranking.percent') }}</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="s in rows" :key="s.pid" :class="{ mine: s.pid === myPid }" :aria-current="s.pid === myPid ? 'true' : undefined">
              <td class="num tabular"><span class="rank" :class="`r${s.rank}`">{{ s.rank }}</span></td>
              <td>{{ s.name }} <span v-if="s.pid === myPid" class="badge badge-info">{{ t('quiz.ranking.me') }}</span></td>
              <td>{{ s.className }}</td>
              <td class="hide-sm">{{ s.shanyrakName }}</td>
              <td class="num tabular hide-sm">{{ s.mcq }}</td>
              <td class="num tabular hide-sm">{{ s.open }}</td>
              <td class="num tabular"><b>{{ s.total }}</b></td>
              <td class="num tabular hide-sm">{{ fmtNum(s.percent) }}</td>
            </tr>
          </tbody>
        </table>
      </div>

      <div v-else class="table-wrap">
        <table class="table">
          <thead>
            <tr>
              <th scope="col" class="num">{{ t('quiz.ranking.place') }}</th>
              <th scope="col">{{ view === 'classes' ? t('quiz.result.class') : t('quiz.result.shanyrak') }}</th>
              <th v-if="view === 'classes'" scope="col" class="hide-sm">{{ t('quiz.result.shanyrak') }}</th>
              <th v-else scope="col" class="num hide-sm">{{ t('quiz.ranking.classesCount') }}</th>
              <th scope="col" class="num">{{ t('quiz.ranking.participants') }}</th>
              <th scope="col" class="num" :class="{ key: mode === 'sum' }">{{ t('quiz.ranking.sum') }}</th>
              <th scope="col" class="num" :class="{ key: mode === 'avg' }">{{ t('quiz.ranking.avgShort') }}</th>
              <th scope="col" class="num hide-sm">%</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="g in rows" :key="g.id" :class="{ mine: g.id === (view === 'classes' ? myClassId : myShanyrakId) }">
              <td class="num tabular"><span class="rank" :class="`r${mode === 'sum' ? g.rankSum : g.rankAvg}`">{{ mode === 'sum' ? g.rankSum : g.rankAvg }}</span></td>
              <td>{{ g.name }}</td>
              <td v-if="view === 'classes'" class="hide-sm">{{ g.shanyrakName }}</td>
              <td v-else class="num tabular hide-sm">{{ g.classes }}</td>
              <td class="num tabular">{{ g.participants }}</td>
              <td class="num tabular" :class="{ key: mode === 'sum' }">{{ g.sum }}</td>
              <td class="num tabular" :class="{ key: mode === 'avg' }">{{ fmtNum(g.avg) }}</td>
              <td class="num tabular hide-sm">{{ fmtNum(g.avgPercent) }}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <p class="muted small">{{ t('quiz.ranking.note') }}</p>
    </template>
  </div>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { currentLocale, t } from '@/i18n';
import { inBin } from '@/lib/quiz';
import ScoreBars from '@/components/charts/ScoreBars.vue';
import ScoreHistogram from '@/components/charts/ScoreHistogram.vue';
import { listWorks, loadAttempt, quizError, storedAttemptForRun, watchBoard } from '@/services/quizService';

const route = useRoute();
const router = useRouter();
const workId = String(route.params.workId || '');
const work = ref(null);
const runs = ref([]);
const runId = ref('');
const board = ref(null);
const loading = ref(true);
const error = ref('');
const view = ref(['students', 'classes', 'shanyraks'].includes(route.query.tab) ? route.query.tab : 'students');
const mode = ref(route.query.mode === 'avg' ? 'avg' : 'sum');
const search = ref('');
const classFilter = ref('');
const shanyrakFilter = ref('');
const mine = ref(null);
let unsubscribe = null;

const myPid = computed(() => mine.value?.publicId || '');
const myClassId = computed(() => board.value?.students?.find((s) => s.pid === myPid.value)?.classId || '');
const myShanyrakId = computed(() => board.value?.students?.find((s) => s.pid === myPid.value)?.shanyrakId || '');
const totals = computed(() => board.value?.totals || { participants: 0, avg: 0, avgPercent: 0 });
const maxScore = computed(() => work.value?.maxScore || 10);
const mcqMax = computed(() => work.value?.mcqCount ?? 10);
const openMax = computed(() => (work.value?.openCount ?? 10) * 0.5);
const unitLabel = computed(() => (mode.value === 'avg' ? `${t('quiz.ranking.avg').toLowerCase()}, ${t('quiz.ranking.pointsUnit')}` : t('quiz.ranking.pointsUnit')));

const locale = () => (currentLocale.value === 'kz' ? 'kk-KZ' : currentLocale.value === 'en' ? 'en-GB' : 'ru-RU');
const fmtNum = (n) => (Number.isInteger(n) ? String(n) : Number(n || 0).toLocaleString(locale(), { maximumFractionDigits: 1 }));
const fmtTime = (iso) => new Date(iso).toLocaleString(locale(), { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const matches = (name) => !search.value || String(name).toLocaleLowerCase().includes(search.value.toLocaleLowerCase());

// The server computes ranks; the page only filters and orders by the chosen measure.
const rows = computed(() => {
  const b = board.value;
  if (!b) return [];
  if (view.value === 'students') {
    return b.students.filter((s) => matches(s.name) && (!classFilter.value || s.classId === classFilter.value)
      && (!shanyrakFilter.value || s.shanyrakId === shanyrakFilter.value));
  }
  const list = view.value === 'classes'
    ? b.classes.filter((c) => matches(c.name) && (!classFilter.value || c.id === classFilter.value) && (!shanyrakFilter.value || c.shanyrakId === shanyrakFilter.value))
    : b.shanyraks.filter((s) => matches(s.name) && (!shanyrakFilter.value || s.id === shanyrakFilter.value));
  const key = mode.value === 'sum' ? 'rankSum' : 'rankAvg';
  return [...list].sort((a, c) => (a[key] - c[key]) || String(a.name).localeCompare(String(c.name), 'kk'));
});

function bars(list, mineId) {
  const key = mode.value === 'sum' ? 'rankSum' : 'rankAvg';
  return [...(list || [])].sort((a, c) => a[key] - c[key]).map((g) => ({
    id: g.id,
    label: g.name,
    value: mode.value === 'sum' ? g.sum : g.avg,
    mine: g.id === mineId,
    tip: `${g.name}: ${fmtNum(mode.value === 'sum' ? g.sum : g.avg)} ${t('quiz.ranking.pointsUnit')} · ${t('quiz.ranking.participants').toLowerCase()}: ${g.participants}`,
  }));
}
const classBars = computed(() => bars(board.value?.classes, myClassId.value));
const shanyrakBars = computed(() => bars(board.value?.shanyraks, myShanyrakId.value));
const histogram = computed(() => {
  const myTotal = board.value?.students?.find((s) => s.pid === myPid.value)?.total;
  return (board.value?.histogram || []).map((h) => ({
    label: t('quiz.ranking.bin', { from: h.from, to: h.to }),
    short: `${h.from}–${h.to}`,
    value: h.count,
    mine: myTotal !== undefined && inBin(myTotal, h.from, h.to),
  }));
});

function subscribe() {
  if (unsubscribe) unsubscribe();
  unsubscribe = null;
  board.value = null;
  mine.value = null;
  if (!runId.value) return;
  unsubscribe = watchBoard(runId.value, (data) => {
    board.value = data;
  }, () => {
    error.value = t('quiz.ranking.loadError');
  });
  const stored = storedAttemptForRun(runId.value);
  if (stored) loadAttempt(stored.attemptId).then((a) => { mine.value = a; }).catch(() => {});
}

async function load() {
  loading.value = true;
  error.value = '';
  try {
    const data = await listWorks();
    work.value = data.works.find((w) => w.id === workId) || null;
    runs.value = work.value?.runs || [];
    const wanted = String(route.query.run || '');
    runId.value = runs.value.some((r) => r.id === wanted) ? wanted : (work.value?.run?.id || runs.value[0]?.id || '');
    subscribe();
  } catch (err) {
    error.value = `${t('quiz.ranking.loadError')} ${quizError(err)}`;
  } finally {
    loading.value = false;
  }
}

watch(runId, (id, old) => {
  if (!old || id === old) return;
  router.replace({ query: { ...route.query, run: id } });
  subscribe();
});
watch(view, () => { classFilter.value = ''; });
onMounted(load);
onBeforeUnmount(() => unsubscribe && unsubscribe());
</script>

<style scoped>
.quiz-ranking { display: grid; gap: 16px; }
.back { color: var(--text-2); text-decoration: none; font-size: 14px; width: max-content; }
.page-head { display: flex; justify-content: space-between; align-items: flex-end; gap: 16px; flex-wrap: wrap; }
.run-pick { display: grid; gap: 4px; min-width: 220px; }
.live { margin: 0; display: flex; align-items: center; gap: 8px; font-size: 13px; }
.dot { width: 8px; height: 8px; border-radius: 50%; background: var(--success); }
.summary { margin: 0; font-weight: 600; }
.charts { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 320px), 1fr)); gap: 14px; }
.chart { padding: 16px; }
.controls { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 12px; }
.filters { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
.filters .input, .filters .select { min-width: 150px; }
.seg { display: flex; gap: 4px; }
.table td.num, .table th.num { text-align: right; }
.key { font-weight: 700; }
tr.mine td { background: var(--accent-soft); }
.rank { display: inline-grid; place-items: center; min-width: 28px; height: 28px; border-radius: 50%; font-weight: 700; }
.rank.r1 { background: #f2c94c; color: #3d2c00; }
.rank.r2 { background: #d5d9df; color: #2a2f36; }
.rank.r3 { background: #e0a46b; color: #3a1f05; }
.small { font-size: 13px; margin: 0; }
.skeleton-card { display: grid; gap: 12px; padding: 18px; }
.sk-line { height: 18px; border-radius: 6px; width: 40%; }
.sk-block { height: 220px; border-radius: 10px; }
@media (max-width: 640px) {
  .hide-sm { display: none; }
  .filters { width: 100%; }
  .filters .input, .filters .select { flex: 1 1 140px; min-width: 0; }
}
</style>
