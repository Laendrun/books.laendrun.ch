// Runs the same app on any machine with Node, with the data in one SQLite file.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { handleApi } from './src/api.js';
import { complete } from './src/catalog.js';
import { checkLibrary } from './src/library.js';
import { lookup, lookupBnf, searchBooks } from './src/lookup.js';
import { wrap } from './src/wrap.js';

const here = (path) => new URL(path, import.meta.url);
const sql = new DatabaseSync(process.env.DB_FILE ?? 'bookshelf.sqlite');
sql.exec('PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL;');
sql.exec(readFileSync(here('schema.sql'), 'utf8'));
const ctx = {
  db: wrap((text, args) => sql.prepare(text).all(...args), (text) => sql.exec(text)),
  invite: process.env.INVITE_CODE,
  address: 'local',
  allow: async () => true,
  lookup: (isbns) => lookup(isbns, { googleKey: process.env.GOOGLE_BOOKS_KEY }),
  search: (text, lang) => searchBooks(text, { lang, googleKey: process.env.GOOGLE_BOOKS_KEY }),
};
if (!ctx.invite) console.warn('INVITE_CODE is not set, so nobody can create an account.');

// Completes books once an hour. On Cloudflare this runs at night instead.
setInterval(() => complete({ ...ctx, lookupBnf }).then(() => checkLibrary(ctx)).catch(console.error), 3_600_000);

const TYPES = { html: 'text/html', css: 'text/css', js: 'text/javascript', svg: 'image/svg+xml', png: 'image/png', woff2: 'font/woff2', json: 'application/json' };
const headers = Object.fromEntries(
  readFileSync(here('public/_headers'), 'utf8').split('\n').slice(1).filter((l) => l.trim())
    .map((l) => [l.slice(0, l.indexOf(':')).trim(), l.slice(l.indexOf(':') + 1).trim()]),
);

createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://${req.headers.host}`);
    if (url.pathname.startsWith('/api/')) {
      const chunks = [];
      let size = 0;
      for await (const c of req) {
        if ((size += c.length) > 2_000_000) return void res.writeHead(413).end();
        chunks.push(c);
      }
      const body = ['GET', 'HEAD'].includes(req.method) ? undefined : Buffer.concat(chunks);
      const answer = await handleApi(new Request(url, { method: req.method, headers: req.headers, body }), ctx);
      res.writeHead(answer.status, Object.fromEntries(answer.headers));
      return void res.end(await answer.text());
    }
    const path = url.pathname === '/' ? '/index.html' : url.pathname;
    const type = TYPES[path.split('.').pop()];
    const file = type && /^(\/[\w-]+)+(\.[\w-]+)+$/.test(path) && (await readFile(here(`public${path}`)).catch(() => null));
    if (!file) return void res.writeHead(404).end('Not found');
    res.writeHead(200, { 'content-type': type, ...headers });
    res.end(file);
  } catch (err) {
    console.error(err);
    if (!res.headersSent) res.writeHead(500);
    res.end();
  }
}).listen(process.env.PORT ?? 8788, () => console.log(`http://localhost:${process.env.PORT ?? 8788}`));
