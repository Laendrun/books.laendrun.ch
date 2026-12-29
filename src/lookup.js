// Finds books by ISBN. Open Library first; Google Books for the rest, if there is a key for it.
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
