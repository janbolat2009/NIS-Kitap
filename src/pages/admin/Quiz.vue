<template>
  <div class="quiz-admin">
    <div class="top">
      <div>
        <h2 class="section-title">Әдеби квиз</h2>
        <p class="muted small">Проведения, участники, проверка открытых ответов. Все изменения пишутся в <router-link to="/admin/reports">журнал действий</router-link>.</p>
      </div>
      <div class="top-actions">
        <button type="button" class="btn btn-secondary btn-sm" :disabled="busy" @click="processNow">Обработать очередь</button>
        <button type="button" class="btn btn-ghost btn-sm" :disabled="busy" @click="load()">Обновить</button>
      </div>
    </div>

    <p v-if="overview && !overview.graderConfigured" class="notice notice-warning">
      На сервере не задан ключ Gemini (GEMINI_API_KEY). Тестовая часть считается, открытые ответы ждут проверки: оцените их вручную или задайте ключ.
    </p>
    <p v-if="loadError" class="notice notice-danger">{{ loadError }}</p>

    <!-- Works and question banks -->
    <section v-for="w in overview?.works || []" :key="w.id" class="card block">
      <div class="block-head">
        <div>
          <h3>{{ w.title }} <span class="muted">· {{ w.author }}</span></h3>
          <p class="muted small">ID: {{ w.id }} · ссылка для QR: <code>{{ origin }}/quiz/{{ w.id }}</code></p>
        </div>
        <span v-if="!w.bank" class="badge badge-warning">Банк вопросов не загружен</span>
        <span v-else-if="w.bank.referencesApproved" class="badge badge-success">Эталоны утверждены</span>
        <span v-else class="badge badge-warning">Эталоны не утверждены</span>
      </div>
      <ul v-if="w.bank" class="kv">
        <li><span>Вопросов</span><b>{{ w.bank.questions }} ({{ w.bank.mcq }} тест + {{ w.bank.open }} откр.)</b></li>
        <li><span>Эталоны заполнены</span><b>{{ w.bank.referencesFilled }} / {{ w.bank.open }}</b></li>
        <li><span>Текст произведения</span><b>{{ w.bank.sourceTextLength ? `${w.bank.sourceTextLength} симв.` : 'не добавлен' }}</b></li>
        <li><span>Версия банка</span><b>{{ w.bank.version }}</b></li>
        <li v-if="w.bank.approvedBy"><span>Утвердил</span><b>{{ w.bank.approvedBy }}, {{ fmt(w.bank.approvedAt) }}</b></li>
      </ul>
      <p v-if="w.bank && !w.bank.referencesApproved" class="notice notice-info small">
        Пока эталоны не утверждены, открытые ответы не отправляются в Gemini: сданные работы ждут со статусом «Сдано», тестовая часть уже посчитана.
      </p>
      <div v-if="canManage" class="row-actions">
        <button type="button" class="btn btn-secondary btn-sm" @click="toggleImport(w.id)">{{ importFor === w.id ? 'Скрыть импорт' : (w.bank ? 'Обновить банк вопросов' : 'Загрузить банк вопросов') }}</button>
        <button v-if="w.bank" type="button" class="btn btn-secondary btn-sm" @click="openRefs(w.id)">{{ refsFor === w.id ? 'Скрыть эталоны' : 'Эталоны и критерии' }}</button>
      </div>

      <div v-if="importFor === w.id" class="sub">
        <p class="small muted">JSON формата <code>nis-kitap-quiz-bank/1</code> (файл <code>private/quiz-banks/…json</code>, в Git не хранится). Правильные ответы остаются только на сервере.</p>
        <input type="file" accept="application/json,.json" class="input" @change="readFile" />
        <textarea v-model="importJson" class="textarea mono" rows="6" placeholder="{ &quot;format&quot;: &quot;nis-kitap-quiz-bank/1&quot;, … }" />
        <button type="button" class="btn btn-primary btn-sm" :disabled="busy || !importJson" @click="doImport">Импортировать</button>
      </div>

      <div v-if="refsFor === w.id && refBank" class="sub refs">
        <p class="small muted">
          Эталон — краткий верный ответ по тексту произведения; варианты — другие допустимые формулировки (по одной в строке); опора — цитата или место в тексте.
          Не придумывайте факты: заполните по тексту. Утвердить можно, когда заполнены все {{ refQuestions.length }} эталонов.
        </p>
        <div v-for="q in refQuestions" :key="q.id" class="ref">
          <p class="q"><b>{{ q.number }}.</b> {{ q.prompt }}</p>
          <label class="field"><span class="label">Эталон</span><textarea v-model="refs[q.id].reference" class="textarea" rows="2" /></label>
          <div class="grid2">
            <label class="field"><span class="label">Допустимые варианты</span><textarea v-model="refs[q.id].accepted" class="textarea" rows="2" /></label>
            <label class="field"><span class="label">Опора в тексте</span><textarea v-model="refs[q.id].evidence" class="textarea" rows="2" /></label>
          </div>
        </div>
        <label class="field"><span class="label">Текст произведения или фрагменты (для проверки, до 120 000 символов)</span><textarea v-model="sourceText" class="textarea" rows="6" /></label>
        <div class="row-actions">
          <button type="button" class="btn btn-secondary btn-sm" :disabled="busy" @click="saveRefs(false)">Сохранить черновик</button>
          <button type="button" class="btn btn-primary btn-sm" :disabled="busy || !refsComplete" @click="saveRefs(true)">Сохранить и утвердить</button>
        </div>
      </div>
    </section>

    <!-- Runs -->
    <section class="card block">
      <div class="block-head">
        <h3>Проведения</h3>
        <select v-if="overview?.runs?.length" v-model="runId" class="select" aria-label="Проведение" @change="load(runId)">
          <option v-for="r in overview.runs" :key="r.id" :value="r.id">{{ r.title }} — {{ RUN_STATUS[r.status] || r.status }}</option>
        </select>
      </div>
      <div v-if="run" class="row-actions">
        <span class="badge" :class="run.status === 'open' ? 'badge-success' : ''">{{ RUN_STATUS[run.status] || run.status }}</span>
        <span class="muted small">Ответы показываются: {{ run.revealAnswers === 'never' ? 'никогда' : 'после закрытия' }}</span>
        <template v-if="canManage">
          <button v-if="run.status !== 'open'" type="button" class="btn btn-primary btn-sm" :disabled="busy" @click="setRun('open')">Открыть</button>
          <button v-else type="button" class="btn btn-secondary btn-sm" :disabled="busy" @click="setRun('closed')">Закрыть</button>
          <button type="button" class="btn btn-ghost btn-sm" :disabled="busy" @click="setReveal(run.revealAnswers === 'never' ? 'after_close' : 'never')">{{ run.revealAnswers === 'never' ? 'Показывать ответы после закрытия' : 'Не показывать ответы' }}</button>
        </template>
        <router-link :to="`/quiz/${run.workId}/ranking?run=${run.id}`" class="btn btn-ghost btn-sm" target="_blank">Публичный рейтинг</router-link>
      </div>
      <form v-if="canManage" class="new-run" @submit.prevent="createRun">
        <select v-model="newRun.workId" class="select" aria-label="Произведение">
          <option v-for="w in readyWorks" :key="w.id" :value="w.id">{{ w.title }}</option>
        </select>
        <input v-model.trim="newRun.title" class="input" placeholder="Название (например, 7-сыныптар, желтоқсан)" maxlength="120" />
        <select v-model="newRun.revealAnswers" class="select" aria-label="Показ ответов">
          <option value="after_close">Ответы после закрытия</option>
          <option value="never">Ответы не показывать</option>
        </select>
        <label class="check"><input v-model="newRun.open" type="checkbox" /> открыть сразу</label>
        <button type="submit" class="btn btn-secondary btn-sm" :disabled="busy || !newRun.workId">Новое проведение</button>
      </form>
      <p v-if="!readyWorks.length && canManage" class="muted small">Сначала загрузите банк вопросов.</p>
    </section>

    <!-- Participants -->
    <section v-if="run" class="card block">
      <div class="block-head">
        <h3>Участники <span class="muted">· {{ attempts.length }}</span></h3>
        <button type="button" class="btn btn-secondary btn-sm" :disabled="busy || !attempts.length" @click="exportCsv">CSV</button>
      </div>
      <ul class="chips">
        <li v-for="(n, s) in overview.counts" :key="s" class="chip">{{ STATUS[s] || s }}: {{ n }}</li>
        <li v-if="overview.board?.totals" class="chip">В рейтинге: {{ overview.board.totals.participants }}</li>
      </ul>
      <div class="filters">
        <input v-model.trim="q" class="input" type="search" placeholder="Поиск по имени или классу" />
        <select v-model="statusFilter" class="select" aria-label="Статус">
          <option value="">Все статусы</option>
          <option value="attention">Требуют внимания</option>
          <option v-for="(label, s) in STATUS" :key="s" :value="s">{{ label }}</option>
        </select>
      </div>
      <div class="table-wrap">
        <table class="table">
          <thead><tr><th>Участник</th><th>Класс / шаңырақ</th><th>Статус</th><th class="num">Тест</th><th class="num">Откр.</th><th class="num">Итого</th><th>Начал</th><th /></tr></thead>
          <tbody>
            <tr v-for="a in filtered" :key="a.id" :class="{ dim: a.excluded }">
              <td>{{ a.lastName }} {{ a.firstName }}
                <span v-if="a.excluded" class="badge badge-danger">исключён</span>
                <span v-if="a.duplicateReview === 'pending'" class="badge badge-warning">однофамилец?</span>
                <span v-if="a.retakeGranted" class="badge">пересдача</span>
              </td>
              <td>{{ a.className }}<div class="muted small">{{ a.shanyrakName }}</div></td>
              <td><span class="badge" :class="STATUS_CLASS[a.status]">{{ STATUS[a.status] || a.status }}</span>
                <div v-if="a.grading.status === 'waiting_references'" class="muted small">ждёт эталонов</div>
                <div v-else-if="a.grading.lastError" class="muted small">ошибка: {{ a.grading.lastError }} (попыток {{ a.grading.tries }})</div>
                <div v-if="a.needsReviewCount" class="muted small">на проверку: {{ a.needsReviewCount }}</div>
              </td>
              <td class="num tabular">{{ a.mcqScore ?? '—' }}</td>
              <td class="num tabular">{{ a.openScore ?? '—' }}</td>
              <td class="num tabular"><b>{{ a.totalScore ?? '—' }}</b></td>
              <td class="small">{{ fmt(a.startedAt) }}</td>
              <td><button type="button" class="btn btn-ghost btn-sm" @click="openAttempt(a.id)">Открыть</button></td>
            </tr>
          </tbody>
        </table>
      </div>
      <p v-if="!filtered.length" class="muted small">Нет участников.</p>
    </section>

    <!-- Attempt detail -->
    <div v-if="detail" class="modal-backdrop" @click.self="detail = null">
      <div class="modal wide" role="dialog" aria-modal="true" aria-labelledby="att-title">
        <div class="modal-head">
          <h2 id="att-title">{{ detail.attempt.lastName }} {{ detail.attempt.firstName }} · {{ detail.attempt.className }}</h2>
          <button type="button" class="btn btn-ghost btn-sm" @click="detail = null">Закрыть</button>
        </div>
        <p class="muted small">
          {{ STATUS[detail.attempt.status] }} · тест {{ detail.attempt.mcqScore ?? '—' }} · откр. {{ detail.attempt.openScore ?? '—' }} · итого {{ detail.attempt.totalScore ?? '—' }} ·
          время {{ detail.attempt.durationSec != null ? clock(detail.attempt.durationSec) : '—' }} · сдано: {{ detail.attempt.finalizedBy === 'timeout' ? 'по таймеру' : detail.attempt.finalizedBy === 'student' ? 'участником' : '—' }}
        </p>
        <p class="notice notice-info small">Оценки Gemini — подсказка для учителя. Выводы об авторстве или списывании система не делает.</p>

        <div v-if="canManage" class="actions-box">
          <label class="field"><span class="label">Комментарий (обязателен для любого изменения)</span><input v-model.trim="comment" class="input" maxlength="500" /></label>
          <div class="row-actions">
            <button v-if="['grading_error', 'needs_review', 'submitted'].includes(detail.attempt.status)" type="button" class="btn btn-secondary btn-sm" :disabled="busy" @click="act('regrade')">Проверить заново (Gemini)</button>
            <button v-if="detail.attempt.status === 'needs_review'" type="button" class="btn btn-primary btn-sm" :disabled="busy || !hasComment" @click="act('confirm')">Подтвердить баллы</button>
            <template v-if="detail.attempt.duplicateReview === 'pending'">
              <button type="button" class="btn btn-secondary btn-sm" :disabled="busy || !hasComment" @click="act('duplicate', { decision: 'approve' })">Разные люди — в рейтинг</button>
              <button type="button" class="btn btn-danger btn-sm" :disabled="busy || !hasComment" @click="act('duplicate', { decision: 'reject' })">Повтор — исключить</button>
            </template>
            <button type="button" class="btn btn-ghost btn-sm" :disabled="busy || !hasComment" @click="act('exclude', { excluded: !detail.attempt.excluded })">{{ detail.attempt.excluded ? 'Вернуть в рейтинг' : 'Исключить из рейтинга' }}</button>
            <button v-if="!detail.attempt.retakeGranted && detail.attempt.status !== 'in_progress'" type="button" class="btn btn-ghost btn-sm" :disabled="busy || !hasComment" @click="act('retake')">Разрешить пересдачу</button>
          </div>
        </div>

        <ol class="answers">
          <li v-for="q in detail.questions" :key="q.id" class="ans">
            <p class="q"><b>{{ q.number }}.</b> {{ q.prompt }}</p>
            <template v-if="q.type === 'mcq'">
              <p :class="detail.attempt.mcqResults[q.id] ? 'ok' : 'bad'">Ответ: {{ detail.attempt.answers[q.id] || '—' }} · верно: {{ q.correct }}</p>
            </template>
            <template v-else>
              <p class="pre">{{ detail.attempt.answers[q.id] || '— нет ответа —' }}</p>
              <p v-if="q.reference" class="muted small">Эталон: {{ q.reference }}</p>
              <div v-if="detail.attempt.open[q.id]" class="grade">
                <span class="badge" :class="badgeOf(detail.attempt.open[q.id].score)">{{ openPoints(detail.attempt.open[q.id].score) }} / {{ openPoints(2) }}</span>
                <span class="muted small">{{ SOURCE[detail.attempt.open[q.id].source] || detail.attempt.open[q.id].source }}</span>
                <span v-if="detail.attempt.open[q.id].needsReview" class="badge badge-warning">нужна проверка{{ detail.attempt.open[q.id].reviewReason ? `: ${detail.attempt.open[q.id].reviewReason}` : '' }}</span>
                <p v-if="detail.attempt.open[q.id].feedback" class="small">{{ detail.attempt.open[q.id].feedback }}</p>
              </div>
              <div v-if="canManage && detail.attempt.status !== 'in_progress'" class="set-score">
                <span class="small muted">Оценить вручную:</span>
                <button v-for="s in [0, 1, 2]" :key="s" type="button" class="btn btn-sm" :class="detail.attempt.open[q.id]?.score === s ? 'btn-primary' : 'btn-secondary'" :disabled="busy || !hasComment" @click="act('score', { questionId: q.id, score: s })">{{ openPoints(s) }}</button>
              </div>
            </template>
          </li>
        </ol>

        <div v-if="detail.attempt.manualLog?.length" class="log">
          <h3>Изменения</h3>
          <ul><li v-for="(m, i) in detail.attempt.manualLog" :key="i" class="small">{{ fmt(m.at) }} · {{ m.byEmail || m.byUid }} · {{ m.action }} · {{ m.comment }}</li></ul>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { computed, onMounted, reactive, ref } from 'vue';
import { session } from '@/stores/session';
import { toast } from '@/stores/ui';
import { get, post, errorMessage } from '@/services/api';
import { downloadCsv } from '@/lib/csv';
import { formatClock, openPoints } from '@/lib/quiz';

const STATUS = { in_progress: 'Проходит', submitted: 'Сдано', grading: 'Проверяется', graded: 'Проверено', needs_review: 'Нужна проверка', grading_error: 'Ошибка проверки' };
const STATUS_CLASS = { graded: 'badge-success', needs_review: 'badge-warning', grading_error: 'badge-danger', grading: 'badge-info', submitted: 'badge-info' };
const RUN_STATUS = { open: 'открыто', closed: 'закрыто', draft: 'черновик' };
const SOURCE = { gemini: 'Gemini', manual: 'вручную', empty: 'пустой ответ' };
const ERRORS = {
  bank_in_use: 'Банк уже используется в попытках: менять состав вопросов нельзя. Создайте новую работу или исправьте только тексты эталонов.',
  invalid_bank: 'Файл не прошёл проверку формата.',
  references_incomplete: 'Заполните эталоны всех открытых вопросов.',
  references_not_approved: 'Сначала утвердите эталоны.',
  run_already_open: 'Для этого произведения уже есть открытое проведение.',
  already_graded: 'Попытка уже проверена.',
  attempt_in_progress: 'Участник ещё проходит квиз.',
  scores_incomplete: 'Не у всех открытых ответов есть оценка.',
  already_decided: 'Решение уже принято.',
  quiz_not_ready: 'Банк вопросов не загружен.',
};

const origin = window.location.origin;
const canManage = computed(() => session.permissions.includes('quiz.manage'));
const overview = ref(null);
const loadError = ref('');
const busy = ref(false);
const runId = ref('');
const q = ref('');
const statusFilter = ref('');
const importFor = ref('');
const importJson = ref('');
const refsFor = ref('');
const refBank = ref(null);
const refs = reactive({});
const sourceText = ref('');
const detail = ref(null);
const comment = ref('');
const newRun = reactive({ workId: '', title: '', revealAnswers: 'after_close', open: true });

const run = computed(() => overview.value?.runs.find((r) => r.id === overview.value.runId) || null);
const attempts = computed(() => overview.value?.attempts || []);
const readyWorks = computed(() => (overview.value?.works || []).filter((w) => w.bank));
const refQuestions = computed(() => (refBank.value?.questions || []).filter((x) => x.type === 'open'));
const refsComplete = computed(() => refQuestions.value.every((x) => (refs[x.id]?.reference || '').trim().length >= 3));
const hasComment = computed(() => comment.value.length >= 3);
const filtered = computed(() => attempts.value.filter((a) => {
  const text = `${a.lastName} ${a.firstName} ${a.className} ${a.shanyrakName}`.toLowerCase();
  if (q.value && !text.includes(q.value.toLowerCase())) return false;
  if (statusFilter.value === 'attention') return ['needs_review', 'grading_error'].includes(a.status) || a.duplicateReview === 'pending';
  return !statusFilter.value || a.status === statusFilter.value;
}));

const fmt = (iso) => (iso ? new Date(iso).toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '—');
const clock = (sec) => formatClock(sec * 1000);
const badgeOf = (s) => (s === 2 ? 'badge-success' : s === 1 ? 'badge-warning' : 'badge-danger');
const errText = (err) => ERRORS[err?.code] || (err?.data?.details ? `${ERRORS[err.code] || err.code} ${err.data.details.slice(0, 3).join('; ')}` : errorMessage(err, 'ru'));

async function load(id = runId.value) {
  loadError.value = '';
  try {
    overview.value = await get('admin/quiz', id ? { runId: id } : undefined);
    runId.value = overview.value.runId || '';
    if (!newRun.workId) newRun.workId = readyWorks.value[0]?.id || '';
  } catch (err) {
    loadError.value = errText(err);
  }
}

async function run$(fn, okText) {
  busy.value = true;
  try {
    const res = await fn();
    if (okText) toast(typeof okText === 'function' ? okText(res) : okText, { type: 'success' });
    return res;
  } catch (err) {
    toast(errText(err), { type: 'error', timeout: 7000 });
    return null;
  } finally {
    busy.value = false;
  }
}

async function processNow() {
  await run$(() => post('admin/quiz/process'), (r) => `Готово: закрыто по времени ${r?.closed ?? 0}, проверено ${r?.checked ?? 0}, в очереди ${r?.remaining ?? 0}`);
  await load();
}

function toggleImport(id) {
  importFor.value = importFor.value === id ? '' : id;
  importJson.value = '';
}
function readFile(e) {
  const file = e.target.files?.[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => { importJson.value = String(reader.result || ''); };
  reader.readAsText(file, 'utf-8');
}
async function doImport() {
  const res = await run$(() => post('admin/quiz/bank', { json: importJson.value }), 'Банк вопросов загружен');
  if (res) {
    importFor.value = '';
    importJson.value = '';
    await load();
  }
}

async function openRefs(workId) {
  if (refsFor.value === workId) {
    refsFor.value = '';
    return;
  }
  const res = await run$(() => get(`admin/quiz/bank/${workId}`));
  if (!res?.bank) return;
  refBank.value = res.bank;
  for (const x of res.bank.questions.filter((y) => y.type === 'open')) {
    refs[x.id] = { reference: x.reference || '', accepted: (x.accepted || []).join('\n'), evidence: x.evidence || '' };
  }
  sourceText.value = res.bank.sourceText || '';
  refsFor.value = workId;
}
async function saveRefs(approve) {
  const references = Object.fromEntries(refQuestions.value.map((x) => [x.id, refs[x.id]]));
  const res = await run$(
    () => post(`admin/quiz/bank/${refsFor.value}/references`, { references, sourceText: sourceText.value, approve }),
    (r) => (approve ? `Эталоны утверждены. Отправлено на проверку: ${r?.released ?? 0}` : 'Черновик сохранён'),
  );
  if (res) await load();
}

async function createRun() {
  const res = await run$(() => post('admin/quiz/runs', { ...newRun }), 'Проведение создано');
  if (res) {
    newRun.title = '';
    await load(res.id);
  }
}
async function setRun(status) {
  if (status === 'closed' && !window.confirm('Закрыть проведение? Новые участники не смогут начать, ответы участников станут видны согласно настройке.')) return;
  if (await run$(() => post(`admin/quiz/runs/${run.value.id}/status`, { status }), status === 'open' ? 'Проведение открыто' : 'Проведение закрыто')) await load();
}
async function setReveal(revealAnswers) {
  if (await run$(() => post(`admin/quiz/runs/${run.value.id}/status`, { status: run.value.status, revealAnswers }), 'Сохранено')) await load();
}

async function openAttempt(id) {
  comment.value = '';
  const res = await run$(() => get(`admin/quiz/attempts/${id}`));
  if (res) detail.value = res;
}
async function act(action, extra = {}) {
  const id = detail.value.attempt.id;
  const res = await run$(() => post(`admin/quiz/attempts/${id}/${action}`, { comment: comment.value, ...extra }), 'Сохранено');
  if (res) {
    await Promise.all([openAttempt(id), load()]);
  }
}

async function exportCsv() {
  const rows = await run$(() => get('admin/quiz/export', { runId: run.value.id }));
  if (!rows) return;
  const openIds = [...new Set(rows.flatMap((r) => Object.keys(r.open || {})))].sort();
  downloadCsv(`quiz_${run.value.id}.csv`, rows, [
    { label: 'Место', key: 'rank' },
    { label: 'Фамилия', key: 'lastName' },
    { label: 'Имя', key: 'firstName' },
    { label: 'Класс', key: 'className' },
    { label: 'Шаңырақ', key: 'shanyrakName' },
    { label: 'Статус', value: (r) => STATUS[r.status] || r.status },
    { label: 'Тест /5', key: 'mcqScore' },
    { label: 'Открытые /5', key: 'openScore' },
    { label: 'Итого /10', key: 'totalScore' },
    { label: '%', key: 'percent' },
    { label: 'Время, с', key: 'durationSec' },
    { label: 'Начал', key: 'startedAt' },
    { label: 'Сдал', key: 'submittedAt' },
    { label: 'Исключён', value: (r) => (r.excluded ? 'да' : '') },
    { label: 'Однофамилец', key: 'duplicateReview' },
    ...openIds.map((k) => ({ label: k, value: (r) => r.open?.[k] ?? '' })),
  ]);
}

onMounted(async () => {
  await load();
  // Closed tabs and pending checks are moved forward whenever staff open the page.
  if (overview.value && attempts.value.some((a) => ['in_progress', 'grading'].includes(a.status))) {
    try {
      await post('admin/quiz/process');
      await load();
    } catch {
      // the list is still shown
    }
  }
});
</script>

<style scoped>
.quiz-admin { display: grid; gap: 16px; }
.top { display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; flex-wrap: wrap; }
.top .section-title { margin: 0; }
.top-actions, .row-actions { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
.block { padding: 18px; display: grid; gap: 12px; }
.block-head { display: flex; justify-content: space-between; align-items: center; gap: 12px; flex-wrap: wrap; }
.block-head h3 { margin: 0; font-size: 17px; }
.block-head p { margin: 2px 0 0; }
.small { font-size: 13px; }
.kv { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 6px 16px; }
.kv li { display: flex; justify-content: space-between; gap: 8px; border-bottom: 1px dashed var(--line); padding: 4px 0; font-size: 14px; }
.kv span { color: var(--text-2); }
.sub { display: grid; gap: 10px; padding-top: 10px; border-top: 1px solid var(--line); }
.mono { font-family: ui-monospace, monospace; font-size: 12px; }
.refs .ref { display: grid; gap: 8px; padding: 12px; border-radius: 12px; background: var(--surface-2); }
.ref .q { margin: 0; }
.grid2 { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
.field { display: grid; gap: 4px; }
.new-run { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; padding-top: 10px; border-top: 1px solid var(--line); }
.new-run .input { flex: 1 1 240px; }
.chips { list-style: none; margin: 0; padding: 0; display: flex; flex-wrap: wrap; gap: 6px; }
.filters { display: flex; flex-wrap: wrap; gap: 8px; }
.filters .input { flex: 1 1 220px; }
.num { text-align: right; }
tr.dim td { opacity: 0.55; }
.modal.wide { width: min(920px, 96vw); max-height: 90vh; overflow: auto; }
.modal-head { display: flex; justify-content: space-between; align-items: center; gap: 12px; }
.actions-box { display: grid; gap: 8px; padding: 12px; border-radius: 12px; background: var(--surface-2); margin-bottom: 12px; }
.answers { margin: 0; padding: 0; list-style: none; display: grid; gap: 10px; }
.ans { padding: 10px 12px; border: 1px solid var(--line); border-radius: 12px; display: grid; gap: 6px; }
.ans p { margin: 0; }
.ok { color: var(--success); }
.bad { color: var(--danger); }
.pre { white-space: pre-wrap; overflow-wrap: anywhere; background: var(--surface-2); padding: 8px 10px; border-radius: 8px; }
.grade { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
.grade p { flex-basis: 100%; }
.set-score { display: flex; gap: 6px; align-items: center; }
.log { margin-top: 12px; }
.log h3 { font-size: 15px; }
.log ul { padding-left: 18px; }
@media (max-width: 640px) { .grid2 { grid-template-columns: 1fr; } }
</style>
