import { db } from '../admin.js';

// Older records for titles in the same collected edition share the catalog ID.
// Keep each old record under its original ID, including its ledger links.
export async function readingProgress(tx, uid, book) {
  const refFor = (bookId) => db().collection('reading_progress').doc(`${uid}__${bookId}`);
  const primary = await tx.get(refFor(book.bookId));
  if (book.legacyBookId && !primary.exists) {
    const legacy = await tx.get(refFor(book.legacyBookId));
    if (legacy.get('hundredId') === book.hundredId) return legacy;
  }
  if (book.isHundred && !book.legacyBookId && primary.get('hundredId') && primary.get('hundredId') !== book.hundredId) {
    return tx.get(refFor(book.hundredId));
  }
  return primary;
}
