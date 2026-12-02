<template>
  <div class="page container quiz-home">
    <header class="page-head">
      <div>
        <h1 class="page-title">{{ t('quiz.title') }}</h1>
        <p class="page-lead">{{ t('quiz.lead') }}</p>
      </div>
    </header>

    <div v-if="loading" class="cards" aria-hidden="true">
      <div v-for="n in 2" :key="n" class="card work skeleton-card"><span class="skeleton sk-cover" /><span class="skeleton sk-line" /><span class="skeleton sk-line short" /></div>
    </div>
    <div v-else-if="error" class="notice notice-warning" role="alert">
      <p>{{ error }}</p>
      <button type="button" class="btn btn-secondary btn-sm" @click="load">{{ t('common.retry') }}</button>
    </div>
    <p v-else-if="!works.length" class="empty">{{ t('quiz.empty') }}</p>
    <div v-else class="cards">
      <QuizWorkCard v-for="w in works" :key="w.id" :work="w" />
    </div>
  </div>
</template>

<script setup>
import { onMounted, ref } from 'vue';
import { t } from '@/i18n';
import { listWorks, quizError } from '@/services/quizService';
import QuizWorkCard from './QuizWorkCard.vue';

const works = ref([]);
const loading = ref(true);
const error = ref('');

async function load() {
  loading.value = true;
  error.value = '';
  try {
    works.value = (await listWorks()).works;
  } catch (err) {
    error.value = `${t('quiz.loadError')} ${quizError(err)}`;
  } finally {
    loading.value = false;
  }
}

onMounted(load);
</script>

<style scoped>
.cards { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 520px), 1fr)); gap: 18px; }
.skeleton-card { display: grid; gap: 10px; padding: 18px; }
.sk-cover { height: 140px; border-radius: 10px; }
.sk-line { height: 14px; border-radius: 6px; }
.sk-line.short { width: 50%; }
</style>
