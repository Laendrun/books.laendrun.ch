// The whole backend, as one fetch-style handler. `db` has the Cloudflare D1 interface.
import { LANGS, SHARED, cleanBook, inLang, parseIsbn } from '../public/books.js';
import { VERSION } from '../public/changelog.js';
import { MOST_KNOWN, findKnown, known, learn, share } from './catalog.js';
import { probe } from './library.js';
import { pickBest } from './lookup.js';

const MAX_BOOKS = 5000; // for each account
const SESSION_DAYS = 400; // the longest that browsers keep a cookie
const DAY = 86400000;

const fail = (status, message) => {
  throw Object.assign(new Error(message), { status });
};
const json = (body, status = 200, headers = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers } });

async function hash(text) {
  const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
  return [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
}
// Comparing hashes of the values means that timing says nothing about the values.
const same = async (a, b) => (await hash(String(a))) === (await hash(String(b)));

function randomCode(length, alphabet) {
  return [...crypto.getRandomValues(new Uint8Array(length))].map((b) => alphabet[b % alphabet.length]).join('');
}
// 32 letters and digits, without the ones that look alike. 20 of them are 100 random bits.
const newRecovery = () => randomCode(20, 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789').match(/.{5}/g).join('-');
const newToken = () => randomCode(43, 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_');
const tidyCode = (s) => String(s ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');

async function body(request) {
  if (!/^application\/json\b/i.test(request.headers.get('content-type') ?? '')) fail(415, 'Requête refusée : JSON attendu.');
  const text = await request.text();
  if (text.length > 1_500_000) fail(413, 'C’est trop à la fois.');
  try {
    const data = JSON.parse(text);
    if (data && typeof data === 'object') return data;
  } catch { }
  fail(400, 'Requête illisible.');
}

function cleanName(value) {
  const name = String(value ?? '').trim().toLowerCase();
  if (!/^[a-z0-9._-]{3,30}$/.test(name)) fail(400, 'Le nom d’utilisateur doit avoir 3 à 30 caractères : lettres sans accent, chiffres, points ou tirets.');
  return name;
}
// The page never sends the password. It sends a slow hash of it (PBKDF2, see ui.js), and only a
// hash of that is stored. The slow part runs in the browser because a free Worker gets 10 ms.
function cleanSecret(value) {
  if (!/^[0-9a-f]{64}$/.test(value ?? '')) fail(400, 'Il manque le mot de passe.');
  return value;
}

export async function handleApi(request, ctx) {
  try {
    return await route(request, ctx);
  } catch (err) {
    if (err.status) return json({ error: err.message }, err.status);
    console.error(err);
    return json({ error: 'Une erreur s’est produite sur le serveur.' }, 500);
  }
}

async function route(request, ctx) {
  const { db } = ctx;
  const url = new URL(request.url);
  const call = `${request.method} ${url.pathname.replace(/^\/api\//, '')}`;
  const origin = request.headers.get('origin');
  if (request.method !== 'GET' && origin && origin !== url.origin && !ctx.demo) fail(403, 'Cette requête vient d’un autre site.');

  const cookie = (token, age) => ({ 'set-cookie': `session=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${age}${url.protocol === 'https:' ? '; Secure' : ''}` });
  const limit = async (kind, ...keys) => {
    for (const key of keys) if (!(await ctx.allow(kind, key))) fail(429, 'Trop d’essais. Attends une minute, puis réessaie.');
  };
  const startSession = async (userId, extra) => {
    const token = newToken();
    await db.prepare('INSERT INTO sessions (token_hash, user_id, created) VALUES (?, ?, ?)').bind(await hash(token), userId, Date.now()).run();
    await db.prepare('DELETE FROM sessions WHERE user_id = ? AND created < ?').bind(userId, Date.now() - SESSION_DAYS * DAY).run();
    ctx.onSession?.(token);
    return json(extra, 200, cookie(token, SESSION_DAYS * 86400));
  };

  if (call === 'POST signup') {
    const b = await body(request);
    await limit('auth', `ip ${ctx.address}`);
    if (!ctx.invite) fail(403, 'Les inscriptions sont fermées.');
    if (!(await same(b.invite ?? '', ctx.invite))) fail(403, 'Ce code d’invitation n’est pas le bon.');
    const name = cleanName(b.name), secret = cleanSecret(b.secret), recovery = newRecovery(), id = crypto.randomUUID();
    const row = await db.prepare('INSERT INTO users (id, name, password_hash, recovery_hash, created) VALUES (?, ?, ?, ?, ?) ON CONFLICT (name) DO NOTHING RETURNING id')
      .bind(id, name, await hash(secret), await hash(tidyCode(recovery)), new Date().toISOString()).first();
    if (!row) fail(409, 'Ce nom d’utilisateur est déjà pris.');
    return startSession(id, { name, recovery });
  }

  if (call === 'POST login') {
    const b = await body(request);
    const name = cleanName(b.name);
    await limit('auth', `ip ${ctx.address}`, `name ${name}`);
    const user = await db.prepare('SELECT * FROM users WHERE name = ?').bind(name).first();
    if (!user || (await hash(cleanSecret(b.secret))) !== user.password_hash) fail(401, 'Le nom d’utilisateur ou le mot de passe est incorrect.');
    return startSession(user.id, { name });
  }

  if (call === 'POST recover') {
    const b = await body(request);
    const name = cleanName(b.name);
    await limit('auth', `ip ${ctx.address}`, `name ${name}`);
    const user = await db.prepare('SELECT * FROM users WHERE name = ?').bind(name).first();
    if (!user || (await hash(tidyCode(b.code))) !== user.recovery_hash) fail(401, 'Le nom d’utilisateur ou le code de secours est incorrect.');
    const recovery = newRecovery();
    await db.prepare('UPDATE users SET password_hash = ?, recovery_hash = ? WHERE id = ?').bind(await hash(cleanSecret(b.secret)), await hash(tidyCode(recovery)), user.id).run();
    await db.prepare('DELETE FROM sessions WHERE user_id = ?').bind(user.id).run();
    return startSession(user.id, { name, recovery });
  }

  // Everything below needs a signed-in user.
  const token = ctx.token ?? /(?:^|;\s*)session=([\w-]+)/.exec(request.headers.get('cookie') ?? '')?.[1];
  const tokenHash = token && (await hash(token));
  const user = token && (await db.prepare('SELECT u.*, s.created AS since FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.created > ?')
    .bind(tokenHash, Date.now() - SESSION_DAYS * DAY).first());
  if (!user) fail(401, 'Connecte-toi.');
  const confirm = async (secret) => {
    await limit('auth', `name ${user.name}`);
    if ((await hash(cleanSecret(secret))) !== user.password_hash) fail(403, 'Le mot de passe actuel est incorrect.');
  };

  if (call === 'GET me') {
    // Being used keeps a session alive.
    const renew = Date.now() - user.since > 30 * DAY;
    if (renew) await db.prepare('UPDATE sessions SET created = ? WHERE token_hash = ?').bind(Date.now(), tokenHash).run();
    return json({ name: user.name, version: VERSION }, 200, renew ? cookie(token, SESSION_DAYS * 86400) : {});
  }

  if (call === 'POST logout') {
    await db.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(tokenHash).run();
    ctx.onSession?.(null);
    return json({}, 200, cookie('', 0));
  }

  if (call === 'POST password') {
    const b = await body(request);
    await confirm(b.secret);
    await db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').bind(await hash(cleanSecret(b.next)), user.id).run();
    await db.prepare('DELETE FROM sessions WHERE user_id = ? AND token_hash <> ?').bind(user.id, tokenHash).run();
    return json({});
  }

  if (call === 'POST recovery') {
    await confirm((await body(request)).secret);
    const recovery = newRecovery();
    await db.prepare('UPDATE users SET recovery_hash = ? WHERE id = ?').bind(await hash(tidyCode(recovery)), user.id).run();
    return json({ recovery });
  }

  if (call === 'POST delete-account') {
    await confirm((await body(request)).secret);
    await db.batch(['books WHERE user_id', 'sessions WHERE user_id', 'users WHERE id'].map((t) => db.prepare(`DELETE FROM ${t} = ?`).bind(user.id)));
    ctx.onSession?.(null);
    return json({}, 200, cookie('', 0));
  }

  if (call === 'GET books') {
    const { results } = await db.prepare('SELECT rev, data FROM books WHERE user_id = ?').bind(user.id).all();
    return json({ name: user.name, books: results.map((r) => ({ ...JSON.parse(r.data), rev: r.rev })) });
  }

  // Saves up to 100 books. Each carries the `rev` it was loaded with, or 0 if it is new.
  // Books that changed elsewhere in the meantime are not saved; their ids come back in `stale`.
  if (call === 'POST books') {
    const { books } = await body(request);
    if (!Array.isArray(books) || !books.length || books.length > 100) fail(400, 'Envoie de 1 à 100 livres.');
    const list = books.map((b) => {
      if (!Number.isInteger(b?.rev) || b.rev < 0) fail(400, 'Le livre n’a pas de version.');
      return { id: b.id, rev: b.rev + 1, data: JSON.stringify(cleanBook(b)) };
    });
    if (list.some((b) => b.rev === 1)) {
      const { n } = await db.prepare('SELECT count(*) AS n FROM books WHERE user_id = ?').bind(user.id).first();
      if (n + list.length > MAX_BOOKS) fail(400, `Un compte peut contenir ${MAX_BOOKS} livres.`);
    }
    const { results: old } = await db.prepare('SELECT id, data FROM books WHERE user_id = ? AND id IN (SELECT value FROM json_each(?))').bind(user.id, JSON.stringify(list.map((b) => b.id))).all();
    // One statement, because a free Worker may run only 50 in a request.
    const { results } = await db.prepare(
      `INSERT INTO books (user_id, id, rev, data, updated)
       SELECT ?1, json_extract(value, '$.id'), json_extract(value, '$.rev'), json_extract(value, '$.data'), ?2 FROM json_each(?3)
       WHERE json_extract(value, '$.rev') = 1 OR EXISTS (SELECT 1 FROM books b WHERE b.user_id = ?1 AND b.id = json_extract(value, '$.id'))
       ON CONFLICT (user_id, id) DO UPDATE SET rev = excluded.rev, data = excluded.data, updated = excluded.updated WHERE books.rev = excluded.rev - 1
       RETURNING id, rev`,
    ).bind(user.id, new Date().toISOString(), JSON.stringify(list)).all();
    const saved = Object.fromEntries(results.map((r) => [r.id, r.rev]));
    const before = Object.fromEntries(old.map((r) => [r.id, JSON.parse(r.data)]));
    await share(db, list.filter((b) => b.id in saved).map((b) => JSON.parse(b.data)), before);
    return json({ saved, stale: list.filter((b) => !(b.id in saved)).map((b) => b.id) });
  }

  if (request.method === 'DELETE' && url.pathname.startsWith('/api/books/')) {
    await db.prepare('DELETE FROM books WHERE user_id = ? AND id = ?').bind(user.id, decodeURIComponent(url.pathname.slice(11))).run();
    return json({});
  }

  if (call === 'GET lookup') {
    const isbns = [...new Set((url.searchParams.get('isbn') ?? '').split(',').map(parseIsbn).filter(Boolean))];
    if (!isbns.length || isbns.length > 20) fail(400, 'Envoie de 1 à 20 ISBN valides.');
    await limit('lookup', user.id);
    // What people here already entered comes first. The rest is searched outside.
    const own = await known(db, isbns);
    const open = isbns.filter((i) => !own[i]?.title || !own[i].cover || !own[i].pages);
    let news = {};
    try {
      if (open.length) news = await ctx.lookup(open);
    } catch (err) {
      if (!isbns.some((i) => own[i]?.title)) throw err;
    }
    await learn(db, Object.values(news));
    const found = {};
    for (const isbn of isbns) {
      const a = own[isbn], b = news[isbn];
      if (!a?.title && !b) continue;
      found[isbn] = { isbn, title: a?.title || b.title, authors: a?.authors || b?.authors || '', pages: a?.pages ?? b?.pages ?? null, published: a?.published || b?.published || '', cover: a?.cover || b?.cover || '', series: a?.series ?? '', volume: a?.volume ?? null };
    }
    return json({ found });
  }

  // Temporary: a file that shows how the library's catalogue answers this server.
  if (call === 'GET library-test') {
    const isbn = parseIsbn(url.searchParams.get('isbn') ?? '');
    if (!isbn) fail(400, 'Envoie un ISBN valide.');
    await limit('lookup', user.id);
    return new Response(await (ctx.probe ?? probe)(isbn), {
      headers: { 'content-type': 'text/plain; charset=utf-8', 'content-disposition': 'attachment; filename="library-test.txt"', 'x-content-type-options': 'nosniff', 'cache-control': 'no-store' },
    });
  }

  // `known` answers at once with the books that people here entered. `search` also asks the catalogues outside.
  if (call === 'GET known' || call === 'GET search') {
    const text = (url.searchParams.get('q') ?? '').trim().replace(/\s+/g, ' ');
    if (text.length < 3 || text.length > 150) fail(400, 'Tape au moins 3 caractères.');
    const lang = url.searchParams.get('lang') ?? '';
    if (lang && !Object.hasOwn(LANGS, lang)) fail(400, 'Cette langue n’est pas proposée.');
    if (call === 'GET search') await limit('lookup', user.id);
    // What people here entered comes first, and corrects what the catalogues say about the same ISBN.
    const own = pickBest(text, (await findKnown(db, text)).filter((b) => inLang(lang, b.isbn)), MOST_KNOWN);
    if (call === 'GET known') return json({ books: own });
    let news = [];
    try {
      news = await ctx.search(text, lang);
    } catch (err) {
      if (!own.length) throw err;
    }
    const table = await known(db, news.map((b) => b.isbn));
    const mine = new Set(own.map((b) => b.isbn));
    const others = pickBest(text, news.filter((b) => !mine.has(b.isbn)).map((b) => ({ ...b, ...Object.fromEntries(SHARED.filter((k) => (table[b.isbn]?.[k] ?? '') !== '').map((k) => [k, table[b.isbn][k]])) })));
    return json({ books: [...own, ...others] });
  }

  fail(404, 'Il n’y a rien ici.');
}
