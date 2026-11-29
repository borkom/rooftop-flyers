import { $, colors, clamp, label, reduceMotion } from './shared.js';
import { STICKERS, STICKER_INFO, DOODLE_COLS, DOODLE_ROWS, parseMarks, encodeDoodle, decodeDoodle, stickerShape } from './marks.js';

const room = new URL(location.href).searchParams.get('room');
const button = $('#launch');
const status = $('#phone-status');
const pad = $('#pad');
const plane = $('#phone-plane');
let selected = 'coral', ready = false, sending = false, gesture, flight;
let myPlane = null;   // server id of this phone's latest plane (used by Follow in a later milestone)
const socket = /^[a-zA-Z0-9_-]{12,64}$/.test(room ?? '') ? window.io({auth:{room,role:'phone'}}) : null;
function show(text) {
  status.textContent = text;
  button.disabled = !ready || sending;
}
if (!socket) show('Scan the QR code on the big screen first.');
socket?.on('room-status',({skies}) => {
  ready = skies > 0;
  show(ready ? 'Ready to fly' : 'Waiting for the big screen…');
});
socket?.on('disconnect',() => {ready=false;show('Reconnecting…');});
socket?.on('connect_error',() => {ready=false;show('Can’t reach the rooftop. Check your Wi-Fi.');});

function select(color) {
  selected = color;
  const [main,soft,dark] = colors[color];
  plane.style.setProperty('--paper',main);
  plane.style.setProperty('--paper-soft',soft);
  plane.style.setProperty('--paper-dark',dark);
  for (const swatch of $('#swatches').children) swatch.setAttribute('aria-pressed',String(swatch.dataset.color===color));
}
for (const [color,[value]] of Object.entries(colors)) {
  const swatch = document.createElement('button');
  swatch.type='button'; swatch.dataset.color=color; swatch.textContent=label(color);
  swatch.style.setProperty('--swatch',value);
  swatch.addEventListener('click',()=>select(color));
  $('#swatches').append(swatch);
}
select(selected);

// --- Stickers + doodle --------------------------------------------------------------------------
const SAVED = 'rooftop-flyers-marks';
let marks = {sticker:'none', doodle:null};
try { marks = parseMarks(JSON.parse(localStorage.getItem(SAVED) ?? 'null') ?? undefined) ?? marks; } catch { /* ignore bad saved data */ }
const bits = decodeDoodle(marks.doodle);
const svgNS = 'http://www.w3.org/2000/svg';
// Same cone mapping as the 3D wing (plane-mesh.js wingPoint), in the preview's top-down coordinates.
const wing = (sign,s,d) => { const ex = 72 + 63*s, ey = 92 + 8*s, x = 70 + (ex-70)*d, y = 5 + (ey-5)*d; return [sign > 0 ? x : 140-x, y]; };
const pathOf = points => 'M' + points.map(p => p.map(v => v.toFixed(1)).join(' ')).join('L') + 'Z';
function stickerIcon(name) {
  const shape = stickerShape(name);
  const svg = document.createElementNS(svgNS,'svg');
  svg.setAttribute('viewBox','-1.2 -1.2 2.4 2.4'); svg.setAttribute('aria-hidden','true');
  if (shape) {
    const p = document.createElementNS(svgNS,'path');
    p.setAttribute('d', pathOf(shape.outline.map(([x,y]) => [x,-y])));
    p.setAttribute('fill', STICKER_INFO[name].fill); p.setAttribute('stroke','#3b2537'); p.setAttribute('stroke-width','.12');
    svg.append(p);
  }
  return svg;
}
function renderPreview() {
  const doodle = plane.querySelector('[data-mark="doodle"]'), sticker = plane.querySelector('[data-mark="sticker"]');
  const paths = [];
  for (const sign of [-1,1]) for (let r = 0; r < DOODLE_ROWS; r++) for (let c = 0; c < DOODLE_COLS; c++) {
    if (!bits[r*DOODLE_COLS+c]) continue;
    const s0 = c/DOODLE_COLS, s1 = (c+1)/DOODLE_COLS, d0 = 0.42 + r*0.58/DOODLE_ROWS, d1 = d0 + 0.58/DOODLE_ROWS;
    const p = document.createElementNS(svgNS,'path');
    p.setAttribute('d', pathOf([[s0,d0],[s1,d0],[s1,d1],[s0,d1]].map(([s,d]) => wing(sign,s,d))));
    paths.push(p);
  }
  doodle.replaceChildren(...paths);
  const shape = stickerShape(marks.sticker), stickers = [];
  if (shape) for (const sign of [-1,1]) {
    const [cx,cy] = wing(sign,0.75,0.8), R = 10;
    stickers.push(document.createElementNS(svgNS,'path'));
    // +x toward the tip along the trailing edge, +y toward the nose (SVG y grows downward).
    const ux = 0.992*sign, uy = 0.126, vx = 0.126*sign, vy = -0.992;
    stickers.at(-1).setAttribute('d', pathOf(shape.outline.map(([x,y]) => [cx + (ux*x + vx*y)*R, cy + (uy*x + vy*y)*R])));
    stickers.at(-1).setAttribute('fill', STICKER_INFO[marks.sticker].fill);
  }
  sticker.replaceChildren(...stickers);
}
function saveMarks() {
  marks = parseMarks({sticker:marks.sticker, doodle:encodeDoodle(bits)}) ?? {sticker:'none', doodle:null};
  try { localStorage.setItem(SAVED, JSON.stringify(marks)); } catch { /* private mode: fine */ }
  renderPreview(); drawGrid();
}
function pickSticker(name) {
  marks.sticker = name;
  for (const b of $('#stickers').children) b.setAttribute('aria-pressed', String(b.dataset.sticker === name));
  saveMarks();
}
for (const name of STICKERS) {
  const b = document.createElement('button');
  b.type = 'button'; b.dataset.sticker = name;
  const text = document.createElement('span'); text.textContent = STICKER_INFO[name].label;
  b.append(stickerIcon(name), text);
  b.addEventListener('click', () => pickSticker(name));
  $('#stickers').append(b);
}
const grid = $('#doodle'), ink = grid.getContext('2d');
let cursor = 0, paint = null;
function drawGrid() {
  const w = grid.width, h = grid.height, cw = w/DOODLE_COLS, ch = h/DOODLE_ROWS;
  ink.fillStyle = colors[selected][0]; ink.fillRect(0,0,w,h);
  ink.fillStyle = '#3b2537';
  for (let i = 0; i < bits.length; i++) if (bits[i]) ink.fillRect((i%DOODLE_COLS)*cw+1.5, Math.floor(i/DOODLE_COLS)*ch+1.5, cw-3, ch-3);
  ink.strokeStyle = '#3b253733'; ink.lineWidth = 1;
  for (let c = 1; c < DOODLE_COLS; c++) { ink.beginPath(); ink.moveTo(c*cw,0); ink.lineTo(c*cw,h); ink.stroke(); }
  for (let r = 1; r < DOODLE_ROWS; r++) { ink.beginPath(); ink.moveTo(0,r*ch); ink.lineTo(w,r*ch); ink.stroke(); }
  ink.setLineDash([6,5]); ink.strokeStyle = '#fff8e9'; ink.lineWidth = 2;   // the wing crease
  ink.beginPath(); ink.moveTo(w/2,0); ink.lineTo(w/2,h); ink.stroke(); ink.setLineDash([]);
  if (document.activeElement === grid) { ink.strokeStyle = '#9b492e'; ink.lineWidth = 3; ink.strokeRect((cursor%DOODLE_COLS)*cw+1.5, Math.floor(cursor/DOODLE_COLS)*ch+1.5, cw-3, ch-3); }
}
const cellAt = e => {
  const box = grid.getBoundingClientRect();
  const c = Math.floor((e.clientX-box.left)/box.width*DOODLE_COLS), r = Math.floor((e.clientY-box.top)/box.height*DOODLE_ROWS);
  return c >= 0 && c < DOODLE_COLS && r >= 0 && r < DOODLE_ROWS ? r*DOODLE_COLS + c : -1;
};
grid.addEventListener('pointerdown', e => {
  const i = cellAt(e); if (i < 0 || !e.isPrimary) return;
  grid.setPointerCapture(e.pointerId);
  paint = bits[i] ? 0 : 1; bits[i] = paint; cursor = i; saveMarks();
});
// Fast drags skip cells between pointer samples: fill the straight grid line from the previous cell.
grid.addEventListener('pointermove', e => {
  const i = cellAt(e); if (paint === null || i < 0 || i === cursor) return;
  const [c0,r0,c1,r1] = [cursor%DOODLE_COLS, Math.floor(cursor/DOODLE_COLS), i%DOODLE_COLS, Math.floor(i/DOODLE_COLS)];
  const n = Math.max(Math.abs(c1-c0), Math.abs(r1-r0));
  for (let k = 1; k <= n; k++) bits[Math.round(r0+(r1-r0)*k/n)*DOODLE_COLS + Math.round(c0+(c1-c0)*k/n)] = paint;
  cursor = i; saveMarks();
});
for (const type of ['pointerup','pointercancel','lostpointercapture']) grid.addEventListener(type, () => { paint = null; });
grid.addEventListener('keydown', e => {
  const move = {ArrowLeft:-1, ArrowRight:1, ArrowUp:-DOODLE_COLS, ArrowDown:DOODLE_COLS}[e.key];
  if (move) { const next = cursor + move; if (next >= 0 && next < bits.length && (Math.abs(move) > 1 || Math.floor(next/DOODLE_COLS) === Math.floor(cursor/DOODLE_COLS))) cursor = next; drawGrid(); e.preventDefault(); }
  else if (e.key === ' ' || e.key === 'Enter') { bits[cursor] ^= 1; saveMarks(); e.preventDefault(); }
});
grid.addEventListener('focus', drawGrid); grid.addEventListener('blur', drawGrid);
$('#doodle-clear').addEventListener('click', () => { bits.fill(0); saveMarks(); });
for (const swatch of $('#swatches').children) swatch.addEventListener('click', drawGrid);
pickSticker(marks.sticker);

async function launch(angle,power,x=0,y=0) {
  if (!ready || sending || !socket?.connected) {plane.style.transform='';return;}
  sending = true;
  show('Sending your plane…');
  const color = selected, decoration = {sticker:marks.sticker, doodle:marks.doodle};
  if (!reduceMotion.matches) {
    flight?.cancel();
    flight = plane.animate([
      {transform:`translate(${x}px,${y}px) rotate(${angle*16}deg)`,opacity:1},
      {transform:`translate(${x+angle*100}px,${-pad.clientHeight}px) rotate(${angle*23}deg) scale(.58)`,opacity:0,offset:.76},
      {transform:'translate(0,0)',opacity:0,offset:.77},
      {transform:'translate(0,0)',opacity:1}
    ], {duration:380,easing:'ease-in-out'});
  }
  plane.style.transform='';
  let result;
  try { result = await socket.timeout(1300).emitWithAck('launch',{angle,power,color,marks:decoration}); if (result.ok) myPlane = result.id; }
  catch {result={ok:false,message:'Connection hiccup. Try another throw.'};}
  await new Promise(resolve=>setTimeout(resolve,310));
  sending=false;
  show(ready ? result.ok ? 'Airborne! Look up.' : result.message : 'Waiting for the big screen…');
}
button.addEventListener('click',()=>launch(0,.55));
// Follow: the server picks this phone's own latest plane and refuses while another phone's follow is on camera.
const followButton = $('#follow');
setInterval(()=>{ followButton.disabled = !ready || myPlane === null; },400);
followButton.addEventListener('click',async()=>{
  let result;
  try { result = await socket.timeout(1300).emitWithAck('follow',{}); } catch { result = {ok:false,message:'Connection hiccup.'}; }
  status.textContent = result.ok ? 'The big screen is following your plane!' : result.message;
});
socket?.on('progress',({lit,goal,parade})=>{
  $('#phone-lights').textContent = parade ? 'We lit the city! Lantern parade on the big screen!' : `City lights: ${lit} of ${goal}, lit together`;
});
pad.addEventListener('pointerdown',e=>{
  if (!ready || sending || gesture || !e.isPrimary || e.button!==0) return;
  pad.setPointerCapture(e.pointerId);
  gesture={id:e.pointerId,x:e.clientX,y:e.clientY,samples:[[e.clientX,e.clientY,e.timeStamp]]};
});
pad.addEventListener('pointermove',e=>{
  if (gesture?.id!==e.pointerId) return;
  const dx=e.clientX-gesture.x, dy=e.clientY-gesture.y;
  gesture.samples.push([e.clientX,e.clientY,e.timeStamp]);
  gesture.samples=gesture.samples.filter((sample,i,all)=>i===all.length-1 || e.timeStamp-sample[2]<=130);
  if (!reduceMotion.matches) plane.style.transform=`translate(${dx}px,${dy}px) rotate(${clamp(dx/5,-25,25)}deg)`;
});
function finish(e,cancelled) {
  if (gesture?.id!==e.pointerId) return;
  const {x,y,samples}=gesture;
  gesture=undefined;
  const dx=e.clientX-x, dy=e.clientY-y;
  if (cancelled || dy > -25) {plane.style.transform='';return;}
  const recent = samples.find(sample=>e.timeStamp-sample[2]<=125);
  const speed = recent ? Math.hypot(recent[0]-e.clientX,recent[1]-e.clientY)/Math.max(24,e.timeStamp-recent[2]) : 0;
  launch(clamp(dx / Math.max(45,-dy*.85),-1,1),clamp(.16+speed*.44,0,1),dx,dy);
}
pad.addEventListener('pointerup',e=>finish(e,false));
pad.addEventListener('pointercancel',e=>finish(e,true));
pad.addEventListener('lostpointercapture',e=>finish(e,true));
