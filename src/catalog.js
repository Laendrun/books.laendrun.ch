// The shared table with what is known about each ISBN, and the nightly job that completes the books.
import { FACTS, SHARED, cleanBook, fillMissing, fold, isPlaceholder } from '../public/books.js';

const BATCH = 10; // ISBNs looked up in one run, because a free Worker gets 10 ms of computing time
export const MOST_KNOWN = 60; // books from the table in one search
const AGAIN_AFTER = 7; // days before searching again for a book that is still incomplete

export async function known(db, isbns) {
  const { results } = await db.prepare('SELECT * FROM catalogue WHERE isbn IN (SELECT value FROM json_each(?))').bind(JSON.stringify(isbns)).all();
  return Object.fromEntries(results.map((r) => [r.isbn, r]));
}

// SQLite's lower() only knows the letters a to z, so accents are taken off one letter at a time. This is
// done in steps, because one very deep expression could go over a limit of D1.
const LETTERS = [...'àáâãäåçèéêëìíîïñòóôõöøùúûüýÿčřšžńśłÀÁÂÄÅÇÈÉÊËÎÏÑÓÔÖØÚÜČŘŠŽŚŁœæŒÆ'];
const STEP = 10;
let folded = "SELECT *, title || ' ' || authors || ' ' || series AS words FROM catalogue WHERE title <> ''";
for (let i = 0; i < LETTERS.length; i += STEP) {
  const words = LETTERS.slice(i, i + STEP).reduce((sql, l) => `replace(${sql}, '${l}', '${fold(l)}')`, 'words');
  folded = `SELECT isbn, ${SHARED.join(', ')}, ${words} AS words FROM (${folded})`;
}

// Books in the table with all these words in their title, author or series.
export async function findKnown(db, text) {
  const wanted = fold(text).split(' ').filter(Boolean).slice(0, 8);
  if (!wanted.length) return [];
  const { results } = await db.prepare(
    `SELECT isbn, ${SHARED.join(', ')} FROM (${folded}) c
     WHERE NOT EXISTS (SELECT 1 FROM json_each(?) w WHERE instr(lower(c.words), w.value) = 0) LIMIT ${MOST_KNOWN}`,
  ).bind(JSON.stringify(wanted)).all();
  return results;
}

// Adds facts: [{ isbn, title, authors, pages, published, cover, series, volume, manual }]. They fill gaps, and only the
// fields in `manual` (typed by a person) replace what is there. A volume belongs to its series, so both change together.
export async function learn(db, facts, checked = null) {
  if (!facts.length) return;
  const rows = await known(db, facts.map((f) => f.isbn));
  const changed = new Set();
  for (const f of facts) {
    const row = (rows[f.isbn] ??= { isbn: f.isbn, title: '', authors: '', pages: null, published: '', cover: '', series: '', volume: null, checked: null });
    for (const k of FACTS) {
      if (!f[k] || (k === 'title' && isPlaceholder(f[k])) || f[k] === row[k] || (row[k] && !f.manual?.includes(k))) continue;
      row[k] = f[k];
      changed.add(row);
    }
    if (f.series && (!row.series || f.manual?.includes('series'))) {
      const volume = f.volume ?? (fold(f.series) === fold(row.series) ? row.volume : null);
      if (f.series !== row.series || volume !== row.volume) Object.assign(row, { series: f.series, volume }), changed.add(row);
    }
    if (checked) (row.checked = checked), changed.add(row);
  }
  if (!changed.size) return;
  await db.prepare(
    `INSERT INTO catalogue (isbn, ${SHARED.join(', ')}, checked)
     SELECT ${['isbn', ...SHARED, 'checked'].map((k) => `json_extract(value, '$.${k}')`).join(', ')} FROM json_each(?) WHERE true
     ON CONFLICT (isbn) DO UPDATE SET ${[...SHARED, 'checked'].map((k) => `${k} = excluded.${k}`).join(', ')}`,
  ).bind(JSON.stringify([...changed])).run();
}

// Shares the facts that a save added or changed. `before` maps ids to the books as they were.
export const share = (db, books, before) =>
  learn(db, books.filter((b) => b.isbn).flatMap((b) => {
    const old = before[b.id];
    const news = FACTS.filter((k) => b[k] && (old?.isbn !== b.isbn || old[k] !== b[k]));
    const facts = Object.fromEntries(news.map((k) => [k, b[k]]));
    let manual = b.manual;
    if (b.series && (old?.isbn !== b.isbn || old.series !== b.series || old.volume !== b.volume)) {
      Object.assign(facts, { series: b.series, volume: b.volume });
      // The series of a book that was already here can only change by hand. One that comes with a new book, such as from a file, may be old.
      if (old?.isbn === b.isbn) manual = [...manual, 'series'];
    }
    return Object.keys(facts).length ? [{ isbn: b.isbn, manual, ...facts }] : [];
  }));

// SQL: is this field of a book empty, and not emptied by hand?
const empty = {
  title: "json_extract(b.data, '$.title') GLOB 'ISBN 97[89]*'",
  authors: "json_extract(b.data, '$.authors') = ''",
  pages: "json_extract(b.data, '$.pages') IS NULL",
  published: "json_extract(b.data, '$.published') = ''",
  cover: "json_extract(b.data, '$.cover') = ''",
};
const missing = (k) => `(${empty[k]} AND instr(coalesce(json_extract(b.data, '$.manual'), ''), '"${k}"') = 0)`;
const FROM = "FROM books b LEFT JOIN catalogue c ON c.isbn = json_extract(b.data, '$.isbn') WHERE json_extract(b.data, '$.isbn') <> ''";

// One run of the nightly job. Nothing that a book already says is changed; only gaps are filled.
export async function complete({ db, lookup, lookupBnf, now = new Date() }) {
  const before = new Date(now - AGAIN_AFTER * 86400000).toISOString();
  const { results } = await db.prepare(
    `SELECT DISTINCT json_extract(b.data, '$.isbn') AS isbn ${FROM} AND (c.checked IS NULL OR c.checked < ?) AND (${FACTS.map(missing).join(' OR ')}) LIMIT ${BATCH}`,
  ).bind(before).all();
  const isbns = results.map((r) => r.isbn);
  let searched = 0;
  if (isbns.length) {
    const [quick, bnf] = await Promise.allSettled([lookup(isbns), lookupBnf(isbns)]);
    for (const r of [quick, bnf]) if (r.status === 'rejected') console.error(r.reason);
    await learn(db, [quick, bnf].flatMap((r) => (r.status === 'fulfilled' ? Object.values(r.value) : [])));
    // If the BnF didn't answer, the same books are tried again on the next run.
    if (bnf.status === 'fulfilled') {
      await learn(db, isbns.map((isbn) => ({ isbn })), now.toISOString());
      searched = isbns.length;
    }
  }

  // Passes on everything the table knows, including what other people entered.
  const { results: rows } = await db.prepare(
    `SELECT b.user_id, b.id, b.rev, b.data, c.* ${FROM} AND (${FACTS.map((k) => `(${missing(k)} AND ${k === 'pages' ? 'c.pages IS NOT NULL' : `c.${k} <> ''`})`).join(' OR ')}) LIMIT 100`,
  ).all();
  const updates = rows.flatMap((r) => {
    try {
      const book = fillMissing(JSON.parse(r.data), r);
      return book ? [{ user: r.user_id, id: r.id, rev: r.rev, data: JSON.stringify(cleanBook(book)) }] : [];
    } catch (err) {
      console.error(r.id, err.message);
      return [];
    }
  });
  if (updates.length) {
    await db.prepare(
      `UPDATE books SET rev = books.rev + 1, data = json_extract(j.value, '$.data'), updated = ?1 FROM json_each(?2) AS j
       WHERE books.user_id = json_extract(j.value, '$.user') AND books.id = json_extract(j.value, '$.id') AND books.rev = json_extract(j.value, '$.rev')`,
    ).bind(now.toISOString(), JSON.stringify(updates)).run();
  }
  return { searched, completed: updates.length };
}
