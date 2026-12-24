// 临时诊断：地标周边地形（V4.0 A3 台地规则验证）
import fs from 'node:fs';
const D = JSON.parse(fs.readFileSync('data/game-data.json', 'utf8'));
const T = D.terrain;
const hb = Buffer.from(T.hb, 'base64');
const H = new Int16Array(hb.buffer, hb.byteOffset, T.nx * T.nz);
const at = (x, z) => {
  let fx = (x - T.x0) / T.dx, fz = (z - T.z0) / T.dz;
  fx = Math.max(0, Math.min(T.nx - 1.001, fx)); fz = Math.max(0, Math.min(T.nz - 1.001, fz));
  const ix = Math.floor(fx), iz = Math.floor(fz), tx = fx - ix, tz = fz - iz, i0 = iz * T.nx + ix, i1 = i0 + T.nx;
  const a = H[i0] + (H[i0 + 1] - H[i0]) * tx, b = H[i1] + (H[i1 + 1] - H[i1]) * tx;
  return (a + (b - a) * tz) / 10;
};
const pads = D.landmarkPads || [];
console.log('id            pad  R/R0    base   Δ     center  水%   陆地min~max');
for (const p of pads) {
  let w = 0, n = 0, mn = 1e9, mx = -1e9;
  for (let iz = 0; iz < T.nz; iz++) for (let ix = 0; ix < T.nx; ix++) {
    const x = T.x0 + ix * T.dx, z = T.z0 + iz * T.dz;
    if (Math.hypot(x - p.x, z - p.z) > p.r0) continue;
    const v = H[iz * T.nx + ix] / 10;
    n++;
    if (v < 0.05) w++; else { if (v < mn) mn = v; if (v > mx) mx = v; }
  }
  console.log(`${p.id.padEnd(13)} ${p.pad ? 'Y' : 'N'}  ${String(Math.round(p.r)).padStart(3)}/${String(Math.round(p.r0)).padEnd(3)} ${String(p.base).padStart(5)} ${String(p.maxDelta).padStart(5)}  ${at(p.x, p.z).toFixed(1).padStart(6)}  ${(100 * w / n).toFixed(0).padStart(3)}%  ${mn.toFixed(1)}~${mx.toFixed(1)}`);
}
