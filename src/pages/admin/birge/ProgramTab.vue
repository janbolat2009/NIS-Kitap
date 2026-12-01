<template>
  <div class="program-tab">
    <section class="toolbar card">
      <label class="f-inline"><span class="label">Год</span>
        <select v-model="year" class="select"><option value="">Все</option><option v-for="y in years" :key="y" :value="y">{{ y }}</option></select>
      </label>
      <button type="button" class="btn btn-primary btn-sm" @click="edit(null)">Добавить книгу</button>
      <button type="button" class="btn btn-secondary btn-sm" :disabled="busy" @click="importOfficial">Импорт официальной программы</button>
      <span class="muted small grow">Источник: NIS Library · nis-kz.libguides.com/familyreading. Импорт добавляет только недостающие книги и не трогает изменённые.</span>
    </section>

    <section class="block">
      <h3 class="block-title">Архив программ</h3>
      <p class="muted small">В архивной программе ученики больше не меняют статусы, книги и статистика остаются видны.</p>
      <div class="archive">
        <label v-for="y in years" :key="y" class="check"><input type="checkbox" :checked="archived.includes(y)" :disabled="busy" @change="toggleArchive(y, $event.target.checked)" /> {{ y }}</label>
      </div>
    </section>

    <section class="block">
      <div class="table-wrap">
        <table class="table">
          <thead><tr><th>Месяц</th><th>Книга</th><th>Классы</th><th>Связь с каталогом</th><th>Источник</th><th /></tr></thead>
          <tbody>
            <tr v-for="b in list" :key="b.id" :class="{ hidden: b.hidden }">
              <td>{{ monthName(b.month, 'ru') }} {{ b.year }}</td>
              <td><b>{{ b.title }}</b><div class="muted small">{{ b.author }}<span v-if="b.hidden"> · скрыта</span></div></td>
              <td>{{ b.grades.length ? b.grades.join(', ') : 'все 7–9' }}</td>
              <td class="small">
                <span v-if="b.catalogBookId">каталог: {{ b.catalogBookId }}</span>
                <span v-if="b.hundredId"><br />100 кітап: {{ b.hundredId }}</span>
                <span v-if="!b.catalogBookId && !b.hundredId" class="muted">нет в фонде</span>
              </td>
              <td>{{ b.source === 'official' ? 'официальная' : 'библиотека' }}</td>
              <td><button type="button" class="btn btn-ghost btn-sm" @click="edit(b)">Изменить</button></td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>

    <div v-if="form" class="modal-backdrop" @click.self="form = null">
      <form class="modal wide" role="dialog" aria-modal="true" :aria-label="form.id ? 'Изменить книгу' : 'Добавить книгу'" @submit.prevent="save">
        <div class="modal-head">
          <h2>{{ form.id ? 'Изменить книгу' : 'Добавить книгу' }}</h2>
          <button type="button" class="btn btn-ghost btn-icon btn-sm" aria-label="Закрыть" @click="form = null">✕</button>
        </div>
        <div class="grid">
          <label class="field"><span class="label">Год программы</span><input v-model.number="form.year" type="number" min="2020" max="2100" class="input" required /></label>
          <label class="field"><span class="label">Месяц</span>
            <select v-model.number="form.month" class="select" required><option v-for="m in 12" :key="m" :value="m">{{ monthName(m, 'ru') }}</option></select>
          </label>
          <label class="field wide-f"><span class="label">Название</span><input v-model="form.title" class="input" maxlength="200" required /></label>
          <label class="field wide-f"><span class="label">Автор</span><input v-model="form.author" class="input" maxlength="120" required /></label>
          <label class="field wide-f"><span class="label">Краткое описание (только из достоверного источника)</span><textarea v-model="form.description" class="textarea" rows="3" maxlength="800" /></label>
          <label class="field wide-f"><span class="label">Обложка (https://…)</span><input v-model="form.coverUrl" class="input" maxlength="700" /></label>
          <label class="field wide-f"><span class="label">Ссылка «Читать онлайн» (https://…)</span><input v-model="form.readUrl" class="input" maxlength="700" /></label>
          <label class="field wide-f"><span class="label">Ссылка на официальную страницу (https://…)</span><input v-model="form.officialUrl" class="input" maxlength="700" /></label>
          <label class="field"><span class="label">ID книги в каталоге (bk_…)</span><input v-model="form.catalogBookId" class="input" maxlength="60" /></label>
          <label class="field"><span class="label">ID в «100 кітап» (h100_…)</span><input v-model="form.hundredId" class="input" maxlength="20" /></label>
          <fieldset class="field wide-f grades">
            <legend class="label">Рекомендованные классы (пусто — все 7–9)</legend>
            <label v-for="g in [7, 8, 9]" :key="g" class="check"><input v-model="form.grades" type="checkbox" :value="g" /> {{ g }}</label>
          </fieldset>
          <label class="check wide-f"><input v-model="form.hidden" type="checkbox" /> Скрыть из программы (записи учеников сохранятся)</label>
        </div>
        <p class="muted small">Язык — казахский: в зачёт проекта идут только книги на казахском языке. Связь с каталогом не создаёт новую книгу, а ссылается на существующую.</p>
        <div class="modal-actions">
          <button type="button" class="btn btn-ghost" @click="form = null">Отмена</button>
          <button type="submit" class="btn btn-primary" :disabled="busy">Сохранить</button>
        </div>
      </form>
    </div>
  </div>
</template>

<script setup>
import { computed, ref, watch } from 'vue';
import { toast } from '@/stores/ui';
import { errorMessage } from '@/services/api';
import { saveBirgeBook, importOfficialProgram, saveBirgeProject } from '@/services/birge';
import { monthName } from '@/lib/birge';

const props = defineProps({ data: { type: Object, required: true } });
const emit = defineEmits(['changed']);
const busy = ref(false);
const years = computed(() => [...new Set(props.data.books.map((b) => b.year))].sort((a, b) => b - a));
const year = ref('');
const list = computed(() => props.data.books.filter((b) => !year.value || b.year === year.value));
const archived = computed(() => props.data.project?.archivedYears || []);

const form = ref(null);
function edit(b) {
  form.value = b
    ? { ...b, grades: [...b.grades] }
    : { id: '', year: years.value[0] || new Date().getFullYear(), month: new Date().getMonth() + 1, title: '', author: '', description: '', coverUrl: '', readUrl: '', officialUrl: '', catalogBookId: '', hundredId: '', grades: [], hidden: false };
}
watch(form, (v) => document.body.classList.toggle('modal-open', Boolean(v)));

async function run(fn, ok) {
  busy.value = true;
  try {
    const res = await fn();
    if (ok) toast(typeof ok === 'function' ? ok(res) : ok);
    emit('changed');
    return res;
  } catch (err) {
    toast(errorMessage(err), { type: 'error' });
    return null;
  } finally {
    busy.value = false;
  }
}

async function save() {
  const f = form.value;
  const body = {
    id: f.id || undefined, year: f.year, month: f.month, title: f.title, author: f.author, description: f.description,
    coverUrl: f.coverUrl, readUrl: f.readUrl, officialUrl: f.officialUrl, catalogBookId: f.catalogBookId, hundredId: f.hundredId,
    grades: f.grades, hidden: f.hidden, language: 'Қазақ',
  };
  const res = await run(() => saveBirgeBook(body), 'Книга сохранена');
  if (res) form.value = null;
}

async function importOfficial() {
  busy.value = true;
  let check;
  try {
    check = await importOfficialProgram(false);
  } catch (err) {
    toast(errorMessage(err), { type: 'error' });
    return;
  } finally {
    busy.value = false;
  }
  if (!check.missing) {
    toast('Все книги официальной программы уже есть.');
    return;
  }
  if (!window.confirm(`Добавить ${check.missing} книг(и) официальной программы? Уже сохранённые книги не изменятся.`)) return;
  await run(() => importOfficialProgram(true), (r) => `Добавлено книг: ${r.added}`);
}

async function toggleArchive(y, on) {
  const next = on ? [...new Set([...archived.value, y])] : archived.value.filter((x) => x !== y);
  await run(() => saveBirgeProject({ archivedYears: next }), on ? `Программа ${y} в архиве` : `Программа ${y} снова активна`);
}
</script>

<style scoped>
.program-tab { display: grid; gap: 20px; min-width: 0; }
.toolbar { display: flex; gap: 12px; align-items: flex-end; flex-wrap: wrap; padding: 16px; }
.f-inline { display: grid; gap: 6px; }
.grow { flex: 1 1 260px; }
.small { font-size: var(--fs-xs); }
.block { display: grid; gap: 8px; min-width: 0; }
.block-title { font-size: 1.05rem; margin: 0; }
.block p { margin: 0; }
.archive { display: flex; gap: 16px; flex-wrap: wrap; }
tr.hidden td { opacity: 0.55; }
.grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
.field { display: grid; gap: 6px; min-width: 0; }
.wide-f { grid-column: 1 / -1; }
.grades { border: none; padding: 0; margin: 0; display: flex; gap: 16px; flex-wrap: wrap; align-items: center; }
.grades legend { margin-bottom: 6px; width: 100%; }
@media (max-width: 560px) { .grid { grid-template-columns: 1fr; } }
</style>
