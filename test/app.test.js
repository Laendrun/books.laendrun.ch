import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { handleApi } from '../src/api.js';
import { lookup } from '../src/lookup.js';
import { wrap } from '../src/wrap.js';
import { cleanBook, fromStoryGraph, newBook, openRead, parseIsbn, progress, shelves, splitKnown, withProgress, withStatus } from '../public/books.js';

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
  return { browser, sql };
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
  await assert.rejects(lookup(both, { get: async () => new Response('', { status: 503 }) }), /ne répond pas/);
});
