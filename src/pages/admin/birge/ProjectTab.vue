<template>
  <form class="project-tab" @submit.prevent="save">
    <p class="muted small">Тексты страницы «NIS-пен бірге оқиық» на трёх языках. Цели и правила — по одному пункту на строку. Если перевода нет, показывается казахский текст.</p>

    <div class="tabs lang-tabs" role="tablist" aria-label="Язык">
      <button v-for="l in LOCALES" :key="l.key" type="button" class="tab" role="tab" :aria-selected="lang === l.key" @click="lang = l.key">{{ l.label }}</button>
    </div>

    <section class="card block">
      <label class="field"><span class="label">Краткое описание проекта ({{ langLabel }})</span>
        <textarea v-model="form.description[lang]" class="textarea" rows="3" maxlength="1500" />
      </label>
      <label class="field"><span class="label">Цели проекта ({{ langLabel }}) — каждая с новой строки</span>
        <textarea v-model="form.goals[lang]" class="textarea" rows="5" placeholder="Например: развивать интерес к казахской литературе" />
      </label>
      <label class="field"><span class="label">Правила участия ({{ langLabel }}) — каждое с новой строки</span>
        <textarea v-model="form.rules[lang]" class="textarea" rows="6" />
      </label>
    </section>

    <div class="actions">
      <span v-if="data.project?.updatedAt" class="muted small">Последнее изменение: {{ fmt(data.project.updatedAt) }}</span>
      <button type="submit" class="btn btn-primary" :disabled="busy">Сохранить</button>
    </div>
  </form>
</template>

<script setup>
import { computed, reactive, ref } from 'vue';
import { toast } from '@/stores/ui';
import { errorMessage } from '@/services/api';
import { saveBirgeProject } from '@/services/birge';

const props = defineProps({ data: { type: Object, required: true } });
const emit = defineEmits(['changed']);
const LOCALES = [{ key: 'kz', label: 'Қазақша' }, { key: 'ru', label: 'Русский' }, { key: 'en', label: 'English' }];
const lang = ref('kz');
const langLabel = computed(() => LOCALES.find((l) => l.key === lang.value).label);
const busy = ref(false);
const p = props.data.project || {};
const lines = (obj) => Object.fromEntries(LOCALES.map((l) => [l.key, (obj?.[l.key] || []).join('\n')]));
const form = reactive({
  description: { kz: '', ru: '', en: '', ...(p.description || {}) },
  goals: lines(p.goals),
  rules: lines(p.rules),
});
const toList = (text) => String(text || '').split('\n').map((s) => s.trim()).filter(Boolean);
const fmt = (iso) => new Date(iso).toLocaleString('ru-RU', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

async function save() {
  busy.value = true;
  try {
    await saveBirgeProject({
      description: form.description,
      goals: Object.fromEntries(LOCALES.map((l) => [l.key, toList(form.goals[l.key])])),
      rules: Object.fromEntries(LOCALES.map((l) => [l.key, toList(form.rules[l.key])])),
    });
    toast('Сохранено');
    emit('changed');
  } catch (err) {
    toast(errorMessage(err), { type: 'error' });
  } finally {
    busy.value = false;
  }
}
</script>

<style scoped>
.project-tab { display: grid; gap: 16px; min-width: 0; }
.small { font-size: var(--fs-xs); }
.lang-tabs { margin: 0; }
.block { padding: 18px; display: grid; gap: 12px; }
.block p { margin: 0; }
.field { display: grid; gap: 6px; min-width: 0; }
.actions { display: flex; justify-content: flex-end; align-items: center; gap: 12px; flex-wrap: wrap; }
</style>
