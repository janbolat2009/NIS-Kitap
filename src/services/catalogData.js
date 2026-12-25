// Where the compact catalog lives. Kept tiny: the router imports it to start the
// download while the page's own code is still loading.
import catalogUrl from '@/generated/catalog.json?url';

export async function fetchJson(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`http_${res.status}`);
  return res.json();
}

let request = null;
export function loadCatalogData() {
  request ||= fetchJson(catalogUrl).catch((err) => {
    request = null;
    throw err;
  });
  return request;
}

/** Starts the download early; a failure is reported by whoever really needs the data. */
export function preloadCatalog() {
  loadCatalogData().catch(() => {});
}
