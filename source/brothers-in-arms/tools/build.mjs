// npm run build:models              builds everything
// npm run build:models -- crate fir  builds only the named parts
import * as m from './build_models.mjs';
import guns from './build_guns.mjs';
import soldier from './build_soldier.mjs';

const JOBS = {
  textures: m.worldTextures, crate: m.crate, barrels: m.barrels, rock: m.rock, tree: m.desertTree,
  fir: async () => { await m.fir('Pine', 'pine.glb', false); await m.fir('PineSnow', 'pine_snow.glb', true); },
  sandbags: m.sandbags, lamp: m.lamp, container: m.container, guns, soldier,
};
const want = process.argv.slice(2);
for (const k of want) if (!JOBS[k]) throw new Error(`Unknown part "${k}". Choose from: ${Object.keys(JOBS).join(', ')}`);
for (const [k, fn] of Object.entries(JOBS)) if (!want.length || want.includes(k)) await fn();
