import test from 'node:test';
import assert from 'node:assert/strict';
import { buildPlaneMesh } from '../public/plane-mesh.js';
import { createFlight, stepFlight, simulate, RAIL } from '../public/flight.js';

const sub = (a,b) => a.map((v,i) => v-b[i]);
const cross = (a,b) => [a[1]*b[2]-a[2]*b[1], a[2]*b[0]-a[0]*b[2], a[0]*b[1]-a[1]*b[0]];
const len = v => Math.hypot(...v);

test('the paper plane mesh is a properly folded, symmetric dart', () => {
  const mesh = buildPlaneMesh();
  assert.ok(mesh.triangles.length >= 8, 'enough facets for wings, creases and keel');
  const all = mesh.triangles.flatMap(t => t.points);
  const nose = all.reduce((best,p) => p[2] < best[2] ? p : best);
  assert.ok(Math.abs(nose[0]) < 1e-9 && nose[2] < -0.4, 'nose points forward (-z) on the centreline');
  const span = Math.max(...all.map(p => Math.abs(p[0])));
  const tip = all.find(p => Math.abs(p[0]) === span);
  assert.ok(tip[1] > 0.02, 'wing tips sit above the spine (dihedral)');
  assert.ok(Math.min(...all.map(p => p[1])) < -0.1, 'keel folds below the spine');
  for (const p of all) assert.ok(all.some(q => Math.abs(q[0]+p[0])<1e-9 && q[1]===p[1] && q[2]===p[2]), 'mirror symmetric');
  const normals = new Set();
  for (const t of mesh.triangles) {
    assert.ok(['main','soft','dark'].includes(t.tone));
    const n = cross(sub(t.points[1],t.points[0]), sub(t.points[2],t.points[0]));
    assert.ok(len(n) > 1e-6, 'no degenerate facets');
    assert.ok(Math.abs(len(t.normal)-1) < 1e-6, 'unit normal');
    normals.add(t.normal.map(v => v.toFixed(2)).join());
  }
  assert.ok(normals.size >= 4, 'the folds create several distinct facet planes');
  assert.ok(new Set(mesh.triangles.map(t => t.tone)).size === 3, 'three paper tones');
  assert.ok(mesh.edges.length >= 5, 'crease and outline edges for ink lines');
});

test('flick direction sets the bank and turn direction', () => {
  const left = simulate({angle:-0.8,power:0.6}, 2.5);
  const right = simulate({angle:0.8,power:0.6}, 2.5);
  assert.ok(left.x < -1 && right.x > 1, `left x=${left.x} right x=${right.x}`);
  assert.ok(left.bank < -0.15 && right.bank > 0.15, 'banks into the turn');
  assert.ok(left.heading < right.heading);
  const mirror = simulate({angle:0.8,power:0.6}, 2.5);
  assert.deepEqual(mirror, right, 'deterministic');
});

test('more power flies farther, longer and higher', () => {
  const soft = createFlight({angle:0.1,power:0.1});
  const hard = createFlight({angle:0.1,power:1});
  assert.ok(hard.duration > soft.duration + 1);
  const a = simulate({angle:0.1,power:0.1}, 3), b = simulate({angle:0.1,power:1}, 3);
  assert.ok(b.z < a.z - 4, `hard z=${b.z} soft z=${a.z}`);
  assert.ok(b.peak > a.peak);
});

test('every plane rises from below the frame and clears the railing', () => {
  for (const event of [{angle:0,power:0},{angle:-1,power:0},{angle:1,power:1},{angle:0.3,power:0.5}]) {
    const f = createFlight(event);
    assert.ok(f.y < RAIL.y && f.z > RAIL.z, 'starts behind and below the rail (the phone handoff)');
    let crossed = false;
    while (f.t < f.duration) {
      const before = f.z;
      stepFlight(f, 1/60);
      if (before > RAIL.z && f.z <= RAIL.z) { crossed = true; assert.ok(f.y > RAIL.y + 0.15, `clears rail at y=${f.y}`); }
    }
    assert.ok(crossed);
    assert.ok(f.opacity === 0 && !f.alive);
  }
});

test('reduced motion glides straight along the flick direction without wander', () => {
  const f = createFlight({angle:-0.6,power:0.5,reduced:true});
  assert.ok(f.z < RAIL.z && f.y > RAIL.y, 'starts already past the railing');
  const banks = new Set();
  let lastX = f.x;
  while (f.t < f.duration*0.9) { stepFlight(f,1/30); banks.add(f.bank.toFixed(6)); assert.ok(f.x <= lastX + 1e-9); lastX = f.x; }
  assert.equal(banks.size, 1, 'constant bank');
  assert.ok(f.x < -0.3);
});
