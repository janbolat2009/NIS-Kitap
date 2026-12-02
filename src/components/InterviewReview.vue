<template>
  <div class="attempt-review">
    <p>{{ t('interview.staffVersion', { rubric: attempt.rubricVersion, bank: attempt.bankVersion }) }}</p>
    <ol>
      <li v-for="turn in attempt.turns" :key="turn.questionId">
        <p><strong>{{ turn.question }}</strong></p>
        <p class="answer">{{ turn.answer }}</p>
        <p>{{ t('interview.staffScore', { n: turn.score ?? '—' }) }}<span v-if="turn.uncertain"> · {{ t('interview.staffUnclear') }}</span> · {{ turn.source }}</p>
        <ul>
          <li v-for="(criterion, index) in turn.criteria" :key="index">
            {{ criterion }}<span v-if="evidence(turn, index)"> · «{{ evidence(turn, index) }}»</span>
          </li>
        </ul>
      </li>
    </ol>
  </div>
</template>

<script setup>
import { t } from '@/i18n';
defineProps({ attempt: { type: Object, required: true } });
const evidence = (turn, index) => turn.matches.find((match) => match.criterion === index + 1)?.quote;
</script>

<style scoped>
.attempt-review { margin: 12px 0; overflow-wrap: anywhere; }
.attempt-review ol { display: grid; gap: 12px; padding-inline-start: 20px; }
.answer { white-space: pre-wrap; color: var(--text-2); }
</style>
