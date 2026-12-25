/** Runs work once the page is idle (at the latest after `timeout` ms). Returns a cancel function. */
export function whenIdle(work, timeout = 2500) {
  if (typeof requestIdleCallback === 'function') {
    const id = requestIdleCallback(work, { timeout });
    return () => cancelIdleCallback(id);
  }
  const id = setTimeout(work, 400); // Safari
  return () => clearTimeout(id);
}
