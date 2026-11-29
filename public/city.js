// Seeded paper-cut sunset city + the foreground rooftop, as interleaved mesh data.
import { hex } from './gl.js';

export function rng(seed) {
  return () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
}
const shade = (c, k) => [c[0]*k, c[1]*k, c[2]*k, c[3]];

function quad(out, a, b, c, d, n, col) {
  for (const p of [a,b,c, a,c,d]) out.push(p[0],p[1],p[2], n[0],n[1],n[2], col[0],col[1],col[2],col[3]);
}
// Axis-aligned box; `faces` skips hidden sides to keep the buffer small.
export function box(out, x0,y0,z0, x1,y1,z1, col, {top=col, front=col, back=false, bottom=false} = {}) {
  quad(out,[x0,y0,z1],[x1,y0,z1],[x1,y1,z1],[x0,y1,z1],[0,0,1],front);
  quad(out,[x1,y0,z1],[x1,y0,z0],[x1,y1,z0],[x1,y1,z1],[1,0,0],col);
  quad(out,[x0,y0,z0],[x0,y0,z1],[x0,y1,z1],[x0,y1,z0],[-1,0,0],col);
  quad(out,[x0,y1,z1],[x1,y1,z1],[x1,y1,z0],[x0,y1,z0],[0,1,0],top);
  if (back) quad(out,[x1,y0,z0],[x0,y0,z0],[x0,y1,z0],[x1,y1,z0],[0,0,-1],col);
  if (bottom) quad(out,[x0,y0,z0],[x1,y0,z0],[x1,y0,z1],[x0,y0,z1],[0,-1,0],col);
}
function prism(out, cx, y0, cz, r, h, sides, col, capCol=col) {
  for (let i=0;i<sides;i++) {
    const a0 = i/sides*Math.PI*2, a1 = (i+1)/sides*Math.PI*2, am = (a0+a1)/2;
    const p0 = [cx+Math.cos(a0)*r, cz+Math.sin(a0)*r], p1 = [cx+Math.cos(a1)*r, cz+Math.sin(a1)*r];
    quad(out,[p0[0],y0,p0[1]],[p1[0],y0,p1[1]],[p1[0],y0+h,p1[1]],[p0[0],y0+h,p0[1]],[Math.cos(am),0,Math.sin(am)],col);
    for (const p of [[cx,y0+h*1.18,cz],[p1[0],y0+h,p1[1]],[p0[0],y0+h,p0[1]]]) out.push(p[0],p[1],p[2], Math.cos(am)*0.5,0.85,Math.sin(am)*0.5, ...capCol);
  }
}

// Rows from near to far. Nearer rows sit below our roof; the skyline rises toward downtown.
const ROWS = [
  {z:-34, depth:[8,14], top:[-15,-4], width:[5,10], color:'#5f4862', windows:true},
  {z:-62, depth:[8,16], top:[-10,4], width:[6,13], color:'#785873', windows:true},
  {z:-96, depth:[8,16], top:[-6,10], width:[7,15], color:'#966781', windows:true},
  {z:-140, depth:[6,14], top:[-2,17], width:[8,18], color:'#a77488', windows:true},
  {z:-200, depth:[4,8], top:[2,24], width:[9,22], color:'#b77e8c', windows:false},
  {z:-275, depth:[2,4], top:[-2,13], width:[14,30], color:'#c88a91', windows:false}
];
const lit = ['#fff1c9','#ffd59a','#f4a77f'].map(c => hex(c,1));
const darkWindow = hex('#4c3d52');

// Co-op celebration: the city's own dark facade windows (recorded by buildCity), lit in a seeded order.
// One static buffer, drawn as a growing prefix, so lighting costs nothing per frame.
export function buildWindowGlow(dark, count, seed = 5) {
  const r = rng(seed);
  const pool = dark.filter(w => w.y > -6 && w.y < 26 && Math.abs(w.x) < -w.z*0.9);
  for (let i = pool.length-1; i > 0; i--) { const j = Math.floor(r()*(i+1)); [pool[i], pool[j]] = [pool[j], pool[i]]; }
  const out = [], chosen = pool.slice(0, count);
  for (const {x,y,z,w,h} of chosen) quad(out,[x,y,z+0.03],[x+w,y,z+0.03],[x+w,y+h,z+0.03],[x,y+h,z+0.03],[0,0,1],lit[Math.floor(r()*2)]);
  return {data:new Float32Array(out), windows:chosen.length};
}

export function buildCity(seed = 38, darkOut = null) {
  const r = rng(seed), out = [];
  const range = ([a,b]) => a + r()*(b-a);
  box(out,-900,-60,-900, 900,-40,0, hex('#8d5f74'));   // haze-washed street level
  ROWS.forEach((row, ri) => {
    const base = hex(row.color), reach = -row.z*1.25 + 20;
    for (let x = -reach; x < reach;) {
      const w = range(row.width), d = range(row.depth), top = range(row.top);
      const zf = row.z + (r()-0.5)*6, x1 = x + w;
      const tint = shade(base, 0.92 + r()*0.12);
      box(out, x, -50, zf-d, x1, top, zf, tint, {top: shade(tint,1.12)});
      // Stepped crowns and paper-cut roofline details
      if (r() < 0.5) {
        const cw = w*range([0.35,0.6]), cx = x + (w-cw)*r(), ch = range([1.2,4]);
        box(out, cx, top, zf-d*0.8, cx+cw, top+ch, zf-d*0.2, shade(tint,0.96));
        if (r() < 0.5) box(out, cx+cw*0.45, top+ch, zf-d*0.55, cx+cw*0.45+0.35, top+ch+range([3,9]), zf-d*0.45, shade(tint,0.85));
      } else if (ri < 4 && r() < 0.55) {
        const tx = x + w*range([0.2,0.7]), tz = zf - d*0.5;
        box(out, tx-0.9, top, tz-0.9, tx+0.9, top+1.6, tz+0.9, shade(tint,0.7));   // tank legs
        prism(out, tx, top+1.6, tz, 1.4, 2.6, 8, shade(tint,0.82), shade(tint,0.95));
      }
      if (row.windows) {
        const pitch = 1.6 + ri*0.35, sz = [0.55+ri*0.12, 0.9+ri*0.2];
        for (let wx = x + pitch*0.6; wx < x1 - pitch*0.5; wx += pitch)
          for (let wy = top - pitch*0.9; wy > -40; wy -= pitch*1.45) {
            const roll = r();
            if (roll > 0.62) continue;
            const col = roll < 0.2 ? lit[Math.floor(r()*3)] : darkWindow;
            if (darkOut && col === darkWindow) darkOut.push({x:wx, y:wy, z:zf+0.03, w:sz[0], h:sz[1]});
            quad(out,[wx,wy,zf+0.03],[wx+sz[0],wy,zf+0.03],[wx+sz[0],wy+sz[1],zf+0.03],[wx,wy+sz[1],zf+0.03],[0,0,1],col);
          }
      }
      x = x1 + (r() < 0.25 ? range([0.5,3]) : 0);
    }
  });
  return new Float32Array(out);
}

// Our rooftop: floor, parapet, railing, vent and water tank, all close to the camera.
export function buildRooftop() {
  const out = [];
  const floor = hex('#4a3a4e'), parapet = hex('#6a5067'), rail = hex('#3f3045'), glow = hex('#f2b39b',0.55);
  box(out,-14,-0.4,-1.9, 14,0,8, floor, {top: hex('#55425a')});
  box(out,-14,-40,-2.05, 14,0.32,-1.9, parapet, {top: hex('#e9a891',0.35)});
  for (let x = -13.5; x <= 13.5; x += 1.1) box(out, x-0.025,0.32,-1.86, x+0.025,1.0,-1.8, rail);
  box(out,-14,1.0,-1.88, 14,1.06,-1.78, rail, {top: glow});
  box(out,-14,0.62,-1.85, 14,0.65,-1.81, rail);
  // Roof props for parallax depth
  box(out, 2.7,0,-1.2, 4.1,0.9,-0.1, hex('#5b4560'), {top: hex('#715771')});
  box(out, 3.1,0.9,-0.95, 3.7,1.25,-0.35, hex('#4d3b52'));
  for (const [lx,lz] of [[-4.6,-1.4],[-3.2,-1.4],[-4.6,-0.2],[-3.2,-0.2]]) box(out, lx-0.06,0,lz-0.06, lx+0.06,1.5,lz+0.06, rail);
  prism(out, -3.9, 1.5, -0.8, 1.05, 1.9, 12, hex('#6b4e63'), hex('#8a6177'));
  box(out,-4.9,1.45,-1.85, -2.9,1.52,0.25, rail);
  return new Float32Array(out);
}

// A flat paper cloud: scalloped top, flat base, a little thickness.
export function buildCloud(r, color) {
  const out = [], pts = [], bumps = 3 + Math.floor(r()*3);
  for (let i=0;i<=bumps*6;i++) {
    const u = i/(bumps*6), x = -1 + 2*u, k = (i%6)/6;
    pts.push([x, 0.12 + Math.sin(k*Math.PI)*(0.12+0.18*Math.sin(u*Math.PI)) + 0.18*Math.sin(u*Math.PI)]);
  }
  const back = shade(color,0.93);
  for (let i=0;i<pts.length-1;i++) {
    const [a,b] = [pts[i],pts[i+1]];
    quad(out,[a[0],0,0],[b[0],0,0],[b[0],b[1],0],[a[0],a[1],0],[0,0,1],color);
    quad(out,[a[0]+0.06,-0.03,-0.05],[b[0]+0.06,-0.03,-0.05],[b[0]+0.06,b[1]*1.08,-0.05],[a[0]+0.06,a[1]*1.08,-0.05],[0,0,1],back);
  }
  return out;
}
