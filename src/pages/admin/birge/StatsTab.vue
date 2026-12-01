<template>
  <div class="stats-tab">
    <!-- Global filters: every card, chart and table below follows them. -->
    <section class="filters card" aria-label="Фильтры">
      <label class="f"><span class="label">Год программы</span>
        <select v-model="f.year" class="select"><option value="">Все</option><option v-for="y in years" :key="y" :value="String(y)">{{ y }}</option></select>
      </label>
      <label class="f"><span class="label">Месяц программы</span>
        <select v-model="f.month" class="select"><option value="">Все</option><option v-for="m in 12" :key="m" :value="String(m)">{{ monthName(m, 'ru') }}</option></select>
      </label>
      <label class="f"><span class="label">Период с</span><input v-model="f.from" type="date" class="input" /></label>
      <label class="f"><span class="label">по</span><input v-model="f.to" type="date" class="input" /></label>
      <label class="f"><span class="label">Параллель</span>
        <select v-model="f.grade" class="select"><option value="">7–9</option><option v-for="g in [7, 8, 9]" :key="g" :value="String(g)">{{ g }} классы</option></select>
      </label>
      <label class="f"><span class="label">Класс</span>
        <select v-model="f.className" class="select"><option value="">Все</option><option v-for="c in classes" :key="c" :value="c">{{ c }}</option></select>
      </label>
      <label class="f"><span class="label">Шаңырак</span>
        <select v-model="f.shanyrakId" class="select"><option value="">Все</option><option v-for="s in shanyraks" :key="s.id" :value="s.id">{{ s.name }}</option></select>
      </label>
      <label class="f"><span class="label">Ученик</span>
        <select v-model="f.uid" class="select"><option value="">Все</option><option v-for="s in studentOptions" :key="s.uid" :value="s.uid">{{ s.name }} · {{ s.className }}</option></select>
      </label>
      <label class="f"><span class="label">Книга</span>
        <select v-model="f.bookId" class="select"><option value="">Все</option><option v-for="b in bookOptions" :key="b.id" :value="b.bookId">{{ b.title }} ({{ b.year }})</option></select>
      </label>
      <label class="f"><span class="label">Статус</span>
        <select v-model="f.status" class="select">
          <option value="">Все</option>
          <option value="planned">Планирует</option>
          <option value="reading">Читает</option>
          <option value="finished">Прочитано</option>
          <option value="issued">Книга на руках</option>
          <option value="returned">Книга возвращена</option>
        </select>
      </label>
      <div class="f-foot">
        <button type="button" class="btn btn-ghost btn-sm" :disabled="!hasFilters" @click="reset">Сбросить фильтры</button>
        <span class="muted small">Период считается по дате события (выдача, возврат, завершение чтения).</span>
        <details class="export">
          <summary class="btn btn-secondary btn-sm">Экспорт CSV</summary>
          <div class="export-menu card">
            <button type="button" class="btn btn-ghost btn-sm" @click="exportKpi">Сводка (KPI)</button>
            <button type="button" class="btn btn-ghost btn-sm" @click="exportClasses">По классам</button>
            <button type="button" class="btn btn-ghost btn-sm" @click="exportStudents">По ученикам</button>
            <button type="button" class="btn btn-ghost btn-sm" @click="exportBooks">По книгам</button>
            <button type="button" class="btn btn-ghost btn-sm" @click="exportRecords">Все записи</button>
          </div>
        </details>
      </div>
    </section>

    <!-- KPI -->
    <section class="kpis" aria-label="Основные показатели">
      <div v-for="k in kpiCards" :key="k.label" class="stat kpi" :title="k.hint">
        <strong class="tabular" :class="k.tone">{{ k.value }}</strong>
        <span>{{ k.label }}</span>
      </div>
    </section>

    <!-- Charts -->
    <section class="charts">
      <div class="card chart"><DonutChart title="Записи по статусам чтения" :data="statusData" total-label="записей" empty-text="Нет записей по этим фильтрам." /></div>
      <div class="card chart"><DonutChart title="Доля участников среди учеников 7–9 классов" :data="participationData" total-label="учеников" empty-text="Нет учеников по этим фильтрам." /></div>
      <div class="card chart"><DonutChart title="Прочитанные книги по параллелям" :data="gradeFinishedData" total-label="прочтений" empty-text="Пока никто не завершил чтение." /></div>
      <div class="card chart"><GroupedBars title="Сравнение 7, 8 и 9 классов" :data="gradeBarsData" :series="[{ key: 'participants', label: 'Участники' }, { key: 'issued', label: 'Выдано' }, { key: 'finished', label: 'Прочитано' }]" empty-text="Нет данных." /></div>
      <div class="card chart"><LineChart :title="`Динамика по месяцам${f.year ? `, ${f.year}` : ''}`" :points="stats.months" :series="[{ key: 'finished', label: 'Прочитано' }, { key: 'issued', label: 'Выдано' }, { key: 'returned', label: 'Возвращено' }]" empty-text="Нет событий за выбранный период." /></div>
      <div class="card chart"><LineChart title="Активные участники по месяцам" :points="stats.months" :series="[{ key: 'active', label: 'Активные участники' }]" empty-text="Нет событий за выбранный период." /></div>
      <div class="card chart"><GroupedBars title="Выдано и прочитано по классам (нажмите на класс)" :data="classBarsData" :series="[{ key: 'issued', label: 'Выдано' }, { key: 'finished', label: 'Прочитано' }]" empty-text="Нет данных по классам." @select="pickClass($event.label)" /></div>
      <div class="card chart"><GroupedBars title="Самые популярные книги" :data="topBooksData" :series="[{ key: 'finished', label: 'Прочитано' }, { key: 'issued', label: 'Выдано' }]" :limit="10" empty-text="Пока нет прочтений и выдач." /></div>
    </section>

    <!-- Classes -->
    <section class="block">
      <h3 class="block-title">Статистика по классам</h3>
      <p v-if="!stats.classRows.length" class="empty-line muted">Нет классов 7–9 в текущем учебном году. Проверьте «Классы и шаңыраки».</p>
      <div v-else class="table-wrap">
        <table class="table">
          <thead><tr><th>Класс</th><th class="num">Учеников</th><th class="num">Участников</th><th class="num">Выдано</th><th class="num">Прочитано</th><th class="num">Читают</th><th class="num">Не возвращено</th><th class="num">Книг на ученика</th><th class="num">Участие</th><th class="num">Выполнение</th></tr></thead>
          <tbody>
            <tr v-for="c in stats.classRows" :key="c.className" class="click" tabindex="0" @click="pickClass(c.className)" @keydown.enter="pickClass(c.className)">
              <td><b>{{ c.className }}</b></td><td class="num">{{ c.students }}</td><td class="num">{{ c.participants }}</td><td class="num">{{ c.issued }}</td>
              <td class="num">{{ c.finished }}</td><td class="num">{{ c.reading }}</td><td class="num" :class="{ warn: c.notReturned }">{{ c.notReturned }}</td>
              <td class="num">{{ c.avgPerStudent }}</td><td class="num">{{ c.participation }}%</td><td class="num">{{ c.completion }}%</td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>

    <!-- Students -->
    <section id="birge-students" class="block">
      <div class="block-head">
        <h3 class="block-title">Ученики<span v-if="f.className"> · {{ f.className }}</span></h3>
        <label class="search"><span class="visually-hidden">Поиск ученика</span><input v-model="studentQuery" type="search" class="input" placeholder="Поиск по имени" /></label>
        <label class="check"><input v-model="onlyParticipants" type="checkbox" /> Только участники</label>
      </div>
      <p v-if="!studentRows.length" class="empty-line muted">Нет учеников по этим условиям.</p>
      <template v-else>
        <div class="table-wrap">
          <table class="table">
            <thead><tr><th>Ученик</th><th>Класс</th><th>Шаңырак</th><th class="num">Получено</th><th class="num">Прочитано</th><th class="num">Читает</th><th class="num">Возвращено</th><th class="num">Не возвращено</th><th class="num">Выполнение</th><th>Последняя активность</th></tr></thead>
            <tbody>
              <tr v-for="s in pagedStudents" :key="s.uid" class="click" tabindex="0" @click="openStudent(s)" @keydown.enter="openStudent(s)">
                <td><b>{{ s.name }}</b><span v-if="!s.current" class="badge small-badge">прошлый год</span></td>
                <td>{{ s.className || '—' }}</td><td>{{ s.shanyrakName || '—' }}</td>
                <td class="num">{{ s.received }}</td><td class="num">{{ s.finished }}</td><td class="num">{{ s.reading }}</td><td class="num">{{ s.returned }}</td>
                <td class="num" :class="{ warn: s.notReturned }">{{ s.notReturned }}</td><td class="num">{{ s.completion }}%</td><td>{{ fmtDate(s.lastActivity) }}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <div v-if="pages > 1" class="pager">
          <button type="button" class="btn btn-ghost btn-sm" :disabled="page === 1" @click="page -= 1">← Назад</button>
          <span class="muted">{{ page }} / {{ pages }} · всего {{ studentRows.length }}</span>
          <button type="button" class="btn btn-ghost btn-sm" :disabled="page === pages" @click="page += 1">Вперёд →</button>
        </div>
      </template>
    </section>

    <!-- Books -->
    <section class="block">
      <h3 class="block-title">Популярность книг</h3>
      <p v-if="!stats.bookRows.length" class="empty-line muted">В программе нет книг по этим фильтрам.</p>
      <div v-else class="table-wrap">
        <table class="table">
          <thead><tr><th>Книга</th><th>Автор</th><th>Месяц</th><th class="num">Выдач</th><th class="num">Прочтений</th><th class="num">Читают сейчас</th><th class="num">Возвратов</th><th class="num">Дочитали из получивших</th></tr></thead>
          <tbody>
            <tr v-for="b in stats.bookRows" :key="b.bookId">
              <td><b>{{ b.title }}</b></td><td>{{ b.author }}</td><td>{{ monthName(b.month, 'ru') }} {{ b.year }}</td>
              <td class="num">{{ b.issued }}</td><td class="num">{{ b.finished }}</td><td class="num">{{ b.reading }}</td><td class="num">{{ b.returned }}</td><td class="num">{{ b.completionOfReceivers }}%</td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>

    <!-- Student history -->
    <div v-if="student" class="modal-backdrop" @click.self="student = null">
      <div class="modal wide" role="dialog" aria-modal="true" :aria-label="student.name">
        <div class="modal-head">
          <div>
            <h2>{{ student.name }}</h2>
            <p class="muted">{{ student.className || '—' }} · {{ student.shanyrakName || 'шаңырак не определён' }} · выполнение {{ student.completion }}%</p>
          </div>
          <button type="button" class="btn btn-ghost btn-icon btn-sm" aria-label="Закрыть" @click="student = null">✕</button>
        </div>
        <p v-if="!history.length" class="muted">Записей по проекту нет.</p>
        <ul v-else class="rows">
          <li v-for="r in history" :key="r.id" class="row-item hist-item">
            <div class="row-main">
              <div class="row-title">{{ r.book.title }} <span class="muted">· {{ r.book.author }}</span></div>
              <div class="row-meta">
                {{ READING[r.readingStatus] || '—' }} · {{ LOAN[r.loanStatus] || '—' }}
                <span v-if="r.startedAt"> · начал {{ fmtDate(r.startedAt) }}</span>
                <span v-if="r.finishedAt"> · закончил {{ fmtDate(r.finishedAt) }}</span>
                <span v-for="(l, i) in r.loans || []" :key="i"> · выдача {{ fmtDate(l.issuedAt) }}{{ l.returnedAt ? ` → возврат ${fmtDate(l.returnedAt)}` : ' (на руках)' }}</span>
              </div>
              <ul class="events">
                <li v-for="(h, i) in [...(r.history || [])].reverse()" :key="i">{{ fmtDateTime(h.at) }} — {{ EVENT[h.type] || h.type }}<span v-if="h.note"> · {{ h.note }}</span></li>
              </ul>
            </div>
          </li>
        </ul>
      </div>
    </div>
  </div>
</template>

<script setup>
import { computed, reactive, ref, watch, nextTick } from 'vue';
import DonutChart from '@/components/charts/DonutChart.vue';
import LineChart from '@/components/charts/LineChart.vue';
import GroupedBars from '@/components/charts/GroupedBars.vue';
import { computeStats, studentHistory, monthName } from '@/lib/birge';
import { compareClassNames } from '@/lib/school';
import { downloadCsv } from '@/lib/csv';

const props = defineProps({ data: { type: Object, required: true } });

const READING = { planned: 'Планирует', reading: 'Читает', finished: 'Прочитано' };
const LOAN = { none: 'не выдавалась', issued: 'на руках', returned: 'возвращена' };
const EVENT = {
  reading_planned: 'отметил «Планирую»', reading_reading: 'отметил «Читаю»', reading_finished: 'отметил «Прочитано»',
  loan_issue: 'книга выдана', loan_return: 'книга возвращена', corrected: 'исправлено библиотекарем',
};

const books = computed(() => props.data.books.filter((b) => !b.hidden));
const years = computed(() => [...new Set(books.value.map((b) => b.year))].sort((a, b) => b - a));
const nowYear = new Date().getFullYear();
const defaultYear = () => (years.value.includes(nowYear) ? String(nowYear) : '');
const empty = () => ({ year: defaultYear(), month: '', from: '', to: '', grade: '', className: '', shanyrakId: '', uid: '', bookId: '', status: '' });
const f = reactive(empty());
const hasFilters = computed(() => Object.entries(f).some(([k, v]) => v && !(k === 'year' && v === defaultYear())));
const reset = () => Object.assign(f, empty());

const classes = computed(() => [...new Set(props.data.students.filter((s) => !f.grade || s.grade === Number(f.grade)).map((s) => s.className).filter(Boolean))].sort(compareClassNames));
const shanyraks = computed(() => {
  const map = new Map();
  for (const s of props.data.students) if (s.shanyrakId) map.set(s.shanyrakId, s.shanyrakName || s.shanyrakId);
  return [...map.entries()].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name));
});
const studentOptions = computed(() => props.data.students
  .filter((s) => (!f.className || s.className === f.className) && (!f.grade || s.grade === Number(f.grade)))
  .sort((a, b) => compareClassNames(a.className, b.className) || a.name.localeCompare(b.name)));
const bookOptions = computed(() => books.value.filter((b) => !f.year || b.year === Number(f.year)));

const stats = computed(() => computeStats({ ...props.data, books: books.value }, { ...f }));

const kpiCards = computed(() => {
  const k = stats.value.kpi;
  return [
    { label: 'учеников 7–9 классов', value: k.students },
    { label: `участников проекта · ${k.participation}%`, value: k.participants, hint: 'Уникальные ученики с записью в проекте за период' },
    { label: 'активных читателей', value: k.activeReaders, hint: 'Читают, дочитали или получили книгу за период' },
    { label: 'выдач книг', value: k.issued, hint: 'Каждая выдача экземпляра; повторная выдача той же книги считается отдельно' },
    { label: 'завершённых прочтений', value: k.finished, hint: 'Одну книгу прочитали 20 учеников = 20 прочтений' },
    { label: 'уникальных прочитанных названий', value: k.uniqueTitlesRead, hint: 'Одну книгу прочитали 20 учеников = 1 название' },
    { label: 'читают сейчас', value: k.reading },
    { label: 'возвращено экземпляров', value: k.returned },
    { label: 'не возвращено', value: k.notReturned, tone: k.notReturned ? 'warn' : '' },
    { label: 'книг на участника', value: k.avgPerParticipant },
    { label: `выполнение программы (${k.programSize} кн.)`, value: `${k.completion}%`, hint: 'Прочтения ÷ (ученики × книги программы в фильтре)' },
  ];
});

const statusData = computed(() => stats.value.statusSplit.map((s) => ({ key: s.key, label: READING[s.key], value: s.value })));
const participationData = computed(() => [
  { key: 'p', label: 'Участвуют', value: stats.value.participationSplit[0].value },
  { key: 'o', label: 'Пока не участвуют', value: stats.value.participationSplit[1].value },
]);
const gradeFinishedData = computed(() => stats.value.gradeRows.map((g) => ({ key: String(g.grade), label: `${g.grade} классы`, value: g.finished })));
const gradeBarsData = computed(() => stats.value.gradeRows.map((g) => ({ label: `${g.grade} классы`, participants: g.participants, issued: g.issued, finished: g.finished })));
const classBarsData = computed(() => stats.value.classRows.map((c) => ({ label: c.className, issued: c.issued, finished: c.finished })));
const topBooksData = computed(() => stats.value.bookRows.filter((b) => b.finished || b.issued).map((b) => ({ label: b.title, finished: b.finished, issued: b.issued })));

// ---------- students ----------
const studentQuery = ref('');
const onlyParticipants = ref(false);
const page = ref(1);
const PER_PAGE = 30;
const studentRows = computed(() => {
  const q = studentQuery.value.trim().toLowerCase();
  return stats.value.studentRows.filter((s) => (!onlyParticipants.value || s.participant) && (!q || s.name.toLowerCase().includes(q)));
});
const pages = computed(() => Math.max(1, Math.ceil(studentRows.value.length / PER_PAGE)));
const pagedStudents = computed(() => studentRows.value.slice((page.value - 1) * PER_PAGE, page.value * PER_PAGE));
watch(studentRows, () => { if (page.value > pages.value) page.value = 1; });

async function pickClass(className) {
  f.className = className;
  page.value = 1;
  await nextTick();
  document.getElementById('birge-students')?.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
}

const student = ref(null);
const history = computed(() => (student.value ? studentHistory(props.data.records, books.value, student.value.uid) : []));
const openStudent = (s) => { student.value = s; };
watch(student, (v) => document.body.classList.toggle('modal-open', Boolean(v)));

// ---------- formatting & export ----------
const fmtDate = (iso) => (iso ? new Date(iso).toLocaleDateString('ru-RU', { day: 'numeric', month: 'short', year: 'numeric' }) : '—');
const fmtDateTime = (iso) => (iso ? new Date(iso).toLocaleString('ru-RU', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '');
const stamp = () => new Date().toISOString().slice(0, 10);
const filterNote = () => Object.entries(f).filter(([, v]) => v).map(([k, v]) => `${k}=${v}`).join('; ') || 'без фильтров';

function exportKpi() {
  const rows = [...kpiCards.value.map((k) => ({ metric: k.label, value: k.value })), { metric: 'Фильтры', value: filterNote() }];
  downloadCsv(`birge-kpi-${stamp()}.csv`, rows, [{ key: 'metric', label: 'Показатель' }, { key: 'value', label: 'Значение' }]);
}
function exportClasses() {
  downloadCsv(`birge-classes-${stamp()}.csv`, stats.value.classRows, [
    { key: 'className', label: 'Класс' }, { key: 'students', label: 'Учеников' }, { key: 'participants', label: 'Участников' },
    { key: 'issued', label: 'Выдано' }, { key: 'finished', label: 'Прочитано' }, { key: 'reading', label: 'Читают' },
    { key: 'notReturned', label: 'Не возвращено' }, { key: 'avgPerStudent', label: 'Книг на ученика' },
    { key: 'participation', label: 'Участие, %' }, { key: 'completion', label: 'Выполнение, %' },
  ]);
}
function exportStudents() {
  downloadCsv(`birge-students-${stamp()}.csv`, studentRows.value, [
    { key: 'name', label: 'ФИО' }, { key: 'className', label: 'Класс' }, { key: 'shanyrakName', label: 'Шаңырак' },
    { key: 'received', label: 'Получено' }, { key: 'finished', label: 'Прочитано' }, { key: 'reading', label: 'Читает' },
    { key: 'returned', label: 'Возвращено' }, { key: 'notReturned', label: 'Не возвращено' },
    { key: 'completion', label: 'Выполнение, %' }, { label: 'Последняя активность', value: (r) => (r.lastActivity || '').slice(0, 10) },
  ]);
}
function exportBooks() {
  downloadCsv(`birge-books-${stamp()}.csv`, stats.value.bookRows, [
    { key: 'title', label: 'Книга' }, { key: 'author', label: 'Автор' }, { key: 'year', label: 'Год' }, { key: 'month', label: 'Месяц' },
    { key: 'issued', label: 'Выдач' }, { key: 'finished', label: 'Прочтений' }, { key: 'reading', label: 'Читают' },
    { key: 'returned', label: 'Возвратов' }, { key: 'completionOfReceivers', label: 'Дочитали из получивших, %' },
  ]);
}
function exportRecords() {
  const names = new Map(props.data.students.map((s) => [s.uid, s]));
  const rows = props.data.records.filter((r) => names.has(r.uid));
  downloadCsv(`birge-records-${stamp()}.csv`, rows, [
    { label: 'ФИО', value: (r) => names.get(r.uid)?.name || '' }, { key: 'className', label: 'Класс (на момент записи)' },
    { key: 'shanyrakName', label: 'Шаңырак' }, { key: 'bookTitle', label: 'Книга' }, { key: 'programYear', label: 'Год' }, { key: 'programMonth', label: 'Месяц' },
    { key: 'readingStatus', label: 'Статус чтения' }, { key: 'loanStatus', label: 'Статус выдачи' },
    { label: 'Получена', value: (r) => (r.receivedAt || '').slice(0, 10) }, { label: 'Начал читать', value: (r) => (r.startedAt || '').slice(0, 10) },
    { label: 'Дочитал', value: (r) => (r.finishedAt || '').slice(0, 10) }, { label: 'Возвращена', value: (r) => (r.returnedAt || '').slice(0, 10) },
    { label: 'Выдач всего', value: (r) => (r.loans || []).length }, { label: 'Обновлено', value: (r) => (r.updatedAt || '').slice(0, 10) },
  ]);
}
</script>

<style scoped>
.stats-tab { display: grid; gap: 20px; min-width: 0; }
.filters { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 12px; padding: 16px; align-items: end; }
.f { display: grid; gap: 6px; min-width: 0; }
.f-foot { grid-column: 1 / -1; display: flex; gap: 12px; align-items: center; flex-wrap: wrap; }
.f-foot .muted { flex: 1 1 220px; }
.export { position: relative; }
.export summary { list-style: none; }
.export summary::-webkit-details-marker { display: none; }
.export-menu { position: absolute; right: 0; top: calc(100% + 6px); z-index: 20; display: grid; padding: 6px; min-width: 190px; box-shadow: var(--shadow-2); }
.export-menu .btn { justify-content: flex-start; }
.kpis { display: grid; grid-template-columns: repeat(auto-fill, minmax(170px, 1fr)); gap: 10px; }
.kpi strong { font-size: 1.7rem; }
.kpi strong.warn, .warn { color: var(--warning); }
.charts { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 16px; }
.chart { padding: 18px; min-width: 0; }
.block { display: grid; gap: 10px; min-width: 0; }
.block-title { font-size: 1.05rem; margin: 0; }
.block-head { display: flex; gap: 12px; align-items: center; flex-wrap: wrap; }
.block-head .block-title { flex: 1 1 auto; }
.search .input { min-width: 200px; }
.click { cursor: pointer; }
.click:hover td, .click:focus-visible td { background: var(--accent-soft); }
.small-badge { margin-left: 6px; font-size: 10px; }
.pager { display: flex; gap: 12px; align-items: center; justify-content: center; }
.empty-line { margin: 0; }
.small { font-size: var(--fs-xs); }
.hist-item .row-main { display: grid; gap: 4px; }
.events { margin: 4px 0 0; padding-left: 18px; font-size: var(--fs-xs); color: var(--text-3); display: grid; gap: 2px; }
@media (max-width: 1000px) { .charts { grid-template-columns: 1fr; } }
</style>
