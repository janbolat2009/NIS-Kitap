<template>
  <section class="description-editor" aria-labelledby="description-editor-heading">
    <h2 id="description-editor-heading" class="section-title">{{ t('descriptions.editor') }}</h2>
    <label class="field">
      <span class="label">{{ t('descriptions.book') }}</span>
      <select v-model="selected" class="select" :disabled="busy" @change="open">
        <option value="">{{ t('descriptions.choose') }}</option>
        <option v-for="book in books" :key="book.id" :value="book.id">{{ book.title }} · {{ book.author }}</option>
      </select>
    </label>
    <p v-if="error" class="notice notice-warning" role="alert">{{ error }}</p>
    <p v-if="message" class="notice notice-success" role="status">{{ message }}</p>
    <template v-if="record">
      <p role="status">{{ t(`descriptions.state.${record.state}`) }}
        <span v-if="record.published && record.state !== 'published'" class="muted"> · {{ t('descriptions.publicPrevious') }}</span>
      </p>
      <p v-if="record.note" class="notice notice-info">{{ t(`descriptions.notes.${record.note}`) }}</p>
      <p v-if="record.draft?.reviewedAt || record.published?.reviewedAt" class="muted">{{ t('descriptions.checked', {
        date: record.draft?.reviewedAt || record.published?.reviewedAt,
      }) }}</p>
      <form class="card editor-form" @submit.prevent="send('save')">
        <label class="field">
          <span class="label">{{ t('descriptions.mainLanguage') }}</span>
          <select v-model="form.language" class="select" :disabled="busy">
            <option v-for="lang in locales" :key="lang" :value="lang">{{ t(`libraryStat.languages.${lang}`) }}</option>
          </select>
        </label>
        <label v-for="lang in locales" :key="lang" class="field text-field">
          <span class="label">{{ t(`libraryStat.languages.${lang}`) }}</span>
          <textarea v-model="form.text[lang]" class="textarea" rows="3" maxlength="900"
            :required="lang === form.language" :minlength="lang === form.language ? 35 : undefined" :disabled="busy" />
        </label>
        <label class="field">
          <span class="label">{{ t('descriptions.sourceName') }}</span>
          <input v-model.trim="form.source" class="input" minlength="3" maxlength="220" required :disabled="busy" />
        </label>
        <label class="field">
          <span class="label">{{ t('descriptions.sourceUrl') }}</span>
          <input v-model.trim="form.url" class="input" type="url" maxlength="500" :disabled="busy" />
        </label>
        <div class="actions">
          <button type="submit" class="btn btn-secondary" :disabled="busy || !dirty">{{ t('descriptions.saveDraft') }}</button>
          <button v-if="record.state === 'draft' && record.draft" type="button" class="btn btn-secondary" :disabled="busy || dirty" @click="send('verify')">{{ t('descriptions.verify') }}</button>
          <button v-if="record.state === 'verified'" type="button" class="btn btn-primary" :disabled="busy || dirty" @click="send('publish')">{{ t('descriptions.publish') }}</button>
        </div>
      </form>
    </template>
  </section>
</template>

<script setup>
import { computed, onMounted, ref } from 'vue';
import { currentLocale, t } from '@/i18n';
import { get, post, errorMessage } from '@/services/api';
import { loadHundredBooks } from '@/services/hundredList';

const locales = ['kz', 'ru', 'en'];
const books = ref([]);
const selected = ref('');
const record = ref(null);
const busy = ref(false);
const error = ref('');
const message = ref('');
const editable = (row) => ({ language: row?.language || currentLocale.value, text: { kz: '', ru: '', en: '', ...row?.text }, source: row?.source || '', url: row?.url || '' });
const savedForm = () => editable(record.value?.draft || record.value?.published);
const form = ref(editable());
const dirty = computed(() => JSON.stringify(form.value) !== JSON.stringify(savedForm()));
const path = () => `admin/hundred/${selected.value}/description`;

function apply(result) {
  record.value = result;
  form.value = savedForm();
}

async function open() {
  record.value = null;
  error.value = '';
  message.value = '';
  if (!selected.value) return;
  busy.value = true;
  try { apply(await get(path())); }
  catch (err) { error.value = errorMessage(err, currentLocale.value); }
  finally { busy.value = false; }
}

async function send(action) {
  busy.value = true;
  error.value = '';
  message.value = '';
  try {
    const next = await post(path(), { action, revision: record.value.revision, ...form.value });
    apply(next);
    message.value = t(`descriptions.saved.${action}`);
  } catch (err) { error.value = errorMessage(err, currentLocale.value); }
  finally { busy.value = false; }
}

onMounted(async () => {
  try { books.value = (await loadHundredBooks()).books.filter((book) => book.isActive !== false); }
  catch (err) { error.value = errorMessage(err, currentLocale.value); }
});
</script>

<style scoped>
.description-editor, .editor-form { display: grid; gap: 12px; }
.editor-form .field { margin: 0; min-width: 0; }
.editor-form { grid-template-columns: repeat(2, minmax(0, 1fr)); }
.text-field, .actions { grid-column: 1 / -1; }
.actions { display: flex; flex-wrap: wrap; gap: 8px; }
@media (max-width: 580px) { .editor-form { grid-template-columns: 1fr; } }
</style>
