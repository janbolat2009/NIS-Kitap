<template>
  <div class="page container quiz-work">
    <router-link to="/quiz" class="back">← {{ t('quiz.back') }}</router-link>

    <div v-if="loading" class="card skeleton-card" aria-hidden="true"><span class="skeleton sk-line" /><span class="skeleton sk-line short" /></div>
    <div v-else-if="error" class="notice notice-warning" role="alert">
      <p>{{ error }}</p>
      <button type="button" class="btn btn-secondary btn-sm" @click="load">{{ t('common.retry') }}</button>
    </div>
    <p v-else-if="!work" class="notice notice-info">{{ t('quiz.notFound') }}</p>

    <template v-else>
      <QuizWorkCard :work="work" intro>
        <div class="actions">
          <router-link v-if="work.run" :to="`/quiz/${work.id}/ranking`" class="btn btn-ghost">{{ t('quiz.results') }}</router-link>
        </div>
      </QuizWorkCard>

      <section v-if="mine" class="card mine" aria-live="polite">
        <template v-if="mine.status === 'in_progress'">
          <p>{{ mine.publicName }} · {{ mine.className }}</p>
          <router-link :to="`/quiz/attempt/${mine.attemptId}`" class="btn btn-primary">{{ t('quiz.continue') }}</router-link>
        </template>
        <template v-else>
          <p>{{ mine.publicName }} · {{ mine.className }} · {{ t(`quiz.result.status.${mine.status}`) }}</p>
          <router-link :to="`/quiz/result/${mine.attemptId}`" class="btn btn-secondary">{{ t('quiz.myResult') }}</router-link>
          <p v-if="mine.retakeAllowed" class="notice notice-info">{{ t('quiz.result.retakeAllowed') }}</p>
        </template>
      </section>

      <section v-if="canStart" class="card start" :aria-label="t('quiz.form.title')">
        <div class="rules">
          <h2 class="section-title">{{ t('quiz.form.rulesTitle') }}</h2>
          <ul>
            <li>{{ t('quiz.form.rule1', { min: Math.round(work.durationSec / 60) }) }}</li>
            <li>{{ t('quiz.form.rule2') }}</li>
            <li>{{ t('quiz.form.rule3') }}</li>
            <li>{{ t('quiz.form.rule4') }}</li>
            <li>{{ t('quiz.form.rule5') }}</li>
          </ul>
        </div>

        <form class="form" novalidate @submit.prevent="start(false)">
          <h2 class="section-title">{{ t('quiz.form.title') }}</h2>
          <div class="grid2">
            <label class="field">
              <span class="label">{{ t('quiz.form.firstName') }}</span>
              <input v-model.trim="firstName" class="input" maxlength="40" autocomplete="given-name" required :aria-invalid="fieldError === 'firstName'" />
            </label>
            <label class="field">
              <span class="label">{{ t('quiz.form.lastName') }}</span>
              <input v-model.trim="lastName" class="input" maxlength="40" autocomplete="family-name" required :aria-invalid="fieldError === 'lastName'" />
            </label>
          </div>
          <p class="hint">{{ t('quiz.form.nameHint') }} {{ t('quiz.form.privacy') }}</p>
          <div class="grid2">
            <label class="field">
              <span class="label">{{ t('quiz.form.class') }}</span>
              <select v-model="classId" class="select" required :aria-invalid="fieldError === 'classId'">
                <option value="" disabled>{{ t('quiz.form.chooseClass') }}</option>
                <option v-for="c in classes" :key="c.id" :value="c.id">{{ c.className }}</option>
              </select>
            </label>
            <div class="field">
              <span class="label">{{ t('quiz.form.shanyrak') }}</span>
              <output class="shanyrak" :class="{ empty: !selectedClass }" aria-live="polite">
                {{ selectedClass ? (selectedClass.shanyrakName || '—') : t('quiz.form.shanyrakAuto') }}
              </output>
            </div>
          </div>
          <p v-if="classesLoaded && !classes.length" class="notice notice-warning">{{ t('quiz.form.noClasses') }}</p>
          <p v-if="selectedClass && !selectedClass.shanyrakId" class="notice notice-warning" role="alert">{{ t('quiz.form.noShanyrak', { class: selectedClass.className }) }}</p>
          <p v-if="formError" class="notice notice-danger" role="alert">{{ formError }}</p>
          <button type="submit" class="btn btn-primary btn-lg" :disabled="busy || !formReady">{{ busy ? t('quiz.form.starting') : t('quiz.form.submit') }}</button>
        </form>
      </section>
    </template>

    <div v-if="namesake" class="modal-backdrop" @click.self="namesake = false">
      <div class="modal" role="dialog" aria-modal="true" aria-labelledby="namesake-title">
        <div class="modal-head"><h2 id="namesake-title">{{ t('quiz.namesake.title') }}</h2></div>
        <p>{{ t('quiz.namesake.text', { class: selectedClass?.className || '' }) }}</p>
        <div class="modal-actions">
          <button type="button" class="btn btn-secondary" @click="namesake = false">{{ t('quiz.namesake.cancel') }}</button>
          <button type="button" class="btn btn-primary" :disabled="busy" @click="start(true)">{{ t('quiz.namesake.confirm') }}</button>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { computed, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { t } from '@/i18n';
import { listClasses } from '@/services/schoolService';
import { listWorks, loadAttempt, quizError, startAttempt, storedAttemptForRun } from '@/services/quizService';
import QuizWorkCard from './QuizWorkCard.vue';

const route = useRoute();
const router = useRouter();
const work = ref(null);
const loading = ref(true);
const error = ref('');
const mine = ref(null);
const classes = ref([]);
const classesLoaded = ref(false);
const firstName = ref('');
const lastName = ref('');
const classId = ref('');
const busy = ref(false);
const formError = ref('');
const fieldError = ref('');
const namesake = ref(false);

const selectedClass = computed(() => classes.value.find((c) => c.id === classId.value) || null);
const formReady = computed(() => Boolean(firstName.value && lastName.value && selectedClass.value?.shanyrakId));
const canStart = computed(() => Boolean(work.value?.ready && work.value.run?.status === 'open'
  && (!mine.value || mine.value.retakeAllowed)));

async function loadMine(run) {
  mine.value = null;
  const stored = run ? storedAttemptForRun(run.id) : null;
  if (!stored) return;
  try {
    const a = await loadAttempt(stored.attemptId);
    mine.value = { ...a, attemptId: stored.attemptId };
  } catch {
    mine.value = null; // removed or token lost: the student can start normally
  }
}

async function load() {
  loading.value = true;
  error.value = '';
  try {
    const data = await listWorks();
    work.value = data.works.find((w) => w.id === route.params.workId) || null;
    if (work.value) await loadMine(work.value.run);
  } catch (err) {
    error.value = `${t('quiz.loadError')} ${quizError(err)}`;
  } finally {
    loading.value = false;
  }
  if (canStart.value && !classesLoaded.value) {
    try {
      classes.value = await listClasses();
    } catch {
      classes.value = [];
    }
    classesLoaded.value = true;
  }
}

async function start(confirmNamesake) {
  formError.value = '';
  fieldError.value = '';
  if (!formReady.value) return;
  busy.value = true;
  try {
    const view = await startAttempt({
      runId: work.value.run.id,
      firstName: firstName.value,
      lastName: lastName.value,
      classId: classId.value,
      confirmNamesake,
    });
    namesake.value = false;
    router.push(`/quiz/attempt/${view.attemptId}`);
  } catch (err) {
    if (err.code === 'possible_duplicate') {
      namesake.value = true;
    } else {
      namesake.value = false;
      fieldError.value = err.data?.field || '';
      formError.value = quizError(err);
    }
  } finally {
    busy.value = false;
  }
}

watch(() => route.params.workId, () => route.name === 'QuizWork' && load());
onMounted(load);
</script>

<style scoped>
.quiz-work { display: grid; gap: 18px; max-width: 920px; }
.back { color: var(--text-2); text-decoration: none; font-size: 14px; width: max-content; }
.back:hover { color: var(--text-1); }
.actions { display: flex; flex-wrap: wrap; gap: 8px; }
.mine { padding: 18px; display: flex; flex-wrap: wrap; align-items: center; gap: 12px; }
.mine p { margin: 0; flex: 1 1 240px; }
.mine .notice { flex-basis: 100%; }
.start { padding: 22px; display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1.3fr); gap: 28px; }
.rules ul { margin: 0; padding-left: 18px; display: grid; gap: 8px; color: var(--text-2); line-height: 1.5; }
.form { display: grid; gap: 12px; align-content: start; }
.grid2 { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
.field { display: grid; gap: 6px; }
.shanyrak { display: flex; align-items: center; min-height: 44px; padding: 0 12px; border-radius: 10px; background: var(--surface-2); font-weight: 600; }
.shanyrak.empty { font-weight: 400; color: var(--text-3); }
.hint { margin: -4px 0 0; font-size: 13px; color: var(--text-3); }
.skeleton-card { display: grid; gap: 10px; padding: 18px; }
.sk-line { height: 16px; border-radius: 6px; }
.sk-line.short { width: 40%; }
@media (max-width: 760px) {
  .start { grid-template-columns: 1fr; padding: 16px; gap: 18px; }
  .grid2 { grid-template-columns: 1fr; }
  .form .btn-lg { width: 100%; }
}
</style>
