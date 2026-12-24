import { WEAPONS, PRIMARIES } from '../../shared/weapons.js';
const $ = (id) => document.getElementById(id);

// The tube is drawn 1.5 times the screen so that it can move; the reticle never moves, because that is where the bullet goes
function drawScope(tube, lines) {
  const W = innerWidth, H = innerHeight, D = Math.min(2, devicePixelRatio || 1), R = 0.43 * H, TAU = Math.PI * 2;
  tube.width = W * 1.5; tube.height = H * 1.5; let x = tube.getContext('2d'); // soft shapes, so one pixel per point is plenty
  x.translate(W * 0.75, H * 0.75);
  const ring = (a, b, fill) => { x.fillStyle = fill; x.beginPath(); x.arc(0, 0, b, 0, TAU); x.arc(0, 0, a, 0, TAU, true); x.fill(); };
  const radial = (a, b, stops) => { const g = x.createRadialGradient(0, 0, a, 0, 0, b); stops.forEach(([o, c]) => g.addColorStop(o, c)); return g; };
  ring(R, W * 2, radial(R, R * 1.9, [[0, 'rgba(3,4,6,.94)'], [0.2, 'rgba(3,4,6,.88)'], [1, 'rgba(3,4,6,.8)']]));
  ring(R * 0.74, R + 1, radial(R * 0.74, R, [[0, 'rgba(0,0,0,0)'], [0.55, 'rgba(0,0,0,.16)'], [0.85, 'rgba(0,0,0,.62)'], [1, 'rgba(0,0,0,.98)']]));
  // rubber eyecup, then the metal rim, lit from above
  ring(R * 0.995, R * 1.17, radial(R, R * 1.17, [[0, '#020203'], [0.12, '#0c0d10'], [0.2, '#23262b'], [0.27, '#0b0c0e'], [0.6, '#15171a'], [0.9, '#0a0b0d'], [1, '#030304']]));
  const lit = x.createLinearGradient(0, -R * 1.17, 0, R * 1.17); lit.addColorStop(0, 'rgba(255,214,170,.3)'); lit.addColorStop(0.3, 'rgba(255,214,170,.05)'); lit.addColorStop(0.75, 'rgba(120,160,210,.02)'); lit.addColorStop(1, 'rgba(120,160,210,.14)');
  ring(R * 1.025, R * 1.05, lit); ring(R * 1.13, R * 1.15, lit);
  for (let i = 0; i < 120; i++) { x.save(); x.rotate(i / 120 * TAU); x.fillStyle = 'rgba(0,0,0,.5)'; x.fillRect(-R * 0.007, R * 1.06, R * 0.014, R * 0.06); x.restore(); }
  // a faint coating glare on the glass
  const glare = x.createRadialGradient(-R * 0.45, -R * 0.55, 0, -R * 0.45, -R * 0.55, R * 0.7); glare.addColorStop(0, 'rgba(150,190,255,.07)'); glare.addColorStop(1, 'rgba(150,190,255,0)'); x.fillStyle = glare; x.beginPath(); x.arc(0, 0, R, 0, TAU); x.fill();

  lines.width = W * D; lines.height = H * D; x = lines.getContext('2d'); x.scale(D, D); x.translate(W / 2, H / 2); x.beginPath(); x.arc(0, 0, R * 0.985, 0, TAU); x.clip();
  const mil = R / 11, fine = Math.max(1, H / 900); x.fillStyle = 'rgba(8,8,10,.92)';
  for (let q = 0; q < 4; q++) {
    x.save(); x.rotate(q * Math.PI / 2); const thin = q === 3 ? 0 : 1; // heavy posts at three sides, a fine line at the top
    x.fillRect(mil * 0.35, -fine / 2, R, fine);
    if (thin) x.fillRect(mil * 6.2, -fine * 2.4, R, fine * 4.8);
    for (let i = 1; i <= 6; i++) { const s = i % 2 ? 0.16 : 0.3; if (thin || i < 5) x.fillRect(mil * i - fine / 2, -mil * s, fine, mil * s * 2); }
    x.restore();
  }
  x.font = `600 ${Math.round(H / 72)}px 'Barlow Condensed', sans-serif`; x.textBaseline = 'middle'; for (const i of [2, 4, 6]) x.fillText(i, mil * 0.5, mil * i); // drop marks
  x.shadowColor = '#ff2a12'; x.shadowBlur = H / 120; x.fillStyle = '#ff3b20'; x.beginPath(); x.arc(0, 0, Math.max(2, H / 260), 0, TAU); x.fill();
}

export const hud = {
  show(v) { $('hud').classList.toggle('hidden', !v); },
  setScore(s) { $('scoreRed').textContent = s.red; $('scoreBlue').textContent = s.blue; },
  setTimer(ms) {
    const s = Math.max(0, Math.ceil(ms / 1000));
    $('timer').textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
    $('timer').classList.toggle('low', s <= 30);
  },
  setMap(name) { $('mapName').textContent = name.toUpperCase(); },
  setHealth(hp) {
    hp = Math.max(0, Math.round(hp));
    $('hpnum').textContent = hp; $('health').classList.toggle('low', hp <= 35);
    if (hp !== this._hp) { this._hp = hp; [...$('hpfill').children].forEach((e, i) => { e.className = hp > i * 10 ? 'on' : ''; }); }
    $('vignette').style.opacity = hp < 40 ? (0.35 + (40 - hp) / 60) : 0;
  },
  setAmmo(w, mag, max, reloading) {
    $('wname').textContent = reloading ? 'RELOADING...' : WEAPONS[w].name.toUpperCase();
    $('mag').textContent = mag; $('magmax').textContent = max;
    const t = $('rounds'); if (t.children.length !== max) t.innerHTML = '<i></i>'.repeat(max); if (this._mag !== mag + w) { this._mag = mag + w; [...t.children].forEach((e, i) => { e.className = i < mag ? 'on' : ''; }); }
    $('ammo').classList.toggle('low', mag <= Math.ceil(max * 0.25)); $('sidearm').textContent = w === 'pistol' ? 'PRIMARY  [1]' : `${WEAPONS.pistol.name.toUpperCase()}  [2]`;
    $('mag').classList.toggle('low', mag <= Math.ceil(max * 0.25));
    $('reloadHint').classList.toggle('show', !reloading && mag <= Math.ceil(max * 0.25));
  },
  crosshair(gapPx, hidden) {
    const c = $('crosshair'); c.style.display = hidden ? 'none' : '';
    const g = Math.min(80, Math.max(3, gapPx));
    c.querySelector('.l').style.left = (-g - 10) + 'px';
    c.querySelector('.r').style.left = g + 'px';
    c.querySelector('.t').style.top = (-g - 10) + 'px';
    c.querySelector('.b').style.top = g + 'px';
  },
  hitmarker(head, kill) {
    const h = $('hitmarker');
    h.className = ''; void h.offsetWidth;
    h.className = 'show' + (head ? ' head' : '') + (kill ? ' kill' : '');
  },
  // v: how far the eye is behind the scope (k), where the tube sits, and the read-out; null puts it away
  scope(v) {
    if (this._scopeFor !== innerWidth + 'x' + innerHeight) { this._scopeFor = innerWidth + 'x' + innerHeight; drawScope($('scopeTube'), $('scopeLines')); } // ready before the first aim
    const el = $('scope'); el.classList.toggle('hidden', !v); $('hud').classList.toggle('scoped', !!v && v.k > 0.5); if (!v) return;
    el.style.opacity = v.k; $('scopeTube').style.transform = `translate(${v.x * innerHeight}px, ${-v.y * innerHeight}px) rotate(${v.roll}rad) scale(${v.size})`;
    if (this._range !== v.range) { this._range = v.range; $('scopeRange').textContent = v.range; $('scopeZoom').textContent = v.zoom.toFixed(1) + '×'; }
  },
  damageDir(angle) {
    const d = document.createElement('div'); d.className = 'dd';
    d.style.transform = `rotate(${angle}rad)`;
    $('dmgdirs').appendChild(d); setTimeout(() => d.remove(), 1200);
  },
  killfeed(killer, victim, w, head, involvesMe) {
    const el = document.createElement('div'); el.className = 'kf' + (involvesMe ? ' me' : '');
    const k = killer ? `<span class="${killer.team}">${esc(killer.name)}</span>` : '';
    el.innerHTML = `${k}<span class="w">${killer ? (WEAPONS[w]?.name || w).toUpperCase() : '☠'}</span>${head ? '<span class="hs">◎ HEADSHOT</span>' : ''}<span class="${victim.team}">${esc(victim.name)}</span>`;
    const f = $('killfeed'); f.prepend(el);
    while (f.children.length > 6) f.lastChild.remove();
    setTimeout(() => el.remove(), 7000);
  },
  center(text, ms = 1600, color = '#fff') {
    const c = $('center-msg'); c.textContent = text; c.style.color = color;
    clearTimeout(this._ct); this._ct = setTimeout(() => (c.textContent = ''), ms);
  },
  down(name, head) {
    const d = $('down'); d.innerHTML = `<b>${head ? 'HEADSHOT' : 'ENEMY DOWN'}</b><span>${esc(name)}</span><em>+${head ? 150 : 100}</em>`; d.className = ''; void d.offsetWidth; d.className = 'show' + (head ? ' head' : '');
  },
  streak(text) { const s = $('streak'); s.textContent = text; s.className = ''; void s.offsetWidth; s.className = 'show'; },
  chat(name, team, msg) {
    const d = document.createElement('div');
    d.innerHTML = name ? `<span class="${team}">${esc(name)}:</span> ${esc(msg)}` : `<span style="opacity:.7">${esc(msg)}</span>`;
    const log = $('chatlog'); log.appendChild(d);
    while (log.children.length > 8) log.firstChild.remove();
  },
  spawnProtection(v) { $('spawnprot').classList.toggle('hidden', !v); },
  scoreboardHTML(roster, myId, score) {
    const col = (team) => {
      const ps = roster.filter(p => p.team === team).sort((a, b) => b.kills - a.kills || a.deaths - b.deaths);
      return `<div class="sb-team ${team}"><div class="sb-head"><span>${team.toUpperCase()}</span><span>${score[team]}</span></div>
      <div class="sb-row hdr"><span>PLAYER</span><span>K</span><span>D</span><span>PING</span></div>
      ${ps.map(p => `<div class="sb-row ${p.id === myId ? 'me' : ''} ${p.alive ? '' : 'dead'}"><span>${esc(p.name)}${p.bot ? '<span class="bot">BOT</span>' : ''}</span><span>${p.kills}</span><span>${p.deaths}</span><span>${p.bot ? '-' : p.ping}</span></div>`).join('')}</div>`;
    };
    return col('red') + col('blue');
  },
  scoreboard(show, roster, myId, score) {
    const sb = $('scoreboard');
    sb.classList.toggle('hidden', !show);
    if (show) sb.innerHTML = this.scoreboardHTML(roster, myId, score);
  },
};

export function esc(s) { return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }

export function buildLoadout(images, selected, onSelect) {
  const el = $('guns'); el.innerHTML = '';
  const max = { dmg: 95, rate: 16, range: 300, mob: 1.1 };
  PRIMARIES.forEach((id, i) => {
    const w = WEAPONS[id];
    const dps = w.dmg * w.pellets;
    const card = document.createElement('div');
    card.className = 'gun' + (id === selected ? ' sel' : '');
    card.dataset.id = id;
    const bar = (lbl, v) => `<div class="stat"><span>${lbl}</span><div class="b"><i style="width:${Math.min(100, v * 100)}%"></i></div></div>`;
    card.innerHTML = `<div class="key">${i + 1}</div><img src="${images[id] || ''}" alt=""/><div class="gname">${w.name}</div><div class="gdesc">${w.desc}</div>
      ${bar('DAMAGE', Math.min(1, dps / 110))}${bar('FIRE RATE', (1 / w.rate) / max.rate)}${bar('RANGE', Math.min(1, w.range / max.range))}${bar('MOBILITY', (w.speed - 0.75) / 0.35)}${bar('CONTROL', 1 - w.recoil * 9)}`;
    card.addEventListener('click', () => onSelect(id));
    el.appendChild(card);
  });
}
export function markLoadout(id) {
  document.querySelectorAll('.gun').forEach(c => c.classList.toggle('sel', c.dataset.id === id));
}
