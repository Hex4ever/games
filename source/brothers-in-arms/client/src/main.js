import * as THREE from 'three';
import { Octree } from 'three/addons/math/Octree.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { SMAAPass } from 'three/addons/postprocessing/SMAAPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { N8AOPass } from 'n8ao';

import { MAPS } from '../../shared/maps.js';
import { WEAPONS, PRIMARIES, RESPAWN_TIME, MAX_HP } from '../../shared/weapons.js';
import { hitPlayer, PLAYER } from '../../shared/geom.js';
import { loadAssets, assets, makeGun } from './assets.js';
import { buildWorld } from './world.js';
import { LocalPlayer } from './player.js';
import { WeaponSystem } from './weapons.js';
import { RemotePlayer } from './remote.js';
import { Effects, surfaceAt } from './effects.js';
import { hud, buildLoadout, markLoadout, esc } from './hud.js';
import * as sfx from './audio.js';
import { connectGame } from './net.js';

const $ = (id) => document.getElementById(id);

// ---------------------------------------------------------------- settings
const QUALITY = {
  low: { pixelRatio: 0.85, shadows: false, shadowSize: 1024, bloom: false, particles: false, lampLights: 0, smaa: false },
  medium: { pixelRatio: 1.25, shadows: true, shadowSize: 2048, bloom: true, particles: true, lampLights: 2, smaa: true, ao: 'Performance' },
  high: { pixelRatio: 2, shadows: true, shadowSize: 4096, bloom: true, particles: true, lampLights: 6, smaa: true, ao: 'Medium' },
};
const settings = Object.assign({ quality: 'medium', sens: 1, fov: 90, vol: 0.7, name: '', room: '', team: 'auto', bots: 4, primary: 'rifle' },
  JSON.parse(localStorage.getItem('bia-settings') || '{}'));
const saveSettings = () => localStorage.setItem('bia-settings', JSON.stringify(settings));
const params = new URLSearchParams(location.search);
if (params.get('room')) settings.room = params.get('room');
let quality = QUALITY[settings.quality];

// ---------------------------------------------------------------- renderer
const canvas = $('game');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: !quality.smaa && settings.quality !== 'low', powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, quality.pixelRatio));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.toneMapping = THREE.AgXToneMapping;
renderer.toneMappingExposure = 1;
renderer.outputColorSpace = THREE.SRGBColorSpace;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(settings.fov, innerWidth / innerHeight, 0.05, 2000);
camera.rotation.order = 'YXZ';
scene.add(camera);
const weapons = new WeaponSystem();
let effects;

// Sun shafts: smears what is bright around the sun outwards, so anything in front of it leaves a shadow in the haze
const SHAFTS = {
  uniforms: { tDiffuse: { value: null }, uSun: { value: new THREE.Vector2() }, uAmount: { value: 0 }, uTint: { value: new THREE.Color() }, uAspect: { value: 1.78 } },
  vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: `uniform sampler2D tDiffuse; uniform vec2 uSun; uniform float uAmount, uAspect; uniform vec3 uTint; varying vec2 vUv;
    void main() {
      vec4 c = texture2D(tDiffuse, vUv); gl_FragColor = c; if (uAmount < 0.01) return;
      vec2 d = (uSun - vUv) / 28.0; float len = length(d * vec2(uAspect, 1.0)) * 28.0; vec2 p = vUv + d * fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453); float sum = 0.0, w = 1.0;
      for (int i = 0; i < 28; i++) { vec2 q = clamp(p, 0.0, 1.0), e = (q - uSun) * vec2(uAspect, 1.0); float l = dot(texture2D(tDiffuse, q).rgb, vec3(0.333)); sum += smoothstep(0.7, 2.2, l) * exp(-dot(e, e) * 5.0) * w; w *= 0.965; p += d; }
      gl_FragColor.rgb += uTint * (sum / 17.0) * uAmount * exp(-len * 0.9);
    }`,
};

// Final look, after a film print: crushed but readable blacks, cool shade under warm light, muted colour, a vignette and fine grain
const GRADE = {
  uniforms: { tDiffuse: { value: null }, uTime: { value: 0 }, uHurt: { value: 0 }, uWarm: { value: 1 }, uAds: { value: 0 }, uScope: { value: 0 }, uLens: { value: new THREE.Vector3(0.5, 0.5, 0.43) }, uAspect: { value: 1.78 } },
  vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: `uniform sampler2D tDiffuse; uniform float uTime, uHurt, uWarm, uAds, uScope, uAspect; uniform vec3 uLens; varying vec2 vUv;
    vec3 soft(vec2 uv, float r) { vec3 s = vec3(0.0); for (int i = 0; i < 16; i++) { float a = float(i) * 2.39996, k = sqrt((float(i) + 0.5) / 16.0) * r; s += texture2D(tDiffuse, uv + vec2(cos(a) / uAspect, sin(a)) * k).rgb; } return s / 16.0; }
    void main() {
      vec2 q = vUv - 0.5; float r = dot(q, q); vec2 split = q * r * 0.006; // a lens that is not quite perfect towards the corners
      vec3 c = vec3(texture2D(tDiffuse, vUv + split).r, texture2D(tDiffuse, vUv).g, texture2D(tDiffuse, vUv - split).b); 
      float aim = uAds * (1.0 - uScope) * smoothstep(0.24, 0.62, length(q * vec2(uAspect * 0.8, 1.0))); // eyes on the sight: the edges go out of focus
      if (aim > 0.01) c = soft(vUv, 0.0075 * aim) * (1.0 - 0.12 * aim);
      if (uScope > 0.01) { // through the scope: a clear, slightly bulging lens; the world around it is a dark blur
        vec2 e = vUv - uLens.xy; float d = length(e * vec2(uAspect, 1.0)) / uLens.z; vec3 g;
        if (d < 1.0) { vec2 u = vUv - e * 0.07 * d * d * d, f = e * 0.004 * d * d; g = vec3(texture2D(tDiffuse, u - f).r, texture2D(tDiffuse, u).g, texture2D(tDiffuse, u + f).b); g = (g - 0.07) * 1.16; g = mix(g, g * vec3(0.94, 1.02, 1.0), 0.6); }
        else g = soft(vUv, 0.03) * 0.3;
        c = mix(c, max(g, 0.0), uScope);
      }
      float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
      c = mix(c, c * c * (3.0 - 2.0 * c), 0.62); c = max(c - 0.012, 0.0) * 1.012;
      c += mix(vec3(-0.006, 0.003, 0.012), vec3(0.03, 0.008, -0.03) * uWarm, smoothstep(0.12, 0.7, l));
      c = mix(vec3(dot(c, vec3(0.3, 0.59, 0.11))), c, 0.93);
      c = mix(c, vec3(l), 0.6 * uHurt);
      c *= 1.0 - smoothstep(0.08, 0.62, r) * 0.55 * (1.0 - uScope); c = mix(c, vec3(0.35, 0.0, 0.0), uHurt * smoothstep(0.08, 0.5, r) * 0.7);
      c += (fract(sin(dot(gl_FragCoord.xy + fract(uTime) * 61.7, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) * 0.02;
      gl_FragColor = vec4(c, 1.0);
    }`,
};
let composer = null;
function setupComposer() {
  if (!quality.bloom) { composer = null; return; }
  composer = new EffectComposer(renderer);
  if (quality.ao) { // draws the scene itself, then darkens creases and contacts
    const ao = new N8AOPass(scene, camera, innerWidth, innerHeight);
    ao.setQualityMode(quality.ao); Object.assign(ao.configuration, { aoRadius: 1.6, distanceFalloff: 0.8, intensity: 3.2, halfRes: quality.ao === 'Performance', gammaCorrection: false, transparencyAware: false });
    ao.configuration.color.set(0x0a0604); composer.addPass(ao);
  } else composer.addPass(new RenderPass(scene, camera));
  const vm = new RenderPass(weapons.scene, weapons.camera); vm.clear = false; vm.clearDepth = true;
  composer.addPass(vm); G.vmPass = vm;
  const bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.42, 0.45, 5.0);
  // one overflowing pixel would otherwise tint the whole glow
  bloom.materialHighPassFilter.fragmentShader = bloom.materialHighPassFilter.fragmentShader.replace('texture2D( tDiffuse, vUv )', 'min(texture2D( tDiffuse, vUv ), vec4(120.0))');
  composer.addPass(bloom);
  composer.addPass(G.shafts = new ShaderPass(SHAFTS));
  composer.addPass(new OutputPass());
  composer.addPass(G.grade = new ShaderPass(GRADE));
  if (quality.smaa) composer.addPass(new SMAAPass());
}

function onResize() {
  renderer.setSize(innerWidth, innerHeight);
  camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
  weapons.resize(innerWidth / innerHeight);
  if (composer) composer.setSize(innerWidth, innerHeight);
}
addEventListener('resize', onResize);

// ---------------------------------------------------------------- state
const G = {
  state: 'loading', // loading | menu | game
  ws: null, myId: 0, myTeam: 'red', room: 'public',
  mapId: null, map: null, world: null, octree: null,
  remotes: new Map(), roster: [], score: { red: 0, blue: 0 }, botFill: 4,
  alive: false, hp: MAX_HP, diedAt: 0, killer: null,
  phase: 'playing', remaining: 600000, remainingAt: performance.now(),
  primary: settings.primary, spawnedAt: 0,
  lastSend: 0, lastPing: 0, ping: 0, serverOffset: 0,
  enemyPings: new Map(), // id -> time last fired (for minimap)
  locked: false, mouseDX: 0, mouseDY: 0, triggerDown: false, chatOpen: false, tab: false,
  streak: 0, menuT: 0,
};
const player = new LocalPlayer(camera);

// ---------------------------------------------------------------- boot
(async function boot() {
  await loadAssets(p => { $('loadbar').style.width = Math.round(p * 90) + '%'; });
  effects = new Effects(scene);
  weapons.onEject = (id) => { // empty case: out of the breech, onto the floor, with a tinkle
    const e = weapons.ejection(camera), snow = G.map.theme === 'snow', big = id === 'sniper' || id === 'shotgun';
    effects.shell(e.pos, e.dir.multiplyScalar(1.6 + Math.random() * 1.1).add(player.vel), player.feet.y, { long: big ? 0.07 : id === 'pistol' ? 0.022 : 0.042, red: id === 'shotgun' }, (p) => sfx.playBrass(0, snow && groundAt(p) === 'snow'));
  };
  setupComposer();
  G.gunImages = renderGunThumbnails();
  loadMap('avenue');
  $('loadbar').style.width = '100%';
  setTimeout(() => { $('loading').classList.add('hidden'); showMenu(); }, 300);
  requestAnimationFrame(loop);
})();

function renderGunThumbnails() {
  const r = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
  r.setSize(320, 140); r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 1.1; r.outputColorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Scene();
  const pm = new THREE.PMREMGenerator(r); s.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture;
  s.add(new THREE.HemisphereLight(0xffffff, 0x333333, 1.2));
  const d = new THREE.DirectionalLight(0xffffff, 3); d.position.set(1, 2, 2); s.add(d);
  const cam = new THREE.PerspectiveCamera(30, 320 / 140, 0.01, 20);
  const out = {};
  for (const id of [...PRIMARIES, 'pistol']) {
    const g = makeGun(id);
    const box = new THREE.Box3().setFromObject(g);
    const c = box.getCenter(new THREE.Vector3()), size = box.getSize(new THREE.Vector3());
    g.position.sub(c);
    const holder = new THREE.Group(); holder.add(g); holder.rotation.y = Math.PI / 2; holder.rotation.z = 0.08;
    s.add(holder);
    const len = Math.max(size.z, size.y * 2);
    cam.position.set(0, 0.0, len * 1.05); cam.lookAt(0, 0, 0);
    r.render(s, cam);
    out[id] = r.domElement.toDataURL();
    s.remove(holder);
  }
  s.environment.dispose(); pm.dispose(); r.dispose();
  return out;
}

function loadMap(id) {
  if (G.mapId === id && G.world) return;
  if (G.world) { scene.remove(G.world.group); G.world.dispose(); }
  effects && effects.clear();
  G.mapId = id; G.map = MAPS[id]; effects && effects.setTheme(G.map.theme);
  G.world = buildWorld(G.map, renderer, quality);
  scene.add(G.world.group);
  scene.fog = G.world.fog;
  scene.environment = weapons.scene.environment = G.world.envMap; scene.environmentIntensity = G.world.envIntensity;
  renderer.toneMappingExposure = G.world.exposure;
  G.octree = new Octree().fromGraphNode(G.world.collider);
  G.minimap = buildMinimapBase(G.map);
  hud.setMap(G.map.name);
  if (G.state === 'game') sfx.startAmbient(G.map.theme);
}

// ---------------------------------------------------------------- menu
function showMenu() {
  G.state = 'menu';
  $('menu').classList.remove('hidden');
  hud.show(false);
  $('name').value = settings.name || '';
  $('room').value = settings.room || '';
  setSeg('teamSeg', settings.team); setSeg('botSeg', String(settings.bots)); setSeg('mapSeg', settings.map || 'avenue');
}
function setSeg(id, v) { document.querySelectorAll(`#${id} button`).forEach(b => b.classList.toggle('active', b.dataset.v === v)); }
function segHandler(id, fn) { document.querySelectorAll(`#${id} button`).forEach(b => b.addEventListener('click', () => { setSeg(id, b.dataset.v); fn(b.dataset.v); sfx.playUI('select'); })); }
segHandler('teamSeg', v => { settings.team = v; });
segHandler('botSeg', v => { settings.bots = +v; });
segHandler('mapSeg', v => { settings.map = v; });
segHandler('qualSeg', v => {
  settings.quality = v; saveSettings();
  quality = QUALITY[v];
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, quality.pixelRatio));
  setupComposer(); onResize();
});
segHandler('switchSeg', v => { send({ t: 'team', team: v }); closePause(); });
segHandler('botSeg2', v => { send({ t: 'bots', n: +v }); });
$('play').addEventListener('click', () => {
  sfx.initAudio();
  settings.name = $('name').value.trim() || ('Soldier' + ((Math.random() * 900 + 100) | 0));
  settings.room = $('room').value.trim();
  saveSettings();
  connect();
});
$('name').addEventListener('keydown', e => { if (e.key === 'Enter') $('play').click(); });
const openModal = (id) => { $(id).classList.remove('hidden'); };
$('settingsBtn').onclick = () => { openSettings(); };
$('controlsBtn').onclick = () => openModal('controls');
$('pSettings').onclick = () => openSettings();
$('pControls').onclick = () => openModal('controls');
$('controlsClose').onclick = () => $('controls').classList.add('hidden');
$('settingsClose').onclick = () => { $('settings').classList.add('hidden'); saveSettings(); };
function openSettings() {
  setSeg('qualSeg', settings.quality);
  $('sens').value = settings.sens; $('fov').value = settings.fov; $('vol').value = settings.vol;
  const upd = () => { $('sensV').textContent = (+settings.sens).toFixed(2); $('fovV').textContent = settings.fov; $('volV').textContent = Math.round(settings.vol * 100) + '%'; };
  $('sens').oninput = e => { settings.sens = +e.target.value; upd(); };
  $('fov').oninput = e => { settings.fov = +e.target.value; upd(); };
  $('vol').oninput = e => { settings.vol = +e.target.value; sfx.setVolume(settings.vol); upd(); };
  upd(); openModal('settings');
}
$('resumeBtn').onclick = () => { closePause(); lockPointer(); };
$('leaveBtn').onclick = () => { location.href = location.pathname; };
function openPause() {
  if (G.state !== 'game') return;
  $('roomInfo').innerHTML = `Room: <b>${esc(G.room)}</b> · invite friends with <b>${esc(location.origin + location.pathname + '?room=' + G.room)}</b>`;
  setSeg('switchSeg', G.myTeam); setSeg('botSeg2', String(G.botFill));
  $('pause').classList.remove('hidden');
}
function closePause() { $('pause').classList.add('hidden'); }

// ---------------------------------------------------------------- networking
async function connect() {
  $('play').textContent = 'CONNECTING...';
  $('play').disabled = true;
  try {
    G.net = await connectGame({
      room: settings.room || 'public',
      join: { t: 'join', name: settings.name, team: settings.team, room: settings.room || 'public', bots: settings.bots, map: settings.map },
      onMessage,
      onStatus: (s) => { if (s && G.state === 'game') hud.center(s.toUpperCase(), 3000, '#ffcf4a'); },
      onClosed: (why) => {
        if (G.state === 'game') { hud.center((why || 'DISCONNECTED').toUpperCase(), 600000, '#ff6b5e'); setTimeout(() => location.reload(), 4000); }
      },
      getSeed: () => ({ map: G.mapId, phase: G.phase, remaining: G.remaining - (performance.now() - G.remainingAt), score: G.score,
        stats: Object.fromEntries(G.roster.filter(p => !p.bot).map(p => [p.name, { kills: p.kills, deaths: p.deaths }])) }),
    });
  } catch (e) {
    $('play').textContent = 'DEPLOY'; $('play').disabled = false;
    alert('Could not connect to other players. Check your internet connection and try again.');
  }
}
function send(m) { if (G.net) G.net.send(m); }

function onMessage(m) {
  switch (m.t) {
    case 'welcome':
      for (const r of G.remotes.values()) r.dispose();
      G.remotes.clear(); G.alive = false;
      $('loadout').classList.add('hidden');
      G.myId = m.id; G.myTeam = m.team; G.room = m.room; G.score = m.score; G.phase = m.phase;
      setRemaining(m.remaining);
      history.replaceState(null, '', '?room=' + encodeURIComponent(m.room));
      loadMap(m.map);
      if (G.state === 'game') { if (G.phase === 'playing') showLoadout(true); } else enterGame();
      break;
    case 'roster': onRoster(m); break;
    case 'snap': onSnap(m); break;
    case 'spawned': onSpawned(m); break;
    case 'fire': onRemoteFire(m); break;
    case 'hit': onHit(m); break;
    case 'kill': onKill(m); break;
    case 'match': onMatch(m); break;
    case 'leave': { const r = G.remotes.get(m.id); if (r) { r.dispose(); G.remotes.delete(m.id); } break; }
    case 'chat': {
      const p = G.roster.find(q => q.id === m.id);
      hud.chat(p ? p.name : null, p ? p.team : null, m.msg);
      break;
    }
    case 'pong': G.ping = Math.round(performance.now() - m.ts); break;
  }
}

function setRemaining(ms) { G.remaining = ms; G.remainingAt = performance.now(); }

function enterGame() {
  G.state = 'game';
  $('menu').classList.add('hidden');
  hud.show(true);
  hud.setScore(G.score);
  sfx.setVolume(settings.vol);
  sfx.startAmbient(G.map.theme);
  camera.fov = settings.fov; camera.updateProjectionMatrix();
  if (G.phase === 'playing') showLoadout(true);
  hud.chat(null, null, `Welcome to room "${G.room}". Press ESC for invite link & options.`);
}

function onRoster(m) {
  G.roster = m.players; G.score = m.score; G.botFill = m.botFill;
  hud.setScore(G.score);
  const me = m.players.find(p => p.id === G.myId);
  if (me && me.team !== G.myTeam) { G.myTeam = me.team; for (const r of G.remotes.values()) r.setTeam(r.team, G.myTeam); }
  for (const p of m.players) {
    if (p.id === G.myId) continue;
    let r = G.remotes.get(p.id);
    if (!r) { r = new RemotePlayer(scene, p, G.myTeam); G.remotes.set(p.id, r); }
    else r.setTeam(p.team, G.myTeam);
  }
  for (const [id, r] of G.remotes) if (!m.players.find(p => p.id === id)) { r.dispose(); G.remotes.delete(id); }
  if (G.tab) hud.scoreboard(true, G.roster, G.myId, G.score);
}

function onSnap(m) {
  const now = performance.now();
  setRemaining(m.rem);
  for (const [id, x, y, z, yaw, pitch, w, c, alive, hp] of m.pl) {
    if (id === G.myId) {
      G.hp = hp;
      if (G.alive && !alive && G.phase === 'playing') { /* death handled by kill msg */ }
      continue;
    }
    const r = G.remotes.get(id);
    if (!r) continue;
    if (alive && !r.alive) r.snapTo(x, y, z, yaw);
    r.alive = !!alive; r.hp = hp;
    r.root.visible = alive || r.deathT < 1 || (now - (r.diedAt || 0) < 4000);
    if (!alive && !r.diedAt) r.diedAt = now;
    if (alive) r.diedAt = 0;
    r.crouch = THREE.MathUtils.lerp(r.crouch, c ? 1 : 0, 0.5);
    r.push(now, x, y, z, yaw, pitch);
    r.setWeapon(w);
  }
}

function onSpawned(m) {
  if (m.id === G.myId) {
    G.alive = true; G.hp = MAX_HP; G.spawnedAt = performance.now(); G.primary = m.primary;
    player.teleport(m.p[0], m.p[1], m.p[2], m.yaw);
    weapons.setLoadout(m.primary, G.myTeam);
    $('loadout').classList.add('hidden');
    hud.setHealth(MAX_HP);
    sfx.playUI('spawn');
    lockPointer();
  } else {
    const r = G.remotes.get(m.id);
    if (r) { r.alive = true; r.snapTo(m.p[0], m.p[1], m.p[2], m.yaw); r.root.visible = true; r.setWeapon(m.primary); r.diedAt = 0; }
  }
}

// what is underfoot, for steps and falling brass
function groundAt(p) {
  const m = G.map, snow = m.theme === 'snow', inside = m.buildings.some(b => Math.abs(p.x - b.x) < b.w / 2 && Math.abs(p.z - b.z) < b.d / 2);
  if (p.y > 0.12 && m.ramps.some(r => Math.hypot(p.x - r.x, p.z - r.z) < r.len + 1.5)) return 'boards';
  if (inside || p.y > 0.3 || m.paving.some(([k, x, z, w, d]) => k !== 'gravel' && Math.abs(p.x - x) < w / 2 - 1 && Math.abs(p.z - z) < d / 2 - 1)) return 'stone';
  return snow ? 'snow' : m.theme === 'city' ? 'stone' : 'sand';
}
const IMPACT_SOUND = { snow: 'soft' };
function strike(h) { const s = surfaceAt(G.map, h.point); effects.impact(h.point, h.normal, s); sfx.playImpact(IMPACT_SOUND[s] || s, h.point); }

const _ray = new THREE.Ray();
function worldRay(o, d, max = 500) {
  _ray.origin.copy(o); _ray.direction.copy(d);
  const hit = G.octree.rayIntersect(_ray);
  if (hit && hit.distance < max) {
    const n = new THREE.Vector3(); hit.triangle.getNormal(n);
    if (n.dot(d) > 0) n.negate();
    return { distance: hit.distance, point: hit.position, normal: n };
  }
  return null;
}

function onRemoteFire(m) {
  const r = G.remotes.get(m.id);
  if (!r || !G.octree) return;
  const o = new THREE.Vector3(...m.o), d = new THREE.Vector3(...m.d).normalize();
  const muzzle = r.muzzle();
  r.recoil = 1;
  sfx.playGun(m.w, muzzle, false);
  effects.muzzleFlash(muzzle, d, { power: m.w === 'shotgun' || m.w === 'sniper' ? 1.5 : 1, quiet: m.w === 'smg' });
  if (r.team !== G.myTeam && G.alive) { // rounds that pass close by crack
    const rel = camera.position.clone().sub(o), along = rel.dot(d);
    if (along > 3) { const near = o.clone().addScaledVector(d, along), miss = near.distanceTo(camera.position); if (miss < 3.5 && !(m.e && m.e < along)) sfx.playWhizz(near, 1 - miss / 4.5); }
  }
  if (r.team !== G.myTeam && m.w !== 'smg') G.enemyPings.set(m.id, performance.now());
  const pellets = m.w === 'shotgun' ? 5 : 1;
  for (let i = 0; i < pellets; i++) {
    const dd = d.clone();
    if (pellets > 1) dd.add(new THREE.Vector3((Math.random() - 0.5) * 0.1, (Math.random() - 0.5) * 0.1, (Math.random() - 0.5) * 0.1)).normalize();
    let end;
    if (m.e) end = o.clone().addScaledVector(dd, m.e);
    else {
      const h = worldRay(o, dd, WEAPONS[m.w].range);
      if (h) { end = h.point; if (i < 2) strike(h); }
      else end = o.clone().addScaledVector(dd, 120);
    }
    effects.tracer(muzzle, end, pellets > 1);
  }
}

function onHit(m) {
  if (m.by === G.myId) {
    // confirmed hit on someone else
    const t = G.remotes.get(m.target);
    if (t) effects.blood(t.pos.clone().add(new THREE.Vector3(0, (m.head ? 1.65 : 1.2) - t.crouch * 0.4, 0)), camera.getWorldDirection(new THREE.Vector3()), m.head);
    if (m.hp > 0) { hud.hitmarker(m.head, false); sfx.playHitmarker(m.head, false); }
  }
  if (m.target === G.myId) {
    G.hp = m.hp; hud.setHealth(G.hp);
    sfx.playHurt();
    player.recoilPitch += 0.01; player.recoilYaw += (Math.random() - 0.5) * 0.02;
    if (m.from) {
      const dx = m.from[0] - player.feet.x, dz = m.from[2] - player.feet.z;
      const ang = Math.atan2(-dx, -dz) - player.yaw;
      hud.damageDir(-ang);
    }
  }
}

const STREAKS = { 2: 'DOUBLE KILL', 3: 'TRIPLE KILL', 4: 'MULTI KILL', 5: 'RAMPAGE', 7: 'UNSTOPPABLE', 10: 'GODLIKE', 15: 'LEGENDARY' };
function onKill(m) {
  G.score = m.score; hud.setScore(G.score);
  const killer = G.roster.find(p => p.id === m.killer), victim = G.roster.find(p => p.id === m.victim);
  if (victim) hud.killfeed(killer, victim, m.w, m.head, m.killer === G.myId || m.victim === G.myId);
  if (m.killer === G.myId && m.victim !== G.myId) {
    hud.hitmarker(m.head, true); sfx.playHitmarker(false, true);
    hud.down(victim ? victim.name : '', m.head);
    if (STREAKS[m.streak]) { hud.streak(STREAKS[m.streak]); sfx.playUI('streak'); }
  }
  const vr = G.remotes.get(m.victim);
  if (vr) {
    vr.alive = false; vr.diedAt = performance.now();
    effects.blood(vr.pos.clone().add(new THREE.Vector3(0, 1.2, 0)), null, true);
  }
  if (m.victim === G.myId) {
    G.alive = false; G.diedAt = performance.now(); G.killer = killer && m.killer !== G.myId ? killer : null;
    G.killerWeapon = m.w;
    weapons.adsWant = false; hud.scope(null);
    document.exitPointerLock?.();
    $('vignette').style.opacity = 0;
    showLoadout(false);
  }
}

function onMatch(m) {
  G.phase = m.phase; G.score = m.score; hud.setScore(G.score);
  setRemaining(m.remaining);
  if (m.phase === 'ended') {
    G.alive = false;
    document.exitPointerLock?.();
    $('loadout').classList.add('hidden');
    const win = m.winner;
    const myWin = win === G.myTeam;
    const es = $('endscreen');
    es.innerHTML = `<div class="result ${win === 'draw' ? '' : win}">${win === 'draw' ? 'DRAW' : win.toUpperCase() + ' TEAM WINS'}</div>
      <div class="final"><span class="red">${m.score.red}</span> — <span class="blue">${m.score.blue}</span></div>
      <div style="font-size:24px;font-weight:700;margin-bottom:10px">${win === 'draw' ? 'Evenly matched.' : myWin ? 'VICTORY — well fought, soldier!' : 'DEFEAT — regroup and come back stronger.'}</div>
      ${m.mvp ? `<div class="mvp">★ MVP: ${esc(m.mvp.name)} (${m.mvp.kills} kills)</div>` : ''}
      <div id="endsb"></div><div class="next" id="nextIn"></div>`;
    es.classList.remove('hidden');
    $('endsb').innerHTML = hud.scoreboardHTML(G.roster, G.myId, G.score);
    $('vignette').style.opacity = 0;
    sfx.playUI('end');
  } else {
    $('endscreen').classList.add('hidden');
    hud.scoreboard(false);
    const changed = m.map !== G.mapId;
    loadMap(m.map);
    G.alive = false;
    for (const r of G.remotes.values()) { r.alive = false; r.root.visible = false; }
    if (G.state === 'game') { showLoadout(true); hud.center(`${G.map.name.toUpperCase()} — FIGHT!`, 2500, '#ffcf4a'); }
  }
}

// ---------------------------------------------------------------- loadout / death
function showLoadout(fresh) {
  const el = $('loadout');
  el.classList.remove('hidden');
  buildLoadout(G.gunImages, G.primary, selectPrimary);
  const di = $('deathInfo');
  if (fresh) di.innerHTML = `<span class="${G.myTeam}">You are on ${G.myTeam.toUpperCase()} TEAM</span> · Most kills in 10 minutes wins`;
  else if (G.killer) di.innerHTML = `Eliminated by <span class="killer ${G.killer.team}">${esc(G.killer.name)}</span> · ${(WEAPONS[G.killerWeapon]?.name || '')}`;
  else di.innerHTML = 'You died';
  if (fresh) G.diedAt = performance.now() - RESPAWN_TIME * 1000;
}
function selectPrimary(id) { G.primary = id; settings.primary = id; saveSettings(); markLoadout(id); sfx.playUI('select'); }
$('deployBtn').addEventListener('click', () => tryDeploy());
function tryDeploy() {
  if (G.alive || G.phase !== 'playing') return;
  if (performance.now() - G.diedAt < RESPAWN_TIME * 1000) return;
  sfx.initAudio();
  send({ t: 'spawn', primary: G.primary });
  lockPointer();
}

// ---------------------------------------------------------------- input
function lockPointer() { if (!G.chatOpen) canvas.requestPointerLock?.()?.catch?.(() => {}); }
document.addEventListener('pointerlockchange', () => {
  G.locked = document.pointerLockElement === canvas;
  if (!G.locked) { G.triggerDown = false; weapons.adsWant = false; }
  const showResume = !G.locked && G.state === 'game' && G.alive && !G.chatOpen && G.phase === 'playing';
  if (showResume) openPause(); else closePause();
});
canvas.addEventListener('click', () => { if (G.state === 'game' && G.alive) lockPointer(); });
document.addEventListener('mousemove', (e) => {
  if (!G.locked) return;
  G.mouseDX += e.movementX; G.mouseDY += e.movementY;
});
document.addEventListener('mousedown', (e) => {
  if (!G.locked) return;
  if (e.button === 0) G.triggerDown = true;
  if (e.button === 2) weapons.adsWant = true;
});
document.addEventListener('mouseup', (e) => {
  if (e.button === 0) G.triggerDown = false;
  if (e.button === 2) weapons.adsWant = false;
});
document.addEventListener('contextmenu', e => e.preventDefault());
document.addEventListener('wheel', (e) => { if (G.locked && G.alive) switchWeapon(); });
function switchWeapon(to) {
  const target = to || (weapons.current === 'pistol' ? G.primary : 'pistol');
  if (target !== weapons.current) weapons.equip(target);
}

addEventListener('keydown', (e) => {
  if (G.chatOpen) {
    if (e.key === 'Enter') {
      const v = $('chatinput').value.trim();
      if (v) send({ t: 'chat', msg: v });
      closeChat();
    } else if (e.key === 'Escape') closeChat();
    return;
  }
  if (G.state !== 'game') return;
  if (!$('loadout').classList.contains('hidden')) {
    const n = parseInt(e.key);
    if (n >= 1 && n <= PRIMARIES.length) selectPrimary(PRIMARIES[n - 1]);
    if (e.code === 'Space' || e.key === 'Enter') { e.preventDefault(); tryDeploy(); }
    return;
  }
  if (e.code === 'Tab') { e.preventDefault(); G.tab = true; hud.scoreboard(true, G.roster, G.myId, G.score); return; }
  if ((e.key === 't' || e.key === 'T' || e.key === 'Enter') && G.locked) { e.preventDefault(); openChat(); return; }
  player.keys[e.code] = true;
  if (!G.alive) return;
  if (e.code === 'KeyR') weapons.startReload();
  if (e.code === 'Digit1') switchWeapon(G.primary);
  if (e.code === 'Digit2') switchWeapon('pistol');
  if (e.code === 'KeyQ') switchWeapon();
  if (['Space', 'Tab'].includes(e.code)) e.preventDefault();
});
addEventListener('keyup', (e) => {
  player.keys[e.code] = false;
  if (e.code === 'Tab') { G.tab = false; if (G.phase === 'playing') hud.scoreboard(false); }
});
addEventListener('blur', () => { player.keys = {}; G.triggerDown = false; });
function openChat() {
  G.chatOpen = true; $('chat').classList.add('open');
  const i = $('chatinput'); i.classList.remove('hidden'); i.value = ''; setTimeout(() => i.focus(), 0);
  player.keys = {};
}
function closeChat() {
  G.chatOpen = false; $('chat').classList.remove('open');
  const i = $('chatinput'); i.classList.add('hidden'); i.blur();
  if (G.alive) lockPointer();
}

// ---------------------------------------------------------------- shooting
function shoot() {
  const wd = weapons.def;
  const hs = Math.hypot(player.vel.x, player.vel.z);
  const scoped = wd.scope && weapons.ads > 0.85;
  let spread = wd.scope ? (scoped ? wd.spread : wd.hipSpread) : THREE.MathUtils.lerp(wd.spread * 2.2, wd.spread * 0.6, weapons.ads);
  spread += wd.moveSpread * Math.min(1, hs / 7) * (1 - weapons.ads * 0.5);
  if (!player.onFloor) spread += 0.05;
  if (player.crouch) spread *= 0.7;
  if (wd.pellets > 1) spread = wd.spread * (1 - weapons.ads * 0.3);

  const o = camera.getWorldPosition(new THREE.Vector3());
  const fwd = camera.getWorldDirection(new THREE.Vector3());
  const right = new THREE.Vector3().crossVectors(fwd, camera.up).normalize();
  const up = new THREE.Vector3().crossVectors(right, fwd).normalize();
  const muzzle = scoped ? o.clone().addScaledVector(fwd, 0.5).addScaledVector(up, -0.1) : weapons.muzzleWorld(camera);
  const hits = new Map();
  let firstEnd = null;
  for (let i = 0; i < wd.pellets; i++) {
    const a = Math.random() * Math.PI * 2, r = Math.sqrt(Math.random()) * spread;
    const d = fwd.clone().addScaledVector(right, Math.cos(a) * r).addScaledVector(up, Math.sin(a) * r).normalize();
    const wh = worldRay(o, d, wd.range);
    let best = wh ? wh.distance : wd.range, target = null, head = false;
    for (const rp of G.remotes.values()) {
      if (!rp.alive || rp.team === G.myTeam) continue;
      const h = hitPlayer([o.x, o.y, o.z], [d.x, d.y, d.z], [rp.pos.x, rp.pos.y, rp.pos.z], rp.crouch > 0.5);
      if (h && h.t < best) { best = h.t; target = rp; head = h.head; }
    }
    const end = o.clone().addScaledVector(d, best);
    if (target) {
      const k = target.id + (head ? 'h' : 'b');
      const e = hits.get(k) || { id: target.id, head, n: 0 };
      e.n++; hits.set(k, e);
    } else if (wh) strike(wh);
    if (i === 0) firstEnd = best;
    if (i < 4) effects.tracer(muzzle, end, wd.pellets > 1);
  }
  effects.muzzleFlash(muzzle, fwd, { first: true, quiet: wd.id === 'smg' });
  send({ t: 'fire', w: weapons.current, o: [o.x, o.y, o.z].map(v => +v.toFixed(2)), d: [fwd.x, fwd.y, fwd.z].map(v => +v.toFixed(3)),
    e: hits.size ? +firstEnd.toFixed(1) : undefined, hits: [...hits.values()] });
  // recoil
  const rec = wd.recoil * (player.crouch ? 0.7 : 1) * (1 - weapons.ads * (scoped ? 0.62 : 0.35));
  player.recoilPitch += rec * 0.6;
  player.pitch = Math.min(1.5, player.pitch + rec * 0.45);
  player.yaw += (Math.random() - 0.5) * rec * 0.5;
  G.spawnedAt = 0;
}

// What the eye does while aiming: the scope slides over it, trails the mouse, jolts with a shot and dips as the bolt is worked
const lens = { x: 0, y: 0, t: 0, range: '' };
function aimView(dt) {
  const w = weapons, k = w.def.scope ? THREE.MathUtils.smoothstep(w.ads, 0.7, 0.9) : 0, damp = THREE.MathUtils.damp, bolt = w.boltBack || 0;
  lens.x = damp(lens.x, THREE.MathUtils.clamp(-G.mouseDX * 0.0009, -0.05, 0.05) + Math.sin(w.bobT) * 0.012 * Math.min(1, Math.hypot(player.vel.x, player.vel.z) / 4), 9, dt);
  lens.y = damp(lens.y, THREE.MathUtils.clamp(G.mouseDY * 0.0009, -0.05, 0.05) + w.spring.z * 0.03 - bolt * 0.03, 12, dt);
  if (k > 0.5 && (lens.t -= dt) <= 0) { lens.t = 0.15; const h = worldRay(camera.position, camera.getWorldDirection(_look), 400); lens.range = h ? `${Math.round(h.distance)} M` : '---'; }
  hud.scope(k > 0.01 ? { k, x: lens.x, y: lens.y, roll: bolt * 0.035, size: 1 + (1 - k) * 0.35 + w.spring.z * 0.05, range: lens.range, zoom: w.def.zoom } : null);
  G.world.fog.density = G.world.fogDensity * (1 - 0.45 * k); // the scope cuts through haze
  if (!G.grade) return; const u = G.grade.uniforms; u.uAds.value = w.ads; u.uScope.value = k; u.uAspect.value = camera.aspect; u.uLens.value.set(0.5 + lens.x / camera.aspect, 0.5 + lens.y, 0.43 * (1 + (1 - k) * 0.35 + w.spring.z * 0.05));
}

// ---------------------------------------------------------------- minimap
function buildMinimapBase(map) {
  const S = 4; // px per metre
  const [HX, HZ] = map.half;
  const c = document.createElement('canvas'); c.width = (HX * 2 + 20) * S; c.height = (HZ * 2 + 20) * S;
  const x = c.getContext('2d');
  x.fillStyle = 'rgba(190,200,205,0.2)'; x.fillRect(10 * S, 10 * S, HX * 2 * S, HZ * 2 * S);
  for (const s of map.solids) {
    if (s.s[1] > 15) continue;
    x.fillStyle = s.m === 'invisible' ? 'rgba(8,12,16,0.5)' : 'rgba(8,12,16,0.82)';
    x.fillRect((s.p[0] - s.s[0] / 2 + HX + 10) * S, (s.p[2] - s.s[2] / 2 + HZ + 10) * S, s.s[0] * S, s.s[2] * S);
  }
  return { c, S, HX, HZ };
}
function drawMinimap() {
  const mm = $('minimap'), x = mm.getContext('2d'), W = mm.width;
  x.clearRect(0, 0, W, W);
  if (!G.minimap) return;
  const { c, S, HX, HZ } = G.minimap;
  const scale = 1.25; // minimap px per metre
  const f = player.feet;
  x.save();
  x.beginPath(); x.rect(0, 0, W, W); x.clip();
  x.translate(W / 2, W / 2);
  x.rotate(player.yaw);
  x.scale(scale / S, scale / S);
  x.drawImage(c, -(f.x + HX + 10) * S, -(f.z + HZ + 10) * S);
  x.restore();
  x.save(); x.translate(W / 2, W / 2); x.rotate(player.yaw);
  const now = performance.now();
  for (const r of G.remotes.values()) {
    if (!r.alive) continue;
    const mate = r.team === G.myTeam;
    if (!mate && !(now - (G.enemyPings.get(r.id) || 0) < 2000)) continue;
    const dx = (r.pos.x - f.x) * scale, dz = (r.pos.z - f.z) * scale;
    
    x.fillStyle = mate ? (G.myTeam === 'red' ? '#ff8a7a' : '#7ab0ff') : '#ff2a2a';
    x.beginPath(); x.arc(dx, dz, mate ? 4 : 5, 0, Math.PI * 2); x.fill();
    if (!mate) { x.strokeStyle = '#fff'; x.lineWidth = 1.5; x.stroke(); }
  }
  x.restore();
  // me
  x.fillStyle = '#ffcf4a';
  x.beginPath(); x.moveTo(W / 2, W / 2 - 8); x.lineTo(W / 2 - 6, W / 2 + 6); x.lineTo(W / 2, W / 2 + 3); x.lineTo(W / 2 + 6, W / 2 + 6); x.closePath(); x.fill();
  // north marker
  x.save(); x.translate(W / 2, W / 2); x.rotate(player.yaw);
  x.fillStyle = '#fff'; x.font = "600 14px 'Barlow Condensed', Arial"; x.textAlign = 'center'; x.fillText('N', 0, -W / 2 + 16);
  x.restore();
}

// Strip of bearings along the top. Mates show as ticks in the team colour, enemies who have just fired as red marks.
function drawCompass() {
  const c = $('compass'), x = c.getContext('2d'), W = c.width, H = c.height, span = Math.PI * 0.62, now = performance.now(), wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
  x.clearRect(0, 0, W, H); x.textAlign = 'center';
  const put = (bearing, fn) => { const d = wrap(bearing + player.yaw); if (Math.abs(d) < span / 2) { x.globalAlpha = Math.min(1, (1 - Math.abs(d) / (span / 2)) * 2.2); fn(W / 2 + d / span * W); } };
  for (let i = 0; i < 72; i++) put(i * Math.PI / 36, (px) => {
    const major = i % 9 === 0, mid = i % 3 === 0; x.fillStyle = '#fff'; x.globalAlpha *= major ? 1 : mid ? 0.6 : 0.3; x.fillRect(px - 1, 8, 2, major ? 14 : mid ? 10 : 6);
    if (major) { x.font = "600 26px 'Barlow Condensed', sans-serif"; x.fillText(['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][i / 9], px, 48); } else if (mid) { x.font = "500 18px 'Barlow Condensed', sans-serif"; x.fillText(i * 5, px, 44); }
  });
  for (const r of G.remotes.values()) {
    if (!r.alive) continue; const mate = r.team === G.myTeam; if (!mate && !(now - (G.enemyPings.get(r.id) || 0) < 2000)) continue;
    put(Math.atan2(r.pos.x - player.feet.x, -(r.pos.z - player.feet.z)), (px) => { x.fillStyle = mate ? (G.myTeam === 'red' ? '#ff8a7a' : '#7ab0ff') : '#ff3b30'; x.beginPath(); if (mate) x.arc(px, 4, 3.5, 0, 7); else { x.moveTo(px - 8, 0); x.lineTo(px + 8, 0); x.lineTo(px, 11); } x.fill(); });
  }
  x.globalAlpha = 1; x.fillStyle = '#ff7a4d'; x.fillRect(W / 2 - 1.5, 2, 3, 24);
}

// ---------------------------------------------------------------- loop
const clock = new THREE.Timer();
let elapsed = 0, hudT = 0;
function loop() {
  requestAnimationFrame(loop);
  clock.update(); const dt = Math.min(0.05, clock.getDelta());
  elapsed += dt;
  if (G.state === 'loading') return;

  if (G.state === 'menu') {
    G.menuT += dt * 0.05;
    camera.position.set(Math.cos(G.menuT) * 55, 18 + Math.sin(G.menuT * 2) * 3, Math.sin(G.menuT) * 40);
    camera.lookAt(0, 3, 0);
    effects.ambient(dt, G.map, camera, 1); effects.update(dt);
    G.world.update(elapsed, dt, camera);
    render();
    return;
  }

  const now = performance.now();
  // ---- local player
  if (G.alive) {
    const sensK = 0.0022 * settings.sens / THREE.MathUtils.lerp(1, weapons.def.zoom, weapons.ads);
    player.look(G.mouseDX, G.mouseDY, sensK);
    const canMove = !G.chatOpen;
    if (!canMove) player.keys = {};
    player.update(dt, G.octree, { ads: weapons.ads > 0.5 }, WEAPONS[weapons.current].speed);
    player.updateCamera(dt);
    if (player.stepped) { player.stepped = false; sfx.playStep(null, groundAt(player.feet), player.sprinting ? 0.14 : 0.09); }
    if (player.jumped) { player.jumped = false; }
    if (player.landed > 0.5 && !G._landPlayed) { sfx.playJumpLand(groundAt(player.feet)); G._landPlayed = true; } else if (player.landed < 0.1) G._landPlayed = false;
    if (weapons.tryFire(dt, G.triggerDown && G.locked, true)) shoot();
    weapons.update(dt, player, G.mouseDX, G.mouseDY, weapons.def.scope && weapons.ads > 0.78);
    // the gun in hand darkens in the shade like everything else
    if ((G.litT = (G.litT || 0) - dt) <= 0) { G.litT = 0.12; G.lit = worldRay(camera.position, G.world.sunDir, 160) ? 0.06 : 1; }
    weapons.setLight(G.world.sunDir, G.world.sunColor, G.world.sunI, camera, G.lit, dt);
    const roof = G.map.buildings.some(b => Math.abs(camera.position.x - b.x) < b.w / 2 && Math.abs(camera.position.z - b.z) < b.d / 2 && camera.position.y < b.h);
    weapons.scene.environmentIntensity = THREE.MathUtils.damp(weapons.scene.environmentIntensity, G.world.envIntensity * (roof ? 0.5 : 1), 6, dt);
    aimView(dt);
    // fov
    const targetFov = settings.fov / THREE.MathUtils.lerp(1, weapons.def.zoom, weapons.ads) + (player.sprinting ? 4 : 0) + (player.slideT > 0 ? 6 : 0);
    camera.fov = THREE.MathUtils.damp(camera.fov, targetFov, 16, dt);
    camera.updateProjectionMatrix();
    // network
    if (now - G.lastSend > 50) {
      G.lastSend = now;
      const f = player.feet;
      send({ t: 'state', p: [+f.x.toFixed(2), +f.y.toFixed(2), +f.z.toFixed(2)], yaw: +player.yaw.toFixed(3), pitch: +player.pitch.toFixed(3), w: weapons.current, c: player.crouch ? 1 : 0 });
    }
  } else {
    // death cam: drift up and look at killer
    const k = G.killer && G.remotes.get(G.killer.id);
    camera.position.y = THREE.MathUtils.damp(camera.position.y, player.feet.y + 4, 1.5, dt);
    if (k && k.alive && G.phase === 'playing') camera.lookAt(k.pos.x, k.pos.y + 1.4, k.pos.z);
    else if (G.phase !== 'playing') { G.menuT += dt * 0.05; camera.position.set(Math.cos(G.menuT) * 50, 20, Math.sin(G.menuT) * 38); camera.lookAt(0, 2, 0); }
    camera.fov = THREE.MathUtils.damp(camera.fov, settings.fov, 8, dt); camera.updateProjectionMatrix();
    hud.scope(null);
    // respawn timer UI
    const left = Math.max(0, RESPAWN_TIME - (now - G.diedAt) / 1000);
    $('respawnTimer').textContent = left > 0 ? `Respawn in ${left.toFixed(1)}s` : 'Ready!';
    $('deployBtn').disabled = left > 0;
    $('deployBtn').style.opacity = left > 0 ? 0.45 : 1;
  }
  G.mouseDX = 0; G.mouseDY = 0;

  // ---- remotes
  const renderTime = now - 110;
  for (const r of G.remotes.values()) {
    r.update(dt, renderTime, camera);
    if (r.alive && r.speed > 3.5) {
      const d = r.pos.distanceTo(camera.position);
      if (d < 28 && now - r.lastStep > 340) { r.lastStep = now; sfx.playStep(r.pos.clone(), groundAt(r.pos), 0.22); }
    }
  }
  effects.ambient(dt, G.map, camera, settings.quality === 'low' ? 0.4 : 1);
  effects.update(dt);
  G.world.update(elapsed, dt, camera);
  sfx.setListener(camera);

  // ---- HUD (throttled)
  hudT += dt;
  if (hudT > 0.05) {
    hudT = 0;
    hud.setTimer(G.remaining - (now - G.remainingAt)); if (G.alive) drawCompass();
    if (G.alive) {
      hud.setHealth(G.hp);
      hud.setAmmo(weapons.current, weapons.mag, weapons.def.mag, weapons.reloadT > 0);
      const wd = weapons.def, hs = Math.hypot(player.vel.x, player.vel.z);
      let spread = wd.scope ? wd.hipSpread : THREE.MathUtils.lerp(wd.spread * 2.2, wd.spread * 0.6, weapons.ads);
      spread += wd.moveSpread * Math.min(1, hs / 7); if (!player.onFloor) spread += 0.05; if (player.crouch) spread *= 0.7;
      if (wd.pellets > 1) spread = wd.spread;
      const gap = spread * (innerHeight / 2) / Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) + 4 + weapons.kick * 8;
      hud.crosshair(gap, weapons.ads > 0.6 || player.sprinting);
      hud.spawnProtection(G.spawnedAt && now - G.spawnedAt < 2000);
      drawMinimap();
    }
    if (G.phase === 'ended') {
      const ni = $('nextIn'); if (ni) ni.textContent = `Next map in ${Math.ceil(Math.max(0, G.remaining - (now - G.remainingAt)) / 1000)}s`;
    }
    if (now - G.lastPing > 2000) { G.lastPing = now; send({ t: 'ping', ts: now, rtt: G.ping }); }
  }
  render();
}

const _sun = new THREE.Vector3(), _look = new THREE.Vector3();
function render() {
  weapons.camera.aspect = camera.aspect;
  if (G.vmPass) G.vmPass.enabled = G.state === 'game' && G.alive;
  if (G.grade && !(G.state === 'game' && G.alive)) G.grade.uniforms.uAds.value = G.grade.uniforms.uScope.value = 0;
  if (composer && G.world) { // where the sun is on screen, and how squarely we face it
    const at = _sun.copy(G.world.sunDir).multiplyScalar(500).add(camera.position), facing = camera.getWorldDirection(_look).dot(G.world.sunDir), u = G.shafts.uniforms;
    at.project(camera); u.uSun.value.set(at.x * 0.5 + 0.5, at.y * 0.5 + 0.5); u.uAspect.value = camera.aspect; u.uTint.value.set(G.world.sunColor);
    u.uAmount.value = facing > 0.15 ? Math.min(1, (facing - 0.15) * 2.2) * G.world.shafts : 0; G.shafts.enabled = u.uAmount.value > 0.01;
  }
  if (composer) { G.grade.uniforms.uTime.value = performance.now() / 1000; G.grade.uniforms.uWarm.value = G.map?.theme === 'snow' ? 0.6 : 1; G.grade.uniforms.uHurt.value = G.state === 'game' && G.alive ? Math.max(0, 1 - G.hp / 45) * 0.8 : 0; composer.render(); }
  else {
    renderer.autoClear = true;
    renderer.render(scene, camera);
    if (G.state === 'game' && G.alive) {
      renderer.autoClear = false; renderer.clearDepth();
      renderer.render(weapons.scene, weapons.camera);
      renderer.autoClear = true;
    }
  }
}

// expose for debugging / automated tests
window.__bia = { RemotePlayer, render, strike, worldRay, effects: () => effects, G, player, weapons, aimView, camera, renderer, scene, loadMap, THREE };
