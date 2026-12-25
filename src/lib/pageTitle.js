import { onBeforeUnmount, watchEffect } from 'vue';

export const SITE_TITLE = 'NIS Kitap';

/** "Title — Author | NIS Kitap"; the site name alone while the book is unknown. */
export function bookPageTitle(book) {
  const name = [book?.title, book?.author].map((s) => String(s || '').trim()).filter(Boolean).join(' — ');
  return name ? `${name} | ${SITE_TITLE}` : SITE_TITLE;
}

/** Keeps the tab title in step with the book on the page and restores it on leave. */
export function useBookTitle(book) {
  watchEffect(() => { document.title = bookPageTitle(book.value); });
  // Runs before the next page is set up, so it cannot overwrite that page's title.
  onBeforeUnmount(() => { document.title = SITE_TITLE; });
}
