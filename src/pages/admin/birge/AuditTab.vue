<template>
  <section class="audit-tab">
    <p class="muted small">Все изменения программы, описания проекта, выдач вне фонда и исправления записей. Выдачи книг фонда видны также в журнале «Отчёты».</p>
    <p v-if="error" class="notice notice-danger">{{ error }}</p>
    <div v-else-if="rows === null" class="skeleton sk" />
    <p v-else-if="!rows.length" class="muted">Изменений пока нет.</p>
    <div v-else class="table-wrap">
      <table class="table">
        <thead><tr><th>Когда</th><th>Кто</th><th>Действие</th><th>Объект</th><th>Комментарий</th></tr></thead>
        <tbody>
          <tr v-for="a in rows" :key="a.id">
            <td>{{ fmt(a.createdAt) }}</td>
            <td>{{ a.actorEmail }}<div class="muted small">{{ a.actorRole }}</div></td>
            <td>{{ ACTION[a.action] || a.action }}</td>
            <td class="small">{{ a.entityId }}</td>
            <td class="small">{{ a.note }}</td>
          </tr>
        </tbody>
      </table>
    </div>
  </section>
</template>

<script setup>
import { onMounted, ref } from 'vue';
import { errorMessage } from '@/services/api';
import { loadBirgeAudit } from '@/services/birge';

const ACTION = {
  birge_program_seeded: 'Официальная программа сохранена в базе',
  birge_program_imported: 'Импорт официальной программы',
  birge_book_added: 'Книга добавлена',
  birge_book_updated: 'Книга изменена',
  birge_project_updated: 'Описание проекта / команда / архив',
  birge_loan_issue: 'Выдача (вне фонда)',
  birge_loan_return: 'Возврат (вне фонда)',
  birge_record_corrected: 'Запись исправлена',
  birge_record_removed: 'Запись удалена',
};
const rows = ref(null);
const error = ref('');
const fmt = (iso) => (iso ? new Date(iso).toLocaleString('ru-RU', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '');
onMounted(async () => {
  try {
    rows.value = await loadBirgeAudit();
  } catch (err) {
    error.value = errorMessage(err);
  }
});
</script>

<style scoped>
.audit-tab { display: grid; gap: 12px; min-width: 0; }
.small { font-size: var(--fs-xs); }
.sk { height: 240px; border-radius: var(--r-lg); }
</style>
