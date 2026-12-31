import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { handleApi } from '../src/api.js';
import { complete, known } from '../src/catalog.js';
import { askLibrary, checkLibrary, parseLibrary } from '../src/library.js';
import { lookup, lookupBnf, searchBooks } from '../src/lookup.js';
import { wrap } from '../src/wrap.js';
import { arrange, borrowed, calendar, cleanBook, daysLeft, fromStoryGraph, inSeries, newBook, openRead, parseIsbn, progress, readingDays, readingStats, readingStreak, replay, replayAll, seriesNames, sharedSearch, isAgain, shelves, splitKnown, timesRead, whichRead, withProgress, withStatus, withoutAgain, yearFeats, yearReview } from '../public/books.js';
import { CHANGES, VERSION } from '../public/changelog.js';
import { decorate, earned, placeCats, seasonOf } from '../public/decor.js';
import { boards, toPdf } from '../public/review.js';

const secret = (c) => c.repeat(64);
function app(extra) {
  const sql = new DatabaseSync(':memory:');
  sql.exec('PRAGMA foreign_keys = ON');
  sql.exec(readFileSync(new URL('../schema.sql', import.meta.url), 'utf8'));
  const ctx = { db: wrap((t, a) => sql.prepare(t).all(...a), (t) => sql.exec(t)), invite: 'let-me-in', address: '1', allow: async () => true, lookup: async () => ({}), ...extra };
  const browser = () => {
    let cookie = '';
    return async (path, data, method = data ? 'POST' : 'GET', headers = {}) => {
      const res = await handleApi(new Request(`https://x.test/api/${path}`, { method, headers: { cookie, ...(data && { 'content-type': 'application/json' }), ...headers }, body: data && JSON.stringify(data) }), ctx);
      const set = res.headers.get('set-cookie');
      if (set) cookie = set.split(';')[0];
      return { status: res.status, set, ...(await res.json()) };
    };
  };
  return { browser, sql, db: ctx.db };
}

test('ISBN', () => {
  assert.equal(parseIsbn('0-14-032872-5'), '');
  assert.equal(parseIsbn('0140328726'), '9780140328721');
  assert.equal(parseIsbn('978-0-9802004-4-7'), '9780980200447');
  assert.equal(parseIsbn('9780980200448'), '');
  assert.equal(parseIsbn('080442957X'), '9780804429573');
});

test('an account survives a new browser, and people see only their own books', async () => {
  const { browser, sql } = app();
  const a = browser(), other = browser();
  assert.equal((await a('signup', { name: 'Simon', secret: secret('a'), invite: 'no' })).status, 403);
  const up = await a('signup', { name: 'Simon', secret: secret('a'), invite: 'let-me-in' });
  assert.match(up.set, /HttpOnly; SameSite=Lax; Max-Age=\d+; Secure/);
  assert.match(up.recovery, /^(\w{5}-){3}\w{5}$/);
  const b = newBook({ title: 'Dune' }, '2026-01-01');
  assert.deepEqual((await a('books', { books: [b] })).saved, { [b.id]: 1 });

  const fresh = browser();
  assert.equal((await fresh('books')).status, 401);
  assert.equal((await fresh('login', { name: 'simon', secret: secret('b') })).status, 401);
  assert.equal((await fresh('login', { name: 'simon', secret: secret('a') })).status, 200);
  assert.equal((await fresh('books')).books[0].title, 'Dune');

  assert.equal((await other('signup', { name: 'simon', secret: secret('c'), invite: 'let-me-in' })).status, 409);
  await other('signup', { name: 'other', secret: secret('c'), invite: 'let-me-in' });
  assert.equal((await other('books')).books.length, 0);
  await other(`books/${b.id}`, null, 'DELETE');
  // The same id in another account is another book.
  assert.deepEqual((await other('books', { books: [{ ...b, rev: 1, title: 'Stolen' }] })).stale, [b.id]);
  await other('books', { books: [{ ...b, title: 'Mine' }] });
  assert.equal((await a('books')).books[0].title, 'Dune');
  assert.ok(!JSON.stringify(sql.prepare('SELECT * FROM users').all()).includes(secret('a')));
});

test('recovery, password change and deletion', async () => {
  const { browser, sql } = app();
  const a = browser(), b = browser();
  const { recovery } = await a('signup', { name: 'simon', secret: secret('a'), invite: 'let-me-in' });
  assert.equal((await b('recover', { name: 'simon', code: 'AAAAA', secret: secret('d') })).status, 401);
  const r = await b('recover', { name: 'simon', code: recovery.toLowerCase().replaceAll('-', ' '), secret: secret('d') });
  assert.equal(r.status, 200);
  assert.notEqual(r.recovery, recovery);
  assert.equal((await a('me')).status, 401);
  assert.equal((await a('login', { name: 'simon', secret: secret('a') })).status, 401);
  assert.equal((await a('login', { name: 'simon', secret: secret('d') })).status, 200);
  assert.equal((await b('password', { secret: secret('a'), next: secret('e') })).status, 403);
  assert.equal((await b('password', { secret: secret('d'), next: secret('e') })).status, 200);
  assert.equal((await a('me')).status, 401);
  assert.equal((await b('me')).name, 'simon');
  assert.ok((await b('recovery', { secret: secret('e') })).recovery);
  await b('books', { books: [newBook({ title: 'x' }, '2026-01-01')] });
  assert.equal((await b('delete-account', { secret: secret('e') })).status, 200);
  for (const t of ['users', 'sessions', 'books']) assert.equal(sql.prepare(`SELECT count(*) n FROM ${t}`).get().n, 0);
});

test('closed sign-up, other sites, limits and sign-out', async () => {
  const shut = app({ invite: undefined }).browser();
  assert.equal((await shut('signup', { name: 'simon', secret: secret('a'), invite: '' })).status, 403);
  const busy = app({ allow: async () => false }).browser();
  assert.equal((await busy('login', { name: 'simon', secret: secret('a') })).status, 429);
  const a = app().browser();
  assert.equal((await a('signup', { name: 'simon', secret: secret('a'), invite: 'let-me-in' }, 'POST', { origin: 'https://evil.test' })).status, 403);
  await a('signup', { name: 'simon', secret: secret('a'), invite: 'let-me-in' });
  await a('logout', {});
  assert.equal((await a('me')).status, 401);
});

test('an old copy cannot overwrite a newer one, and bad books are refused', async () => {
  const a = app().browser();
  await a('signup', { name: 'simon', secret: secret('a'), invite: 'let-me-in' });
  const b = newBook({ title: 'Dune' }, '2026-01-01');
  await a('books', { books: [b] });
  assert.equal((await a('books', { books: [{ ...b, rev: 1, title: 'Dune 2' }] })).saved[b.id], 2);
  assert.deepEqual((await a('books', { books: [{ ...b, rev: 1, title: 'Old' }] })).stale, [b.id]);
  assert.deepEqual((await a('books', { books: [b] })).stale, [b.id]);
  // A book deleted elsewhere does not come back through an edit.
  await a(`books/${b.id}`, null, 'DELETE');
  assert.deepEqual((await a('books', { books: [{ ...b, rev: 2 }] })).stale, [b.id]);
  assert.equal((await a('books', { books: [{ ...b, title: '' }] })).status, 400);
  assert.equal((await a('books', { books: [{ ...b, cover: 'javascript:alert(1)' }] })).status, 400);
  assert.equal((await a('books', { books: Array.from({ length: 100 }, (_, i) => newBook({ title: `b${i}` }, '2026-01-01')) })).stale.length, 0);
  assert.equal((await a('books')).books.length, 100);
});

test('categories, progress and shelves', () => {
  let b = newBook({ title: 'Dune', pages: 600 }, '2025-12-01');
  b = withStatus(b, 'reading', '2025-12-20');
  b = withProgress(b, 100, '2025-12-21');
  b = withProgress(b, 150, '2025-12-21');
  b = withProgress(b, 9999, '2025-12-22');
  assert.deepEqual(openRead(b).log.map((e) => e.p), [150, 600]);
  assert.equal(progress(b).percent, 100);
  b = withStatus(b, 'read', '2026-01-02');
  assert.deepEqual([b.reads[0].start, b.reads[0].end], ['2025-12-20', '2026-01-02']);
  // Reading it again keeps the first time on its shelf, and giving up doesn't lose it.
  b = withStatus(b, 'reading', '2027-03-01');
  assert.equal(progress(b).percent, 0);
  assert.equal(shelves([b], 2027).find((s) => s.year === 2026).items.length, 1);
  assert.equal(withStatus(b, 'toread', '2027-03-02').reads.length, 1);
  b = withStatus(b, 'read', '2027-03-05');
  assert.deepEqual(shelves([b], 2028).map((s) => [s.year, s.items.length]), [[2028, 0], [2027, 1], [2026, 1]]);
  assert.equal(shelves([newBook({ title: 'x', status: 'read' }, '2026-01-01')], 2026).at(-1).year, null);
  cleanBook(b);
  assert.throws(() => cleanBook({ ...b, reads: [{ start: '2026-02-02', end: '2026-02-01', log: [] }] }), /avant/);
  assert.throws(() => cleanBook({ ...b, reads: [{ start: '2026-02-31', end: null, log: [] }] }), /Date invalide/);
});

test('StoryGraph export', () => {
  const csv = `Title,Authors,Contributors,ISBN/UID,Format,Read Status,Date Added,Last Date Read,Dates Read,Read Count,Moods,Star Rating,Review
"Dune, the ""first""",Frank Herbert,,9780980200447,paperback,read,2024/01/02,2025/03/10,"2023/01/05-2023/01/10, 2025/02/01-2025/03/10",2,"a, b",4.25,"<div>Good &amp; long<br>really</div>"
Piranesi,Susanna Clarke,,a1b2c3,digital,currently-reading,2026/01/02,,2026/01/03-,0,,,
Undated,Someone,,,digital,read,2026/01/02,,,1,,,
Only last,Someone,,,digital,read,2026/01/02,2026-05-06,,1,,,
Later,Someone,,,digital,to-read,2026/01/02,,,0,,,
Gave up,Someone,,,digital,did-not-finish,2026/01/02,,,0,,,\r\n`;
  const { books, left } = fromStoryGraph(csv, '2026-12-29');
  const [dune, piranesi, undated, last, later] = books;
  assert.equal(dune.title, 'Dune, the "first"');
  assert.deepEqual(dune.reads.map((r) => [r.start, r.end]), [['2023-01-05', '2023-01-10'], ['2025-02-01', '2025-03-10']]);
  assert.deepEqual([dune.rating, dune.notes, dune.isbn, dune.added], [4.25, 'Good & long\nreally', '9780980200447', '2024-01-02']);
  assert.deepEqual([piranesi.isbn, openRead(piranesi).start], ['', '2026-01-03']);
  assert.deepEqual([undated.reads.length, last.reads[0].end, later.status], [0, '2026-05-06', 'toread']);
  assert.deepEqual(left, [{ title: 'Gave up', why: 'abandonné' }]);
  books.forEach(cleanBook);
  assert.equal(splitKnown(books, [newBook({ title: 'DUNE', isbn: '9780980200447' }, null)]).known.length, 1);
  assert.throws(() => fromStoryGraph('a,b\n1,2', '2026-01-01'), /pas un export StoryGraph/);
});

test('lookup', async () => {
  const ol = { 'ISBN:9780980200447': { title: 'Slow reading', authors: [{ name: 'John Miedema' }], number_of_pages: 80, publish_date: 'March 2009', cover: { large: 'https://covers.openlibrary.org/b/id/1-L.jpg' } } };
  const google = { items: [{ volumeInfo: { title: 'Autre', authors: ['A', 'B'], pageCount: 12, publishedDate: '2001', industryIdentifiers: [{ identifier: '9780140328721' }], imageLinks: { thumbnail: 'http://books.google.com/x' } } }] };
  const calls = [];
  const get = async (u) => (calls.push(u), new Response(JSON.stringify(u.includes('openlibrary') ? ol : google)));
  const both = ['9780980200447', '9780140328721'];
  assert.deepEqual(Object.keys(await lookup(both, { get })), ['9780980200447']);
  const r = await lookup(both, { get, googleKey: 'k' });
  assert.deepEqual([r[both[0]].pages, r[both[0]].published, r[both[1]].authors, r[both[1]].cover], [80, '2009', 'A, B', 'https://books.google.com/x']);
  assert.equal(calls.length, 3);
  await assert.rejects(lookup(both, { get: async () => new Response('', { status: 503 }) }), /Open Library a répondu 503/);
  const refused = async (u) => (u.includes('openlibrary') ? new Response('{}') : new Response(JSON.stringify({ error: { message: 'x', errors: [{ reason: 'forbidden' }], details: [{}, { reason: 'SERVICE_DISABLED' }] } }), { status: 403 }));
  await assert.rejects(lookup(['9780140328721'], { get: refused, googleKey: 'k' }), /Google Books a répondu 403 \(SERVICE_DISABLED\)/);
  let tries = 0;
  const shaky = async (u) => (u.includes('openlibrary') ? new Response('{}') : tries++ ? new Response(JSON.stringify(google)) : new Response('', { status: 503 }));
  assert.equal((await lookup(['9780140328721'], { get: shaky, googleKey: 'k' }))['9780140328721'].title, 'Autre');
  await assert.rejects(lookup(['9780140328721'], { get: async () => { throw new TypeError('x'); } }), /Un catalogue de livres ne répond pas/);
});

test('BnF', async () => {
  const xml = readFileSync(new URL('bnf-sample.xml', import.meta.url), 'utf8');
  let asked;
  const found = await lookupBnf(['9782374483900', '9782073005502'], { get: async (u) => ((asked = u), new Response(xml)) });
  assert.match(decodeURIComponent(asked), /2374483908/);
  assert.deepEqual(found, { 9782374483900: { isbn: '9782374483900', title: 'Le mariage parfait', authors: 'Jeneva Rose', pages: 375, published: '2022', cover: '' } });
  await assert.rejects(lookupBnf(['9782374483900'], { get: async () => new Response('<html>') }), /BnF ne répond pas/);
  const size = async (t) => (await lookupBnf(['9782374483900'], { get: async () => new Response(xml.replace('1 vol. (375 p.)', t)) }))['9782374483900'].pages;
  assert.deepEqual([await size('1 vol. (XII-503 p.)'), await size('187 p.'), await size('1 vol. (non paginé [32] p.)'), await size('1 vol.')], [503, 187, 32, null]);
});

test('shared information', async () => {
  let asked = [];
  const { browser, db } = app({ lookup: async (l) => (asked.push(...l), {}) });
  const a = browser(), b = browser();
  await a('signup', { name: 'simon', secret: secret('a'), invite: 'let-me-in' });
  await b('signup', { name: 'other', secret: secret('b'), invite: 'let-me-in' });
  const isbn = '9782374483900';
  const mine = newBook({ title: 'Le mariage parfait', isbn, authors: 'Jeneva Rose', notes: 'private', manual: ['title', 'authors'] }, '2026-01-01');
  await a('books', { books: [mine] });
  assert.deepEqual((await b(`lookup?isbn=${isbn}`)).found[isbn], { isbn, title: 'Le mariage parfait', authors: 'Jeneva Rose', pages: null, published: '', cover: '', series: '', volume: null });
  // Automatic values only fill gaps. Typed ones replace.
  const theirs = newBook({ title: 'LE MARIAGE', isbn, pages: 375, cover: 'https://x.test/c.jpg' }, '2026-01-01');
  await b('books', { books: [theirs] });
  let c = (await known(db, [isbn]))[isbn];
  assert.deepEqual([c.title, c.pages, c.cover], ['Le mariage parfait', 375, 'https://x.test/c.jpg']);
  await b('books', { books: [{ ...theirs, rev: 1, pages: 380, manual: ['pages'] }] });
  assert.equal((await known(db, [isbn]))[isbn].pages, 380);
  // Saving something else later doesn't push old values again.
  await a('books', { books: [{ ...mine, rev: 1, pages: 375, manual: ['title', 'authors', 'pages'] }] });
  await b('books', { books: [{ ...theirs, rev: 2, pages: 380, manual: ['pages'], rating: 4 }] });
  assert.equal((await known(db, [isbn]))[isbn].pages, 375);
  asked = [];
  assert.equal((await b(`lookup?isbn=${isbn}`)).found[isbn].pages, 375);
  assert.deepEqual(asked, []); // complete, so nothing outside is asked
  assert.ok(!JSON.stringify(await known(db, [isbn])).includes('private'));
});

test('nightly job', async () => {
  const { browser, db } = app();
  const a = browser(), b = browser();
  await a('signup', { name: 'simon', secret: secret('a'), invite: 'let-me-in' });
  await b('signup', { name: 'other', secret: secret('b'), invite: 'let-me-in' });
  const isbn = '9782374483900', gone = '9782073005502';
  const mk = (f) => newBook({ status: 'toread', ...f }, '2026-01-01');
  const bare = mk({ title: `ISBN ${isbn}`, isbn }), typed = mk({ title: 'Mon titre', isbn, pages: 9, manual: ['title', 'pages', 'published'] }), none = mk({ title: `ISBN ${gone}`, isbn: gone }), noIsbn = mk({ title: 'x' });
  await a('books', { books: [bare, none, noIsbn] });
  await b('books', { books: [typed] });
  const calls = [];
  const facts = { isbn, title: 'Le mariage parfait', authors: 'Jeneva Rose', pages: 375, published: '2022', cover: '' };
  const env = { db, now: new Date('2026-12-30T02:00:00Z'), lookup: async () => { throw new Error('down'); }, lookupBnf: async (l) => (calls.push([...l].sort()), { [isbn]: facts }) };
  console.error = () => {};
  // The BnF is down: nothing is ticked off.
  assert.deepEqual(await complete({ ...env, lookupBnf: async () => { throw new Error('down'); } }), { searched: 0, completed: 1 });
  assert.deepEqual(await complete(env), { searched: 2, completed: 2 });
  assert.deepEqual(calls, [[gone, isbn].sort()]);
  const [x, y] = [(await a('books')).books.find((k) => k.id === bare.id), (await b('books')).books[0]];
  // "bare" got the typed title and page count that were shared, and the rest from the BnF.
  assert.deepEqual([x.title, x.authors, x.pages, x.published, x.manual], ['Mon titre', 'Jeneva Rose', 9, '2022', []]);
  // Typed fields stay, also the one that was left empty on purpose.
  assert.deepEqual([y.title, y.authors, y.pages, y.published], ['Mon titre', 'Jeneva Rose', 9, '']);
  // Not searched again until a week later, and nothing is rewritten.
  assert.deepEqual(await complete({ ...env, now: new Date('2026-12-31T02:00:00Z') }), { searched: 0, completed: 0 });
  assert.equal((await complete({ ...env, now: new Date('2027-01-07T02:00:00Z') })).searched, 2);
  // More than one run's worth of books all get their turn.
  const lots = Array.from({ length: 25 }, (_, i) => { const s = `97820000${String(i).padStart(4, '0')}`; for (let d = 0; d < 10; d++) if (parseIsbn(s + d)) return mk({ title: `t${i}`, isbn: s + d }); });
  await a('books', { books: lots });
  const n = [];
  for (let i = 0; i < 4; i++) n.push((await complete({ ...env, now: new Date('2027-01-07T03:00:00Z') })).searched);
  assert.deepEqual(n, [10, 10, 5, 0]);
});

test('search by title', async () => {
  const ol = { docs: [
    { author_name: ['N. K. Jemisin'], editions: { docs: [{ title: 'La cinquième saison', isbn: ['2290172847', '9782290172841'], cover_i: 7, publish_year: [2019] }] } },
    { author_name: ['X'], editions: { docs: [{ title: 'La cinquième saison sans ISBN' }] } },
    { author_name: ['Y'], editions: { docs: [] } },
  ] };
  const google = { items: [
    { volumeInfo: { title: 'Autre chose', authors: ['Z'], industryIdentifiers: [{ identifier: '9782253004226' }] } },
    { volumeInfo: { title: 'La Cinquième Saison', authors: ['N.K. Jemisin'], pageCount: 480, industryIdentifiers: [{ identifier: '9782290172841' }] } },
    {},
  ] };
  const get = async (u) => new Response(JSON.stringify(u.includes('openlibrary') ? ol : google));
  const want = { isbn: '9782290172841', title: 'La cinquième saison', authors: 'N. K. Jemisin', pages: 480, published: '2019', cover: 'https://covers.openlibrary.org/b/id/7-L.jpg' };
  assert.deepEqual(await searchBooks('la cinquieme saison jemisin', { get, googleKey: 'k' }), [want]);
  assert.equal((await searchBooks('cinquième saison', { get })).length, 1);
  assert.equal((await searchBooks('cinquième saison', { get: async (u) => (u.includes('google') ? new Response('', { status: 403 }) : get(u)), googleKey: 'k' })).length, 1);
  await assert.rejects(searchBooks('saison', { get: async () => new Response('', { status: 503 }) }), /Open Library a répondu 503/);

  const { browser } = app({ search: (t, lang) => searchBooks(t, { lang, get, googleKey: 'k' }) });
  const a = browser();
  assert.equal((await a('search?q=saison')).status, 401);
  await a('signup', { name: 'simon', secret: secret('a'), invite: 'let-me-in' });
  assert.equal((await a('search?q=ab')).status, 400);
  await a('books', { books: [newBook({ title: 'La Cinquième Saison, T1', isbn: want.isbn, manual: ['title'] }, '2026-01-01')] });
  assert.deepEqual((await a('search?q=saison%20jemisin')).books, [{ ...want, title: 'La Cinquième Saison, T1' }]);
});

test('search in the shared library', async () => {
  let asked = 0;
  const outside = [{ isbn: '9782070619191', title: 'Le Sauveur', authors: 'Jo Nesbø', pages: 1, published: '', cover: '' }];
  const { browser } = app({ search: async () => (asked++, outside), allow: async (kind) => kind !== 'lookup' || asked < 1 });
  const a = browser(), b = browser();
  assert.equal((await a('known?q=nesbo')).status, 401);
  await a('signup', { name: 'simon', secret: secret('a'), invite: 'let-me-in' });
  await b('signup', { name: 'other', secret: secret('b'), invite: 'let-me-in' });
  const isbns = ['9782070643028', '9780747532699', '9782253004226'];
  await a('books', { books: [['Le Bonhomme de neige', 'Jo Nesbø'], ['The Snowman', 'Jo Nesbø'], ['Écœurant Été', 'Šárka Ünal']].map(([title, authors], i) => newBook({ title, authors, isbn: isbns[i], notes: 'private', rating: 4 }, '2026-01-01')) });
  const find = async (q, lang = '') => (await b(`known?q=${encodeURIComponent(q)}&lang=${lang}`)).books.map((x) => x.isbn).sort();
  assert.deepEqual(await find('nesbo'), isbns.slice(0, 2).sort());
  assert.deepEqual(await find('NESBØ neige'), [isbns[0]]);
  assert.deepEqual(await find('nesbo', 'fr'), [isbns[0]]);
  assert.deepEqual(await find('ecoeurant ete sarka unal'), [isbns[2]]);
  assert.deepEqual(await find('...'), []);
  // Only facts about the book, never whose it is.
  assert.deepEqual(Object.keys((await b('known?q=neige')).books[0]).sort(), ['authors', 'cover', 'isbn', 'pages', 'published', 'series', 'title', 'volume']);
  assert.equal(asked, 0);
  // The full search has them first too.
  const all = (await b('search?q=nesbo')).books.map((x) => x.isbn);
  assert.deepEqual([all.length, all[2]], [3, outside[0].isbn]);
});

test('shared series', async () => {
  const isbn = '9782070643028';
  const { browser, sql } = app({ search: async () => [{ isbn, title: 'Le Bonhomme de neige', authors: 'Jo Nesbø', pages: 1, published: '', cover: '' }] });
  const a = browser(), b = browser();
  await a('signup', { name: 'simon', secret: secret('a'), invite: 'let-me-in' });
  await b('signup', { name: 'other', secret: secret('b'), invite: 'let-me-in' });
  const seen = async () => { const x = (await b(`lookup?isbn=${isbn}`)).found[isbn]; return [x.series, x.volume]; };
  const book = newBook({ title: 'Le Bonhomme de neige', authors: 'Jo Nesbø', isbn }, '2026-01-01');
  let rev = 0;
  const save = (f) => a('books', { books: [Object.assign(book, f, { rev: rev++ })] });
  await save({});
  assert.deepEqual(await seen(), ['', null]);
  // The page saves the name first, then the volume.
  await save({ series: 'Hary Hole' });
  await save({ volume: 0 });
  assert.deepEqual(await seen(), ['Hary Hole', 0]);
  // A correction replaces both.
  await save({ series: 'Harry Hole', volume: null });
  assert.deepEqual(await seen(), ['Harry Hole', null]);
  await save({ volume: 7 });
  // A file with an old value changes nothing, and neither does leaving the series or removing the book.
  await b('books', { books: [newBook({ title: 'x', isbn, series: 'Vieux', volume: 1 }, '2026-01-01')] });
  await save({ series: '', volume: null });
  await a(`books/${book.id}`, null, 'DELETE');
  assert.deepEqual(await seen(), ['Harry Hole', 7]);
  // Found by the name of the series, with its volume.
  for (const q of ['known?q=harry%20hole', 'search?q=harry%20hole', 'search?q=bonhomme']) {
    const { books } = await b(q);
    assert.deepEqual(books.map((x) => [x.isbn, x.series, x.volume]), [[isbn, 'Harry Hole', 7]]);
  }

  // The migration gives an older table the series that people already entered, and ends with the same columns.
  const columns = () => sql.prepare('SELECT name FROM pragma_table_info(?)').all('catalogue').map((c) => c.name);
  const now = columns();
  sql.exec('ALTER TABLE catalogue DROP COLUMN series; ALTER TABLE catalogue DROP COLUMN volume');
  sql.exec(readFileSync(new URL('../migrations/2026-12-31-series.sql', import.meta.url), 'utf8'));
  assert.deepEqual(columns(), now);
  assert.deepEqual(await seen(), ['Vieux', 1]);
});

test('search in one language', async () => {
  const asked = [];
  const get = async (u) => {
    asked.push(decodeURIComponent(u));
    return new Response(JSON.stringify(u.includes('openlibrary')
      ? { docs: [['Harry Potter à l’école', '9782070643028', ['fre']], ['Harry Potter und der Stein', '9783551551672', ['ger']], ['Harry Potter, sans langue', '9782070619191']].map(([title, isbn, language]) => ({ editions: { docs: [{ title, isbn: [isbn], language }] } })) }
      : { items: [['Harry Potter 1', '9780747532699', 'en'], ['Harry Potter 2', '9789999999991', 'fr-CA']].map(([title, identifier, language]) => ({ volumeInfo: { title, language, industryIdentifiers: [{ identifier }] } })) }));
  };
  const isbns = async (lang) => (await searchBooks('harry potter', { lang, get, googleKey: 'k' })).map((b) => b.isbn).sort();
  assert.deepEqual(await isbns('fr'), ['9782070619191', '9782070643028', '9789999999991']);
  assert.ok(asked.some((u) => u.includes('langRestrict=fr')) && asked.some((u) => u.includes('language:fre')));
  assert.deepEqual(await isbns('de'), ['9783551551672']);
  assert.equal((await isbns('')).length, 5);

  const { browser } = app({ search: (t, lang) => searchBooks(t, { lang, get }) });
  const a = browser();
  await a('signup', { name: 'simon', secret: secret('a'), invite: 'let-me-in' });
  await a('books', { books: [newBook({ title: 'Harry Potter en anglais', isbn: '9780747532699' }, '2026-01-01')] });
  assert.equal((await a('search?q=harry%20potter&lang=fr')).books.length, 2);
  assert.equal((await a('search?q=harry%20potter&lang=en')).books.length, 1);
  assert.equal((await a('search?q=harry%20potter&lang=xx')).status, 400);
});

test('series', async () => {
  const mk = (title, series, volume) => cleanBook(newBook({ title, series, volume }, '2026-01-01'));
  const list = [mk('Dix', 'Harry Hole', 10), mk('Z', 'Harry Hole', null), mk('Deux', 'harry hole ', '2'), mk('A', 'Harry Hole', null), mk('Entre', 'Harry Hole', '2,5'), mk('Seul', '', null), mk('Autre', 'Émile', 1)];
  assert.deepEqual(inSeries(list, 'HARRY HOLE').map((b) => b.title), ['Deux', 'Entre', 'Dix', 'A', 'Z']);
  assert.equal(seriesNames(list).length, 2);
  assert.equal(seriesNames(list)[0], 'Émile');
  for (const bad of ['abc', -1, 2.33, 1e6]) assert.throws(() => mk('x', 's', bad), /tome/);
  // Books saved before series existed.
  const { series, volume, ...old } = newBook({ title: 'Ancien' }, '2026-01-01');
  assert.deepEqual([cleanBook(old).series, cleanBook(old).volume, seriesNames([old]), inSeries([old], 'x')], ['', null, [], []]);

  const { browser } = app();
  const a = browser();
  await a('signup', { name: 'simon', secret: secret('a'), invite: 'let-me-in' });
  await a('books', { books: [list[0]].map((b) => ({ ...b, rev: 0 })) });
  const [b] = (await a('books')).books;
  assert.deepEqual([b.series, b.volume], ['Harry Hole', 10]);
});

test('a series stands together on its shelf', () => {
  const mk = (title, end, series = '', volume = null) => newBook({ title, series, volume, status: 'read', reads: end.split(' ').map((e) => ({ start: null, end: e, log: [] })) }, '2026-01-01');
  const list = [mk('A', '2026-01-01'), mk('HP2', '2026-02-01', 'Harry Potter', 2), mk('B', '2026-03-01'), mk('HP?', '2026-03-05', 'Harry Potter'), mk('HP1', '2026-04-01 2025-05-01', 'harry potter', 1), mk('C', '2026-05-01'), mk('N', '2026-06-01', 'Harry Hole', 3), mk('HP3', '2025-01-01', 'Harry Potter', 3)];
  const names = (books) => shelves(books, 2026).map((s) => s.items.map((x) => x.book.title).join(' '));
  assert.deepEqual(names(list), ['A HP1 HP2 HP? B C N', 'HP1 HP3']);
  assert.deepEqual(names(list.map((b) => ({ ...b, reads: [] })))[1], 'A B C HP1 HP2 HP3 HP? N');
});

test('spine and title colours', () => {
  for (const k of ['colour', 'ink']) {
    const mk = (value) => cleanBook({ ...newBook({ title: 'x' }, '2026-01-01'), [k]: value })[k];
    assert.deepEqual([mk('#C8102E'), mk(''), mk(undefined)], ['#c8102e', '', '']);
    for (const bad of ['red', '#fff', '#12345g', '#fff;x:']) assert.throws(() => mk(bad), /couleur/i);
  }
});

test('statistics', () => {
  const book = (title, authors, pages, ...reads) => newBook({ title, authors, pages, status: 'read', reads: reads.map(([start, end]) => ({ start, end, log: [] })) }, '2026-01-01');
  const books = [
    book('a', 'Jo Nesbø', 400, ['2026-03-01', '2026-03-10'], [null, '2024-12-31']), // read twice
    book('b', 'Émile Zola, Jo Nesbø', null, ['2026-03-31', '2026-03-31']), // no page count
    book('c', 'emile zola', 300), // no finish date
    { ...book('d', 'Personne', 100, ['2026-04-01', null]), status: 'reading' },
  ];
  const y = readingStats(books, 2026, 2026);
  assert.equal(y.bars.length, 12);
  assert.deepEqual(y.bars[2], { at: 3, books: 2, pages: 400 });
  assert.deepEqual([y.books, y.pages, y.noPages, y.undated, y.days, y.timed], [2, 400, 1, 1, 5.5, 2]); // 10 days and 1 day
  assert.deepEqual(y.authors, [{ name: 'Jo Nesbø', books: 2 }, { name: 'Émile Zola', books: 1 }]);
  const all = readingStats(books, null, 2026);
  assert.deepEqual(all.years, [2026, 2024]);
  assert.deepEqual(all.bars.map((b) => [b.at, b.books, b.pages]), [[2024, 1, 400], [2025, 0, 0], [2026, 2, 400]]);
  assert.deepEqual(all.authors.map((a) => a.books), [2, 2]); // a book read twice counts once, and one without a date counts
  assert.deepEqual(readingStats([], null, 2026), { years: [], bars: [{ at: 2026, books: 0, pages: 0 }], books: 0, again: 0, pages: 0, noPages: 0, undated: 0, days: null, timed: 0, authors: [] });
});

test('streak', () => {
  const log = (...days) => days.map((d) => ({ d, p: 10, of: 100 }));
  const books = [
    newBook({ title: 'a', reads: [{ start: null, end: '2026-03-02', log: log('2026-02-28', '2026-03-01') }] }, '2026-01-01'),
    newBook({ title: 'b', reads: [{ start: null, end: null, log: [...log('2026-03-01', '2026-03-28', '2026-03-29'), { d: '2026-03-30', p: 0, of: 100 }] }] }, '2026-01-01'),
  ];
  assert.deepEqual(readingStreak(books, '2026-03-29'), { current: 2, longest: 3, today: true });
  assert.deepEqual(readingStreak(books, '2026-03-30'), { current: 2, longest: 3, today: false }); // the day isn't over
  assert.deepEqual(readingStreak(books, '2026-03-31'), { current: 0, longest: 3, today: false });
  assert.deepEqual(readingStreak([], '2026-03-31'), { current: 0, longest: 0, today: false });
});

test('reading calendar', () => {
  const mk = (pages, start, end, ...log) => newBook({ title: 'x', pages, reads: [{ start, end, log: log.map(([d, p, of = pages ?? 100]) => ({ d, p, of })) }] }, '2026-01-01');
  const days = (...books) => Object.fromEntries(readingDays(books, '2026-03-31'));
  // The rest counts on the last day, and going back to correct a page isn't reading.
  assert.deepEqual(days(mk(200, '2026-03-01', '2026-03-09', ['2026-03-01', 0], ['2026-03-02', 60], ['2026-03-03', 40], ['2026-03-05', 80])), { '2026-03-02': 60, '2026-03-03': null, '2026-03-05': 20, '2026-03-09': 120 });
  // Percentages from before the page count was known.
  assert.deepEqual(days(mk(300, '2026-03-01', null, ['2026-03-01', 10, 100], ['2026-03-02', 90])), { '2026-03-01': 30, '2026-03-02': 60 });
  assert.deepEqual(days(mk(null, '2026-03-01', null, ['2026-03-01', 10])), { '2026-03-01': null });
  // Without progress only the day is known, unless the book took one day.
  assert.deepEqual(days(mk(200, '2026-03-01', '2026-03-04'), mk(90, '2026-03-07', '2026-03-07'), mk(90, null, '2026-04-02')), { '2026-03-04': null, '2026-03-07': 90 });
  // Two books on the same day add up, also when the pages of one are unknown.
  assert.deepEqual(days(mk(200, null, '2026-03-04'), mk(100, '2026-03-04', null, ['2026-03-04', 30])), { '2026-03-04': 30 });

  const weeks = calendar(new Map([['2026-01-01', 24], ['2026-01-02', 25], ['2026-01-03', 100], ['2026-01-04', null]]), 2026, '2026-06-30');
  assert.deepEqual(weeks[0].map((d) => d && d.level), [null, null, null, 1, 2, 4, null]); // 1 January 2026 is a Thursday
  assert.equal(weeks[0][0], null);
  assert.equal(weeks[0][6].day, '2026-01-04');
  assert.equal(weeks.flat().filter(Boolean).length, 365);
  assert.deepEqual([weeks.flat().filter((d) => d?.later).length, weeks.flat().find((d) => d?.later).day], [184, '2026-07-01']);
});

test('year in review', async () => {
  const mk = (title, pages, rating, ...reads) => newBook({ title, pages, rating, reads: reads.map(([start, end]) => ({ start, end, log: [] })) }, '2026-01-01');
  const books = [mk('a', 100, 5, ['2026-01-01', '2026-01-03'], ['2026-05-01', '2026-05-02']), mk('b', 400, 4, ['2026-02-01', '2026-02-02']), mk('c', null, 5, [null, '2026-08-01']), mk('d', 900, 5, ['2025-12-01', '2025-12-01'])];
  assert.deepEqual(yearReview(books, 2026).map((x) => [x.is, x.book.title, x.value, x.ties]), [
    ['first', 'a', '2026-01-03', undefined], ['last', 'c', '2026-08-01', undefined], ['longest', 'b', 400, undefined],
    ['shortest', 'a', 100, undefined], ['fastest', 'b', 2, undefined], ['best', 'a', 5, 1],
  ]);
  assert.deepEqual(yearReview([mk('c', null, null, [null, '2026-08-01'])], 2026).map((x) => x.is), ['first']);
  assert.deepEqual(yearReview(books, 2024), []);

  // Every book is on a board and none sticks out.
  for (const n of [1, 5, 30, 200]) {
    const { scale, rows } = boards(Array(n).fill(40), 500, 206);
    assert.deepEqual(rows.flat(), [...Array(n).keys()]);
    assert.ok(scale > 0 && rows.every((r) => r.length * 40 * scale <= 500));
  }
  // Each number in the table at the end of a PDF is where that object begins.
  const file = Buffer.from(await (await toPdf({ width: 1, height: 1, toBlob: (done) => done(new Blob([new Uint8Array([255, 216, 200])])) }, 'Année')).arrayBuffer()).toString('latin1');
  const starts = [...file.matchAll(/^(\d{10}) 00000 n $/gm)].map((m) => +m[1]);
  assert.equal(starts.length, 6);
  starts.forEach((at, i) => assert.ok(file.startsWith(`${i + 1} 0 obj`, at)));
  assert.ok(file.startsWith('xref', +file.match(/startxref\n(\d+)/)[1]));
});

test('decorations', () => {
  const log = (...days) => days.map((d) => ({ d, p: 10, of: 100 }));
  const mk = (pages, ...reads) => newBook({ title: 'x', pages, status: 'read', reads: reads.map(([end, ...days]) => ({ start: null, end, log: log(...days) })) }, '2026-01-01');
  const books = [mk(600, ['2026-01-02', '2025-12-30', '2025-12-31', '2026-01-01']), mk(500, ['2026-01-20'], ['2025-05-01']), mk(null, ['2026-02-01']), mk(200)];
  const feats = yearFeats(books, 2026, '2026-03-01');
  assert.deepEqual(feats, [
    { year: 2026, books: 3, pages: 1100, month: 2, streak: 4 }, // the streak began in 2025
    { year: 2025, books: 1, pages: 500, month: 1, streak: 2 },
    { year: null, books: 1, pages: 200, month: 0, streak: 0 }, // no finish date
  ]);
  assert.deepEqual(feats.map((f) => earned(f).map((r) => r.id).join(' ')), ['scarf candle flags', '', '']);
  assert.deepEqual(yearFeats([], 2026, '2026-03-01'), [{ year: 2026, books: 0, pages: 0, month: 0, streak: 0 }]);
  assert.match(decorate(1, ['flags', 'lights', 'stars'], 'winter', { tops: [] }), /garland stars/);
});

test('seasons', () => {
  const on = (...days) => days.map((d) => seasonOf(`2027-${d}`)).join(' ');
  assert.equal(on('01-01', '01-06', '01-07', '02-28', '03-01', '06-01', '09-01', '10-31', '11-01', '12-01', '12-31'), 'christmas christmas winter winter spring summer autumn halloween autumn christmas christmas');
  // A crown was earned, so it stays on when the season has a hat.
  assert.doesNotMatch(decorate(1, ['crown'], 'halloween', { tops: ['black'] }), /#4b2a6b/);
  assert.match(decorate(1, [], 'halloween', { tops: ['black'] }), /#4b2a6b/);
});

test('piles on a shelf', () => {
  const mk = (n, series = '') => ({ book: { title: `t${n}`, series } });
  const lay = (items, thick = 30) => arrange(items, () => thick);
  const many = Array.from({ length: 40 }, (_, i) => mk(i));
  const laid = lay(many);
  assert.deepEqual(laid.flat(), many); // nothing is lost, and the order stays
  assert.ok(laid.some((p) => p.length > 1) && laid.every((p) => p.length <= 4) && laid.at(-1).length === 1);
  assert.ok(lay(many.slice(0, 5)).every((p) => p.length === 1));
  assert.ok(lay(many, 62).every((p) => p.length <= 2)); // thick books
  // A series is in one pile or in none.
  const mixed = many.map((x, i) => mk(i, i % 11 > 5 ? `s${Math.floor(i / 11)}` : i > 20 && i % 11 < 2 ? 'pair' : ''));
  for (let from = 0; from < 20; from++) {
    const some = mixed.slice(from), piles = lay(some);
    assert.deepEqual(piles.flat(), some);
    for (const p of piles.filter((x) => x.length > 1)) {
      const at = some.indexOf(p[0]), key = (i) => some[i]?.book.series.toLowerCase();
      assert.ok(!key(at) || key(at) !== key(at - 1));
      assert.ok(!key(at + p.length) || key(at + p.length) !== key(at + p.length - 1));
    }
  }
});

test('one of each cat', () => {
  for (let n = 1; n <= 8; n++) for (let day = 0; day < 12; day++) {
    const places = placeCats(n, day), used = places.map((p) => [...p.tops, p.beside].filter(Boolean));
    assert.equal(places.length, n);
    assert.deepEqual(used.flat().sort(), ['black', 'cream', 'gray']);
    assert.ok(used[0].length && used.slice(4).every((c) => !c.length)); // near the top of the page
    if (n > 2) assert.ok(used.every((c) => c.length < 2)); // spread out
  }
  assert.deepEqual(placeCats(3, 0, true).map((p) => p.pile?.length), [3, undefined, undefined]);
  // On a narrow screen the cat beside the bookcase is on top instead, never in both places: ui.js shows one of the two.
  assert.deepEqual(decorate(1, [], 'winter', { tops: ['gray'], beside: 'black', spare: true }).match(/class="pet[^"]*" data-pet="\w+"/g), ['class="pet" data-pet="top"', 'class="pet spare" data-pet="top"', 'class="pet" data-pet="beside"']);
});

test('progress made offline', async () => {
  const reading = (pages, start, ...log) => newBook({ title: 'x', pages, status: 'reading', reads: [{ start, end: null, log: log.map(([d, p]) => ({ d, p, of: pages })) }] }, start);
  const at = (day, p, had = null, of = 300) => ({ day, p, of, had });
  const log = (b) => b.reads.at(-1).log.map((e) => `${e.d.slice(8)}:${e.p}`).join(' ');
  const b = reading(300, '2026-03-01', ['2026-03-02', 40]);

  // The page counts for the day it was entered, also behind a later one from another device.
  assert.equal(log(replay(b, at('2026-03-03', 80))), '02:40 03:80');
  const later = reading(300, '2026-03-01', ['2026-03-02', 40], ['2026-03-05', 200]);
  assert.equal(log(replay(later, at('2026-03-04', 80))), '02:40 04:80 05:200');
  assert.equal(readingStreak([replay(b, at('2026-03-03', 80))], '2026-03-04').current, 2);
  // Same day: a correction made here counts, but a page saved elsewhere in the meantime stays if it is further on.
  assert.equal(log(replay(b, at('2026-03-02', 30, 40))), '02:30');
  assert.equal(replay(b, at('2026-03-02', 30, 10)), b);
  assert.equal(log(replay(b, at('2026-03-02', 50, 10))), '02:50');
  // Finished on another device.
  const done = withStatus(b, 'read', '2026-03-06');
  assert.equal(log(replay(done, at('2026-03-04', 90))), '02:40 04:90');
  assert.equal(replay(done, at('2026-03-07', 90)), null);
  assert.equal(replay(done, { day: '2026-03-07', status: 'read' }), done);
  assert.equal(replay(newBook({ title: 'x' }, '2026-03-01'), at('2026-03-04', 90)), null);

  // Doing the steps twice is the same as once.
  const steps = [{ id: b.id, day: '2026-03-02', p: 20, of: 300, had: 40 }, { id: b.id, day: '2026-03-04', p: 300, of: 300, had: null }, { id: b.id, day: '2026-03-04', status: 'read' }, { id: 'gone', day: '2026-03-04', status: 'read' }];
  const once = replayAll(new Map([[b.id, b]]), steps);
  assert.deepEqual(once.lost, [steps[3]]);
  assert.equal(once.books.get(b.id).reads[0].end, '2026-03-04');
  assert.equal(replayAll(once.books, steps).books.get(b.id), once.books.get(b.id));
  assert.equal(b.status, 'reading'); // the version of the server is left alone

  const { browser } = app(), a = browser();
  await a('signup', { name: 'simon', secret: secret('a'), invite: 'let-me-in' });
  assert.equal((await a('books')).name, 'simon');
});

test('reading again', () => {
  const read = (end) => ({ start: null, end, log: [] });
  const b = newBook({ title: 'HP 1', status: 'read', pages: 300, reads: [read('2025-08-01'), read('2024-08-01')] }, '2024-01-01');
  assert.deepEqual([timesRead(b), isAgain(b), whichRead(b, b.reads[0]), whichRead(b, b.reads[1])], [2, false, 2, 1]);

  // Through "À lire", and to the end: the earlier readings stay on their shelves all the time.
  const years = (x) => shelves([x], 2026).filter((s) => s.items.length).map((s) => s.year);
  let c = withStatus(b, 'toread', '2026-07-01');
  assert.deepEqual([timesRead(c), isAgain(c), years(c)], [2, true, [2025, 2024]]);
  c = withProgress(withStatus(c, 'reading', '2026-07-02'), 50, '2026-07-02');
  assert.deepEqual([timesRead(c), isAgain(c), whichRead(c, openRead(c)), years(c)], [2, true, 3, [2025, 2024]]);
  // Giving up leaves no trace, from both categories.
  assert.deepEqual(withoutAgain(c), b);
  assert.deepEqual(withoutAgain(withStatus(b, 'toread', '2026-07-01')), b);
  assert.deepEqual(withoutAgain(b), b);
  c = cleanBook(withStatus(c, 'read', '2026-07-09'));
  assert.deepEqual([timesRead(c), isAgain(c), years(c)], [3, false, [2026, 2025, 2024]]);
  assert.deepEqual([readingStats([c], 2026, 2026).again, readingStats([c], null, 2026).again, readingStats([b], 2024, 2026).again], [1, 2, 0]);

  // A book read at an unknown time stays on the shelf without a year, and keeps counting as one reading.
  let u = withStatus(newBook({ title: 'HP 2', status: 'read' }, '2024-01-01'), 'reading', '2026-07-10');
  assert.deepEqual([timesRead(u), isAgain(u), years(u), openRead(u).start], [1, true, [null], '2026-07-10']);
  u = cleanBook(withStatus(u, 'read', '2026-07-12'));
  assert.deepEqual([timesRead(u), years(u), readingStats([u], null, 2026).undated, readingStats([u], 2026, 2026).again], [2, [2026, null], 1, 1]);

  // Offline: doing the step twice starts it once, also if the reading is over by now.
  const step = { id: b.id, day: '2026-07-02', status: 'reading', again: true, reads: 2 };
  const once = replay(b, step);
  assert.equal(once.reads.length, 3);
  assert.equal(replay(once, step), once);
  const over = withStatus(once, 'read', '2026-07-05');
  assert.equal(replay(over, step), over);
});

test('return dates of borrowed books', async () => {
  const { browser, sql } = app();
  const a = browser(), other = browser();
  await a('signup', { name: 'simon', secret: secret('a'), invite: 'let-me-in' });
  await other('signup', { name: 'other', secret: secret('c'), invite: 'let-me-in' });
  const b = newBook({ title: 'Dune', isbn: '9780140328721', due: '2027-01-14' }, '2026-12-31');
  assert.equal((await a('books', { books: [b] })).status, 200);
  assert.equal((await a('books')).books[0].due, '2027-01-14');
  // The book is shared with the other account, its date isn't.
  const { found } = await other('lookup?isbn=9780140328721');
  assert.equal(found['9780140328721'].title, 'Dune');
  assert.ok(!JSON.stringify([found, sql.prepare('SELECT * FROM catalogue').all()]).includes('2027-01-14'));

  assert.throws(() => cleanBook({ ...b, due: '2027-02-30' }));
  const { due, ...older } = b; // saved before the field existed
  assert.equal(cleanBook(older).due, null);
  // Finishing a book doesn't bring it back.
  const read = withStatus(b, 'read', '2026-12-31'), soon = newBook({ title: 'Emma', due: '2027-01-02' }, '2026-12-31');
  assert.deepEqual(borrowed([read, cleanBook(older), soon]).map((x) => x.title), ['Emma', 'Dune']);
  assert.deepEqual(['2027-01-02', '2026-12-31', '2026-12-29'].map((d) => daysLeft(d, '2026-12-31')), [2, 0, -2]);
});

test('sharing to the app', () => {
  const link = 'https://shop.test/a/2b00848f';
  assert.equal(sharedSearch({ text: 'ISBN: 978-2-07-061275-8.' }), '9782070612758');
  assert.equal(sharedSearch({ text: '2070612759' }), '9782070612758');
  assert.equal(sharedSearch({ title: 'Le Petit Prince', text: `ISBN 9782070612758 ${link}` }), '9782070612758');
  assert.equal(sharedSearch({ url: 'https://shop.test/a/9782070612758' }), '9782070612758');
  assert.equal(sharedSearch({ title: 'Dune', url: 'https://shop.test/a/2070612759' }), 'Dune');
  assert.equal(sharedSearch({ text: '9782070612759' }), '9782070612759'); // a wrong digit: the search says so
  assert.equal(sharedSearch({ text: `Dune ${link}` }), 'Dune');
  assert.equal(sharedSearch({ text: link }), '');
  assert.equal(sharedSearch({}), '');
});

test('versions', async () => {
  assert.deepEqual(CHANGES.map((c) => c.version), CHANGES.map((_, i) => CHANGES.length - i));
  assert.ok(CHANGES.every((c, i) => c.title && c.text && /^\d{4}-\d\d-\d\d$/.test(c.day) && (!i || c.day <= CHANGES[i - 1].day)));
  const a = app().browser();
  await a('signup', { name: 'simon', secret: secret('a'), invite: 'let-me-in' });
  assert.equal((await a('me')).version, VERSION);
});

test('night by the clock', async () => {
  const { readFileSync } = await import('node:fs'), { runInNewContext } = await import('node:vm');
  const run = (theme, time, day = null) => {
    const document = { documentElement: { dataset: {} } }, [h, m] = time.split(':').map(Number);
    runInNewContext(readFileSync(new URL('../public/theme.js', import.meta.url), 'utf8'), {
      document, localStorage: { getItem: (key) => ({ theme, day })[key] }, Date: class { getHours() { return h; } getMinutes() { return m; } },
    });
    return document.documentElement.dataset.theme;
  };
  const at = (day, ...times) => times.map((t) => run(null, t, day)).join(' ');
  assert.equal(at(null, '00:00', '06:59', '07:00', '20:59', '21:00'), 'dark dark light light dark');
  assert.equal(at('08:30-18:15', '08:29', '08:30', '18:14', '18:15'), 'dark light light dark');
  assert.equal(at('10:00-01:00', '00:59', '01:00', '09:59', '10:00', '23:00'), 'light dark dark light light');
  assert.equal(at('07:00-07:00', '03:00', '07:00', '20:00'), 'light light light');
  assert.equal(at('nonsense', '06:59', '07:00'), 'dark light');
  assert.deepEqual(['light', 'dark', 'device'].map((t) => run(t, '23:00')), ['light', 'dark', undefined]);
});

const libraryPage = (...rows) => `<html class="wo-classic" lang="fr"><title>R&#233;sultat de recherche pour &quot;9782070360024&quot;</title>${rows.map(([status, title = 'L&#39;&#233;tranger'], i) => `<tr id="wo-row_${i}" class="active-row">
  <td rowspan="2"><a href="/NetBiblio/search/fullview?fvIndex=1"><img class="wo-cover" src="x" title="" /></a></td><td>Camus, Albert<br /><a href="/NetBiblio/search/fullview?a=1&fvIndex=1" rel="nofollow">${title}</a></td><td>2013</td><td>Livre<br />Adultes</td><td><img class="wo-disposability-icon" src="x.png" title="${status}" alt="${status}" /></td>
</tr><tr id="wo-row_${i}_detail"><td></td></tr>`).join('')}</html>`;

test('reading the library’s answer', async () => {
  const isbn = '9782070360024';
  assert.deepEqual(parseLibrary(libraryPage(['emprunt&#233;']), isbn), { status: 'emprunté', facts: { isbn, title: "L'étranger", authors: 'Albert Camus', published: '2013' } });
  assert.deepEqual(parseLibrary(libraryPage(['emprunté'], ['disponible']), isbn), { status: 'disponible', facts: null });
  assert.deepEqual(parseLibrary(libraryPage(), isbn), { status: '', facts: null });
  assert.throws(() => parseLibrary('<html>Maintenance</html>', isbn));
  await assert.rejects(askLibrary(isbn, { get: async () => new Response('', { status: 403 }) }), /403/);
});

test('nightly check of the library', async () => {
  const { browser, db, sql } = app();
  const a = browser(), b = browser();
  await a('signup', { name: 'simon', secret: secret('a'), invite: 'let-me-in' });
  await b('signup', { name: 'other', secret: secret('b'), invite: 'let-me-in' });
  const isbns = Array.from({ length: 6 }, (_, i) => { for (let d = 0; d < 10; d++) if (parseIsbn(`97820000000${i}${d}`)) return `97820000000${i}${d}`; });
  const mk = (isbn, f) => newBook({ title: 't', isbn, ...f }, '2026-01-01');
  await a('books', { books: [...isbns.slice(0, 5).map((i) => mk(i)), mk(isbns[5], { status: 'read' }), mk('')] });
  await b('books', { books: [mk(isbns[0])] });
  const asked = [];
  const env = { db, pause: 0, now: new Date('2026-12-31T01:05:00Z'), ask: async (isbn) => (asked.push(isbn), { status: ['disponible', 'emprunté'][isbns.indexOf(isbn)] ?? '', facts: null }) };
  console.error = () => {};
  assert.equal(await checkLibrary({ ...env, ask: async () => { throw new Error('down'); } }), 0);
  assert.deepEqual([await checkLibrary(env), await checkLibrary(env), await checkLibrary(env)], [4, 1, 0]);
  assert.deepEqual(asked.toSorted(), isbns.slice(0, 5)); // each once, and not the read one
  const checked = '2026-12-31T01:05:00.000Z';
  assert.deepEqual((await a('library')).found, { [isbns[0]]: { status: 'disponible', free: true, checked }, [isbns[1]]: { status: 'emprunté', free: false, checked } });
  assert.deepEqual(Object.keys((await b('library')).found), [isbns[0]]);
  assert.equal((await browser()('library')).status, 401);
  assert.deepEqual(sql.prepare('PRAGMA table_info(library)').all().map((c) => c.name), ['isbn', 'status', 'checked']);
  assert.equal(await checkLibrary({ ...env, now: new Date('2027-01-01T01:05:00Z') }), 4);
});
