import express from 'express';
import http from 'http';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';
import { WebSocketServer } from 'ws';
import { Room } from '../shared/room.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = process.env.PORT || 3000;
const app = express();
app.use(express.static(path.join(__dirname, '..', 'dist')));
app.get('/health', (_, res) => res.json({ ok: true, rooms: rooms.size }));

const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 64 * 1024 });
const rooms = new Map();

function getRoom(name, map) {
  name = (name || 'public').toLowerCase().replace(/[^a-z0-9-_]/g, '').slice(0, 24) || 'public';
  if (!rooms.has(name)) rooms.set(name, new Room(name, { map, matchTime: +process.env.MATCH_TIME || undefined }));
  return rooms.get(name);
}

wss.on('connection', (ws) => {
  let room = null, player = null;
  ws.on('message', (data) => {
    let m;
    try { m = JSON.parse(data); } catch { return; }
    if (!m || typeof m !== 'object' || Array.isArray(m)) return;
    if (!player) {
      if (m.t !== 'join') return;
      room = getRoom(m.room, m.map);
      if (typeof m.bots === 'number' && room.humans().length === 0) room.botFill = Math.max(0, Math.min(8, m.bots | 0));
      player = room.addHuman(ws, String(m.name || ''), m.team);
      return;
    }
    try { room.onMessage(player, m); } catch (e) { console.warn('bad message', e.message); }
  });
  ws.on('close', () => { if (room && player) room.removePlayer(player.id); });
});

setInterval(() => {
  for (const [name, r] of rooms) {
    if (r.humans().length === 0 && Date.now() - r.lastActive > 60000) { r.destroy(); rooms.delete(name); }
  }
}, 10000);

server.listen(PORT, () => {
  const ips = Object.values(os.networkInterfaces()).flat().filter(i => i && i.family === 'IPv4' && !i.internal).map(i => i.address);
  console.log(`\n  BROTHERS IN ARMS server running`);
  console.log(`  Local:   http://localhost:${PORT}`);
  for (const ip of ips) console.log(`  Friends on your Wi-Fi: http://${ip}:${PORT}`);
  console.log('');
});
