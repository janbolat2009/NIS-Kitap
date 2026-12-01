import { computed, onBeforeUnmount, ref, shallowRef, watch } from 'vue';
import { normalizeBookSearch } from '@/lib/bookSearch';

export const PAGE_SIZE = 24;

const SORTERS = {
  title: (a, b) => (a.title || '').localeCompare(b.title || '', 'ru'),
  'year-desc': (a, b) => Number(b.year || 0) - Number(a.year || 0),
  'copies-desc': (a, b) => Number(b.copies || 0) - Number(a.copies || 0),
};

/**
 * Shared state of a catalog list (language and genre pages): loads the books once,
 * searches and sorts them in memory, and hands out only the first `PAGE_SIZE * n`
 * so the DOM stays small however many books a language or genre holds.
 *
 * @param {object}   options
 * @param {() => Promise<ReadonlyArray<object>>} options.load        fetches the base list; re-run when `watchSource` changes
 * @param {() => unknown} [options.watchSource]  reactive value that triggers a reload (e.g. the genre prop)
 * @param {() => ((book: object) => boolean) | null} [options.extraFilter]  additional reactive filter, e.g. a genre select
 */
export function useBookList({ load, watchSource, extraFilter }) {
  const books = shallowRef([]);
  const loading = ref(true);
  const failed = ref(false);
  const searchQuery = ref('');
  const sortBy = ref('default');
  const pages = ref(1);

  // The list is only filtered once typing pauses, so each keystroke stays cheap.
  const debouncedQuery = ref('');
  let queryTimer = 0;
  watch(searchQuery, (value) => {
    clearTimeout(queryTimer);
    queryTimer = setTimeout(() => { debouncedQuery.value = value; }, value ? 160 : 0);
  });

  // A response of an outdated request (page changed meanwhile) is dropped.
  let requestId = 0;
  async function reload() {
    const id = ++requestId;
    loading.value = true;
    failed.value = false;
    try {
      const list = await load();
      if (id === requestId) books.value = list;
    } catch (err) {
      if (id === requestId) { books.value = []; failed.value = true; }
      console.error('Не удалось загрузить каталог:', err);
    } finally {
      if (id === requestId) loading.value = false;
    }
  }

  const filtered = computed(() => {
    let list = books.value;
    const filter = extraFilter?.();
    if (filter) list = list.filter(filter);

    const words = normalizeBookSearch(debouncedQuery.value).trim().split(/\s+/).filter(Boolean);
    if (words.length) list = list.filter((b) => words.every((word) => b._search.includes(word)));

    const sorter = SORTERS[sortBy.value];
    return sorter ? [...list].sort(sorter) : list;
  });

  const visible = computed(() => filtered.value.slice(0, pages.value * PAGE_SIZE));
  const hasMore = computed(() => visible.value.length < filtered.value.length);

  function loadMore() {
    if (hasMore.value) pages.value += 1;
  }

  watch([filtered], () => { pages.value = 1; });
  if (watchSource) watch(watchSource, () => { books.value = []; reload(); });
  reload();

  onBeforeUnmount(() => {
    clearTimeout(queryTimer);
    requestId += 1;
  });

  return { books, loading, failed, searchQuery, sortBy, filtered, visible, hasMore, loadMore, reload };
}
