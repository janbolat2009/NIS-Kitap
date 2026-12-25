<template>
  <div class="books-grid-wrapper">
    <div class="books-grid">
      <BookCard v-for="book in books" :key="book._id" :book="book" />
    </div>

    <div v-if="remaining > 0" ref="sentinel" class="load-more-row">
      <button type="button" class="apple-btn-secondary load-more-btn" @click="$emit('more')">
        <span>{{ t('catalog.loadMore') }} ({{ remaining }})</span>
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" aria-hidden="true">
          <polyline points="6 9 12 15 18 9"></polyline>
        </svg>
      </button>
    </div>
  </div>
</template>

<script setup>
import { onBeforeUnmount, onMounted, ref, watch } from 'vue';
import BookCard from '@/components/BookCard.vue';
import { t } from '@/i18n';

/**
 * The card grid shared by the catalog, language and genre pages. The next page of
 * cards is requested shortly before the button below the list scrolls into view;
 * the button itself stays as the keyboard / no-IntersectionObserver fallback.
 */
const props = defineProps({
  books: { type: Array, required: true },
  remaining: { type: Number, default: 0 },
});
const emit = defineEmits(['more']);

const sentinel = ref(null);
let observer = null;

function observe() {
  observer?.disconnect();
  if (sentinel.value && observer) observer.observe(sentinel.value);
}

onMounted(() => {
  if (typeof IntersectionObserver === 'undefined') return;
  observer = new IntersectionObserver((entries) => {
    if (entries.some((e) => e.isIntersecting)) emit('more');
  }, { rootMargin: '900px 0px' });
  observe();
});

// After each page is appended the sentinel moves down: observe it again, so a tall
// viewport that still shows the sentinel keeps loading until it is pushed out of range.
watch(() => [props.books.length, props.remaining], () => requestAnimationFrame(observe), { flush: 'post' });
onBeforeUnmount(() => observer?.disconnect());
</script>

<style scoped>
.books-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(260px, 100%), 1fr));
  gap: 24px;
}
/* Covers outside the screen are not painted: a long list scrolls like a short one.
   204px is the height of a cover without the padding around it. */
.books-grid :deep(.jacket) { content-visibility: auto; contain-intrinsic-height: auto 204px; }
.load-more-row {
  display: flex;
  justify-content: center;
  margin-top: 48px;
}
.load-more-btn {
  padding: 13px 32px;
  font-size: 15px;
  font-weight: 600;
}
</style>
