// Sets the colour theme before the first paint, so the page never flashes the
// wrong theme. Saved choice wins; otherwise the system setting is used.
// Kept as a separate file (not inline) so the Content-Security-Policy can stay strict.
(function () {
  var theme = 'light';
  try {
    var saved = localStorage.getItem('nis_kitap_theme');
    if (saved === 'light' || saved === 'dark') theme = saved;
    else if (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches) theme = 'dark';
  } catch (e) {
    if (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches) theme = 'dark';
  }
  var root = document.documentElement;
  root.setAttribute('data-theme', theme);
  root.style.colorScheme = theme;
  var meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', theme === 'dark' ? '#0f1318' : '#f6f4ef');
})();

// Direct visits to the catalog or a book: start downloading what the page needs now,
// not after the main bundle has run. The list is written by vite.config.js at build time.
(function () {
  var isBook = location.pathname.indexOf('/book/') === 0;
  if (!isBook && !/^\/(catalog|fantastica|fantasy|detective|adventure|biography|romantica|poetry|english|russian|kazakh)\/?$/.test(location.pathname)) return;
  try {
    var list = JSON.parse(document.querySelector('meta[name="nk-preload"]').content);
    var add = function (file, rel, as) {
      var link = document.createElement('link');
      link.rel = rel;
      if (as) link.as = as;
      link.crossOrigin = 'anonymous'; // as Vite requests them, otherwise they load twice
      link.href = '/' + file;
      document.head.appendChild(link);
    };
    if (list.data) add(list.data, 'preload', 'fetch');
    (isBook ? list.book : location.pathname.indexOf('/catalog') === 0 ? list.catalog : []).forEach(function (file) {
      if (/\.css$/.test(file)) add(file, 'preload', 'style');
      else add(file, 'modulepreload');
    });
  } catch (e) { /* development: nothing to preload */ }
})();
