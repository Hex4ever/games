// Runs the authoritative game room inside the host player's browser (peer-to-peer mode).
// A worker keeps the room ticking even if the host's tab is in the background.
import { Room } from '../../shared/room.js';

let room = null;
const clients = new Map();

self.onmessage = (e) => {
  const m = e.data;
  if (m.type === 'init') { room = new Room(m.room, m.opts || {}); return; }
  if (!room) return;
  if (m.type === 'open') {
    const ws = { readyState: 1, send: (s) => self.postMessage({ type: 'send', cid: m.cid, data: s }) };
    clients.set(m.cid, { ws, player: null });
  } else if (m.type === 'msg') {
    const c = clients.get(m.cid);
    if (!c) return;
    let msg; try { msg = typeof m.data === 'string' ? JSON.parse(m.data) : m.data; } catch { return; }
    if (!msg || typeof msg !== 'object') return;
    if (!c.player) {
      if (msg.t !== 'join') return;
      c.player = room.addHuman(c.ws, String(msg.name || ''), msg.team);
      return;
    }
    room.onMessage(c.player, msg);
  } else if (m.type === 'close') {
    const c = clients.get(m.cid);
    if (!c) return;
    c.ws.readyState = 3;
    if (c.player) room.removePlayer(c.player.id);
    clients.delete(m.cid);
  }
};
