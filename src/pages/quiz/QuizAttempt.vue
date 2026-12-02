<template>
  <div class="page container quiz-attempt">
    <div v-if="loading" class="card skeleton-card" aria-hidden="true"><span class="skeleton sk-line" /><span class="skeleton sk-block" /></div>

    <div v-else-if="fatal" class="notice notice-warning" role="alert">
      <p>{{ fatal }}</p>
      <router-link to="/quiz" class="btn btn-secondary btn-sm">{{ t('quiz.back') }}</router-link>
    </div>

    <template v-else-if="view">
      <header class="bar" :class="{ warn: remaining <= 300000, danger: remaining <= 60000 }">
        <div class="bar-title">
          <strong class="work-title">{{ workTitle }}</strong>
          <span class="muted who">{{ view.publicName }} · {{ view.className }}</span>
        </div>
        <div class="timer" role="timer" :aria-label="t('quiz.attempt.timeLeft')">
          <span class="visually-hidden">{{ t('quiz.attempt.timeLeft') }}</span>
          <span class="clock tabular" aria-hidden="true">{{ clock }}</span>
        </div>
        <p class="save" :class="saveState" role="status" aria-live="polite">
          <span class="dot" aria-hidden="true" />
          <span>{{ saveLabel }}</span>
          <button v-if="saveState === 'offline'" type="button" class="btn btn-ghost btn-sm" @click="flush">{{ t('quiz.attempt.retrySave') }}</button>
        </p>
        <div class="progress" :aria-label="t('quiz.attempt.answered', { n: progress.answered, total: progress.total })">
          <span class="progress-text tabular">{{ t('quiz.attempt.answered', { n: progress.answered, total: progress.total }) }}</span>
          <span class="progress-track" aria-hidden="true"><i :style="{ width: `${(progress.answered / Math.max(1, progress.total)) * 100}%` }" /></span>
        </div>
      </header>

      <p v-if="warning" class="notice" :class="remaining <= 60000 ? 'notice-danger' : 'notice-warning'" role="alert">{{ warning }}</p>
      <p v-if="restored" class="notice notice-info">{{ t('quiz.attempt.restoreDraft') }}</p>

      <div class="layout">
        <section v-if="question" class="card question" :aria-labelledby="`q-${question.id}`">
          <div class="q-head">
            <span class="badge" :class="question.type === 'mcq' ? 'badge-info' : 'badge-warm'">{{ question.type === 'mcq' ? t('quiz.attempt.mcq') : t('quiz.attempt.open') }}</span>
            <span class="muted tabular">{{ t('quiz.attempt.question', { n: index + 1, total: questions.length }) }}</span>
            <span class="muted points">{{ t('quiz.attempt.points', { n: question.type === 'mcq' ? 1 : 2 }) }}</span>
          </div>
          <h2 :id="`q-${question.id}`" class="prompt">{{ question.number }}. {{ question.prompt }}</h2>

          <fieldset v-if="question.type === 'mcq'" class="options" :disabled="locked">
            <legend class="visually-hidden">{{ question.prompt }}</legend>
            <label v-for="o in question.options" :key="o.id" class="option" :class="{ chosen: answers[question.id] === o.id }">
              <input type="radio" :name="question.id" :value="o.id" :checked="answers[question.id] === o.id" @change="setAnswer(question, o.id)" />
              <span class="letter" aria-hidden="true">{{ o.id }}</span>
              <span class="opt-text">{{ o.text }}</span>
            </label>
          </fieldset>

          <div v-else class="open">
            <p :id="`limit-${question.id}`" class="hint">{{ t('quiz.attempt.limit', { max: question.maxLength }) }}</p>
            <textarea
              :key="question.id"
              class="textarea"
              rows="7"
              :maxlength="question.maxLength"
              :value="answers[question.id] || ''"
              :placeholder="t('quiz.attempt.placeholder')"
              :disabled="locked"
              :aria-describedby="`limit-${question.id} count-${question.id}`"
              :aria-labelledby="`q-${question.id}`"
              @input="setAnswer(question, $event.target.value)"
            />
            <p :id="`count-${question.id}`" class="count tabular" :class="{ near: (answers[question.id] || '').length > question.maxLength * 0.9 }">
              {{ t('quiz.attempt.chars', { n: (answers[question.id] || '').length, max: question.maxLength }) }}
            </p>
          </div>

          <div class="q-actions">
            <button type="button" class="btn btn-secondary" :disabled="index === 0" @click="go(index - 1)">← {{ t('quiz.attempt.prev') }}</button>
            <button v-if="index < questions.length - 1" type="button" class="btn btn-primary" @click="go(index + 1)">{{ t('quiz.attempt.next') }} →</button>
            <button v-else type="button" class="btn btn-primary" :disabled="locked" @click="confirmOpen = true">{{ t('quiz.attempt.finish') }}</button>
          </div>
        </section>

        <aside class="card nav" :aria-label="t('quiz.attempt.navTitle')">
          <h2 class="nav-title">{{ t('quiz.attempt.navTitle') }}</h2>
          <ol class="grid">
            <li v-for="(q, i) in questions" :key="q.id">
              <button
                type="button"
                class="num tabular"
                :class="stateOf(q, i)"
                :aria-current="i === index ? 'step' : undefined"
                :aria-label="`${q.number}: ${t(`quiz.attempt.legend${stateLabel(q, i)}`)}`"
                @click="go(i)"
              >{{ q.number }}</button>
            </li>
          </ol>
          <ul class="legend">
            <li><i class="num current" aria-hidden="true" />{{ t('quiz.attempt.legendCurrent') }}</li>
            <li><i class="num answered" aria-hidden="true" />{{ t('quiz.attempt.legendAnswered') }}</li>
            <li><i class="num skipped" aria-hidden="true" />{{ t('quiz.attempt.legendSkipped') }}</li>
          </ul>
          <button type="button" class="btn btn-secondary btn-block" :disabled="locked" @click="confirmOpen = true">{{ t('quiz.attempt.finish') }}</button>
        </aside>
      </div>
    </template>

    <div v-if="confirmOpen" class="modal-backdrop" @click.self="confirmOpen = false">
      <div class="modal" role="dialog" aria-modal="true" aria-labelledby="confirm-title">
        <div class="modal-head"><h2 id="confirm-title">{{ t('quiz.attempt.confirmTitle') }}</h2></div>
        <p v-if="progress.unanswered" class="notice notice-warning">{{ t('quiz.attempt.confirmMissing', { n: progress.unanswered }) }}</p>
        <p v-else class="notice notice-success">{{ t('quiz.attempt.confirmAll') }}</p>
        <p class="muted">{{ t('quiz.attempt.confirmNote') }}</p>
        <div class="modal-actions">
          <button type="button" class="btn btn-secondary" @click="confirmOpen = false">{{ t('quiz.attempt.cancel') }}</button>
          <button type="button" class="btn btn-primary" :disabled="submitting" @click="finish('student')">{{ submitting ? t('quiz.attempt.submitting') : t('quiz.attempt.confirmBtn') }}</button>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, reactive, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { t } from '@/i18n';
import { answerProgress, formatClock, isAnswered } from '@/lib/quiz';
import { toast } from '@/stores/ui';
import {
  clearDraft, listWorks, loadAttempt, quizError, readDraft, saveAnswers, submitAttempt, writeDraft,
} from '@/services/quizService';

const route = useRoute();
const router = useRouter();
const attemptId = String(route.params.attemptId || '');

const view = ref(null);
const workTitle = ref('');
const loading = ref(true);
const fatal = ref('');
const answers = reactive({});
const index = ref(0);
const visited = reactive(new Set([0]));
const restored = ref(false);
const confirmOpen = ref(false);
const submitting = ref(false);
const locked = ref(false);

// ---- server clock: remaining time = expiresAt − (server time now) ----
let serverBase = 0; // server ms at perfBase
let perfBase = 0;
const nowTick = ref(0);
function syncClock(serverNowIso, sentAt) {
  const rtt = performance.now() - sentAt;
  serverBase = Date.parse(serverNowIso) + rtt / 2;
  perfBase = performance.now();
}
const serverNow = () => serverBase + (performance.now() - perfBase);
const expiresMs = computed(() => (view.value ? Date.parse(view.value.expiresAt) : 0));
const remaining = computed(() => {
  nowTick.value;  
  return Math.max(0, expiresMs.value - serverNow());
});
const clock = computed(() => formatClock(remaining.value));
const warning = computed(() => {
  if (!view.value || remaining.value <= 0) return '';
  if (remaining.value <= 60000) return t('quiz.attempt.warn1');
  if (remaining.value <= 300000) return t('quiz.attempt.warn5');
  return '';
});

const questions = computed(() => view.value?.questions || []);
const question = computed(() => questions.value[index.value] || null);
const progress = computed(() => answerProgress(questions.value, answers));

function stateLabel(q, i) {
  if (i === index.value) return 'Current';
  return isAnswered(q, answers[q.id]) ? 'Answered' : 'Skipped';
}
function stateOf(q, i) {
  return {
    current: i === index.value,
    answered: isAnswered(q, answers[q.id]),
    skipped: i !== index.value && visited.has(i) && !isAnswered(q, answers[q.id]),
  };
}
function go(i) {
  if (i < 0 || i >= questions.value.length) return;
  index.value = i;
  visited.add(i);
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

// ---- autosave ----
const saveState = ref('saved'); // saved | saving | offline
const saveLabel = computed(() => ({
  saved: t('quiz.attempt.saved'), saving: t('quiz.attempt.saving'), offline: t('quiz.attempt.offline'),
}[saveState.value]));
let seq = 0;
const dirty = new Set();
let inflight = false;
let again = false;
let debounce = null;
let retryTimer = null;

function setAnswer(q, value) {
  if (locked.value) return;
  answers[q.id] = value;
  dirty.add(q.id);
  seq += 1;
  writeDraft(attemptId, { seq, answers: { ...answers } });
  saveState.value = 'saving';
  clearTimeout(debounce);
  debounce = setTimeout(flush, q.type === 'mcq' ? 250 : 1200);
}

function pendingPatch() {
  const patch = {};
  for (const id of dirty) patch[id] = answers[id] ?? '';
  return patch;
}

async function flush() {
  clearTimeout(debounce);
  clearTimeout(retryTimer);
  if (locked.value || !dirty.size) {
    if (!dirty.size && saveState.value !== 'offline') saveState.value = 'saved';
    return;
  }
  if (inflight) {
    again = true;
    return;
  }
  inflight = true;
  const patch = pendingPatch();
  const sentSeq = seq;
  const sentAt = performance.now();
  saveState.value = 'saving';
  try {
    const res = await saveAnswers(attemptId, patch, sentSeq);
    syncClock(res.serverNow, sentAt);
    for (const [id, v] of Object.entries(patch)) if ((answers[id] ?? '') === v) dirty.delete(id);
    saveState.value = dirty.size ? 'saving' : 'saved';
  } catch (err) {
    if (err.code === 'attempt_closed') {
      lockAndLeave(true);
    } else if (err.status === 400) {
      toast(quizError(err), { type: 'error' });
      saveState.value = 'offline';
    } else {
      saveState.value = 'offline';
      retryTimer = setTimeout(flush, 5000);
    }
  } finally {
    inflight = false;
  }
  if (again || (dirty.size && saveState.value === 'saving')) {
    again = false;
    debounce = setTimeout(flush, 300);
  }
}

function lockAndLeave(timeUp) {
  locked.value = true;
  confirmOpen.value = false;
  clearDraft(attemptId);
  if (timeUp) toast(t('quiz.attempt.timeUp'), { type: 'info', timeout: 6000 });
  router.replace(`/quiz/result/${attemptId}`);
}

async function finish(by) {
  if (submitting.value) return;
  submitting.value = true;
  locked.value = true;
  clearTimeout(debounce);
  const patch = pendingPatch();
  for (let i = 0; i < 4; i += 1) {
    try {
      await submitAttempt(attemptId, Object.keys(patch).length ? patch : undefined, Object.keys(patch).length ? seq : undefined);
      lockAndLeave(by === 'timeout');
      return;
    } catch (err) {
      if (err.status && err.status < 500 && err.code !== 'rate_limited') {
        // Already closed or not accepted: the result page shows the server state.
        lockAndLeave(by === 'timeout');
        return;
      }
      await new Promise((r) => setTimeout(r, 1500 * (i + 1)));
    }
  }
  // Still no connection: the server closes the attempt at the deadline anyway.
  submitting.value = false;
  saveState.value = 'offline';
  if (by === 'timeout') lockAndLeave(true);
  else locked.value = false;
}

// ---- lifecycle ----
let ticker = null;
function tick() {
  nowTick.value += 1;
  if (view.value && !locked.value && remaining.value <= 0) finish('timeout');
}

function onOnline() {
  if (dirty.size) flush();
}
function onHide() {
  if (document.visibilityState === 'hidden' && dirty.size) flush();
}

onMounted(async () => {
  const sentAt = performance.now();
  try {
    const [data, works] = await Promise.all([loadAttempt(attemptId), listWorks().catch(() => null)]);
    syncClock(data.serverNow, sentAt);
    if (data.status !== 'in_progress') {
      router.replace(`/quiz/result/${attemptId}`);
      return;
    }
    view.value = data;
    workTitle.value = works?.works.find((w) => w.id === data.workId)?.title || '';
    Object.assign(answers, data.answers || {});
    seq = data.lastClientSeq || 0;
    // Answers typed while the connection was down are restored and sent again.
    const draft = readDraft(attemptId);
    if (draft && draft.seq > seq && draft.answers) {
      for (const [id, v] of Object.entries(draft.answers)) {
        if ((data.answers || {})[id] !== v) {
          answers[id] = v;
          dirty.add(id);
        }
      }
      seq = draft.seq;
      if (dirty.size) {
        restored.value = true;
        flush();
      }
    }
    const firstOpen = data.questions.findIndex((q) => !isAnswered(q, answers[q.id]));
    if (firstOpen > 0) go(firstOpen);
  } catch (err) {
    fatal.value = quizError(err);
  } finally {
    loading.value = false;
  }
  ticker = setInterval(tick, 250);
  window.addEventListener('online', onOnline);
  document.addEventListener('visibilitychange', onHide);
  window.addEventListener('pagehide', onHide);
});

onBeforeUnmount(() => {
  clearInterval(ticker);
  clearTimeout(debounce);
  clearTimeout(retryTimer);
  window.removeEventListener('online', onOnline);
  document.removeEventListener('visibilitychange', onHide);
  window.removeEventListener('pagehide', onHide);
  if (dirty.size && !locked.value) flush();
});
</script>

<style scoped>
.quiz-attempt { display: grid; gap: 14px; max-width: 1080px; }
.bar {
  position: sticky;
  top: calc(var(--header-h, 64px) + 6px);
  z-index: 5;
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  grid-template-areas: 'title timer' 'save progress';
  align-items: center;
  gap: 6px 16px;
  padding: 12px 16px;
  border-radius: 14px;
  background: var(--surface);
  border: 1px solid var(--line);
  box-shadow: var(--shadow-1);
}
.bar-title { grid-area: title; display: grid; min-width: 0; }
.work-title { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.who { font-size: 13px; }
.timer { grid-area: timer; justify-self: end; }
.clock { font-size: 28px; font-weight: 700; letter-spacing: 0.02em; }
.bar.warn .clock { color: var(--warning); }
.bar.danger .clock { color: var(--danger); }
.save { grid-area: save; margin: 0; display: flex; align-items: center; gap: 8px; font-size: 13px; color: var(--text-2); min-height: 28px; }
.dot { width: 8px; height: 8px; border-radius: 50%; background: var(--success); flex: none; }
.save.saving .dot { background: var(--warning); animation: pulse 1s infinite; }
.save.offline { color: var(--danger); }
.save.offline .dot { background: var(--danger); }
.progress { grid-area: progress; display: grid; gap: 4px; justify-items: end; min-width: 160px; }
.progress-text { font-size: 13px; color: var(--text-2); }
.progress-track { width: 100%; height: 6px; border-radius: 4px; background: var(--surface-2); overflow: hidden; }
.progress-track i { display: block; height: 100%; background: var(--accent); transition: width 0.3s; }

.layout { display: grid; grid-template-columns: minmax(0, 1fr) 260px; gap: 16px; align-items: start; }
.question { padding: 22px; display: grid; gap: 14px; }
.q-head { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; font-size: 14px; }
.points { margin-left: auto; }
.prompt { margin: 0; font-size: clamp(17px, 2.2vw, 20px); line-height: 1.45; font-weight: 600; }
.options { border: 0; margin: 0; padding: 0; display: grid; gap: 10px; }
.option {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr);
  align-items: center;
  gap: 12px;
  padding: 12px 14px;
  border: 1px solid var(--line);
  border-radius: 12px;
  cursor: pointer;
  background: var(--surface);
  transition: border-color 0.15s, background 0.15s;
  min-height: 52px;
}
.option:hover { border-color: var(--line-strong); }
.option:focus-within { outline: 2px solid var(--focus); outline-offset: 2px; }
.option.chosen { border-color: var(--accent); background: var(--accent-soft); }
.option input { position: absolute; opacity: 0; pointer-events: none; }
.letter { width: 30px; height: 30px; border-radius: 50%; display: grid; place-items: center; font-weight: 700; background: var(--surface-2); }
.chosen .letter { background: var(--accent); color: var(--on-accent); }
.opt-text { line-height: 1.4; }
.options:disabled .option { cursor: default; opacity: 0.7; }
.open { display: grid; gap: 6px; }
.hint { margin: 0; font-size: 13px; color: var(--text-3); }
.open .textarea { width: 100%; resize: vertical; min-height: 150px; font-size: 16px; line-height: 1.5; }
.count { margin: 0; font-size: 12px; color: var(--text-3); text-align: right; }
.count.near { color: var(--warning); }
.q-actions { display: flex; justify-content: space-between; gap: 10px; margin-top: 4px; }

.nav { padding: 16px; display: grid; gap: 12px; position: sticky; top: calc(var(--header-h, 64px) + 120px); }
.nav-title { margin: 0; font-size: 15px; }
.grid { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: repeat(5, 1fr); gap: 6px; }
.num {
  width: 100%;
  aspect-ratio: 1;
  min-height: 36px;
  display: grid;
  place-items: center;
  border-radius: 9px;
  border: 1px solid var(--line);
  background: var(--surface);
  color: var(--text-2);
  font-weight: 600;
  font-size: 13px;
  cursor: pointer;
}
.num.answered { background: var(--success-soft); border-color: var(--success); color: var(--success); }
.num.skipped { background: var(--warning-soft); border-color: var(--warning); color: var(--warning); }
.num.current { background: var(--accent); border-color: var(--accent); color: var(--on-accent); }
.legend { list-style: none; margin: 0; padding: 0; display: grid; gap: 6px; font-size: 12px; color: var(--text-2); }
.legend li { display: flex; align-items: center; gap: 8px; }
.legend .num { width: 16px; min-height: 16px; height: 16px; border-radius: 4px; cursor: default; }
.skeleton-card { display: grid; gap: 12px; padding: 18px; }
.sk-line { height: 18px; border-radius: 6px; width: 50%; }
.sk-block { height: 220px; border-radius: 10px; }
@keyframes pulse { 50% { opacity: 0.4; } }
@media (prefers-reduced-motion: reduce) { .save.saving .dot { animation: none; } }

@media (max-width: 860px) {
  .layout { grid-template-columns: 1fr; }
  .nav { position: static; }
  .grid { grid-template-columns: repeat(10, 1fr); }
}
@media (max-width: 560px) {
  .bar { top: calc(var(--header-h, 56px) + 4px); padding: 10px 12px; grid-template-areas: 'title timer' 'progress progress' 'save save'; }
  .clock { font-size: 24px; }
  .progress { justify-items: start; min-width: 0; }
  .question { padding: 16px; }
  .grid { grid-template-columns: repeat(5, 1fr); }
  .q-actions .btn { flex: 1; }
}
</style>
