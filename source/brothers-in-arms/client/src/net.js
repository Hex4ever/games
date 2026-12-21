// Two transports with one interface:
//  - WebSocket to the Node server (npm start), when /health answers
//  - PeerJS (WebRTC) for static hosting: the first player in a room hosts it in a worker,
//    everyone else connects to them. If the host leaves, another player takes over.
const PEER_PREFIX = 'brothersinarms-v1-';

async function hasServer() {
  try {
    const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 1500);
    const r = await fetch('./health', { signal: ctl.signal, cache: 'no-store' }); clearTimeout(t);
    if (!r.ok) return false;
    const j = await r.json(); return !!j.ok;
  } catch { return false; }
}

function loadPeerLib() {
  if (window.Peer) return Promise.resolve(window.Peer);
  return new Promise((res, rej) => {
    const s = document.createElement('script');
    s.src = 'https://cdn.jsdelivr.net/npm/peerjs@1.5.4/dist/peerjs.min.js';
    s.onload = () => res(window.Peer); s.onerror = rej; document.head.appendChild(s);
  });
}

export async function connectGame({ room, join, onMessage, onStatus, onClosed, getSeed }) {
  if (await hasServer()) return wsTransport({ join, onMessage, onClosed });
  await loadPeerLib();
  return peerTransport({ room, join, onMessage, onStatus, onClosed, getSeed });
}

function wsTransport({ join, onMessage, onClosed }) {
  return new Promise((resolve, reject) => {
    const base = location.pathname.replace(/[^/]*$/, '');
    const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}${base}ws`);
    let opened = false;
    ws.onopen = () => { opened = true; ws.send(JSON.stringify(join)); resolve(api); };
    ws.onmessage = (e) => onMessage(JSON.parse(e.data));
    ws.onclose = () => { if (opened) onClosed('Disconnected from server'); else reject(new Error('ws')); };
    const api = { mode: 'server', send: (m) => { if (ws.readyState === 1) ws.send(JSON.stringify(m)); }, close: () => ws.close() };
  });
}

function peerTransport({ room, join, onMessage, onStatus, onClosed, getSeed }) {
  const code = room.toLowerCase().replace(/[^a-z0-9-_]/g, '').slice(0, 24) || 'public';
  const id = PEER_PREFIX + code;
  let peer = null, hub = null, worker = null, closed = false, isHost = false, attempts = 0;
  const conns = new Map();
  let firstResolve, firstReject;
  const first = new Promise((res, rej) => { firstResolve = res; firstReject = rej; });

  const api = {
    mode: 'peer',
    get isHost() { return isHost; },
    send(m) {
      const s = JSON.stringify(m);
      if (isHost && worker) worker.postMessage({ type: 'msg', cid: 'local', data: s });
      else if (hub && hub.open) hub.send(s);
    },
    close() { closed = true; teardown(); },
  };

  function teardown() {
    try { worker && worker.terminate(); } catch {}
    worker = null; isHost = false;
    for (const c of conns.values()) { try { c.close(); } catch {} }
    conns.clear();
    try { peer && peer.destroy(); } catch {}
    peer = null; hub = null;
  }

  function retry(seed) {
    if (closed) return;
    teardown();
    if (++attempts > 8) { const e = new Error('Could not connect'); firstReject(e); onClosed('Could not reach other players'); return; }
    setTimeout(() => becomeHost(seed), 400 + Math.random() * 1400);
  }

  function becomeHost(seed) {
    if (closed) return;
    const p = new window.Peer(id, Object.assign({ debug: 0 }, window.BIA_PEER_OPTS || {}));
    peer = p;
    let opened = false;
    const to = setTimeout(() => { if (!opened && peer === p) retry(seed); }, 10000);
    p.on('open', () => {
      opened = true; clearTimeout(to); attempts = 0; isHost = true;
      worker = new Worker(new URL('./hostWorker.js', import.meta.url), { type: 'module' });
      worker.onmessage = (e) => {
        const m = e.data;
        if (m.type !== 'send') return;
        if (m.cid === 'local') onMessage(JSON.parse(m.data));
        else { const c = conns.get(m.cid); if (c && c.open) { try { c.send(m.data); } catch {} } }
      };
      worker.postMessage({ type: 'init', room: code, opts: { map: join.map, botFill: join.bots, seed } });
      worker.postMessage({ type: 'open', cid: 'local' });
      worker.postMessage({ type: 'msg', cid: 'local', data: JSON.stringify(join) });
      onStatus && onStatus(seed ? 'You are now hosting this room' : '');
      firstResolve(api);
    });
    p.on('connection', (c) => {
      c.on('open', () => { conns.set(c.peer, c); worker && worker.postMessage({ type: 'open', cid: c.peer }); });
      c.on('data', (d) => { worker && worker.postMessage({ type: 'msg', cid: c.peer, data: d }); });
      const drop = () => { if (conns.delete(c.peer)) worker && worker.postMessage({ type: 'close', cid: c.peer }); };
      c.on('close', drop); c.on('error', drop);
    });
    p.on('disconnected', () => { if (!closed && peer === p) { try { p.reconnect(); } catch {} } });
    p.on('error', (e) => {
      if (peer !== p) return;
      clearTimeout(to);
      if (e.type === 'unavailable-id') { try { p.destroy(); } catch {} peer = null; becomeClient(seed); }
      else if (!opened) {
        if (['network', 'server-error', 'socket-error', 'browser-incompatible', 'ssl-unavailable'].includes(e.type) && attempts === 0) { firstReject(e); }
        else retry(seed);
      }
    });
  }

  function becomeClient(seed) {
    if (closed) return;
    const p = new window.Peer(Object.assign({ debug: 0 }, window.BIA_PEER_OPTS || {}));
    peer = p;
    let joined = false;
    const to = setTimeout(() => { if (!joined && peer === p) retry(seed); }, 12000);
    p.on('open', () => {
      const c = p.connect(id, { reliable: true });
      hub = c;
      c.on('open', () => {
        joined = true; clearTimeout(to); attempts = 0;
        c.send(JSON.stringify(join));
        onStatus && onStatus('');
        firstResolve(api);
      });
      let lastMsg = Date.now();
      c.on('data', (d) => { lastMsg = Date.now(); try { onMessage(typeof d === 'string' ? JSON.parse(d) : d); } catch {} });
      // the host sends snapshots 15x a second, so long silence means it is gone
      const hb = setInterval(() => { if (peer !== p) { clearInterval(hb); return; } if (joined && Date.now() - lastMsg > 8000) { clearInterval(hb); lost(); } }, 500);
      let gone = false;
      const lost = () => {
        if (peer !== p || closed || gone) return;
        gone = true;
        onStatus && onStatus('Host left. Reconnecting...');
        retry(getSeed && getSeed());
      };
      c.on('close', lost); c.on('error', lost);
    });
    p.on('error', (e) => {
      if (peer !== p) return;
      if (e.type === 'peer-unavailable') { clearTimeout(to); retry(seed); }
      else if (!joined && ['network', 'server-error', 'socket-error', 'browser-incompatible'].includes(e.type)) { clearTimeout(to); firstReject(e); }
    });
    p.on('disconnected', () => { if (!closed && peer === p) { try { p.reconnect(); } catch {} } });
  }

  becomeHost(null);
  return first;
}
