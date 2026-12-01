<template>
  <div class="loans-tab">
    <p class="notice notice-info small">
      Книги, которые есть в фонде, выдаются через систему броней: счётчики экземпляров и стол выдачи обновятся сами.
      Если ученик забронировал книгу заранее, будет выдана его бронь. Книги вне фонда отмечаются только в проекте.
    </p>

    <section class="card pick">
      <label class="label" for="birge-student">Ученик 7–9 класса</label>
      <input id="birge-student" v-model="q" type="search" class="input" placeholder="Фамилия, имя или класс" autocomplete="off" />
      <ul v-if="q && !selected" class="matches">
        <li v-for="s in matches" :key="s.uid"><button type="button" class="btn btn-ghost btn-sm" @click="select(s)">{{ s.name }} · {{ s.className }}</button></li>
        <li v-if="!matches.length" class="muted small">Никого не нашли.</li>
      </ul>
      <div v-if="selected" class="chosen">
        <div>
          <b>{{ selected.name }}</b>
          <span class="muted"> · {{ selected.className }} · {{ selected.shanyrakName || 'без шаңырака' }}</span>
        </div>
        <button type="button" class="btn btn-ghost btn-sm" @click="selected = null; q = ''">Другой ученик</button>
      </div>
    </section>

    <section v-if="selected" class="block">
      <div class="block-head">
        <h3 class="block-title">Книги программы</h3>
        <label class="f-inline"><span class="label">Год</span>
          <select v-model="year" class="select"><option v-for="y in years" :key="y" :value="y">{{ y }}</option></select>
        </label>
        <label class="f-inline grow"><span class="label">Комментарий (необязательно)</span><input v-model="note" class="input" maxlength="300" /></label>
      </div>
      <div class="table-wrap">
        <table class="table">
          <thead><tr><th>Месяц</th><th>Книга</th><th>Чтение</th><th>Выдача</th><th /></tr></thead>
          <tbody>
            <tr v-for="b in yearBooks" :key="b.id">
              <td>{{ monthName(b.month, 'ru') }}</td>
              <td><b>{{ b.title }}</b><div class="muted small">{{ b.author }}<span v-if="b.inCatalog"> · в фонде: {{ b.copies }} экз.</span><span v-else> · нет в фонде</span></div></td>
              <td>{{ READING[rec(b)?.readingStatus] || '—' }}</td>
              <td><span class="badge" :class="{ 'badge-warning': rec(b)?.loanStatus === 'issued', 'badge-info': rec(b)?.loanStatus === 'returned' }">{{ LOAN[rec(b)?.loanStatus || 'none'] }}</span></td>
              <td class="actions">
                <button v-if="rec(b)?.loanStatus !== 'issued'" type="button" class="btn btn-primary btn-sm" :disabled="busy" @click="act(selected.uid, b.bookId, 'issue')">Выдать</button>
                <button v-else type="button" class="btn btn-secondary btn-sm" :disabled="busy" @click="act(selected.uid, b.bookId, 'return')">Принять возврат</button>
                <button v-if="canFix && rec(b)" type="button" class="btn btn-ghost btn-sm" @click="openFix(rec(b))">Исправить</button>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>

    <section class="block">
      <h3 class="block-title">Книги на руках <span class="muted">· {{ onHands.length }}</span></h3>
      <p v-if="!onHands.length" class="muted">Все книги проекта возвращены.</p>
      <div v-else class="table-wrap">
        <table class="table">
          <thead><tr><th>Ученик</th><th>Класс</th><th>Книга</th><th>Выдана</th><th>Чтение</th><th /></tr></thead>
          <tbody>
            <tr v-for="r in onHands" :key="r.id">
              <td><b>{{ nameOf(r.uid) }}</b></td>
              <td>{{ r.className || '—' }}</td>
              <td>{{ r.bookTitle }}</td>
              <td>{{ fmtDate(r.receivedAt) }}</td>
              <td>{{ READING[r.readingStatus] || '—' }}</td>
              <td class="actions">
                <button type="button" class="btn btn-secondary btn-sm" :disabled="busy" @click="act(r.uid, r.bookId, 'return')">Принять возврат</button>
                <button v-if="canFix" type="button" class="btn btn-ghost btn-sm" @click="openFix(r)">Исправить</button>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>

    <!-- Correction -->
    <div v-if="fix" class="modal-backdrop" @click.self="fix = null">
      <form class="modal" role="dialog" aria-modal="true" aria-label="Исправление записи" @submit.prevent="saveFix">
        <div class="modal-head">
          <div>
            <h2>Исправить запись</h2>
            <p class="muted">{{ nameOf(fix.record.uid) }} · {{ fix.record.bookTitle }}</p>
          </div>
          <button type="button" class="btn btn-ghost btn-icon btn-sm" aria-label="Закрыть" @click="fix = null">✕</button>
        </div>
        <div class="form-grid">
          <label class="field"><span class="label">Статус чтения</span>
            <select v-model="fix.readingStatus" class="select" :disabled="fix.remove">
              <option value="planned">Планирует</option><option value="reading">Читает</option><option value="finished">Прочитано</option>
            </select>
          </label>
          <label class="field"><span class="label">Начал читать</span><input v-model="fix.startedAt" type="date" class="input" :disabled="fix.remove" /></label>
          <label class="field"><span class="label">Дочитал</span><input v-model="fix.finishedAt" type="date" class="input" :disabled="fix.remove || fix.readingStatus !== 'finished'" /></label>
        </div>
        <label v-if="openLoan(fix.record) && !openLoan(fix.record).reservationId" class="check"><input v-model="fix.dropOpenLoan" type="checkbox" :disabled="fix.remove" /> Отменить ошибочную выдачу (последнюю)</label>
        <p v-else-if="openLoan(fix.record)" class="muted small">Экземпляр выдан из фонда: ошибочную выдачу отмените возвратом, чтобы счётчики фонда остались верными.</p>
        <label class="check danger-check"><input v-model="fix.remove" type="checkbox" /> Удалить запись полностью (ошибочно созданная)</label>
        <label class="field"><span class="label">Причина (обязательно, попадёт в журнал)</span><input v-model="fix.reason" class="input" minlength="3" maxlength="300" required /></label>
        <div class="modal-actions">
          <button type="button" class="btn btn-ghost" @click="fix = null">Отмена</button>
          <button type="submit" class="btn" :class="fix.remove ? 'btn-danger' : 'btn-primary'" :disabled="busy || fix.reason.trim().length < 3">{{ fix.remove ? 'Удалить запись' : 'Сохранить' }}</button>
        </div>
      </form>
    </div>
  </div>
</template>

<script setup>
import { computed, ref, watch } from 'vue';
import { toast } from '@/stores/ui';
import { errorMessage } from '@/services/api';
import { birgeLoan, fixBirgeRecord } from '@/services/birge';
import { monthName } from '@/lib/birge';
import { compareClassNames } from '@/lib/school';

const props = defineProps({ data: { type: Object, required: true }, canFix: { type: Boolean, default: false } });
const emit = defineEmits(['changed']);
const READING = { planned: 'Планирует', reading: 'Читает', finished: 'Прочитано' };
const LOAN = { none: 'не выдавалась', issued: 'на руках', returned: 'возвращена' };

const q = ref('');
const selected = ref(null);
const note = ref('');
const busy = ref(false);
const books = computed(() => props.data.books.filter((b) => !b.hidden));
const years = computed(() => [...new Set(books.value.map((b) => b.year))].sort((a, b) => b - a));
const nowYear = new Date().getFullYear();
const year = ref(years.value.includes(nowYear) ? nowYear : years.value[0]);
const yearBooks = computed(() => books.value.filter((b) => b.year === year.value));
const names = computed(() => new Map(props.data.students.map((s) => [s.uid, s.name])));
const nameOf = (uid) => names.value.get(uid) || uid;

const matches = computed(() => {
  const s = q.value.trim().toLowerCase();
  if (!s) return [];
  return props.data.students
    .filter((x) => x.current && `${x.name} ${x.className} ${x.email}`.toLowerCase().includes(s))
    .sort((a, b) => compareClassNames(a.className, b.className) || a.name.localeCompare(b.name))
    .slice(0, 20);
});
const select = (s) => { selected.value = s; q.value = s.name; };
const rec = (b) => props.data.records.find((r) => r.uid === selected.value?.uid && r.bookId === b.bookId) || null;
const onHands = computed(() => props.data.records.filter((r) => r.loanStatus === 'issued').sort((a, b) => String(a.receivedAt).localeCompare(String(b.receivedAt))));
const openLoan = (r) => {
  const l = (r.loans || [])[(r.loans || []).length - 1];
  return l && !l.returnedAt ? l : null;
};
const fmtDate = (iso) => (iso ? new Date(iso).toLocaleDateString('ru-RU', { day: 'numeric', month: 'short', year: 'numeric' }) : '—');

async function act(uid, bookId, action) {
  if (busy.value) return;
  busy.value = true;
  try {
    await birgeLoan(uid, bookId, action, note.value);
    toast(action === 'issue' ? 'Выдача отмечена' : 'Возврат отмечен');
    note.value = '';
    emit('changed');
  } catch (err) {
    toast(errorMessage(err), { type: 'error' });
  } finally {
    busy.value = false;
  }
}

const fix = ref(null);
function openFix(record) {
  fix.value = {
    record,
    readingStatus: record.readingStatus || 'planned',
    startedAt: (record.startedAt || '').slice(0, 10),
    finishedAt: (record.finishedAt || '').slice(0, 10),
    dropOpenLoan: false,
    remove: false,
    reason: '',
  };
}
watch(fix, (v) => document.body.classList.toggle('modal-open', Boolean(v)));

async function saveFix() {
  const x = fix.value;
  if (x.remove && !window.confirm('Удалить запись ученика по этой книге? Это действие попадёт в журнал и не отменяется.')) return;
  busy.value = true;
  try {
    const body = x.remove
      ? { remove: true, reason: x.reason }
      : { readingStatus: x.readingStatus, startedAt: x.startedAt || null, finishedAt: x.readingStatus === 'finished' ? x.finishedAt || null : null, dropOpenLoan: x.dropOpenLoan, reason: x.reason };
    await fixBirgeRecord(x.record.id, body);
    toast(x.remove ? 'Запись удалена' : 'Запись исправлена');
    fix.value = null;
    emit('changed');
  } catch (err) {
    toast(errorMessage(err), { type: 'error' });
  } finally {
    busy.value = false;
  }
}
</script>

<style scoped>
.loans-tab { display: grid; gap: 20px; min-width: 0; }
.small { font-size: var(--fs-xs); }
.pick { padding: 16px; display: grid; gap: 8px; }
.matches { list-style: none; margin: 0; padding: 0; display: grid; gap: 2px; max-height: 280px; overflow-y: auto; }
.matches .btn { justify-content: flex-start; width: 100%; }
.chosen { display: flex; justify-content: space-between; align-items: center; gap: 12px; flex-wrap: wrap; }
.block { display: grid; gap: 10px; min-width: 0; }
.block-title { font-size: 1.05rem; margin: 0; }
.block-head { display: flex; gap: 12px; align-items: flex-end; flex-wrap: wrap; }
.block-head .block-title { flex: 1 1 100%; }
.f-inline { display: grid; gap: 6px; }
.grow { flex: 1 1 240px; }
.actions { display: flex; gap: 6px; flex-wrap: wrap; justify-content: flex-end; }
.form-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 12px; margin-bottom: 12px; }
.field { display: grid; gap: 6px; margin-bottom: 10px; }
.check { margin-bottom: 8px; }
.danger-check { color: var(--danger); }
</style>
