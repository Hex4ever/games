// Downloads into tools/.cache, once per file.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const CACHE = path.join(path.dirname(fileURLToPath(import.meta.url)), '.cache');
export async function get(url, file) {
  const f = path.join(CACHE, file);
  if (!fs.existsSync(f)) {
    fs.mkdirSync(path.dirname(f), { recursive: true });
    const r = await fetch(url);
    if (!r.ok) throw new Error(`${r.status} ${url}`);
    fs.writeFileSync(f, Buffer.from(await r.arrayBuffer()));
  }
  return f;
}

// Poly Haven
const phFiles = async (id) => JSON.parse(fs.readFileSync(await get(`https://api.polyhaven.com/files/${id}`, `${id}.json`)));
export async function phTexture(id, map) {
  const f = await phFiles(id);
  return get(f[map]['1k'].jpg.url, `tex/${id}_${map}.jpg`);
}
export async function phModel(id, res = '1k', dir = 'mod') {
  const g = (await phFiles(id)).gltf[res].gltf;
  for (const [k, v] of Object.entries(g.include)) {
    if (k.includes('..') || path.isAbsolute(k)) throw new Error('unexpected path ' + k);
    await get(v.url, `${dir}/${id}/${k}`);
  }
  return get(g.url, `${dir}/${id}/${id}.gltf`);
}
export const phSky = async (id) => get((await phFiles(id)).hdri['4k'].hdr.url, `sky/${id}.hdr`);
