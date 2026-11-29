// Deterministic banking glide. World: metres, rooftop floor at y=0, looking toward -z.
export const RAIL = {z:-1.6, y:1.05};
const clamp = (v,a,b) => Math.min(b,Math.max(a,v));
const smooth = (a,b,v) => { const t = clamp((v-a)/(b-a),0,1); return t*t*(3-2*t); };

export function createFlight({angle=0, power=0.5, seed=0, reduced=false} = {}) {
  const a = clamp(Number(angle)||0,-1,1), p = clamp(Number(power)||0,0,1);
  const f = {angle:a, power:p, seed, reduced, t:0, alive:true, opacity:reduced?0:1};
  if (reduced) {
    // Calm version: appear past the railing and drift straight along the flick direction.
    Object.assign(f, {x:a*0.3, y:2.1, z:-3.4, speed:1.5+1.3*p, vy:0.05*p, heading:a*0.5, bank:a*0.3, duration:5+2*p});
  } else {
    // Handoff: the plane rises from below the frame (the phone), clears the rail and glides out.
    Object.assign(f, {x:a*0.22, y:0.6, z:-0.7, speed:3.2+4.4*p, vy:3+2.3*p, heading:a*0.28, bank:0, duration:6.8+4.2*p});
  }
  f.cruise = f.speed*0.72;
  f.peak = f.y;
  f.pitch = Math.atan2(f.vy,f.speed);
  return f;
}

export function stepFlight(f, dt) {
  if (!f.alive) return f;
  f.t += dt;
  const {t} = f;
  if (!f.reduced) {
    const wander = 0.22*Math.sin(t*0.9+f.seed)*(1-0.6*Math.abs(f.angle));
    f.bank = smooth(0,1.1,t)*(f.angle*(0.75-0.4*smooth(2,6,t)) + wander);
    f.heading += 0.3*Math.tan(f.bank)*dt;
    const target = -0.38 + 0.28*Math.sin(t*1.15+f.seed*1.7)*smooth(1,2.5,t);
    f.vy += (target-f.vy)*0.8*dt;
    f.speed += (f.cruise-f.speed)*0.35*dt;
  }
  f.x += Math.sin(f.heading)*f.speed*dt;
  f.z -= Math.cos(f.heading)*f.speed*dt;
  f.y += f.vy*dt;
  f.peak = Math.max(f.peak,f.y);
  f.pitch = f.reduced ? 0.04 : Math.atan2(f.vy,f.speed)*0.8;
  const out = clamp((f.duration-t)/0.9,0,1);
  f.opacity = f.reduced ? Math.min(out, clamp(t/0.45,0,1)) : out;
  if (t >= f.duration) { f.alive = false; f.opacity = 0; }
  return f;
}

export function simulate(event, seconds, step = 1/60) {
  const f = createFlight(event);
  for (let i = 0, n = Math.round(seconds/step); i < n; i++) stepFlight(f, step);
  return f;
}
