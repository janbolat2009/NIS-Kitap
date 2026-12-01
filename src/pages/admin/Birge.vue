<template>
  <section class="birge-admin">
    <div class="head">
      <div>
        <h2 class="section-title">NIS-пен бірге оқиық — Статистика</h2>
        <p class="muted small">
          Ученики 7–9 классов, только книги на казахском языке.
          <span v-if="data">Данные на {{ fmt(data.generatedAt) }} · учебный год {{ data.school.currentAcademicYear }}.</span>
        </p>
      </div>
      <button type="button" class="btn btn-secondary btn-sm" :disabled="loading" @click="load">{{ loading ? 'Загрузка…' : 'Обновить' }}</button>
    </div>

    <div class="tabs sub-tabs" role="tablist">
      <button v-for="s in sections" :key="s.key" type="button" class="tab" role="tab" :aria-selected="tab === s.key" @click="tab = s.key">{{ s.label }}</button>
    </div>

    <p v-if="error" class="notice notice-danger">{{ error }} <button type="button" class="btn btn-sm btn-secondary" @click="load">Повторить</button></p>
    <div v-else-if="!data" class="sk-wrap">
      <div class="stats"><div v-for="n in 6" :key="n" class="skeleton sk-stat" /></div>
      <div class="skeleton sk-block" />
    </div>
    <template v-else>
      <StatsTab v-if="tab === 'stats'" :data="data" />
      <LoansTab v-else-if="tab === 'loans'" :data="data" :can-fix="can('birge.manage')" @changed="load" />
      <ProgramTab v-else-if="tab === 'program'" :data="data" @changed="load" />
      <ProjectTab v-else-if="tab === 'project'" :data="data" @changed="load" />
      <AuditTab v-else-if="tab === 'audit'" />
    </template>
  </section>
</template>

<script setup>
import { computed, onMounted, ref } from 'vue';
import { session } from '@/stores/session';
import { errorMessage } from '@/services/api';
import { loadStaffData } from '@/services/birge';
import StatsTab from './birge/StatsTab.vue';
import LoansTab from './birge/LoansTab.vue';
import ProgramTab from './birge/ProgramTab.vue';
import ProjectTab from './birge/ProjectTab.vue';
import AuditTab from './birge/AuditTab.vue';

const can = (p) => session.permissions.includes(p);
const ALL = [
  { key: 'stats', label: 'Статистика', any: ['birge.view'] },
  { key: 'loans', label: 'Выдача и возврат', any: ['loans.manage'] },
  { key: 'program', label: 'Программа', any: ['birge.manage'] },
  { key: 'project', label: 'О проекте и команда', any: ['birge.manage'] },
  { key: 'audit', label: 'История изменений', any: ['birge.view', 'birge.manage'] },
];
const sections = computed(() => ALL.filter((s) => s.any.some(can)));
const tab = ref(sections.value[0]?.key || 'stats');
const data = ref(null);
const loading = ref(false);
const error = ref('');
const fmt = (iso) => (iso ? new Date(iso).toLocaleString('ru-RU', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '');

async function load() {
  loading.value = true;
  error.value = '';
  try {
    data.value = await loadStaffData();
  } catch (err) {
    error.value = errorMessage(err);
  } finally {
    loading.value = false;
  }
}
onMounted(load);
</script>

<style scoped>
.birge-admin { display: grid; gap: 16px; min-width: 0; }
.head { display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; flex-wrap: wrap; }
.head .section-title { margin: 0; }
.head p { margin: 4px 0 0; }
.sub-tabs { margin-bottom: 4px; }
.small { font-size: var(--fs-xs); }
.sk-wrap { display: grid; gap: 16px; }
.sk-stat { height: 84px; border-radius: var(--r-md); }
.sk-block { height: 320px; border-radius: var(--r-lg); }
</style>
