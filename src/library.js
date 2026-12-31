// The catalogue of the communal library of La Tour-de-Peilz (ABCDé), which runs NetBiblio.
// So far only a test: it shows whether Cloudflare can reach the catalogue, and what its pages look like.
const HOME = 'https://abcdelatour.ch';
const TIMEOUT = 20000; // for all requests together

// Searches for one ISBN, opens the first result, and returns both pages as text.
export async function probe(isbn, { get = fetch } = {}) {
  const signal = AbortSignal.timeout(TIMEOUT);
  const cookies = new Map();
  const log = [];
  const open = async (address) => {
    let url = new URL(address, HOME);
    for (let hop = 0; hop < 5; hop++) {
      if (url.origin !== HOME) throw new Error(`Leads to another site: ${url.origin}`);
      const res = await get(url.href, {
        redirect: 'manual', signal,
        headers: { 'user-agent': 'Bookshelf (personal reading tracker)', 'accept-language': 'fr', cookie: [...cookies].map(([k, v]) => `${k}=${v}`).join('; ') },
      });
      for (const c of res.headers.getSetCookie()) {
        const [, name, value] = /^([^=]+)=([^;]*)/.exec(c) ?? [];
        if (name) cookies.set(name, value);
      }
      log.push(`${res.status} ${url.href}`);
      const next = res.headers.get('location');
      if (res.status < 300 || res.status > 399 || !next) return { url, html: await res.text() };
      url = new URL(next, url);
    }
    throw new Error('Too many redirects');
  };
  const pages = [];
  try {
    const list = await open(`/NetBiblio/search/simple/submitstartpage?Request.SearchField=W&Request.SearchTerm=${isbn}`);
    pages.push(list.html);
    const link = /href="([^"]*\/fullview[^"]*)"/i.exec(list.html)?.[1].replace(/&amp;/g, '&');
    if (link) pages.push((await open(new URL(link, list.url))).html);
    else log.push('No link to a result was found.');
  } catch (err) {
    log.push(`${err.name}: ${err.message}`);
  }
  return [log.join('\n'), ...pages].join('\n\n========== PAGE ==========\n\n');
}
