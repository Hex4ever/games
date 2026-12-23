import * as THREE from 'three';
// Game audio: recorded shots, handling, steps and hits (client/public/sounds, all CC0), placed in 3D with an echo
// that suits the map. Interface beeps are synthesised.
let ctx = null, master = null, noiseBuf = null, ambient = null, echo = null, space = 'desert';
export const audio = { volume: 0.7 };
const buffers = {};

const takes = (name, n) => Array.from({ length: n }, (_, i) => `${name}_${i + 1}`);
const SETS = {
  rifle: takes('rifle', 3), smg: takes('smg', 4), lmg: takes('lmg', 4), pistol: ['pistol_1'], shotgun: ['shotgun_1'], sniper: ['sniper_1'],
  mag: ['mag_in'], magout: ['mag_out'], bolt: ['bolt'], empty: ['dry'], pump: takes('pump', 2), shell: takes('load', 3), brass: takes('brass', 3), wind: ['wind'],
  ...Object.fromEntries(['snow', 'stone', 'sand', 'boards', 'hit_metal', 'hit_stone', 'hit_wood', 'hit_soft', 'hit_body'].map(n => [n, takes(n, 4)])),
};

export function initAudio() {
  if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
  ctx = new (window.AudioContext || window.webkitAudioContext)();
  master = ctx.createGain(); master.gain.value = audio.volume;
  const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -10; comp.ratio.value = 5; comp.attack.value = 0.002; comp.release.value = 0.12;
  const out = ctx.createGain(); out.gain.value = 0.7; // the compressor lets loud first cracks through, so leave them headroom
  master.connect(comp).connect(out).connect(ctx.destination);
  noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
  const d = noiseBuf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  echo = ctx.createConvolver(); const wet = ctx.createGain(); wet.gain.value = 0.55; echo.connect(wet).connect(master); setSpace(space);
  for (const name of new Set(Object.values(SETS).flat())) {
    fetch(`sounds/${name}.mp3`).then(r => r.arrayBuffer()).then(b => ctx.decodeAudioData(b)).then(b => { buffers[name] = b; if (name === 'wind' && ambient) startAmbient(ambient.theme); }).catch(() => {}); // a missing sound just stays silent
  }
}
export function setVolume(v) { audio.volume = v; if (master) master.gain.value = v; }

// Outdoor echo: a few distinct returns off walls and cliffs over a soft, darkening tail
function setSpace(theme) {
  space = theme; if (!ctx) return;
  const snow = theme === 'snow', len = snow ? 1.5 : 2.4, n = Math.floor(ctx.sampleRate * len), ir = ctx.createBuffer(2, n, ctx.sampleRate);
  const slaps = snow ? [[0.07, 0.5], [0.16, 0.3], [0.42, 0.14]] : [[0.09, 0.45], [0.21, 0.4], [0.55, 0.26], [0.93, 0.16]];
  for (let ch = 0; ch < 2; ch++) {
    const d = ir.getChannelData(ch); let low = 0;
    for (let i = 0; i < n; i++) {
      const t = i / ctx.sampleRate; let a = 0.05 * Math.exp(-t * (snow ? 4.5 : 2.6));
      for (const [at, g] of slaps) { const k = t - at - ch * 0.011; if (k > 0) a += g * 0.35 * Math.exp(-k * 34); }
      const dull = 0.55 * Math.exp(-t * 2.2) + 0.05; low += (Math.random() * 2 - 1 - low) * dull; d[i] = low * a;
    }
  }
  echo.buffer = ir;
}

const _v = new THREE.Vector3(), ear = new THREE.Vector3();
export function setListener(cam) {
  if (!ctx) return;
  const l = ctx.listener, p = ear.copy(cam.position), f = cam.getWorldDirection(_v);
  if (l.positionX) {
    l.positionX.value = p.x; l.positionY.value = p.y; l.positionZ.value = p.z;
    l.forwardX.value = f.x; l.forwardY.value = f.y; l.forwardZ.value = f.z;
    l.upX.value = 0; l.upY.value = 1; l.upZ.value = 0;
  } else { l.setPosition(p.x, p.y, p.z); l.setOrientation(f.x, f.y, f.z, 0, 1, 0); }
}

// Where a sound ends up: straight to the ears, or through a panner that also dulls it with distance
function out(pos, { ref = 4, wet = 0 } = {}) {
  const head = ctx.createGain(); let tail = head;
  if (pos) {
    const d = ear.distanceTo(pos), air = ctx.createBiquadFilter(); air.type = 'lowpass'; air.frequency.value = Math.max(700, 19000 * Math.exp(-d / 32));
    const p = ctx.createPanner(); p.panningModel = 'HRTF'; p.distanceModel = 'inverse'; p.refDistance = ref; p.maxDistance = 300; p.rolloffFactor = 1.1;
    if (p.positionX) { p.positionX.value = pos.x; p.positionY.value = pos.y; p.positionZ.value = pos.z; } else p.setPosition(pos.x, pos.y, pos.z);
    head.connect(air).connect(p); tail = p; wet *= 1 + d / 25; // far shots are mostly echo
  }
  tail.connect(master);
  if (wet) { const s = ctx.createGain(); s.gain.value = wet; tail.connect(s).connect(echo); }
  return head;
}
const lastTake = {};
function sample(set, dest, gain = 1, rate = 1, when = 0) {
  const names = SETS[set]; let i = (Math.random() * names.length) | 0;
  if (names.length > 1 && i === lastTake[set]) i = (i + 1) % names.length; lastTake[set] = i;
  const b = buffers[names[i]]; if (!b) return null;
  const s = ctx.createBufferSource(), g = ctx.createGain(); s.buffer = b; s.playbackRate.value = rate; g.gain.value = gain;
  s.connect(g).connect(dest); s.start(ctx.currentTime + when); return s;
}

function noise(dest, t, dur, type, freq, q, gain, attack = 0.002) {
  const s = ctx.createBufferSource(); s.buffer = noiseBuf; s.playbackRate.value = 0.8 + Math.random() * 0.4;
  const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(gain, t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  s.connect(f).connect(g).connect(dest);
  s.start(t, Math.random()); s.stop(t + dur + 0.05); return f;
}
function tone(dest, t, dur, type, f0, f1, gain) {
  const o = ctx.createOscillator(); o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + dur);
  const g = ctx.createGain(); g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(dest); o.start(t); o.stop(t + dur + 0.02);
}

// gain, how far it carries, how much echo it raises, and the punch felt behind your own gun
const GUN_SFX = {
  pistol: { g: 0.75, ref: 9, wet: 0.5, thump: [150, 0.35] }, rifle: { g: 0.8, ref: 11, wet: 0.5, thump: [120, 0.4] }, smg: { g: 0.6, ref: 3.5, wet: 0.08, thump: [170, 0.15] },
  shotgun: { g: 1, ref: 13, wet: 0.7, thump: [80, 0.7] }, sniper: { g: 1, ref: 18, wet: 0.9, thump: [70, 0.7] }, lmg: { g: 0.8, ref: 12, wet: 0.5, thump: [100, 0.45] },
};
export function playGun(w, pos = null, local = true) {
  if (!ctx) return;
  const s = GUN_SFX[w] || GUN_SFX.rifle, g = s.g * (local ? 0.62 : 1), rate = 0.97 + Math.random() * 0.06;
  const dest = out(local ? null : pos, { ref: s.ref, wet: s.wet });
  sample(SETS[w] ? w : 'rifle', dest, g, rate);
  if (local) tone(master, ctx.currentTime, 0.09, 'sine', s.thump[0], s.thump[0] * 0.45, s.thump[1] * 0.6);
}

const CLICK = { empty: 0.5, pump: 0.6, bolt: 0.55, magout: 0.5, mag: 0.6, shell: 0.6 };
export function playClick(kind = 'mag', pos = null) { if (ctx) sample(kind, out(pos, { ref: 1.5 }), CLICK[kind] || 0.5, 0.97 + Math.random() * 0.06); }
export function playBrass(delay = 0.35, soft = false) { if (ctx) sample('brass', out(null), soft ? 0.03 : 0.09, 0.9 + Math.random() * 0.3, delay); }

// a bullet striking something, sometimes glancing off with a whine
export function playImpact(surface, pos) {
  if (!ctx || ear.distanceTo(pos) > 60) return;
  const dest = out(pos, { ref: 3, wet: 0.12 }), hard = surface === 'metal' || surface === 'stone';
  sample(`hit_${surface}`, dest, surface === 'soft' ? 0.5 : 0.55, 0.95 + Math.random() * 0.35);
  noise(dest, ctx.currentTime, 0.05, 'highpass', 2500, 0.7, 0.25);
  if (hard && Math.random() < 0.22) {
    const t = ctx.currentTime + 0.015, f = 1700 + Math.random() * 1800, dur = 0.35 + Math.random() * 0.35;
    tone(dest, t, dur, 'sine', f, f * 0.45, 0.1); noise(dest, t, dur, 'bandpass', f * 1.3, 9, 0.25).frequency.exponentialRampToValueAtTime(f * 0.5, t + dur);
  }
}
// a round passing close by: a crack, then the air closing behind it
export function playWhizz(pos, near = 1) {
  if (!ctx) return; const dest = out(pos, { ref: 2.5 }), t = ctx.currentTime;
  noise(dest, t, 0.03, 'highpass', 3500, 0.7, 0.7 * near, 0.001);
  noise(dest, t + 0.01, 0.2, 'bandpass', 3400, 2.5, 0.45 * near, 0.03).frequency.exponentialRampToValueAtTime(900, t + 0.21);
}

export function playHitmarker(head = false, kill = false) {
  if (!ctx) return;
  const t = ctx.currentTime;
  if (kill) { tone(master, t, 0.12, 'triangle', 880, 860, 0.2); tone(master, t + 0.09, 0.25, 'triangle', 1320, 1300, 0.2); return; }
  if (head) { tone(master, t, 0.12, 'sine', 2200, 2100, 0.2); noise(master, t, 0.05, 'highpass', 5000, 1, 0.12); return; }
  tone(master, t, 0.04, 'triangle', 1600, 1200, 0.12); noise(master, t, 0.03, 'highpass', 4000, 1, 0.1);
}

export function playHurt() {
  if (!ctx) return;
  sample('hit_body', master, 0.8, 0.8 + Math.random() * 0.15);
  tone(master, ctx.currentTime, 0.15, 'sine', 120, 60, 0.35);
}

const STEP_GAIN = { snow: 1, sand: 0.8, stone: 0.7, boards: 0.9 };
export function playStep(pos = null, ground = 'sand', vol = 0.12) { if (ctx) sample(ground, out(pos, { ref: 2.5 }), vol * 2.4 * STEP_GAIN[ground], 0.9 + Math.random() * 0.2); }
export function playJumpLand(ground = 'sand') { if (!ctx) return; sample(ground, master, 0.5, 0.75); noise(master, ctx.currentTime, 0.12, 'lowpass', 300, 1, 0.2); }

export function playUI(kind = 'select') {
  if (!ctx) return;
  const t = ctx.currentTime;
  if (kind === 'select') tone(master, t, 0.08, 'triangle', 660, 990, 0.12);
  else if (kind === 'spawn') { sample('bolt', master, 0.35); tone(master, t, 0.2, 'triangle', 330, 440, 0.06); }
  else if (kind === 'streak') { [523, 659, 784, 1046].forEach((f, i) => tone(master, t + i * 0.07, 0.18, 'triangle', f, f, 0.14)); }
  else if (kind === 'end') { [392, 523, 659, 784].forEach((f, i) => tone(master, t + i * 0.15, 0.5, 'triangle', f, f, 0.15)); }
  else if (kind === 'tick') tone(master, t, 0.05, 'square', 1000, 1000, 0.05);
}

// Wind on both maps; the harbor adds water against the quay
export function startAmbient(theme) {
  if (!ctx) return;
  stopAmbient(); if (space !== theme) setSpace(theme);
  const snow = theme === 'snow', nodes = [], loop = (buf, rate, type, freq, gain, lfoRate, depth) => {
    const s = ctx.createBufferSource(); s.buffer = buf; s.loop = true; s.playbackRate.value = rate;
    const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; const g = ctx.createGain(); g.gain.value = gain;
    const lfo = ctx.createOscillator(), lg = ctx.createGain(); lfo.frequency.value = lfoRate; lg.gain.value = depth; lfo.connect(lg).connect(g.gain); lfo.start();
    s.connect(f).connect(g).connect(master); s.start(); nodes.push(s, lfo);
  };
  if (buffers.wind) loop(buffers.wind, snow ? 1 : 0.8, 'lowpass', snow ? 2600 : 900, snow ? 0.22 : 0.2, 0.05, 0.05);
  if (snow) loop(noiseBuf, 0.5, 'lowpass', 420, 0.05, 0.16, 0.035);
  ambient = { theme, nodes };
}
export function stopAmbient() { if (ambient) { for (const n of ambient.nodes) n.stop(); ambient = null; } }
