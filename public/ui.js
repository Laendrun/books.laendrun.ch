import { FACTS, LANGS, STATUSES, arrange, borrowed, calendar, cleanBook, daysLeft, fillMissing, fold, fromStoryGraph, inSeries, isAgain, isForward, newBook, openRead, parseIsbn, placeholder, progress, readingDays, readingStats, readingStreak, replay, replayAll, seriesNames, sharedSearch, shelves, splitKnown, timesRead, whichRead, withStatus, withoutAgain, yearFeats, yearReview } from './books.js';
import { CHANGES, VERSION } from './changelog.js';
import { REWARDS, bookend, calls, catDrawing, decorate, earned, placeCats, plant, rewardIcon, seasonOf } from './decor.js';

const $ = (s, root = document) => root.querySelector(s);
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt()};`);
const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const nice = (day) => new Date(`${day}T12:00:00`).toLocaleDateString('fr-CH', { day: 'numeric', month: 'short', year: 'numeric' });
const count = (n) => n.toLocaleString('fr-FR');
const decimal = (n) => String(n).replace('.', ',');
const many = (n, one, more = `${one}s`) => `${count(n)} ${n < 2 ? one : more}`;

let books = new Map(); // what the page shows: `saved` with the steps of `queue` done
let saved = new Map(); // the books as the server last sent them
let queue = []; // progress that the server doesn't have yet, see replay() in books.js
let offline = false; // whether the server was out of reach the last time
let me = null;
let library = {}, libraryAt = 0; // what the communal library said about the books to read, by ISBN, and when this page asked
let titles = null; // the result of the last title search: { q, state: 'wait' | 'ok' | 'error', books, message }
let lang = 'fr'; // the language of the title search, or '' for all. This device remembers it.
try {
  lang = localStorage.getItem('lang') ?? 'fr';
} catch {} // storage can be blocked
if (lang && !Object.hasOwn(LANGS, lang)) lang = 'fr';
// The series closed on the "À lire" page, in lower case. '' is for the books without a series. This device remembers them.
let closed = new Set();
try {
  closed = new Set(JSON.parse(localStorage.getItem('closed') ?? '[]'));
} catch {}
// The clock decides when the room is dark (see theme.js), unless this device chose something else under Compte.
const SAMSUNG = navigator.userAgent.includes('SamsungBrowser')
  ? '<p>Le navigateur Samsung peut changer lui-même les couleurs du site. Pour l’éviter, ouvre ses paramètres, puis la page sur l’affichage des pages web et le défilement, puis « Mode sombre », et désactive le mode sombre forcé pour le contenu web.</p>' : '';
const THEMES = { '': 'Selon l’heure', device: 'Comme l’appareil', light: 'Clair', dark: 'Sombre' };
const dark = matchMedia('(prefers-color-scheme: dark)');
let theme = '', hours = dayHours(); // when the day starts and ends
try {
  theme = localStorage.getItem('theme') ?? '';
} catch {}
if (!Object.hasOwn(THEMES, theme)) theme = '';
// Some browsers say that the theme is light and then darken pages themselves. Those that do it as Chromium does
// show it by darkening the white of a light element too, and the page then uses its own dark theme.
// Samsung Internet changes the colours later, where a page can't see it. Only its own settings turn that off (see SAMSUNG).
function darkened() {
  const probe = document.createElement('div');
  probe.style.cssText = 'display:none;color-scheme:light;background-color:canvas';
  document.body.append(probe);
  const [red] = getComputedStyle(probe).backgroundColor.match(/\d+/);
  probe.remove();
  return red < 128; // some people set another light colour than white
}
let isNight = false;
const night = () => isNight;
// Returns whether it changed between day and night.
function setTheme() {
  const before = isNight, root = document.documentElement;
  isNight = theme === 'device' ? dark.matches || darkened() : theme ? theme === 'dark' : isNightHour(hours);
  if (theme !== 'device' || isNight) root.dataset.theme = isNight ? 'dark' : 'light';
  else delete root.dataset.theme;
  for (const m of document.querySelectorAll('meta[name=theme-color]')) m.content = isNight ? '#3b1626' : '#f3a797';
  return isNight !== before;
}
setTheme();
let statYear = null; // the year chosen on the statistics page, 0 for all years, or null for the latest one
let statTable = false; // whether its table is open
let shared = null; // the books that people here already entered, for the text in the search box: { q, lang, books }, without `books` while waiting
let found = null; // the result of the last ISBN lookup: { isbn, state: 'wait' | 'none' | 'ok' | 'error', book, message }

// ---------- Server ----------

const PATIENCE = 5000; // milliseconds to wait for an answer, where there is another way without one
const send = globalThis.demoFetch ?? ((path, init) => fetch(`api/${path}`, init));
async function api(path, data, method = data ? 'POST' : 'GET', patience = 0) {
  let res, answer;
  const stop = new AbortController(), timer = patience && setTimeout(() => stop.abort(), patience);
  try {
    res = await send(path, { method, signal: stop.signal, ...(data && { body: JSON.stringify(data), headers: { 'content-type': 'application/json' } }) });
    clearTimeout(timer);
    answer = await res.json(); // the server always sends JSON, so anything else comes from something in between
  } catch {
    clearTimeout(timer);
    if (!offline) setTimeout(reconnect, 5000); // perhaps it was only a moment
    offline = true;
    throw Object.assign(new Error(`Pas de connexion${method !== 'GET' && path.startsWith('books') ? ', donc rien n’a été enregistré' : ''}. Réessaie une fois en ligne.`), { offline });
  }
  offline = false;
  if (!res.ok) {
    if (res.status === 401 && me) {
      const waiting = queue.length;
      leave();
      if (waiting) toast('Reconnecte-toi pour envoyer la progression gardée sur cet appareil.');
    }
    throw Object.assign(new Error(answer.error ?? `Le serveur a répondu ${res.status}.`), { status: res.status });
  }
  return answer;
}

// The password itself never leaves the browser. The server only sees the result of this slow hash.
async function secretFor(name, password) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password.normalize('NFKC')), 'PBKDF2', false, ['deriveBits']);
  const salt = new TextEncoder().encode(`bookshelf:${name.trim().toLowerCase()}`);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 600_000 }, key, 256);
  return [...new Uint8Array(bits)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

// Gets the books of the person who is signed in, who becomes `me`.
async function load(patience) {
  const { name, books: list } = await api('books', null, 'GET', patience);
  if (me && name !== me) {
    location.reload(); // someone else signed in, in another tab
    throw new Error('Un autre compte est maintenant connecté.');
  }
  me = name;
  saved = new Map(list.map((b) => [b.id, b]));
  queue = waiting();
  refresh();
  askLibrary();
}
// Asks what the nightly check found at the communal library, at most once an hour. The books show without waiting for it.
async function askLibrary() {
  if (Date.now() - libraryAt < 3_600_000) return;
  libraryAt = Date.now();
  const who = me;
  try {
    const { found } = await api('library', null, 'GET', PATIENCE);
    if (me !== who) return;
    library = found;
    if (Object.keys(library).length) redrawQuietly();
  } catch {
    if (me === who) libraryAt = 0;
  }
}
// To call after each change to `saved` or `queue`.
function refresh() {
  ({ books } = replayAll(saved, queue));
  keepCopy({ name: me, books: [...saved.values()] });
}

// The last version of the books stays on this device, for opening the page offline. It is deleted on signing out.
const canKeep = !globalThis.demoFetch && 'caches' in globalThis;
let copying = Promise.resolve();
function keepCopy(copy) {
  if (!canKeep) return;
  const text = copy && JSON.stringify(copy);
  copying = copying.then(async () => {
    if (text) await (await caches.open('books')).put('/kept-books', new Response(text));
    else await caches.delete('books');
  }).catch(console.error);
}
const readCopy = async () => (canKeep ? (await (await caches.open('books')).match('/kept-books'))?.json() : null);

// The steps wait in localStorage, apart for each account, until the server has them. Signing out doesn't delete them.
const queueKey = () => `queue:${me}`;
function waiting() {
  try {
    return JSON.parse(localStorage.getItem(queueKey())) ?? [];
  } catch {
    return [];
  }
}
function setQueue(steps) {
  if (steps.length) localStorage.setItem(queueKey(), JSON.stringify(steps));
  else localStorage.removeItem(queueKey());
  queue = steps;
  refresh();
}
function enqueue(steps) {
  const again = (old) => steps.some((s) => s.id === old.id && s.day === old.day && !s.status && !old.status); // one page a day
  setQueue([...waiting().filter((old) => !again(old)), ...steps]);
  if (matchMedia('(display-mode: standalone)').matches) navigator.storage?.persist?.().catch(() => { });
}

// Gets the latest books, does the waiting steps on them, and saves the result.
async function sync() {
  await load(PATIENCE);
  for (let tries = 0; queue.length && tries < 3; tries++) {
    const sent = queue, { lost } = replayAll(saved, sent);
    const changed = [...new Set(sent.map((s) => s.id))].filter((id) => books.get(id) !== saved.get(id)).map((id) => books.get(id));
    const names = [...new Set(lost.map((s) => s.title))];
    try {
      if (changed.length) await saveAll(changed, PATIENCE);
    } catch (err) {
      if (err.stale) continue; // changed again just now: saveAll() has the latest version
      throw err;
    }
    const done = new Set(sent.map((s) => s.n));
    setQueue(waiting().filter((s) => !done.has(s.n)));
    if (names.length) toast(`Progression hors ligne pas reprise pour ${names.map((t) => `« ${t} »`).join(', ')} : le livre a été modifié ou supprimé sur un autre appareil.`);
    else toast('De nouveau en ligne : ta progression est enregistrée.');
  }
}

// Asks whether the server is back. This doesn't hold up changes made in the meantime.
let asking = false;
async function reconnect() {
  if (asking || !me || document.hidden) return;
  asking = true;
  try {
    await api('me', null, 'GET', PATIENCE);
    await inTurn(() => sync().catch(() => { }));
  } catch { } finally {
    asking = false;
    redrawQuietly();
  }
}
addEventListener('online', reconnect);
addEventListener('offline', () => ((offline = true), redrawQuietly()));
setInterval(() => (offline || queue.length) && reconnect(), 30_000);
addEventListener('storage', (e) => {
  if (!me || e.key !== queueKey()) return;
  queue = waiting(); // another tab added a step, or sent them all
  refresh();
  redrawQuietly();
  if (!offline) reconnect();
});

async function saveAll(list, patience) {
  for (let i = 0; i < list.length; i += 100) {
    const part = list.slice(i, i + 100);
    const { saved: done, stale } = await api('books', { books: part }, 'POST', patience);
    for (const b of part) if (done[b.id]) saved.set(b.id, { ...b, rev: done[b.id] });
    refresh();
    if (stale.length) {
      await load();
      throw Object.assign(new Error('Ce livre a été modifié sur un autre appareil. La dernière version est maintenant affichée : refais ta modification.'), { stale: true });
    }
  }
}

// Saves one book, then redraws. `said` is the message to show, with an Undo button.
// With `steps`, which are what changed, the book can also be saved offline.
async function save(book, said, steps) {
  const before = books.get(book.id), had = new Set(rewards().map((r) => r.key));
  let undo = before ? () => edit(book.id, (now) => ({ ...before, rev: now.rev })) : () => inTurn(() => remove(book.id, true));
  try {
    const next = { ...cleanBook(book), rev: book.rev };
    try {
      if (steps && (offline || queue.length)) throw Object.assign(new Error(), { offline: true });
      await saveAll([next], steps && PATIENCE);
    } catch (err) {
      if (!steps || !err.offline) throw err;
      const was = queue, again = undo;
      try {
        enqueue(steps);
      } catch {
        throw new Error('Pas de connexion, et ce navigateur ne permet pas de garder ta progression. Réessaie une fois en ligne.');
      }
      said += `${/[.!]$/.test(said) ? '' : '.'} ${offline ? 'Gardé sur cet appareil jusqu’au retour de la connexion.' : ''}`;
      undo = () => {
        if (!queue.some((s) => s.n === steps[0].n)) return again(); // sent in the meantime
        inTurn(() => {
          setQueue([...waiting().filter((s) => s.id !== book.id), ...was.filter((s) => s.id === book.id)]);
          redraw();
        });
      };
      if (!offline) setTimeout(reconnect);
    }
    const won = rewards().filter((r) => !had.has(r.key));
    if (said && won.length) said += ` 🎉 ${won.length > 1 ? 'Nouvelles décorations' : 'Nouvelle décoration'}${won[0].year ? ` en ${won[0].year}` : ''} : ${won.map((r) => r.name[0].toLowerCase() + r.name.slice(1)).join(', ')} !`;
    if (said) toast(said.trim(), undo);
    return true;
  } catch (err) {
    toast(err.message);
    return false;
  } finally {
    redraw();
  }
}

// Changes to books run one after the other, each on the result of the one before. They also wait until
// the mouse button is up, because redrawing the page in the middle of a click would swallow the click.
let turn = Promise.resolve(), press = null;
const inTurn = (work) => (turn = turn.then(() => press).then(work).catch((err) => toast(err.message)));
addEventListener('pointerdown', () => {
  press = new Promise((done) => {
    const up = () => setTimeout(() => ((press = null), done()), 30);
    for (const type of ['pointerup', 'pointercancel']) addEventListener(type, up, { once: true });
  });
}, true);
// Takes the current version of a book, lets `change` edit a copy, and saves it.
const edit = (id, change, said) => inTurn(async () => {
  if (queue.length) await sync();
  const old = books.get(id);
  if (!old) return;
  const b = structuredClone(old);
  const next = change(b) ?? b;
  return save(next, typeof said === 'function' ? said(next) : said);
});

// Changes several books at once, with one message and one Undo.
const editAll = (ids, change, said) => inTurn(async () => {
  if (queue.length) await sync();
  const before = ids.map((id) => books.get(id)).filter(Boolean);
  try {
    await saveAll(before.map((b) => ({ ...cleanBook(change(b)), rev: b.rev })));
    const old = new Map(before.map((b) => [b.id, b]));
    toast(said, said === 'Annulé' ? null : () => editAll(ids, (now) => old.get(now.id), 'Annulé'));
  } finally {
    redraw();
  }
});

// Saves progress, also offline. Each step has a `p` or a `status`.
const track = (id, steps, said) => inTurn(() => {
  const old = books.get(id), day = today();
  if (!old) return;
  const had = openRead(saved.get(id) ?? old)?.log.find((e) => e.d === day)?.p ?? null;
  const full = steps.map((s) => ({ n: crypto.randomUUID(), id, title: old.title, day, ...s, ...(!s.status && { of: old.pages ?? 100, had }) }));
  // Here the person sees the page that they correct, also if it is only on this device yet.
  const seen = openRead(old)?.log.find((e) => e.d === day)?.p ?? null;
  const next = full.reduce((b, s) => replay(b, s.status ? s : { ...s, had: seen }) ?? b, old);
  return save(next, said(next), full);
});

async function remove(id, silent) {
  const before = books.get(id);
  try {
    await api(`books/${id}`, null, 'DELETE');
    saved.delete(id);
    if (queue.length) setQueue(waiting().filter((s) => s.id !== id));
    else refresh();
    if ($('#book').open) $('#book').close();
    toast(silent ? 'Annulé' : `« ${before.title} » a été supprimé`, silent ? null : () => inTurn(() => save({ ...before, rev: 0 })));
  } catch (err) {
    toast(err.message);
  }
  redraw();
}

let toastTimer;
function toast(message, undo) {
  const el = $('#toast');
  // An open dialog blocks the rest of the page, so the message has to be inside it for Undo to work.
  ($('dialog[open]') ?? document.body).append(el);
  el.replaceChildren(message);
  if (undo) {
    const b = document.createElement('button');
    b.textContent = 'Annuler';
    b.onclick = () => (el.classList.remove('on'), undo());
    el.append(b);
  }
  el.classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('on'), undo ? 8000 : 6000);
}

// ---------- Drawing books ----------

const COLOURS = [['#1f3fbf', '#fff'], ['#c8102e', '#fff'], ['#f2c230', '#2a1020'], ['#0f6b5c', '#fff'], ['#f6efe2', '#2a1020'], ['#3a1a2e', '#f3a797'], ['#e8622c', '#2a1020'], ['#7b2d8b', '#fff'], ['#8ec5d6', '#2a1020'], ['#c9bd8f', '#2a1020'], ['#ef8fa8', '#2a1020']];
// The colours offered for a book: [colour, name].
const SPINES = [...COLOURS.map(([c], i) => [c, ['Bleu', 'Rouge', 'Jaune', 'Vert', 'Crème', 'Prune', 'Orange', 'Violet', 'Bleu clair', 'Sable', 'Rose'][i]]), ['#17161a', 'Noir'], ['#3d3c42', 'Gris foncé']];
const INKS = [['#ffffff', 'Blanc'], ['#17161a', 'Noir'], ['#ff4b4b', 'Rouge'], ['#ff8a3d', 'Orange'], ['#ffd23f', 'Jaune'], ['#5fd068', 'Vert'], ['#45d0c8', 'Turquoise'], ['#5aa9ff', 'Bleu'], ['#b78bff', 'Violet'], ['#ff8fc0', 'Rose'], ['#c9a44c', 'Doré'], ['#b9b9c0', 'Gris clair']];
// Black or white text, whichever is easier to read on this colour.
function textOn(colour) {
  const [r, g, b] = [1, 3, 5].map((i) => (parseInt(colour.slice(i, i + 2), 16) / 255) ** 2.2);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.2 ? '#2a1020' : '#fff';
}
// The look comes from the title, so a book looks the same every time. Its owner can choose another colour.
function look(b) {
  let h = 2166136261;
  for (const c of b.title + b.authors) h = Math.imul(h ^ c.charCodeAt(), 16777619) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 2246822519) >>> 0;
  const [c, t] = b.colour ? COLOURS.find((x) => x[0] === b.colour) ?? [b.colour, textOn(b.colour)] : COLOURS[h % COLOURS.length];
  return { c, t: b.ink || t, font: (h >>> 8) % 3, band: (h >>> 12) % 4, height: Math.max(148 + ((h >>> 16) % 48), Math.min(200, 44 + b.title.length * 8)), width: Math.round(Math.min(62, Math.max(26, (b.pages ?? 280) / 11))) };
}
function spine(b, read, flat) {
  const l = look(b);
  return `<button class="spine f${l.font} d${l.band}${l.width > 41 ? ' wide' : ''}${flat ? ' flat' : ''}" data-open="${esc(b.id)}" data-end="${esc(read?.end)}" aria-label="${esc(b.title)}${b.authors ? `, ${esc(b.authors)}` : ''}" style="--w:${l.width}px;--h:${l.height}px;--c:${l.c};--t:${l.t}"><i></i><span>${esc(b.title)}</span><i></i></button>`;
}
function cover(b) {
  const l = look(b);
  return `<div class="cover" style="--c:${l.c};--t:${l.t}"><div aria-hidden="true">${esc(b.title)}<small>${esc(b.authors)}</small></div>${b.cover ? `<img src="${esc(b.cover)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : ''}</div>`;
}
// A cover that doesn't load, or a one-pixel placeholder, leaves the drawn cover visible.
document.addEventListener('error', (e) => e.target.matches?.('.cover img') && e.target.remove(), true);
document.addEventListener('load', (e) => e.target.matches?.('.cover img') && e.target.naturalWidth < 10 && e.target.remove(), true);

// Cats that changed places since the page was opened: each cat → the one that is where it was.
const walked = {};
const dayNumber = () => Math.floor(Date.parse(today()) / 86400000);
const catPlaces = (n) => placeCats(n, dayNumber(), night()).map((p) => ({ ...p, tops: p.tops.map((c) => walked[c] ?? c), beside: walked[p.beside] ?? p.beside }));
const bookcase = (inside, year, cats, got = []) => `<div class="case">${decorate(year + dayNumber(), got, seasonOf(today()), cats, night())}<ul>${inside}${plant(seasonOf(today()))}</ul></div>`;
const spines = (items, year) => arrange(items, (b) => look(b).width).map((pile) => (pile.length > 1 ? `<li class="lying">${pile.map((x) => spine(x.book, x.read, true)).join('')}</li>` : `<li>${spine(pile[0].book, pile[0].read)}</li>`)).join('') + (items.length > 2 ? bookend(year) : '');
// A book in progress lies open on a book stand. The pages already read pile up on the left, and the bookmark is between
// them and the others.
function stand(b) {
  const pages = progress(b), { percent } = pages, l = look(b);
  return `<li class="reading"><button class="stand" data-open="${esc(b.id)}" aria-label="En cours : ${esc(b.title)}, ${place(b)}" style="--c:${l.c};--read:${(1 + percent * 0.09).toFixed(1)}px;--left:${(10 - percent * 0.09).toFixed(1)}px">
    <span class="open"><span class="page">${cover(b)}</span><span class="page"><b>${percent}&nbsp;%</b>${b.pages && pages.of === b.pages ? `<small>Page ${pages.p}<br>sur ${pages.of}</small>` : ''}</span><i class="ribbon"></i></span>${STAND}</button></li>`;
}
const STAND = '<svg viewBox="0 0 150 46" aria-hidden="true"><path d="M68 0h14v36H68z" fill="#a86d35"/><path d="M34 46q3-14 34-14h14q31 0 34 14z" fill="#c98b4e"/><path d="M8 3h134q4 0 4 5t-4 5H8q-4 0-4-5t4-5z" fill="#dba266"/><path d="M8 9.5h135q-1 3.5-4 3.5H8q-2 0-3-3.5z" fill="#a86d35"/></svg>';
const inProgress = () => by('reading').sort((a, b) => (openRead(b)?.log.at(-1)?.d ?? openRead(b)?.start ?? '').localeCompare(openRead(a)?.log.at(-1)?.d ?? openRead(a)?.start ?? ''));
const feats = () => yearFeats([...books.values()], new Date().getFullYear(), today());
// Every decoration earned, on all shelves.
const rewards = () => feats().flatMap((f) => earned(f).map((r) => ({ ...r, year: f.year, key: `${f.year} ${r.id}` })));

// The bookend and the plant stand beside the last book. One that would need a shelf of its own is left out.
// A cat with no room beside the bookcase, as on phones, goes next to the plant, or else on top.
function tidy() {
  document.documentElement.dataset.season = seasonOf(today());
  document.documentElement.toggleAttribute('data-night', night());
  const ends = [...document.querySelectorAll('.bookend, .plant')];
  for (const p of ends) p.classList.remove('off');
  for (const p of ends) p.classList.toggle('off', p.offsetTop > [...p.parentElement.children].findLast((x) => !ends.includes(x) && !(p.matches('.bookend') && x.matches('.reading'))).offsetTop + 20);
  for (const c of document.querySelectorAll('.beside')) {
    const shelf = c.parentElement, plant = $('.plant', shelf), end = plant.offsetLeft + plant.offsetWidth;
    const out = shelf.getBoundingClientRect().right + 116 > shelf.parentElement.getBoundingClientRect().right;
    const inside = out && !plant.matches('.off') && end + 116 <= shelf.clientWidth;
    c.classList.toggle('inside', inside);
    c.classList.toggle('off', out && !inside);
    c.style.left = inside ? `${end}px` : '';
    $('.spare', shelf)?.classList.toggle('off', !out || inside);
  }
}
addEventListener('resize', tidy);
const retheme = () => setTheme() && (me ? inTurn(redraw) : tidy());
dark.addEventListener('change', retheme);
document.addEventListener('visibilitychange', () => document.hidden || retheme()); // the browser's own darkening has no event
setInterval(retheme, 60_000); // for the hour

// Stroking a cat makes it purr. Now and then it rolls over instead, or changes places with another cat.
function pet(el) {
  const strokes = (el.strokes = (el.strokes ?? 0) + 1), top = el.dataset.pet === 'top';
  const other = strokes % 3 === 0 && el.dataset.pet !== 'pile' && swap(el);
  const mood = strokes % 3 === 2 && top ? 'roll' : 'purr';
  if (other) return;
  clearTimeout(el.timer);
  el.innerHTML = `${catDrawing(el.dataset, mood)}<span class="purr" role="status">${mood === 'roll' ? 'Miaou !' : 'Ronron…'}</span>${'<i class="heart" aria-hidden="true">♥</i>'.repeat(3)}`;
  navigator.vibrate?.([25, 50, 25, 50, 25]);
  el.timer = setTimeout(() => (el.innerHTML = catDrawing(el.dataset)), 2200);
}
// Lets a cat change places with the nearest other one, so that both are likely to be on the screen.
function swap(el) {
  const y = (x) => x.getBoundingClientRect().top, a = el.dataset.coat;
  const b = [...document.querySelectorAll('.pet')].filter((x) => x.offsetWidth && x !== el).sort((p, q) => Math.abs(y(p) - y(el)) - Math.abs(y(q) - y(el)))[0]?.dataset.coat;
  if (!b) return false;
  const from = (coat) => Object.keys(walked).find((k) => walked[k] === coat) ?? coat, [p, q] = [from(a), from(b)];
  walked[p] = b;
  walked[q] = a;
  for (const x of document.querySelectorAll('.pet')) {
    if (![a, b].includes(x.dataset.coat)) continue;
    const coat = x.dataset.coat === a ? b : a;
    clearTimeout(x.timer);
    x.strokes = 0;
    x.dataset.coat = coat;
    x.setAttribute('aria-label', `Caresser ${calls(coat)}`);
    x.innerHTML = catDrawing(x.dataset);
    x.classList.remove('arrives');
    void x.offsetWidth; // starts the animation again
    x.classList.add('arrives');
  }
  return true;
}

const dates = (r) => (r?.end ? (r.start ? `Du ${nice(r.start)} au ${nice(r.end)}` : `Terminé le ${nice(r.end)}`) : r?.start ? `Commencé le ${nice(r.start)}` : '');
const already = (b) => `Déjà lu ${timesRead(b) > 1 ? `${timesRead(b)} fois` : 'une fois'}`;
// Moving a book this way can also be done offline.
const canMove = (from, to) => isForward(from, to) || (from === 'read' && to === 'reading');
const place = (b) => {
  const { p, of, percent } = progress(b);
  return b.pages && of === b.pages ? `Page ${p} sur ${of}, ${percent} %` : `${percent} %`;
};

// When a borrowed book has to be back at the library, or nothing for the other books.
function dueLine(b) {
  if (!b.due) return '';
  const n = daysLeft(b.due, today()), when = n < 0 ? `en retard de ${many(-n, 'jour')}` : ['aujourd’hui', 'demain'][n] ?? `dans ${n} jours`;
  return `<p class="due${n < 0 ? ' error' : ''}">À rendre le ${nice(b.due)}, ${when}</p>`;
}
const returnButton = (b) => `<button data-returned="${esc(b.id)}" aria-label="Rendu : ${esc(b.title)}"${offline ? ' disabled' : ''}>Rendu</button>`;
const loan = (b) => (b.due ? dueLine(b) + returnButton(b) : '');
function toReturn() {
  const list = borrowed([...books.values()]);
  return list.length ? `<section class="loans"><h2>À rendre à la bibliothèque</h2><ul>${list.map((b) => `<li><div><h3><button data-open="${esc(b.id)}">${esc(b.title)}</button></h3>${dueLine(b)}</div>${returnButton(b)}</li>`).join('')}</ul></section>` : '';
}

// Whether the communal library has a book to read on its shelves, or nothing if it doesn't have it.
function libraryLine(b, more = '') {
  const l = b.status === 'toread' && !b.due && library[b.isbn];
  return l ? `<p class="${l.free ? 'free' : 'soft'}">${l.free ? 'Disponible à la bibliothèque' : `À la bibliothèque : ${esc(l.status)}`}${more && ` (${more})`}</p>` : '';
}
const LIBRARY = 'https://abcdelatour.ch/NetBiblio/search/simple/submitstartpage?Request.SearchField=W&Request.SearchTerm=';
const libraryLink = (b) => (b.isbn ? `<p class="lookup"><a href="${esc(LIBRARY + b.isbn)}" target="_blank" rel="noopener noreferrer">Chercher dans le catalogue de l’ABCDé</a></p>` : '');

// ---------- Views ----------

const VIEWS = {
  read() {
    const thisYear = new Date().getFullYear(), list = shelves([...books.values()], thisYear), all = feats(), cats = catPlaces(list.length);
    return list.map(({ year, items }, i) => {
      const { pages } = all[i], got = earned(all[i]).map((r) => r.id), stands = year === thisYear ? inProgress().map(stand).join('') : '';
      return `<section class="year"><div class="info"><h2${year ? '' : ' class="long"'}>${year ?? 'Année inconnue'}</h2><p>${many(items.length, 'livre')}</p>${pages ? `<p>${many(pages, 'page')}</p>` : ''}${year ? '' : '<p class="soft">Ouvre un livre pour ajouter la date à laquelle tu l’as terminé.</p>'}${year ? `<button class="link" data-rewards="${year}">${got.length} sur ${many(REWARDS.length, 'décoration')}</button>` : ''}</div>
      ${bookcase(spines(items, year ?? 0) + stands || `<li class="bare">Cette étagère se remplira avec les livres terminés en ${year}.</li>`, year ?? 0, cats[i], got)}</section>`;
    }).join('');
  },
  reading() {
    const list = inProgress();
    if (!list.length) return toReturn() + empty('Aucune lecture en cours', 'Commence un livre de ta liste À lire, ou cherche un livre ci-dessus.');
    return `${toReturn()}<ul class="cards">${list.map((b) => `<li class="card">${cover(b)}<div class="in"><h3><button data-open="${esc(b.id)}">${esc(b.title)}</button></h3><p class="soft">${esc(b.authors)}</p>${b.series ? `<p class="soft">${esc(tome(b))}</p>` : ''}${isAgain(b) ? `<p class="soft">Relecture (${timesRead(b) + 1}e lecture)</p>` : ''}
      <div class="bar"><i style="width:${progress(b).percent}%"></i></div><p>${place(b)}</p>${dueLine(b)}${stepper(b, 'c')}</div></li>`).join('')}</ul>`;
  },
  toread() {
    const list = by('toread').sort((a, b) => (b.added ?? '').localeCompare(a.added ?? '') || a.title.localeCompare(b.title, 'fr'));
    if (!list.length) return empty('Aucun livre à lire pour l’instant', 'Tape ci-dessus le titre d’un livre, ou l’ISBN qui se trouve au dos, pour l’ajouter.');
    const pile = (items) => `<ul class="pile">${items.map((b) => `<li>${cover(b)}${b.series && b.volume != null ? `<p class="tome">Tome ${decimal(b.volume)}</p>` : ''}<h3><button data-open="${esc(b.id)}">${esc(b.title)}</button></h3><p class="soft">${esc(b.authors)}</p>${isAgain(b) ? `<p class="soft">${already(b)}</p>` : ''}${dueLine(b)}${libraryLine(b)}<button class="go" data-status="reading" data-id="${esc(b.id)}">${isAgain(b) ? 'Relire' : 'Commencer'}</button></li>`).join('')}</ul>`;
    const group = (key, title, count, items) => `<details class="group" data-group="${esc(key)}"${closed.has(key) ? '' : ' open'}><summary><h2>${title}</h2><span class="soft">${count}</span></summary>${pile(items)}</details>`;
    const names = seriesNames(list), alone = list.filter((b) => !b.series);
    if (!names.length) return pile(list);
    return names.map((name) => {
      const all = inSeries([...books.values()], name), n = (s) => all.filter((b) => b.status === s).length;
      return group(name.trim().toLowerCase(), esc(name), [`${n('toread')} à lire`, n('reading') && `${n('reading')} en cours`, n('read') && many(n('read'), 'lu')].filter(Boolean).join(', '), all.filter((b) => b.status === 'toread'));
    }).join('') + (alone.length ? group('', 'Hors série', `${alone.length} à lire`, alone) : '');
  },
  stats() {
    const now = new Date().getFullYear(), all = [...books.values()], days = readingDays(all, today());
    if (![...books.values()].some(timesRead)) return empty('Pas encore de statistiques', 'Elles apparaîtront ici dès que tu auras terminé un livre.');
    const years = [...new Set([...readingStats(all, null, now).years, ...[...days.keys()].map((d) => +d.slice(0, 4))])].sort((a, b) => b - a);
    const year = statYear === 0 || years.includes(statYear) ? statYear : years[0] ?? 0;
    const s = readingStats(all, year || null, now);
    const run = readingStreak(all, today());
    const long = (at) => (year ? `${MONTHS[at - 1]} ${year}` : String(at));
    const tile = (label, value, note) => `<div class="tile"><h3>${label}</h3><p class="figure">${value}</p>${note ? `<p class="soft">${note}</p>` : ''}</div>`;
    const shown = s.authors.slice(0, 10), rest = s.authors.length - shown.length, top = shown[0]?.books;
    const per = year ? 'par mois' : 'par année';
    const read = (at) => [...days.keys()].filter((d) => d.startsWith(year ? `${year}-${String(at).padStart(2, '0')}-` : `${at}-`)).length;
    const left = [
      s.noPages && `${many(s.noPages, 'livre')} sans nombre de pages ${s.noPages < 2 ? 'manque' : 'manquent'} dans les pages lues.`,
      s.undated && `${many(s.undated, 'livre lu', 'livres lus')} sans date de fin ${s.undated < 2 ? 'manque' : 'manquent'} ici${year ? '' : ', sauf dans les auteurs'}.`,
    ].filter(Boolean);
    return `<div class="stats"><h2>Statistiques</h2>
      <div class="tiles">${tile('Jours de lecture d’affilée', many(run.current, 'jour'), run.today ? 'Tu as lu aujourd’hui' : run.current ? 'Enregistre ta page aujourd’hui pour continuer' : 'Enregistre ta page pour commencer')}${tile('Record', many(run.longest, 'jour'), run.current && run.current === run.longest ? 'C’est maintenant&nbsp;!' : '')}</div>
      <div class="period"><label class="lang">Période <select id="stat-year">${years.map((y) => `<option value="${y}"${y === year ? ' selected' : ''}>${y}</option>`).join('')}<option value="0"${year ? '' : ' selected'}>Toutes les années</option></select></label>${year && s.books ? `<button class="main" data-review="${year}">Bilan ${year} en PDF</button>` : ''}</div>
      <div class="tiles">${tile('Livres lus', count(s.books), s.again ? `Dont ${many(s.again, 'relecture')}` : '')}${tile('Pages lues', count(s.pages))}${tile('Temps moyen pour finir un livre', s.days ? many(s.days < 10 ? Math.round(s.days * 10) / 10 : Math.round(s.days), 'jour') : '–', s.timed ? `Sur ${many(s.timed, 'lecture')} avec une date de début` : 'Aucune lecture avec une date de début')}</div>
      ${year ? squares(days, year) : ''}
      <div class="graphs">${chart(`Livres lus ${per}`, s.bars, 'books', 'livre', long)}${chart(`Pages lues ${per}`, s.bars, 'pages', 'page', long)}
      ${shown.length ? `<section class="graph"><h3>Auteurs les plus lus</h3><ol class="authors">${shown.map((a) => `<li><span>${esc(a.name)}</span><i style="--n:${a.books / top}"></i><b>${a.books}<span class="hide"> ${a.books < 2 ? 'livre' : 'livres'}</span></b></li>`).join('')}</ol>${rest ? `<p class="soft">Et ${many(rest, 'autre auteur', 'autres auteurs')}</p>` : ''}</section>` : ''}</div>
      <details id="stat-table"${statTable ? ' open' : ''}><summary>Voir les chiffres</summary><table><thead><tr><th scope="col">${year ? 'Mois' : 'Année'}</th><th scope="col">Livres</th><th scope="col">Pages</th><th scope="col">Jours de lecture</th></tr></thead><tbody>${s.bars.map((b) => `<tr><th scope="row">${long(b.at)}</th><td>${count(b.books)}</td><td>${count(b.pages)}</td><td>${count(read(b.at))}</td></tr>`).join('')}</tbody></table></details>
      <p class="soft">Un livre compte, avec toutes ses pages, à la date où tu l’as terminé.${left.length ? ` ${left.join(' ')}` : ''}</p></div>`;
  },
};
const MONTHS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
// The reading calendar: one square a day, darker with more pages. The two halves of the year stand side by side,
// or one above the other on a phone.
const WEEKDAYS = ['L', '', 'M', '', 'V', '', ''], SHORT = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
const legendFor = (weeks) => [[0, 'Pas de lecture'], [1, 'Moins de 25 pages'], [2, '25 à 49'], [3, '50 à 99'], [4, '100 ou plus'], ...(weeks.flat().some((d) => d?.level === null) ? [[null, 'Pages inconnues']] : [])].map(([level, label]) => ({ level, label }));
const readingDaysIn = (weeks) => many(weeks.flat().filter((d) => d && d.level !== 0).length, 'jour de lecture', 'jours de lecture');
function squares(days, year) {
  const weeks = calendar(days, year, today()), half = Math.ceil(weeks.length / 2);
  const part = (list) => `<div class="weeks" style="--n:${list.length}"><div class="week" aria-hidden="true"><small></small>${WEEKDAYS.map((d) => `<small>${d}</small>`).join('')}</div>${list.map((week) => {
    const first = week.find((d) => d?.day.endsWith('-01'));
    return `<div class="week"><small>${first ? SHORT[+first.day.slice(5, 7) - 1] : ''}</small>${week.map((d) => (d ? `<i class="l${d.level ?? 'x'}${d.later ? ' later' : ''}"${d.later ? '' : ` data-day="${d.day}" data-n="${d.pages ?? ''}"`}></i>` : '<i></i>')).join('')}</div>`;
  }).join('')}</div>`;
  const legend = legendFor(weeks);
  return `<section class="graph days"><h3>Calendrier de lecture</h3><div class="halves" role="img" aria-label="${readingDaysIn(weeks)} en ${year}. Les nombres par mois sont dans « Voir les chiffres ».">${part(weeks.slice(0, half))}${part(weeks.slice(half))}</div>
    <p class="legend">${legend.map((l) => `<span><i class="l${l.level ?? 'x'}"></i>${l.label}</span>`).join('')}</p>
    <p class="soft">${readingDaysIn(weeks)} en ${year}. Les pages comptent le jour où tu les enregistres.${legend.at(-1).level === null ? ' Un livre terminé sans progression enregistrée laisse un jour aux pages inconnues.' : ''}</p></section>`;
}
// One column for each month or year. Hovering, tapping or tabbing to a column shows its number.
function chart(title, bars, key, unit, long) {
  const most = Math.max(...bars.map((b) => b[key]));
  // The step between the lines is 1, 2 or 5, or one of these with zeros. There are at most 4 lines.
  const ten = 10 ** Math.floor(Math.log10(Math.max(1, most / 4)));
  const step = [1, 2, 5, 10].map((n) => n * ten).find((n) => n * 4 >= most), lines = Math.max(1, Math.ceil(most / step)), top = step * lines;
  const every = Math.ceil(bars.length / 12); // with many years, only some of them fit under the columns
  const short = (at) => (at > 12 ? at : MONTHS[at - 1][0].toUpperCase());
  return `<section class="graph"><h3>${title}</h3><div class="plot"><div class="axis" aria-hidden="true">${Array.from({ length: lines + 1 }, (_, i) => `<span style="--y:${i / lines}">${count(i * step)}</span>`).join('')}</div>
    <div class="cols">${bars.map((b, i) => `<button type="button" class="col${i * 2 >= bars.length ? ' end' : ''}" aria-label="${long(b.at)} : ${many(b[key], unit)}"><i style="--n:${b[key] / top}"></i><small aria-hidden="true">${(bars.length - 1 - i) % every ? '' : short(b.at)}</small><span class="tip" aria-hidden="true"><b>${many(b[key], unit)}</b> ${long(b.at)}</span></button>`).join('')}</div></div></section>`;
}
const tome = (b) => (b.series ? `${b.series}${b.volume != null ? `, tome ${decimal(b.volume)}` : ''}` : '');
const by = (status) => [...books.values()].filter((b) => b.status === status);
const empty = (title, hint) => `<div class="empty"><h2>${title}</h2><p>${hint}</p>${books.size ? '' : '<p>Tu viens de StoryGraph ? Importe tes livres depuis Compte.</p>'}</div>`;
const stepper = (b, where) => `<form class="step" data-progress="${esc(b.id)}"><input id="${where}-${esc(b.id)}" name="p" type="number" inputmode="numeric" min="0" max="${b.pages ?? 100}" required placeholder="${b.pages ? 'Page' : '%'}" aria-label="${b.pages ? 'Page où tu en es' : 'Pourcentage lu'}"><button class="main">Enregistrer</button><button type="button" data-status="read" data-id="${esc(b.id)}">Terminé</button></form>`;

const view = () => (Object.hasOwn(VIEWS, location.hash.slice(1)) ? location.hash.slice(1) : 'read');

function redraw() {
  if (!me) return;
  $('#top').hidden = false;
  document.querySelectorAll('nav a').forEach((a) => (a.hash.slice(1) === view() ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current')));
  for (const s of Object.keys(STATUSES)) $(`#n-${s}`).textContent = s === 'read' ? [...books.values()].filter(timesRead).length : by(s).length; // a book being read again still counts as read
  const n = new Set(queue.map((s) => s.id)).size, kept = n && `La progression de ${many(n, 'livre')} est gardée sur cet appareil et sera envoyée`;
  $('#net').hidden = !offline && !n;
  $('#net').textContent = offline ? `Hors ligne. ${n ? `${kept} au retour de la connexion.` : 'Tu peux noter ta progression : elle sera envoyée au retour de la connexion.'}` : n ? `${kept} dès que possible.` : '';
  $('#scan').hidden = !reader || offline;
  $('#main').innerHTML = $('#q').value.trim() ? results() : VIEWS[view()]();
  tidy();
  $('#peek').hidden = true;
  if ($('#book').open) details(books.get($('#book').dataset.id));
}

// For changes that don't come from the person: a page number being typed stays.
function redrawQuietly() {
  if (!me) return;
  const el = document.activeElement, typed = el.matches('#main input') && el.value;
  redraw();
  const now = typed && document.getElementById(el.id);
  if (now) (now.value = typed), now.focus({ preventScroll: true });
}

// ---------- Search and adding ----------

// One list of books to add, from the shared library or from the catalogues.
const offers = (list) => {
  const have = new Set([...books.values()].map((b) => b.isbn));
  return `<ul class="cards">${list.map((b) => `<li class="card" data-isbn="${esc(b.isbn)}">${cover(b)}<div class="in"><h3>${esc(b.title)}</h3><p class="soft">${esc(b.authors)}</p>${b.series ? `<p class="soft">${esc(tome(b))}</p>` : ''}<p>${[b.pages && many(b.pages, 'page'), esc(b.published)].filter(Boolean).join(', ')}</p><p class="soft">ISBN ${esc(b.isbn)}</p>${have.has(b.isbn) ? '<p><b>Déjà dans tes livres</b></p>' : `<div class="acts">${Object.entries(STATUSES).map(([k, v]) => `<button data-add="${k}" data-pick="${esc(b.isbn)}">${v}</button>`).join('')}</div>`}</div></li>`).join('')}</ul>`;
};
const sharedBooks = (q) => (shared?.q === q && shared.books) || [];

// The books found by title in the online catalogues, or the button that starts that search.
const languages = () => `<label class="lang">Langue <select id="lang">${[...Object.entries(LANGS).map(([k, [name]]) => [k, name]), ['', 'Toutes']].map(([k, name]) => `<option value="${k}"${k === lang ? ' selected' : ''}>${name}</option>`).join('')}</select></label>`;
function others(q) {
  if (titles?.q !== q) return q.length < 3 ? '<p>Tape au moins 3 lettres.</p>' : `<div class="acts">${languages()}<button class="main" data-titles>Chercher « ${esc(q)} » dans les catalogues</button></div>`;
  if (titles.state === 'wait') return `${languages()}<p>Recherche dans les catalogues…</p>`;
  if (titles.state === 'error') return `<h2>La recherche n’a pas fonctionné</h2>${languages()}<p>${esc(titles.message)}</p>`;
  const here = new Set(sharedBooks(q).map((b) => b.isbn));
  const list = titles.books.filter((b) => !here.has(b.isbn));
  if (!list.length && here.size) return `<h2>Rien de plus dans les catalogues</h2>${languages()}`;
  if (!list.length) return `<h2>Aucun livre trouvé dans les catalogues</h2>${languages()}<p>Essaie avec moins de mots, avec le nom de l’auteur, avec l’ISBN${lang ? ', ou dans toutes les langues' : ''}.</p>`;
  return `<h2>Dans les catalogues</h2>${languages()}${offers(list)}`;
}

async function searchTitles() {
  const q = $('#q').value.trim();
  if (offline || q.length < 3 || parseIsbn(q) || (titles?.q === q && titles.state !== 'error')) return;
  const mine = (titles = { q, state: 'wait' });
  redraw();
  try {
    Object.assign(mine, { state: 'ok', books: (await api(`search?q=${encodeURIComponent(q)}&lang=${lang}`)).books });
  } catch (err) {
    Object.assign(mine, { state: 'error', message: err.message });
  }
  if (titles === mine) redraw();
}

function results() {
  const q = $('#q').value.trim();
  const isbn = parseIsbn(q);
  const words = fold(q).split(' ');
  const mine = [...books.values()].filter((b) => (isbn ? b.isbn === isbn : words[0] && words.every((w) => fold(`${b.title} ${b.authors} ${b.isbn} ${b.series ?? ''}`).includes(w))));
  const own = mine.slice(0, 60).map((b) => `<li class="card">${cover(b)}<div class="in"><h3><button data-open="${esc(b.id)}">${esc(b.title)}</button></h3><p class="soft">${esc(b.authors)}</p><p>${STATUSES[b.status]}${isAgain(b) ? `, ${already(b).toLowerCase()}` : ''}</p>${dueLine(b)}</div></li>`).join('');
  let html = '';
  if (own) html = `<h2>${isbn ? 'Tu as déjà ce livre' : 'Dans tes livres'}</h2><ul class="cards">${own}</ul>`;
  else if (isbn && found?.isbn === isbn) {
    if (found.state === 'wait') html = '<p>Recherche de cet ISBN…</p>';
    if (found.state === 'ok') {
      const b = found.book;
      html = `<h2>Ajouter ce livre</h2><div class="card">${cover(b)}<div class="in"><h3>${esc(b.title)}</h3><p class="soft">${esc(b.authors)}</p>${b.series ? `<p class="soft">${esc(tome(b))}</p>` : ''}<p>${[b.pages && many(b.pages, 'page'), esc(b.published)].filter(Boolean).join(', ')}</p><div class="acts">${Object.entries(STATUSES).map(([k, v]) => `<button data-add="${k}"${k === 'toread' ? ' class="main"' : ''}>${v}</button>`).join('')}</div></div></div>`;
    }
    if (found.state === 'none') html = `<h2>Aucun livre trouvé pour ${esc(isbn)}</h2><p>Ajoute-le avec son ISBN seul, et la Bibliothèque nationale de France sera consultée la nuit prochaine pour le compléter. Tu peux aussi l’ajouter à la main.</p><div class="acts">${Object.entries(STATUSES).map(([k, v]) => `<button data-add="${k}">${v}</button>`).join('')}</div>`;
    if (found.state === 'error') html = `<h2>La recherche n’a pas fonctionné</h2><p>${esc(found.message)}</p>`;
  } else if (/^[\d\s-]{9,}[\dx]?$/i.test(q)) html = '<h2>Cet ISBN n’est pas complet</h2><p>Il a 10 ou 13 chiffres. Vérifie qu’il n’en manque pas et qu’aucun n’est inversé.</p>';
  if (offline) return `<div class="found">${own ? html : '<h2>Aucun de tes livres ne correspond</h2>'}<p>Hors ligne, seuls tes livres sont cherchés. Pour en ajouter un, attends le retour de la connexion.</p></div>`;
  if (!isbn && !/^[\d\s-]{9,}[\dx]?$/i.test(q)) {
    if (sharedBooks(q).length) html += `<h2>Dans la bibliothèque partagée</h2>${offers(shared.books)}`;
    html += others(q);
  }
  if (!own && found?.state !== 'wait' && !(found?.state === 'ok' && isbn) && (isbn || titles?.q !== q || titles.state !== 'wait')) html += '<div class="acts"><button data-manual>Ajouter un livre à la main</button></div>';
  return `<div class="found">${html}</div>`;
}

// Looks in the shared library while someone types. It answers fast, because no catalogue outside is asked.
async function searchShared(q) {
  if (q.length < 3 || (shared?.q === q && shared.lang === lang)) return;
  const mine = (shared = { q, lang });
  try {
    const { books: list } = await api(`known?q=${encodeURIComponent(q)}&lang=${lang}`);
    // Books that this person has are under "Dans tes livres". One added from this list later stays in it.
    const have = new Set([...books.values()].map((b) => b.isbn));
    mine.books = list.filter((b) => !have.has(b.isbn));
  } catch {
    if (shared === mine) shared = null; // the catalogues can still be searched, and typing tries again
  }
  await press; // see inTurn()
  if (shared === mine && mine.books.length) redraw();
}

// Something shared from another app arrives as /?title=…&text=…&url=…, see share_target in manifest.json.
// It waits here until the books are loaded, also while someone signs in first.
const params = new URLSearchParams(location.search);
let handedOver = ['title', 'text', 'url'].some((k) => params.get(k)) ? sharedSearch(Object.fromEntries(params)) : null;
if (location.search) history.replaceState(null, '', location.pathname + location.hash);
function openShared() {
  if (handedOver === null) return;
  const text = handedOver;
  handedOver = null;
  if (!text) return toast('Ce partage ne contient ni ISBN ni titre. Copie l’ISBN du livre, puis partage-le ou colle-le ici.');
  $('#q').value = text;
  search();
  searchTitles(); // does nothing for an ISBN
}

let typing;
async function search() {
  redraw();
  const q = $('#q').value.trim(), isbn = parseIsbn(q);
  clearTimeout(typing);
  if (offline) return;
  if (!isbn && !/^[\d\s-]+$/.test(q)) return void (typing = setTimeout(searchShared, 200, q));
  if (!isbn || found?.isbn === isbn || [...books.values()].some((b) => b.isbn === isbn)) return;
  typing = setTimeout(async () => {
    const mine = (found = { isbn, state: 'wait' });
    redraw();
    try {
      const b = (await api(`lookup?isbn=${isbn}`)).found[isbn];
      Object.assign(mine, b ? { state: 'ok', book: newBook({ ...b, title: b.title.slice(0, 300), authors: b.authors.slice(0, 300), published: b.published.slice(0, 40) }, today()) } : { state: 'none' });
    } catch (err) {
      Object.assign(mine, { state: 'error', message: err.message });
    }
    redraw();
    if (mine.state === 'error') found = null; // so that typing it again tries again
  }, 250);
}

// Reads the barcode on the back of a book with the browser's own reader. Chrome on Android has one. Browsers
// without it, such as Safari and Firefox, don't get the button.
let reader = null;
async function prepareScan() {
  if (globalThis.demoFetch || !globalThis.BarcodeDetector || !navigator.mediaDevices?.getUserMedia) return;
  if (!(await BarcodeDetector.getSupportedFormats()).includes('ean_13')) return;
  reader = new BarcodeDetector({ formats: ['ean_13'] });
  $('#scan').hidden = false;
}
prepareScan().catch(() => { });

async function scan() {
  const d = $('#camera');
  $('.box', d).innerHTML = '<div class="sheet"><button class="close" data-close>Fermer</button><h2>Scanner un livre</h2><video playsinline muted></video><p role="status">Autorise la caméra si le navigateur le demande.</p></div>';
  const video = $('video', d), say = (text) => $('p', d).textContent !== text && ($('p', d).textContent = text);
  const on = () => d.open && video.isConnected;
  d.showModal();
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 720 } } });
    if (!on()) return;
    video.srcObject = stream;
    await video.play();
    say('Vise le code-barres au dos du livre.');
    while (on()) {
      const codes = (await reader.detect(video)).map((c) => c.rawValue);
      const isbn = codes.map(parseIsbn).find(Boolean);
      if (isbn && on()) {
        navigator.vibrate?.(60);
        d.close();
        $('#q').value = isbn;
        scrollTo(0, 0);
        return void search();
      }
      if (codes.length) say('Ce code n’est pas un ISBN. Celui d’un livre commence par 978 ou 979.');
      await new Promise((r) => setTimeout(r, 150));
    }
  } catch (err) {
    if (!on()) return; // closing the window while the camera starts also ends up here
    console.error(err);
    say({ NotAllowedError: 'La caméra est bloquée. Autorise-la pour ce site dans les réglages du navigateur, ou tape l’ISBN.', NotFoundError: 'Aucune caméra trouvée. Tape l’ISBN à la place.' }[err.name] ?? 'La caméra ne fonctionne pas. Ferme les autres applis qui l’utilisent, ou tape l’ISBN.');
  } finally {
    stream?.getTracks().forEach((t) => t.stop());
  }
}
$('#camera').addEventListener('close', () => (document.body.append($('#toast')), $('#camera .box').replaceChildren()));
document.addEventListener('visibilitychange', () => document.hidden && $('#camera').open && $('#camera').close());

// A search by title or author stays after adding a book, so that several can be added. One by ISBN is done.
const keepSearch = () => $('#q').value.trim() && !parseIsbn($('#q').value);

async function add(book, status) {
  // The new book also appears above, under "Dans tes livres". Scrolling by as much keeps the list in place.
  const card = () => $(`.found [data-isbn="${book.isbn}"]`)?.getBoundingClientRect().top;
  const top = card();
  const b = withStatus(book, status, today());
  if (!(await save(b, status === 'read' ? `Ajouté à ${today().slice(0, 4)}. Change la date si tu l’as lu avant.` : `Ajouté dans « ${STATUSES[status]} »`))) return;
  if (top !== undefined && card() !== undefined) scrollBy({ top: card() - top, behavior: 'instant' });
  if (status === 'read') show(b.id);
  if (keepSearch()) return;
  $('#q').value = '';
  found = null;
  if (view() === status) redraw();
  else location.hash = status;
}

// ---------- Book details ----------

function show(id) {
  const d = $('#book');
  if (!d.open) d.showModal();
  $('#peek').hidden = true;
  details(books.get(id));
  d.scrollTop = 0;
}

// While someone is typing in the book details, redrawing would interrupt them, so it waits.
const typingIn = (d) => d.contains(document.activeElement) && document.activeElement.matches('textarea, input:not([type=file], [type=color])');
let late = false;
const stops = (d) => [...d.querySelectorAll('button, input, select, textarea, summary')];

function details(b) {
  const d = $('#book');
  if (!b) return void d.close();
  if (d.dataset.id === b.id && $('.sheet', d) && typingIn(d)) return void (late = true);
  late = false;
  const focus = d.dataset.id === b.id ? stops(d).indexOf(document.activeElement) : -1;
  const openEdit = d.dataset.id === b.id && $('details', d)?.open;
  d.dataset.id = b.id;
  const open = openRead(b), later = offline ? ' later" inert' : '"'; // offline, only progress can be saved
  const facts = [['Série', tome(b)], ['Pages', b.pages], ['Parution', b.published], ['ISBN', b.isbn], ['Ajouté le', b.added && nice(b.added)]].filter((f) => f[1]);
  $('.box', d).innerHTML = `<div class="sheet"><button class="close" data-close>Fermer</button>
  <div class="hero">${cover(b)}<div class="in"><h2>${esc(b.title)}</h2><p class="soft">${esc(b.authors)}</p><dl class="facts">${facts.map(([k, v]) => `<dt>${k}</dt><dd>${esc(v)}</dd>`).join('')}</dl></div>
    <div class="seg" role="group" aria-label="Catégorie">${Object.entries(STATUSES).map(([k, v]) => `<button data-status="${k}" data-id="${esc(b.id)}" aria-pressed="${b.status === k}"${offline && b.status !== k && !canMove(b.status, k) ? ' disabled' : ''}>${v}</button>`).join('')}</div></div>
  ${b.status === 'read' ? `<div class="acts"><button class="main" data-status="reading" data-id="${esc(b.id)}">Relire ce livre</button></div>` : ''}${isAgain(b) ? `<div class="acts again"><span>${b.status === 'reading' ? `Relecture (${timesRead(b) + 1}e lecture)` : already(b)}</span><button data-unagain${offline ? ' disabled' : ''}>Ne plus relire</button></div>` : ''}${offline ? '<p class="soft">Hors ligne, tu peux noter ta progression, commencer ou terminer ce livre. Le reste attend le retour de la connexion.</p>' : ''}
  ${open ? `<section><h3>Progression</h3><div class="bar"><i style="width:${progress(b).percent}%"></i></div><p>${place(b)}</p>${stepper(b, 'd')}
    ${open.log.length ? `<ul class="log${later}>${open.log.toReversed().map((e) => `<li><span>${nice(e.d)}</span><span>${e.of === b.pages ? `Page ${e.p}` : `${Math.floor((e.p / e.of) * 100)} %`}</span><button class="link" data-unlog="${e.d}">Supprimer</button></li>`).join('')}</ul>` : ''}</section>` : ''}
  ${b.reads.length || b.status === 'read' ? `<section class="${later}><h3>${b.reads.length > 1 ? 'Lectures' : 'Dates'}</h3>${b.reads.map((r, i) => `<div class="dates"><label>Début<input type="date" id="start-${i}" data-read="${i}" name="start" value="${esc(r.start)}"></label>${r === open ? '<span></span>' : `<label>Fin<input type="date" id="end-${i}" data-read="${i}" name="end" value="${esc(r.end)}"></label>`}${r === open ? '' : `<button class="link" data-unread="${i}">Supprimer</button>`}</div>`).join('')}
    ${b.status === 'read' ? `<button data-again>${b.reads.length ? 'Ajouter une autre lecture' : 'Ajouter la date de fin'}</button>` : ''}</section>` : ''}
  <section class="${later}><h3>Emprunt à la bibliothèque</h3>${library[b.isbn] ? libraryLine(b, `vérifié le ${nice(library[b.isbn].checked.slice(0, 10))}`) : ''}${libraryLink(b)}<div class="dates"><label>À rendre le<input type="date" id="due" name="due" value="${esc(b.due)}"></label></div><div class="acts loan" id="loan">${loan(b)}</div></section>
  <section class="stack${later}><h3>Ton avis</h3><label>Note<select id="rating"><option value="">Sans note</option>${Array.from({ length: 20 }, (_, i) => 5 - i / 4).map((n) => `<option${n === b.rating ? ' selected' : ''} value="${n}">${decimal(n)} sur 5</option>`).join('')}</select></label>
    <label>Commentaires<textarea id="notes" rows="4">${esc(b.notes)}</textarea></label></section>
  <section class="stack${later}><h3>Série</h3><div class="two tomes"><label>Nom de la série<input id="series" list="all-series" value="${esc(b.series)}" maxlength="200" autocomplete="off"></label><label>Tome<input id="volume" inputmode="decimal" value="${b.volume == null ? '' : decimal(b.volume)}" maxlength="7" autocomplete="off"></label></div>
    <datalist id="all-series">${seriesNames([...books.values()]).map((s) => `<option value="${esc(s)}"></option>`).join('')}</datalist>${siblings(b)}</section>
  <section class="stack${later}><h3>Couleurs sur l’étagère</h3><div class="paint"><div inert><div class="case"><ul><li>${spine(b)}</li></ul></div></div><div class="stack">${palette(b, 'colour', 'Dos', SPINES)}${palette(b, 'ink', 'Titre', INKS)}</div></div></section>
  <details class="${later}${openEdit ? ' open' : ''}><summary>Modifier ou supprimer ce livre</summary>${fields(b)}</details></div>`;
  if (focus >= 0) stops(d)[focus]?.focus({ preventScroll: true });
}

// The buttons for one of a book's two colours: 'colour' for the spine, 'ink' for the title.
const palette = (b, which, label, list) => `<div role="group" aria-label="Couleur : ${label}"><h4>${label}</h4><div class="acts">${list.map(([c, name]) => `<button class="dab" data-paint="${which}" data-value="${c}" style="--c:${c}" aria-label="${name}" title="${name}" aria-pressed="${b[which] === c}"></button>`).join('')}
    <label class="own">Autre<input type="color" id="${which}" value="${b[which] || (which === 'ink' ? longHex(look(b).t) : look(b).c)}"></label>${b[which] ? `<button data-paint="${which}" data-value="">Automatique</button>` : ''}</div></div>`;
const longHex = (c) => (c.length === 4 ? `#${[...c.slice(1)].map((x) => x + x).join('')}` : c); // a colour field needs six digits

// The other books of the same series, in order.
function siblings(b) {
  const list = b.series ? inSeries([...books.values()], b.series) : [];
  if (list.length < 2) return '';
  const isRead = (x) => x.status === 'read', waits = (x) => x.status === 'toread' && isAgain(x), ids = (which) => list.filter(which).map((x) => x.id).join(' ');
  return `<ul class="log">${list.map((x) => `<li><span>${x.volume == null ? '' : `${decimal(x.volume)}. `}${x.id === b.id ? `<b>${esc(x.title)}</b>` : `<button class="link" data-open="${esc(x.id)}">${esc(x.title)}</button>`}</span><span>${STATUSES[x.status]}</span></li>`).join('')}</ul>${ids(waits).length ? `<div class="acts"><button data-series="stop" data-ids="${ids(waits)}">Ne plus relire la série</button></div>` : !list.some(isAgain) && ids(isRead).length ? `<div class="acts"><button data-series="again" data-ids="${ids(isRead)}">Relire la série</button></div>` : ''}`;
}

const fields = (b) => `<form class="fields" data-fields novalidate>
  <label>Titre<input id="f-title" name="title" value="${esc(b.title)}" maxlength="300"></label>
  <label>Auteur<input id="f-authors" name="authors" value="${esc(b.authors)}" maxlength="300"></label>
  <div class="two"><label>Pages<input id="f-pages" name="pages" type="number" inputmode="numeric" min="1" max="20000" value="${esc(b.pages)}"></label><label>Parution<input id="f-published" name="published" value="${esc(b.published)}" maxlength="40"></label></div>
  <div class="two"><label>ISBN<input id="f-isbn" name="isbn" inputmode="numeric" value="${esc(b.isbn)}"></label><label>Adresse de l’image de couverture<input id="f-cover" name="cover" type="url" value="${esc(b.cover)}" placeholder="https://"></label></div>
  <p class="soft">Si le livre a un ISBN, ces informations servent aussi aux autres comptes du site. Tes dates, ta note et tes commentaires restent privés.</p>
  <p class="error" role="alert"></p>
  <div class="acts"><button class="main">${b.rev ? 'Enregistrer' : 'Ajouter à ma liste'}</button>${b.rev ? '<button type="button" data-remove>Supprimer ce livre</button>' : ''}</div></form>`;

function manual() {
  const d = $('#book');
  d.dataset.id = '';
  const isbn = parseIsbn($('#q').value);
  $('.box', d).innerHTML = `<div class="sheet"><button class="close" data-close>Fermer</button><h2>Ajouter un livre à la main</h2>${fields(newBook({ isbn }, today()))}</div>`;
  d.showModal();
  $('#f-title').focus();
}

// ---------- Decorations ----------

const GOALS = { books: ['Livres lus dans l’année', 'livre'], month: ['Livres lus en un seul mois', 'livre'], pages: ['Pages lues dans l’année', 'page'], streak: ['Jours de lecture d’affilée', 'jour'] };
function showRewards(year) {
  const d = $('#rewards'), f = feats().find((x) => x.year === year);
  if (!f) return;
  $('.box', d).innerHTML = `<div class="sheet"><button class="close" data-close>Fermer</button><h2>Décorations ${year}</h2><p>Chaque année a les siennes. Elles apparaissent autour de son étagère dès que tu les gagnes.</p>
  ${Object.entries(GOALS).map(([of, [title, unit]]) => `<section><h3>${title}</h3><p>${of === 'month' || of === 'streak' ? 'Ton record' : 'Pour l’instant'} : ${many(f[of], unit)}</p><ul class="rewards">${REWARDS.filter((r) => r.of === of).map((r) => `<li${f[of] >= r.need ? '' : ' class="locked"'}><div class="icon" aria-hidden="true">${rewardIcon(r)}</div><b>${r.name}</b><span class="soft">${f[of] >= r.need ? `Gagné avec ${many(r.need, unit)}` : `À partir de ${many(r.need, unit)}`}</span></li>`).join('')}</ul></section>`).join('')}</div>`;
  d.showModal();
  d.scrollTop = 0;
}

// ---------- Year in review ----------

const PICKS = {
  first: ['Premier livre terminé', (v) => nice(v)],
  last: ['Dernier livre terminé', (v) => nice(v)],
  longest: ['Le plus long', (v) => many(v, 'page')],
  shortest: ['Le plus court', (v) => many(v, 'page')],
  fastest: ['Le plus vite lu', (v) => `En ${many(v, 'jour')}`],
  best: ['Le mieux noté', (v, ties) => `${decimal(v)} sur 5${ties ? `, comme ${many(ties, 'autre')}` : ''}`],
};
let pdf = null; // the file in the dialog
// The file is made before the buttons appear, because browsers only open their share menu right after a click.
async function showReview(year) {
  const d = $('#review'), all = [...books.values()], now = today(), s = readingStats(all, year, +now.slice(0, 4)), weeks = calendar(readingDays(all, now), year, now);
  const read = weeks.flat().filter((x) => x && x.level !== 0).length, run = yearFeats(all, year, now).find((f) => f.year === year).streak;
  const name = `Mon année de lecture ${year}`, sheet = (inside) => ($('.box', d).innerHTML = `<div class="sheet"><button class="close" data-close>Fermer</button><h2>Bilan ${year}</h2>${inside}</div>`);
  pdf = null;
  sheet('<p role="status">Préparation du PDF…</p>');
  d.dataset.year = year;
  d.showModal();
  try {
    const { drawReview, toPdf } = await import('./review.js');
    const canvas = await drawReview({
      heading: 'Mon année de lecture', year: String(year), note: now < `${year}-12-31` ? `jusqu’au ${nice(now)}` : '',
      figures: [[count(s.books), s.books < 2 ? 'livre lu' : 'livres lus'], [s.pages ? count(s.pages) : '–', s.pages === 1 ? 'page lue' : 'pages lues'], [count(read), read < 2 ? 'jour de lecture' : 'jours de lecture'], [count(run), `${run < 2 ? 'jour' : 'jours'} d’affilée, au mieux`]].map(([value, label]) => ({ value, label })),
      spines: shelves(all, year).find((x) => x.year === year).items.map(({ book }) => ({ ...look(book), title: book.title })),
      picks: yearReview(all, year).map(({ is, book, value, ties }) => ({ label: PICKS[is][0], title: book.title, author: book.authors, detail: PICKS[is][1](value, ties) })),
      days: { title: 'Calendrier de lecture', weeks, months: SHORT, weekdays: WEEKDAYS, legend: legendFor(weeks) },
      cats: placeCats(1, year)[0].tops.concat(placeCats(1, year)[0].beside).map((coat, i) => catDrawing({ pet: 'top', pose: (year + i) % 3, coat, worn: '', hat: '' })),
    });
    const file = new File([await toPdf(canvas, name)], `lectures-${year}.pdf`, { type: 'application/pdf' });
    if (!d.open || +d.dataset.year !== year) return;
    pdf = file;
    sheet(`<div class="acts">${navigator.canShare?.({ files: [file] }) ? '<button class="main" data-pdf="share">Partager</button><button data-pdf="save">Télécharger</button>' : '<button class="main" data-pdf="save">Télécharger</button>'}</div>
      <p class="soft">Une page A4. Tes commentaires n’y sont pas.</p><img class="paper" src="${canvas.toDataURL('image/jpeg', 0.85)}" alt="Aperçu du PDF : ${many(s.books, 'livre')}, ${many(s.pages, 'page')} et le calendrier de lecture de ${year}">`);
  } catch (err) {
    console.error(err);
    if (d.open) sheet('<p role="status">Le PDF n’a pas pu être créé. Recharge la page et réessaie.</p>');
  }
}
function download(file, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
  if (globalThis.demoFetch) toast('Le téléchargement ne fonctionne pas dans cette démo, seulement sur le vrai site.');
}

// ---------- Account ----------

// Chrome says here that the site can be installed. The event is kept, so that the button in "Compte" can use it.
let installer = null;
addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  installer = e;
  if ($('#install')) $('#install').innerHTML = installOffer();
});
addEventListener('appinstalled', () => {
  installer = null;
  $('#install-row')?.remove();
});
const installOffer = () => (installer ? '<p>Elle aura son icône sur ton écran d’accueil et s’ouvrira sans la barre du navigateur.</p><div><button data-install>Installer</button></div>'
  : '<p>Dans Chrome, ouvre le menu ⋮, puis choisis l’option pour installer l’appli ou l’ajouter à l’écran d’accueil. Sur iPhone, touche Partager, puis « Sur l’écran d’accueil ».</p>');
const installRow = () => (globalThis.demoFetch || matchMedia('(display-mode: standalone)').matches ? '' : `<div class="row" id="install-row"><h3>Installer l’appli</h3><div class="stack" id="install">${installOffer()}</div></div>`);

const incomplete = (b) => b.isbn && ((!b.cover && !b.manual?.includes('cover')) || (!b.pages && !b.manual?.includes('pages')));

function settings() {
  const d = $('#settings');
  const gaps = [...books.values()].filter(incomplete).length;
  $('.box', d).innerHTML = `<div class="sheet"><button class="close" data-close>Fermer</button><h2>Compte</h2><p>Nom d’utilisateur : <b>${esc(me)}</b>. Tes livres (${count(books.size)}) sont enregistrés en ligne : effacer les données du navigateur ne les supprime pas${queue.length ? ', sauf la progression notée hors ligne, qui n’est pas encore envoyée' : ''}.</p>
  <div class="row"><h3>Version ${VERSION}, du ${nice(CHANGES[0].day)}</h3><div class="stack"><p id="version" role="status">${offline ? 'Hors ligne, impossible de savoir s’il y en a une plus récente.' : 'Recherche d’une version plus récente…'}</p><div><button data-news>Voir les nouveautés</button></div></div></div>
  <div class="row"><h3>Thème</h3><p>Avec le thème sombre, c’est la nuit sur les étagères. Ce choix vaut pour cet appareil.</p>${SAMSUNG}<select id="theme" aria-label="Thème">${Object.entries(THEMES).map(([id, name]) => `<option value="${id}"${id === theme ? ' selected' : ''}>${name}</option>`).join('')}</select>
    <div class="hours" id="hours"${theme ? ' hidden' : ''}><label>Début du jour<input type="time" data-hour="0" value="${hours[0]}" required></label><label>Début de la nuit<input type="time" data-hour="1" value="${hours[1]}" required></label></div></div>
  <div class="row"><h3>Importer des livres</h3><p>Choisis un export StoryGraph (CSV), ou un fichier téléchargé ici. Les livres que tu as déjà sont ignorés.</p>
    <p class="soft">Sur le site de StoryGraph, va dans « Manage Account », puis « Export StoryGraph Library ».</p><input type="file" id="file" accept=".csv,.json" aria-label="Fichier à importer"><div id="preview" class="stack"></div></div>
  <div class="row"><h3>Couvertures et nombres de pages manquants</h3><p id="gaps">${gaps ? `${many(gaps, 'livre')} avec ISBN à compléter depuis le catalogue en ligne.` : 'Tous les livres avec un ISBN ont leur couverture et leur nombre de pages.'}</p>${gaps ? '<button data-fill>Compléter</button>' : ''}</div>
  <div class="row"><h3>Télécharger tes livres</h3><p>Un seul fichier avec tout : livres, dates, progression et avis.</p><button data-export>Télécharger</button></div>
  <div class="row"><h3>Mot de passe et code de secours</h3>
    <details><summary>Changer de mot de passe</summary><form class="fields" data-account="password"><label>Mot de passe actuel<input id="pw-now" name="now" type="password" autocomplete="current-password" required></label><label>Nouveau mot de passe, 10 caractères au minimum<input id="pw-new" name="next" type="password" autocomplete="new-password" minlength="10" required></label><p class="error" role="alert"></p><div><button class="main">Changer</button></div></form></details>
    <details><summary>Obtenir un nouveau code de secours</summary><form class="fields" data-account="recovery"><p>L’ancien code ne fonctionnera plus.</p><label>Mot de passe actuel<input id="pw-rec" name="now" type="password" autocomplete="current-password" required></label><p class="error" role="alert"></p><div><button class="main">Obtenir un nouveau code</button></div></form></details>
    <details><summary>Supprimer ton compte</summary><form class="fields" data-account="delete-account"><p>Ton compte et tous tes livres seront supprimés définitivement. Télécharge d’abord tes livres si tu veux les garder.</p><label>Mot de passe actuel<input id="pw-del" name="now" type="password" autocomplete="current-password" required></label><p class="error" role="alert"></p><div><button class="main">Supprimer mon compte et mes livres</button></div></form></details></div>
  ${installRow()}
  <div class="row"><h3>D’autres outils</h3><p>Retrouve mes autres petits outils sur <a href="https://tools.laendrun.ch" target="_blank" rel="noopener">tools.laendrun.ch</a>.</p></div>
  <div class="row"><button data-logout>Se déconnecter</button></div></div>`;
  if (!d.open) d.showModal();
  if (!offline) checkVersion();
}

// The version of this page can be older than the one on the server, for example after opening offline.
async function checkVersion() {
  let html;
  try {
    const { version } = await api('me', null, 'GET', PATIENCE);
    html = version > VERSION ? `La version ${esc(version)} est disponible. <button class="main" data-reload>Recharger</button>` : 'C’est la dernière version.';
  } catch {
    html = 'Impossible de savoir s’il y en a une plus récente.';
  }
  if ($('#version')) $('#version').innerHTML = html;
}

function showNews() {
  const d = $('#news'), item = (c) => `<section><h3>${esc(c.title)}</h3><p>${esc(c.text)}</p><p class="soft">Version ${c.version}, ${nice(c.day)}</p></section>`;
  $('.box', d).innerHTML = `<div class="sheet"><button class="close" data-close>Fermer</button><h2>Nouveautés</h2>${CHANGES.map(item).join('')}</div>`;
  d.showModal();
  d.scrollTop = 0;
}

let incoming = [];
async function preview(file) {
  const box = $('#preview');
  try {
    const text = await file.text();
    let list, left = [];
    if (/^\s*[{[]/.test(text)) {
      const data = JSON.parse(text);
      list = (Array.isArray(data) ? data : data.books ?? []).map((b) => ({ ...cleanBook(b), rev: 0 }));
    } else ({ books: list, left } = fromStoryGraph(text, today()));
    const { fresh, known } = splitKnown(list, [...books.values()]);
    incoming = fresh;
    const n = (s) => fresh.filter((b) => b.status === s).length;
    box.innerHTML = `<p><b>${many(fresh.length, 'nouveau livre', 'nouveaux livres')}</b> : lus ${n('read')}, en cours ${n('reading')}, à lire ${n('toread')}.${known.length ? ` ${many(known.length, 'livre ignoré', 'livres ignorés')}, déjà dans ta bibliothèque.` : ''}</p>
      ${left.length ? `<details><summary>${many(left.length, 'livre laissé', 'livres laissés')} de côté, hors des trois catégories</summary><ul>${left.map((l) => `<li>${esc(l.title)} (${esc(l.why)})</li>`).join('')}</ul></details>` : ''}
      ${fresh.length ? `<div><button class="main" data-import>Ajouter ${many(fresh.length, 'livre')}</button></div>` : ''}`;
  } catch (err) {
    incoming = [];
    box.innerHTML = `<p class="error">${esc(err instanceof SyntaxError ? 'Ce fichier est illisible.' : err.message)}</p>`;
  }
}

async function fill(button) {
  button.disabled = true;
  const list = [...books.values()].filter(incomplete);
  let done = 0, better = 0;
  const say = (t) => $('#gaps') && ($('#gaps').textContent = t);
  try {
    for (let i = 0; i < list.length; i += 20) {
      say(`Recherche : ${done} sur ${list.length}. Garde cette page ouverte.`);
      const part = list.slice(i, i + 20);
      const { found } = await api(`lookup?isbn=${part.map((b) => b.isbn).join(',')}`);
      const changed = part.flatMap((old) => {
        const b = books.get(old.id), f = found[old.isbn];
        const better = b && f && fillMissing(b, f);
        return better ? [better] : [];
      });
      if (changed.length) await saveAll(changed);
      better += changed.length;
      done += part.length;
      if (done < list.length) await new Promise((r) => setTimeout(r, 2500)); // stays under the lookup limit
    }
    say(`C’est fait : ${many(better, 'livre complété', 'livres complétés')} sur ${list.length}.`);
    button.remove();
  } catch (err) {
    say(`Arrêté après ${done} sur ${list.length} : ${err.message}`);
    button.disabled = false;
  }
  redraw();
}

// Shows the recovery code once, and waits until the person says that it is saved.
function showCode(code) {
  return new Promise((done) => {
    const d = $('#settings');
    $('.box', d).innerHTML = `<div class="sheet"><h2>Garde ton code de secours</h2><p>Si tu oublies ton mot de passe, ce code est le seul moyen de retrouver tes livres. Il n’est affiché qu’une fois : note-le ou mets-le dans ton gestionnaire de mots de passe.</p><p class="code">${esc(code)}</p><div class="acts"><button data-copy="${esc(code)}">Copier</button><button class="main" data-saved>C’est noté</button></div></div>`;
    d.oncancel = (e) => e.preventDefault();
    if (!d.open) d.showModal();
    $('[data-saved]', d).onclick = () => ((d.oncancel = null), d.close(), done());
  });
}

// ---------- Signing in ----------

function gate(mode = 'login') {
  $('#top').hidden = $('#net').hidden = true;
  keepCopy(null);
  const t = {
    login: ['Tes livres, année après année', 'Se connecter', ['signup', 'Créer un compte'], ['recover', 'Mot de passe oublié']],
    signup: ['Commence ta première étagère', 'Créer le compte', ['login', 'J’ai déjà un compte']],
    recover: ['Retrouve tes livres', 'Changer de mot de passe', ['login', 'Retour à la connexion']],
  }[mode];
  const sample = [['En cours', 420], ['Lus', 260], ['À lire', 610], ['Pages', 330], ['ISBN', 180], ['Terminé', 480]].map(([title, pages]) => ({ book: { id: '', title, authors: 'x', pages } }));
  $('#main').innerHTML = `<div class="gate"><div><h2>${t[0]}</h2><div inert>${bookcase(spines(sample, 0), 0, catPlaces(1)[0])}</div></div>
  <form data-gate="${mode}"><label>Nom d’utilisateur<input id="g-name" name="name" autocomplete="username" autocapitalize="none" spellcheck="false" required></label>
  ${mode === 'recover' ? '<label>Code de secours<input id="g-code" name="code" autocomplete="off" autocapitalize="characters" spellcheck="false" required></label>' : ''}
  <label>${mode === 'recover' ? 'Nouveau mot de passe' : 'Mot de passe'}<input id="g-pass" name="password" type="password" autocomplete="${mode === 'login' ? 'current-password' : 'new-password'}"${mode === 'login' ? '' : ' minlength="10"'} required>${mode === 'login' ? '' : '<small>10 caractères au minimum.</small>'}</label>
  ${mode === 'signup' ? '<label>Code d’invitation<input id="g-invite" name="invite" autocomplete="off" required><small>Demande-le à la personne qui gère ce site.</small></label>' : ''}
  <p class="error" role="alert"></p><button class="main">${t[1]}</button><div class="acts">${t.slice(2).map(([m, label]) => `<button type="button" class="link" data-mode="${m}">${label}</button>`).join('')}</div></form></div>`;
  tidy();
}

async function enter(patience) {
  found = titles = shared = null;
  await load(patience);
  redraw();
  openShared();
  if (queue.length) reconnect();
}

// Runs a form's work with its button disabled, and shows what goes wrong inside the form.
async function run(form, work) {
  const button = $('button.main', form), error = $('.error', form);
  button.disabled = true;
  error.textContent = '';
  try {
    await work(Object.fromEntries(new FormData(form)));
  } catch (err) {
    error.textContent = err.message;
  }
  button.disabled = false;
}

// ---------- Events ----------

document.addEventListener('submit', async (e) => {
  e.preventDefault();
  const form = e.target;
  if ($('#book').contains(form)) document.activeElement.blur();
  if (form.id === 'find') return void (search(), searchTitles());
  if (form.dataset.progress) {
    const p = +new FormData(form).get('p');
    const { id, pages } = books.get(form.dataset.progress);
    return void track(id, [{ p: Math.max(0, Math.min(pages ?? 100, Math.round(p))) }, ...(p >= (pages ?? 100) ? [{ status: 'read' }] : [])],
      (b) => (b.status === 'read' ? `Terminé ! « ${b.title} » est sur ton étagère.` : b.pages ? `Page ${p} enregistrée` : `${p} % enregistrés`));
  }
  if ('fields' in form.dataset) {
    return void run(form, async (f) => {
      const old = books.get($('#book').dataset.id) ?? newBook({}, today());
      const b = cleanBook({ ...old, ...f, pages: f.pages || null }); // shows a mistake next to the form
      b.rev = old.rev;
      // What was typed or emptied here stays as it is: the nightly job leaves these fields alone.
      b.manual = FACTS.filter((k) => old.manual?.includes(k) || (b[k] ?? '') !== (old[k] ?? ''));
      if (await save(b, old.rev ? 'Modifications enregistrées' : 'Ajouté dans « À lire »')) if (!old.rev) {
        $('#book').close();
        if (!keepSearch()) ($('#q').value = ''), (found = null), (location.hash = 'toread');
        redraw();
      }
    });
  }
  if (form.dataset.gate) {
    return void run(form, async (f) => {
      const secret = await secretFor(f.name, f.password);
      const mode = form.dataset.gate;
      const { recovery } = await api(mode, { name: f.name, secret, ...(mode === 'signup' && { invite: f.invite }), ...(mode === 'recover' && { code: f.code }) });
      if (recovery) await showCode(recovery);
      await enter();
    });
  }
  if (form.dataset.account) {
    return void run(form, async (f) => {
      const kind = form.dataset.account;
      const answer = await api(kind, { secret: await secretFor(me, f.now), ...(kind === 'password' && { next: await secretFor(me, f.next) }) });
      if (kind === 'recovery') return void (await showCode(answer.recovery));
      if (kind === 'delete-account') return void (queue.length && setQueue([]), leave());
      form.reset();
      toast('Mot de passe changé. Il faut se reconnecter sur les autres appareils.');
    });
  }
});

function closeAll() {
  document.body.append($('#toast'));
  document.querySelectorAll('dialog[open]').forEach((d) => d.close());
}
function leave() {
  closeAll();
  me = null;
  books = new Map();
  saved = new Map();
  queue = [];
  library = {};
  libraryAt = 0;
  $('#q').value = '';
  gate();
}

// A click on the dark area around a book's window closes it. It has to begin there too, so that selecting text can end
// outside, and nothing typed in a form that isn't saved yet gets lost.
const outside = (e) => {
  const r = $('#book').getBoundingClientRect();
  return e.target === $('#book') && (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom);
};
let pressedOutside = false;
document.addEventListener('pointerdown', (e) => (pressedOutside = outside(e)));
document.addEventListener('click', async (e) => {
  if (pressedOutside && outside(e)) {
    if (![...document.querySelectorAll('#book form.fields input')].some((x) => x.value !== x.defaultValue)) $('#book').close();
    return;
  }
  const el = e.target.closest('button');
  if (!el) return;
  const s = el.dataset;
  const id = $('#book').dataset.id;
  if (el.id === 'account') settings();
  else if (el.id === 'scan') await scan();
  else if ('close' in s) el.closest('dialog').close();
  else if (s.open) show(s.open);
  else if (s.pet) pet(el);
  else if (s.rewards) showRewards(+s.rewards);
  else if (s.review) await showReview(+s.review);
  else if (s.pdf === 'save') download(pdf, pdf.name);
  else if (s.pdf === 'share') await navigator.share({ files: [pdf] }).catch((err) => err.name !== 'AbortError' && toast('Le partage n’a pas marché. Télécharge le PDF à la place.'));
  else if ('news' in s) showNews();
  else if ('reload' in s) location.reload();
  else if (s.mode) gate(s.mode);
  else if (s.status) {
    const { status } = books.get(s.id), said = (b) => (s.status === 'read' ? `Terminé ! « ${b.title} » est sur ton étagère.` : `Déplacé dans « ${STATUSES[s.status]} »`);
    if (status === 'read' && s.status === 'reading') await track(s.id, [{ status: 'reading', again: true, reads: books.get(s.id).reads.length }], () => 'Relecture commencée. Tes lectures précédentes sont gardées.');
    else if (isForward(status, s.status)) await track(s.id, [{ status: s.status }], said);
    else if (status !== s.status) await edit(s.id, (b) => withStatus(b, s.status, today()), said);
  } else if ('titles' in s) await searchTitles();
  else if (s.pick) await add(newBook([...sharedBooks($('#q').value.trim()), ...(titles?.books ?? [])].find((b) => b.isbn === s.pick), today()), s.add);
  else if (s.add) await add(found.book ?? newBook({ isbn: found.isbn, title: placeholder(found.isbn) }, today()), s.add);
  else if ('manual' in s) manual();
  else if ('remove' in s) await inTurn(() => remove(id));
  else if (s.unlog) await edit(id, (b) => void (openRead(b).log = openRead(b).log.filter((x) => x.d !== s.unlog)), 'Étape supprimée');
  else if (s.unread) await edit(id, (b) => void b.reads.splice(+s.unread, 1), 'Dates supprimées');
  else if (s.returned) await edit(s.returned, (b) => void (b.due = null), (b) => `« ${b.title} » est rendu`);
  else if (s.paint) await edit(id, (b) => void (b[s.paint] = s.value), 'Couleur enregistrée');
  else if ('unagain' in s) await edit(id, withoutAgain, 'Relecture annulée. Tes lectures précédentes sont gardées.');
  else if (s.series) {
    const ids = s.ids.split(' '), again = s.series === 'again';
    await editAll(ids, (b) => (again ? withStatus(b, 'toread', today()) : withoutAgain(b)), again ? `${many(ids.length, 'livre remis', 'livres remis')} dans « À lire », pour la relecture` : 'La série n’est plus à relire');
  } else if ('again' in s) await edit(id, (b) => void b.reads.push({ start: null, end: today(), log: [] }), 'Ajouté à la date d’aujourd’hui. Change-la si besoin.');
  else if ('install' in s) {
    const e = installer;
    installer = null; // the browser accepts each event only once
    await e.prompt();
    if ((await e.userChoice).outcome !== 'accepted' && $('#install')) $('#install').innerHTML = installOffer();
  } else if ('import' in s) {
    el.disabled = true;
    try {
      const n = incoming.length;
      await saveAll(incoming);
      settings();
      toast(`${many(n, 'livre ajouté', 'livres ajoutés')}`);
    } catch (err) {
      settings();
      toast(err.message);
    }
    redraw();
    if ($('[data-fill]')) await fill($('[data-fill]'));
  } else if ('fill' in s) await fill(el);
  else if ('export' in s) {
    download(new Blob([JSON.stringify({ format: 'bookshelf', version: 1, saved: today(), books: [...books.values()] }, null, 1)], { type: 'application/json' }), `bookshelf-${today()}.json`);
  } else if (s.copy) {
    await navigator.clipboard.writeText(s.copy).then(() => (el.textContent = 'Copié'), () => (el.textContent = 'Sélectionne-le et copie-le'));
  } else if ('logout' in s) {
    if (queue.length) await inTurn(() => sync().catch(() => { }));
    if (me) await api('logout', {}).then(leave, (err) => toast(err.message));
  }
});

document.addEventListener('change', (e) => {
  const el = e.target, id = $('#book').dataset.id;
  if (el.id === 'theme') {
    theme = el.value;
    try {
      localStorage.setItem('theme', theme);
    } catch {}
    $('#hours').hidden = !!theme;
    return void retheme();
  }
  if (el.dataset.hour) {
    if (!el.value) return void (el.value = hours[el.dataset.hour]); // it was emptied
    hours[el.dataset.hour] = el.value.slice(0, 5);
    try {
      localStorage.setItem('day', hours.join('-'));
    } catch {}
    return void retheme();
  }
  if (el.id === 'lang') {
    lang = el.value;
    try {
      localStorage.setItem('lang', lang);
    } catch {}
    searchShared($('#q').value.trim());
    if (titles?.q === $('#q').value.trim()) (titles = null), searchTitles();
    else redraw();
    return void $('#lang')?.focus();
  }
  if (el.id === 'stat-year') {
    statYear = +el.value;
    redraw();
    return void $('#stat-year').focus();
  }
  if (el.id === 'file' && el.files[0]) return void preview(el.files[0]);
  if (!$('#book').contains(el) || !books.has(id)) return;
  const { value } = el;
  if (el.id === 'rating') edit(id, (b) => void (b.rating = value ? +value : null));
  if (el.id === 'notes') edit(id, (b) => void (b.notes = value));
  if (el.id === 'colour' || el.id === 'ink') edit(id, (b) => void (b[el.id] = value), 'Couleur enregistrée');
  if (el.id === 'series') {
    const name = value.trim();
    // An existing name typed with other capitals stays one series.
    const known = seriesNames([...books.values()].filter((b) => b.id !== id)).find((s) => s.toLowerCase() === name.toLowerCase());
    edit(id, (b) => void Object.assign(b, { series: known ?? name, volume: name ? b.volume : null }), name ? 'Série enregistrée' : 'Retiré de la série');
  }
  if (el.id === 'volume') edit(id, (b) => void (b.volume = value.trim()), 'Tome enregistré');
  if (isDay(el)) {
    // Browsers report a change for each digit typed in a date. So a typed date is saved on leaving the
    // field or pressing Enter, and a date picked in the calendar after a short pause.
    clearTimeout(el.timer);
    el.dataset.dirty = '';
    if (!('typed' in el.dataset)) el.timer = setTimeout(saveDate, 500, el);
  }
});
const isDay = (el) => el.matches?.('#book input[type=date]');
document.addEventListener('keydown', (e) => {
  if (!isDay(e.target)) return;
  if (e.key === 'Enter') e.target.blur();
  else if (e.key !== 'Tab') (e.target.dataset.typed = ''), clearTimeout(e.target.timer);
});
document.addEventListener('focusout', (e) => {
  if (isDay(e.target)) saveDate(e.target);
  if ($('#book').contains(e.target)) setTimeout(() => late && inTurn(redraw));
});

function saveDate(el) {
  clearTimeout(el.timer);
  const { value, name, dataset } = el, id = $('#book').dataset.id, i = +dataset.read;
  const before = (name === 'due' ? books.get(id)?.due : books.get(id)?.reads[i]?.[name]) ?? '';
  // A half-typed date reads as empty. Only a field that was really cleared may remove a date.
  const half = el.validity.badInput || (value && value < '1900');
  if (!('dirty' in dataset) && !half) return;
  delete dataset.dirty;
  delete dataset.typed;
  if (half) {
    toast('Date incomplète : elle n’a pas été enregistrée.');
    el.value = before;
    return;
  }
  if (before === value) return;
  if (name === 'due') return void edit(id, (b) => void (b.due = value || null), value ? 'Date de retour enregistrée' : 'Date de retour supprimée').then(() => {
    // The rest of the window waits while the field has the focus, see details().
    if ($('#book').dataset.id === id && $('#loan')) $('#loan').innerHTML = loan(books.get(id));
  });
  edit(id, (b) => {
    const r = b.reads[i];
    r[name] = value || null;
    // An earlier finish date is the usual fix for a book read long ago, so an impossible start date gives way.
    if (name === 'end' && r.start > r.end) r.start = null;
    // A finished reading without a finish date would look like one in progress.
    if (name === 'end' && !value) b.reads.splice(i, 1);
  }, value && name === 'end' ? `Déplacé en ${value.slice(0, 4)}` : 'Dates enregistrées');
}

// A click, or Enter, on the name of a series. The browser opens or closes it right after this.
document.addEventListener('click', (e) => {
  const el = e.target.closest('.group > summary')?.parentElement;
  if (!el) return;
  closed[el.open ? 'add' : 'delete'](el.dataset.group);
  try {
    localStorage.setItem('closed', JSON.stringify([...closed]));
  } catch {}
});
document.addEventListener('toggle', (e) => e.target.id === 'stat-table' && e.target.isConnected && (statTable = e.target.open), true);
$('#q').addEventListener('input', search);
$('#book').addEventListener('cancel', () => document.activeElement.blur()); // saves what was being typed
$('#book').addEventListener('close', () => ((document.body.append($('#toast')), $('#book .box').replaceChildren())));
for (const id of ['#settings', '#rewards', '#news', '#review']) $(id).addEventListener('close', () => document.body.append($('#toast')));
const leaveSearch = () => (($('#q').value = ''), redraw(), scrollTo(0, 0));
addEventListener('hashchange', leaveSearch);
// The page that is already open sends no hashchange, but its link must close the search too.
$('nav').addEventListener('click', (e) => e.target.closest('a')?.hash === (location.hash || '#read') && leaveSearch());

// The day under the pointer or the finger, in the reading calendar.
function peekDay(el) {
  const { day, n } = el.dataset, none = el.matches('.l0');
  $('#peek').innerHTML = `<div><b>${none ? 'Pas de lecture' : n ? many(+n, 'page') : 'Pages inconnues'}</b> <span class="soft">${nice(day)}</span></div>`;
  $('#peek').classList.add('tiny');
  $('#peek').hidden = false;
  float(el);
}
document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-day]');
  if (el) peekDay(el);
  else if (e.pointerType !== 'mouse' && !e.target.closest('.spine')) peek(null);
});

// Hovering over a book, or reaching it with the keyboard, shows a small card.
function peek(el) {
  const b = el && books.get(el.dataset.open), box = $('#peek');
  box.classList.remove('tiny');
  box.hidden = !b;
  if (!b) return;
  const read = b.reads.find((r) => r.end && r.end === el.dataset.end);
  box.innerHTML = `${cover(b)}<div><h3>${esc(b.title)}</h3><p>${esc(b.authors)}</p>${b.series ? `<p>${esc(tome(b))}</p>` : ''}<p class="soft">${dates(read)}${read && whichRead(b, read) > 1 ? ` (${whichRead(b, read)}e lecture)` : ''}</p>${b.rating ? `<p>${decimal(b.rating)} sur 5</p>` : ''}${dueLine(b)}</div>`;
  float(el);
}
function float(el) {
  const box = $('#peek');
  const r = el.getBoundingClientRect(), w = box.offsetWidth, h = box.offsetHeight;
  box.style.left = `${Math.max(12, Math.min(innerWidth - w - 12, r.left + r.width / 2 - w / 2))}px`;
  box.style.top = `${r.top - h - 18 > 8 ? r.top - h - 18 : r.bottom + 12}px`;
}
document.addEventListener('pointerover', (e) => {
  if (e.pointerType !== 'mouse') return;
  const day = e.target.closest?.('[data-day]');
  if (day) peekDay(day);
  else peek(e.target.closest?.('.spine'));
});
document.addEventListener('focusin', (e) => e.target.matches('.spine:focus-visible') && peek(e.target));
document.addEventListener('focusout', () => peek(null));
addEventListener('scroll', () => peek(null), { passive: true });

// The nightly job and other devices change books too. A page that comes back into view after a while
// gets the latest version, so that the next change doesn't clash with it.
let fresh = Date.now();
document.addEventListener('visibilitychange', () => {
  if (document.hidden || !me || (Date.now() - fresh < 300_000 && !offline && !queue.length)) return;
  fresh = Date.now();
  reconnect();
});

// ---------- Start ----------

if (!globalThis.demoFetch) navigator.serviceWorker?.register('sw.js').catch(console.error);
const kept = await readCopy().catch(() => null);
try {
  await enter(kept && PATIENCE);
  api('me').catch(() => { }); // keeps the session alive
} catch (err) {
  if (err.status === 401) gate();
  else if (err.offline && kept) {
    me = kept.name;
    saved = new Map(kept.books.map((b) => [b.id, b]));
    queue = waiting();
    ({ books } = replayAll(saved, queue));
    redraw();
    openShared();
  } else $('#main').innerHTML = '<div class="empty"><h2>Impossible de charger tes livres pour l’instant</h2><p>Ils sont bien enregistrés en ligne. Vérifie ta connexion, puis recharge la page.</p></div>';
}
