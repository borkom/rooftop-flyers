// Plane decorations shared by phone, sky and server. Pure (no DOM): the server imports this as its validator.
export const STICKERS = ['none', 'star', 'bolt', 'heart'];
export const STICKER_INFO = {
  none: {label: 'None', glyph: '·'},
  star: {label: 'Star', glyph: '★', fill: '#fff1a8'},
  bolt: {label: 'Lightning', glyph: 'ϟ', fill: '#3d5bd9'},
  heart: {label: 'Heart', glyph: '♥', fill: '#e8365d'}
};
export const MARK_INK = '#3b2537';
export const DOODLE_COLS = 12, DOODLE_ROWS = 8;   // columns run spine → wing tip, rows nose → trailing edge
const CELLS = DOODLE_COLS*DOODLE_ROWS, HEX = CELLS/4;
const DOODLE = new RegExp(`^[0-9a-f]{${HEX}}$`);
const BLANK = '0'.repeat(HEX);

/** Returns sanitised {sticker, doodle} or null if invalid. `undefined` means an undecorated plane. */
export function parseMarks(input) {
  if (input === undefined) return {sticker: 'none', doodle: null};
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
  const sticker = Object.hasOwn(input, 'sticker') ? input.sticker : 'none';
  const doodle = Object.hasOwn(input, 'doodle') ? input.doodle : null;
  if (typeof sticker !== 'string' || !STICKERS.includes(sticker)) return null;
  if (doodle !== null && doodle !== undefined && (typeof doodle !== 'string' || !DOODLE.test(doodle))) return null;
  return {sticker, doodle: doodle && doodle !== BLANK ? doodle : null};
}

export function encodeDoodle(bits) {
  let hex = '';
  for (let i = 0; i < CELLS; i += 4) hex += ((bits[i] ? 8 : 0) | (bits[i+1] ? 4 : 0) | (bits[i+2] ? 2 : 0) | (bits[i+3] ? 1 : 0)).toString(16);
  return hex === BLANK ? null : hex;
}

export function decodeDoodle(hex) {
  const bits = new Uint8Array(CELLS);
  if (typeof hex !== 'string' || !DOODLE.test(hex)) return bits;
  for (let n = 0; n < HEX; n++) { const v = parseInt(hex[n], 16); for (let b = 0; b < 4; b++) bits[n*4+b] = (v >> (3-b)) & 1; }
  return bits;
}

// 2D sticker shapes in a unit circle, +y toward the plane's nose. Triangles for fill, a closed loop for the ink outline.
const fan = (loop, c = [0, 0]) => loop.map((p, i) => [c, p, loop[(i+1) % loop.length]]);
const SHAPES = {
  star() {
    const loop = Array.from({length: 10}, (_, i) => { const a = Math.PI/2 + i*Math.PI/5, r = i % 2 ? 0.43 : 1; return [r*Math.cos(a), r*Math.sin(a)]; });
    return {triangles: fan(loop), outline: loop};
  },
  heart() {
    const raw = Array.from({length: 28}, (_, i) => { const t = i/28*Math.PI*2; return [16*Math.sin(t)**3, 13*Math.cos(t) - 5*Math.cos(2*t) - 2*Math.cos(3*t) - Math.cos(4*t)]; });
    const m = Math.max(...raw.map(p => Math.hypot(...p)));
    const loop = raw.map(([x, y]) => [x/m, y/m]);
    return {triangles: fan(loop), outline: loop};
  },
  bolt() {
    const [top, a, b, bottom, c, d] = [[0.33, 0.93], [-0.42, 0.02], [0.02, 0.02], [-0.3, -0.95], [0.45, 0.12], [0.05, 0.12]];
    return {triangles: [[top, a, b], [top, b, d], [b, bottom, c], [b, c, d]], outline: [top, a, b, bottom, c, d]};
  }
};
export function stickerShape(name) { return Object.hasOwn(SHAPES, name) ? SHAPES[name]() : null; }
