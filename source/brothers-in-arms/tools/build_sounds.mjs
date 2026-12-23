// Cuts the recordings in tools/art/sounds down to the small mono MP3s the game loads (needs ffmpeg).
// Every source is CC0; see client/public/credits.txt. Run with `npm run build:sounds`.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url)), SRC = path.join(HERE, 'art/sounds'), OUT = path.join(HERE, '../client/public/sounds');
fs.mkdirSync(OUT, { recursive: true });
const cut = (from, to, filter = 'anull', rate = '80k') =>
  execFileSync('ffmpeg', ['-y', '-v', 'error', '-i', path.join(SRC, from), '-ac', '1', '-ar', '44100', '-af', filter, '-b:a', rate, '-map_metadata', '-1', path.join(OUT, to + '.mp3')]);

// gunshots: a little more weight at the bottom and a clean fade
cut('m4_1.wav', 'rifle_1', 'bass=g=5:f=110,afade=t=out:st=0.5:d=0.3');
cut('m4_1.wav', 'rifle_2', 'asetrate=42800,aresample=44100,bass=g=5:f=110,afade=t=out:st=0.5:d=0.3');
cut('m4_1.wav', 'rifle_3', 'asetrate=45300,aresample=44100,bass=g=4:f=110,treble=g=-2:f=6000,afade=t=out:st=0.45:d=0.3');
for (const i of [1, 2, 3, 4]) {
  cut(`ak47_${i}.wav`, `lmg_${i}`, 'asetrate=40600,aresample=44100,bass=g=6:f=100');
  cut(`smg_${i}.wav`, `smg_${i}`, 'lowpass=f=2600,highpass=f=90,volume=0.8,afade=t=out:st=0.16:d=0.2'); // through a suppressor
}
cut('pistol_1.wav', 'pistol_1', 'bass=g=4:f=130,afade=t=out:st=0.6:d=0.5');
cut('shotgun_1.wav', 'shotgun_1', 'bass=g=6:f=90');
cut('sniper_1.wav', 'sniper_1', 'bass=g=5:f=80');
// handling
cut('mag_out_1.wav', 'mag_out'); cut('mag_in_1.wav', 'mag_in'); cut('bolt_1.wav', 'bolt'); cut('dry_fire_1.wav', 'dry');
cut('shotgun_pump_1.wav', 'pump_1'); cut('shotgun_pump_2.wav', 'pump_2'); for (const i of [1, 2, 3]) cut(`shotgun_shell_${i}.wav`, `load_${i}`);
// steps, hits and falling brass
const packs = { snow: 'footstep_snow', stone: 'footstep_concrete', sand: 'footstep_grass', boards: 'footstep_wood', hit_metal: 'impactPlate_light', hit_stone: 'impactMining', hit_wood: 'impactWood_light', hit_soft: 'impactSoft_medium', hit_body: 'impactPunch_medium' };
for (const [to, from] of Object.entries(packs)) for (const i of [0, 1, 2, 3]) cut(`kenney/${from}_00${i}.ogg`, `${to}_${i + 1}`, 'anull', '64k');
for (const i of [0, 1, 2]) cut(`kenney/impactMetal_light_00${i}.ogg`, `brass_${i + 1}`, 'asetrate=88200,aresample=44100,highpass=f=1800,volume=0.7', '64k');
// wind, folded over itself so that it loops
const wind = path.join(SRC, 'wind.ogg');
execFileSync('ffmpeg', ['-y', '-v', 'error', '-ss', '34', '-t', '4', '-i', wind, '-ss', '4', '-t', '30', '-i', wind, '-filter_complex', '[0:a][1:a]acrossfade=d=3.9:c1=tri:c2=tri,lowpass=f=3500,dynaudnorm=f=400:g=9',
  '-ac', '1', '-ar', '44100', '-b:a', '56k', '-map_metadata', '-1', path.join(OUT, 'wind.mp3')]);
const files = fs.readdirSync(OUT).filter(f => f.endsWith('.mp3'));
console.log(`${files.length} sounds, ${Math.round(files.reduce((n, f) => n + fs.statSync(path.join(OUT, f)).size, 0) / 1024)} KB`);
