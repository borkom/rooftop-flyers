import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { io } from 'socket.io-client';

const launch = {color:'mint', angle:-0.4, power:0.65};
test('a paired phone relays one valid throw to its own sky only', async t => {
  const { createGame } = await import('../server.js');
  const game = createGame();
  game.server.listen(0, '127.0.0.1');
  await once(game.server, 'listening');
  t.after(() => game.io.close());
  const base = `http://127.0.0.1:${game.server.address().port}`;
  async function connect(role, room) {
    const client = io(base, {auth:{role,room}, transports:['websocket'], forceNew:true});
    t.after(() => client.disconnect());
    await new Promise((resolve,reject) => {client.once('connect',resolve);client.once('connect_error',reject);});
    return client;
  }
  const sky = await connect('sky','session-abcdef');
  const other = await connect('sky','session-xyz123');
  const phone = await connect('phone','session-abcdef');
  const seen = [], stray = [];
  sky.on('plane', event => seen.push(event));
  other.on('plane', event => stray.push(event));
  const ack = (client, data) => client.timeout(1500).emitWithAck('launch',data);
  assert.equal((await ack(phone, {...launch, power:10})).ok,false);
  assert.equal((await ack(sky,launch)).ok,false);
  assert.equal((await ack(phone,launch)).ok,true);
  assert.equal((await ack(phone,launch)).ok,false, 'immediate duplicate is rate-limited');
  await new Promise(resolve => setTimeout(resolve,80));
  assert.equal(seen.length,1);
  assert.deepEqual(({color:seen[0].color, angle:seen[0].angle, power:seen[0].power}),launch);
  assert.deepEqual(stray,[]);
  sky.disconnect();
  await new Promise(resolve => setTimeout(resolve,260));
  assert.equal((await ack(phone,launch)).ok,false, 'no throw is queued for an offline sky');
});

test('pairing serves a QR image only for a valid room', async t => {
  const { createGame } = await import('../server.js');
  const game = createGame();
  game.server.listen(0, '127.0.0.1');
  await once(game.server, 'listening');
  t.after(() => game.io.close());
  const base = `http://127.0.0.1:${game.server.address().port}`;
  const qr = await fetch(`${base}/qr?room=session-abcdef`);
  assert.equal(qr.status,200);
  assert.equal(qr.headers.get('content-type'),'image/png');
  assert.deepEqual([...new Uint8Array(await qr.arrayBuffer()).slice(0,8)],[137,80,78,71,13,10,26,10]);
  assert.equal((await fetch(`${base}/qr?room=bad`)).status,400);
});

async function startGame(t, options) {
  const { createGame } = await import('../server.js');
  const game = createGame(options);
  game.server.listen(0, '127.0.0.1');
  await once(game.server, 'listening');
  t.after(() => game.io.close());
  const base = `http://127.0.0.1:${game.server.address().port}`;
  return async (role, room) => {
    const client = io(base, {auth:{role,room}, transports:['websocket'], forceNew:true});
    t.after(() => client.disconnect());
    await new Promise((resolve,reject) => {client.once('connect',resolve);client.once('connect_error',reject);});
    return client;
  };
}
const send = (client, event, data) => client.timeout(1500).emitWithAck(event, data);
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));

test('marks are validated, sanitised and relayed with server-assigned room-scoped ids', async t => {
  const connect = await startGame(t);
  const sky = await connect('sky','room-marks-aaaa');
  const otherSky = await connect('sky','room-marks-bbbb');
  const phone = await connect('phone','room-marks-aaaa');
  const otherPhone = await connect('phone','room-marks-bbbb');
  const seen = [], stray = [];
  sky.on('plane', e => seen.push(e)); otherSky.on('plane', e => stray.push(e));
  const doodle = '8'+'0'.repeat(22)+'1';
  assert.equal((await send(phone,'launch',{...launch, marks:{sticker:'skull'}})).ok, false, 'unknown sticker rejected');
  await pause(260);
  assert.equal((await send(phone,'launch',{...launch, marks:{doodle:'x'.repeat(3000)}})).ok, false, 'oversized doodle rejected');
  await pause(260);
  const first = await send(phone,'launch',{...launch, id:999, pilot:'spoof', marks:{sticker:'star', doodle, evil:'<b>'}});
  assert.equal(first.ok, true);
  await pause(260);
  const second = await send(phone,'launch',launch);
  const elsewhere = await send(otherPhone,'launch',launch);
  assert.ok(Number.isInteger(first.id) && second.id === first.id + 1, 'ids increase per room');
  assert.equal(elsewhere.id, 1, 'another room counts on its own');
  await pause(80);
  assert.equal(seen.length, 2);
  assert.deepEqual(Object.keys(seen[0]).sort(), ['angle','color','id','marks','pilot','power']);
  assert.equal(seen[0].id, first.id, 'client cannot pick its plane id');
  assert.notEqual(seen[0].pilot, 'spoof');
  assert.match(seen[0].pilot, /^[a-f0-9]{8}$/);
  assert.deepEqual(seen[0].marks, {sticker:'star', doodle});
  assert.deepEqual(seen[1].marks, {sticker:'none', doodle:null});
  assert.equal(seen[0].pilot, seen[1].pilot, 'same phone, same pilot');
  assert.equal(stray.length, 1);
  assert.notEqual(stray[0].pilot, seen[0].pilot);
});

test('follow targets only the phone’s own latest plane and never overrides another active follow', async t => {
  const connect = await startGame(t, {followMs:300});
  const sky = await connect('sky','room-follow-aaaa');
  const otherSky = await connect('sky','room-follow-bbbb');
  const a = await connect('phone','room-follow-aaaa');
  const b = await connect('phone','room-follow-aaaa');
  const c = await connect('phone','room-follow-bbbb');
  const follows = [], stray = [];
  sky.on('follow', e => follows.push(e)); otherSky.on('follow', e => stray.push(e));
  assert.equal((await send(sky,'follow',{})).ok, false, 'the sky cannot request a follow');
  assert.equal((await send(a,'follow',{})).ok, false, 'no plane yet');
  const planeA = await send(a,'launch',launch);
  const planeB = await send(b,'launch',launch);
  await pause(1010);
  const followA = await send(a,'follow',{id:planeB.id});
  assert.equal(followA.ok, true);
  assert.equal(followA.id, planeA.id, 'a client-supplied id is ignored: always your own plane');
  const blocked = await send(b,'follow',{});
  assert.equal(blocked.ok, false, 'one phone cannot override an active follow');
  assert.match(blocked.message, /moment/);
  assert.equal((await send(c,'follow',{})).ok, false, 'other room: no plane, and not affected by room A');
  await pause(1020);
  const followB = await send(b,'follow',{});
  assert.equal(followB.ok, true, 'after the follow ends another phone may follow');
  assert.equal(followB.id, planeB.id);
  assert.equal((await send(b,'follow',{})).ok, false, 'follow is rate-limited per phone');
  await pause(60);
  assert.deepEqual(follows.map(f => f.id), [planeA.id, planeB.id]);
  assert.ok(follows.every(f => f.ms === 300 && Object.keys(f).sort().join() === 'id,ms'));
  assert.deepEqual(stray, []);
});

test('only a sky reports bounded city progress, and only its own room’s phones hear it', async t => {
  const connect = await startGame(t);
  const sky = await connect('sky','room-light-aaaa');
  const phone = await connect('phone','room-light-aaaa');
  const other = await connect('phone','room-light-bbbb');
  const heard = [], stray = [];
  phone.on('progress', p => heard.push(p)); other.on('progress', p => stray.push(p));
  phone.emit('progress',{lit:12,goal:12});           // phones cannot fake progress
  sky.emit('progress',{lit:99,goal:12});             // out of range
  sky.emit('progress',{lit:'3',goal:12});
  sky.emit('progress',{lit:3,goal:12,extra:'x'});
  sky.emit('progress',{lit:4,goal:12});              // rate-limited
  await pause(250);
  sky.emit('progress',{lit:12,goal:12,parade:true});
  await pause(80);
  assert.deepEqual(heard,[{lit:3,goal:12,parade:false},{lit:12,goal:12,parade:true}]);
  assert.deepEqual(stray,[]);
  // Listen before connecting so the welcome progress cannot be missed.
  const port = new URL(sky.io.uri).port;
  const late = io(`http://127.0.0.1:${port}`, {auth:{role:'phone',room:'room-light-aaaa'}, transports:['websocket'], forceNew:true});
  t.after(() => late.disconnect());
  const first = await new Promise((resolve,reject) => { late.once('progress',resolve); late.once('connect_error',reject); setTimeout(()=>reject(new Error('no progress for late phone')),1000); });
  assert.deepEqual(first, {lit:12,goal:12,parade:true}, 'a phone joining later gets the current progress');
});

test('follow is refused once the plane has certainly landed', async t => {
  const connect = await startGame(t, {followMs:300, maxFlightMs:200});
  await connect('sky','room-landed-aaaa');
  const a = await connect('phone','room-landed-aaaa');
  assert.equal((await send(a,'launch',launch)).ok, true);
  await pause(250);
  const late = await send(a,'follow',{});
  assert.equal(late.ok, false);
  assert.match(late.message, /landed/);
});