// Rules about books, shared by the page and the server. Nothing here touches the network or the page.

export const STATUSES = { toread: 'À lire', reading: 'En cours', read: 'Lu' };

// Returns a 13-digit ISBN, or '' if the text isn't a valid ISBN.
export function parseIsbn(text) {
  const s = String(text ?? '').replace(/[\s-]/g, '').toUpperCase();
  const check13 = (d) => (10 - ([...d.slice(0, 12)].reduce((t, c, i) => t + c * (i % 2 ? 3 : 1), 0) % 10)) % 10;
  if (/^97[89]\d{10}$/.test(s)) return check13(s) === +s[12] ? s : '';
  if (/^\d{9}[\dX]$/.test(s)) {
    const sum = [...s].reduce((t, c, i) => t + (c === 'X' ? 10 : +c) * (10 - i), 0);
    return sum % 11 ? '' : `978${s.slice(0, 9)}${check13(`978${s.slice(0, 9)}`)}`;
  }
  return '';
}

const withoutLinks = (text) => text.replace(/https?:\/\/\S+/gi, ' ').replace(/\s+/g, ' ').trim();

// What to put in the search box for something shared to the app: its ISBN, or else its words without the links.
// Apps put a link in `url` or in `text`.
export function sharedSearch({ title, text, url }) {
  const all = [text, url, title].filter(Boolean).join(' ');
  // Long numbers in links are often something else, so only the longer kind of ISBN counts there.
  const isbn = [...(all.match(/(?<!\d)97[89](?:[ -]?\d){10}(?!\d)/g) ?? []), ...(withoutLinks(all).match(/(?<![\dA-Z-])\d(?:[ -]?\d){8}[ -]?[\dX](?![\dA-Z-])/gi) ?? [])].map(parseIsbn).find(Boolean);
  if (isbn) return isbn;
  return (withoutLinks(text ?? '') || withoutLinks(title ?? '')).slice(0, 150);
}

export function isDate(s) {
  if (!/^\d{4}-\d\d-\d\d$/.test(s ?? '')) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(+d) && d.toISOString().slice(0, 10) === s;
}

// What a catalogue can say about a book. `manual` on a book lists the ones its owner typed or emptied.
export const FACTS = ['title', 'authors', 'pages', 'published', 'cover'];
// What all accounts share about an ISBN. No catalogue is asked for the series, so only people fill it in.
export const SHARED = [...FACTS, 'series', 'volume'];

// A book added with its ISBN alone gets this title until a catalogue knows better.
export const placeholder = (isbn) => `ISBN ${isbn}`;
export const isPlaceholder = (title) => /^ISBN 97[89]\d{10}$/.test(title);

// Fills the gaps of a book from `facts`. Returns the new book, or null if there was nothing to fill.
export function fillMissing(book, facts) {
  const b = { ...book };
  let filled = false;
  for (const k of FACTS) {
    const gap = k === 'title' ? isPlaceholder(b.title) : !b[k];
    if (!gap || !facts[k] || b.manual?.includes(k)) continue;
    b[k] = typeof facts[k] === 'string' ? facts[k].slice(0, { title: 300, authors: 300, published: 40, cover: 500 }[k]) : facts[k];
    filled = true;
  }
  return filled ? b : null;
}

const fail = (message) => {
  throw Object.assign(new Error(message), { status: 400 });
};

function text(value, label, max, required) {
  const s = typeof value === 'string' ? value.trim() : '';
  if (required && !s) fail(`Champ obligatoire : ${label}.`);
  if (s.length > max) fail(`Texte trop long : ${label}.`);
  return s;
}

const day = (value, label) => (value == null || value === '' ? null : isDate(value) ? value : fail(`Date invalide : ${label}.`));

// Checks a book and returns it with only the known fields. Throws if something is wrong.
export function cleanBook(b) {
  if (!b || typeof b !== 'object') fail('Ce n’est pas un livre.');
  if (!/^[\w-]{8,40}$/.test(b.id ?? '')) fail('Le livre n’a pas d’identifiant valide.');
  if (!Object.hasOwn(STATUSES, b.status)) fail('Catégorie inconnue.');
  const pages = b.pages == null || b.pages === '' ? null : Number(b.pages);
  if (pages !== null && !(Number.isInteger(pages) && pages > 0 && pages <= 20000)) fail('Le nombre de pages doit être un nombre entier, 20 000 au maximum.');
  const rating = b.rating == null || b.rating === '' ? null : Number(b.rating);
  if (rating !== null && !(rating > 0 && rating <= 5 && Number.isInteger(rating * 4))) fail('La note doit être comprise entre 0,25 et 5.');
  const volume = b.volume == null || b.volume === '' ? null : Number(String(b.volume).replace(',', '.'));
  if (volume !== null && !(volume >= 0 && volume <= 9999 && Number.isInteger(volume * 4))) fail('Le tome doit être un nombre, comme 3 ou 2,5.');
  if (b.isbn && !parseIsbn(b.isbn)) fail('Cet ISBN n’est pas valide.');
  const [colour, ink] = [b.colour, b.ink].map((c) => {
    const s = text(c, 'couleur', 7).toLowerCase();
    return !s || /^#[\da-f]{6}$/.test(s) ? s : fail('Cette couleur n’est pas valide.');
  });
  const cover = text(b.cover, 'couverture', 500);
  if (cover && !/^https:\/\/[^\s"'<>\\]+$/.test(cover)) fail('La couverture doit être une adresse https://.');
  if (!Array.isArray(b.reads ?? []) || b.reads?.length > 100) fail('Trop de lectures pour ce livre.');
  const reads = (b.reads ?? []).map((r) => {
    const start = day(r?.start, 'début de lecture');
    const end = day(r?.end, 'fin de lecture');
    if (start && end && end < start) fail('La date de fin est avant la date de début.');
    if (!Array.isArray(r?.log ?? []) || r?.log?.length > 2000) fail('Trop d’étapes de lecture.');
    const log = (r?.log ?? []).map((e) => {
      if (!isDate(e?.d) || !Number.isInteger(e.p) || !Number.isInteger(e.of) || e.of < 1 || e.of > 20000 || e.p < 0 || e.p > e.of) fail('La progression doit être entre 0 et la dernière page.');
      return { d: e.d, p: e.p, of: e.of };
    });
    return { start, end, log };
  });
  return {
    id: b.id,
    title: text(b.title, 'titre', 300, true),
    authors: text(b.authors, 'auteur', 300),
    isbn: parseIsbn(b.isbn),
    pages,
    published: text(b.published, 'parution', 40),
    cover,
    manual: FACTS.filter((k) => Array.isArray(b.manual) && b.manual.includes(k)),
    series: text(b.series, 'série', 200),
    volume,
    colour, // of the spine
    ink, // of the title on it
    status: b.status,
    rating,
    notes: text(b.notes, 'notes', 10000),
    added: day(b.added, 'date d’ajout'),
    due: day(b.due, 'date de retour'), // when to bring it back to the library, for a borrowed book
    reads,
  };
}

export const newBook = (fields, today) => ({
  id: crypto.randomUUID(), rev: 0, title: '', authors: '', isbn: '', pages: null, published: '', cover: '', manual: [], series: '', volume: null, colour: '', ink: '',
  status: 'toread', rating: null, notes: '', added: today, due: null, reads: [], ...fields,
});

// The reading in progress, if there is one.
export const openRead = (b) => (b.status === 'reading' ? b.reads.findLast((r) => !r.end) ?? null : null);

// The readings that are over. One without a finish date is from a book that was read at an unknown time.
export function finished(b) {
  const open = openRead(b);
  return b.reads.filter((r) => r !== open);
}
// The borrowed books, the first to bring back first. Being read doesn't bring a book back, so all categories count.
export const borrowed = (books) => books.filter((b) => b.due).sort((a, b) => a.due.localeCompare(b.due) || a.title.localeCompare(b.title, 'fr'));
// Days left before a borrowed book has to be back: 0 on the last day, and less when it is late.
export const daysLeft = (due, today) => Math.round((Date.parse(due) - Date.parse(today)) / 86400000);

// How often a book was read to the end. A read book without any reading was still read once.
export const timesRead = (b) => finished(b).length || (b.status === 'read' ? 1 : 0);
// Whether a book that was read before is being read again, or waits to be.
export const isAgain = (b) => b.status !== 'read' && timesRead(b) > 0;
// 1 for the first reading of a book, 2 for the second, and so on. The one in progress comes last.
export function whichRead(b, read) {
  const list = finished(b).sort((x, y) => (x.end ?? '').localeCompare(y.end ?? ''));
  return list.includes(read) ? list.indexOf(read) + 1 : list.length + 1;
}
const readUndated = (b) => finished(b).some((r) => !r.end) || (b.status === 'read' && !b.reads.length);

export function progress(b) {
  const e = openRead(b)?.log.at(-1);
  return e ? { p: e.p, of: e.of, percent: Math.floor((e.p / e.of) * 100) } : { p: 0, of: b.pages ?? 100, percent: 0 };
}

// Moves a book to another category and keeps its dates right. Returns a new book.
export function withStatus(book, status, today) {
  const b = structuredClone(book);
  if (b.status === status) return b;
  const open = openRead(b);
  // Without this, a book read at an unknown time would look like one that was never read.
  if (b.status === 'read' && !b.reads.length) b.reads.push({ start: null, end: null, log: [] });
  if (status === 'read') {
    if (open) Object.assign(open, { end: open.start > today ? open.start : today });
    else b.reads.push({ start: null, end: today, log: [] });
  } else {
    if (open) b.reads = b.reads.filter((r) => r !== open);
    if (status === 'reading') b.reads.push({ start: today, end: null, log: [] });
  }
  b.status = status;
  return b;
}

// Gives up reading a book again: it goes back to the read ones, and only the readings that are over stay.
export function withoutAgain(book) {
  const b = structuredClone(book);
  if (!isAgain(b)) return b;
  return { ...b, reads: finished(b), status: 'read' };
}

// Records the page (or the percentage, if the book has no page count). One entry a day is kept.
export function withProgress(book, p, today, of = book.pages ?? 100) {
  const b = structuredClone(book);
  let open = openRead(b);
  if (!open) b.reads.push((open = { start: today, end: null, log: [] }));
  open.log = [...open.log.filter((e) => e.d !== today), { d: today, p: Math.max(0, Math.min(of, Math.round(p))), of }].sort((x, y) => (x.d < y.d ? -1 : 1));
  return b;
}

// Progress is written down as small steps, so that one made offline can be repeated later on whatever the server has by then:
// { id, day, p, of, had } for a page, where `had` is the page the server had for that day, and
// { id, day, status } for a book that was started or finished, with { again: true, reads } if it was read before, where
// `reads` is how many readings it had. `n` identifies the step.
const ORDER = Object.keys(STATUSES);
export const isForward = (from, to) => ORDER.indexOf(to) > ORDER.indexOf(from);

// Returns the book with the step done, the same book if there is nothing left to do, or null if it no longer fits.
// Doing a step twice changes nothing more, because the answer to the first time can get lost.
export function replay(book, step) {
  const { day, p, of } = step;
  // Started again: done already if there is one more reading, from that day. It can be over by now.
  if (step.again) return book.status === 'reading' || (book.reads.length > step.reads && book.reads.some((r) => r.start === day)) ? book : withStatus(book, 'reading', day);
  if (step.status) return isForward(book.status, step.status) ? withStatus(book, step.status, day) : book;
  // A book finished on another device in the meantime still gets the page, so that the day counts for the streak.
  const at = book.status === 'reading' ? book.reads.indexOf(openRead(book)) : book.reads.findLastIndex((r) => r.end >= day && !(r.start > day));
  if (book.status !== 'reading' && (book.status !== 'read' || at < 0)) return null;
  const e = book.reads[at]?.log.find((x) => x.d === day);
  // Another device saved a page for the same day: the one further in the book stays.
  if (e && e.p !== step.had && e.p / e.of >= p / of) return book;
  if (book.status === 'reading') return withProgress(book, p, day, of);
  const b = structuredClone(book), read = b.reads[at];
  read.log = [...read.log.filter((x) => x.d !== day), { d: day, p, of }].sort((x, y) => (x.d < y.d ? -1 : 1));
  return b;
}

// Does all steps on a Map of books. Returns the new Map, and the steps that no longer fit.
export function replayAll(saved, steps) {
  const books = new Map(saved), lost = [];
  for (const s of steps) {
    const b = books.get(s.id), next = b && replay(b, s);
    if (next) books.set(s.id, next);
    else lost.push(s);
  }
  return { books, lost };
}

// [{ year, items: [{ book, read }] }], newest year first. A book read twice stands on both shelves.
// Books with no finish date come last, under year null. The books of a series stand together, by number,
// where the first of them would stand.
export function shelves(books, thisYear) {
  const years = new Map([[thisYear, []]]);
  const undated = [];
  for (const book of books) {
    const done = book.reads.filter((r) => r.end);
    for (const read of done) {
      const y = +read.end.slice(0, 4);
      if (!years.has(y)) years.set(y, []);
      years.get(y).push({ book, read });
    }
    if (readUndated(book)) undated.push({ book, read: null });
  }
  const list = [...years].sort((a, b) => b[0] - a[0]).map(([year, items]) => ({
    year, items: together(items.sort((a, b) => a.read.end.localeCompare(b.read.end) || a.book.title.localeCompare(b.book.title, 'fr'))),
  }));
  if (undated.length) list.push({ year: null, items: together(undated.sort((a, b) => a.book.title.localeCompare(b.book.title, 'fr'))) });
  return list;
}

function together(items) {
  const groups = new Map();
  for (const x of items) {
    const key = x.book.series ? sameSeries(x.book.series) : x; // a book without a series is a group of its own
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(x);
  }
  // Without a number, or with the same one, the order stays as it was.
  return [...groups.values()].flatMap((g) => g.sort((a, b) => (a.book.volume ?? Infinity) - (b.book.volume ?? Infinity) || 0));
}

// Splits the books of a shelf into standing ones and small piles: [[x], [x], [x, y, z], ...]. The order stays the same,
// from top to bottom in a pile, and a series is never partly in one. `thickness` tells how thick a book is, in pixels.
export function arrange(items, thickness) {
  const out = [], series = (x) => x && x.book.series && sameSeries(x.book.series);
  const cuts = (i) => series(items[i]) && series(items[i]) === series(items[i - 1]); // a pile can't begin or end here
  let standing = 0;
  for (let i = 0; i < items.length;) {
    let n = 0, high = 0;
    // The title decides how many books stand before a pile, so that shelves differ but stay the same every day.
    if (standing >= 5 + (items[i].book.title.length % 4) && !cuts(i)) {
      let sum = 0;
      for (let k = 1; k <= 4 && i + k < items.length; k++) { // the last book always stands
        sum += thickness(items[i + k - 1].book);
        if (sum > 150) break;
        if (!cuts(i + k)) (n = k), (high = sum);
      }
    }
    if (n < 3 && (n < 2 || high < 80)) n = 1; // too small for a pile
    out.push(items.slice(i, i + n));
    standing = n > 1 ? 0 : standing + 1;
    i += n;
  }
  return out;
}

const sameSeries = (name) => name.trim().toLowerCase();

// The books of a series in reading order. Books without a number come last.
export const inSeries = (books, name) => books.filter((b) => b.series && sameSeries(b.series) === sameSeries(name))
  .sort((a, b) => (a.volume ?? Infinity) - (b.volume ?? Infinity) || a.title.localeCompare(b.title, 'fr')); // two books without a number give NaN, so their titles decide

// The names of all series, once each, in alphabetical order.
export const seriesNames = (books) => [...new Map(books.filter((b) => b.series).map((b) => [sameSeries(b.series), b.series])).values()].sort((a, b) => a.localeCompare(b, 'fr'));

// Days in a row with reading: a day counts if progress was saved on it, or a book finished.
// The current streak lasts until a whole day has passed without reading, so yesterday is enough.
export function readingStreak(books, today) {
  const now = Date.parse(today) / 86400000, runs = readingRuns(books, today), last = runs.at(-1);
  return { current: now - last?.day <= 1 ? last.run : 0, longest: Math.max(0, ...runs.map((r) => r.run)), today: last?.day === now };
}

// Each day with reading up to today, and how many days in a row that makes: [{ day, run }]. Days are counted from 1970.
function readingRuns(books, today) {
  const days = [...readingDays(books, today).keys()].map((d) => Date.parse(d) / 86400000);
  let run = 0;
  return days.map((day, i) => ({ day, run: (run = day - 1 === days[i - 1] ? run + 1 : 1) }));
}

// Map of each day with reading up to today, in order → the pages read on it, or null if nobody can tell.
// Pages count on the day they were saved. The pages after the last saved one count on the day the book was finished.
// A book without any saved page only says on which day it was finished, unless it was started that same day.
export function readingDays(books, today) {
  const days = new Map();
  const add = (day, pages) => {
    if (day <= today) days.set(day, days.get(day) == null && pages == null ? null : (days.get(day) ?? 0) + (pages ?? 0));
  };
  for (const { pages, reads } of books) {
    for (const { start, end, log } of reads) {
      let far = 0; // the furthest point so far, from 0 to 1: going back to correct a page isn't reading
      for (const e of log.filter((x) => x.p > 0)) {
        const at = e.p / e.of, more = Math.max(0, at - far);
        add(e.d, pages && more ? more * pages : null);
        far = Math.max(far, at);
      }
      if (end) add(end, pages && far < 1 && (far || start === end) ? (1 - far) * pages : null);
    }
  }
  return new Map([...days].sort(([a], [b]) => (a < b ? -1 : 1)).map(([day, n]) => [day, n && Math.max(1, Math.round(n))]));
}

// The squares of the reading calendar for one year, by week from Monday to Sunday: [[null, { day, level, pages }, ...], ...].
// Level 0 is a day without reading, null one whose pages are unknown, and `later` marks the days still to come.
export const LEVELS = [1, 25, 50, 100]; // pages from which a day gets the next colour
export function calendar(days, year, today) {
  const weeks = [];
  for (let t = Date.UTC(year, 0, 1); t < Date.UTC(year + 1, 0, 1); t += 86400000) {
    const day = new Date(t).toISOString().slice(0, 10), at = (new Date(t).getUTCDay() + 6) % 7;
    if (!at || !weeks.length) weeks.push(Array(7).fill(null));
    const pages = days.get(day);
    weeks.at(-1)[at] = { day, pages, level: pages === null ? null : LEVELS.filter((n) => pages >= n).length, ...(day > today && { later: true }) };
  }
  return weeks;
}

// What the page about one year tells: [{ is, book, value }] with the books that stand out, where the value is
// a day, a number of pages or days, or a rating. `ties` is how many other books have the best rating too.
export function yearReview(books, year) {
  const items = books.flatMap((book) => book.reads.filter((r) => r.end?.startsWith(`${year}-`)).map((read) => ({ book, read })))
    .sort((a, b) => a.read.end.localeCompare(b.read.end));
  if (!items.length) return [];
  const days = ({ read }) => (Date.parse(read.end) - Date.parse(read.start)) / 86400000 + 1;
  const best = (list, value) => list.reduce((a, b) => (value(b) > value(a) ? b : a)); // the first one, if several are equal
  const paged = items.filter((x) => x.book.pages), timed = items.filter((x) => x.read.start), rated = items.filter((x) => x.book.rating);
  const out = [{ is: 'first', book: items[0].book, value: items[0].read.end }];
  if (items.length > 1) out.push({ is: 'last', book: items.at(-1).book, value: items.at(-1).read.end });
  if (paged.length) {
    const long = best(paged, (x) => x.book.pages).book, short = best(paged, (x) => -x.book.pages).book;
    out.push({ is: 'longest', book: long, value: long.pages });
    if (short.pages < long.pages) out.push({ is: 'shortest', book: short, value: short.pages });
  }
  if (timed.length) {
    const fast = best(timed, (x) => -days(x) + (x.book.pages ?? 0) / 1e5); // among equals, the longest book
    out.push({ is: 'fastest', book: fast.book, value: days(fast) });
  }
  if (rated.length) {
    const { book } = best(rated, (x) => x.book.rating);
    out.push({ is: 'best', book, value: book.rating, ties: new Set(rated.filter((x) => x.book.rating === book.rating).map((x) => x.book)).size - 1 });
  }
  return out;
}

// What earns decorations, for each shelf of shelves(): its books, its pages, the most books finished in one month,
// and the longest streak. A streak that began the year before counts in full in the new year.
export function yearFeats(books, thisYear, today) {
  const runs = readingRuns(books, today).map((r) => ({ ...r, year: new Date(r.day * 86400000).getUTCFullYear() }));
  return shelves(books, thisYear).map(({ year, items }) => {
    const months = {};
    for (const { read } of items) if (read) months[read.end.slice(0, 7)] = (months[read.end.slice(0, 7)] ?? 0) + 1;
    return {
      year, books: items.length, pages: items.reduce((n, x) => n + (x.book.pages ?? 0), 0),
      month: Math.max(0, ...Object.values(months)), streak: Math.max(0, ...runs.filter((r) => r.year === year).map((r) => r.run)),
    };
  });
}

// What the statistics page shows for one year, or for all years if `year` is null.
// A book counts on the day it was finished, with all its pages, as on the shelves. Read twice, it counts twice.
export function readingStats(books, year, thisYear) {
  const done = books.flatMap((book) => book.reads.filter((r) => r.end).map((read) => ({ book, read })));
  const yearOf = (x) => +x.read.end.slice(0, 4);
  const years = [...new Set(done.map(yearOf))].sort((a, b) => b - a);
  const items = year ? done.filter((x) => yearOf(x) === year) : done;
  // One bar for each month of the year, or for each year from the first one to now. Empty ones stay visible.
  const first = Math.min(thisYear, ...years), last = Math.max(thisYear, ...years);
  const bars = Array.from({ length: year ? 12 : last - first + 1 }, (_, i) => ({ at: year ? i + 1 : first + i, books: 0, pages: 0 }));
  for (const x of items) {
    const bar = bars[year ? +x.read.end.slice(5, 7) - 1 : yearOf(x) - first];
    bar.books++;
    bar.pages += x.book.pages ?? 0;
  }
  // The first and the last day both count, so a book read in one day took 1 day.
  const times = items.filter((x) => x.read.start).map((x) => (Date.parse(x.read.end) - Date.parse(x.read.start)) / 86400000 + 1);
  const undated = books.filter(readUndated);
  // Here a book counts once, however often it was read.
  const authors = new Map();
  for (const b of new Set([...items.map((x) => x.book), ...(year ? [] : undated)])) {
    const names = new Map(b.authors.split(/[,;]/).map((n) => n.trim()).filter(Boolean).map((n) => [n.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase(), n]));
    for (const [key, name] of names) authors.set(key, { name: authors.get(key)?.name ?? name, books: (authors.get(key)?.books ?? 0) + 1 });
  }
  return {
    years, bars, books: items.length, again: items.filter((x) => whichRead(x.book, x.read) > 1).length, pages: bars.reduce((n, b) => n + b.pages, 0),
    noPages: new Set(items.filter((x) => !x.book.pages).map((x) => x.book)).size, undated: undated.length,
    days: times.length ? times.reduce((a, b) => a + b, 0) / times.length : null, timed: times.length,
    authors: [...authors.values()].sort((a, b) => b.books - a.books || a.name.localeCompare(b.name, 'fr')),
  };
}

export function parseCsv(input) {
  const s = input.replace(/^\ufeff/, '');
  const rows = [];
  let row = [], cell = '', quoted = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quoted) {
      if (c !== '"') cell += c;
      else if (s[i + 1] === '"') cell += s[++i];
      else quoted = false;
    } else if (c === '"') quoted = true;
    else if (c === ',') row.push(cell), (cell = '');
    else if (c === '\n') row.push(cell), rows.push(row), (row = []), (cell = '');
    else if (c !== '\r') cell += c;
  }
  if (cell || row.length) row.push(cell), rows.push(row);
  const [head = [], ...rest] = rows;
  return rest.filter((r) => r.some(Boolean)).map((r) => Object.fromEntries(head.map((h, i) => [h.trim(), (r[i] ?? '').trim()])));
}

// Turns a StoryGraph export into books. Returns { books, left: [{ title, why }] }.
export function fromStoryGraph(csv, today) {
  const rows = parseCsv(csv);
  if (!rows.length || !('Title' in rows[0]) || !('Read Status' in rows[0])) fail('Ce fichier n’est pas un export StoryGraph.');
  const dates = (s) => [...(s ?? '').matchAll(/(\d{4})[/-](\d\d?)[/-](\d\d?)/g)].map((m) => `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`).filter(isDate);
  const books = [], left = [];
  for (const r of rows) {
    const status = { 'to-read': 'toread', 'currently-reading': 'reading', read: 'read' }[r['Read Status'].toLowerCase().replaceAll(' ', '-')];
    if (!r.Title || !status) {
      left.push({ title: r.Title || 'Ligne sans titre', why: { 'did-not-finish': 'abandonné', paused: 'en pause' }[r['Read Status']] ?? (r['Read Status'] || 'sans catégorie') });
      continue;
    }
    let reads = [];
    for (const part of (r['Dates Read'] ?? '').split(/[,;]/)) {
      const d = dates(part);
      if (d.length > 1) reads.push({ start: d[0] <= d[1] ? d[0] : null, end: d[1], log: [] });
      else if (d.length && /-\s*$/.test(part)) reads.push({ start: d[0], end: null, log: [] });
      else if (d.length) reads.push(status === 'reading' ? { start: d[0], end: null, log: [] } : { start: null, end: d[0], log: [] });
    }
    const last = dates(r['Last Date Read'])[0];
    if (status === 'read' && last && !reads.some((x) => x.end)) reads = [{ start: reads[0]?.start <= last ? reads[0].start : null, end: last, log: [] }];
    const open = reads.findLast((x) => !x.end);
    reads = reads.filter((x) => x.end).sort((a, b) => a.end.localeCompare(b.end));
    if (status === 'reading') reads.push(open ?? { start: null, end: null, log: [] });
    const rating = Math.round(parseFloat(r['Star Rating']) * 4) / 4;
    books.push(newBook({
      title: r.Title.slice(0, 300), authors: (r.Authors ?? '').slice(0, 300), isbn: parseIsbn(r['ISBN/UID']), status, reads,
      rating: rating > 0 && rating <= 5 ? rating : null,
      notes: (r.Review ?? '').replace(/<br\s*\/?>|<\/(p|div)>/gi, '\n').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').trim().slice(0, 10000),
      added: dates(r['Date Added'])[0] ?? today,
    }, today));
  }
  return { books, left };
}

const key = (b) => `${b.title}|${b.authors}`.toLowerCase();
// Splits books to import into new ones and ones the library already has.
export function splitKnown(incoming, existing) {
  const ids = new Set(existing.map((b) => b.id)), isbns = new Set(existing.map((b) => b.isbn).filter(Boolean)), keys = new Set(existing.map(key));
  const fresh = [], known = [];
  for (const b of incoming) {
    if (ids.has(b.id) || (b.isbn && isbns.has(b.isbn)) || keys.has(key(b))) known.push(b);
    else {
      fresh.push(b);
      ids.add(b.id), keys.add(key(b));
      if (b.isbn) isbns.add(b.isbn);
    }
  }
  return { fresh, known };
}

// Letters without accents, so that "nesbo" finds "Nesbø".
export const fold = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/œ/g, 'oe').replace(/æ/g, 'ae').replace(/ø/g, 'o').replace(/ł/g, 'l').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

// Languages for the title search: [name, code at Open Library, start of the ISBNs of that language area].
export const LANGS = {
  fr: ['Français', 'fre', /^(9782|97910)/],
  en: ['Anglais', 'eng', /^978[01]/],
  de: ['Allemand', 'ger', /^9783/],
  it: ['Italien', 'ita', /^(97888|97912)/],
  es: ['Espagnol', 'spa', /^97884/],
};
// `said` is what a catalogue says. Without it, the ISBN tells the language area of the publisher.
export const inLang = (lang, isbn, said = []) => !LANGS[lang] || (said.length ? said.some((l) => l === LANGS[lang][1] || l.split('-')[0] === lang) : LANGS[lang][2].test(isbn));
