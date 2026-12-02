<template>
  <details class="card materials" @toggle="loadBooks">
    <summary>{{ t('interview.materials') }}</summary>
    <form class="material-form" @submit.prevent="save">
      <label class="field">
        <span class="label">{{ t('interview.materialBook') }}</span>
        <select v-model="selected" class="select" :disabled="busy" required @change="loadBank">
          <option value="" disabled>{{ t('interview.chooseBook') }}</option>
          <option v-for="book in books" :key="book.id" :value="book.id">{{ book.title }} · {{ book.author }}</option>
        </select>
      </label>
      <template v-if="loaded">
        <p v-if="published" class="notice notice-info">{{ t('interview.materialPublished', { n: version }) }}</p>
        <label class="field">
          <span class="label">{{ t('interview.materialJson') }}</span>
          <span class="muted">{{ t('interview.materialHint') }}</span>
          <textarea v-model="raw" class="textarea" rows="9" spellcheck="false" required />
        </label>
        <label class="check"><input v-model="approved" type="checkbox" /> {{ t('interview.approveMaterial') }}</label>
        <button type="submit" class="btn btn-secondary" :disabled="busy || (published && !approved)">{{ t('common.save') }}</button>
      </template>
      <p v-if="error" class="notice notice-warning" role="alert">{{ error }}</p>
    </form>
  </details>
</template>

<script setup>
import { ref } from 'vue';
import { currentLocale, t } from '@/i18n';
import { toast } from '@/stores/ui';
import { get, post, errorMessage } from '@/services/api';
import { loadHundredBooks } from '@/services/library';

const books = ref([]);
const selected = ref('');
const raw = ref('');
const loaded = ref(false);
const busy = ref(false);
const error = ref('');
const version = ref(0);
const approved = ref(false);
const published = ref(false);

async function loadBooks(event) {
  if (!event.currentTarget.open || books.value.length) return;
  try {
    const list = await loadHundredBooks();
    books.value = list.books.filter((book) => book.isActive !== false);
  } catch (err) {
    error.value = errorMessage(err, currentLocale.value);
  }
}

function setBank(bank) {
  version.value = bank?.version || 0;
  published.value = Boolean(bank?.approved);
  approved.value = false;
  raw.value = JSON.stringify(bank ? {
    language: bank.language, sources: bank.sources, questions: bank.questions,
  } : {
    language: 'kz', sources: [],
    questions: [{ kind: 'fact', topic: 'characters', prompts: { kz: '' }, criteria: ['', ''], acceptedAnswers: [], source: '' }],
  }, null, 2);
}

async function loadBank() {
  loaded.value = false;
  busy.value = true;
  error.value = '';
  try {
    setBank(await get(`admin/reading/materials/${selected.value}`));
    loaded.value = true;
  } catch (err) {
    error.value = errorMessage(err, currentLocale.value);
  } finally {
    busy.value = false;
  }
}

async function save() {
  busy.value = true;
  error.value = '';
  try {
    const body = JSON.parse(raw.value);
    const saved = await post(`admin/reading/materials/${selected.value}`, { ...body, version: version.value, approved: approved.value });
    setBank(saved);
    toast(t(saved.approved ? 'interview.materialApproved' : 'interview.materialDraft'));
  } catch (err) {
    error.value = err instanceof SyntaxError ? t('interview.invalidJson') : errorMessage(err, currentLocale.value);
  } finally {
    busy.value = false;
  }
}
</script>

<style scoped>
.materials summary { cursor: pointer; font-weight: 700; }
.material-form { display: grid; gap: 12px; margin-top: 14px; }
.material-form .textarea { font-family: ui-monospace, monospace; width: 100%; }
.material-form .btn { justify-self: start; }
</style>
