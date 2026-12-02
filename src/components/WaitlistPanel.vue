<template>
  <section class="waitlist-panel" aria-labelledby="my-waitlist-heading">
    <div class="waitlist-head">
      <h2 id="my-waitlist-heading" class="section-title">{{ t('waitlist.heading') }}</h2>
      <button type="button" class="btn btn-secondary btn-sm" :disabled="loading" @click="load">{{ t('waitlist.refresh') }}</button>
    </div>
    <p v-if="loading && !tickets.length" class="muted" role="status">{{ t('common.loading') }}</p>
    <p v-if="error" class="notice notice-warning" role="alert">{{ error }}</p>
    <p v-else-if="!loading && !tickets.length" class="muted">{{ t('waitlist.empty') }}</p>
    <p v-if="feedback" class="notice notice-success" role="status">{{ feedback }}</p>
    <ul v-if="tickets.length" class="rows">
      <li v-for="item in tickets" :key="item.ticketId" class="row-item">
        <div class="row-main">
          <router-link :to="{ path: `/book/${encodeURIComponent(item.bookTitle)}`, hash: '#reserve' }" class="row-title link-sm">{{ item.bookTitle }}</router-link>
          <p class="row-meta">{{ t('waitlist.joined', { date: date(item.joinedAt) }) }}</p>
          <p v-if="item.status === 'offered'" class="offer-text">{{ t('waitlist.acceptUntil', { time: date(item.offerUntil, true) }) }}</p>
          <p v-else class="row-meta">{{ item.position ? t('waitlist.approx', { n: item.position }) : t('waitlist.waiting') }}</p>
        </div>
        <div class="row-actions">
          <button v-if="item.status === 'offered'" type="button" class="btn btn-primary btn-sm" :disabled="Boolean(working)" @click="respond(item, true)">{{ t('waitlist.accept') }}</button>
          <button type="button" class="btn btn-secondary btn-sm" :disabled="Boolean(working)" @click="respond(item, false)">
            {{ t(item.status === 'offered' ? 'waitlist.decline' : 'waitlist.leave') }}
          </button>
        </div>
      </li>
    </ul>
  </section>
</template>

<script setup>
import { onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { t, currentLocale } from '@/i18n';
import { session } from '@/stores/session';
import { errorMessage } from '@/services/api';
import { getMyWaitlist, respondToWaitlist } from '@/services/library';
import { schoolDateLabel } from '@/lib/schoolCalendar';

const props = defineProps({ refreshKey: { type: String, default: '' } });
const tickets = ref([]);
const loading = ref(false);
const working = ref('');
const error = ref('');
const feedback = ref('');
let timer;
const date = (value, time = false) => schoolDateLabel(value, session.school?.utcOffset, currentLocale.value, { time });

async function load({ keepError = false } = {}) {
  if (loading.value) return;
  const uid = session.uid;
  loading.value = true;
  if (!keepError) error.value = '';
  try {
    const current = await getMyWaitlist();
    if (session.uid === uid) tickets.value = current;
  } catch (err) {
    if (!keepError) error.value = errorMessage(err, currentLocale.value);
  } finally { loading.value = false; }
}

async function respond(item, accept) {
  working.value = item.ticketId;
  error.value = '';
  feedback.value = '';
  try {
    const result = await respondToWaitlist(item, accept);
    if (result.status === 'expired') error.value = t('waitlist.expired');
    else feedback.value = t(result.status === 'accepted' ? 'waitlist.accepted' : 'waitlist.left');
    await load({ keepError: Boolean(error.value) });
  } catch (err) {
    error.value = errorMessage(err, currentLocale.value);
    await load({ keepError: true });
  } finally { working.value = ''; }
}

const onFocus = () => load();
watch(() => props.refreshKey, () => load());
onMounted(() => {
  load();
  window.addEventListener('focus', onFocus);
  timer = setInterval(() => { if (!document.hidden) load(); }, 60_000);
});
onBeforeUnmount(() => {
  window.removeEventListener('focus', onFocus);
  clearInterval(timer);
});
</script>

<style scoped>
.waitlist-panel { display: grid; gap: 12px; }
.waitlist-head { display: flex; flex-wrap: wrap; gap: 10px; align-items: center; justify-content: space-between; }
.offer-text { color: var(--success); font-weight: 650; margin-top: 4px; }
@media (max-width: 560px) {
  .waitlist-panel .row-item { align-items: stretch; flex-direction: column; }
  .waitlist-panel .row-actions { flex-wrap: wrap; justify-content: flex-start; }
}
</style>
