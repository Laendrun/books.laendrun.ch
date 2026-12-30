import { LANGS, fold, inLang, parseIsbn } from '../public/books.js';

// Finds books by ISBN. Open Library first; Google Books for the rest, if there is a key for it.
// lookupBnf() is only for the nightly job, because the BnF can take 10 to 25 seconds to answer.
// (Without a key, Google Books answers "quota exceeded".)
const OL = 'https://openlibrary.org/api/books';
const GOOGLE = 'https://www.googleapis.com/books/v1/volumes';

// Dates come in many forms and languages, such as "March 2007". Only the year is kept.
const year = (text) => /\b\d{4}\b/.exec(text ?? '')?.[0] ?? '';

async function google(q, key, get, more = '') {
  // `country` is needed because Google can't always tell where a Cloudflare server is, and then refuses.
  const ask = () => get(`${GOOGLE}?q=${encodeURIComponent(q)}&country=CH${more}&key=${encodeURIComponent(key)}`, { signal: AbortSignal.timeout(8000) });
  let res = await ask();
  if (res.status >= 500) res = await ask(); // short outages are common, and a second try often works
  if (!res.ok) {
    const { error } = await res.json().catch(() => ({}));
    console.error('Google Books', res.status, error?.message);
    const reason = error?.details?.find((d) => d.reason)?.reason ?? error?.errors?.[0]?.reason;
    throw new Error(`Google Books a répondu ${res.status}${reason ? ` (${reason})` : ''}`);
  }
  return (await res.json()).items ?? [];
}

// An outage must not look like "this book doesn't exist".
function unavailable(err) {
  console.error(err);
  const why = / a répondu /.test(err.message) ? err.message : 'Un catalogue de livres ne répond pas';
  return Object.assign(new Error(`${why}. Réessaie dans une minute, ou ajoute le livre à la main.`), { status: 502 });
}

export async function lookup(isbns, { googleKey, get = fetch } = {}) {
  const found = {};
  let failed = null;
  try {
    const res = await get(`${OL}?format=json&jscmd=data&bibkeys=${isbns.map((i) => `ISBN:${i}`).join(',')}`, { headers: { 'user-agent': 'Bookshelf (personal reading tracker)' }, signal: AbortSignal.timeout(8000) });
    if (!res.ok) throw new Error(`Open Library a répondu ${res.status}`);
    const data = await res.json();
    for (const isbn of isbns) {
      const b = data[`ISBN:${isbn}`];
      if (b?.title) {
        found[isbn] = {
          isbn,
          title: b.subtitle ? `${b.title}: ${b.subtitle}` : b.title,
          authors: (b.authors ?? []).map((a) => a.name).join(', '),
          pages: b.number_of_pages > 0 ? b.number_of_pages : null,
          published: year(b.publish_date),
          cover: b.cover?.large ?? b.cover?.medium ?? '',
        };
      }
    }
  } catch (err) {
    failed = err;
  }
  if (googleKey) {
    await Promise.all(isbns.filter((i) => !found[i]?.cover || !found[i]?.pages).map(async (isbn) => {
      try {
        const items = await google(`isbn:${isbn}`, googleKey, get);
        const v = items.find((x) => x.volumeInfo?.industryIdentifiers?.some((i) => i.identifier === isbn))?.volumeInfo;
        if (!v?.title) return;
        const had = found[isbn];
        found[isbn] = {
          isbn,
          title: had?.title || (v.subtitle ? `${v.title}: ${v.subtitle}` : v.title),
          authors: had?.authors || (v.authors ?? []).join(', '),
          pages: had?.pages ?? (v.pageCount > 0 ? v.pageCount : null),
          published: had?.published || year(v.publishedDate),
          cover: had?.cover || (v.imageLinks?.thumbnail ?? '').replace(/^http:/, 'https:'),
        };
      } catch (err) {
        failed ??= err;
      }
    }));
  }
  if (failed && !Object.keys(found).length) throw unavailable(failed);
  return found;
}

// Reads the ISBN, title and first author on a book's public StoryGraph page. StoryGraph has no API.
export async function readStoryGraph(id, { get = fetch } = {}) {
  let html;
  try {
    const res = await get(`https://app.thestorygraph.com/books/${id}`, { headers: { 'user-agent': 'Bookshelf (personal reading tracker)', accept: 'text/html' }, signal: AbortSignal.timeout(10000) });
    if (res.status === 404) throw new Error('not found');
    if (!res.ok) throw new Error(`StoryGraph answered ${res.status}`);
    html = await res.text();
  } catch (err) {
    console.error(err);
    throw Object.assign(new Error(err.message === 'not found' ? 'StoryGraph ne connaît pas ce livre.' : 'La page StoryGraph n’a pas pu être lue. Cherche le livre par son titre ou son ISBN.'), { status: 502 });
  }
  const text = (part) => plain((part ?? '').replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();
  const block = html.slice(Math.max(0, html.indexOf('book-title-author-and-series')));
  return {
    // Books without an ISBN have another code or "None" here.
    isbn: parseIsbn(/^\s*[\dX-]+/i.exec(text(/ISBN\/UID:([\s\S]*?)<\/p>/.exec(html)?.[1]))?.[0]),
    title: text(/<h3[^>]*>([\s\S]*?)<\/h3>/.exec(block)?.[1]),
    author: text(/<a[^>]*href="\/authors\/[^>]*>([\s\S]*?)<\/a>/.exec(block)?.[1]),
  };
}

// Finds books by title, author or both. Only editions with an ISBN are returned, the best matches first.
// `lang` is a key of LANGS, or empty for every language.
export async function searchBooks(text, { lang = '', googleKey, get = fetch } = {}) {
  const openLibrary = async () => {
    const fields = 'key,title,author_name,editions,editions.key,editions.title,editions.subtitle,editions.isbn,editions.language,editions.cover_i,editions.number_of_pages,editions.publish_year';
    // `isbn:*` asks for an edition that has an ISBN. Signs such as : and " would be read as commands.
    const params = new URLSearchParams({ q: `${text.replace(/[^\p{L}\p{N}'’ -]+/gu, ' ')} isbn:*${LANGS[lang] ? ` language:${LANGS[lang][1]}` : ''}`, lang: lang || 'fr', limit: '20', fields });
    const res = await get(`https://openlibrary.org/search.json?${params}`, { headers: { 'user-agent': 'Bookshelf (personal reading tracker)' }, signal: AbortSignal.timeout(12000) });
    if (!res.ok) throw new Error(`Open Library a répondu ${res.status}`);
    return ((await res.json()).docs ?? []).map((d) => {
      const e = d.editions?.docs?.[0] ?? {};
      return {
        said: e.language ?? [], isbn: firstIsbn(e.isbn), title: withSubtitle(e), authors: (d.author_name ?? []).slice(0, 3).join(', '),
        pages: e.number_of_pages > 0 ? e.number_of_pages : null, published: year(String(e.publish_year?.[0] ?? '')),
        cover: e.cover_i > 0 ? `https://covers.openlibrary.org/b/id/${e.cover_i}-L.jpg` : '',
      };
    });
  };
  const googleBooks = async () => (await google(text, googleKey, get, `&maxResults=30&printType=books${LANGS[lang] ? `&langRestrict=${lang}` : ''}`)).map(({ volumeInfo: v = {} }) => ({
    said: v.language ? [v.language] : [], isbn: firstIsbn(v.industryIdentifiers?.map((i) => i.identifier)), title: withSubtitle(v), authors: (v.authors ?? []).join(', '),
    pages: v.pageCount > 0 ? v.pageCount : null, published: year(v.publishedDate), cover: (v.imageLinks?.thumbnail ?? '').replace(/^http:/, 'https:'),
  }));
  const answers = await Promise.allSettled([googleKey ? googleBooks() : [], openLibrary()]);
  const lists = answers.map((a) => (a.status === 'fulfilled' ? a.value.filter((b) => inLang(lang, b.isbn, b.said)).map(({ said, ...b }) => b) : []));
  const failed = answers.find((a) => a.status === 'rejected');
  // Both search inside the books too, so keep only those whose title or author has the words.
  const books = pickBest(text, lists[0].flatMap((b, i) => [b, lists[1][i]]).concat(lists[1].slice(lists[0].length)).filter(Boolean));
  if (failed && !books.length) throw unavailable(failed.reason);
  return books;
}

const withSubtitle = (b) => (b.subtitle ? `${b.title}: ${b.subtitle}` : b.title ?? '');
// French editions first, because one Open Library entry can list several ISBNs.
const firstIsbn = (list) => {
  const good = (list ?? []).map(parseIsbn).filter(Boolean);
  return good.find((i) => i.startsWith('9782')) ?? good[0] ?? '';
};

export function pickBest(text, books, most = 15) {
  const wanted = fold(text), words = wanted.split(' ');
  const byIsbn = new Map();
  for (const b of books) {
    if (!b.isbn || !b.title) continue;
    const had = byIsbn.get(b.isbn);
    byIsbn.set(b.isbn, had ? { ...had, authors: had.authors || b.authors, pages: had.pages ?? b.pages, published: had.published || b.published, cover: had.cover || b.cover } : b);
  }
  const score = (b) => {
    const title = fold(b.title), main = title.split(' ').filter((w) => w.length > 2), all = ` ${title} ${fold(b.authors)} `;
    if (!words.every((w) => all.includes(` ${w}`))) return -1;
    // For "camus étranger", the novel comes before the books about it.
    const exact = title === wanted || (main.length && main.every((w) => words.includes(w)));
    return (exact ? 4 : title.startsWith(wanted) ? 2 : 0) + (b.cover ? 1 : 0) + (b.pages ? 0.5 : 0);
  };
  return [...byIsbn.values()].map((b) => [score(b), b]).filter(([n]) => n >= 0).sort((a, b) => b[0] - a[0]).slice(0, most).map(([, b]) => ({ ...b, title: b.title.slice(0, 300), authors: b.authors.slice(0, 300) }));
}

// The general catalogue of the Bibliothèque nationale de France: nearly every book published in France.
// It has no covers here. The answer is UNIMARC in XML, with one <datafield> for each piece of information.
const BNF = 'https://catalogue.bnf.fr/api/SRU';
const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const plain = (s) => s
  .replace(/&(?:#x([\da-f]+)|#(\d+)|(\w+));/gi, (all, hex, dec, name) => (name ? ENTITIES[name] ?? all : String.fromCodePoint(hex ? parseInt(hex, 16) : +dec)))
  .replace(/[\u0080-\u009f]/g, '') // marks around words such as "Le" that sorting skips
  .replace(/\s+/g, ' ').trim();

export function parseBnf(xml) {
  return [...xml.matchAll(/<mxc:record[\s>].*?<\/mxc:record>/gs)].map(([record]) => {
    const fields = [...record.matchAll(/<mxc:datafield[^>]*\stag="(\d+)"[^>]*>(.*?)<\/mxc:datafield>/gs)].map((m) => ({
      tag: m[1], sub: [...m[2].matchAll(/<mxc:subfield[^>]*\scode="(.)"[^>]*>(.*?)<\/mxc:subfield>/gs)].map((x) => [x[1], plain(x[2])]),
    }));
    const all = (tags, code) => fields.filter((f) => tags.includes(f.tag)).flatMap((f) => f.sub.filter((x) => x[0] === code).map((x) => x[1]));
    const one = (f, code) => f.sub.find((x) => x[0] === code)?.[1] ?? '';
    const people = fields.filter((f) => f.tag === '700' || f.tag === '701').map((f) => `${one(f, 'b')} ${one(f, 'a')}`.trim());
    const size = all(['215'], 'a').join(' ');
    const pages = +(/\([^)\d]*(\d+)[^)]*\bp\b/.exec(size.replace(/^\d+ vol\./, '')) ?? /(\d+)\s*p\b/.exec(size) ?? [])[1];
    return {
      isbns: [...all(['010'], 'a'), ...all(['073'], 'a')].map(parseIsbn).filter(Boolean),
      title: [all(['200'], 'a')[0], all(['200'], 'h')[0], all(['200'], 'i')[0]].filter(Boolean).join(', '),
      authors: people.join(', ') || (all(['200'], 'f')[0] ?? ''),
      pages: pages > 0 && pages <= 20000 ? pages : null,
      published: year(all(['210', '214'], 'd').find((d) => year(d))) || year(all(['100'], 'a')[0]?.slice(9, 13)),
      cover: '',
    };
  });
}

export async function lookupBnf(isbns, { get = fetch } = {}) {
  // Books from before 2007 are often listed under their 10-digit ISBN only.
  const forms = isbns.flatMap((i) => [i, ...(i.startsWith('978') ? [isbn10(i)] : [])]);
  const params = new URLSearchParams({ version: '1.2', operation: 'searchRetrieve', recordSchema: 'unimarcxchange', maximumRecords: '50', query: `bib.isbn any "${forms.join(' ')}"` });
  let xml;
  try {
    const res = await get(`${BNF}?${params}`, { signal: AbortSignal.timeout(40000) });
    if (!res.ok) throw new Error(`BnF answered ${res.status}`);
    xml = await res.text();
    if (!xml.includes('numberOfRecords')) throw new Error('BnF sent something else');
  } catch {
    throw Object.assign(new Error('Le catalogue de la BnF ne répond pas. Réessaie plus tard, ou ajoute le livre à la main.'), { status: 502 });
  }
  const found = {};
  for (const { isbns: own, ...book } of parseBnf(xml)) {
    if (!book.title) continue;
    // One ISBN can have several records. The first one with a page count is the most useful.
    for (const isbn of own) if (isbns.includes(isbn) && !found[isbn]?.pages) found[isbn] = !found[isbn] || book.pages ? { isbn, ...book } : found[isbn];
  }
  return found;
}

function isbn10(isbn13) {
  const s = isbn13.slice(3, 12);
  const check = (11 - ([...s].reduce((t, c, i) => t + c * (10 - i), 0) % 11)) % 11;
  return s + (check === 10 ? 'X' : check);
}
