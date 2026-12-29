// The cats and decorations on the bookcases, drawn as SVG. Nothing here depends on the page.

// ---------- Cats ----------

// The three cats of the house. `called` is what the page calls them, and can be their name. `marks` are the stripes on the body, `bands` the ones on the legs, `rings` the ones on the
// tail, `mask` the darker face of the cream cat and `blaze` the light stripe on its forehead. A cat without one has no such line.
const COATS = [
  { name: 'black', called: 'le chat noir', fur: '#2b272d', light: '#38333b', paw: '#3a353d', tail: '#2b272d', tip: '#2b272d', ear: '#2b272d', inner: '#6b4f52', brow: '#403a43', nose: '#7a6468', ink: '#a79da6', eye: '#d6de7c' },
  { name: 'gray', called: 'le chat gris', fur: '#a3a1a3', light: '#e0cfba', paw: '#cdbfb0', tail: '#a3a1a3', tip: '#4d4a50', ear: '#8d8a8d', inner: '#eab6a8', brow: '#55525a', nose: '#c98878', ink: '#2a1020', eye: '#d9ab3c', marks: '#5a575f', bands: '#6d6a71', rings: '#5a575f' },
  { name: 'cream', called: 'le chat crème', fur: '#f5e9d8', light: '#fffaf1', paw: '#e6d5c3', tail: '#aba19d', tip: '#544c4b', ear: '#8f807a', inner: '#e3b3a0', brow: '#8f807a', nose: '#d98f6a', ink: '#3a2a2a', eye: '#5b9bd5', bands: '#d9c4b0', rings: '#857a77', mask: '#b8aaa3', blaze: '#edcfae' },
];

const line = (colour, width, d, more = '') => (colour ? `<path d="${d}" fill="none" stroke="${colour}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round"${more}/>` : '');
const striped = (colour, width, d) => line(colour, width, d, ' style="stroke-linecap:butt;stroke-dasharray:3 5;stroke-dashoffset:-3"');
const tail = (c, d, tip) => line(c.tail, 9, d) + striped(c.rings, 9, d) + line(c.tip, 9, tip);
const leg = (c, d, width = 10) => line(c.fur, width, d) + striped(c.bands, width, d);
const marks = (c, d) => line(c.marks, 4.5, d);

// The head is drawn around 0,0. `worn` lists the clothes that the year has earned, and `hat` is the one of
// the season. A crown leaves no room for it.
function head(c, x, y, { asleep, happy, worn = [], hat, turn = 0 } = {}) {
  const eyes = happy ? line(c.ink, 1.9, 'M-10 0q3.5-4.5 7 0M3 0q3.5-4.5 7 0') : asleep ? line(c.ink, 1.8, 'M-10-1q3.5 3.5 7 0M3-1q3.5 3.5 7 0')
    : `<g class="eyes" fill="${c.eye}"><ellipse cx="-6.5" cy="-1" rx="2.9" ry="3.4"/><ellipse cx="6.5" cy="-1" rx="2.9" ry="3.4"/><g fill="#17161a"><ellipse cx="-6.5" cy="-1" rx="1.4" ry="2.7"/><ellipse cx="6.5" cy="-1" rx="1.4" ry="2.7"/></g><g fill="#fff"><circle cx="-5.7" cy="-2.2" r=".8"/><circle cx="7.3" cy="-2.2" r=".8"/></g></g>`;
  return `<g transform="translate(${x} ${y}) rotate(${turn})">
    ${worn.includes('scarf') ? '<path d="M-12 9Q0 19 12 9l1 6Q0 25-13 15z" fill="#c8102e"/><path d="M5 15l8 13-8 2-5-13z" fill="#a30d26"/>' : ''}
    <path d="M-16-3l1-17 12 8zM16-3l-1-17-12 8z" fill="${c.ear}"/><path d="M-13-9l.5-6 5 4zM13-9l-.5-6-5 4z" fill="${c.inner}"/>
    <ellipse rx="17" ry="13.5" fill="${c.fur}"/>${c.mask ? `<path d="M0-9c8-3 15 1 15 8 0 8-7 13.5-15 13.5S-15 7-15-1c0-7 7-11 15-8z" fill="${c.mask}"/>` : ''}${line(c.blaze, 5, 'M0-9V1')}${line(c.brow, 2.4, 'M0-12v5M-5-11v3M5-11v3')}${line(c.marks, 1.8, 'M-16 1l4 .5M-15 5l4-1M16 1l-4 .5M15 5l-4-1')}
    <ellipse cx="0" cy="6" rx="7.5" ry="5.5" fill="${c.light}"/>${eyes}
    <path d="M-2 3h4l-2 2.5z" fill="${c.nose}"/>${line(c.ink, 1.2, 'M0 5.5q-1.5 3-4 2M0 5.5q1.5 3 4 2')}
    ${worn.includes('glasses') ? `<g fill="#fff5" stroke="#1f3fbf" stroke-width="1.9"><circle cx="-6.5" cy="-1" r="5.6"/><circle cx="6.5" cy="-1" r="5.6"/><path d="M-1-2q1-1 2 0M-12-2l-4-1M12-2l4-1"/></g>` : ''}
    ${worn.includes('crown') ? '<path d="M-10-11l-2-12 6.5 5L0-26l5.5 8 6.5-5-2 12q-10-3-20 0z" fill="#f2c230"/><path d="M-10-11q10-3 20 0l.5-3.5q-10.5-3-21 0z" fill="#d79a1c"/><circle cy="-17" r="1.9" fill="#c8102e"/>' : HATS[hat] ?? ''}</g>`;
}
const HATS = {
  santa: '<path d="M-12-11C-10-24 0-30 9-26c7 2 10 8 10 13l-4 1c-1-4-3-6-5-6l2 7z" fill="#c8102e"/><path d="M-13-12q13-5 26 0" fill="none" stroke="#fff" stroke-width="5" stroke-linecap="round"/><circle cx="17" cy="-11" r="3.5" fill="#fff"/>',
  witch: '<path d="M-10-12L-1-34q5-3 9 2l-4 3 6 17z" fill="#4b2a6b"/><path d="M-10-12l2-5q8 3 16 0l2 5q-10 3-20 0z" fill="#e8622c"/><ellipse cy="-11.5" rx="19" ry="3.5" fill="#4b2a6b"/>',
  straw: '<path d="M-9-12c0-13 18-13 18 0z" fill="#efcf7f"/><path d="M-9.5-12q0-3 1-5 8.5 3 17 0 1 2 1 5z" fill="#c8102e"/><ellipse cy="-11.5" rx="20" ry="3.5" fill="#e3bc62"/>',
  flower: '<g transform="translate(11 -12)"><g fill="#fff"><circle cy="-4" r="3"/><circle cx="3.8" cy="-1.2" r="3"/><circle cx="2.4" cy="3.2" r="3"/><circle cx="-2.4" cy="3.2" r="3"/><circle cx="-3.8" cy="-1.2" r="3"/></g><circle r="2.5" fill="#ffc83d"/></g>',
};

// Cats on top. Their feet are at y=80, and a tail or a paw may hang over the edge.
const ON_TOP = [
  // asleep
  (c, o) => `<g class="tail">${tail(c, 'M93 73c10 6 12 14 5 25', 'M99 95l-1 3')}</g>
    <path class="breath" d="M14 80C8 54 34 43 60 45c28 1 42 15 40 35z" fill="${c.fur}"/>${marks(c, 'M48 47l1 9M59 46v11M70 47l-1 12M81 51l-3 11M91 58l-5 9')}
    <path d="M42 80q2-8 12-8t12 8z" fill="${c.paw}"/>${head(c, 31, 64, { asleep: true, ...o, turn: -6 })}`,
  // sitting
  (c, o) => `<g class="tail">${tail(c, 'M72 74c16 0 18 12 11 24', 'M84 95l-1 3')}</g>
    <path d="M28 80c-4-26 7-44 24-44s28 18 24 44z" fill="${c.fur}"/>${marks(c, 'M70 46l-6 4M74 54l-9 3M76 62l-10 2M77 70l-9 1M31 52l5 2M28 61l7 1M27 70l7 0')}<path d="M43 45q9 6 18 0l-2 24H45z" fill="${c.light}"/>
    ${leg(c, 'M45 62v12M59 62v12')}<path d="M37 80q1-7 8-7t8 7zM51 80q1-7 8-7t8 7z" fill="${c.paw}"/>${head(c, 52, 30, o)}`,
  // lying down, with a paw over the edge
  (c, o) => `<g class="tail up">${tail(c, 'M94 72c18-4 6-22 14-32', 'M107 43l1-3')}</g>
    <path d="M16 80c-2-20 22-26 46-26 26 0 40 10 38 26z" fill="${c.fur}"/>${marks(c, 'M56 54v9M67 54l-1 12M78 57l-2 11M89 62l-4 10')}
    ${leg(c, 'M46 74v18')}${line(c.paw, 10, 'M46 91v2')}<path d="M18 80q1-8 9-8t9 8z" fill="${c.paw}"/>${head(c, 33, 53, { ...o, turn: 5 })}`,
];
// A cat on top that was stroked, on its back with its paws in the air.
const ROLLED = (c, o) => `<g class="tail">${tail(c, 'M92 74c12 2 16-6 14-14', 'M106 62v-2')}</g>
    <path d="M22 80c-6-20 16-29 40-29 26 0 40 12 34 29z" fill="${c.fur}"/>${marks(c, 'M50 80l1-6M62 80v-7M74 80l-1-6M85 80l-2-5')}<path d="M40 60q22-13 46 1-22 14-46-1z" fill="${c.light}"/>
    <g class="paws">${leg(c, 'M47 58l-5-15M59 56l1-16M79 57l4-14M89 62l9-10', 9)}${line(c.paw, 9, 'M42.5 44.5l-.5-1.5M60 41v-1M82.5 44.5l.5-1.5M97 53l1-1')}</g>${head(c, 24, 63, { ...o, hat: '', worn: (o.worn ?? []).filter((x) => x !== 'crown'), turn: -155 })}`;
// At night all three sleep in one pile. The one on the left wears what the year has earned.
const PILE = (coats, o) => {
  const sleeper = (c, more) => `<path class="breath" d="M14 80C8 54 34 43 60 45c28 1 42 15 40 35z" fill="${c.fur}"/>${marks(c, 'M48 47l1 9M59 46v11M70 47l-1 12M81 51l-3 11M91 58l-5 9')}${tail(c, 'M94 72c0 6-20 5-44 4', 'M53 76h-3')}${head(c, 31, 64, { asleep: true, ...more, turn: -6 })}`;
  const [left, above, right] = coats;
  return `<g transform="translate(40 -26)">${sleeper(above, { happy: o.happy, hat: o.hat })}</g><g transform="translate(176 0) scale(-1 1)">${sleeper(right, { happy: o.happy })}</g>${sleeper(left, o)}
    <g class="zzz" fill="none" stroke="#fbe6df" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M50 14h6l-6 7h6"/><path d="M61 1h8l-8 9h8"/></g>`;
};
// Cats on the floor, to the right of the bookcase. Their feet are at y=120, and the wood is at x=0.
const BESIDE = [
  // reaching up along the wood
  (c, o) => `<g class="tail">${tail(c, 'M66 106c18 6 26-6 20-20', 'M87 89l-1-3')}</g>
    ${leg(c, 'M34 58L6 38M38 66L6 54', 9)}${line(c.paw, 9, 'M7 38.5L5 37M7 54.5L5 54')}
    <path d="M22 56c6-10 26-8 32 6 6 16 22 34 16 58H38c2-20-14-40-16-64z" fill="${c.fur}"/>${marks(c, 'M52 62l-9 3M56 71l-10 3M61 80l-10 3M66 89l-10 2M70 98l-9 1')}
    <path d="M30 120q1-8 11-8t11 8zM52 120q1-8 11-8t11 8z" fill="${c.paw}"/>${head(c, 38, 42, { ...o, turn: -8 })}`,
  // sitting next to a ball of wool
  (c, o) => `<g transform="translate(-14 40)"><g class="tail">${tail(c, 'M34 75c-14 0-18-10-9-18', 'M27 55l-2 2')}</g>
    <path d="M28 80c-4-26 7-44 24-44s28 18 24 44z" fill="${c.fur}"/>${marks(c, 'M31 51l6 3M28 60l8 2M27 69l8 0M71 49l-7 3M75 58l-8 2')}<path d="M43 45q9 6 18 0l-2 24H45z" fill="${c.light}"/>
    ${leg(c, 'M45 62v12M60 60l12 8')}<path d="M37 80q1-7 8-7t8 7z" fill="${c.paw}"/>${line(c.paw, 9, 'M72 68l2 1')}${head(c, 52, 30, { ...o, turn: 7 })}</g>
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
const thing = (id) => drawing(`thing ${id}`, OBJECTS[id][0], 70, OBJECTS[id][1]);
const GARLANDS = ['stars', 'lights', 'flags']; // the best one is hung

// ---------- Seasons ----------

// From which day of the year each season starts, as month and day.
const SEASONS = [['01-01', 'christmas'], ['01-07', 'winter'], ['03-01', 'spring'], ['06-01', 'summer'], ['09-01', 'autumn'], ['10-01', 'halloween'], ['11-01', 'autumn'], ['12-01', 'christmas']];
export const seasonOf = (day) => SEASONS.findLast(([from]) => from <= day.slice(5))[1];
const HAT = { christmas: 'santa', spring: 'flower', summer: 'straw', halloween: 'witch' };

// What stands in a pot after the last book.
const POT = '<path fill="#f6efe2" d="M10 66h38l-5 38H15z"/><path fill="#0002" d="M36 66h12l-5 38h-9z"/>';
const GREEN = '#3f8f4f', tulip = (x, y, colour) => `<path d="M${x - 8} ${y - 9}l5 4 3-6 3 6 5-4c2 12-2 17-8 17s-10-5-8-17z" fill="${colour}"/>`;
const leaf = (x, y, colour, turn) => `<path transform="translate(${x} ${y}) rotate(${turn})" d="M0 9C-9 3-7-6 0-11 7-6 9 3 0 9z" fill="${colour}"/>`;
const usual = `<g fill="none" stroke="${GREEN}" stroke-width="9" stroke-linecap="round"><path d="M29 70C28 46 27 30 30 8"/><path d="M27 70C22 50 16 40 8 30"/><path d="M31 70c5-20 11-30 19-38" stroke="#5fb368"/><path d="M29 72c-6-10-13-14-22-16" stroke="#5fb368"/></g>${POT}`;
const PLANTS = {
  christmas: `${line('#8a4b25', 6, 'M29 70V58')}<path d="M29 6l12 20h-5l11 17h-6l12 19H5l12-19h-6l11-17h-5z" fill="#2f7a44"/><path d="M29 6l12 20h-5l11 17h-6l12 19H34z" fill="#0002"/><g><circle cx="24" cy="30" r="3" fill="#ffd23f"/><circle cx="35" cy="38" r="3" fill="#ff6b6b"/><circle cx="19" cy="50" r="3" fill="#6fd3ff"/><circle cx="31" cy="54" r="3" fill="#ffd23f"/><circle cx="43" cy="56" r="3" fill="#ff6b6b"/></g><path d="M29-2l2.5 5.5 6 .7-4.5 4 1.2 6L29 11.200l-5.2 3 1.2-6-4.5-4 6-.700z" fill="#f2c230"/>${POT}`,
  winter: usual,
  spring: `${line(GREEN, 4, 'M29 70V24M27 70C24 52 18 46 13 38M31 70c2-16 8-24 14-32')}${line('#5fb368', 7, 'M27 70c-4-8-10-12-16-13M31 70c4-8 10-11 16-12')}${tulip(29, 18, '#e8447a')}${tulip(12, 33, '#ffc83d')}${tulip(46, 33, '#b06be0')}${POT}`,
  summer: `${line(GREEN, 5, 'M29 70V30')}${line('#5fb368', 8, 'M28 62c-5-8-10-10-15-10M30 56c5-8 10-10 15-9')}<g fill="#ffc21f">${Array.from({ length: 12 }, (_, i) => `<ellipse cx="29" cy="7" rx="4.2" ry="8" transform="rotate(${i * 30} 29 22)"/>`).join('')}</g><circle cx="29" cy="22" r="9" fill="#6a3418"/><circle cx="29" cy="22" r="5" fill="#8a4b25"/>${POT}`,
  autumn: `${line('#8a4b25', 4, 'M29 70V22M29 52L14 36M29 44l15-14')}${leaf(29, 15, '#c8402a', 0)}${leaf(12, 32, '#e8872c', -40)}${leaf(46, 26, '#f2b02e', 40)}${leaf(19, 50, '#c8402a', -75)}${leaf(39, 45, '#e8872c', 70)}${leaf(21, 24, '#f2b02e', -25)}${POT}`,
  halloween: `${line('#4f7a33', 6, 'M30 66c0-7 3-10 8-12')}<ellipse cx="15" cy="84" rx="14" ry="19" fill="#e0701c"/><ellipse cx="43" cy="84" rx="14" ry="19" fill="#e0701c"/><ellipse cx="29" cy="84" rx="15" ry="20" fill="#f28a2e"/><g class="flame" fill="#ffe27a"><path d="M12 80l6-8 5 8zM35 80l5-8 6 8zM26 85l3-5 3 5z"/><path d="M11 88q18 7 36 0-4 11-10 11l-2-4-4 5-4-5-4 4c-6 0-10-3-12-11z"/></g>`,
};
export const plant = (season) => `<li class="plant" aria-hidden="true"><svg viewBox="0 0 58 104">${PLANTS[season]}</svg></li>`;

// ---------- Around a bookcase ----------

const POSES = { top: ON_TOP, beside: BESIDE };
const COLOUR = Object.fromEntries(COATS.map((c) => [c.name, c]));
// Draws the cat described by the data of its button. `mood` is what stroking it does: 'purr' or 'roll'.
export function catDrawing({ pet, pose, coat, worn, hat }, mood) {
  const o = { worn: worn.split(' '), hat, happy: !!mood };
  if (pet === 'pile') return drawing('cat', 176, 80, PILE(coat.split(' ').map((name) => COLOUR[name]), o));
  const c = COLOUR[coat];
  return drawing(`cat ${coat}`, 110, pet === 'top' ? 80 : 120, (mood === 'roll' ? ROLLED : POSES[pet][pose])(c, o));
}
export const calls = (coat) => COLOUR[coat].called;

// What holds the last book. Each year has its own.
const BOOKENDS = [
  '<path d="M3 104V34q0-5 5-5t5 5v62h21q4 0 4 8z" fill="#d79a1c"/><path d="M3 104v-8h31q4 0 4 8z" fill="#b57c12"/><circle cx="8" cy="29" r="6" fill="#f2c230"/>',
  '<path d="M3 104V44c22 2 35 20 35 60z" fill="#d9d4dc"/><path d="M3 70c10-4 14 4 32 8M3 88c12 4 20-4 34 2" fill="none" stroke="#a9a1b0" stroke-width="2.5" stroke-linecap="round"/>',
  '<path d="M3 104V58l17-18 17 18v46z" fill="#c8102e"/><path d="M0 60l20-22 20 22" fill="none" stroke="#7d0a1c" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/><path d="M14 104V86q0-6 6-6t6 6v18z" fill="#7d0a1c"/><rect class="window" x="14" y="62" width="12" height="11" rx="1.5" fill="#ffe27a"/>',
];
export const bookend = (year) => `<li class="bookend" aria-hidden="true"><svg viewBox="0 0 42 104">${BOOKENDS[year % BOOKENDS.length]}</svg></li>`;

// Where the three cats are today, for each of `n` bookcases from the top of the page: { tops, beside, spare }. Each cat is
// in one place, on one of the first four bookcases. A cat `beside` has no room on a narrow screen, and is then on top
// instead if it is the `spare`. At night they all sleep on the first bookcase: { pile }.
export function placeCats(n, day, night) {
  const cats = [0, 1, 2].map((i) => COATS[(day + i) % COATS.length].name), out = Array.from({ length: n }, () => ({ tops: [] }));
  if (night) out[0].pile = cats;
  else if (n === 1) out[0] = { tops: cats.slice(0, 2), beside: cats[2] };
  else if (n === 2) (out[day % 2] = { tops: [cats[0]], beside: cats[1], spare: true }), (out[1 - day % 2] = { tops: [cats[2]] });
  else {
    const free = n > 3 ? 1 + (day % 3) : -1; // the first bookcase always has a cat
    [0, 1, 2, 3].filter((i) => i !== free && i < n).forEach((at, i) => (out[at] = (day + i) % 2 ? { tops: [], beside: cats[i], spare: true } : { tops: [cats[i]] }));
  }
  return out;
}

// What stands around a bookcase. `seed` is the year plus the day, so the cats change their poses every day.
// `got` lists the ids of the decorations that the year has earned, and `cats` is this bookcase's part of placeCats().
export function decorate(seed, got, season, cats, night) {
  const cat = (pet, pose, coat, worn, spare) => {
    const data = { pet, pose: POSES[pet] ? pose % POSES[pet].length : 0, coat, worn: worn.join(' '), hat: HAT[season] ?? '' };
    return `<button type="button" class="pet${spare ? ' spare' : ''}" ${Object.entries(data).map(([k, v]) => `data-${k}="${v}"`).join(' ')} aria-label="Caresser ${pet === 'pile' ? 'les trois chats' : calls(coat)}">${catDrawing(data)}</button>`;
  };
  const top = cats.pile ? cat('pile', 0, cats.pile.join(' '), got)
    : [...cats.tops, ...(cats.spare ? [cats.beside] : [])].map((coat, i) => cat('top', seed + i, coat, i ? [] : got, i >= cats.tops.length)).join('');
  const beside = cats.beside ? cat('beside', seed, cats.beside, cats.tops.length ? [] : got) : '';
  // The hardest ones come first: those that don't fit in the width are left out.
  // At night the ones that give light come before them.
  const lit = (r) => night && ['lamp', 'candle'].includes(r.id);
  const things = REWARDS.filter((r) => got.includes(r.id) && OBJECTS[r.id]).sort((a, b) => !!lit(b) - !!lit(a) || level(b) - level(a)).map((r) => thing(r.id)).join('');
  const garland = GARLANDS.find((g) => got.includes(g));
  return `<div class="edge ${season}" aria-hidden="true"></div>${garland ? `<div class="garland ${garland}" aria-hidden="true"></div>` : ''}<div class="top${seed % 2 ? ' right' : ''}">${top}<div class="things" aria-hidden="true">${things}</div></div>${beside && `<div class="beside">${beside}</div>`}`;
}
const level = (r) => REWARDS.filter((x) => x.of === r.of).indexOf(r);

// The picture of one decoration in the list.
export function rewardIcon({ id, of }) {
  if (OBJECTS[id]) return thing(id);
  if (of === 'month') return drawing('thing', 60, 70, head(COATS[1], 30, 40, { worn: [id] }));
  return `<div class="garland ${id}"></div>`;
}
