<template>
  <div class="page container book-page">
    <button type="button" class="btn btn-ghost btn-sm back" @click="goBack">← {{ t('book.back') }}</button>

    <div v-if="loading" class="layout"><div class="skeleton cover-sk" /><div><div class="skeleton" style="height: 40px; width: 70%" /><div class="skeleton" style="height: 20px; width: 40%; margin-top: 12px" /></div></div>

    <div v-else-if="!book" class="empty">
      <h3>{{ t('book.notFound') }}</h3><p>{{ t('book.notFoundLead') }}</p>
      <router-link to="/catalog" class="btn btn-primary">{{ t('nav.catalog') }}</router-link>
    </div>

    <template v-else>
      <article class="layout">
        <div class="info">
          <div class="identity">
            <p v-if="hundred" class="badge badge-warm">{{ t('book.hundredBadge') }}</p>
            <h1 class="title">{{ book.title }}</h1>
            <p class="author">{{ book.author }}</p>
            <a v-if="av && (av.total > 0 || myLoan)" href="#reserve" class="reserve-jump">{{ myLoan ? t('loan.code') : t(showWaitlist ? 'waitlist.join' : 'loan.reserve') }} ↓</a>
          </div>
          <BookCover :book="book" size="large" class="detail-cover" />
          <dl class="meta">
            <div v-if="book.language"><dt>{{ t('book.language') }}</dt><dd>{{ book.language }}</dd></div>
            <div v-if="genre"><dt>{{ t('book.genre') }}</dt><dd>{{ genre }}</dd></div>
            <div v-if="book.year"><dt>{{ t('book.year') }}</dt><dd>{{ book.year }}</dd></div>
            <div v-if="details?.isbn"><dt>{{ t('book.isbn') }}</dt><dd>{{ details.isbn }}</dd></div>
          </dl>

          <section class="desc" aria-labelledby="description-title">
            <h2 id="description-title" class="section-title">{{ t('book.description') }}</h2>
            <p v-if="details">{{ details.description || t('book.noDescription') }}</p>
            <div v-else class="description-skeleton" aria-hidden="true"><span v-for="n in 4" :key="n" class="skeleton" /></div>
          </section>

          <section id="reserve" class="fund" :aria-label="t('book.fund')">
            <h2 class="h3">{{ t('book.fund') }}</h2>
            <p v-if="!av" class="muted">{{ t('common.loading') }}</p>
            <dl v-else class="counters">
              <div><dt>{{ t('loan.total') }}</dt><dd class="tabular">{{ av.total }}</dd></div>
              <div class="ok"><dt>{{ t('loan.available') }}</dt><dd class="tabular">{{ av.available }}</dd></div>
              <div><dt>{{ t('loan.held') }}</dt><dd class="tabular">{{ av.held }}</dd></div>
              <div><dt>{{ t('loan.issuedCount') }}</dt><dd class="tabular">{{ av.issued }}</dd></div>
            </dl>
            <p v-if="queue?.waiting || queue?.offered" class="hint" role="status">{{ t('waitlist.summary', queue) }}</p>

            <div v-if="myLoan" class="loan" :class="`is-${myLoan.status}`">
              <div class="loan-head"><span class="badge badge-info">{{ t(`loan.${myLoan.status}`) }}</span><span class="muted">{{ t('loan.code') }}: <b class="tabular">{{ myLoan.code }}</b></span></div>
              <p v-if="myLoan.pickup" class="loan-line">{{ t('loan.pickup') }}: {{ fmtDate(myLoan.pickup.start) }}, {{ myLoan.pickup.from }}–{{ myLoan.pickup.to }}, {{ myLoan.pickup.place }}</p>
              <p v-if="myLoan.holdUntil && ['requested', 'ready'].includes(myLoan.status)" class="loan-line">{{ t('loan.holdUntil') }}: {{ fmtDateTime(myLoan.holdUntil) }}</p>
              <p v-if="myLoan.dueDate && myLoan.status === 'issued'" class="loan-line">{{ t('loan.due') }}: {{ fmtDate(myLoan.dueDate) }}</p>
              <button v-if="['requested', 'ready'].includes(myLoan.status)" type="button" class="btn btn-danger btn-sm" :disabled="busy" @click="cancel">{{ t('loan.cancel') }}</button>
            </div>
            <div v-else-if="ticket" class="loan">
              <p>{{ t(ticket.status === 'offered' ? 'waitlist.offered' : 'waitlist.waiting') }}</p>
              <p v-if="ticket.status === 'waiting' && ticket.position" class="muted">{{ t('waitlist.approx', { n: ticket.position }) }}</p>
              <router-link :to="{ path: '/profile', query: { tab: 'loans' } }" class="btn btn-secondary">{{ t('waitlist.openCabinet') }}</router-link>
            </div>
            <template v-else-if="av">
              <button v-if="showWaitlist && (!session.uid || ['student', 'unverified'].includes(session.role))" type="button"
                class="btn btn-primary btn-lg reserve-btn" :disabled="busy" @click="join">{{ t('waitlist.join') }}</button>
              <button v-else type="button" class="btn btn-primary btn-lg reserve-btn" :class="{ done: justReserved }" :disabled="busy || av.available < 1 || showWaitlist" @click="reserve">
                <span v-if="busy" class="spinner" />
                <svg v-else-if="justReserved" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.4"><path class="check" d="M5 12.5l4.5 4.5L19 7.5" /></svg>
                <span>{{ !av.available || showWaitlist ? t('loan.none') : t('loan.reserve') }}</span>
              </button>
              <p class="hint">{{ showWaitlist ? t('waitlist.rule') : t('loan.holdNote', { hours: holdHours }) }}</p>
            </template>
          </section>

          <section class="status" :aria-label="t('book.yourStatus')">
            <h2 class="h3">{{ t('book.yourStatus') }}: <span class="muted">{{ t(`status.${displayState}`) }}</span></h2>
            <div class="seg">
              <button v-for="s in ['want', 'reading', 'finished']" :key="s" type="button" :aria-pressed="progress?.status === s" :disabled="busy || locked" @click="setStatus(s)">{{ t(`status.${s}`) }}</button>
            </div>
            <router-link v-if="hundred && progress?.status === 'finished' && !locked" to="/100-kitap" class="link-sm">{{ t('hundred.sendForReview') }} →</router-link>
          </section>
        </div>
      </article>

      <section class="reviews">
        <div class="rev-head">
          <h2 class="section-title">{{ t('book.reviews') }}<span v-if="avgRating" class="avg"> · ★ {{ avgRating }}</span></h2>
          <button v-if="!editing" type="button" class="btn btn-secondary btn-sm" @click="startReview">{{ myReview ? t('book.editReview') : t('book.writeReview') }}</button>
        </div>
        <p v-if="myReview && !editing" class="notice" :class="{ 'notice-warning': myReview.status === 'pending', 'notice-success': myReview.status === 'published', 'notice-danger': myReview.status === 'rejected' }">
          {{ myReview.status === 'published' ? t('book.reviewPublished') : myReview.status === 'rejected' ? t('book.reviewRejected', { note: myReview.moderationNote }) : t('book.reviewPending') }}
        </p>
        <form v-if="editing" class="review-form" @submit.prevent="submitReview">
          <div class="stars" role="radiogroup" :aria-label="t('hundred.verify.rating')">
            <button v-for="n in 5" :key="n" type="button" role="radio" :aria-checked="rForm.rating === n" :class="{ on: n <= rForm.rating }" @click="rForm.rating = n">★</button>
          </div>
          <label class="visually-hidden" for="rev-text">{{ t('book.reviewText') }}</label>
          <textarea id="rev-text" v-model="rForm.text" class="textarea" maxlength="2000" required />
          <p class="hint">{{ t('book.reviewRules') }}</p>
          <p v-if="rError" class="error-text" role="alert">{{ rError }}</p>
          <div class="row-actions">
            <button type="submit" class="btn btn-primary btn-sm" :disabled="busy">{{ t('book.save') }}</button>
            <button type="button" class="btn btn-ghost btn-sm" @click="editing = false">{{ t('common.cancel') }}</button>
            <button v-if="myReview" type="button" class="btn btn-danger btn-sm" :disabled="busy" @click="removeReview">{{ t('book.delete') }}</button>
          </div>
        </form>
        <ul v-if="reviews.length" class="rev-list">
          <li v-for="r in reviews" :key="r.id" class="rev">
            <div class="rev-meta"><b>{{ r.authorLabel }}</b><span class="stars-ro" :aria-label="`${r.rating}/5`">{{ '★'.repeat(r.rating) }}<span class="dim">{{ '★'.repeat(5 - r.rating) }}</span></span><span class="muted">{{ fmtDate(r.publishedAt) }}</span></div>
            <p class="rev-text">{{ r.text }}</p>
          </li>
        </ul>
        <p v-else-if="!editing" class="muted">{{ t('book.noReviews') }}</p>
      </section>

      <section class="similar" aria-labelledby="similar-title">
        <div class="similar-head">
          <h2 id="similar-title" class="section-title">{{ t('similar.title') }}</h2>
          <p v-if="similar.length" class="muted similar-lead">{{ t('similar.lead') }}</p>
        </div>
        <ul v-if="similar.length" class="similar-list" :aria-describedby="similar.length > 1 ? 'similar-hint' : undefined">
          <li v-for="b in similar" :key="b._id || b.title"><BookCard :book="b" /></li>
        </ul>
        <p v-if="similar.length > 1" id="similar-hint" class="visually-hidden">{{ t('similar.scrollHint') }}</p>
        <div v-else-if="!similar.length" class="similar-empty">
          <p>{{ t('similar.empty') }}</p>
          <router-link to="/catalog" class="btn btn-secondary btn-sm">{{ t('similar.toCatalog') }}</router-link>
        </div>
      </section>
    </template>
  </div>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, reactive, ref, shallowRef, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import BookCover from '@/components/BookCover.vue';
import BookCard from '@/components/BookCard.vue';
import { similarBooks } from '@/lib/similarBooks';
import { useBookTitle } from '@/lib/pageTitle';
import { t, currentLocale } from '@/i18n';
import { session } from '@/stores/session';
import { openLogin, toast } from '@/stores/ui';
import { getBookByTitle, getBookDetails, getBooks, normalizeLanguage } from '@/services/bookService';
import { getBookId } from '@/lib/bookId';
import { displayStatus } from '@/lib/workflow';
import { errorMessage } from '@/services/api';
import { getSchoolSettings } from '@/services/schoolService';
import {
  watchAvailability, watchMyReservations, watchMyProgress, reserveBook, cancelReservation, setReadingStatus,
  listPublishedReviews, getMyReview, saveReview, deleteReview, loadHundredBooks, logView,
  getBookWaitlist, getMyWaitlist, joinBookWaitlist, createWaitlistKey, hundredProgress,
} from '@/services/library';

const route = useRoute();
const router = useRouter();
function goBack() {
  if (window.history.state?.back) router.back();
  else router.push('/catalog');
}
const book = shallowRef(null);
// Description and ISBN: loaded separately, null until they arrive.
const details = shallowRef(null);
useBookTitle(book);
const loading = ref(true);
const av = ref(null);
const queue = ref(null);
const ticket = ref(null);
let queueRequest = 0;
let joinKey = '';
const loans = ref([]);
const progressMap = ref(new Map());
const hundred = ref(null);
const busy = ref(false);
const justReserved = ref(false);
const reviews = ref([]);
const myReview = ref(null);
const editing = ref(false);
const rForm = reactive({ rating: 5, text: '' });
const rError = ref('');
const holdHours = ref(48);
// The catalog list is cached by bookService; recomputed only when the book or the list changes.
const catalog = shallowRef([]);
const similar = computed(() => (book.value ? similarBooks(book.value, catalog.value, { normalizeLanguage }) : []));
let stops = [];
let stopReader = () => {};

const bookId = computed(() => (book.value ? getBookId(book.value) : ''));
const genre = computed(() => (Array.isArray(book.value?.genre) ? book.value.genre.join(', ') : book.value?.genre || ''));
const progress = computed(() => hundred.value ? hundredProgress(progressMap.value, hundred.value) : progressMap.value.get(bookId.value) || null);
const displayState = computed(() => displayStatus(progress.value));
const locked = computed(() => ['pending', 'confirmed'].includes(progress.value?.verificationStatus));
const myLoan = computed(() => loans.value.find((l) => l.bookId === bookId.value && ['requested', 'ready', 'issued'].includes(l.status)) || null);
const showWaitlist = computed(() => av.value?.total > 0 && (!av.value.available || queue.value?.waiting > 0));
const avgRating = computed(() => (reviews.value.length ? (reviews.value.reduce((s, r) => s + r.rating, 0) / reviews.value.length).toFixed(1) : ''));

const locale = () => ({ kz: 'kk-KZ', en: 'en-GB' }[currentLocale.value] || 'ru-RU');
const fmtDate = (iso) => (iso ? new Date(iso).toLocaleDateString(locale(), { day: 'numeric', month: 'long' }) : '');
const fmtDateTime = (iso) => (iso ? new Date(iso).toLocaleString(locale(), { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }) : '');

function needUser() {
  if (!session.uid) {
    openLogin('login');
    return false;
  }
  return true;
}

async function reserve() {
  if (!needUser()) return;
  busy.value = true;
  try {
    const r = await reserveBook(bookId.value);
    justReserved.value = true;
    toast(`${t('loan.reserved')} · ${t('loan.code')}: ${r.code}`, { timeout: 6000 });
  } catch (err) {
    if (err.data?.availability) av.value = err.data.availability;
    if (['no_copies', 'waitlist_priority', 'waitlist_offer'].includes(err.code)) await refreshWaitlist();
    toast(errorMessage(err, currentLocale.value), { type: 'error' });
  } finally {
    busy.value = false;
  }
}

async function refreshWaitlist() {
  const id = bookId.value;
  if (!id) return;
  const request = ++queueRequest;
  const result = await Promise.allSettled([
    getBookWaitlist(id), session.uid && session.emailVerified && session.role === 'student' ? getMyWaitlist(id) : Promise.resolve([]),
  ]);
  if (request !== queueRequest || id !== bookId.value) return;
  if (result[0].status === 'fulfilled') queue.value = result[0].value;
  if (result[1].status === 'fulfilled') ticket.value = result[1].value[0] || null;
}

async function join() {
  if (!needUser()) return;
  busy.value = true;
  joinKey ||= createWaitlistKey();
  try {
    ticket.value = await joinBookWaitlist(bookId.value, joinKey);
    joinKey = '';
    await refreshWaitlist();
  } catch (err) {
    toast(errorMessage(err, currentLocale.value), { type: 'error' });
    await refreshWaitlist();
  } finally { busy.value = false; }
}

async function cancel() {
  busy.value = true;
  try {
    await cancelReservation(myLoan.value.id);
    justReserved.value = false;
    toast(t('loan.cancelled'));
  } catch (err) {
    toast(errorMessage(err, currentLocale.value), { type: 'error' });
  } finally {
    busy.value = false;
  }
}

async function setStatus(s) {
  if (!needUser()) return;
  busy.value = true;
  try {
    await setReadingStatus(bookId.value, progress.value?.status === s ? 'none' : s, hundred.value?.id || '');
  } catch (err) {
    toast(errorMessage(err, currentLocale.value), { type: 'error' });
  } finally {
    busy.value = false;
  }
}

function startReview() {
  if (!needUser()) return;
  rForm.rating = myReview.value?.rating || 5;
  rForm.text = myReview.value?.text || '';
  rError.value = '';
  editing.value = true;
}

async function submitReview() {
  busy.value = true;
  rError.value = '';
  try {
    await saveReview(bookId.value, rForm.rating, rForm.text, hundred.value?.id || '');
    myReview.value = await getMyReview(bookId.value);
    editing.value = false;
  } catch (err) {
    rError.value = err.code === 'invalid_review' ? `${t('book.reviewRules')}` : errorMessage(err, currentLocale.value);
  } finally {
    busy.value = false;
  }
}

async function removeReview() {
  busy.value = true;
  try {
    await deleteReview(bookId.value);
    myReview.value = null;
    editing.value = false;
  } catch (err) {
    rError.value = errorMessage(err, currentLocale.value);
  } finally {
    busy.value = false;
  }
}

let loadRequest = 0;
async function load() {
  stops.forEach((s) => s());
  stops = [];
  loading.value = true;
  hundred.value = null;
  av.value = null;
  queue.value = null;
  ticket.value = null;
  joinKey = '';
  justReserved.value = false;
  details.value = null;
  const request = ++loadRequest;
  const found = await getBookByTitle(route.params.title, String(route.query.id || ''));
  if (request !== loadRequest) return; // another book was opened meanwhile
  book.value = found;
  catalog.value = await getBooks();
  loading.value = false;
  if (!found) return;
  const id = getBookId(found);
  getBookDetails(id).then((d) => { if (request === loadRequest) details.value = d; });
  stops.push(watchAvailability(book.value, (a) => { av.value = a; }));
  getSchoolSettings().then((s) => { holdHours.value = s.holdHours || 48; });
  loadHundredBooks().then((d) => { hundred.value = d.books.find((h) => h.catalogBookId === id) || null; }).catch(() => {});
  listPublishedReviews(id).then((r) => { reviews.value = r; }).catch(() => { reviews.value = []; });
  logView(book.value);
}

watch(() => [route.params.title, route.query.id], () => { if (route.name === 'BookDetail') load(); }, { immediate: true });
watch(() => [session.uid, session.emailVerified, bookId.value], async () => {
  stopReader();
  queueRequest++;
  ticket.value = null;
  loans.value = [];
  progressMap.value = new Map();
  if (!bookId.value) return;
  const stopLoans = watchMyReservations((l) => { loans.value = l; });
  const stopProgress = watchMyProgress((m) => { progressMap.value = m; });
  stopReader = () => { stopLoans(); stopProgress(); };
  const current = bookId.value;
  const [review] = await Promise.all([getMyReview(current), refreshWaitlist()]);
  if (current === bookId.value) myReview.value = review;
}, { immediate: true });
watch(av, () => { if (av.value) refreshWaitlist(); });
const refreshOnReturn = () => { if (ticket.value || showWaitlist.value) refreshWaitlist(); };
let refreshTimer;
onMounted(() => {
  window.addEventListener('focus', refreshOnReturn);
  refreshTimer = setInterval(() => { if (!document.hidden && ticket.value) refreshWaitlist(); }, 60_000);
});
onBeforeUnmount(() => {
  loadRequest += 1;
  stops.forEach((stop) => stop());
  stopReader();
  window.removeEventListener('focus', refreshOnReturn);
  clearInterval(refreshTimer);
});
</script>

<style scoped>
.back { margin-bottom: 16px; }
.layout { display: grid; grid-template-columns: minmax(0, 260px) minmax(0, 1fr); gap: 20px clamp(24px, 4vw, 48px); align-items: start; }
.info { display: contents; }
.info > * { grid-column: 2; min-width: 0; }
.info > .detail-cover { grid-column: 1; grid-row: 1 / span 5; position: sticky; top: calc(var(--nav-h) + 20px); }
.cover-sk { aspect-ratio: 2 / 3; border-radius: 6px 14px 14px 6px; }
.title { font-size: clamp(1.45rem, 2.3vw + 0.55rem, 2.9rem); margin: 5px 0 6px; overflow-wrap: anywhere; }
.author { font-size: var(--fs-md); color: var(--text-2); }
.reserve-jump { display: inline-block; margin-top: 8px; font-size: var(--fs-sm); font-weight: 600; padding: 4px 0; }
.meta { display: flex; flex-wrap: wrap; gap: 8px 24px; margin: 0; }
.meta dt { font-size: var(--fs-xs); color: var(--text-3); text-transform: uppercase; letter-spacing: 0.06em; }
.meta dd { margin: 2px 0 0; font-weight: 600; }
.h3 { font-size: var(--fs-md); font-weight: 740; margin-bottom: 12px; }
.fund, .status { padding-top: 18px; border-top: 1px solid var(--line); }
.counters { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; margin: 0 0 16px; }
.counters div { padding: 12px; border-radius: var(--r-md); background: var(--surface-2); }
.counters dt { font-size: var(--fs-xs); color: var(--text-3); }
.counters dd { margin: 2px 0 0; font-size: 1.4rem; font-weight: 700; }
.counters .ok dd { color: var(--success); }
.reserve-btn { min-width: 220px; }
.reserve-btn.done { background: var(--success); animation: pop 0.45s var(--ease-out); }
.check { stroke-dasharray: 24; stroke-dashoffset: 24; animation: draw 0.4s var(--ease-out) forwards; }
.fund .hint { margin-top: 10px; max-width: 520px; }
.loan { padding: 14px 16px; border: 1px solid var(--line); border-radius: var(--r-lg); background: var(--surface); display: flex; flex-direction: column; gap: 8px; align-items: flex-start; animation: rise var(--dur-3) var(--ease-out) both; }
.loan-head { display: flex; gap: 12px; align-items: center; flex-wrap: wrap; }
.loan-line { font-size: var(--fs-sm); color: var(--text-2); }
.seg { display: grid; grid-template-columns: repeat(3, 1fr); max-width: 460px; border: 1px solid var(--line-strong); border-radius: var(--r-md); overflow: hidden; }
.seg button { min-height: 42px; border: none; background: var(--surface); color: var(--text-2); font-weight: 600; font-size: var(--fs-sm); cursor: pointer; }
.seg button + button { border-left: 1px solid var(--line-strong); }
.seg button[aria-pressed='true'] { background: var(--text-1); color: var(--bg); }
.seg button:disabled { opacity: 0.5; }
.link-sm { display: inline-block; margin-top: 10px; font-size: var(--fs-sm); font-weight: 600; }
.desc { max-width: 70ch; }
.desc h2 { margin-bottom: 7px; }
.desc p { color: var(--text-2); line-height: 1.65; white-space: pre-line; overflow-wrap: anywhere; }
.reviews { margin-top: 48px; max-width: 760px; }
.rev-head { display: flex; justify-content: space-between; align-items: baseline; gap: 12px; flex-wrap: wrap; }
.avg { color: var(--warm); font-family: var(--font-sans); font-size: var(--fs-md); }
.review-form { display: flex; flex-direction: column; gap: 10px; margin: 8px 0 20px; }
.stars { display: flex; gap: 2px; }
.stars button { width: 40px; height: 40px; border: none; background: none; font-size: 26px; color: var(--line-strong); cursor: pointer; }
.stars button.on { color: var(--warm); }
.rev-list { list-style: none; padding: 0; margin: 12px 0 0; display: flex; flex-direction: column; }
.rev { padding: 16px 0; border-bottom: 1px solid var(--line); }
.rev-meta { display: flex; gap: 12px; flex-wrap: wrap; align-items: baseline; font-size: var(--fs-sm); }
.stars-ro { color: var(--warm); letter-spacing: 1px; }
.stars-ro .dim { color: var(--line-strong); }
.rev-text { margin-top: 6px; color: var(--text-1); white-space: pre-line; overflow-wrap: anywhere; }
.notice { margin: 10px 0; }
.similar { margin-top: 56px; padding-top: 28px; border-top: 1px solid var(--line); }
.similar-head { display: flex; flex-wrap: wrap; align-items: baseline; justify-content: space-between; gap: 4px 16px; margin-bottom: 16px; }
.similar-head .section-title { margin: 0; }
.similar-lead { font-size: var(--fs-sm); text-wrap: pretty; }
.similar-list { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: repeat(auto-fill, minmax(178px, 1fr)); gap: 16px; }
.similar-list > li { display: flex; min-width: 0; }
.similar-list > li > * { flex: 1; }
.similar-empty { display: flex; flex-wrap: wrap; align-items: center; gap: 12px 16px; padding: 18px 20px; border: 1px dashed var(--line-strong); border-radius: var(--r-lg); color: var(--text-2); font-size: var(--fs-sm); animation: rise var(--dur-3) var(--ease-out) both; }
@media (max-width: 760px) {
  .layout { grid-template-columns: clamp(98px, 32vw, 150px) minmax(0, 1fr); gap: 15px; }
  .info > * { grid-column: 1 / -1; }
  .info > .identity { grid-column: 2; grid-row: 1; align-self: center; }
  .info > .detail-cover { grid-row: 1; position: static; padding: 10px 16px 12px 9px; --jacket-depth: 8px; }
  .identity .badge { font-size: 0.65rem; white-space: normal; }
  .counters { grid-template-columns: repeat(2, 1fr); }
  .reserve-btn { width: 100%; min-width: 0; white-space: normal; line-height: 1.2; }
  /* Horizontal shelf: the next card peeks in so the row reads as scrollable. */
  .similar-list {
    grid-template-columns: none;
    grid-auto-flow: column;
    grid-auto-columns: min(72%, 230px);
    overflow-x: auto;
    overscroll-behavior-x: contain;
    scroll-snap-type: x mandatory;
    scroll-padding-inline: var(--gutter);
    margin-inline: calc(-1 * var(--gutter));
    padding: 4px var(--gutter) 12px;
    gap: 12px;
    scrollbar-width: none;
  }
  .similar-list::-webkit-scrollbar { display: none; }
  .similar-list > li { scroll-snap-align: start; }
}
.description-skeleton { display: grid; gap: 10px; }
.description-skeleton .skeleton { height: 1em; border-radius: 4px; }
.description-skeleton .skeleton:last-child { width: 60%; }
</style>
