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

    <section class="card block">
      <h3 class="block-title">Біздің команда</h3>
      <p class="muted small">Только имя и роль, без фотографий и персональных данных.</p>
      <ul class="team">
        <li v-for="(m, i) in form.team" :key="i" class="member">
          <label class="field"><span class="label">Имя</span><input v-model="m.name" class="input" maxlength="60" required /></label>
          <label class="field"><span class="label">Роль</span><input v-model="m.role" class="input" maxlength="80" /></label>
          <button type="button" class="btn btn-ghost btn-sm" :aria-label="`Убрать ${m.name}`" @click="form.team.splice(i, 1)">Убрать</button>
        </li>
      </ul>
      <button type="button" class="btn btn-secondary btn-sm add" :disabled="form.team.length >= 12" @click="form.team.push({ name: '', role: '' })">Добавить участника</button>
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
  team: (p.team || []).map((m) => ({ name: m.name, role: m.role || '' })),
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
      team: form.team.filter((m) => m.name.trim()),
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
.block-title { font-size: 1.05rem; margin: 0; }
.block p { margin: 0; }
.field { display: grid; gap: 6px; min-width: 0; }
.team { list-style: none; margin: 0; padding: 0; display: grid; gap: 10px; }
.member { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr) auto; gap: 10px; align-items: end; }
.add { justify-self: start; }
.actions { display: flex; justify-content: flex-end; align-items: center; gap: 12px; flex-wrap: wrap; }
@media (max-width: 560px) { .member { grid-template-columns: 1fr; } }
</style>
