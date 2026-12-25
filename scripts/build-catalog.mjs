// Splits public/data/books.json (3.6 MB) into what the pages really need:
//   src/generated/catalog.json       every visible book without its description
//   src/generated/catalog-meta.json  totals and genre counts for the first screen
//   src/generated/details/NN.json    descriptions and ISBNs, loaded one shard at a time
// Runs whenever Vite starts or builds (vite.config.js), so the output is never
// committed and cannot fall behind the catalog. Vite gives every file a hashed
// name, so browsers may keep them until the catalog changes.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getUniqueGenres } from '../src/config/genres.js';
import { getBookId } from '../src/lib/bookId.js';
import { DETAIL_SHARDS, FLAG_DESCRIBED, FLAG_DUPLICATE, detailShard, isDescribed, titleKey } from '../src/lib/catalogFormat.js';

const indexIn = (list, seen, value) => {
  if (!seen.has(value)) {
    seen.set(value, list.length);
    list.push(value);
  }
  return seen.get(value);
};

export function packCatalog(source) {
  const visible = source.filter((b) => b.visible !== false);
  const genres = [];
  const languages = [];
  const genreIndex = new Map();
  const languageIndex = new Map();
  const idsByTitle = new Map();
  const details = Array.from({ length: DETAIL_SHARDS }, () => ({}));

  const books = visible.map((b) => {
    const id = getBookId(b);
    const key = titleKey(b.title);
    const sameTitle = idsByTitle.get(key) || idsByTitle.set(key, new Set()).get(key);
    let flags = isDescribed(b.description) ? FLAG_DESCRIBED : 0;
    // /book/<title> opens the first book with this title; the others need their id.
    if (sameTitle.size && !sameTitle.has(id)) flags |= FLAG_DUPLICATE;
    sameTitle.add(id);

    const shard = details[detailShard(id)];
    const known = shard[id] || ['', ''];
    shard[id] = [known[0] || String(b.description || ''), known[1] || String(b.isbn || '')];

    const own = [].concat(b.genre || []).map((g) => indexIn(genres, genreIndex, g));
    return [
      b.title || '', b.author || '', own.length === 1 ? own[0] : own, String(b.year || ''),
      Number(b.copies ?? 1), indexIn(languages, languageIndex, b.language || ''), flags,
    ];
  });

  return {
    catalog: { genres, languages, books },
    details,
    meta: {
      books: visible.length,
      copies: visible.reduce((sum, b) => sum + (Number(b.copies) || 0), 0),
      genres: getUniqueGenres(visible),
    },
  };
}

function writeIfChanged(file, value) {
  const text = JSON.stringify(value);
  if (fs.existsSync(file) && fs.readFileSync(file, 'utf8') === text) return;
  fs.writeFileSync(file, text);
}

export function buildCatalog(root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')) {
  const out = path.join(root, 'src/generated');
  fs.mkdirSync(path.join(out, 'details'), { recursive: true });
  const packed = packCatalog(JSON.parse(fs.readFileSync(path.join(root, 'public/data/books.json'), 'utf8')));
  writeIfChanged(path.join(out, 'catalog.json'), packed.catalog);
  writeIfChanged(path.join(out, 'catalog-meta.json'), packed.meta);
  packed.details.forEach((shard, i) => writeIfChanged(path.join(out, 'details', `${String(i).padStart(2, '0')}.json`), shard));
}
