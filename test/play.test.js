import test from 'node:test';
import assert from 'node:assert/strict';
import { makeRings, crossRing, applyWind, windAt, UPDRAFT, addLight, tickParade, GOAL } from '../public/play.js';
import { createFlight, stepFlight } from '../public/flight.js';

function fly(event, wind = 0) {
  const rings = makeRings(), f = createFlight(event), out = [];
  while (f.alive) { const prev = {x:f.x,y:f.y,z:f.z}; stepFlight(f,1/60); applyWind(f,wind,1/60); for (const r of rings) { const res = crossRing(r,prev,f); if (res) out.push([r.i,res]); } }
  return out;
}

test('ordinary throws hit the big rings, including the reduced-motion glide', () => {
  assert.ok(fly({angle:0,power:0.57}).some(([,r]) => r === 'hit'), 'test-flight throw hits');
  assert.ok(fly({angle:0.6,power:0.85}).some(([,r]) => r === 'hit'), 'right throw hits');
  assert.ok(fly({angle:0,power:0.57,reduced:true}).some(([,r]) => r === 'hit'), 'calm glide can still play');
  assert.ok(fly({angle:-1,power:0}).every(([,r]) => r !== 'hit'), 'a weak sideways flop does not hit');
});

test('wind drifts planes and the updraft lifts, both bounded', () => {
  const a = createFlight({angle:0,power:0.5}), b = createFlight({angle:0,power:0.5});
  for (let i = 0; i < 120; i++) { stepFlight(a,1/60); stepFlight(b,1/60); applyWind(b,0.12,1/60); }
  assert.ok(b.x > a.x + 0.2 && b.x - a.x < 0.3);
  for (let t = 0; t < 600; t += 7) assert.ok(Math.abs(windAt(t)) <= 0.12);
  const up = {alive:true,x:UPDRAFT.x,z:-10,vy:-0.4}; applyWind(up,0,1);
  assert.ok(up.vy > -0.4 && up.vy <= 1.2);
  const out = {alive:true,x:-4,z:-10,vy:-0.4}; applyWind(out,0,1);
  assert.equal(out.vy,-0.4);
});

test('celebration lights are the city’s own dark facade windows', async () => {
  const { buildCity, buildWindowGlow } = await import('../public/city.js');
  const plain = buildCity(38), dark = [], city = buildCity(38, dark);
  assert.deepEqual(city, plain, 'recording windows does not change the city');
  assert.ok(dark.length > 300);
  const glow = buildWindowGlow(dark, GOAL*25);
  assert.ok(glow.windows >= 200 && glow.windows <= GOAL*25, `enough visible facade windows: ${glow.windows}`);
  assert.equal(glow.data.length, glow.windows*6*10, 'two triangles per window, 10 floats per vertex');
  for (let w = 0; w < glow.windows; w++) {
    const x = glow.data[w*60], y = glow.data[w*60+1], z = glow.data[w*60+2];
    assert.ok(dark.some(d => Math.abs(d.x - x) < 1e-3 && Math.abs(d.y - y) < 1e-3 && Math.abs(d.z + 0.03 - z) < 1e-3), 'sits exactly on a real window, just in front');
    assert.equal(glow.data[w*60+9], 1, 'emissive');
  }
});

test('city progress fills cooperatively, parades, then resets', () => {
  const s = {lit:0,parade:0};
  for (let i = 0; i < GOAL+5; i++) addLight(s);
  assert.equal(s.lit, GOAL);
  assert.ok(s.parade > 0);
  assert.equal(tickParade(s,1), false);
  assert.equal(tickParade(s,100), true);
  assert.deepEqual(s, {lit:0,parade:0});
});
