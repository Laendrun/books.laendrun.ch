// The cats and decorations on the bookcases, drawn as SVG. Nothing here depends on the page.

// ---------- Cats ----------

// The three cats of the house: [fur, shade, muzzle and paws, eyes, name of the class]
const COATS = [['#2c2832', '#48424f', '#48424f', '#ffd23f', 'black'], ['#878e9c', '#666d7c', '#c3c8d2', '#b9dd5a', 'gray'], ['#fff3df', '#e6cba6', '#fffdf8', '#4a90d0', 'cream']];

const line = (colour, width, d) => `<path d="${d}" fill="none" stroke="${colour}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round"/>`;

// The head is drawn around 0,0. `worn` lists the clothes that the year has earned.
function head([fur, shade, light, eye], x, y, { asleep, worn = [], turn = 0 } = {}) {
  const ink = fur === COATS[0][0] ? '#f6efe2' : '#2a1020';
  const eyes = asleep ? line(ink, 1.8, 'M-10-1q3.5 3.5 7 0M3-1q3.5 3.5 7 0')
    : `<g class="eyes" fill="${eye}"><ellipse cx="-6.5" cy="-1" rx="2.7" ry="3.4"/><ellipse cx="6.5" cy="-1" rx="2.7" ry="3.4"/><g fill="#17161a"><ellipse cx="-6.5" cy="-1" rx="1.4" ry="2.7"/><ellipse cx="6.5" cy="-1" rx="1.4" ry="2.7"/></g><g fill="#fff"><circle cx="-5.7" cy="-2.2" r=".8"/><circle cx="7.3" cy="-2.2" r=".8"/></g></g>`;
  return `<g transform="translate(${x} ${y}) rotate(${turn})">
    ${worn.includes('scarf') ? '<path d="M-12 9Q0 19 12 9l1 6Q0 25-13 15z" fill="#c8102e"/><path d="M5 15l8 13-8 2-5-13z" fill="#a30d26"/>' : ''}
    <path d="M-16-3l1-17 12 8zM16-3l-1-17-12 8z" fill="${fur}"/><path d="M-13-9l.5-6 5 4zM13-9l-.5-6-5 4z" fill="#ef8fa8"/>
    <ellipse rx="17" ry="13.5" fill="${fur}"/>${line(shade, 2.4, 'M0-12v5M-5-11v3M5-11v3')}
    <ellipse cx="0" cy="6" rx="7.5" ry="5.5" fill="${light}"/>${eyes}
    <path d="M-2 3h4l-2 2.5z" fill="#d8607c"/>${line(ink, 1.2, 'M0 5.5q-1.5 3-4 2M0 5.5q1.5 3 4 2')}
    ${worn.includes('glasses') ? `<g fill="#fff5" stroke="#1f3fbf" stroke-width="1.9"><circle cx="-6.5" cy="-1" r="5.6"/><circle cx="6.5" cy="-1" r="5.6"/><path d="M-1-2q1-1 2 0M-12-2l-4-1M12-2l4-1"/></g>` : ''}
    ${worn.includes('crown') ? '<path d="M-10-11l-2-12 6.5 5L0-26l5.5 8 6.5-5-2 12q-10-3-20 0z" fill="#f2c230"/><path d="M-10-11q10-3 20 0l.5-3.5q-10.5-3-21 0z" fill="#d79a1c"/><circle cy="-17" r="1.9" fill="#c8102e"/>' : ''}</g>`;
}

// Cats on top. Their feet are at y=80, and a tail or a paw may hang over the edge.
const ON_TOP = [
  // asleep
  (c, worn) => `<g class="tail">${line(c[0], 9, 'M93 73c10 6 12 14 5 25')}${line(c[1], 9, 'M99 95l-1 3')}</g>
    <path class="breath" d="M14 80C8 54 34 43 60 45c28 1 42 15 40 35z" fill="${c[0]}"/>${line(c[1], 4, 'M62 46v9M73 48l-1 9M84 53l-3 8')}
    <path d="M42 80q2-8 12-8t12 8z" fill="${c[2]}"/>${head(c, 31, 64, { asleep: true, worn, turn: -6 })}`,
  // sitting
  (c, worn) => `<g class="tail">${line(c[0], 9, 'M72 74c16 0 18 12 11 24')}${line(c[1], 9, 'M84 95l-1 3')}</g>
    <path d="M28 80c-4-26 7-44 24-44s28 18 24 44z" fill="${c[0]}"/>${line(c[1], 4, 'M75 58l-8 1M77 67l-9 0')}<path d="M43 45q9 6 18 0l-2 24H45z" fill="${c[2]}"/>
    ${line(c[0], 10, 'M45 62v12M59 62v12')}<path d="M37 80q1-7 8-7t8 7zM51 80q1-7 8-7t8 7z" fill="${c[2]}"/>${head(c, 52, 30, { worn })}`,
  // lying down, with a paw over the edge
  (c, worn) => `<g class="tail up">${line(c[0], 9, 'M94 72c18-4 6-22 14-32')}${line(c[1], 9, 'M107 43l1-3')}</g>
    <path d="M16 80c-2-20 22-26 46-26 26 0 40 10 38 26z" fill="${c[0]}"/>${line(c[1], 4, 'M60 54v8M71 55l-1 9M82 59l-3 8')}
    ${line(c[0], 10, 'M46 74v18')}${line(c[2], 10, 'M46 91v2')}<path d="M18 80q1-8 9-8t9 8z" fill="${c[2]}"/>${head(c, 33, 53, { worn, turn: 5 })}`,
];
// Cats on the floor, to the right of the bookcase. Their feet are at y=120, and the wood is at x=0.
const BESIDE = [
  // reaching up along the wood
  (c) => `<g class="tail">${line(c[0], 9, 'M66 106c18 6 26-6 20-20')}${line(c[1], 9, 'M87 89l-1-3')}</g>
    ${line(c[0], 9, 'M34 58L6 38M38 66L6 54')}${line(c[2], 9, 'M7 38.5L5 37M7 54.5L5 54')}
    <path d="M22 56c6-10 26-8 32 6 6 16 22 34 16 58H38c2-20-14-40-16-64z" fill="${c[0]}"/>${line(c[1], 4, 'M57 72l-8 3M63 84l-8 2M68 95l-8 1')}
    <path d="M30 120q1-8 11-8t11 8zM52 120q1-8 11-8t11 8z" fill="${c[2]}"/>${head(c, 38, 42, { turn: -8 })}`,
  // sitting next to a ball of wool
  (c) => `<g transform="translate(-14 40)"><g class="tail">${line(c[0], 9, 'M34 75c-14 0-18-10-9-18')}${line(c[1], 9, 'M27 55l-2 2')}</g>
    <path d="M28 80c-4-26 7-44 24-44s28 18 24 44z" fill="${c[0]}"/>${line(c[1], 4, 'M29 58l8 1M27 67l9 0')}<path d="M43 45q9 6 18 0l-2 24H45z" fill="${c[2]}"/>
    ${line(c[0], 10, 'M45 62v12M60 60l12 8')}<path d="M37 80q1-7 8-7t8 7z" fill="${c[2]}"/>${line(c[2], 9, 'M72 68l2 1')}${head(c, 52, 30, { turn: 7 })}</g>
    <circle cx="80" cy="107" r="13" fill="#1f3fbf"/>${line('#8fa6ff', 1.8, 'M70 100q10-2 20 6M68 108q10-4 21 6M75 118q0-14 10-22')}${line('#1f3fbf', 2.2, 'M80 119q12 2 22 0')}`,
];
const drawing = (kind, w, h, inside) => `<svg class="${kind}" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${inside}</svg>`;

// ---------- Decorations ----------

// Each year can earn all of these. `of` is what is counted (see yearFeats in books.js), `need` how much of it is needed.
// To change how hard they are, change `need`. The names are shown in the list of decorations.
export const REWARDS = [
  { id: 'tea', of: 'books', need: 5, name: 'Une tasse de thé' },
  { id: 'globe', of: 'books', need: 12, name: 'Un globe' },
  { id: 'trophy', of: 'books', need: 30, name: 'Un trophée' },
  { id: 'scarf', of: 'month', need: 2, name: 'Un foulard pour le chat' },
  { id: 'glasses', of: 'month', need: 4, name: 'Des lunettes pour le chat' },
  { id: 'crown', of: 'month', need: 6, name: 'Une couronne pour le chat' },
  { id: 'candle', of: 'pages', need: 1000, name: 'Une bougie' },
  { id: 'lamp', of: 'pages', need: 5000, name: 'Une lampe' },
  { id: 'telescope', of: 'pages', need: 10000, name: 'Un télescope' },
  { id: 'flags', of: 'streak', need: 3, name: 'Des fanions' },
  { id: 'lights', of: 'streak', need: 7, name: 'Une guirlande lumineuse' },
  { id: 'stars', of: 'streak', need: 30, name: 'Une guirlande d’étoiles' },
];
export const earned = (feats) => REWARDS.filter((r) => feats[r.of] >= r.need);

// Objects on top of the bookcase: [width, drawing]. They stand at y=70.
const OBJECTS = {
  tea: [46, `<g class="steam">${line('#fff9', 2.6, 'M16 36q-4-5 0-9t0-9M26 36q-4-5 0-9t0-9')}</g>${line('#0f6b5c', 4.5, 'M34 48c12-2 11 13-3 12')}<path d="M6 42h30l-3 19q-1 5-6 5H15q-5 0-6-5z" fill="#0f6b5c"/><path d="M6 42h30l-.8 5H6.8z" fill="#fff4"/><path d="M2 66h38q-2 4-7 4H9q-5 0-7-4z" fill="#f6efe2"/>`],
  globe: [50, `${line('#c9893a', 3.5, 'M10 12c-10 16-4 38 16 41 8 1 14-2 18-7')}<circle cx="27" cy="28" r="18.5" fill="#3f8fd0"/><path d="M15 17c5-5 12-6 15-3 1 4-5 4-5 8s-6 3-7 8c-4 0-7-7-3-13zM32 26c5-3 10 0 12 3-1 6-5 11-9 13-4-2-1-7-4-10-1-2-1-4 1-6zM19 37c4 0 6 3 5 7-3-1-6-4-5-7z" fill="#5fb368"/>${line('#c9893a', 4, 'M26 53v12')}<path d="M12 70q2-7 14-7t14 7z" fill="#8a4b25"/>`],
  trophy: [50, `${line('#d79a1c', 4, 'M13 18C1 16 4 36 17 37M37 18c12-2 9 18-4 19')}<path d="M11 12h28c1 20-3 32-14 32S10 32 11 12z" fill="#f2c230"/><path d="M29 12h10c1 20-3 32-14 32 6-6 5-20 4-32z" fill="#d79a1c"/><path d="M22 43h6l2 13H20z" fill="#d79a1c"/><path d="M12 70V59q0-3 3-3h20q3 0 3 3v11z" fill="#3a1a2e"/><path d="M23 18l2 5 5 .4-4 3.4 1.3 5L23 29l-4.3 2.8 1.3-5-4-3.4 5-.4z" fill="#fff6"/>`],
  candle: [34, `<g class="flame"><path d="M17 16c8 9 6 17 0 17s-8-8 0-17z" fill="#ff9a3d"/><path d="M17 23c4 5 3 9 0 9s-4-4 0-9z" fill="#ffe27a"/></g>${line('#2a1020', 1.8, 'M17 32v5')}<path d="M10 37q7-3 14 0v27H10z" fill="#fff6e6"/><path d="M10 37q7-3 14 0v7q-2 6-4 0-3-3-5 4-3 2-5-3z" fill="#f3dcc0"/><path d="M3 63h28q-1 7-7 7H10q-6 0-7-7z" fill="#7b2d8b"/>`],
  lamp: [52, `<path class="glow" d="M10 32h32l8 38H2z" fill="#ffe27a" opacity=".55"/>${line('#c9893a', 4, 'M26 33v31')}<path d="M15 5h22l9 28H6z" fill="#c8102e"/><path d="M28 5h9l9 28H31z" fill="#0002"/><path d="M13 70q1-8 13-8t13 8z" fill="#c9893a"/>`],
  telescope: [60, `${line('#8a4b25', 4, 'M30 38L18 68M30 38l12 30M30 38v28')}<g transform="rotate(-28 30 34)"><path d="M4 28h16v12H4z" fill="#d79a1c"/><path d="M18 26h20v16H18z" fill="#1f3fbf"/><path d="M36 23h18v22H36z" fill="#3a5bdc"/><path d="M51 21h5v26h-5z" fill="#d79a1c"/></g><circle cx="30" cy="38" r="4" fill="#f2c230"/>`],
};
const thing = (id) => drawing('thing', OBJECTS[id][0], 70, OBJECTS[id][1]);
const GARLANDS = ['stars', 'lights', 'flags']; // the best one is hung

// What stands around a bookcase. `seed` is the year plus the day, so the cats change places every day.
// `got` lists the ids of the decorations that the year has earned.
export function decorate(seed, got) {
  const pick = (list, n) => list[n % list.length];
  const cat = (poses, pose, coat, height, worn) => drawing(`cat ${coat[4]}`, 110, height, pick(poses, pose)(coat, worn));
  const top = cat(ON_TOP, seed + Math.floor(seed / 3), pick(COATS, seed), 80, got);
  const beside = cat(BESIDE, seed, pick(COATS, seed + 1), 120);
  // The hardest ones come first: those that don't fit in the width are left out.
  const things = REWARDS.filter((r) => got.includes(r.id) && OBJECTS[r.id]).sort((a, b) => level(b) - level(a)).map((r) => thing(r.id)).join('');
  const garland = GARLANDS.find((g) => got.includes(g));
  return `${garland ? `<div class="garland ${garland}" aria-hidden="true"></div>` : ''}<div class="top${seed % 2 ? ' right' : ''}" aria-hidden="true">${top}<div class="things">${things}</div></div><div class="beside" aria-hidden="true">${beside}</div>`;
}
const level = (r) => REWARDS.filter((x) => x.of === r.of).indexOf(r);

// The picture of one decoration in the list.
export function rewardIcon({ id, of }) {
  if (OBJECTS[id]) return thing(id);
  if (of === 'month') return drawing('thing', 60, 70, head(COATS[1], 30, 40, { worn: [id] }));
  return `<div class="garland ${id}"></div>`;
}
