<template>
  <section class="read-next" aria-labelledby="read-next-title">
    <h2 id="read-next-title" class="section-title">{{ t('readNext.title') }}</h2>
    <p v-if="!shortlist.history" class="muted">{{ t('readNext.starterLead') }}</p>
    <ul v-if="choices.length" class="picks">
      <li v-for="row in choices" :key="row.book.id" class="card pick">
        <div>
          <router-link :to="`/100-kitap/${row.book.id}`" class="link-sm pick-title">{{ row.book.title }}</router-link>
          <p class="muted">{{ row.book.author }}</p>
        </div>
        <p class="why">{{ row.reasons.slice(0, 2).map((reason) => t(`readNext.reasons.${reason}`, { grade: row.book.grade })).join(' · ') }}</p>
        <router-link v-if="row.book.catalogTitle && ['free', 'waitlist'].includes(row.availability)"
          :to="{ path: `/book/${encodeURIComponent(row.book.catalogTitle)}`, hash: '#reserve' }"
          class="link-sm">{{ t(`readNext.availability.${row.availability}`) }}</router-link>
        <p v-else class="muted">{{ t(`readNext.availability.${row.availability}`) }}</p>
      </li>
    </ul>
    <p v-else class="muted">{{ t('readNext.empty') }}</p>
  </section>
</template>

<script setup>
import { computed, shallowRef, watch } from 'vue';
import { session } from '@/stores/session';
import { t } from '@/i18n';
import { gradeOf } from '@/lib/school';
import { shortlistReading, finishRecommendations } from '@/lib/readingRecommendations';
import { getAvailabilityMany } from '@/services/library';

const props = defineProps({ books: { type: Array, required: true }, progress: { type: Map, required: true } });
const grade = computed(() => (session.profile?.classId && session.profile?.academicYear === session.school?.currentAcademicYear
  ? gradeOf(session.profile.className) : 0));
const shortlist = computed(() => shortlistReading(props.books, props.progress, grade.value));
const ids = computed(() => [...new Set(shortlist.value.candidates.map(({ book }) => book.catalogBookId).filter(Boolean))].sort().join(','));
const stock = shallowRef(new Map());
let request = 0;
const choices = computed(() => finishRecommendations(shortlist.value.candidates, stock.value));
watch(ids, async (value) => {
  const reading = ++request;
  stock.value = new Map();
  if (!value) return;
  const current = await getAvailabilityMany(value.split(','), { fresh: true });
  if (reading === request) stock.value = current;
}, { immediate: true });
</script>

<style scoped>
.read-next { display: grid; gap: 10px; }
.picks { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 210px), 1fr)); gap: 12px; padding: 0; margin: 0; list-style: none; }
.pick { min-width: 0; display: flex; flex-direction: column; align-items: flex-start; gap: 8px; }
.pick-title { display: inline-block; color: var(--text-1); font-weight: 750; overflow-wrap: anywhere; }
.why { color: var(--text-2); font-size: var(--fs-sm); margin-top: auto; }
</style>
