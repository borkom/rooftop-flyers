// Perspective WebGL sky: a sunset paper-cut city seen from a rooftop, with folded paper planes.
import { colors, reduceMotion } from './shared.js';
import { mat4, hex, program, meshBuffer, STRIDE } from './gl.js';
import { buildCity, buildRooftop, buildCloud, buildWindowGlow, rng } from './city.js';
import { buildPlaneMesh, buildMarkMesh } from './plane-mesh.js';
import { parseMarks, MARK_INK } from './marks.js';
import { makeRings, crossRing, windAt, applyWind, addLight, tickParade, GOAL, UPDRAFT } from './play.js';
import { createFlight, stepFlight, RAIL } from './flight.js';

const MESH_VS = `
attribute vec3 aPos; attribute vec3 aNormal; attribute vec4 aColor;
uniform mat4 uViewProj, uModel;
varying vec3 vN; varying vec4 vC; varying vec3 vW;
void main(){
  vec4 w = uModel*vec4(aPos,1.0); vW = w.xyz;
  vN = mat3(uModel[0].xyz, uModel[1].xyz, uModel[2].xyz)*aNormal;
  vC = aColor; gl_Position = uViewProj*w;
}`;
const MESH_FS = `
precision mediump float;
varying vec3 vN; varying vec4 vC; varying vec3 vW;
uniform vec3 uEye, uSunDir, uKeyDir, uAmbient, uSunCol, uFog;
uniform float uFogDensity, uTwoSided, uKey, uAlpha, uFogScale;
float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898,78.233)))*43758.5453); }
void main(){
  vec3 n = normalize(vN + vec3(1e-5));
  float sun = uTwoSided > 0.5 ? abs(dot(n,uSunDir)) : max(dot(n,uSunDir),0.0);
  float key = abs(dot(n,uKeyDir));
  vec3 lit = vC.rgb*(uAmbient + uSunCol*sun + uKey*key);
  vec3 col = mix(lit, vC.rgb, vC.a);
  float d = length(vW-uEye);
  float f = (1.0-exp(-pow(d*uFogDensity,2.0)))*uFogScale;
  col = mix(col, uFog, clamp(f,0.0,1.0));
  col *= 0.975 + 0.05*hash(floor(gl_FragCoord.xy*0.5));
  gl_FragColor = vec4(col, uAlpha);
}`;
const SKY_VS = `attribute vec2 aPos; varying vec2 vUv; void main(){ vUv = aPos*0.5+0.5; gl_Position = vec4(aPos,0.999,1.0); }`;
const SKY_FS = `
precision mediump float;
varying vec2 vUv;
uniform vec2 uRes, uSun; uniform float uSunR, uHorizon;
float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898,78.233)))*43758.5453); }
void main(){
  float h = (vUv.y - uHorizon);
  vec3 c = mix(vec3(.93,.64,.55), vec3(.99,.80,.60), smoothstep(-.12,0.0,h));
  c = mix(c, vec3(.96,.70,.60), smoothstep(0.0,.16,h));
  c = mix(c, vec3(.87,.56,.62), smoothstep(.1,.42,h));
  c = mix(c, vec3(.58,.40,.56), smoothstep(.36,.95,h));
  vec2 p = gl_FragCoord.xy - uSun;
  float r = length(p);
  c += vec3(1.0,.80,.52)*0.22*exp(-r/(uSunR*2.4));
  float disk = 1.0 - smoothstep(uSunR-1.5, uSunR+1.5, r);
  float y = -p.y/uSunR;
  float band = step(.12, y) * step(.5, fract(y*7.5 - .15)) * smoothstep(.1,.9,y);
  vec3 sunCol = mix(vec3(1.0,.88,.64), vec3(.97,.75,.58), band);
  c = mix(c, sunCol, disk);
  float g = hash(floor(gl_FragCoord.xy/vec2(2.0,1.0)));
  c += (g-0.5)*0.035;
  gl_FragColor = vec4(c,1.0);
}`;
const POINT_VS = `
attribute vec3 aPos; attribute vec4 aColor; attribute float aSize;
uniform mat4 uViewProj; uniform float uScale;
varying vec4 vC;
void main(){ vC = aColor; gl_Position = uViewProj*vec4(aPos,1.0); gl_PointSize = max(1.0, aSize*uScale/gl_Position.w); }`;
const POINT_FS = `
precision mediump float; varying vec4 vC;
void main(){ vec2 q = gl_PointCoord-0.5; if (dot(q,q) > 0.25) discard; gl_FragColor = vC; }`;

const PLANE_SCALE = 1.1;
const PARADE_LIFE = 10;
const INK = hex('#3b2537', 1);
const EYE = [0, 1.72, 1.3];
const SUN_DIR = (() => { const v = [0.32, 0.075, -1]; const l = Math.hypot(...v); return v.map(x => x/l); })();
// Backlit city: faces toward the camera get only ambient (paper silhouettes), sun-facing sides and tops catch rim light.
const LIGHT_DIR = (() => { const v = [0.45, 0.4, -1]; const l = Math.hypot(...v); return v.map(x => x/l); })();
const KEY_DIR =(() => { const v = [-0.35, 0.8, 0.5]; const l = Math.hypot(...v); return v.map(x => x/l); })();
const FOG = [0.95, 0.72, 0.64];

// Stickers/doodle geometry (pure, from plane-mesh.js) as interleaved arrays; marks glow slightly so they read at a distance.
function markArrays(marks) {
  const {triangles, edges} = buildMarkMesh(marks);
  if (!triangles.length) return null;
  const tris = [], lines = [];
  for (const t of triangles) { const c = hex(t.color, t.color === MARK_INK ? 0.1 : 0.4); for (const p of t.points) tris.push(...p, ...t.normal, ...c); }
  for (const e of edges) for (const p of e) lines.push(...p, 0,1,0, ...INK);
  return {tris, lines};
}

function planeBuffers(palette) {
  const {triangles, edges} = buildPlaneMesh();
  const tone = {main: hex(palette[0]), soft: hex(palette[1]), dark: hex(palette[2])};
  const tris = [], lines = [];
  for (const t of triangles) for (const p of t.points) tris.push(...p, ...t.normal, ...tone[t.tone]);
  for (const e of edges) for (const p of e) lines.push(...p, 0,1,0, ...INK);
  return {tris, lines};
}

export function start3D(root, hooks = {}) {
  // --- play state: rings, wind, shared city lights, lantern parade, puffs, follow camera ---
  const rings = makeRings();
  const play = {lit:0, parade:0, hits:0, misses:0};
  const puffs = [], lanterns = [];
  let follow = null, zoom = 0, wind = 0;
  // Real facade windows: buildCity reports its dark windows; ring hits switch them on in a seeded order.
  const darkWindows = [], cityData = buildCity(38, darkWindows);
  const glow = buildWindowGlow(darkWindows, GOAL*25);
  const litWindows = () => play.parade > 0 ? glow.windows : Math.round(play.lit/GOAL*glow.windows);
  const SOCKS = [[-2.6, 1.9, -1.9], [2.4, 1.9, -2.2]];
  const canvas = document.createElement('canvas');
  canvas.setAttribute('aria-hidden', 'true');
  canvas.style.cssText = 'display:block;width:100%;height:100%';
  const gl = canvas.getContext('webgl', {antialias:true, alpha:false, powerPreference:'high-performance'});
  if (!gl) return null;
  root.append(canvas);

  let res, raf = 0, lost = false;
  const planes = [];
  const confetti = [];
  let nextId = 0, last = performance.now(), clock = 0, lean = 0, lift = 0;
  const cloudRand = rng(7);
  const clouds = Array.from({length:9}, (_, i) => ({
    x: -260 + i*62 + cloudRand()*40, y: 16 + cloudRand()*34, z: -170 - cloudRand()*130,
    s: 20 + cloudRand()*26, speed: 0.6 + cloudRand()*1.2, data: buildCloud(cloudRand, hex(i%3 ? '#ffe4c8' : '#fbd2bd', 0.45))
  }));

  // Per-plane mark buffers: built lazily, freed on retire, rebuilt after a context loss (generation bump).
  let generation = 0;
  function markBuffers(f) {
    if (!f.markData) return null;
    if (f.markGen !== generation) { f.markBuf = {tris: meshBuffer(gl, f.markData.tris), lines: meshBuffer(gl, f.markData.lines, gl.LINES)}; f.markGen = generation; }
    return f.markBuf;
  }
  function retire(f) {
    if (f.markBuf && f.markGen === generation) { gl.deleteBuffer(f.markBuf.tris.buffer); gl.deleteBuffer(f.markBuf.lines.buffer); }
    f.markBuf = null;
  }

  function init() {
    generation++;
    const mesh = program(gl, MESH_VS, MESH_FS), sky = program(gl, SKY_VS, SKY_FS), points = program(gl, POINT_VS, POINT_FS);
    const quad = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, quad);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1,-1, 3,-1, -1,3]), gl.STATIC_DRAW);
    const kinds = {};
    for (const [name, palette] of Object.entries(colors)) {
      const {tris, lines} = planeBuffers(palette);
      kinds[name] = {tris: meshBuffer(gl, tris), lines: meshBuffer(gl, lines, gl.LINES)};
    }
    res = {
      mesh, sky, points, quad, kinds,
      city: meshBuffer(gl, cityData), glow: meshBuffer(gl, glow.data), roof: meshBuffer(gl, buildRooftop()),
      clouds: clouds.map(c => meshBuffer(gl, c.data)),
      dynamic: gl.createBuffer()
    };
    gl.enable(gl.DEPTH_TEST);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
  }

  function resize() {
    const dpr = Math.min(devicePixelRatio || 1, 2);
    const w = Math.max(1, Math.round(innerWidth*dpr)), h = Math.max(1, Math.round(innerHeight*dpr));
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
  }

  function camera() {
    const aspect = canvas.width/canvas.height;
    // Narrow screens need a wider vertical view to keep the railing and skyline in frame.
    const fovy = (aspect < 1 ? 62 : 52)*(1 - 0.35*zoom)*Math.PI/180;
    const proj = mat4.perspective(fovy, aspect, 0.1, 1400);
    const pitch = 0.085 + lift;
    const target = [EYE[0] + Math.sin(lean)*10, EYE[1] + Math.tan(pitch)*10, EYE[2] - Math.cos(lean)*10];
    const view = mat4.lookAt(EYE, target);
    return mat4.multiply(proj, view);
  }

  function project(viewProj, p) {
    const [x,y,,w] = mat4.apply(viewProj, p);
    if (w <= 0) return null;
    return [(x/w*0.5+0.5)*canvas.width, (y/w*0.5+0.5)*canvas.height, w];
  }

  function bindMesh(buf) {
    const {loc} = res.mesh;
    gl.bindBuffer(gl.ARRAY_BUFFER, buf.buffer);
    gl.enableVertexAttribArray(loc.aPos); gl.vertexAttribPointer(loc.aPos, 3, gl.FLOAT, false, STRIDE*4, 0);
    gl.enableVertexAttribArray(loc.aNormal); gl.vertexAttribPointer(loc.aNormal, 3, gl.FLOAT, false, STRIDE*4, 12);
    gl.enableVertexAttribArray(loc.aColor); gl.vertexAttribPointer(loc.aColor, 4, gl.FLOAT, false, STRIDE*4, 24);
  }
  function drawMesh(buf, model, opts = {}) {
    const {loc} = res.mesh;
    gl.uniformMatrix4fv(loc.uModel, false, model);
    gl.uniform1f(loc.uTwoSided, opts.twoSided ? 1 : 0);
    gl.uniform1f(loc.uKey, opts.key ?? 0);
    gl.uniform1f(loc.uAlpha, opts.alpha ?? 1);
    gl.uniform1f(loc.uFogScale, opts.fog ?? 1);
    gl.uniform3fv(loc.uAmbient, opts.ambient ?? [0.86, 0.8, 0.84]);
    bindMesh(buf);
    gl.drawArrays(buf.mode, 0, buf.count);
  }

  const identity = mat4.compose([0,0,0], 0, 0, 0, 1);
  const planeModel = f => mat4.compose([f.x, f.y, f.z], -f.heading, f.pitch, -f.bank, PLANE_SCALE);

  function render(hidden, hideMarksOf) {
    resize();
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clearColor(...FOG, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    const viewProj = camera();

    // Sky backdrop with the sun projected from world space
    const sunScreen = project(viewProj, EYE.map((v,i) => v + SUN_DIR[i]*1000)) ?? [canvas.width*0.7, canvas.height*0.5];
    const horizon = project(viewProj, [EYE[0], EYE[1], EYE[2]-1000]);
    gl.depthMask(false);
    gl.useProgram(res.sky.p);
    gl.bindBuffer(gl.ARRAY_BUFFER, res.quad);
    gl.enableVertexAttribArray(res.sky.loc.aPos);
    gl.vertexAttribPointer(res.sky.loc.aPos, 2, gl.FLOAT, false, 0, 0);
    gl.uniform2f(res.sky.loc.uRes, canvas.width, canvas.height);
    gl.uniform2f(res.sky.loc.uSun, sunScreen[0], sunScreen[1]);
    gl.uniform1f(res.sky.loc.uSunR, Math.min(canvas.width*0.16, canvas.height*0.21));
    gl.uniform1f(res.sky.loc.uHorizon, horizon ? horizon[1]/canvas.height : 0.45);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.disableVertexAttribArray(res.sky.loc.aPos);
    gl.depthMask(true);

    // Paper world
    const {loc} = res.mesh;
    gl.useProgram(res.mesh.p);
    gl.uniformMatrix4fv(loc.uViewProj, false, viewProj);
    gl.uniform3fv(loc.uEye, EYE);
    gl.uniform3fv(loc.uSunDir, LIGHT_DIR);
    gl.uniform3fv(loc.uKeyDir, KEY_DIR);
    gl.uniform3fv(loc.uSunCol, [0.5, 0.36, 0.26]);
    gl.uniform3fv(loc.uFog, FOG);
    gl.uniform1f(loc.uFogDensity, 0.0058);
    for (let i = 0; i < clouds.length; i++) {
      const c = clouds[i];
      drawMesh(res.clouds[i], mat4.compose([c.x, c.y, c.z], 0, 0, 0, c.s), {fog:0.55, ambient:[0.95,0.9,0.9]});
    }
    drawMesh(res.city, identity);
    const litCount = litWindows()*6;
    if (litCount) drawMesh({...res.glow, count:litCount}, identity, {fog:0.45});
    drawMesh(res.roof, identity, {fog:0, ambient:[0.92,0.85,0.9]});

    gl.enable(gl.BLEND);
    for (const f of planes) {
      if (f.id === hidden || f.opacity <= 0) continue;
      const kind = res.kinds[f.color], model = planeModel(f);
      // Paper catches the low sun: bright, neutral ambient and light fog keep each colour true against the sky.
      drawMesh(kind.tris, model, {twoSided:true, key:0.16, alpha:f.opacity, ambient:[0.9,0.89,0.89], fog:0.35});
      drawMesh(kind.lines, model, {alpha:f.opacity*0.7, fog:0.35});
      const marks = f.id === hideMarksOf ? null : markBuffers(f);
      if (marks) {
        drawMesh(marks.tris, model, {twoSided:true, key:0.16, alpha:f.opacity, ambient:[0.9,0.89,0.89], fog:0.3});
        drawMesh(marks.lines, model, {alpha:f.opacity*0.85, fog:0.3});
      }
    }
    for (const a of [loc.aPos, loc.aNormal, loc.aColor]) gl.disableVertexAttribArray(a);
    drawPoints(viewProj);
    gl.disable(gl.BLEND);
  }

  function drawPoints(viewProj) {
    const data = [];
    if (!reduceMotion.matches) {
      for (const f of planes) {
        const n = f.trail.length;
        f.trail.forEach((p, i) => { const k = (i+1)/n; data.push(p[0], p[1], p[2], 1, 0.95, 0.84, 0.55*k*f.opacity, 0.05+0.07*k); });
      }
      for (const c of confetti) data.push(c.x, c.y, c.z, ...c.col.slice(0,3), Math.min(1, c.life*1.4), c.size);
    }
    // Play layer (also in reduced motion, so the game stays playable): glowing rings, lit windows, windsocks, lanterns, puffs.
    for (const r of rings) for (let k = 0; k < 36; k++) {
      const a = k/36*Math.PI*2;
      data.push(r.x + Math.cos(a)*r.r, r.y + Math.sin(a)*r.r, r.z, 1, 0.97 - 0.2*r.glow, 0.8 - 0.4*r.glow, 0.55 + 0.45*r.glow, 0.2 + 0.18*r.glow);
    }
    for (const [x,y,z] of SOCKS) {
      for (let k = 0; k < 6; k++) data.push(x, y - k*0.12, z, 0.35, 0.25, 0.3, 1, 0.025);   // pole
      for (let k = 0; k < 5; k++) data.push(x + Math.sign(wind || 1)*k*0.07*(0.4 + Math.abs(wind)*5), y - k*0.012, z, 1, k%2 ? 1 : 0.45, k%2 ? 1 : 0.35, 1, 0.06 - k*0.006);
    }
    for (const l of lanterns) data.push(l.x, l.y, l.z, 1, 0.62, 0.3, Math.min(1, l.life), 0.5);
    for (const p of puffs) for (const [dx,dy,s] of p.blobs) data.push(p.x + dx*p.grow, p.y + dy*p.grow, p.z, 1, 1, 0.98, Math.min(0.95, p.life), s*p.grow);
    if (!data.length) return;
    const {p, loc} = res.points;
    gl.useProgram(p);
    gl.uniformMatrix4fv(loc.uViewProj, false, viewProj);
    gl.uniform1f(loc.uScale, canvas.height*0.9);
    gl.bindBuffer(gl.ARRAY_BUFFER, res.dynamic);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(loc.aPos); gl.vertexAttribPointer(loc.aPos, 3, gl.FLOAT, false, 32, 0);
    gl.enableVertexAttribArray(loc.aColor); gl.vertexAttribPointer(loc.aColor, 4, gl.FLOAT, false, 32, 12);
    gl.enableVertexAttribArray(loc.aSize); gl.vertexAttribPointer(loc.aSize, 1, gl.FLOAT, false, 32, 28);
    gl.depthMask(false);
    gl.drawArrays(gl.POINTS, 0, data.length/8);
    gl.depthMask(true);
    for (const a of [loc.aPos, loc.aColor, loc.aSize]) gl.disableVertexAttribArray(a);
  }

  function burst(f) {
    const palette = colors[f.color].map(c => hex(c));
    const r = rng(f.id*97 + 5);
    for (let i = 0; i < 22; i++) {
      const a = r()*Math.PI*2, s = 0.6 + r()*1.6;
      confetti.push({x:f.x, y:RAIL.y + 0.1, z:RAIL.z - 0.1, vx:Math.cos(a)*s, vy:0.8 + r()*1.8, vz:Math.sin(a)*s*0.6 - 0.4,
        col: i%4 === 3 ? hex('#fff3dc') : palette[i%3], size: 0.03 + r()*0.04, life: 0.9 + r()*0.6});
    }
  }

  function step(dt) {
    const calm = reduceMotion.matches;
    clock += dt;
    wind = windAt(clock);
    for (const r of rings) r.glow = Math.max(0, r.glow - dt*0.8);
    for (const p of puffs) { p.life -= dt; p.grow = Math.min(1, p.grow + dt*3); }
    for (let i = puffs.length-1; i >= 0; i--) if (puffs[i].life <= 0) puffs.splice(i, 1);
    for (const l of lanterns) { if (!calm) { l.y += dt*1.4; l.x += Math.sin(clock + l.z)*dt*0.4; } l.life -= dt; }
    for (let i = lanterns.length-1; i >= 0; i--) if (lanterns[i].life <= 0) lanterns.splice(i, 1);
    if (tickParade(play, dt)) hooks.progress?.(play);
    if (follow && clock > follow.until) follow = null;
    for (const f of planes) {
      const z0 = f.z;
      for (let left = dt; left > 1e-6; left -= 1/60) {
        const h = Math.min(left, 1/60), prev = {x:f.x, y:f.y, z:f.z};
        stepFlight(f, h); applyWind(f, wind, h);
        for (const r of rings) {
          const res = f.alive && crossRing(r, prev, f);
          if (res === 'hit') {
            r.glow = 1; play.hits++; addLight(play); hooks.chime?.(r.i);
            hooks.progress?.(play);
            if (play.parade > 0 && !lanterns.length) for (let i = 0; i < 40; i++) lanterns.push({x:-30 + i*1.5, y:2 + (i%5), z:-30 - (i%7)*6, life:PARADE_LIFE});
          } else if (res === 'miss' && ++play.misses % 3 === 1) {
            // Delight: a puff pops near the ring on some misses; every other one is a little paper sheep (with legs).
            const sheep = play.misses % 2 === 1;
            const blobs = [[0,0,0.9],[0.35,0.12,0.7],[-0.35,0.1,0.7],[0.15,0.3,0.6]].concat(sheep ? [[0.62,0.18,0.35],[0.25,-0.42,0.16],[-0.25,-0.42,0.16]] : []);
            puffs.push({x:r.x + Math.sign(prev.x - r.x || 1)*r.r*1.6, y:r.y, z:r.z, blobs, sheep, grow: calm ? 1 : 0.2, life:2.2});
          }
        }
      }
      if (!calm && z0 > RAIL.z && f.z <= RAIL.z) burst(f);
      if (!calm && (f.trailClock = (f.trailClock ?? 0) + dt) > 0.045) {
        f.trailClock = 0;
        f.trail.push([f.x, f.y - 0.02, f.z]);
        if (f.trail.length > 34) f.trail.shift();
      }
    }
    for (const c of confetti) { c.vy -= 3.2*dt; c.x += c.vx*dt; c.y += c.vy*dt; c.z += c.vz*dt; c.vx *= 0.985; c.vz *= 0.985; c.life -= dt; }
    for (let i = confetti.length-1; i >= 0; i--) if (confetti[i].life <= 0) confetti.splice(i, 1);
    for (const c of clouds) if (!calm) { c.x += c.speed*dt; if (c.x > 320) c.x -= 640; }
    // Camera leans gently toward the newest plane — the satisfying "look up" beat.
    const newest = planes.at(-1);
    // Follow: aim straight at the followed plane and zoom in; otherwise the original wide view with a gentle lean.
    const followed = follow && planes.find(p => p.planeId === follow.planeId && p.alive);
    if (follow && !followed) follow = null;
    let targetLean, targetLift, targetZoom = 0;
    if (followed) {
      targetLean = Math.max(-0.7, Math.min(0.7, Math.atan2(followed.x - EYE[0], EYE[2] - followed.z)));
      targetLift = Math.max(-0.2, Math.min(0.45, Math.atan2(followed.y - EYE[1], EYE[2] - followed.z) - 0.085));
      targetZoom = 1;
    } else {
      targetLean = calm || !newest ? 0 : Math.max(-0.12, Math.min(0.12, newest.x/Math.max(6, -newest.z + 2)*0.45));
      targetLift = calm || !newest ? 0 : Math.max(0, Math.min(0.06, (newest.y - 2)/Math.max(8, -newest.z + 2)*0.35));
    }
    const ease = calm ? 1 : 1 - Math.exp(-dt*(followed || zoom > 0.01 ? 3 : 1.6));   // reduced motion: cut, don't sweep
    zoom += (targetZoom - zoom)*ease;
    root.dataset.camera = followed ? 'follow' : 'wide';
    lean += (targetLean - lean)*ease; lift += (targetLift - lift)*ease;
    const before = planes.length;
    for (let i = planes.length-1; i >= 0; i--) if (!planes[i].alive) retire(planes.splice(i, 1)[0]);
    if (before !== planes.length) root.dataset.airborne = planes.length;
  }

  function frame(now) {
    raf = requestAnimationFrame(frame);
    // Software-rendered GL can be slow; allow larger frame gaps (sub-stepped in step) so flights keep real time.
    const dt = Math.min(0.25, Math.max(0, (now - last)/1000));
    last = now;
    if (lost) return;
    step(dt);
    render();
  }

  canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); lost = true; });
  canvas.addEventListener('webglcontextrestored', () => { init(); lost = false; });
  init();
  raf = requestAnimationFrame(frame);

  // Screen window around a plane plus a helper that renders twice (hiding a plane and/or its marks) and reads both back.
  function probeRegion(id) {
    const f = planes.find(p => p.id === id);
    if (!f || lost) return {onScreen:false};
    const c = project(camera(), [f.x, f.y, f.z]);
    const onScreen = !!c && c[0] >= 0 && c[0] < canvas.width && c[1] >= 0 && c[1] < canvas.height;
    if (!onScreen) return {onScreen, at:c};
    const half = Math.max(6, Math.min(160, Math.ceil(canvas.height*0.9*PLANE_SCALE*0.7/c[2])));
    const x0 = Math.max(0, Math.floor(c[0]-half)), y0 = Math.max(0, Math.floor(c[1]-half));
    const w = Math.min(canvas.width, Math.ceil(c[0]+half)) - x0, h = Math.min(canvas.height, Math.ceil(c[1]+half)) - y0;
    const read = (hide, hideMarks) => { render(hide, hideMarks); const px = new Uint8Array(w*h*4); gl.readPixels(x0, y0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px); return px; };
    const diff = (hideA, marksA, hideB, marksB) => { const out = [read(hideA, marksA), read(hideB, marksB)]; render(); return out; };
    return {onScreen, at:c, diff};
  }

  const api = {
    kind: 'webgl',
    follow(planeId, ms) {
      if (!planes.some(p => p.planeId === planeId && p.alive)) return false;
      follow = {planeId, until: clock + Math.min(6000, Math.max(0, ms))/1000};
      return true;
    },
    state: () => ({lit:play.lit, goal:GOAL, parade:play.parade, hits:play.hits, misses:play.misses, puffs:puffs.length,
      sheep:puffs.filter(p => p.sheep).length, lanterns:lanterns.length, litWindows:litWindows(), windowPool:glow.windows, follow:follow?.planeId ?? null, wind,
      rings:rings.map(({x,y,z,r,glow}) => ({x,y,z,r,glow}))}),
    // Test hook: fly the camera-independent co-op progress forward.
    light(n = 1) { for (let i = 0; i < n; i++) addLight(play); hooks.progress?.(play); if (play.parade > 0 && !lanterns.length) for (let i = 0; i < 40; i++) lanterns.push({x:-30 + i*1.5, y:2 + (i%5), z:-30 - (i%7)*6, life:PARADE_LIFE}); },
    fly(event) {
      if (planes.length >= 24) retire(planes.shift());
      const marks = parseMarks(event.marks) ?? parseMarks(undefined);
      const f = Object.assign(createFlight({angle:event.angle, power:event.power, seed:(event.n ?? nextId)*2.399, reduced:reduceMotion.matches}),
        {id: ++nextId, planeId: event.id ?? null, pilot: event.pilot ?? null, color: event.color, trail: [], marks, markData: markArrays(marks)});
      planes.push(f);
      root.dataset.airborne = planes.length;
    },
    planes: () => planes.map(({id,planeId,pilot,marks,color,angle,power,x,y,z,bank,heading,pitch,t,duration,opacity,reduced}) => ({id,planeId,pilot,marks,color,angle,power,x,y,z,bank,heading,pitch,t,duration,opacity,reduced})),
    // Test probe: is this plane's sticker/doodle visibly drawn? Render with and without its marks only.
    probeMarks(id) {
      const region = probeRegion(id);
      if (!region.onScreen) return region;
      const [shown, without] = region.diff(undefined, undefined, undefined, id);
      let changed = 0;
      for (let i = 0; i < shown.length; i += 4) if (Math.abs(shown[i]-without[i]) + Math.abs(shown[i+1]-without[i+1]) + Math.abs(shown[i+2]-without[i+2]) > 40) changed++;
      return {onScreen:true, changed, at:region.at.map(Math.round)};
    },
    // Test probe: render with and without one plane and compare the pixels around it.
    probe(id) {
      const region = probeRegion(id);
      if (!region.onScreen) return region;
      const c = region.at;
      const [shown, without] = region.diff(undefined, undefined, id, undefined);
      // Every changed pixel votes for the closest paper tone of any colour (or for the ink outline).
      const tones = [['ink', INK.slice(0,3).map(v => v*255)]];
      for (const [name, palette] of Object.entries(colors)) for (const tone of palette) tones.push([name, hex(tone).slice(0,3).map(v => v*255)]);
      let changed = 0; const sum = [0,0,0], votes = {};
      for (let i = 0; i < shown.length; i += 4) {
        if (Math.abs(shown[i]-without[i]) + Math.abs(shown[i+1]-without[i+1]) + Math.abs(shown[i+2]-without[i+2]) <= 40) continue;
        changed++; sum[0] += shown[i]; sum[1] += shown[i+1]; sum[2] += shown[i+2];
        let vote = null, best = Infinity;
        for (const [name, t] of tones) { const d = Math.hypot(t[0]-shown[i], t[1]-shown[i+1], t[2]-shown[i+2]); if (d < best) { best = d; vote = name; } }
        votes[vote] = (votes[vote] ?? 0) + 1;
      }
      const paper = Object.entries(votes).filter(([name]) => name !== 'ink').sort((a,b) => b[1]-a[1]);
      const paperVotes = paper.reduce((s, [,n]) => s+n, 0);
      return {onScreen:true, changed, nearest: paper[0]?.[0] ?? null, share: paperVotes ? +(paper[0][1]/paperVotes).toFixed(2) : 0,
        votes, avg: sum.map(v => Math.round(changed ? v/changed : 0)), at: c.map(Math.round)};
    }
  };
  return api;
}
