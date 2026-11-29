import { createServer } from 'node:http';
import { networkInterfaces } from 'node:os';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { Server } from 'socket.io';
import QRCode from 'qrcode';
import { randomBytes } from 'node:crypto';
import { parseMarks } from './public/marks.js';

const files = {
  '/': ['public/sky.html','text/html; charset=utf-8'],
  '/phone': ['public/phone.html','text/html; charset=utf-8'],
  '/style.css': ['public/style.css','text/css; charset=utf-8'],
  '/sky.js': ['public/sky.js','text/javascript; charset=utf-8'],
  '/phone.js': ['public/phone.js','text/javascript; charset=utf-8'],
  '/shared.js': ['public/shared.js','text/javascript; charset=utf-8'],
  '/sky3d.js': ['public/sky3d.js','text/javascript; charset=utf-8'],
  '/sky2d.js': ['public/sky2d.js','text/javascript; charset=utf-8'],
  '/gl.js': ['public/gl.js','text/javascript; charset=utf-8'],
  '/city.js': ['public/city.js','text/javascript; charset=utf-8'],
  '/flight.js': ['public/flight.js','text/javascript; charset=utf-8'],
  '/plane-mesh.js': ['public/plane-mesh.js','text/javascript; charset=utf-8'],
  '/marks.js': ['public/marks.js','text/javascript; charset=utf-8'],
  '/play.js': ['public/play.js','text/javascript; charset=utf-8'],
  '/audio.js': ['public/audio.js','text/javascript; charset=utf-8'],
  '/p5.js': ['node_modules/p5/lib/p5.min.js','text/javascript; charset=utf-8']
};
const validRoom = room => typeof room === 'string' && /^[a-zA-Z0-9_-]{12,64}$/.test(room);
const colors = new Set(['coral','mint','gold','lavender']);
const privateIP = /^(?:192\.168\.|10\.|172\.(?:1[6-9]|2\d|3[01])\.)/;
function lanAddress() {
  return Object.entries(networkInterfaces())
    .filter(([name]) => !/^(docker|br-|veth|vmnet|virbr|vbox|utun|tun|wg)/i.test(name))
    .flatMap(([, addresses]) => addresses)
    .find(item => item.family === 'IPv4' && !item.internal && privateIP.test(item.address))?.address;
}

// followMs: how long the sky camera follows; maxFlightMs: longest possible flight (flight.js caps at 11 s).
export function createGame({ joinHost, followMs = 4000, maxFlightMs = 12000 } = {}) {
  const server = createServer(async (req,res) => {
    try {
      const url = new URL(req.url, `http://${req.headers.host}`);
      if (req.method !== 'GET') { res.writeHead(405).end(); return; }
      if (url.pathname === '/favicon.ico') { res.writeHead(204).end(); return; }
      if (url.pathname === '/pair' || url.pathname === '/qr') {
        const room = url.searchParams.get('room');
        if (!validRoom(room)) { res.writeHead(400).end(); return; }
        const host = joinHost && ['localhost','127.0.0.1','[::1]'].includes(url.hostname) ? joinHost : url.hostname;
        const phone = new URL(`/phone?room=${room}`, url);
        phone.hostname = host;
        if (url.pathname === '/pair') {
          res.writeHead(200,{'content-type':'application/json','cache-control':'no-store'}).end(JSON.stringify({url:phone.href}));
        } else {
          const data = await QRCode.toBuffer(phone.href,{width:260,margin:4,errorCorrectionLevel:'M'});
          res.writeHead(200,{'content-type':'image/png','cache-control':'no-store'}).end(data);
        }
        return;
      }
      if (!Object.hasOwn(files,url.pathname)) { res.writeHead(404).end('Not found'); return; }
      const [file,type] = files[url.pathname];
      const data = await readFile(new URL(file,import.meta.url));
      res.writeHead(200,{'content-type':type,'x-content-type-options':'nosniff'}).end(data);
    } catch (error) {
      console.error(error.message);
      res.writeHead(500).end('Could not load this page.');
    }
  });
  const io = new Server(server,{maxHttpBufferSize:4096});
  const sky = room => `sky:${room}`;
  const phone = room => `phone:${room}`;
  const count = name => io.sockets.adapter.rooms.get(name)?.size ?? 0;
  const status = room => io.to(room).emit('room-status',{phones:count(phone(room)), skies:count(sky(room))});
  io.use((socket,next) => {
    const {role,room} = socket.handshake.auth;
    if (!validRoom(room) || !['sky','phone'].includes(role)) return next(new Error('Invalid launch room'));
    socket.data = {role,room,last:-Infinity,lastFollow:-Infinity,pilot:randomBytes(4).toString('hex'),plane:null};
    next();
  });
  // Per-room state lives only while someone is connected: the plane id counter and the single follow lock.
  const rooms = new Map();
  const state = room => rooms.get(room) ?? rooms.set(room,{next:0,follow:null}).get(room);
  io.on('connection',socket => {
    const {room,role} = socket.data;
    socket.join([room,role === 'sky' ? sky(room) : phone(room)]);
    status(room);
    socket.on('disconnect',() => { status(room); if (!count(room)) rooms.delete(room); });
    socket.on('launch',(data,ack) => {
      if (typeof ack !== 'function') return;
      const marks = parseMarks(data?.marks);
      if (role !== 'phone' || !colors.has(data?.color) || !Number.isFinite(data.angle) || Math.abs(data.angle)>1 || !Number.isFinite(data.power) || data.power<0 || data.power>1 || !marks) return ack({ok:false, message:'That throw did not make it.'});
      if (!count(sky(room))) return ack({ok:false,message:'Waiting for the big screen.'});
      const now = performance.now();
      if (now - socket.data.last < 250) return ack({ok:false,message:'Give it a beat.'});
      socket.data.last = now;
      const id = ++state(room).next;
      socket.data.plane = {id,at:now};
      io.to(sky(room)).emit('plane',{id,pilot:socket.data.pilot,color:data.color,angle:data.angle,power:data.power,marks});
      ack({ok:true,id});
    });
    // Shared city progress: only a sky reports it (small bounded ints, 5/s max); phones in the same room hear it.
    socket.on('progress',data => {
      if (role !== 'sky' || !Number.isInteger(data?.lit) || !Number.isInteger(data?.goal) || data.goal < 1 || data.goal > 100 || data.lit < 0 || data.lit > data.goal) return;
      const now = performance.now();
      if (now - (socket.data.lastProgress ?? -Infinity) < 200) return;
      socket.data.lastProgress = now;
      const progress = {lit:data.lit, goal:data.goal, parade:data.parade === true};
      state(room).progress = progress;
      io.to(phone(room)).emit('progress',progress);
    });
    if (role === 'phone' && rooms.get(room)?.progress) socket.emit('progress',rooms.get(room).progress);
    // Follow always means this phone's own most recent plane. The payload is ignored, so no one can pick another's.
    socket.on('follow',(_data,ack) => {
      if (typeof ack !== 'function') return;
      if (role !== 'phone') return ack({ok:false,message:'Only launchpads can follow.'});
      const now = performance.now();
      if (now - socket.data.lastFollow < 1000) return ack({ok:false,message:'Give it a beat.'});
      socket.data.lastFollow = now;
      const plane = socket.data.plane;
      if (!plane) return ack({ok:false,message:'Launch a plane first.'});
      if (now - plane.at > maxFlightMs) return ack({ok:false,message:'That plane has landed. Throw another!'});
      if (!count(sky(room))) return ack({ok:false,message:'Waiting for the big screen.'});
      const lock = state(room).follow;
      if (lock && lock.until > now && lock.socket !== socket.id) return ack({ok:false,message:'Another plane is on camera. Try again in a moment.'});
      const ms = Math.round(Math.min(followMs, plane.at + maxFlightMs - now));
      state(room).follow = {socket:socket.id,id:plane.id,until:now+ms};
      io.to(sky(room)).emit('follow',{id:plane.id,ms});
      ack({ok:true,id:plane.id,ms});
    });
  });
  return {server,io};
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const port = Number(process.env.PORT ?? 4317);
  const host = process.env.HOST ?? '0.0.0.0';
  const joinHost = process.env.LAN_HOST ?? (host === '0.0.0.0' ? lanAddress() : undefined);
  const {server} = createGame({joinHost});
  server.listen(port,host,() => {
    const activePort = server.address().port;
    console.log(`Rooftop Flyers — open http://${host === '0.0.0.0' ? 'localhost' : host}:${activePort}`);
    if (joinHost) console.log(`Home Wi-Fi: http://${joinHost}:${activePort}`);
    else console.log('For phone access, open the sky using your desktop’s Wi-Fi IPv4 address.');
  });
}
