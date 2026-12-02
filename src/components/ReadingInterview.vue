<template>
  <section class="interview card" aria-labelledby="interview-heading">
    <h2 id="interview-heading" ref="heading" class="h3" tabindex="-1">{{ t('interview.start') }}</h2>
    <p v-if="!attempt" class="muted">{{ t('interview.rules') }}</p>
    <p v-if="error" class="notice notice-warning" role="alert">{{ error }}</p>

    <template v-if="attempt">
      <ol v-if="attempt.turns.length" class="turns" :aria-label="t('interview.history')">
        <li v-for="turn in attempt.turns" :key="turn.questionId">
          <p class="prompt">{{ turn.question }}</p>
          <p class="answer">{{ turn.answer }}</p>
        </li>
      </ol>

      <form v-if="active" class="answer-form" @submit.prevent="submitAnswer">
        <p class="muted">{{ t('interview.step', { n: attempt.question.number, total: attempt.total }) }} · {{ t('interview.until', { time: deadline }) }}</p>
        <p id="interview-question" ref="questionHeading" class="prompt" tabindex="-1">{{ attempt.question.text }}</p>
        <label for="interview-answer" class="label">{{ t('interview.answer') }}</label>
        <textarea id="interview-answer" v-model="answer" class="textarea" aria-describedby="interview-question" maxlength="900" rows="4" required />
        <button type="submit" class="btn btn-primary" :disabled="busy || !answer.trim()">{{ t('interview.submit') }}</button>
      </form>

      <template v-else>
        <p class="notice" :class="resultClass" role="status">{{ t(`interview.result.${attempt.status}`) }}</p>
        <p v-if="attempt.score !== null" class="muted">{{ t('interview.score', { n: attempt.score, max: attempt.maxScore }) }}</p>
        <p v-if="feedback" class="muted">{{ t(feedback) }}</p>
      </template>
    </template>

    <p v-if="busy" class="muted" role="status">{{ t('interview.working') }}</p>
    <div v-if="available && (!attempt || ['expired', 'retry'].includes(attempt.status) || canRestart)" class="actions">
      <button type="button" class="btn btn-primary" :disabled="busy" @click="start">
        {{ t(attempt ? 'interview.tryAgain' : 'interview.begin') }}
      </button>
    </div>
  </section>
</template>

<script setup>
import { computed, nextTick, onMounted, ref, watch } from 'vue';
import { currentLocale, t } from '@/i18n';
import { errorMessage, post } from '@/services/api';

const props = defineProps({
  hundredId: { type: String, required: true },
  initialAttempt: { type: Object, default: null },
  available: Boolean,
  canRestart: Boolean,
});
const emit = defineEmits(['update']);
const attempt = ref(props.initialAttempt);
const heading = ref(null);
const questionHeading = ref(null);
const answer = ref('');
const busy = ref(false);
const error = ref('');
const active = computed(() => Boolean(attempt.value?.question && attempt.value.status === 'active'));
const deadline = computed(() => new Date(attempt.value.expiresAt).toLocaleTimeString(
  { kz: 'kk-KZ', ru: 'ru-RU', en: 'en-GB' }[currentLocale.value], { hour: '2-digit', minute: '2-digit' },
));
const resultClass = computed(() => attempt.value.status === 'passed' ? 'notice-success' : 'notice-info');
const feedback = computed(() => {
  if (!attempt.value?.turns?.length || active.value) return '';
  if (attempt.value.turns.some((turn) => turn.kind === 'fact' && !turn.uncertain && turn.score < 2)) return 'interview.factsFeedback';
  if (attempt.value.turns.some((turn) => !turn.uncertain && turn.score < 2)) return 'interview.reasoningFeedback';
  return '';
});

async function run(send) {
  busy.value = true;
  error.value = '';
  try {
    const updated = await send();
    if (updated.id !== attempt.value?.id || updated.question?.id !== attempt.value?.question?.id) answer.value = '';
    attempt.value = updated;
    emit('update', updated);
    await nextTick();
    (questionHeading.value || heading.value)?.focus();
  } catch (err) {
    error.value = errorMessage(err, currentLocale.value);
    if (err.code === 'interview_expired' && attempt.value) {
      attempt.value = { ...attempt.value, status: 'expired', question: null };
      emit('update', attempt.value);
    }
  } finally {
    busy.value = false;
  }
}

const start = () => run(() => post('reading/interview/start', { hundredId: props.hundredId, locale: currentLocale.value }));
const submitAnswer = () => run(() => post(`reading/interview/${attempt.value.id}/answer`, { questionId: attempt.value.question.id, answer: answer.value }));
watch(() => props.initialAttempt, (value) => { attempt.value = value; });
onMounted(() => heading.value?.focus());
</script>

<style scoped>
.interview { display: grid; gap: 14px; margin-top: 16px; padding: clamp(14px, 3vw, 24px); min-width: 0; }
.interview p, .interview h2 { overflow-wrap: anywhere; }
.turns { display: grid; gap: 12px; list-style: none; padding: 0; margin: 0; }
.turns li { border-bottom: 1px solid var(--line); padding-bottom: 12px; }
.prompt { font-weight: 700; line-height: 1.45; }
.answer { color: var(--text-2); margin: 5px 0 0; white-space: pre-wrap; }
.answer-form { display: grid; gap: 8px; min-width: 0; }
.answer-form button { justify-self: start; }
.answer-form .textarea { width: 100%; min-width: 0; }
@media (max-width: 480px) { .answer-form button, .actions .btn { width: 100%; } }
</style>
