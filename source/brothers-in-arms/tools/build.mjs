// npm run build:models              builds everything here
// npm run build:models -- crate fir  builds only the named parts
import * as m from './build_models.mjs';

const JOBS = {
  textures: m.worldTextures, crate: m.crate, barrels: m.barrels, tree: m.desertTree, fir: m.fir,
  sandbags: m.sandbags, lamp: m.lamp, container: m.container, blossom: m.blossom, street: m.packStreet,
};
const want = process.argv.slice(2);
for (const k of want) if (!JOBS[k]) throw new Error(`Unknown part "${k}". Choose from: ${Object.keys(JOBS).join(', ')}`);
for (const [k, fn] of Object.entries(JOBS)) if (!want.length || want.includes(k)) await fn();
