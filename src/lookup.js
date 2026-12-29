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
    if (!res.ok) throw new Error(`Open Library answered ${res.status}`);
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
        const res = await get(`${GOOGLE}?q=isbn:${isbn}&key=${encodeURIComponent(googleKey)}`, { signal: AbortSignal.timeout(8000) });
        if (!res.ok) throw new Error(`Google Books answered ${res.status}`);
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
  if (failed && !Object.keys(found).length) throw Object.assign(new Error('Le catalogue de livres ne répond pas. Réessaie dans une minute, ou ajoute le livre à la main.'), { status: 502 });
  return found;
}
