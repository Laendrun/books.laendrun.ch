// The communal library of La Tour-de-Peilz (ABCDé). Its catalogue runs NetBiblio, and says without a
// sign-in whether a book is there. Its pages ask robots not to follow their links ("nofollow"), so only the
// answer to a search is read, never the page of a book, which also has the return date and the shelf.
import { parseIsbn } from '../public/books.js';
import { learn } from './catalog.js';

const SEARCH = 'https://abcdelatour.ch/NetBiblio/search/simple/submitstartpage?Request.SearchField=W&Request.SearchTerm=';
const BATCH = 4; // books in one run
const PAUSE = 3000; // milliseconds between two books
const AGAIN_AFTER = 20; // hours, so that each book gets one search a night

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const plain = (s) => s.replace(/<[^>]*>/g, ' ')
  .replace(/&(?:#x([\da-f]+)|#(\d+)|(\w+));/gi, (all, hex, dec, name) => (name ? ENTITIES[name] ?? all : String.fromCodePoint(hex ? parseInt(hex, 16) : +dec)))
  .replace(/\s+/g, ' ').trim();

// Reads the answer to the search for one ISBN: { status, facts }. `status` is in the library's own words, such as
// "emprunté", or '' if the library doesn't have the book. Throws if the page isn't a list of results.
export function parseLibrary(html, isbn) {
  if (!/<html[^>]*\bclass="wo-classic"/.test(html) || !html.includes(isbn)) throw new Error('The library sent something else');
  const rows = [...html.matchAll(/<tr id="wo-row_\d+"[^>]*>(.*?)<\/tr>/gs)].map((m) => m[1]);
  if (!rows.length) return { status: '', facts: null };
  const found = rows.map((r) => plain(/<img[^>]*class="wo-disposability-icon"[^>]*\btitle="([^"]*)"/.exec(r)?.[1] ?? '')).filter(Boolean);
  if (!found.length) throw new Error('The library doesn’t say whether the book is there');
  // An ISBN can have several entries. One copy on the shelf is enough.
  const status = (found.find(isFree) ?? found[0]).slice(0, 60);
  const [, author, title, year] = /<td>([^<]*)<br \/><a [^>]*fullview[^>]*>(.*?)<\/a><\/td><td>([^<]*)<\/td>/s.exec(rows[0]) ?? [];
  if (rows.length > 1 || !title) return { status, facts: null };
  const [last, first, ...more] = plain(author).split(', '); // "Camus, Albert"
  return { status, facts: { isbn, title: plain(title), authors: first && !more.length ? `${first} ${last}` : plain(author), published: /\d{4}/.exec(year)?.[0] ?? '' } };
}
const isFree = (status) => /^disponible/i.test(status);

export async function askLibrary(isbn, { get = fetch } = {}) {
  const res = await get(SEARCH + isbn, { headers: { 'user-agent': 'Bookshelf (personal reading tracker)', 'accept-language': 'fr' }, signal: AbortSignal.timeout(20000) });
  if (!res.ok) throw new Error(`The library answered ${res.status}`);
  return parseLibrary(await res.text(), isbn);
}

const TO_READ = "json_extract(b.data, '$.status') = 'toread' AND json_extract(b.data, '$.isbn') <> ''";

// One run of the nightly check of the books to read, those that waited longest first. At the first problem it stops
// until the next run.
export async function checkLibrary({ db, ask = askLibrary, now = new Date(), pause = PAUSE }) {
  const { results } = await db.prepare(
    `SELECT DISTINCT json_extract(b.data, '$.isbn') AS isbn, l.checked FROM books b LEFT JOIN library l ON l.isbn = json_extract(b.data, '$.isbn')
     WHERE ${TO_READ} AND (l.checked IS NULL OR l.checked < ?) ORDER BY l.checked LIMIT ${BATCH}`,
  ).bind(new Date(now - AGAIN_AFTER * 3600000).toISOString()).all();
  let checked = 0;
  for (const { isbn } of results) {
    if (!parseIsbn(isbn)) continue;
    if (checked) await new Promise((done) => setTimeout(done, pause));
    try {
      const { status, facts } = await ask(isbn);
      await db.prepare('INSERT INTO library (isbn, status, checked) VALUES (?, ?, ?) ON CONFLICT (isbn) DO UPDATE SET status = excluded.status, checked = excluded.checked')
        .bind(isbn, status, now.toISOString()).run();
      if (facts) await learn(db, [facts]);
      checked++;
    } catch (err) {
      console.error('Library', isbn, err.message);
      break;
    }
  }
  return checked;
}

// What the library said about one person's books to read: { isbn: { status, free, checked } }. Books it doesn't have are left out.
export async function inLibrary(db, userId) {
  const { results } = await db.prepare(
    `SELECT DISTINCT l.isbn, l.status, l.checked FROM books b JOIN library l ON l.isbn = json_extract(b.data, '$.isbn')
     WHERE b.user_id = ? AND ${TO_READ} AND l.status <> ''`,
  ).bind(userId).all();
  return Object.fromEntries(results.map((r) => [r.isbn, { status: r.status, free: isFree(r.status), checked: r.checked }]));
}
