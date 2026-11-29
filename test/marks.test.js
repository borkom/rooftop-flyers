import test from 'node:test';
import assert from 'node:assert/strict';
import { parseMarks, encodeDoodle, decodeDoodle, STICKERS, DOODLE_COLS, DOODLE_ROWS, stickerShape } from '../public/marks.js';
import { buildPlaneMesh, buildMarkMesh, wingPoint, wingPanels } from '../public/plane-mesh.js';

const cells = list => { const bits = new Uint8Array(DOODLE_COLS*DOODLE_ROWS); for (const [c,r] of list) bits[r*DOODLE_COLS+c] = 1; return bits; };

test('marks validator accepts only bounded stickers and 12x8 doodles', () => {
  assert.deepEqual(parseMarks(undefined), {sticker:'none', doodle:null}, 'missing marks = plain plane');
  assert.ok(STICKERS.includes('star') && STICKERS.includes('bolt'));
  for (const sticker of STICKERS) assert.equal(parseMarks({sticker}).sticker, sticker);
  const hex = encodeDoodle(cells([[0,0],[11,7],[5,3]]));
  assert.match(hex, /^[0-9a-f]{24}$/);
  assert.deepEqual(parseMarks({sticker:'star', doodle:hex}), {sticker:'star', doodle:hex});
  assert.equal(parseMarks({sticker:'none', doodle:'0'.repeat(24)}).doodle, null, 'blank doodle normalises to null');
  assert.equal(encodeDoodle(new Uint8Array(96)), null);
  const bad = [null, 'star', 7, [], {sticker:'skull'}, {sticker:'__proto__'}, {sticker:'toString'}, {sticker:{}},
    {doodle:'f'.repeat(23)}, {doodle:'f'.repeat(25)}, {doodle:'F'.repeat(24)}, {doodle:'g'.repeat(24)}, {doodle:'f'.repeat(5000)},
    {doodle:12}, {doodle:['ff']}, {sticker:'star', doodle:{length:24}}];
  for (const input of bad) assert.equal(parseMarks(input), null, `rejects ${JSON.stringify(input)?.slice(0,60)}`);
  const extra = parseMarks({sticker:'bolt', doodle:null, script:'<img onerror>', __proto__:{polluted:1}});
  assert.deepEqual(Object.keys(extra).sort(), ['doodle','sticker'], 'only known fields survive');
});

test('doodle encoding round-trips every cell', () => {
  for (let i = 0; i < DOODLE_COLS*DOODLE_ROWS; i++) {
    const bits = new Uint8Array(DOODLE_COLS*DOODLE_ROWS); bits[i] = 1;
    assert.deepEqual([...decodeDoodle(encodeDoodle(bits))], [...bits]);
  }
  assert.equal(decodeDoodle('nope').length, 96, 'invalid hex decodes to a blank grid');
  assert.ok(decodeDoodle('nope').every(v => v === 0));
});

test('sticker shapes are non-degenerate 2D triangles within unit radius', () => {
  for (const name of STICKERS.filter(s => s !== 'none')) {
    const {triangles, outline} = stickerShape(name);
    assert.ok(triangles.length >= 3 && outline.length >= 4, name);
    for (const t of triangles) {
      const area = (t[1][0]-t[0][0])*(t[2][1]-t[0][1]) - (t[2][0]-t[0][0])*(t[1][1]-t[0][1]);
      assert.ok(Math.abs(area) > 1e-4, `${name} triangle has area`);
      for (const p of t) assert.ok(Math.hypot(...p) <= 1.0001, `${name} fits unit radius`);
    }
  }
  assert.equal(stickerShape('none'), null);
});

// Geometry: every mark triangle must sit flat on one folded wing panel (top or underside), inside it.
const sub = (a,b) => a.map((v,i) => v-b[i]);
const dot = (a,b) => a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const cross = (a,b) => [a[1]*b[2]-a[2]*b[1], a[2]*b[0]-a[0]*b[2], a[0]*b[1]-a[1]*b[0]];
function onPanel(p, panel) {
  const [a,b,c] = panel; const n = cross(sub(b,a), sub(c,a)); const nl = Math.hypot(...n); const u = n.map(v => v/nl);
  const dist = dot(sub(p,a), u);
  const q = p.map((v,i) => v - u[i]*dist);
  const v0 = sub(b,a), v1 = sub(c,a), v2 = sub(q,a);
  const d00 = dot(v0,v0), d01 = dot(v0,v1), d11 = dot(v1,v1), d20 = dot(v2,v0), d21 = dot(v2,v1), den = d00*d11-d01*d01;
  const v = (d11*d20-d01*d21)/den, w = (d00*d21-d01*d20)/den;
  return {dist, inside: v >= -1e-6 && w >= -1e-6 && v+w <= 1+1e-6};
}
function check(mesh) {
  const panels = wingPanels();
  const faces = {'1':0, '-1':0};
  for (const t of mesh.triangles) {
    const hit = panels.find(panel => t.points.every(p => { const o = onPanel(p, panel); return o.inside && Math.abs(o.dist) < 0.012; }));
    assert.ok(hit, `mark triangle lies on one wing panel: ${JSON.stringify(t.points)}`);
    const sides = t.points.map(p => Math.sign(onPanel(p, hit).dist));
    assert.ok(sides.every(s => s === sides[0] && s !== 0), 'lifted off the paper on one consistent side (no z-fighting)');
    faces[sides[0]]++;
    const n = cross(sub(hit[1],hit[0]), sub(hit[2],hit[0]));
    assert.equal(Math.sign(dot(n, t.normal)), sides[0], 'normal faces away from the paper');
    assert.ok(Math.abs(Math.hypot(...t.normal)-1) < 1e-6);
    assert.match(t.color, /^#[0-9a-f]{6}$/);
  }
  assert.equal(faces['1'], faces['-1'], 'visible from above and from below');
}

test('wing surface helper follows the folded wing and splits at the crease', () => {
  const {triangles} = buildPlaneMesh();
  const nose = triangles[0].points[0];
  assert.deepEqual(wingPoint(1, 0.3, 0), nose);
  const tip = wingPoint(1, 1, 1), crease = wingPoint(1, 0.5, 1), spine = wingPoint(1, 0, 1);
  assert.ok(tip[0] > crease[0] && crease[0] > spine[0] && tip[1] > crease[1], 'span grows outward and the outer panel tilts up');
  assert.deepEqual(wingPoint(-1, 0.7, 0.8), wingPoint(1, 0.7, 0.8).map((v,i) => i ? v : -v), 'mirrored');
  assert.equal(wingPanels().length, 4);
});

test('mark meshes sit on both wings, top and underside, and scale with the doodle', () => {
  assert.equal(buildMarkMesh({sticker:'none', doodle:null}).triangles.length, 0);
  const doodle = encodeDoodle(cells([[0,0],[5,4],[6,4],[11,7]]));
  const d = buildMarkMesh({sticker:'none', doodle});
  assert.equal(d.triangles.length, 4*2*2*2, '4 cells x 2 triangles x 2 wings x 2 faces');
  check(d);
  for (const sticker of ['star','bolt','heart']) {
    const s = buildMarkMesh({sticker, doodle:null});
    assert.ok(s.triangles.length > 0 && s.edges.length > 0, sticker);
    check(s);
    const xs = s.triangles.flatMap(t => t.points.map(p => p[0]));
    assert.ok(Math.min(...xs) < -0.1 && Math.max(...xs) > 0.1, `${sticker} on both wings`);
    assert.ok(new Set(s.triangles.map(t => t.color)).size >= 1);
  }
  const both = buildMarkMesh({sticker:'star', doodle});
  assert.equal(both.triangles.length, d.triangles.length + buildMarkMesh({sticker:'star', doodle:null}).triangles.length);
  const full = buildMarkMesh({sticker:'bolt', doodle:'f'.repeat(24)});
  assert.ok(full.triangles.length <= 96*8 + 200, 'worst case stays small');
  check(full);
});
