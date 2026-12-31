// Draws the page about one year of reading and puts it in a PDF file. Nothing here knows the books or the network:
// ui.js passes the words, the books' colours and the squares of the calendar.
const W = 595.28, H = 841.89, M = 36, SHARP = 3.5; // an A4 page in points, its margin, and pixels per point
const INK = '#2a1020', SOFT = '#6b3a45', WALL = '#f3a797', PAPER = '#fff6f1';
const EMPTY = '#f0dfd8', LEVELS = ['#b9bfe6', '#8593d6', '#5067c9', '#1f3fbf'], BLUE = LEVELS[3];
const FONTS = ['600 {}px Figtree', '400 {}px "Young Serif"', '600 {}px Antonio'];
const font = (i, size) => FONTS[i].replace('{}', size);

function box(g, x, y, w, h, r, fill) {
  g.fillStyle = fill;
  g.beginPath();
  g.roundRect(x, y, w, h, r);
  g.fill();
}
function write(g, text, x, y, style, colour = INK, align = 'left') {
  Object.assign(g, { font: style, fillStyle: colour, textAlign: align });
  g.fillText(text, x, y);
}
// The text, cut with "…" if it is wider than `width`, in the font that is set.
function cut(g, text, width) {
  if (g.measureText(text).width <= width) return text;
  const letters = [...text];
  while (letters.length && g.measureText(`${letters.join('').trimEnd()}…`).width > width) letters.pop();
  return `${letters.join('').trimEnd()}…`;
}
function twoLines(g, text, width) {
  const words = text.split(' ');
  let first = words.shift();
  while (words.length && g.measureText(`${first} ${words[0]}`).width <= width) first += ` ${words.shift()}`;
  return [cut(g, first, width), ...(words.length ? [cut(g, words.join(' '), width)] : [])];
}

// Shares the books out over as few boards as possible, about the same width on each. Returns { scale, rows }.
export function boards(widths, width, height) {
  for (let n = 1; ; n++) {
    const scale = (height / n - 9) / 200, total = widths.reduce((a, b) => a + b, 0) * scale, rows = [[]];
    let sum = 0;
    widths.forEach((w, i) => {
      if (sum + (w * scale) / 2 > (total * rows.length) / n && rows.length < n) rows.push([]);
      rows.at(-1).push(i);
      sum += w * scale;
    });
    if (n > 30 || rows.every((r) => r.reduce((a, i) => a + widths[i] * scale, 0) <= width)) return { scale, rows };
  }
}

function drawSpine(g, { c, t, font: f, band, height, width, title }) {
  box(g, 0, 0, width, height, [3, 3, 1, 1], c);
  const shade = g.createLinearGradient(0, 0, width, 0);
  for (const [at, colour] of [[0, '#fff3'], [0.18, '#fff0'], [0.7, '#0000'], [1, '#0004']]) shade.addColorStop(at, colour);
  box(g, 0, 0, width, height, [3, 3, 1, 1], shade);
  const thick = band === 3 ? 14 : 5;
  g.globalAlpha = band === 3 ? 0.35 : 0.75;
  g.fillStyle = t;
  if (band === 1 || band === 3) g.fillRect(0, 12, width, thick);
  if (band === 2 || band === 3) g.fillRect(0, height - 12 - thick, width, thick);
  g.globalAlpha = 1;
  g.save();
  g.translate(width / 2, 20 + thick);
  g.rotate(Math.PI / 2);
  g.textBaseline = 'middle';
  g.font = font(f, f === 2 ? 17 : 15);
  const room = height - 2 * (20 + thick), rows = width >= 38 ? twoLines(g, title, room) : [cut(g, title, room)];
  rows.forEach((row, i) => write(g, row, 0, 0.5 + (i - (rows.length - 1) / 2) * 17, g.font, t));
  g.restore();
}

function drawShelf(g, y, height, spines) {
  const wood = 8, inner = W - 2 * M - 2 * wood, { scale, rows } = boards(spines.map((s) => s.width), inner - 8, height - wood), tall = (height - wood) / rows.length;
  // Thicker books than on the site, if there is room for them.
  const thick = Math.min(1.8, (inner - 8) / Math.max(...rows.map((r) => r.reduce((a, i) => a + spines[i].width * scale, 0))));
  box(g, M, y, W - 2 * M, height, [4, 4, 0, 0], '#8a4b25');
  rows.forEach((row, i) => {
    const top = y + wood + i * tall, floor = top + tall - 8;
    g.fillStyle = '#6a3418';
    g.fillRect(M + wood, top, inner, tall - 8);
    const dim = g.createLinearGradient(0, top, 0, top + 18);
    dim.addColorStop(0, '#0006');
    dim.addColorStop(1, '#0000');
    g.fillStyle = dim;
    g.fillRect(M + wood, top, inner, 18);
    g.fillStyle = '#a9622f';
    g.fillRect(M + wood, floor, inner, 3);
    let x = M + wood + 4;
    for (const n of row) {
      const s = { ...spines[n], width: spines[n].width * thick };
      g.save();
      g.translate(x, floor - s.height * scale);
      g.scale(scale, scale);
      drawSpine(g, s);
      g.restore();
      x += s.width * scale;
    }
  });
}

function drawSquare(g, x, y, size, { level, later }) {
  if (later) g.globalAlpha = 0.45;
  if (level === null) {
    box(g, x, y, size, size, size / 5, EMPTY);
    g.strokeStyle = BLUE;
    g.lineWidth = 1.1;
    g.beginPath();
    g.roundRect(x + 0.55, y + 0.55, size - 1.1, size - 1.1, size / 6);
    g.stroke();
  } else box(g, x, y, size, size, size / 5, level ? LEVELS[level - 1] : EMPTY);
  g.globalAlpha = 1;
}

function drawCalendar(g, y, { title, weeks, months, weekdays, legend }) {
  const pad = 14, side = 14, step = (W - 2 * M - 2 * pad - side) / weeks.length, size = step - 1.5, left = M + pad + side, top = y + 48;
  box(g, M, y, W - 2 * M, 142, 9, PAPER);
  write(g, title, M + pad, y + 23, font(1, 13));
  weeks.forEach((week, i) => {
    const first = week.find((d) => d?.day.endsWith('-01'));
    if (first) write(g, months[+first.day.slice(5, 7) - 1], left + i * step, top - 5, '400 8px Figtree', SOFT);
    week.forEach((d, k) => d && drawSquare(g, left + i * step, top + k * step, size, d));
  });
  weekdays.forEach((name, k) => name && write(g, name, M + pad, top + k * step + size - 1.2, '400 8px Figtree', SOFT));
  // From right to left, so that the legend ends at the edge.
  let x = W - M - pad;
  for (const { level, label } of legend.toReversed()) {
    write(g, label, x, y + 131, '400 8px Figtree', SOFT, 'right');
    x -= g.measureText(label).width + size + 4;
    drawSquare(g, x, y + 131 - size + 0.8, size, { level });
    x -= 10;
  }
}

// `cats` are drawings (SVG) of 110 by 80 that sit on the shelf. Returns the canvas.
export async function drawReview({ heading, year, note, figures, spines, picks, days, cats }) {
  const canvas = Object.assign(document.createElement('canvas'), { width: Math.round(W * SHARP), height: Math.round(H * SHARP) });
  const g = canvas.getContext('2d');
  g.scale(SHARP, SHARP);
  // A canvas doesn't wait for fonts, and the letters decide which files are needed.
  const letters = `aé0${heading}${spines.map((s) => s.title).join('')}${picks.map((p) => p.title + p.author).join('')}`;
  await Promise.all([...FONTS, '400 {}px Figtree'].map((f) => document.fonts.load(f.replace('{}', 16), letters)));
  g.fillStyle = WALL;
  g.fillRect(0, 0, W, H);

  const shelf = 214, card = 84, gap = 10, lines = Math.ceil(picks.length / 3), blocks = [84, shelf, 54, lines * (card + gap) - gap, 142];
  const space = Math.min(26, (H - 2 * M - blocks.reduce((a, b) => a + b, 0)) / (blocks.length - 1));
  const at = blocks.map((_, i) => M + blocks.slice(0, i).reduce((a, b) => a + b + space, 0));
  write(g, heading, M, at[0] + 16, font(1, 19));
  write(g, year, M - 2, at[0] + 72, font(1, 62));
  if (note) {
    const x = M + g.measureText(year).width + 12;
    write(g, note, x, at[0] + 72, '400 10px Figtree', SOFT);
  }
  drawShelf(g, at[1], shelf, spines);
  for (const [i, svg] of cats.entries()) {
    const img = new Image();
    img.src = `data:image/svg+xml,${encodeURIComponent(svg.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg" overflow="visible"').replace(/viewBox="[^"]*"/, 'viewBox="-10 -20 130 130"').replace(/width="\d+" height="\d+"/, 'width="520" height="520"'))}`;
    await img.decode();
    g.drawImage(img, W - M - 100 * (cats.length - i), at[1] - 75, 97.5, 97.5); // the feet are at 80 of the drawing
  }

  const wide = (n) => (W - 2 * M - gap * (n - 1)) / n;
  figures.forEach(({ value, label }, i) => {
    const w = wide(figures.length), x = M + i * (w + gap);
    box(g, x, at[2], w, 54, 9, PAPER);
    write(g, value, x + 12, at[2] + 29, '600 23px Figtree');
    write(g, label, x + 12, at[2] + 44, '400 10px Figtree', SOFT);
  });
  picks.forEach(({ label, title, author, detail }, i) => {
    const w = wide(3), x = M + (i % 3) * (w + gap), y = at[3] + Math.floor(i / 3) * (card + gap);
    box(g, x, y, w, card, 9, PAPER);
    write(g, label, x + 12, y + 17, '600 9px Figtree', BLUE);
    g.font = font(1, 13);
    const rows = twoLines(g, title, w - 24);
    rows.forEach((row, k) => write(g, row, x + 12, y + 33 + k * 14, font(1, 13)));
    g.font = '400 9px Figtree';
    write(g, cut(g, author, w - 24), x + 12, y + 33 + (rows.length - 1) * 14 + 12, g.font, SOFT);
    write(g, detail, x + 12, y + 75, '600 9px Figtree');
  });
  drawCalendar(g, at[4], days);
  return canvas;
}

// A PDF file with the drawing as its only page.
export async function toPdf(canvas, title) {
  const jpeg = new Uint8Array(await (await new Promise((done) => canvas.toBlob(done, 'image/jpeg', 0.92))).arrayBuffer());
  const hex = (s) => `<FEFF${[...Array(s.length).keys()].map((i) => s.charCodeAt(i).toString(16).padStart(4, '0')).join('')}>`;
  const content = `q ${W} 0 0 ${H} 0 0 cm /Page Do Q`;
  const objects = [
    ['<</Type/Catalog/Pages 2 0 R/Lang(fr)/ViewerPreferences<</DisplayDocTitle true>>>>'],
    ['<</Type/Pages/Kids[3 0 R]/Count 1>>'],
    [`<</Type/Page/Parent 2 0 R/MediaBox[0 0 ${W} ${H}]/Contents 4 0 R/Resources<</XObject<</Page 5 0 R>>>>>>`],
    [`<</Length ${content.length}>>stream\n${content}\nendstream`],
    [`<</Type/XObject/Subtype/Image/Width ${canvas.width}/Height ${canvas.height}/ColorSpace/DeviceRGB/BitsPerComponent 8/Filter/DCTDecode/Length ${jpeg.length}>>stream\n`, jpeg, '\nendstream'],
    [`<</Title ${hex(title)}>>`],
  ];
  const parts = ['%PDF-1.4\n'], starts = [];
  let size = parts[0].length; // all the text is plain ASCII, so letters are bytes
  const put = (x) => (parts.push(x), (size += x.length));
  objects.forEach((object, i) => {
    starts.push(size);
    [`${i + 1} 0 obj\n`, ...object, '\nendobj\n'].forEach(put);
  });
  const table = size;
  put(`xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${starts.map((n) => `${String(n).padStart(10, '0')} 00000 n \n`).join('')}trailer<</Size ${objects.length + 1}/Root 1 0 R/Info 6 0 R>>\nstartxref\n${table}\n%%EOF`);
  return new Blob(parts, { type: 'application/pdf' });
}
