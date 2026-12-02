import { db } from '../admin.js';
import { catalogBook } from '../catalog.js';
import { id as idParam } from '../http.js';
import { applyDelta } from '../../../src/lib/loans.js';
import { scheduleOfferNotice } from './libraryNotices.js';

const coll = (name) => db().collection(name);
export const WAITLIST_ACTIVE = ['waiting', 'offered'];
export const WAITLIST_BOOK_LIMIT = 100;
export const WAITLIST_READER_LIMIT = 12;
export const OFFER_MS = 48 * 3600_000;
export const waitlistPaused = () => process.env.LIBRARY_WAITLIST_PAUSED === 'true';
export const waitlistTicket = (uid, bookId) => coll('book_waitlist').doc(`${uid}__${bookId}`);
export const waitlistBook = (bookId) => coll('waitlist_books').doc(bookId);

const rank = (a, b) => a.sequence - b.sequence || a.id.localeCompare(b.id);

export async function readWaitlist(tx, bookId) {
  const ref = waitlistBook(bookId);
  const summary = (await tx.get(ref)).data();
  const active = summary?.active > 0
    ? await tx.get(coll('book_waitlist').where('bookId', '==', bookId).where('status', 'in', WAITLIST_ACTIVE).limit(WAITLIST_BOOK_LIMIT))
    : null;
  return {
    ref, nextSequence: summary?.nextSequence || 1,
    members: new Map((active?.docs || []).map((doc) => [doc.id, { ...doc.data(), id: doc.id }])),
    changed: new Map(),
  };
}

export function putTicket(queue, ticket) {
  queue.members.set(ticket.id, ticket);
  queue.changed.set(ticket.id, ticket);
}

export function expireTickets(queue, initial, now) {
  let stock = initial;
  for (const ticket of queue.members.values()) {
    if (ticket.status !== 'offered' || ticket.offerUntil > now) continue;
    putTicket(queue, { ...ticket, status: 'expired', closedAt: now });
    stock = applyDelta(stock, { held: -1 });
  }
  return stock;
}

export function offerAvailableCopies(queue, initial, now) {
  if (waitlistPaused()) return initial;
  let stock = initial;
  const waiting = [...queue.members.values()].filter((ticket) => ticket.status === 'waiting').sort(rank);
  for (const ticket of waiting.slice(0, stock.available)) {
    const offer = {
      ...ticket, status: 'offered', offeredAt: now, offerUntil: now + OFFER_MS,
      offerMail: { jobId: `offer_${ticket.ticketId}`, state: 'scheduled', attempts: 0, scheduledAt: now, nextAt: now, updatedAt: now },
    };
    putTicket(queue, offer);
    stock = applyDelta(stock, { held: 1 });
  }
  return stock;
}

export function persistWaitlist(tx, queue, now) {
  if (!queue.changed.size) return [];
  const offers = [];
  for (const ticket of queue.changed.values()) {
    tx.set(coll('book_waitlist').doc(ticket.id), ticket);
    if (ticket.offeredAt === now && ticket.status === 'offered') offers.push(scheduleOfferNotice(tx, ticket, now));
  }
  const active = [...queue.members.values()].filter((ticket) => WAITLIST_ACTIVE.includes(ticket.status));
  const offered = active.filter((ticket) => ticket.status === 'offered');
  tx.set(queue.ref, {
    bookId: queue.ref.id, nextSequence: queue.nextSequence,
    active: active.length, offered: offered.length, waiting: active.length - offered.length,
    nextExpiry: offered.length ? Math.min(...offered.map((ticket) => ticket.offerUntil)) : null,
    updatedAt: now,
  });
  return offers;
}

export function waitlistCounts(summary) {
  return { waiting: summary?.waiting || 0, offered: summary?.offered || 0 };
}

export function publicTicket(ticket, position = null) {
  if (!ticket) return null;
  const { bookId, bookTitle, ticketId, status, joinedAt, offeredAt, offerUntil, reservationId } = ticket;
  return { bookId, bookTitle, ticketId, status, joinedAt, offeredAt: offeredAt || null, offerUntil: offerUntil || null, reservationId: reservationId || '', position };
}

export async function waitingPosition(ticket) {
  if (ticket?.status !== 'waiting') return null;
  const earlier = await coll('book_waitlist').where('bookId', '==', ticket.bookId).where('status', '==', 'waiting')
    .where('sequence', '<', ticket.sequence).count().get();
  return earlier.data().count + 1;
}

export async function listStaffWaitlist(query = {}) {
  if (query.bookId) {
    const bookId = idParam(query.bookId, 'bookId');
    const snap = await coll('book_waitlist').where('bookId', '==', bookId).where('status', 'in', WAITLIST_ACTIVE).limit(WAITLIST_BOOK_LIMIT).get();
    const tickets = snap.docs.map((doc) => ({ ...doc.data(), id: doc.id })).sort(rank);
    let position = 0;
    return {
      bookId, ...waitlistCounts({ waiting: tickets.filter((t) => t.status === 'waiting').length, offered: tickets.filter((t) => t.status === 'offered').length }),
      tickets: tickets.map((ticket) => ({
        ...publicTicket(ticket, ticket.status === 'waiting' ? ++position : null), mail: ticket.offerMail?.state || '',
      })),
    };
  }
  const snap = await coll('waitlist_books').where('active', '>', 0).orderBy('active', 'desc').limit(51).get();
  return {
    limited: snap.size > 50,
    books: snap.docs.slice(0, 50).map((d) => ({ bookId: d.id, title: catalogBook(d.id)?.title || d.id, ...waitlistCounts(d.data()) })),
  };
}
