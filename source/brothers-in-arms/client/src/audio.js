import * as THREE from 'three';
// Synthesised game audio (WebAudio) - no sound files needed.
let ctx = null, master = null, noiseBuf = null, ambient = null;
export const audio = { volume: 0.7 };

export function initAudio() {
  if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
  ctx = new (window.AudioContext || window.webkitAudioContext)();
  master = ctx.createGain(); master.gain.value = audio.volume;
  const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -12; comp.ratio.value = 4;
  master.connect(comp).connect(ctx.destination);
  noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
  const d = noiseBuf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
}
export function setVolume(v) { audio.volume = v; if (master) master.gain.value = v; }

export function setListener(cam) {
  if (!ctx) return;
  const l = ctx.listener, p = cam.position;
  const f = cam.getWorldDirection(_v);
  if (l.positionX) {
    l.positionX.value = p.x; l.positionY.value = p.y; l.positionZ.value = p.z;
    l.forwardX.value = f.x; l.forwardY.value = f.y; l.forwardZ.value = f.z;
    l.upX.value = 0; l.upY.value = 1; l.upZ.value = 0;
  } else { l.setPosition(p.x, p.y, p.z); l.setOrientation(f.x, f.y, f.z, 0, 1, 0); }
}
const _v = new THREE.Vector3();

function out(pos) {
  if (!pos) return master;
  const p = ctx.createPanner();
  p.panningModel = 'HRTF'; p.distanceModel = 'inverse'; p.refDistance = 4; p.maxDistance = 200; p.rolloffFactor = 1.1;
  if (p.positionX) { p.positionX.value = pos.x; p.positionY.value = pos.y; p.positionZ.value = pos.z; } else p.setPosition(pos.x, pos.y, pos.z);
  p.connect(master);
  return p;
}

function noise(dest, t, dur, type, freq, q, gain, attack = 0.002, decayPow = 1) {
  const s = ctx.createBufferSource(); s.buffer = noiseBuf; s.playbackRate.value = 0.8 + Math.random() * 0.4;
  const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(gain, t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  s.connect(f).connect(g).connect(dest);
  s.start(t, Math.random()); s.stop(t + dur + 0.05);
}
function tone(dest, t, dur, type, f0, f1, gain) {
  const o = ctx.createOscillator(); o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + dur);
  const g = ctx.createGain(); g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(dest); o.start(t); o.stop(t + dur + 0.02);
}

const GUN_SFX = {
  pistol: { crack: 2400, body: 900, dur: 0.18, thump: 150, g: 0.9 },
  rifle: { crack: 2000, body: 700, dur: 0.22, thump: 110, g: 1.0 },
  smg: { crack: 2800, body: 1100, dur: 0.12, thump: 140, g: 0.7, suppressed: true },
  shotgun: { crack: 1200, body: 400, dur: 0.45, thump: 70, g: 1.3 },
  sniper: { crack: 1600, body: 500, dur: 0.7, thump: 60, g: 1.4 },
  lmg: { crack: 1800, body: 600, dur: 0.25, thump: 90, g: 1.05 },
};

export function playGun(w, pos = null, local = true) {
  if (!ctx) return;
  const s = GUN_SFX[w] || GUN_SFX.rifle, t = ctx.currentTime;
  const dest = out(pos);
  const g = s.g * (local ? 0.55 : 0.9);
  if (s.suppressed) {
    noise(dest, t, s.dur, 'bandpass', s.body, 1.2, g * 0.6);
    noise(dest, t, 0.05, 'highpass', 3000, 0.7, g * 0.25);
  } else {
    noise(dest, t, 0.06, 'highpass', s.crack, 0.7, g * 0.9);
    noise(dest, t, s.dur, 'lowpass', s.body, 0.8, g, 0.003);
    noise(dest, t + 0.02, s.dur * 1.8, 'lowpass', 300, 0.5, g * 0.25, 0.02); // tail / echo
  }
  tone(dest, t, s.dur * 0.6, 'sine', s.thump * 1.6, s.thump * 0.5, g * 0.8);
  if (w === 'sniper' || w === 'shotgun') setTimeout(() => playClick(w === 'sniper' ? 'bolt' : 'pump', pos), w === 'sniper' ? 380 : 330);
}

export function playClick(kind = 'mag', pos = null) {
  if (!ctx) return;
  const t = ctx.currentTime, dest = out(pos);
  if (kind === 'empty') { tone(dest, t, 0.03, 'square', 1800, 1200, 0.06); return; }
  if (kind === 'pump') { noise(dest, t, 0.08, 'bandpass', 900, 2, 0.25); noise(dest, t + 0.12, 0.08, 'bandpass', 1300, 2, 0.3); return; }
  if (kind === 'bolt') { noise(dest, t, 0.06, 'bandpass', 2000, 3, 0.2); noise(dest, t + 0.18, 0.07, 'bandpass', 1500, 3, 0.25); return; }
  if (kind === 'magout') { noise(dest, t, 0.06, 'bandpass', 1400, 4, 0.25); return; }
  noise(dest, t, 0.05, 'bandpass', 2600, 5, 0.3); tone(dest, t, 0.04, 'square', 900, 600, 0.05);
}

export function playHitmarker(head = false, kill = false) {
  if (!ctx) return;
  const t = ctx.currentTime;
  if (kill) { tone(master, t, 0.12, 'triangle', 880, 860, 0.25); tone(master, t + 0.09, 0.25, 'triangle', 1320, 1300, 0.25); return; }
  if (head) { tone(master, t, 0.12, 'sine', 2200, 2100, 0.25); noise(master, t, 0.05, 'highpass', 5000, 1, 0.15); return; }
  tone(master, t, 0.05, 'square', 1500, 1200, 0.08); noise(master, t, 0.03, 'highpass', 4000, 1, 0.1);
}

export function playHurt() {
  if (!ctx) return;
  const t = ctx.currentTime;
  noise(master, t, 0.15, 'lowpass', 500, 1, 0.5);
  tone(master, t, 0.15, 'sine', 120, 60, 0.4);
}

export function playStep(pos = null, snow = false, vol = 0.12) {
  if (!ctx) return;
  const t = ctx.currentTime, dest = out(pos);
  noise(dest, t, snow ? 0.12 : 0.07, snow ? 'lowpass' : 'bandpass', snow ? 900 : 600 + Math.random() * 300, 1.5, vol);
}

export function playJumpLand() { if (ctx) noise(master, ctx.currentTime, 0.12, 'lowpass', 300, 1, 0.3); }

export function playUI(kind = 'select') {
  if (!ctx) return;
  const t = ctx.currentTime;
  if (kind === 'select') tone(master, t, 0.08, 'triangle', 660, 990, 0.12);
  else if (kind === 'spawn') { tone(master, t, 0.15, 'sawtooth', 220, 440, 0.08); tone(master, t + 0.1, 0.2, 'triangle', 440, 880, 0.1); }
  else if (kind === 'streak') { [523, 659, 784, 1046].forEach((f, i) => tone(master, t + i * 0.07, 0.18, 'triangle', f, f, 0.14)); }
  else if (kind === 'end') { [392, 523, 659, 784].forEach((f, i) => tone(master, t + i * 0.15, 0.5, 'triangle', f, f, 0.15)); }
  else if (kind === 'tick') tone(master, t, 0.05, 'square', 1000, 1000, 0.05);
}

export function startAmbient(theme) {
  if (!ctx) return;
  stopAmbient();
  const s = ctx.createBufferSource(); s.buffer = noiseBuf; s.loop = true;
  const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = theme === 'snow' ? 500 : 350;
  const g = ctx.createGain(); g.gain.value = theme === 'snow' ? 0.07 : 0.05;
  const lfo = ctx.createOscillator(); lfo.frequency.value = 0.08; const lg = ctx.createGain(); lg.gain.value = 0.03;
  lfo.connect(lg).connect(g.gain); lfo.start();
  s.connect(f).connect(g).connect(master); s.start();
  ambient = { s, lfo };
}
export function stopAmbient() { if (ambient) { ambient.s.stop(); ambient.lfo.stop(); ambient = null; } }
