import { parseIsbn } from '../public/books.js';

// Finds books by ISBN. Open Library first; Google Books for the rest, if there is a key for it.
// lookupBnf() is only for the nightly job, because the BnF can take 10 to 25 seconds to answer.
// (Without a key, Google Books answers "quota exceeded".)
const OL = 'https://openlibrary.org/api/books';
const GOOGLE = 'https://www.googleapis.com/books/v1/volumes';

// Dates come in many forms and languages, such as "March 2007". Only the year is kept.
const year = (text) => /\b\d{4}\b/.exec(text ?? '')?.[0] ?? '';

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
        // `country` is needed because Google can't always tell where a Cloudflare server is, and then refuses.
        const ask = () => get(`${GOOGLE}?q=isbn:${isbn}&country=CH&key=${encodeURIComponent(googleKey)}`, { signal: AbortSignal.timeout(8000) });
        let res = await ask();
        if (res.status >= 500) res = await ask(); // short outages are common, and a second try often works
        if (!res.ok) {
          const { error } = await res.json().catch(() => ({}));
          console.error('Google Books', res.status, error?.message);
          const reason = error?.details?.find((d) => d.reason)?.reason ?? error?.errors?.[0]?.reason;
          throw new Error(`Google Books a répondu ${res.status}${reason ? ` (${reason})` : ''}`);
        }
        const v = (await res.json()).items?.find((x) => x.volumeInfo?.industryIdentifiers?.some((i) => i.identifier === isbn))?.volumeInfo;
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
  // An outage must not look like "this book doesn't exist".
  if (failed && !Object.keys(found).length) {
    console.error(failed);
    const why = / a répondu /.test(failed.message) ? failed.message : 'Un catalogue de livres ne répond pas';
    throw Object.assign(new Error(`${why}. Réessaie dans une minute, ou ajoute le livre à la main.`), { status: 502 });
  }
  return found;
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
