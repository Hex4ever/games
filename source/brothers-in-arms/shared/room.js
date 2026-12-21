import { MAPS, MAP_ORDER } from './maps.js';
import { WEAPONS, PRIMARIES, MAX_HP, RESPAWN_TIME, MATCH_TIME, INTERMISSION } from './weapons.js';
import { solidsToBoxes, lineOfSight, PLAYER } from './geom.js';
import { buildNav } from './nav.js';

// Distance from point c to the ray o + t*d (d normalised, t >= 0).
function rayPointDist(o, d, c) {
  const vx = c[0] - o[0], vy = c[1] - o[1], vz = c[2] - o[2];
  const t = Math.max(0, vx * d[0] + vy * d[1] + vz * d[2]);
  return Math.hypot(vx - d[0] * t, vy - d[1] * t, vz - d[2] * t);
}

const BOT_NAMES = ['Viper', 'Ghost', 'Hammer', 'Raven', 'Blaze', 'Nomad', 'Havoc', 'Falcon', 'Wolf', 'Cobra', 'Titan', 'Reaper', 'Jester', 'Maverick', 'Onyx', 'Sarge'];
const SPAWN_PROTECT = 2.0;

let NEXT_ID = 1;

const mapCache = {};
function mapData(id) {
  if (!mapCache[id]) {
    const map = MAPS[id];
    const boxes = solidsToBoxes(map);
    mapCache[id] = { map, boxes, nav: buildNav(map, boxes) };
  }
  return mapCache[id];
}

export class Room {
  constructor(name, opts = {}) {
    this.name = name;
    this.players = new Map();
    this.botFill = opts.botFill ?? 4;
    this.mapIndex = Math.max(0, MAP_ORDER.indexOf(opts.map));
    this.matchTime = opts.matchTime || MATCH_TIME;
    this.lastActive = Date.now();
    const seed = opts.seed;
    if (seed && MAP_ORDER.includes(seed.map)) this.mapIndex = MAP_ORDER.indexOf(seed.map);
    this.startMatch(MAP_ORDER[this.mapIndex]);
    if (seed && seed.phase === 'playing' && seed.remaining > 5000) {
      this.endsAt = Date.now() + seed.remaining;
      if (seed.score) this.score = { red: seed.score.red | 0, blue: seed.score.blue | 0 };
      this.seedStats = seed.stats || {};
    }
    this.interval = setInterval(() => this.tick(), 1000 / 30);
    this.snapCounter = 0;
  }

  destroy() { clearInterval(this.interval); }

  startMatch(mapId) {
    this.mapId = mapId;
    const md = mapData(mapId);
    this.map = md.map; this.boxes = md.boxes; this.nav = md.nav;
    this.phase = 'playing';
    this.endsAt = Date.now() + this.matchTime * 1000;
    this.score = { red: 0, blue: 0 };
    this.seedStats = {};
    for (const p of this.players.values()) {
      p.kills = 0; p.deaths = 0; p.alive = false; p.hp = MAX_HP; p.diedAt = 0; p.streak = 0;
      if (p.bot) this.spawn(p, PRIMARIES[(Math.random() * PRIMARIES.length) | 0]);
    }
    this.broadcast(this.matchMsg());
    this.sendRoster();
  }

  matchMsg() {
    return { t: 'match', phase: this.phase, map: this.mapId, remaining: Math.max(0, this.endsAt - Date.now()), score: this.score, winner: this.winner, mvp: this.mvp };
  }

  // ---------------- players ----------------
  addHuman(ws, name, teamPref) {
    const id = NEXT_ID++;
    const team = (teamPref === 'red' || teamPref === 'blue') ? teamPref : this.pickTeam();
    const p = this.newPlayer(id, (name || 'Soldier').slice(0, 16), team, false);
    p.ws = ws;
    const st = this.seedStats[p.name];
    if (st) { p.kills = st.kills | 0; p.deaths = st.deaths | 0; delete this.seedStats[p.name]; }
    this.players.set(id, p);
    this.balanceBots();
    this.send(p, { t: 'welcome', id, room: this.name, team, map: this.mapId, phase: this.phase, remaining: this.endsAt - Date.now(), score: this.score });
    this.sendRoster();
    this.broadcast({ t: 'chat', id: 0, msg: `${p.name} joined ${team.toUpperCase()}` });
    this.lastActive = Date.now();
    return p;
  }

  newPlayer(id, name, team, bot) {
    return { id, name, team, bot, alive: false, hp: MAX_HP, p: [0, 0, 0], yaw: 0, pitch: 0, w: 'pistol', primary: 'rifle', c: 0,
      kills: 0, deaths: 0, streak: 0, lastFire: {}, lastDamage: 0, diedAt: 0, spawnedAt: 0, ping: 0 };
  }

  removePlayer(id) {
    const p = this.players.get(id);
    if (!p) return;
    this.players.delete(id);
    this.broadcast({ t: 'leave', id });
    if (!p.bot) this.broadcast({ t: 'chat', id: 0, msg: `${p.name} left` });
    this.balanceBots();
    this.sendRoster();
  }

  humans() { return [...this.players.values()].filter(p => !p.bot); }

  pickTeam() {
    let r = 0, b = 0;
    for (const p of this.players.values()) if (!p.bot) p.team === 'red' ? r++ : b++;
    return r <= b ? 'red' : 'blue';
  }

  balanceBots() {
    const humans = this.humans();
    if (humans.length === 0) { // no humans: drop all bots
      for (const p of [...this.players.values()]) if (p.bot) this.players.delete(p.id);
      return;
    }
    for (const team of ['red', 'blue']) {
      const hum = humans.filter(p => p.team === team).length;
      const bots = [...this.players.values()].filter(p => p.bot && p.team === team);
      const want = Math.max(0, this.botFill - hum);
      while (bots.length > want) { const b = bots.pop(); this.players.delete(b.id); this.broadcast({ t: 'leave', id: b.id }); }
      while (bots.length < want) {
        const used = new Set([...this.players.values()].map(p => p.name));
        const nm = BOT_NAMES.find(n => !used.has(n)) || ('Bot' + NEXT_ID);
        const b = this.newPlayer(NEXT_ID++, nm, team, true);
        b.ai = { path: null, pathAt: 0, target: null, strafe: 1, strafeAt: 0, reactAt: 0, skill: 0.45 + Math.random() * 0.3, lastSeen: null };
        this.players.set(b.id, b);
        bots.push(b);
        this.spawn(b, PRIMARIES[(Math.random() * PRIMARIES.length) | 0]);
      }
    }
  }

  setBotFill(n) { this.botFill = Math.max(0, Math.min(8, n | 0)); this.balanceBots(); this.sendRoster(); }

  spawnPoint(team) {
    const list = this.map.spawns[team];
    const enemies = [...this.players.values()].filter(q => q.alive && q.team !== team);
    let best = list[0], bestD = -1;
    for (const s of list) {
      let d = 1e9;
      for (const e of enemies) d = Math.min(d, Math.hypot(e.p[0] - s[0], e.p[2] - s[1]));
      // also avoid stacking on teammates
      for (const q of this.players.values()) if (q.alive && q.team === team && Math.hypot(q.p[0] - s[0], q.p[2] - s[1]) < 1.2) d -= 50;
      d += Math.random() * 8;
      if (d > bestD) { bestD = d; best = s; }
    }
    return best;
  }

  spawn(p, primary) {
    if (this.phase !== 'playing') return;
    if (!PRIMARIES.includes(primary)) primary = 'rifle';
    const s = this.spawnPoint(p.team);
    p.p = [s[0], 0, s[1]];
    p.yaw = p.team === 'red' ? -Math.PI / 2 : Math.PI / 2; // face the enemy side
    p.pitch = 0;
    p.alive = true; p.hp = MAX_HP; p.primary = primary; p.w = primary; p.spawnedAt = Date.now(); p.lastDamage = 0;
    if (p.ai) { p.ai.path = null; p.ai.target = null; }
    this.broadcast({ t: 'spawned', id: p.id, p: p.p, yaw: p.yaw, primary });
  }

  // ---------------- messages ----------------
  onMessage(p, m) {
    if (!m || typeof m !== 'object') return;
    this.lastActive = Date.now();
    switch (m.t) {
      case 'spawn':
        if (!p.alive && this.phase === 'playing' && Date.now() - p.diedAt >= RESPAWN_TIME * 1000 - 150) this.spawn(p, m.primary);
        break;
      case 'state':
        if (!p.alive || !Array.isArray(m.p)) break;
        // basic sanity: clamp to map bounds
        const [HX, HZ] = this.map.half;
        p.p = [clamp(+m.p[0] || 0, -HX, HX), clamp(+m.p[1] || 0, -5, 40), clamp(+m.p[2] || 0, -HZ, HZ)];
        p.yaw = +m.yaw || 0; p.pitch = clamp(+m.pitch || 0, -1.6, 1.6); p.c = m.c ? 1 : 0;
        if (WEAPONS[m.w] && (m.w === 'pistol' || m.w === p.primary)) p.w = m.w;
        break;
      case 'fire': this.onFire(p, m); break;
      case 'team':
        if ((m.team === 'red' || m.team === 'blue') && m.team !== p.team) {
          if (p.alive) this.kill(p, null, 'suicide');
          p.team = m.team; this.balanceBots(); this.sendRoster();
        }
        break;
      case 'bots': this.setBotFill(m.n); break;
      case 'chat':
        if (typeof m.msg === 'string' && m.msg.trim()) this.broadcast({ t: 'chat', id: p.id, msg: m.msg.slice(0, 120) });
        break;
      case 'ping': this.send(p, { t: 'pong', ts: m.ts }); if (typeof m.rtt === 'number') p.ping = m.rtt | 0; break;
    }
  }

  onFire(p, m) {
    if (!p.alive || this.phase !== 'playing') return;
    const wd = WEAPONS[m.w];
    if (!wd || (m.w !== 'pistol' && m.w !== p.primary)) return;
    const now = Date.now();
    const last = p.lastFire[m.w] || 0;
    if (now - last < wd.rate * 1000 * 0.75) return;
    p.lastFire[m.w] = now;
    p.spawnedAt = 0; // firing cancels spawn protection
    if (!Array.isArray(m.o) || !Array.isArray(m.d)) return;
    // relay to others for tracers/sound
    this.broadcast({ t: 'fire', id: p.id, w: m.w, o: m.o, d: m.d, e: m.e }, p.id);
    if (!Array.isArray(m.hits)) return;
    const o = m.o.map(Number);
    if (o.length !== 3 || m.d.length !== 3 || !o.every(Number.isFinite)) return;
    const d = m.d.map(Number);
    const dl = Math.hypot(d[0], d[1], d[2]);
    if (!(dl > 0.5 && dl < 1.5)) return;
    d[0] /= dl; d[1] /= dl; d[2] /= dl;
    if (Math.hypot(o[0] - p.p[0], o[1] - (p.p[1] + 1.4), o[2] - p.p[2]) > 4) return;
    let pelletsUsed = 0;
    for (const h of m.hits.slice(0, wd.pellets)) {
      const t = this.players.get(h.id);
      if (!t || !t.alive || t.team === p.team) continue;
      const n = Math.max(1, Math.min(wd.pellets - pelletsUsed, h.n | 0 || 1));
      pelletsUsed += n;
      const dist = Math.hypot(t.p[0] - o[0], t.p[1] + 1 - o[1], t.p[2] - o[2]);
      if (dist > wd.range + 4) continue;
      const chest = [t.p[0], t.p[1] + 1.2, t.p[2]], head = [t.p[0], t.p[1] + 1.65, t.p[2]], feet = [t.p[0], t.p[1] + 0.4, t.p[2]];
      if (!lineOfSight(this.boxes, o, chest) && !lineOfSight(this.boxes, o, head) && !lineOfSight(this.boxes, o, feet)) continue;
      // The shot ray must pass near the target. Allow for weapon spread and for
      // the target having moved since the shooter saw it (network lag).
      const slack = 0.9 + dist * ((wd.hipSpread || wd.spread) + wd.moveSpread + 0.03);
      if (rayPointDist(o, d, chest) > slack + 0.6 && rayPointDist(o, d, head) > slack && rayPointDist(o, d, feet) > slack) continue;
      const isHead = !!h.head && rayPointDist(o, d, head) <= 0.35 + dist * ((wd.hipSpread || wd.spread) + wd.moveSpread + 0.02);
      let dmg = wd.dmg * n * (isHead ? wd.head : 1);
      if (m.w === 'shotgun') dmg *= clamp(1 - (dist - 7) / 28, 0.35, 1);
      this.damage(t, p, dmg, isHead, m.w);
    }
  }

  damage(t, by, dmg, head, w) {
    if (!t.alive) return;
    if (t.spawnedAt && Date.now() - t.spawnedAt < SPAWN_PROTECT * 1000) return;
    t.hp -= dmg; t.lastDamage = Date.now();
    const msg = { t: 'hit', by: by.id, target: t.id, dmg: Math.round(dmg), head, hp: Math.max(0, Math.round(t.hp)), from: by.p };
    this.send(by, msg); this.send(t, msg);
    if (t.ai) { t.ai.target = by.id; t.ai.reactAt = Math.min(t.ai.reactAt, Date.now() + 250); }
    if (t.hp <= 0) this.kill(t, by, w, head);
  }

  kill(t, by, w, head = false) {
    t.alive = false; t.hp = 0; t.deaths++; t.diedAt = Date.now(); t.streak = 0;
    if (by && by.id !== t.id) {
      by.kills++; by.streak++;
      this.score[by.team]++;
    }
    this.broadcast({ t: 'kill', killer: by ? by.id : 0, victim: t.id, w, head, streak: by ? by.streak : 0, score: this.score });
    this.sendRoster();
  }

  // ---------------- loop ----------------
  tick() {
    const now = Date.now();
    if (this.phase === 'playing') {
      if (now >= this.endsAt) this.endMatch();
      for (const p of this.players.values()) {
        if (p.alive && p.lastDamage && now - p.lastDamage > 5000 && p.hp < MAX_HP) p.hp = Math.min(MAX_HP, p.hp + 25 / 30);
        if (p.bot) this.botTick(p, now);
      }
    } else if (now >= this.nextMatchAt) {
      this.mapIndex = (this.mapIndex + 1) % MAP_ORDER.length;
      this.startMatch(MAP_ORDER[this.mapIndex]);
    }
    if (++this.snapCounter % 2 === 0) this.sendSnapshot();
  }

  endMatch() {
    this.phase = 'ended';
    const s = this.score;
    this.winner = s.red > s.blue ? 'red' : s.blue > s.red ? 'blue' : 'draw';
    let mvp = null;
    for (const p of this.players.values()) if (!mvp || p.kills > mvp.kills || (p.kills === mvp.kills && p.deaths < mvp.deaths)) mvp = p;
    this.mvp = mvp ? { id: mvp.id, name: mvp.name, kills: mvp.kills, team: mvp.team } : null;
    this.nextMatchAt = Date.now() + INTERMISSION * 1000;
    this.endsAt = this.nextMatchAt;
    for (const p of this.players.values()) p.alive = false;
    this.broadcast(this.matchMsg());
    this.sendRoster();
  }

  sendSnapshot() {
    const pl = [];
    for (const p of this.players.values()) {
      pl.push([p.id, r2(p.p[0]), r2(p.p[1]), r2(p.p[2]), r2(p.yaw), r2(p.pitch), p.w, p.c, p.alive ? 1 : 0, Math.round(p.hp)]);
    }
    this.broadcast({ t: 'snap', pl, rem: Math.max(0, this.endsAt - Date.now()) });
  }

  sendRoster() {
    const players = [...this.players.values()].map(p => ({ id: p.id, name: p.name, team: p.team, kills: p.kills, deaths: p.deaths, bot: p.bot, ping: p.ping, alive: p.alive }));
    this.broadcast({ t: 'roster', players, score: this.score, botFill: this.botFill });
  }

  send(p, msg) {
    if (p.ws && p.ws.readyState === 1) p.ws.send(JSON.stringify(msg));
  }
  broadcast(msg, exceptId) {
    const s = JSON.stringify(msg);
    for (const p of this.players.values()) if (p.ws && p.id !== exceptId && p.ws.readyState === 1) p.ws.send(s);
  }

  // ---------------- bots ----------------
  botTick(b, now) {
    const ai = b.ai;
    if (!b.alive) {
      if (now - b.diedAt > RESPAWN_TIME * 1000 + 300 + Math.random() * 1500) this.spawn(b, PRIMARIES[(Math.random() * PRIMARIES.length) | 0]);
      return;
    }
    const dt = 1 / 30;
    const wd = WEAPONS[b.w];
    const eye = [b.p[0], b.p[1] + PLAYER.eye, b.p[2]];
    // --- perception (every ~150ms)
    if (!ai.scanAt || now > ai.scanAt) {
      ai.scanAt = now + 150;
      let best = null, bestD = 1e9;
      for (const e of this.players.values()) {
        if (!e.alive || e.team === b.team) continue;
        const d = Math.hypot(e.p[0] - b.p[0], e.p[2] - b.p[2]);
        if (d > 75) continue;
        const ang = Math.atan2(-(e.p[0] - b.p[0]), -(e.p[2] - b.p[2]));
        const fov = Math.abs(wrap(ang - b.yaw));
        if (fov > 1.2 && d > 12 && ai.target !== e.id) continue;
        if (!lineOfSight(this.boxes, eye, [e.p[0], e.p[1] + 1.3, e.p[2]])) continue;
        const score = d - (ai.target === e.id ? 15 : 0);
        if (score < bestD) { bestD = score; best = e; }
      }
      if (best && (!ai.visible || ai.visible.id !== best.id)) ai.reactAt = now + (650 - ai.skill * 300) + Math.random() * 300;
      ai.visible = best;
      if (best) { ai.target = best.id; ai.lastSeen = [best.p[0], best.p[2]]; }
    }
    const tgt = ai.visible;
    let moveX = 0, moveZ = 0, speed = 5.6 * (wd.speed || 1);
    if (tgt) {
      // aim
      const dx = tgt.p[0] - b.p[0], dz = tgt.p[2] - b.p[2], dy = (tgt.p[1] + 1.3) - eye[1];
      const dist = Math.hypot(dx, dz);
      const wantYaw = Math.atan2(-dx, -dz), wantPitch = Math.atan2(dy, dist);
      const turn = 6 * dt;
      b.yaw += clamp(wrap(wantYaw - b.yaw), -turn, turn);
      b.pitch += clamp(wantPitch - b.pitch, -turn, turn);
      // prefer a weapon-appropriate range
      const pref = { shotgun: 6, smg: 14, rifle: 24, lmg: 22, sniper: 45, pistol: 15 }[b.w] || 20;
      if (now > ai.strafeAt) { ai.strafe = Math.random() < 0.5 ? -1 : 1; ai.strafeAt = now + 600 + Math.random() * 1200; }
      const fx = -Math.sin(b.yaw), fz = -Math.cos(b.yaw);
      const fwd = dist > pref + 4 ? 1 : dist < pref - 4 ? -0.6 : 0;
      moveX = fx * fwd + (-fz) * ai.strafe * 0.8;
      moveZ = fz * fwd + (fx) * ai.strafe * 0.8;
      speed *= b.w === 'sniper' ? 0.5 : 0.75;
      // fire
      const aimErr = Math.abs(wrap(wantYaw - b.yaw)) + Math.abs(wantPitch - b.pitch);
      if (now > ai.reactAt && aimErr < 0.12 && now - (b.lastFire[b.w] || 0) > wd.rate * 1000 * (wd.auto ? 1.15 : 1.6)) {
        b.lastFire[b.w] = now; b.spawnedAt = 0;
        const dir = [-Math.sin(b.yaw) * Math.cos(b.pitch), Math.sin(b.pitch), -Math.cos(b.yaw) * Math.cos(b.pitch)];
        const o = [eye[0], eye[1] - 0.15, eye[2]];
        // hit roll
        const moving = 1;
        let chance = clamp(ai.skill * (1 - dist / (wd.range * 1.1)) * (wd.id === 'sniper' ? 0.9 : 0.62) * (tgt.c ? 0.8 : 1), 0.04, 0.7);
        if (wd.id === 'shotgun') chance = dist < 14 ? 0.8 : 0.15;
        const hit = Math.random() < chance;
        // miss -> jitter direction
        const jitter = hit ? 0.01 : 0.05 + Math.random() * 0.05;
        const d2 = [dir[0] + (Math.random() - 0.5) * jitter, dir[1] + (Math.random() - 0.5) * jitter, dir[2] + (Math.random() - 0.5) * jitter];
        this.broadcast({ t: 'fire', id: b.id, w: b.w, o, d: d2, e: hit ? dist : undefined });
        if (hit) {
          const head = Math.random() < 0.12 * ai.skill;
          let n = 1;
          if (wd.pellets > 1) n = Math.max(1, Math.round(wd.pellets * clamp(1 - dist / 25, 0.2, 0.9)));
          let dmg = wd.dmg * n * (head ? wd.head : 1);
          if (wd.id === 'shotgun') dmg *= clamp(1 - (dist - 7) / 28, 0.35, 1);
          this.damage(tgt, b, dmg, head, b.w);
        }
      }
    } else {
      // navigate
      if (!ai.path || ai.path.length === 0 || now > ai.pathAt) {
        let goal;
        if (ai.lastSeen && Math.random() < 0.6) goal = ai.lastSeen;
        else {
          const enemySide = b.team === 'red' ? 1 : -1;
          const [HX] = this.map.half;
          const r = Math.random();
          const cell = r < 0.45 ? this.nav.randomCell(-HX * 0.35, HX * 0.35)
            : r < 0.85 ? (enemySide > 0 ? this.nav.randomCell(0, HX) : this.nav.randomCell(-HX, 0))
            : this.nav.randomCell();
          goal = cell ? this.nav.pos(cell[0], cell[1]) : [0, 0];
        }
        ai.lastSeen = null;
        ai.path = this.nav.path(b.p[0], b.p[2], goal[0], goal[1]) || [];
        ai.pathAt = now + 7000 + Math.random() * 5000;
      }
      if (ai.path.length) {
        const [wx, wz] = ai.path[0];
        const dx = wx - b.p[0], dz = wz - b.p[2];
        const d = Math.hypot(dx, dz);
        if (d < 0.8) ai.path.shift();
        else {
          moveX = dx / d; moveZ = dz / d;
          const wantYaw = Math.atan2(-dx, -dz);
          b.yaw += clamp(wrap(wantYaw - b.yaw), -5 * dt, 5 * dt);
          b.pitch *= 0.9;
        }
      }
    }
    // move with grid collision
    const len = Math.hypot(moveX, moveZ);
    if (len > 0.01) {
      const nxp = b.p[0] + moveX / len * speed * dt, nzp = b.p[2] + moveZ / len * speed * dt;
      if (this.walkable(nxp, b.p[2])) b.p[0] = nxp;
      if (this.walkable(b.p[0], nzp)) b.p[2] = nzp;
    }
    b.p[1] = 0;
  }

  walkable(x, z) {
    const R = 0.4;
    for (const bx of this.boxes) {
      if (bx.min[1] > 1.5 || bx.max[1] < 0.3) continue;
      if (x > bx.min[0] - R && x < bx.max[0] + R && z > bx.min[2] - R && z < bx.max[2] + R) return false;
    }
    const [HX, HZ] = this.map.half;
    return Math.abs(x) < HX - 1 && Math.abs(z) < HZ - 1;
  }
}

function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
function wrap(a) { while (a > Math.PI) a -= Math.PI * 2; while (a < -Math.PI) a += Math.PI * 2; return a; }
function r2(v) { return Math.round(v * 100) / 100; }
