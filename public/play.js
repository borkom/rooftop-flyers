// Pure play rules shared by the sky (and tests): cloud rings on the usual glide paths, wind/updraft, shared city progress.
import { simulate } from './flight.js';

export const GOAL = 12;          // ring hits the whole room needs to light the city
export const PARADE_S = 10;      // lantern parade length, then the city resets
export const RING_R = 1.7, HIT_SLACK = 1.4;   // big, forgiving rings

// Ring centres sit on real flight paths (normal and reduced-motion), so ordinary throws hit them.
export function makeRings() {
  const spots = [[0,0.57,1.5,false],[0.6,0.85,2.3,false],[-0.6,0.85,2.3,false],[0.2,0.3,3.2,false],[0,0.57,1.6,true]];
  return spots.map(([angle,power,t,reduced],i) => { const f = simulate({angle,power,reduced},t); return {i,x:f.x,y:f.y,z:f.z,r:RING_R,glow:0}; });
}

/** Did the segment prev→f pass through the ring plane? Returns 'hit', 'miss' (close pass) or null. */
export function crossRing(ring, prev, f) {
  if (!(prev.z > ring.z && f.z <= ring.z)) return null;
  const k = (prev.z-ring.z)/(prev.z-f.z);
  const d = Math.hypot(prev.x + (f.x-prev.x)*k - ring.x, prev.y + (f.y-prev.y)*k - ring.y);
  return d <= ring.r*HIT_SLACK ? 'hit' : d <= ring.r*5 ? 'miss' : null;
}

// Gentle room wind (m/s sideways) that drifts slowly, and an updraft column right of centre.
export const UPDRAFT = {x:4, half:1.6, lift:0.9};
export function windAt(clock) { return 0.12*Math.sin(clock*0.07 + 0.6); }
export function applyWind(f, wind, dt) {
  if (!f.alive) return f;
  f.x += wind*dt;
  if (Math.abs(f.x-UPDRAFT.x) < UPDRAFT.half && f.z < -3) f.vy = Math.min(f.vy + UPDRAFT.lift*dt, 1.2);
  return f;
}

/** Co-op progress: never decreases except the parade reset. */
export function addLight(state) {
  if (state.parade > 0) return state;
  state.lit = Math.min(GOAL, state.lit + 1);
  if (state.lit >= GOAL) state.parade = PARADE_S;
  return state;
}
export function tickParade(state, dt) {
  if (state.parade <= 0) return false;
  state.parade -= dt;
  if (state.parade <= 0) { state.parade = 0; state.lit = 0; return true; }
  return false;
}
