<template>
  <section class="staff-waitlist" aria-labelledby="staff-waitlist-heading">
    <div class="toolbar">
      <h2 id="staff-waitlist-heading" class="section-title">{{ t('waitlist.heading') }}</h2>
      <button type="button" class="btn btn-secondary btn-sm" :disabled="busy" @click="load">{{ t('waitlist.refresh') }}</button>
    </div>
    <p v-if="error" class="notice notice-warning" role="alert">{{ error }}</p>
    <p v-if="busy" class="muted" role="status">{{ t('common.loading') }}</p>
    <template v-else>
      <p v-if="!books.length && !error" class="muted">{{ t('waitlist.staffEmpty') }}</p>
      <label v-if="books.length" class="field">
        <span class="label">{{ t('descriptions.book') }}</span>
        <select v-model="selected" class="select" @change="loadTickets">
          <option value="">{{ t('descriptions.choose') }}</option>
          <option v-for="book in books" :key="book.bookId" :value="book.bookId">{{ book.title }} · {{ t('waitlist.summary', book) }}</option>
        </select>
      </label>
      <p v-if="limited" class="muted">{{ t('waitlist.staffLimit') }}</p>
      <template v-if="detail">
        <p v-if="!detail.tickets.length" class="muted">{{ t('waitlist.staffEmpty') }}</p>
        <ul v-else class="rows">
          <li v-for="ticket in detail.tickets" :key="ticket.ticketId" class="row-item">
            <div class="row-main">
              <p class="row-title">{{ t(ticket.status === 'offered' ? 'waitlist.offered' : 'waitlist.waiting') }} · {{ ticket.ticketId.slice(0, 8) }}</p>
              <p class="row-meta">{{ t('waitlist.joined', { date: date(ticket.joinedAt) }) }}</p>
            </div>
            <div class="row-meta">
              <p v-if="ticket.position">{{ t('waitlist.approx', { n: ticket.position }) }}</p>
              <p v-if="ticket.offerUntil">{{ t('waitlist.acceptUntil', { time: date(ticket.offerUntil) }) }}</p>
              <p v-if="ticket.mail">{{ t(`libraryMail.states.${ticket.mail}`) }}</p>
            </div>
          </li>
        </ul>
      </template>
    </template>
  </section>
</template>

<script setup>
import { onMounted, ref } from 'vue';
import { t, currentLocale } from '@/i18n';
import { get, errorMessage } from '@/services/api';
import { session } from '@/stores/session';
import { schoolDateLabel } from '@/lib/schoolCalendar';

const books = ref([]);
const limited = ref(false);
const selected = ref('');
const detail = ref(null);
const busy = ref(false);
const error = ref('');
const date = (value) => schoolDateLabel(value, session.school?.utcOffset, currentLocale.value, { time: true });

async function load() {
  busy.value = true;
  error.value = '';
  try {
    const result = await get('admin/waitlist');
    books.value = result.books;
    limited.value = result.limited;
    if (selected.value && books.value.some((book) => book.bookId === selected.value)) {
      detail.value = await get('admin/waitlist', { bookId: selected.value });
    } else {
      selected.value = '';
      detail.value = null;
    }
  } catch (err) { error.value = errorMessage(err, currentLocale.value); }
  finally { busy.value = false; }
}

async function loadTickets() {
  detail.value = null;
  if (!selected.value) return;
  busy.value = true;
  error.value = '';
  try { detail.value = await get('admin/waitlist', { bookId: selected.value }); }
  catch (err) { error.value = errorMessage(err, currentLocale.value); }
  finally { busy.value = false; }
}
onMounted(load);
</script>

<style scoped>
.staff-waitlist { display: grid; gap: 12px; }
.toolbar { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; justify-content: space-between; }
@media (max-width: 520px) { .row-item { flex-direction: column; align-items: flex-start; } }
</style>
