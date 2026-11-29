import { decodeDoodle, stickerShape, STICKER_INFO, MARK_INK, DOODLE_COLS, DOODLE_ROWS } from './marks.js';
// A folded paper dart. Local space: nose toward -z, up +y, right wing +x, length ≈ 1.
const N = [0, 0, -0.56];          // nose
const T = [0, 0, 0.44];           // tail of the top spine fold
const FLAP = [0, 0.012, -0.04];   // where the nose flaps meet on the spine
const side = s => ({
  crease: [0.2*s, 0.045, 0.44],   // wing crease at the trailing edge
  tip: [0.43*s, 0.125, 0.44],     // wing tip, raised for dihedral
  flap: [0.085*s, 0.026, -0.04],  // nose flap corner, layered over the inner panel
  keel: [0.016*s, -0.17, 0.38],   // keel sheets fold down in a narrow V
  keelFront: [0.008*s, -0.045, -0.22]
});
const sub = (a,b) => a.map((v,i) => v-b[i]);
const cross = (a,b) => [a[1]*b[2]-a[2]*b[1], a[2]*b[0]-a[0]*b[2], a[0]*b[1]-a[1]*b[0]];
function normal(points, hint) {
  const n = cross(sub(points[1],points[0]), sub(points[2],points[0]));
  const l = Math.hypot(...n), dot = n[0]*hint[0]+n[1]*hint[1]+n[2]*hint[2];
  return n.map(v => (dot < 0 ? -v : v)/l + 0);
}

export function buildPlaneMesh() {
  const triangles = [], edges = [[N,T]];
  for (const s of [-1, 1]) {
    const p = side(s);
    const tri = (points, tone, hint) => triangles.push({points, tone, normal: normal(points, hint)});
    tri([N, T, p.crease], 'main', [0,1,0]);          // inner wing panel
    tri([N, p.crease, p.tip], 'main', [0,1,0]);      // outer wing panel, folded up at the crease
    tri([N, FLAP, p.flap], 'soft', [0,1,0]);         // nose flap layer
    tri([N, T, p.keel], 'dark', [s,0,0]);            // keel sheet, rear
    tri([N, p.keel, p.keelFront], 'dark', [s,0,0]);  // keel sheet, front
    edges.push([N,p.tip],[T,p.tip],[N,p.crease],[N,p.flap],[T,p.keel],[p.keel,p.keelFront]);
  }
  return {triangles, edges};
}

// --- Wing decorations -------------------------------------------------------------------------
// Each wing is a cone from the nose: point(s, d) = N + d·(E(s) − N), with E running along the trailing edge
// spine → crease (s ≤ ½, inner panel) → tip (s ≥ ½, outer panel). A shape whose vertices share one panel is flat on it.
const lerp = (a, b, t) => a.map((v, i) => v + (b[i]-v)*t);
export function wingPoint(sign, s, d) {
  const p = side(sign);
  const edge = s <= 0.5 ? lerp(T, p.crease, s*2) : lerp(p.crease, p.tip, s*2 - 1);
  return N.map((v, i) => v + (edge[i]-v)*d);
}
export function wingPanels() {
  return [-1, 1].flatMap(s => { const p = side(s); return [[N, T, p.crease], [N, p.crease, p.tip]]; });
}
const panelNormal = (sign, outer) => { const p = side(sign); return normal(outer ? [N, p.crease, p.tip] : [N, T, p.crease], [0, 1, 0]); };
const norm = v => { const l = Math.hypot(...v); return v.map(x => x/l); };
const DOODLE_LIFT = 0.005, STICKER_LIFT = 0.009, STICKER_R = 0.062;
const STICKER_AT = [0.75, 0.8];   // middle of the outer panel, toward the trailing edge

/** Thin coplanar geometry for marks {sticker, doodle} on top and underside of both wings. */
export function buildMarkMesh(marks, {cols = DOODLE_COLS, rows = DOODLE_ROWS} = {}) {
  const triangles = [], edges = [];
  const bits = decodeDoodle(marks?.doodle);
  const shape = stickerShape(marks?.sticker);
  for (const sign of [-1, 1]) {
    for (const face of [1, -1]) {
      const add = (points, outer, lift, color) => {
        const n = panelNormal(sign, outer).map(v => v*face);
        triangles.push({points: points.map(p => p.map((v, i) => v + n[i]*lift)), normal: n.map(v => v + 0), color});
      };
      // Doodle: one quad per painted cell, with a small gap between cells for a pixel-art look.
      const gs = 0.06/cols, gd = 0.06*0.58/rows;
      for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
        if (!bits[r*cols + c]) continue;
        const s0 = c/cols + gs, s1 = (c+1)/cols - gs, d0 = 0.42 + r*0.58/rows + gd, d1 = 0.42 + (r+1)*0.58/rows - gd;
        const q = [[s0, d0], [s1, d0], [s1, d1], [s0, d1]].map(([s, d]) => wingPoint(sign, s, d));
        const outer = c >= cols/2;
        add([q[0], q[1], q[2]], outer, DOODLE_LIFT, MARK_INK);
        add([q[0], q[2], q[3]], outer, DOODLE_LIFT, MARK_INK);
      }
      if (!shape) continue;
      // Sticker: an affine frame in the outer panel's plane, +y toward the nose.
      const [sc, dc] = STICKER_AT, center = wingPoint(sign, sc, dc);
      const u = norm(wingPoint(sign, sc + 0.02, dc).map((v, i) => v - wingPoint(sign, sc - 0.02, dc)[i]));
      const n = panelNormal(sign, true);
      let v = norm(cross(n, u));
      if (v[2] > 0) v = v.map(x => -x);    // nose is −z
      const at = ([x, y]) => center.map((c, i) => c + (u[i]*x + v[i]*y)*STICKER_R);
      for (const t of shape.triangles) add(t.map(at), true, STICKER_LIFT, STICKER_INFO[marks.sticker].fill);
      const lift = n.map(x => x*(STICKER_LIFT + 0.0015)*face);
      const loop = shape.outline.map(p => at(p).map((c, i) => c + lift[i]));
      loop.forEach((p, i) => edges.push([p, loop[(i+1) % loop.length]]));
    }
  }
  return {triangles, edges};
}
