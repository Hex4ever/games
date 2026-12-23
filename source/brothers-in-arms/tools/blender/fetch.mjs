// npm run fetch:sources  downloads everything the Blender scripts read (about 750 MB) into tools/.cache
// The soldier is the exception: it needs a Sketchfab sign-in, see soldier.py.
import fs from 'node:fs';
import sharp from 'sharp';
import { get, phModel, phSky } from '../fetch.mjs';

const read = (f) => fs.readFileSync(new URL(f, import.meta.url), 'utf8');
for (const [name, { base, files }] of Object.entries(JSON.parse(read('sources.json')))) {
  console.log(name);
  for (const f of files) await get(base + f.split('/').map(encodeURIComponent).join('/'), `src/${name}/${f}`);
}
// Blender's glTF importer needs this one in colour
const grey = await get('', 'src/m4/textures/M4-1_baseColor.png');
if ((await sharp(grey).metadata()).channels < 3) fs.writeFileSync(grey, await sharp(fs.readFileSync(grey)).toColourspace('srgb').png().toBuffer());

// the scenery and sky scripts name the Poly Haven models they use
const props = read('scenery.py').match(/^PROPS = \{[^]*?^\}/m)[0], skies = read('sky.py').match(/^SKIES = .*$/m)[0];
for (const [, id] of props.matchAll(/: \('([a-z0-9_]+)'/g)) { console.log(id); await phModel(id); }
for (const [, id] of skies.matchAll(/: '([a-z0-9_]+)'/g)) { console.log(id); await phSky(id); }
for (const id of ['service_pistol', 'bolt_action_rifle_7_62']) { console.log(id); await phModel(id, '2k', 'mod2k'); }
