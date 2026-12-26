// 临时诊断：地标周边地形（V4.0 A3 台地规则验证；C5a 起与运行时同口径走 terrainHi）
import fs from 'node:fs';
import { decodeTerrain, sampleTerrain } from '../src/core/terrain.js';
const D = JSON.parse(fs.readFileSync('data/game-data.json', 'utf8'));
const T = decodeTerrain(D.terrain, D.terrainHi);
const at = (x, z) => sampleTerrain(T, x, z);
const G = T.hi || T;
const pads = D.landmarkPads || [];
console.log('id            pad  R/R0    base   Δ     center  水%   陆地min~max');
for (const p of pads) {
  let w = 0, n = 0, mn = 1e9, mx = -1e9;
  for (let iz = 0; iz < G.nz; iz++) for (let ix = 0; ix < G.nx; ix++) {
    const x = G.x0 + ix * G.dx, z = G.z0 + iz * G.dz;
    if (Math.hypot(x - p.x, z - p.z) > p.r0) continue;
    const v = G.h ? G.h[iz * G.nx + ix] : at(x, z);
    n++;
    if (v < 0.05) w++; else { if (v < mn) mn = v; if (v > mx) mx = v; }
  }
  console.log(`${p.id.padEnd(13)} ${p.pad ? 'Y' : 'N'}  ${String(Math.round(p.r)).padStart(3)}/${String(Math.round(p.r0)).padEnd(3)} ${String(p.base).padStart(5)} ${String(p.maxDelta).padStart(5)}  ${at(p.x, p.z).toFixed(1).padStart(6)}  ${(100 * w / n).toFixed(0).padStart(3)}%  ${mn.toFixed(1)}~${mx.toFixed(1)}`);
}
