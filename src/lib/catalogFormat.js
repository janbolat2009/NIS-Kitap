// Shared by scripts/build-catalog.mjs, which writes the compact catalog, and
// src/services/bookService.js, which reads it.
export const DETAIL_SHARDS = 32;
export const FLAG_DESCRIBED = 1;
export const FLAG_DUPLICATE = 2;

export const detailShard = (bookId) => parseInt(String(bookId).slice(-2), 16) % DETAIL_SHARDS;
export const titleKey = (title) => String(title || '').trim().toLowerCase();
/** Long enough to recommend the book on the home page. */
export const isDescribed = (description) => String(description || '').length >= 80;
