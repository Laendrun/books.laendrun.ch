// Demo only: runs the real backend (api.js) inside the page on a throwaway database.
import { handleApi } from './src/api.js';
import { pickBest } from './src/lookup.js';
import { wrap } from './src/wrap.js';
import { inLang, newBook } from './books.js';

const schema = await (await fetch('schema.sql.txt')).text();
const SQL = await initSqlJs();
const sql = new SQL.Database();
sql.run('PRAGMA foreign_keys = ON');
sql.run(schema);
const db = wrap((text, args) => {
  const st = sql.prepare(text);
  const rows = [];
  st.bind(args);
  while (st.step()) rows.push(st.getAsObject());
  st.free();
  return rows;
}, (text) => sql.run(text));

const CATALOGUE = {
  9780140328721: { title: 'Fantastic Mr. Fox', authors: 'Roald Dahl', pages: 96, published: '1988' },
  9782253004226: { title: 'Germinal', authors: 'Émile Zola', pages: 503, published: '1983' },
  9782070612758: { title: 'Le Petit Prince', authors: 'Antoine de Saint-Exupéry', pages: 120, published: '2007' },
};
const ctx = {
  db, demo: true, invite: 'demo', address: 'demo', token: null, allow: async () => true, onSession: (t) => (ctx.token = t),
  search: async (text, lang) => pickBest(text, Object.entries(CATALOGUE).filter(([isbn]) => inLang(lang, isbn)).map(([isbn, b]) => ({ isbn, cover: '', ...b }))),
  lookup: async (isbns) => Object.fromEntries(isbns.filter((i) => CATALOGUE[i]).map((i) => [i, { isbn: i, cover: '', ...CATALOGUE[i] }])),
};
globalThis.demoFetch = (path, init = {}) => handleApi(new Request(new URL('/api/' + path, 'https://demo.invalid'), init), ctx);
const post = (path, body) => demoFetch(path, { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json' } });

// [title, author, pages, rating], spread over each year.
const READ = {
  0: [['Klara et le Soleil', 'Kazuo Ishiguro', 303, 4], ['Projet Dernière Chance', 'Andy Weir', 476, 5], ['L’Étranger', 'Albert Camus', 186, 4.5], ['La Main gauche de la nuit', 'Ursula K. Le Guin', 304, 4.25], ['Piranesi', 'Susanna Clarke', 245, 5], ['Dune', 'Frank Herbert', 688, 4.75], ['Vendredi ou la vie sauvage', 'Michel Tournier', 190, 3.5], ['Station Eleven', 'Emily St. John Mandel', 333, 4], ['Le Nom de la rose', 'Umberto Eco', 536, 4], ['Pachinko', 'Min Jin Lee', 490, 4.5], ['La Peste', 'Albert Camus', 336, 4], ['Expiration', 'Ted Chiang', 350, 4.75], ['Circe', 'Madeline Miller', 393, 4], ['Homo Faber', 'Max Frisch', 203, 4], ['Seul sur Mars', 'Andy Weir', 369, 4], ['La Ballade de l’impossible', 'Haruki Murakami', 296, 3.75], ['Germinal', 'Émile Zola', 592, 4.25], ['Le Sorcier de Terremer', 'Ursula K. Le Guin', 183, 4.5], ['Cartographie des nuages', 'David Mitchell', 509, 4], ['Les Vestiges du jour', 'Kazuo Ishiguro', 258, 5], ['Une éducation', 'Tara Westover', 334, 4], ['Les Années', 'Annie Ernaux', 256, 4.25], ['Neuromancien', 'William Gibson', 271, 3.5], ['Beloved', 'Toni Morrison', 324, 4.5], ['Le Hobbit', 'J.R.R. Tolkien', 310, 5], ['Liens de sang', 'Octavia E. Butler', 264, 4.5], ['Le Comte de Monte-Cristo', 'Alexandre Dumas', 1240, 5], ['Stoner', 'John Williams', 278, 4.75]],
  1: [['1984', 'George Orwell', 328, 4.5], ['Les Dépossédés', 'Ursula K. Le Guin', 387, 4.5], ['Le Petit Prince', 'Antoine de Saint-Exupéry', 96, 5], ['Sapiens', 'Yuval Noah Harari', 443, 3.75], ['Auprès de moi toujours', 'Kazuo Ishiguro', 288, 4], ['Hypérion', 'Dan Simmons', 482, 4.5], ['Persepolis', 'Marjane Satrapi', 341, 4.5], ['La Route', 'Cormac McCarthy', 287, 4], ['Candide', 'Voltaire', 176, 3.5], ['Le Hobbit', 'J.R.R. Tolkien', 310, 5], ['Les Apparences', 'Gillian Flynn', 415, 3.5], ['Middlesex', 'Jeffrey Eugenides', 529, 4], ['La Visite de la vieille dame', 'Friedrich Dürrenmatt', 112, 4]],
  2: [['Le Guide du voyageur galactique', 'Douglas Adams', 193, 4.5], ['Bel-Ami', 'Guy de Maupassant', 400, 4], ['Fahrenheit 451', 'Ray Bradbury', 194, 4], ['Le Maître des illusions', 'Donna Tartt', 559, 4.75], ['Abattoir 5', 'Kurt Vonnegut', 215, 4.25], ['Fictions', 'Jorge Luis Borges', 174, 4.5]],
};
const now = new Date();
const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const ago = (days) => iso(new Date(now.getFullYear(), now.getMonth(), now.getDate() - days));
const library = new Map();
for (const [back, list] of Object.entries(READ)) {
  const first = new Date(now.getFullYear() - back, 0, 1);
  const days = +back ? 364 : (now - first) / 86400000;
  list.forEach(([title, authors, pages, rating], i) => {
    const at = (x) => iso(new Date(first.getFullYear(), 0, 1 + Math.floor((days * x) / list.length)));
    const b = library.get(title) ?? newBook({ title, authors, pages, rating, status: 'read' }, at(i));
    // This year's books have saved pages, on about two days out of three.
    const [start, end] = [at(i), at(i + 0.9)], log = [];
    for (let k = 0, p = 0, d = Date.parse(start), n = (Date.parse(end) - d) / 86400000; !+back && k < n; k++) {
      if ((k * 7 + i * 5 + Math.floor(k / 3)) % 3 === 0) continue;
      p = Math.max(p + 1, Math.round((pages * (k + ((k * 5 + i) % 4) / 4)) / (n + 1)));
      if (p < pages) log.push({ d: new Date(d + k * 86400000).toISOString().slice(0, 10), p, of: pages });
    }
    b.reads.unshift({ start, end, log });
    library.set(title, b);
  });
}
const books = [...library.values(),
  newBook({ title: 'La Cinquième Saison', authors: 'N. K. Jemisin', pages: 468, series: 'Les Livres de la Terre fracturée', volume: 1, status: 'reading', reads: [{ start: ago(9), end: null, log: [{ d: ago(8), p: 42, of: 468 }, { d: ago(4), p: 156, of: 468 }, { d: ago(1), p: 291, of: 468 }] }] }, ago(30)),
  newBook({ title: 'Au Bonheur des Dames', authors: 'Émile Zola', pages: 544, status: 'reading', due: ago(-6), reads: [{ start: ago(3), end: null, log: [{ d: ago(2), p: 61, of: 544 }] }] }, ago(20)),
  ...[['Le Ciel de pierre', 3], ['La Porte de cristal', 2]].map(([title, volume]) => newBook({ title, authors: 'N. K. Jemisin', series: 'Les Livres de la Terre fracturée', volume }, ago(2))),
  ...[['L’Arbre-monde', 'Richard Powers', 502], ['Les Misérables', 'Victor Hugo', 1488], ['Babel', 'R. F. Kuang', 545], ['Solaris', 'Stanisław Lem', 204], ['La Cloche de détresse', 'Sylvia Plath', 244], ['Kafka sur le rivage', 'Haruki Murakami', 505], ['La Horde du Contrevent', 'Alain Damasio', 700]].map(([title, authors, pages], i) => newBook({ title, authors, pages, due: { Babel: ago(-20), Solaris: ago(2) }[title] ?? null }, ago(5 + i * 9))),
];
// The same slow hash as in ui.js, for the password "demo-password".
const key = await crypto.subtle.importKey('raw', new TextEncoder().encode('demo-password'), 'PBKDF2', false, ['deriveBits']);
const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: new TextEncoder().encode('bookshelf:demo'), iterations: 600_000 }, key, 256);
await post('signup', { name: 'demo', invite: 'demo', secret: [...new Uint8Array(bits)].map((b) => b.toString(16).padStart(2, '0')).join('') });
await post('books', { books });
await import('./ui.js');
