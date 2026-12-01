<template>
  <div class="page container birge">
    <!-- Hero -->
    <header class="hero">
      <div class="hero-text">
        <span class="eyebrow">{{ t('birge.eyebrow') }}</span>
        <h1 class="page-title">{{ t('birge.title') }}</h1>
        <p class="page-lead">{{ description }}</p>
        <p class="for-whom">{{ t('birge.forWhom') }}</p>
        <div class="hero-actions">
          <a href="#books" class="btn btn-primary" @click.prevent="scrollTo('books')">{{ t('birge.toCatalog') }}</a>
          <a v-if="session.uid" href="#progress" class="btn btn-secondary" @click.prevent="scrollTo('progress')">{{ t('birge.myProgress') }}</a>
          <button v-else-if="session.ready" type="button" class="btn btn-secondary" @click="openLogin()">{{ t('nav.signIn') }}</button>
        </div>
      </div>
      <div v-if="monthBook" class="hero-book" aria-hidden="true">
        <BookCover :book="coverOf(monthBook)" size="large" />
        <span class="hero-month">{{ monthName(monthBook.month, locale) }} {{ monthBook.year }}</span>
      </div>
    </header>

    <p v-if="loadError" class="notice notice-danger">{{ loadError }} <button type="button" class="btn btn-sm btn-secondary" @click="load">{{ t('common.retry') }}</button></p>

    <!-- About: goals and rules -->
    <section class="about" :aria-label="t('birge.about')">
      <article class="card">
        <h2 class="section-title">{{ t('birge.goals') }}</h2>
        <div v-if="loading" class="skeleton line-sk" />
        <ul v-else-if="goals.length" class="ticks"><li v-for="g in goals" :key="g">{{ g }}</li></ul>
        <p v-else class="muted">{{ t('birge.goalsEmpty') }}</p>
      </article>
      <article class="card">
        <h2 class="section-title">{{ t('birge.rules') }}</h2>
        <div v-if="loading" class="skeleton line-sk" />
        <ol v-else class="rules"><li v-for="r in rules" :key="r">{{ r }}</li></ol>
      </article>
    </section>

    <!-- Calendar -->
    <section class="calendar-section" aria-labelledby="cal-title">
      <div class="sec-head">
        <div>
          <h2 id="cal-title" class="section-title">{{ t('birge.calendar') }}</h2>
          <p class="muted">{{ t('birge.calendarLead') }}</p>
        </div>
        <div class="tabs years" role="tablist" :aria-label="t('birge.year')">
          <button
            v-for="y in years"
            :key="y"
            type="button"
            class="tab"
            role="tab"
            :aria-selected="calYear === y"
            @click="calYear = y"
          >
            {{ y }}<span v-if="isArchived(y)" class="badge arch">{{ t('birge.archived') }}</span>
          </button>
        </div>
      </div>
      <div v-if="loading" class="months">
        <div v-for="n in 12" :key="n" class="skeleton month-sk" />
      </div>
      <ol v-else class="months">
        <li v-for="m in 12" :key="m" class="month" :class="{ now: isNow(calYear, m), has: calendar[m] }">
          <span class="m-name">{{ monthName(m, locale) }}</span>
          <button v-if="calendar[m]" type="button" class="m-book" @click="focusBook(calendar[m])">
            <span class="m-title">{{ calendar[m].title }}</span>
            <span class="m-author">{{ calendar[m].author }}</span>
            <span v-if="statusOf(calendar[m])" class="badge" :class="statusClass(statusOf(calendar[m]))">{{ t(`birge.readingShort.${statusOf(calendar[m])}`) }}</span>
          </button>
          <span v-else class="m-empty">—</span>
        </li>
      </ol>
    </section>

    <!-- Catalog -->
    <section id="books" class="catalog" aria-labelledby="books-title">
      <h2 id="books-title" class="section-title">{{ t('birge.catalog') }}</h2>
      <div class="filters">
        <div class="f f-search">
          <label class="label" for="birge-search">{{ t('birge.searchLabel') }}</label>
          <input id="birge-search" v-model="f.q" type="search" class="input" :placeholder="t('birge.searchPlaceholder')" />
        </div>
        <label class="f"><span class="label">{{ t('birge.year') }}</span>
          <select v-model="f.year" class="select"><option value="">{{ t('birge.allYears') }}</option><option v-for="y in years" :key="y" :value="String(y)">{{ y }}</option></select>
        </label>
        <label class="f"><span class="label">{{ t('birge.month') }}</span>
          <select v-model="f.month" class="select"><option value="">{{ t('birge.all') }}</option><option v-for="m in 12" :key="m" :value="String(m)">{{ monthName(m, locale) }}</option></select>
        </label>
        <label class="f"><span class="label">{{ t('birge.grade') }}</span>
          <select v-model="f.grade" class="select"><option value="">{{ t('birge.all') }}</option><option v-for="g in [7, 8, 9]" :key="g" :value="String(g)">{{ t('birge.gradeN', { n: g }) }}</option></select>
        </label>
        <label class="f"><span class="label">{{ t('birge.author') }}</span>
          <select v-model="f.author" class="select"><option value="">{{ t('birge.all') }}</option><option v-for="a in authors" :key="a" :value="a">{{ a }}</option></select>
        </label>
        <label class="f"><span class="label">{{ t('birge.status') }}</span>
          <select v-model="f.status" class="select" :disabled="!session.uid">
            <option value="">{{ t('birge.all') }}</option>
            <option v-for="s in ['none', 'planned', 'reading', 'finished']" :key="s" :value="s">{{ t(`birge.reading.${s}`) }}</option>
          </select>
        </label>
        <label class="f"><span class="label">{{ t('birge.sort') }}</span>
          <select v-model="f.sort" class="select">
            <option value="month">{{ t('birge.sortMonth') }}</option>
            <option value="title">{{ t('birge.sortTitle') }}</option>
            <option value="author">{{ t('birge.sortAuthor') }}</option>
          </select>
        </label>
        <div class="f-foot">
          <span v-if="!loading" class="muted" role="status">{{ t('birge.found', { n: filtered.length }) }}</span>
          <button v-if="hasFilters" type="button" class="btn btn-ghost btn-sm" @click="resetFilters">{{ t('birge.reset') }}</button>
        </div>
      </div>

      <div v-if="loading" class="grid">
        <div v-for="n in 6" :key="n" class="skeleton card-sk" />
      </div>
      <div v-else-if="!filtered.length" class="empty">
        <h3>{{ t('birge.empty') }}</h3>
        <button v-if="hasFilters" type="button" class="btn btn-secondary" @click="resetFilters">{{ t('birge.reset') }}</button>
      </div>
      <ul v-else class="grid">
        <li v-for="b in filtered" :id="`b-${b.id}`" :key="b.id" class="book card" :class="{ flash: flashId === b.id }">
          <div class="b-cover"><BookCover :book="coverOf(b)" /></div>
          <div class="b-body">
            <span class="b-when">{{ monthName(b.month, locale) }} {{ b.year }}<span v-if="isArchived(b.year)" class="badge arch">{{ t('birge.archived') }}</span></span>
            <h3 class="b-title">{{ b.title }}</h3>
            <p class="b-author">{{ b.author }}</p>
            <p v-if="b.description" class="b-desc">{{ b.description }}</p>
            <p class="b-meta muted">
              {{ t('birge.language', { lang: b.language }) }}
              <span v-if="b.grades.length"> · {{ t('birge.recommended', { grades: b.grades.join(', ') }) }}</span>
              <span v-if="b.inCatalog"> · {{ t('birge.inCatalog') }}</span>
            </p>
            <div class="b-links">
              <a v-if="b.readUrl" :href="b.readUrl" target="_blank" rel="noopener noreferrer" class="btn btn-ghost btn-sm">{{ t('birge.readOnline') }} ↗</a>
              <a v-if="b.officialUrl" :href="b.officialUrl" target="_blank" rel="noopener noreferrer" class="btn btn-ghost btn-sm">{{ t('birge.officialPost') }} ↗</a>
              <router-link v-if="b.catalogTitle" :to="`/book/${encodeURIComponent(b.catalogTitle)}`" class="btn btn-ghost btn-sm">{{ t('hundred.catalogPage') }}</router-link>
            </div>

            <div class="b-status">
              <div class="b-badges">
                <span class="badge" :class="statusClass(statusOf(b) || 'none')">{{ t(`birge.reading.${statusOf(b) || 'none'}`) }}</span>
                <span v-if="loanOf(b) !== 'none'" class="badge" :class="loanOf(b) === 'issued' ? 'badge-warning' : 'badge-info'">{{ t(`birge.loan.${loanOf(b)}`) }}</span>
              </div>
              <div v-if="canMark && !isArchived(b.year)" class="seg-status" role="group" :aria-label="t('birge.statusLabel')">
                <button
                  v-for="s in ['planned', 'reading', 'finished']"
                  :key="s"
                  type="button"
                  :aria-pressed="statusOf(b) === s"
                  :disabled="busyId === b.bookId"
                  @click="mark(b, s)"
                >{{ t(`birge.readingShort.${s}`) }}</button>
              </div>
              <button
                v-if="canMark && statusOf(b) && statusOf(b) !== 'finished' && loanOf(b) === 'none' && !isArchived(b.year)"
                type="button"
                class="btn btn-ghost btn-sm remove"
                :disabled="busyId === b.bookId"
                @click="mark(b, 'none')"
              >{{ t('birge.remove') }}</button>
            </div>
          </div>
        </li>
      </ul>
    </section>

    <!-- Personal progress -->
    <section id="progress" class="progress-section">
      <p v-if="!session.uid && session.ready" class="notice notice-info signin">
        <span>{{ t('birge.signInHint') }}</span>
        <button type="button" class="btn btn-sm btn-primary" @click="openLogin()">{{ t('nav.signIn') }}</button>
      </p>
      <template v-else-if="session.uid">
        <p v-if="!session.emailVerified" class="notice notice-warning">{{ t('birge.verifyHint') }}</p>
        <p v-else-if="mine && !mine.eligibility.eligible" class="notice notice-info">{{ t(`birge.notEligible.${mine.eligibility.reason}`) }}</p>
        <p v-if="mineError" class="notice notice-danger">{{ mineError }}</p>
        <div v-if="mine && (mine.eligibility.eligible || mine.records.length)" class="card">
          <BirgeProgress :records="mine.records" :summary="mine.summary" />
        </div>
      </template>
    </section>

    <!-- Public statistics -->
    <section class="public-stats" aria-labelledby="stats-title">
      <h2 id="stats-title" class="section-title">{{ t('birge.stats') }}</h2>
      <p class="muted">{{ t('birge.statsLead') }}</p>
      <div v-if="loading" class="stats"><div v-for="n in 3" :key="n" class="skeleton stat-sk" /></div>
      <div v-else class="stats-row">
        <div class="stats">
          <div class="stat"><strong>{{ num(stats.participants) }}</strong><span>{{ t('birge.participants') }}</span></div>
          <div class="stat"><strong>{{ num(stats.finished) }}</strong><span>{{ t('birge.finishedBooks') }}</span></div>
          <div class="stat"><strong>{{ num(stats.reading) }}</strong><span>{{ t('birge.readingNow') }}</span></div>
        </div>
        <DonutChart
          class="grade-chart"
          :title="t('birge.byGrade')"
          :data="(stats.finishedByGrade || []).map((g) => ({ key: String(g.grade), label: t('birge.gradeN', { n: g.grade }), value: g.value || 0 }))"
          :total-label="t('birge.finishedBooks')"
          :empty-text="'—'"
        />
      </div>
    </section>

    <!-- Team and sources -->
    <section class="team" aria-labelledby="team-title">
      <h2 id="team-title" class="section-title">{{ t('birge.team') }}</h2>
      <ul class="people">
        <li v-for="m in project?.team || []" :key="m.name" class="person card">
          <span class="initial" aria-hidden="true">{{ m.name.slice(0, 1) }}</span>
          <span><b>{{ m.name }}</b><span v-if="m.role" class="muted"> · {{ m.role }}</span></span>
        </li>
      </ul>
      <p v-if="sources.length" class="sources muted small">
        {{ t('birge.sources') }}:
        <a :href="sources[0].url" target="_blank" rel="noopener noreferrer">{{ sources[0].label }}</a>
      </p>
    </section>
  </div>
</template>

<script setup>
import { computed, onMounted, reactive, ref, watch, nextTick } from 'vue';
import BookCover from '@/components/BookCover.vue';
import DonutChart from '@/components/charts/DonutChart.vue';
import BirgeProgress from '@/components/birge/BirgeProgress.vue';
import { t, currentLocale } from '@/i18n';
import { session } from '@/stores/session';
import { openLogin, toast } from '@/stores/ui';
import { errorMessage } from '@/services/api';
import { loadProgram, loadMine, setBirgeStatus } from '@/services/birge';
import { monthName } from '@/lib/birge';
import { normalizeBookSearch } from '@/lib/bookSearch';

const locale = computed(() => currentLocale.value);
const loading = ref(true);
const loadError = ref('');
const program = ref(null);
const mine = ref(null);
const mineError = ref('');
const busyId = ref('');
const flashId = ref('');
const calYear = ref(new Date().getFullYear());
const f = reactive({ q: '', year: '', month: '', grade: '', author: '', status: '', sort: 'month' });

const project = computed(() => program.value?.project || null);
const books = computed(() => program.value?.books || []);
const years = computed(() => program.value?.years || []);
const stats = computed(() => program.value?.stats || {});
const sources = computed(() => program.value?.sources || []);
const pickLocale = (obj) => (obj?.[locale.value]?.length ? obj[locale.value] : obj?.kz?.length ? obj.kz : obj?.ru || []);
const description = computed(() => (project.value ? pickLocale(project.value.description) : t('birge.forWhom')));
const goals = computed(() => (project.value ? pickLocale(project.value.goals) : []));
const rules = computed(() => (project.value ? pickLocale(project.value.rules) : []));
const isArchived = (y) => (project.value?.archivedYears || []).includes(Number(y));

const recordOf = (b) => (mine.value?.records || []).find((r) => r.bookId === b.bookId) || null;
const statusOf = (b) => recordOf(b)?.readingStatus || '';
const loanOf = (b) => recordOf(b)?.loanStatus || 'none';
const statusClass = (s) => ({ finished: 'badge-success', reading: 'badge-info', planned: 'badge-warm' }[s] || '');
const canMark = computed(() => Boolean(session.uid && session.emailVerified && mine.value?.eligibility?.eligible));
const coverOf = (b) => ({ title: b.title, author: b.author, cover_image: b.coverUrl });
const num = (v) => (v === null || v === undefined ? '—' : v);

const calendar = computed(() => {
  const map = {};
  for (const b of books.value) if (b.year === calYear.value && !map[b.month]) map[b.month] = b;
  return map;
});
const today = new Date();
const isNow = (y, m) => y === today.getFullYear() && m === today.getMonth() + 1;
const monthBook = computed(() => books.value.find((b) => b.year === today.getFullYear() && b.month === today.getMonth() + 1)
  || [...books.value].reverse().find((b) => `${b.year}-${String(b.month).padStart(2, '0')}` <= today.toISOString().slice(0, 7))
  || null);

const authors = computed(() => [...new Set(books.value.map((b) => b.author))].sort((a, b) => a.localeCompare(b)));
const terms = computed(() => normalizeBookSearch(f.q).trim().split(/\s+/).filter(Boolean));
const hasFilters = computed(() => Boolean(f.q || f.year || f.month || f.grade || f.author || f.status));
const filtered = computed(() => {
  const list = books.value.filter((b) => {
    if (f.year && b.year !== Number(f.year)) return false;
    if (f.month && b.month !== Number(f.month)) return false;
    if (f.grade && b.grades.length && !b.grades.includes(Number(f.grade))) return false;
    if (f.author && b.author !== f.author) return false;
    if (f.status && (statusOf(b) || 'none') !== f.status) return false;
    if (terms.value.length) {
      const hay = normalizeBookSearch(`${b.title} ${b.author}`);
      if (!terms.value.every((w) => hay.includes(w))) return false;
    }
    return true;
  });
  const by = {
    month: (a, b) => b.year - a.year || a.month - b.month,
    title: (a, b) => a.title.localeCompare(b.title),
    author: (a, b) => a.author.localeCompare(b.author) || a.title.localeCompare(b.title),
  }[f.sort];
  return list.sort(by);
});

function resetFilters() {
  Object.assign(f, { q: '', year: '', month: '', grade: '', author: '', status: '' });
}

function scrollTo(id) {
  document.getElementById(id)?.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
}

async function focusBook(b) {
  resetFilters();
  await nextTick();
  const el = document.getElementById(`b-${b.id}`);
  if (!el) return;
  el.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'center' });
  flashId.value = b.id;
  setTimeout(() => { flashId.value = ''; }, 1600);
}

async function load() {
  loading.value = true;
  loadError.value = '';
  try {
    program.value = await loadProgram();
    const ys = program.value.years || [];
    if (ys.length && !ys.includes(calYear.value)) calYear.value = ys[0];
  } catch (err) {
    loadError.value = errorMessage(err, locale.value);
  } finally {
    loading.value = false;
  }
}

async function loadMyData() {
  mineError.value = '';
  if (!session.uid) { mine.value = null; return; }
  try {
    mine.value = await loadMine();
  } catch (err) {
    mineError.value = `${t('birge.progress.loadError')} ${errorMessage(err, locale.value)}`;
  }
}

async function mark(b, status) {
  if (busyId.value) return;
  busyId.value = b.bookId;
  try {
    await setBirgeStatus(b.bookId, status);
    await loadMyData();
    toast(t('birge.saved'));
  } catch (err) {
    toast(errorMessage(err, locale.value), { type: 'error' });
  } finally {
    busyId.value = '';
  }
}

onMounted(load);
watch(() => [session.uid, session.ready], loadMyData, { immediate: true });
</script>

<style scoped>
.birge { display: grid; gap: clamp(32px, 5vw, 56px); }
.hero { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 32px; align-items: center; padding-top: 8px; }
.hero .page-lead { max-width: 62ch; }
.for-whom { margin: 8px 0 0; font-weight: 600; color: var(--accent-text); font-size: var(--fs-sm); }
.hero-actions { display: flex; gap: 10px; flex-wrap: wrap; margin-top: 20px; }
.hero-book { display: grid; justify-items: center; gap: 10px; width: 180px; }
.hero-month { font-size: var(--fs-xs); text-transform: uppercase; letter-spacing: 0.06em; color: var(--text-3); font-weight: 650; }

.about { display: grid; grid-template-columns: 1fr 1fr; gap: 20px; }
.about .card { padding: 22px; }
.about .section-title { margin-top: 0; }
.ticks, .rules { margin: 0; padding-left: 20px; display: grid; gap: 8px; color: var(--text-2); }
.line-sk { height: 80px; border-radius: var(--r-sm); }

.sec-head { display: flex; justify-content: space-between; align-items: flex-end; gap: 16px; flex-wrap: wrap; margin-bottom: 16px; }
.sec-head .section-title { margin: 0; }
.sec-head p { margin: 4px 0 0; }
.years { border-bottom: none; }
.arch { margin-left: 6px; font-size: 10px; }
.months { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: repeat(auto-fill, minmax(170px, 1fr)); gap: 10px; }
.month { border: 1px solid var(--line); border-radius: var(--r-md); background: var(--surface); padding: 12px; display: grid; gap: 6px; align-content: start; min-height: 104px; }
.month.now { border-color: var(--accent-text); box-shadow: inset 0 0 0 1px var(--accent-text); }
.month:not(.has) { background: var(--surface-2); }
.m-name { font-size: var(--fs-xs); text-transform: uppercase; letter-spacing: 0.06em; font-weight: 700; color: var(--text-3); }
.m-book { all: unset; cursor: pointer; display: grid; gap: 3px; border-radius: 6px; }
.m-book:focus-visible { outline: 2px solid var(--focus); outline-offset: 3px; }
.m-book:hover .m-title { color: var(--accent-text); }
.m-title { font-weight: 650; color: var(--text-1); line-height: 1.3; }
.m-author { font-size: var(--fs-sm); color: var(--text-2); }
.m-book .badge { justify-self: start; margin-top: 2px; }
.m-empty { color: var(--text-3); }
.month-sk { height: 104px; border-radius: var(--r-md); }

.filters { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 12px; align-items: end; margin-bottom: 20px; }
.f { display: grid; gap: 6px; min-width: 0; }
.f-search { grid-column: 1 / -1; }
.f-foot { grid-column: 1 / -1; display: flex; gap: 12px; align-items: center; }
.grid { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 340px), 1fr)); gap: 16px; }
.card-sk { height: 260px; border-radius: var(--r-lg); }
.book { display: grid; grid-template-columns: 96px minmax(0, 1fr); gap: 16px; padding: 16px; scroll-margin-top: calc(var(--nav-h) + 16px); transition: box-shadow 0.3s, border-color 0.3s; }
.book.flash { border-color: var(--accent-text); box-shadow: 0 0 0 3px var(--accent-soft); }
.b-cover { width: 96px; }
.b-body { display: grid; gap: 6px; align-content: start; min-width: 0; }
.b-when { font-size: var(--fs-xs); text-transform: uppercase; letter-spacing: 0.06em; font-weight: 700; color: var(--accent-text); }
.b-title { margin: 0; font-size: 1.05rem; line-height: 1.3; overflow-wrap: anywhere; }
.b-author { margin: 0; color: var(--text-2); font-weight: 550; }
.b-desc { margin: 2px 0 0; font-size: var(--fs-sm); color: var(--text-2); line-height: 1.5; }
.b-meta { margin: 0; font-size: var(--fs-xs); }
.b-links { display: flex; flex-wrap: wrap; gap: 4px; margin-left: -8px; }
.b-status { display: grid; gap: 8px; margin-top: 6px; padding-top: 10px; border-top: 1px solid var(--line); }
.b-badges { display: flex; gap: 6px; flex-wrap: wrap; }
.seg-status { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 4px; padding: 3px; border: 1px solid var(--line); border-radius: var(--r-md); background: var(--surface-2); }
.seg-status button {
  min-height: 40px; border: 1px solid transparent; border-radius: calc(var(--r-md) - 3px); background: transparent;
  color: var(--text-2); font-weight: 600; font-size: var(--fs-xs); cursor: pointer; padding: 4px 6px; line-height: 1.2;
  transition: background-color var(--dur-1, 0.15s) ease, color var(--dur-1, 0.15s) ease;
}
.seg-status button[aria-pressed='true'] { background: var(--surface); border-color: var(--accent-text); color: var(--accent-text); font-weight: 700; }
.seg-status button:hover:not([aria-pressed='true']):not(:disabled) { background: var(--accent-soft); color: var(--accent-text); }
.seg-status button:disabled { opacity: 0.6; cursor: progress; }
.remove { justify-self: start; margin-left: -8px; }

.progress-section:empty { display: none; }
.progress-section .card { padding: 22px; }
.signin { display: flex; justify-content: space-between; align-items: center; gap: 12px; flex-wrap: wrap; }

.public-stats .section-title { margin-bottom: 4px; }
.stats-row { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 24px; align-items: center; margin-top: 16px; }
.stat-sk { height: 84px; border-radius: var(--r-md); }

.people { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 220px), 1fr)); gap: 12px; }
.person { display: flex; align-items: center; gap: 12px; padding: 14px 16px; }
.initial { width: 40px; height: 40px; border-radius: 50%; display: grid; place-items: center; flex: none; background: var(--accent-soft); color: var(--accent-text); font-weight: 750; }
.sources { margin-top: 16px; }
.small { font-size: var(--fs-xs); }

@media (max-width: 860px) {
  .hero { grid-template-columns: 1fr; }
  .hero-book { display: none; }
  .about, .stats-row { grid-template-columns: 1fr; }
}
@media (max-width: 420px) {
  .book { grid-template-columns: 72px minmax(0, 1fr); gap: 12px; padding: 14px; }
  .b-cover { width: 72px; }
}
@media (prefers-reduced-motion: reduce) { .book { transition: none; } }
</style>
