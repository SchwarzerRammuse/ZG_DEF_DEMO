// 拉取自贡城区真实高程网格（OpenTopoData SRTM 30m，走 opentopodata.org 公共实例）
// 输出 data/raw_terrain.json：{ nx, nz, x0, z0, dx, dz, elev:[米] }
// 网格：东西 13.6 km（29 列）、南北 14.4 km（31 行），约 480 m 间距；与游戏坐标一致（1 单位 = 1 米，x 东 z 南）
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dataDir = path.resolve(__dirname, '..', 'data');
fs.mkdirSync(dataDir, { recursive: true });

const LAT0 = 29.36, LON0 = 104.805;
const M_PER_LAT = 110540;
const M_PER_LON = 111320 * Math.cos((LAT0 * Math.PI) / 180);

const NX = 29, NZ = 31;
const X0 = -6800, Z0 = -7200;
const DX = 13600 / (NX - 1), DZ = 14400 / (NZ - 1);

const pts = [];
for (let iz = 0; iz < NZ; iz++) {
  for (let ix = 0; ix < NX; ix++) {
    const x = X0 + ix * DX, z = Z0 + iz * DZ;
    pts.push([(LAT0 - z / M_PER_LAT).toFixed(5), (LON0 + x / M_PER_LON).toFixed(5)]);
  }
}
const elev = new Float32Array(NX * NZ);

async function fetchBatch(batch) {
  const locs = batch.map((p) => p[0] + ',' + p[1]).join('|');
  const url = `https://api.opentopodata.org/v1/srtm30m?locations=${locs}`;
  for (let a = 1; a <= 5; a++) {
    try {
      const res = await fetch(url, { headers: { 'User-Agent': 'ZigongGameBuilder/1.0' }, signal: AbortSignal.timeout(30000) });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const json = await res.json();
      if (json.status !== 'OK' || !Array.isArray(json.results) || json.results.length !== batch.length) throw new Error('bad response: ' + (json.error || json.status));
      return json.results.map((r) => r.elevation);
    } catch (e) {
      console.log(`  retry ${a}: ${e.message}`);
      await new Promise((r) => setTimeout(r, 3000 * a));
    }
  }
  throw new Error('batch failed');
}

const B = 100;
const total = Math.ceil(pts.length / B);
console.log(`terrain grid ${NX}x${NZ}=${pts.length} pts, ${total} requests (opentopodata, 1 req/s)`);
let done = 0;
for (let start = 0; start < pts.length; start += B) {
  const batch = pts.slice(start, start + B);
  const vals = await fetchBatch(batch);
  for (let i = 0; i < vals.length; i++) elev[start + i] = vals[i];
  done++;
  console.log(`  ${done}/${total}`);
  if (done < total) await new Promise((r) => setTimeout(r, 1200));
}

let mn = 1e9, mx = -1e9, sum = 0;
for (const v of elev) { if (v < mn) mn = v; if (v > mx) mx = v; sum += v; }
if (!(mn > 50 && mx < 2000)) throw new Error('elevation sanity check failed: ' + mn + '..' + mx);
fs.writeFileSync(path.join(dataDir, 'raw_terrain.json'), JSON.stringify({ nx: NX, nz: NZ, x0: X0, z0: Z0, dx: DX, dz: DZ, elev: Array.from(elev, (v) => Math.round(v * 10) / 10) }));
console.log(`saved raw_terrain.json  range ${mn.toFixed(1)} .. ${mx.toFixed(1)} m, mean ${(sum / elev.length).toFixed(1)} m`);