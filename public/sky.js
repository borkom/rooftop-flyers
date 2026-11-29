import { $,colors,label } from './shared.js';
import { createChime } from './audio.js';
import { GOAL } from './play.js';

const root = $('#sky');
const log = $('#last-plane');
const address = new URL(location.href);
let room = address.searchParams.get('room');
if (!/^[a-zA-Z0-9_-]{12,64}$/.test(room ?? '')) {
  room = Array.from(crypto.getRandomValues(new Uint8Array(12)),v=>v.toString(16).padStart(2,'0')).join('');
  address.searchParams.set('room',room);
  history.replaceState(null,'',address);
}
const socket = window.io({auth:{role:'sky',room}});
const pairState = $('#pair-state');
socket.on('room-status',({phones})=>{pairState.textContent=phones ? `${phones} launchpad${phones===1?'':'s'} ready` : 'Use the same Wi-Fi';});
socket.on('disconnect',()=>{pairState.textContent='Reconnecting…';});
socket.on('connect_error',()=>{pairState.textContent='Can’t reach the game server';});
fetch(`/pair?room=${room}`).then(r=>{if(!r.ok) throw Error('Pair link unavailable');return r.json();}).then(({url})=>{
  const link = $('#pairing a'); link.href=url; link.hidden=false;
  const qr = $('#pairing img');qr.src=`/qr?room=${room}`;qr.hidden=false;
}).catch(()=>{pairState.textContent='Couldn’t load the boarding pass. Refresh to try again.';});
const fullscreen = $('#fullscreen');
if (!document.fullscreenEnabled) fullscreen.hidden=true;
fullscreen.addEventListener('click',async()=>{
  try {if(document.fullscreenElement) await document.exitFullscreen();else await document.documentElement.requestFullscreen();}
  catch {fullscreen.hidden=true;}
});
document.addEventListener('fullscreenchange',()=>{fullscreen.textContent=document.fullscreenElement?'Exit fullscreen':'Fullscreen';});

// Renderer: perspective WebGL by default; the original p5 sky if WebGL is missing or ?renderer=2d.
let renderer, total=0;
const waiting = [];
const loadScript = src => new Promise((ok,fail)=>{const s=document.createElement('script');s.src=src;s.onload=ok;s.onerror=()=>fail(Error(`Could not load ${src}`));document.head.append(s);});
async function start() {
  if (address.searchParams.get('renderer') !== '2d') {
    try { renderer = (await import('./sky3d.js')).start3D(root, {chime:i=>chime.play(i), progress:showProgress}); }
    catch (error) { console.warn('3D sky unavailable, using 2D:', error); root.replaceChildren(); renderer = null; }
  }
  if (!renderer) {
    await loadScript('/p5.js');
    renderer = (await import('./sky2d.js')).start2D(root);
  }
  root.dataset.renderer = renderer.kind;
  if (renderer.planes) window.rooftopSky = {renderer:renderer.kind, planes:renderer.planes, probe:renderer.probe, probeMarks:renderer.probeMarks,
    state:renderer.state, light:renderer.light, chime};
  for (const event of waiting.splice(0)) renderer.fly(event);
}
start().catch(()=>{log.textContent='The sky could not start. Refresh to try again.';});

function fly(event) {
  total++;
  log.dataset.color=event.color;log.dataset.angle=event.angle;
  log.textContent=`${label(event.color)} plane airborne · Flight ${String(total).padStart(2,'0')}`;
  const plane = {color:event.color,angle:event.angle,power:event.power,n:total,id:event.id,pilot:event.pilot,marks:event.marks};
  if (renderer) renderer.fly(plane); else waiting.push(plane);
}
socket.on('plane',fly);
// Follow requests are already ownership-checked by the server; the sky ignores planes that are gone.
socket.on('follow',({id,ms})=>{ if (Number.isInteger(id) && Number.isFinite(ms)) renderer?.follow?.(id,ms); });
$('#test-flight').addEventListener('click',()=>fly({color:Object.keys(colors)[total%4],angle:0,power:.57,
  marks:{sticker:['star','bolt','heart','none'][total%4],doodle:null}}));

const chime = createChime();
const sound = $('#sound');
sound.addEventListener('click',()=>{ const on = chime.toggle(); sound.textContent = `Sound: ${on?'on':'off'}`; sound.setAttribute('aria-pressed',String(on)); });
function showProgress({lit,parade}) {
  $('#city-progress').value = parade > 0 ? GOAL : lit;
  $('#city-text').textContent = parade > 0 ? 'We lit the city! Lantern parade!' : lit ? `${lit} of ${GOAL} lights, lit together` : 'Fly through the glowing rings to light the city together';
  root.dataset.lit = lit; root.dataset.parade = parade > 0 ? 'on' : 'off';
  socket.emit('progress',{lit:parade > 0 ? GOAL : lit,goal:GOAL,parade:parade > 0});
}
