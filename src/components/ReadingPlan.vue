<template>
  <section class="reading-plan panel" aria-labelledby="reading-plan-heading">
    <h2 id="reading-plan-heading" class="section-title">{{ t('readingPlan.title') }}</h2>
    <p v-if="!loaded && !error" class="muted" role="status">{{ t('common.loading') }}</p>
    <p v-if="error" class="notice notice-warning" role="alert">{{ error }}</p>
    <template v-if="loaded">
      <section class="card plan-card" aria-labelledby="monthly-reading-title">
        <div class="month-head">
          <h3 id="monthly-reading-title" class="h3">{{ monthLabel(calendar.current) }}</h3>
          <form class="inline-form" @submit.prevent="saveGoal">
            <label class="field goal-field">
              <span class="label">{{ t('readingPlan.goal') }}</span>
              <input v-model="goal" class="input" type="number" min="1" max="12" inputmode="numeric" required />
            </label>
            <button type="submit" class="btn btn-primary btn-sm" :disabled="saving">{{ t('common.save') }}</button>
            <button v-if="current.goal" type="button" class="btn btn-ghost btn-sm" :disabled="saving" @click="update({ month: calendar.current, goal: 0 })">{{ t('readingPlan.clearGoal') }}</button>
          </form>
        </div>
        <div class="monthly-metrics">
          <p><strong>{{ current.confirmed }}</strong> {{ t('readingPlan.confirmed') }}</p>
          <p v-if="current.goal"><strong>{{ current.remaining }}</strong> {{ t('readingPlan.remaining') }}</p>
          <p><strong>{{ calendar.live.reading }}</strong> {{ t('readingPlan.reading') }}</p>
          <p><strong>{{ calendar.live.pending }}</strong> {{ t('readingPlan.pending') }}</p>
          <p><strong>{{ calendar.live.marked }}</strong> {{ t('readingPlan.marked') }}</p>
        </div>
        <progress v-if="current.goal" :max="current.goal" :value="Math.min(current.confirmed, current.goal)" :aria-label="t('readingPlan.title')" />
        <p class="muted">{{ t(current.goal ? 'readingPlan.onlyConfirmed' : 'readingPlan.noGoal') }}</p>
      </section>

      <section class="card plan-card" aria-labelledby="reading-plan-next">
        <h3 id="reading-plan-next" class="h3">{{ t('readingPlan.next') }}</h3>
        <form class="inline-form" @submit.prevent="update({ nextBookId: nextId })">
          <label class="field full">
            <span class="label">{{ t('readingPlan.choose') }}</span>
            <select v-model="nextId" class="select">
              <option value="">{{ t('readingPlan.noNext') }}</option>
              <option v-for="book in availableToPlan" :key="book.id" :value="book.id">{{ book.title }} · {{ book.author }}</option>
            </select>
          </label>
          <button type="submit" class="btn btn-secondary btn-sm" :disabled="saving || nextId === saved.nextBookId">{{ t('common.save') }}</button>
        </form>
        <router-link v-if="planned" :to="`/100-kitap/${planned.id}`" class="link-sm">
          {{ planned.title }} →
        </router-link>
      </section>

      <section class="card plan-card" aria-labelledby="reading-plan-history">
        <h3 id="reading-plan-history" class="h3">{{ t('readingPlan.history') }}</h3>
        <label class="field">
          <span class="label">{{ t('readingPlan.month') }}</span>
          <select v-model="month" class="select">
            <option v-for="record in calendar.months" :key="record.month" :value="record.month">{{ monthLabel(record.month) }}</option>
          </select>
        </label>
        <p class="muted">{{ summary.goal ? t('readingPlan.historyGoal', { done: summary.confirmed, goal: summary.goal }) : t('readingPlan.historyCount', { n: summary.confirmed }) }}</p>
        <ul v-if="summary.books.length" class="history-books">
          <li v-for="book in summary.books" :key="book.id">
            <router-link :to="`/100-kitap/${book.id}`" class="link-sm">{{ book.title }}</router-link>
            <span class="muted">{{ dateLabel(book.verifiedAt) }}</span>
          </li>
        </ul>
        <p v-else class="muted">{{ t('readingPlan.noHistory') }}</p>
      </section>
      <ReadingRecommendations :books="books" :progress="progress" />
    </template>
    <button v-else-if="error" class="btn btn-secondary" type="button" @click="load">{{ t('common.retry') }}</button>
  </section>
</template>

<script setup>
import { computed, onMounted, ref } from 'vue';
import { currentLocale, t } from '@/i18n';
import { get, post, errorMessage } from '@/services/api';
import { loadHundredBooks } from '@/services/hundredList';
import { hundredProgress, readingCalendar } from '@/lib/hundredReading';
import { schoolDateLabel } from '@/lib/schoolCalendar';
import ReadingRecommendations from '@/components/ReadingRecommendations.vue';

const props = defineProps({ progress: { type: Map, required: true }, now: { type: Date, required: true } });
const books = ref([]);
const saved = ref({ goals: {}, nextBookId: '', utcOffset: '+05:00' });
const goal = ref('');
const nextId = ref('');
const month = ref('');
const loaded = ref(false);
const saving = ref(false);
const error = ref('');
const calendar = computed(() => readingCalendar(books.value, props.progress, saved.value.goals, saved.value.utcOffset, props.now));
const current = computed(() => calendar.value.months.find((row) => row.month === calendar.value.current));
const summary = computed(() => calendar.value.months.find((row) => row.month === month.value) || current.value);
const planned = computed(() => books.value.find((book) => book.id === saved.value.nextBookId));
const availableToPlan = computed(() => books.value.filter((book) => {
  const record = hundredProgress(props.progress, book);
  return book.id === saved.value.nextBookId || (!['reading', 'finished'].includes(record?.status) && !['pending', 'confirmed'].includes(record?.verificationStatus));
}));
const dateLabel = (value) => schoolDateLabel(value, saved.value.utcOffset, currentLocale.value);
const monthLabel = (value) => schoolDateLabel(`${value}-01T12:00:00Z`, '+00:00', currentLocale.value, { month: true });

function apply(value) {
  saved.value = value;
  goal.value = current.value.goal || '';
  nextId.value = value.nextBookId;
}

async function load() {
  error.value = '';
  try {
    const [list, plan] = await Promise.all([loadHundredBooks(), get('me/reading-plan')]);
    books.value = list.books.filter((book) => book.isActive !== false);
    apply(plan);
    month.value = calendar.value.current;
    loaded.value = true;
  } catch (err) { error.value = errorMessage(err, currentLocale.value); }
}

async function update(fields) {
  saving.value = true;
  error.value = '';
  try { apply(await post('me/reading-plan', fields)); }
  catch (err) { error.value = errorMessage(err, currentLocale.value); }
  finally { saving.value = false; }
}
const saveGoal = () => update({ month: calendar.value.current, goal: Number(goal.value) });
onMounted(load);
</script>

<style scoped>
.plan-card { display: grid; gap: 12px; }
.month-head, .inline-form { display: flex; align-items: end; gap: 10px; flex-wrap: wrap; }
.month-head { justify-content: space-between; }
.inline-form .field { margin: 0; }
.goal-field { width: min(170px, 100%); }
.inline-form .full { flex: 1 1 260px; min-width: 0; }
.monthly-metrics { display: grid; gap: 8px 14px; grid-template-columns: repeat(auto-fit, minmax(min(100%, 145px), 1fr)); }
.monthly-metrics strong { font-size: var(--fs-xl); }
progress { width: 100%; accent-color: var(--accent); }
.history-books { display: grid; list-style: none; padding: 0; margin: 0; gap: 10px; }
.history-books li { display: flex; justify-content: space-between; flex-wrap: wrap; gap: 5px 10px; }
</style>
