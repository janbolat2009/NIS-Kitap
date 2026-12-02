<template>
  <div class="page container quiz-result">
    <div v-if="loading" class="card skeleton-card" aria-hidden="true"><span class="skeleton sk-line" /><span class="skeleton sk-block" /></div>

    <div v-else-if="fatal" class="notice notice-warning" role="alert">
      <p>{{ fatal }}</p>
      <router-link to="/quiz" class="btn btn-secondary btn-sm">{{ t('quiz.back') }}</router-link>
    </div>

    <template v-else-if="view">
      <header class="head">
        <div>
          <span class="eyebrow">{{ workTitle }}</span>
          <h1 class="page-title">{{ t('quiz.result.title') }}</h1>
          <p class="muted">{{ view.firstName }} {{ view.lastName }} · {{ view.className }} · {{ view.shanyrakName }}</p>
        </div>
        <span class="badge status" :class="statusClass">{{ t(`quiz.result.status.${view.status}`) }}</span>
      </header>

      <div aria-live="polite">
        <p v-if="view.excluded" class="notice notice-danger">{{ t('quiz.result.excluded') }}</p>
        <p v-if="view.duplicatePending" class="notice notice-warning">{{ t('quiz.result.duplicatePending') }}</p>
        <p v-if="view.gradingStatus === 'waiting_references'" class="notice notice-info">{{ t('quiz.result.waitingReferences') }}</p>
        <p v-else-if="view.status === 'grading'" class="notice notice-info">
          <span class="spinner" aria-hidden="true" /> {{ (view.gradingStatus === 'retry' ? t('quiz.result.gradingDelayed') : t('quiz.result.gradingNow')) }}
        </p>
        <p v-else-if="view.status === 'grading_error'" class="notice notice-warning">{{ t('quiz.result.gradingDelayed') }}</p>
        <p v-else-if="view.status === 'needs_review'" class="notice notice-warning">{{ t('quiz.result.needsReview') }}</p>
        <p v-if="view.provisional" class="provisional">{{ t('quiz.result.provisional') }}</p>
        <p v-else class="final">{{ t('quiz.result.final') }}</p>
      </div>

      <section class="stats" :aria-label="t('quiz.result.title')">
        <div class="stat big">
          <span class="stat-label">{{ t('quiz.result.total') }}</span>
          <strong class="tabular">{{ view.totalScore ?? view.mcqScore }}<small> / {{ view.maxScore }}</small></strong>
          <span v-if="view.totalScore === null" class="muted small">+ {{ t('quiz.result.openPart').toLowerCase() }}: {{ t('quiz.result.pending') }}</span>
        </div>
        <div class="stat">
          <span class="stat-label">{{ t('quiz.result.mcqPart') }}</span>
          <strong class="tabular">{{ view.mcqScore }}<small> / {{ view.mcqMax }}</small></strong>
        </div>
        <div class="stat">
          <span class="stat-label">{{ t('quiz.result.openPart') }}</span>
          <strong v-if="view.openScore !== null" class="tabular">{{ view.openScore }}<small> / {{ view.openMax }}</small></strong>
          <strong v-else class="pending">{{ t('quiz.result.pending') }}</strong>
        </div>
        <div class="stat">
          <span class="stat-label">{{ t('quiz.result.percent') }}</span>
          <strong class="tabular">{{ view.percent === null ? '—' : `${view.percent}%` }}</strong>
        </div>
        <div class="stat">
          <span class="stat-label">{{ t('quiz.result.time') }}</span>
          <strong class="tabular">{{ view.timeSpentSec === null ? '—' : formatClock(view.timeSpentSec * 1000) }}</strong>
          <span v-if="view.finalizedBy" class="muted small">{{ t(`quiz.result.finishedBy.${view.finalizedBy}`) }}</span>
        </div>
        <div class="stat">
          <span class="stat-label">{{ t('quiz.result.rank') }}</span>
          <strong v-if="view.rank" class="tabular">{{ t('quiz.result.rankOf', { rank: view.rank, n: view.participants }) }}</strong>
          <span v-else class="muted small">{{ t('quiz.result.rankLater') }}</span>
        </div>
      </section>

      <p v-if="view.openBand" class="band"><span class="muted">{{ t('quiz.result.band') }}:</span> {{ view.openBand.text }}</p>

      <div class="links">
        <router-link :to="`/quiz/${view.workId}/ranking`" class="btn btn-primary">{{ t('quiz.result.toRanking') }}</router-link>
        <router-link :to="`/quiz/${view.workId}`" class="btn btn-secondary">{{ view.retakeAllowed ? t('quiz.result.startAgain') : t('quiz.result.toQuiz') }}</router-link>
      </div>
      <p v-if="view.retakeAllowed" class="notice notice-info">{{ t('quiz.result.retakeAllowed') }}</p>

      <section class="answers">
        <h2 class="section-title">{{ t('quiz.result.answers') }}</h2>
        <p v-if="!view.reveal" class="muted small">{{ t('quiz.result.hiddenAnswers') }}</p>
        <ol class="list">
          <li v-for="q in view.questions" :key="q.id" class="card item">
            <p class="q"><b>{{ q.number }}.</b> {{ q.prompt }}</p>
            <template v-if="q.type === 'mcq'">
              <p class="a" :class="mcqClass(q)">
                <span class="muted">{{ t('quiz.result.yourAnswer') }}:</span>
                {{ optionText(q, view.answers[q.id]) }}
              </p>
              <p v-if="view.reveal" class="a"><span class="muted">{{ t('quiz.result.correct') }}:</span> {{ optionText(q, view.reveal.mcq[q.id]) }}</p>
            </template>
            <template v-else>
              <p class="a open-answer"><span class="muted">{{ t('quiz.result.yourAnswer') }}:</span> {{ view.answers[q.id] || t('quiz.result.noAnswer') }}</p>
              <p v-if="view.open[q.id]" class="score">
                <span class="badge" :class="scoreBadge(view.open[q.id].score)">{{ openPoints(view.open[q.id].score) }} / {{ openPoints(2) }}</span>
                <span v-if="view.open[q.id].manual" class="muted small">{{ t('quiz.result.manual') }}</span>
              </p>
              <p v-if="view.open[q.id]?.feedback" class="feedback"><span class="muted">{{ t('quiz.result.feedback') }}:</span> {{ view.open[q.id].feedback }}</p>
              <p v-if="view.reveal?.references?.[q.id]" class="feedback"><span class="muted">{{ t('quiz.result.reference') }}:</span> {{ view.reveal.references[q.id] }}</p>
            </template>
          </li>
        </ol>
      </section>
    </template>
  </div>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { t } from '@/i18n';
import { formatClock, openPoints } from '@/lib/quiz';
import { listWorks, loadAttempt, quizError, requestGrading } from '@/services/quizService';

const route = useRoute();
const router = useRouter();
const attemptId = String(route.params.attemptId || '');
const view = ref(null);
const workTitle = ref('');
const loading = ref(true);
const fatal = ref('');
let timer = null;
let polls = 0;
let lastGradeAsk = 0;

const statusClass = computed(() => ({
  graded: 'badge-success', needs_review: 'badge-warning', grading: 'badge-info', submitted: 'badge-info', grading_error: 'badge-warning',
}[view.value?.status] || ''));

function optionText(q, id) {
  if (!id) return t('quiz.result.noAnswer');
  const o = q.options.find((x) => x.id === id);
  return o ? `${o.id}) ${o.text}` : id;
}
function mcqClass(q) {
  if (!view.value.reveal) return '';
  return view.value.answers[q.id] === view.value.reveal.mcq[q.id] ? 'right' : 'wrong';
}
const scoreBadge = (s) => (s === 2 ? 'badge-success' : s === 1 ? 'badge-warning' : 'badge-danger');

// How soon to look again: fast while the check runs, slow while waiting for
// the teacher (model answers, manual review), not at all once it is final.
function nextDelay(v) {
  if (v.status === 'graded' && !v.duplicatePending) return 0;
  if (v.status === 'grading') return polls < 20 ? 4000 : 15000;
  return 30000;
}

async function refresh() {
  try {
    const now = Date.now();
    let data;
    // Ask the server to run the check of this attempt (it decides if one is due
    // and never runs two at once); otherwise just read the state.
    if (['grading', 'submitted'].includes(view.value?.status) && view.value.gradingStatus !== 'waiting_references' && now - lastGradeAsk > 20000) {
      lastGradeAsk = now;
      data = await requestGrading(attemptId);
    } else {
      data = await loadAttempt(attemptId);
    }
    if (data.status === 'in_progress') {
      router.replace(`/quiz/attempt/${attemptId}`);
      return;
    }
    view.value = data;
  } catch (err) {
    if (!view.value) fatal.value = err.code === 'attempt_not_found' ? t('quiz.result.notFound') : quizError(err);
  }
  polls += 1;
  const delay = view.value ? nextDelay(view.value) : 0;
  if (delay) timer = setTimeout(refresh, delay);
}

onMounted(async () => {
  try {
    const [data, works] = await Promise.all([loadAttempt(attemptId), listWorks().catch(() => null)]);
    if (data.status === 'in_progress') {
      router.replace(`/quiz/attempt/${attemptId}`);
      return;
    }
    view.value = data;
    workTitle.value = works?.works.find((w) => w.id === data.workId)?.title || '';
    const delay = nextDelay(data);
    if (delay) timer = setTimeout(refresh, data.status === 'grading' ? 300 : delay);
  } catch (err) {
    fatal.value = err.code === 'attempt_not_found' ? t('quiz.result.notFound') : quizError(err);
  } finally {
    loading.value = false;
  }
});
onBeforeUnmount(() => clearTimeout(timer));
</script>

<style scoped>
.quiz-result { display: grid; gap: 16px; max-width: 920px; }
.head { display: flex; justify-content: space-between; align-items: flex-start; gap: 16px; flex-wrap: wrap; }
.head .page-title { margin: 4px 0; }
.head p { margin: 0; }
.status { font-size: 14px; }
.provisional { margin: 0; font-weight: 600; color: var(--warning); }
.final { margin: 0; font-weight: 600; color: var(--success); }
.stats { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; }
.stat { padding: 14px 16px; border-radius: 14px; background: var(--surface); border: 1px solid var(--line); display: grid; gap: 4px; align-content: start; }
.stat.big { grid-row: span 2; background: var(--accent-soft); border-color: transparent; }
.stat-label { font-size: 13px; color: var(--text-2); }
.stat strong { font-size: 24px; line-height: 1.2; }
.stat.big strong { font-size: 44px; }
.stat small { font-size: 0.5em; color: var(--text-3); font-weight: 500; }
.stat .pending { font-size: 16px; color: var(--text-3); font-weight: 500; }
.small { font-size: 13px; }
.band { margin: 0; }
.links { display: flex; flex-wrap: wrap; gap: 8px; }
.answers { display: grid; gap: 10px; }
.list { list-style: none; margin: 0; padding: 0; display: grid; gap: 10px; }
.item { padding: 14px 16px; display: grid; gap: 6px; }
.item p { margin: 0; line-height: 1.5; }
.q { font-weight: 500; }
.a.right { color: var(--success); }
.a.wrong { color: var(--danger); }
.open-answer { white-space: pre-wrap; overflow-wrap: anywhere; }
.score { display: flex; align-items: center; gap: 8px; }
.feedback { font-size: 14px; color: var(--text-2); }
.notice .spinner { display: inline-block; vertical-align: -2px; margin-right: 6px; }
.skeleton-card { display: grid; gap: 12px; padding: 18px; }
.sk-line { height: 18px; border-radius: 6px; width: 50%; }
.sk-block { height: 220px; border-radius: 10px; }
@media (max-width: 640px) {
  .stats { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .stat.big { grid-column: span 2; grid-row: auto; }
}
</style>
