import { WEAPONS, PRIMARIES } from '../../shared/weapons.js';
const $ = (id) => document.getElementById(id);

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
  scope(v) { $('scope').classList.toggle('hidden', !v); },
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
