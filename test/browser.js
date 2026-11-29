import { chromium, devices } from 'playwright';
import { once } from 'node:events';
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { io } from 'socket.io-client';
import { createGame } from '../server.js';

const game = createGame();
game.server.listen(0,'127.0.0.1');
await once(game.server,'listening');
const base = `http://127.0.0.1:${game.server.address().port}`;
// Headless Chromium needs SwiftShader explicitly enabled to get a WebGL context without a GPU.
const browser = await chromium.launch({args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist']});
const errors = [];
const sockets = [];
const dir = process.env.TMPDIR || process.cwd();
const watch = page => { page.on('pageerror',error=>errors.push(error.message)); return page; };
const airborne = page => page.locator('#sky').getAttribute('data-airborne').then(Number);
const planes = page => page.evaluate(()=>window.rooftopSky.planes());
async function nodePhone(room) {
  const client = io(base,{auth:{role:'phone',room},transports:['websocket'],forceNew:true});
  sockets.push(client);
  await new Promise((ok,fail)=>{client.once('connect',ok);client.once('connect_error',fail);});
  return event => client.timeout(1500).emitWithAck('launch',event);
}
try {
  // --- 3D sky + real phone pairing ---------------------------------------------------------
  const sky = watch(await browser.newPage({viewport:{width:1440,height:900}}));
  const mobile = await browser.newContext(devices['iPhone 13']);
  const phone = watch(await mobile.newPage());
  await sky.goto(base+'/');
  await sky.locator('#sky[data-renderer="webgl"] > canvas').waitFor({timeout:6000});
  assert.ok(await sky.evaluate(()=>!!document.querySelector('#sky canvas').getContext('webgl')), 'canvas is a live WebGL context');
  const link = sky.getByRole('link',{name:'Open launchpad'});
  await link.waitFor();
  const qr = sky.getByRole('img',{name:'Scan to join'});
  await qr.waitFor();
  await qr.evaluate(el=>el.decode());
  await phone.goto(await link.getAttribute('href'));
  const button = phone.getByRole('button',{name:'Launch plane'});
  await phone.getByText('Ready to fly',{exact:true}).waitFor();
  await phone.screenshot({path:resolve(dir,'rooftop-flyers-phone.png')});
  await phone.getByRole('button',{name:'Mint'}).tap();
  await button.tap();
  await sky.waitForFunction(()=>document.querySelector('#last-plane')?.dataset.color === 'mint');
  await sky.waitForFunction(()=>Number(document.querySelector('#sky').dataset.airborne)===1);
  await phone.getByText('Airborne! Look up.',{exact:true}).waitFor();
  await phone.getByRole('button',{name:'Coral'}).tap();
  const pad = await phone.locator('#pad').boundingBox();
  const touch = await mobile.newCDPSession(phone);
  const x = pad.x+pad.width*0.5, y=pad.y+pad.height*0.64;
  await touch.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y}]});
  for (let i=1;i<=5;i++) {
    await phone.waitForTimeout(18);
    await touch.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:x-i*8,y:y-i*21}]});
  }
  await touch.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
  await sky.waitForFunction(()=>document.querySelector('#last-plane')?.dataset.color === 'coral');
  assert.ok(Number(await sky.locator('#last-plane').getAttribute('data-angle')) < 0);
  await sky.waitForFunction(()=>Number(document.querySelector('#sky').dataset.airborne)===2);
  const coral = (await planes(sky)).find(p=>p.color==='coral');
  assert.ok(coral.angle < 0, 'the 3D plane received the flick angle');

  // --- precise throws: direction and power both shape the 3D glide ----------------------------
  const room = new URL(sky.url()).searchParams.get('room');
  const throwA = await nodePhone(room), throwB = await nodePhone(room);
  assert.equal((await throwA({color:'gold',angle:0.85,power:1})).ok,true);
  assert.equal((await throwB({color:'lavender',angle:-0.85,power:0.1})).ok,true);
  await sky.waitForFunction(()=>Number(document.querySelector('#sky').dataset.airborne)===4);
  await sky.waitForTimeout(1700);
  let now = await planes(sky);
  const gold = now.find(p=>p.color==='gold'), lavender = now.find(p=>p.color==='lavender');
  assert.ok(gold.x > 0.5 && gold.bank > 0.1, `gold banks right: ${JSON.stringify(gold)}`);
  assert.ok(lavender.x < -0.5 && lavender.bank < -0.1, `lavender banks left: ${JSON.stringify(lavender)}`);
  assert.ok(gold.z < lavender.z - 2, 'the harder throw is farther out over the city');
  assert.ok(gold.duration > lavender.duration);
  const coralNow = now.find(p=>p.color==='coral');
  assert.ok(coralNow.x < 0 && coralNow.bank < 0, 'the touch flick left banks the 3D plane left');

  // --- each plane is actually drawn on screen in its own paper colour -------------------------
  for (const p of now) {
    const probe = await sky.evaluate(id=>window.rooftopSky.probe(id),p.id);
    assert.ok(probe.onScreen, `${p.color} is in frame: ${JSON.stringify(probe)}`);
    assert.ok(probe.changed >= 12, `${p.color} covers visible pixels: ${JSON.stringify(probe)}`);
    assert.equal(probe.nearest, p.color, `${p.color} reads as its own colour: ${JSON.stringify(probe)}`);
    assert.ok(probe.share >= 0.5, `most of ${p.color}'s paper pixels match its palette: ${JSON.stringify(probe)}`);
  }
  const shot = resolve(dir,'rooftop-flyers-3d-midflight.png');
  await sky.screenshot({path:shot});

  // --- test flight still works, planes keep gliding and then retire ---------------------------
  await sky.getByRole('button',{name:'Test flight'}).click();
  await sky.waitForFunction(()=>Number(document.querySelector('#sky').dataset.airborne)>=5);
  const later = await planes(sky);
  const goldLater = later.find(p=>p.id===gold.id);
  assert.ok(goldLater.z < gold.z, 'gold kept gliding forward');
  await sky.waitForFunction(()=>Number(document.querySelector('#sky').dataset.airborne)===0,null,{timeout:24000});
  assert.equal(await sky.locator('#fullscreen').count(), 1, 'fullscreen control is still present');

  // --- sky reload keeps the room and the phone relaunches -------------------------------------
  await sky.reload();
  await sky.locator('#sky[data-renderer="webgl"] > canvas').waitFor();
  await phone.getByText('Ready to fly',{exact:true}).waitFor();
  await button.tap();
  await sky.waitForFunction(()=>Number(document.querySelector('#sky').dataset.airborne)===1);

  // --- stickers + doodle: chosen on the phone, shown in its preview and on the folded 3D wing ----------
  const preview = sel => phone.locator(`#phone-plane [data-mark="${sel}"] path`).count();
  assert.equal(await preview('sticker'), 0, 'plain plane by default');
  for (const name of ['Star','Lightning','Heart','None']) await phone.getByRole('button',{name,exact:true}).waitFor();
  await phone.getByRole('button',{name:'Star',exact:true}).tap();
  assert.equal(await phone.getByRole('button',{name:'Star',exact:true}).getAttribute('aria-pressed'),'true');
  assert.equal(await preview('sticker'), 2, 'star on both wings of the phone preview');
  await phone.getByText('Doodle your wing').tap();
  const grid = phone.getByRole('img',{name:/Doodle grid/});
  await grid.waitFor();
  const g = await grid.boundingBox();
  const cell = (c,r) => ({x:g.width*(c+0.5)/12, y:g.height*(r+0.5)/8});
  for (const [c,r] of [[7,5],[8,5],[9,5],[2,2]]) await grid.tap({position:cell(c,r)});
  await grid.scrollIntoViewIfNeeded();
  const gv = await grid.boundingBox();   // re-measure: tapping may have scrolled the page
  const at = (c,r) => ({x:gv.x+cell(c,r).x, y:gv.y+cell(c,r).y});
  await touch.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[at(0,7)]});
  for (let c=1;c<=4;c++) { await phone.waitForTimeout(16); await touch.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[at(c,7)]}); }
  await touch.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
  await grid.focus();
  await phone.keyboard.press('ArrowUp');   // keyboard: cursor sits on the last painted cell (4,7); move up and paint
  await phone.keyboard.press('Space');
  assert.equal(await preview('doodle'), 10*2, '10 painted cells mirrored on both wings of the preview');
  await phone.screenshot({path:resolve(dir,'rooftop-flyers-phone-marks.png')});
  await button.tap();
  const marked = await sky.waitForFunction(()=>window.rooftopSky.planes().find(p=>p.marks?.sticker==='star')).then(h=>h.jsonValue());
  const painted = await sky.evaluate(async hex=>(await import('/marks.js')).decodeDoodle(hex).reduce((a,b)=>a+b,0), marked.marks.doodle);
  assert.equal(painted, 10, 'the sky received exactly the painted doodle');
  assert.ok(Number.isInteger(marked.planeId) && /^[0-9a-f]{8}$/.test(marked.pilot), 'server-assigned plane id and pilot');
  await sky.waitForTimeout(650);
  const markProbe = await sky.evaluate(id=>window.rooftopSky.probeMarks(id),marked.id);
  assert.ok(markProbe.onScreen && markProbe.changed >= 8, `stickers and doodle visibly change the 3D wing: ${JSON.stringify(markProbe)}`);
  const plain = (await planes(sky)).find(p=>p.marks?.sticker==='none' && !p.marks.doodle);
  if (plain) assert.equal((await sky.evaluate(id=>window.rooftopSky.probeMarks(id),plain.id)).changed, 0, 'a plain plane has no marks');
  const [px,py] = markProbe.at, vh = await sky.evaluate(()=>innerHeight);
  await sky.screenshot({path:resolve(dir,'rooftop-flyers-marks-closeup.png'),clip:{x:Math.max(0,px-110),y:Math.max(0,vh-py-80),width:220,height:160}});
  await phone.reload();
  await phone.getByText('Ready to fly',{exact:true}).waitFor();
  assert.equal(await phone.getByRole('button',{name:'Star',exact:true}).getAttribute('aria-pressed'),'true', 'sticker remembered');
  assert.equal(await preview('doodle'), 20, 'doodle remembered');
  await phone.getByText('Doodle your wing').tap();
  await phone.getByRole('button',{name:'Clear doodle'}).tap();
  await phone.getByRole('button',{name:'None',exact:true}).tap();
  assert.equal(await preview('doodle') + await preview('sticker'), 0);

  // --- rings, follow camera, shared city lights + parade, sound toggle -----------------------------
  await sky.waitForFunction(()=>window.rooftopSky.state().hits>=1,null,{timeout:8000});   // earlier straight throws flew through a ring
  const follow = phone.getByRole('button',{name:'Follow my plane'});
  assert.equal(await follow.isDisabled(), true, 'nothing to follow before a launch');
  await button.tap();
  const mine = await sky.waitForFunction(()=>window.rooftopSky.planes().filter(p=>p.planeId).sort((a,b)=>b.planeId-a.planeId)[0]).then(h=>h.jsonValue());
  await phone.waitForFunction(()=>!document.querySelector('#follow').disabled);
  assert.equal(await sky.locator('#sky').getAttribute('data-camera'),'wide','wide by default');
  await follow.tap();
  await sky.waitForFunction(id=>document.querySelector('#sky').dataset.camera==='follow' && window.rooftopSky.state().follow===id,mine.planeId);
  await phone.getByText('The big screen is following your plane!').waitFor();
  await sky.waitForFunction(()=>document.querySelector('#sky').dataset.camera==='wide',null,{timeout:9000});
  await phone.locator('#phone-lights',{hasText:'City lights'}).waitFor();
  const before = await sky.evaluate(()=>window.rooftopSky.state());
  assert.equal(before.litWindows, Math.round(before.lit/before.goal*before.windowPool), 'real windows track shared progress');
  await sky.evaluate(()=>window.rooftopSky.light(12));
  await sky.waitForFunction(()=>document.querySelector('#sky').dataset.parade==='on' && window.rooftopSky.state().lanterns>0);
  const party = await sky.evaluate(()=>window.rooftopSky.state());
  assert.ok(party.litWindows === party.windowPool && party.windowPool >= 200, `every celebration window lit: ${party.litWindows}`);
  await phone.getByText('We lit the city! Lantern parade on the big screen!').waitFor();
  await sky.screenshot({path:resolve(dir,'rooftop-flyers-parade.png')});
  // The parade ends by itself and the city resets for the next round, on the sky and on the phone.
  await sky.waitForFunction(()=>document.querySelector('#sky').dataset.parade==='off' && window.rooftopSky.state().litWindows===0,null,{timeout:16000});
  await phone.getByText(/City lights: 0 of 12/).waitFor({timeout:3000});
  await sky.screenshot({path:resolve(dir,'rooftop-flyers-after-parade.png')});
  assert.equal(await sky.evaluate(()=>window.rooftopSky.chime.on),false,'silent until asked');
  await sky.getByRole('button',{name:'Sound: off'}).click();
  assert.equal(await sky.evaluate(()=>window.rooftopSky.chime.on),true);
  await sky.getByRole('button',{name:'Sound: on'}).click();
  assert.equal(await sky.evaluate(()=>window.rooftopSky.chime.on),false,'mute works');

  // --- reduced motion: calm straight glide, no wander -----------------------------------------
  const calmContext = await browser.newContext({viewport:{width:1280,height:800},reducedMotion:'reduce'});
  const calm = watch(await calmContext.newPage());
  await calm.goto(base+'/');
  await calm.locator('#sky[data-renderer="webgl"] > canvas').waitFor();
  await calm.getByRole('button',{name:'Test flight'}).click();
  await calm.waitForFunction(()=>Number(document.querySelector('#sky').dataset.airborne)===1);
  const [c1] = await planes(calm);
  // Wait for observed motion instead of a fixed sleep (SwiftShader frame pacing varies).
  await calm.waitForFunction(z=>window.rooftopSky.planes()[0]?.z < z - 0.3, c1.z, {timeout:8000});
  const [c2] = await planes(calm);
  assert.ok(c1.reduced && c1.bank === c2.bank, 'reduced motion holds a constant bank');
  assert.ok(c2.z < c1.z, 'but still glides');
  assert.equal((await calm.evaluate(id=>window.rooftopSky.probe(id),c2.id)).onScreen,true);
  await calm.waitForFunction(()=>window.rooftopSky.state().hits>=1,null,{timeout:8000});   // reduced motion still plays

  // --- 2D fallback when WebGL is unavailable --------------------------------------------------
  const flatContext = await browser.newContext({viewport:{width:1024,height:700}});
  await flatContext.addInitScript(()=>{
    const original = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function(kind,...rest){ return /webgl/i.test(kind) ? null : original.call(this,kind,...rest); };
  });
  const flat = watch(await flatContext.newPage());
  await flat.goto(base+'/');
  await flat.locator('#sky[data-renderer="2d"] > canvas.p5Canvas').waitFor({timeout:6000});
  await flat.getByRole('button',{name:'Test flight'}).click();
  await flat.waitForFunction(()=>Number(document.querySelector('#sky').dataset.airborne)===1);
  const forced = watch(await browser.newPage());
  await forced.goto(base+'/?renderer=2d');
  await forced.locator('#sky[data-renderer="2d"] > canvas.p5Canvas').waitFor({timeout:6000});

  assert.deepEqual(errors,[]);
  console.log(`Browser passed: WebGL 3D sky, QR, paired tap + touch flick, angle/power-shaped banking glides, 4 planes visible in their own colours, test flight, retire, reload + relaunch, reduced motion, 2D fallback; no uncaught errors.\nMid-flight screenshot: ${shot}`);
} finally {
  for (const s of sockets) s.disconnect();
  await browser.close();
  await game.io.close();
}
