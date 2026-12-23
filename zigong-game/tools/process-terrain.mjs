// 把 raw_terrain_hires.json（AWS Terrain Tiles，~110 m 网格）加工成游戏用「山城台地」高度场，
// 写入 data/game-data.json 的 terrain 字段。
// 思路：真实高程 × 城市平整度遮罩 —— 九大地标广场、建筑周边、道路走廊、水系岸线压平为 0，
// 其余空地保留真实起伏，形成自贡丘陵城市「谷地平坦 + 坡地/山包保留」的天际线。
// 说明：网格间距约 110 m，压平半径必须 ≥ 网格对角（~78 m）+ 余量，才能保证路面/建筑脚下插值高度≈0。
// 用法：node tools/process-terrain.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dataDir = path.resolve(__dirname, '..', 'data');
const rawPath = path.join(dataDir, 'raw_terrain_hires.json');
if (!fs.existsSync(rawPath)) { console.error('缺少 raw_terrain_hires.json，请先运行 node tools/fetch-terrain-hires.mjs'); process.exit(1); }
const raw = JSON.parse(fs.readFileSync(rawPath, 'utf8'));
const data = JSON.parse(fs.readFileSync(path.join(dataDir, 'game-data.json'), 'utf8'));

const { nx, nz, x0, z0, dx, dz } = raw;
const N = nx * nz;

const LANDMARKS = {
  caideng: [-3772, 451], salt: [-3559, 911], shenhai: [-1917, -1866], dinomuseum: [2060, -4330],
  fangte: [1864, -4866], lanternworld: [4108, -1258], nanhu: [-2818, 4133], laoyan: [-2846, -1418], ziliujing: [-2952, 2194],
  // V3.1 贡井区：贡井老街（河街历史文化街区）、张家花园（张伯卿公馆）、艾叶古镇
  gongjing: [-9370, 1046], zhangboqing: [-8749, 1828], aiye: [-12388, 409],
  // V3.6 自流井区：王爷庙（石矶入河）、中国彩灯博物馆、自流井老街
  wangyemiao: [-3625, 1198], cldmuseum: [-3759, 623], zilaostreet: [-3560, 800],
};

// ---------- 1) 轻度平滑原始高程（保留山形，去掉像素噪声）----------
let e = Float32Array.from(raw.elev);
{
  const out = new Float32Array(N);
  for (let iz = 0; iz < nz; iz++) for (let ix = 0; ix < nx; ix++) {
    let s = 0, w = 0;
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
      const jx = ix + b, jz = iz + a;
      if (jx < 0 || jx >= nx || jz < 0 || jz >= nz) continue;
      const wt = (a === 0 ? 2 : 1) * (b === 0 ? 2 : 1);
      s += e[jz * nx + jx] * wt; w += wt;
    }
    out[iz * nx + ix] = s / w;
  }
  e = out;
}
const sampleRaw = (x, z) => {
  let fx = (x - x0) / dx, fz = (z - z0) / dz;
  fx = Math.max(0, Math.min(nx - 1.001, fx)); fz = Math.max(0, Math.min(nz - 1.001, fz));
  const ix = Math.floor(fx), iz = Math.floor(fz), tx = fx - ix, tz = fz - iz;
  const i0 = iz * nx + ix, i1 = i0 + nx;
  const a = e[i0] + (e[i0 + 1] - e[i0]) * tx, b = e[i1] + (e[i1 + 1] - e[i1]) * tx;
  return a + (b - a) * tz;
};

// 基准面 = 主要河道（宽河段）沿线平均高程，让河面接近 y=0
let riverSum = 0, riverN = 0;
for (const w of data.waters || []) {
  if (w.w < 20) continue;
  for (let i = 0; i < w.p.length; i += 2) { riverSum += sampleRaw(w.p[i], w.p[i + 1]); riverN++; }
}
const BASE = riverN ? riverSum / riverN : 292;
let hMin = 1e9, hMax = -1e9;
for (let i = 0; i < N; i++) { hMin = Math.min(hMin, e[i] - BASE); hMax = Math.max(hMax, e[i] - BASE); }
console.log(`base(河面高程)=${BASE.toFixed(1)}m  world relief ${hMin.toFixed(1)} .. ${hMax.toFixed(1)} m`);

// ---------- 2) 空间桶：道路线段 / 建筑中心 / 水系边界 ----------
const CELL = 220;
const keyOf = (cx, cz) => cx + ',' + cz;
const segBuckets = new Map(), bldBuckets = new Map(), watBuckets = new Map();
function bucketAdd(map, cx, cz, item) { const k = keyOf(cx, cz); let a = map.get(k); if (!a) { a = []; map.set(k, a); } a.push(item); }
function addSegment(map, x1, z1, x2, z2, extra) {
  const c0x = Math.floor(Math.min(x1, x2) / CELL), c1x = Math.floor(Math.max(x1, x2) / CELL);
  const c0z = Math.floor(Math.min(z1, z2) / CELL), c1z = Math.floor(Math.max(z1, z2) / CELL);
  const item = { x1, z1, x2, z2, ...extra };
  for (let cx = c0x; cx <= c1x; cx++) for (let cz = c0z; cz <= c1z; cz++) bucketAdd(map, cx, cz, item);
}
function distSeg(px, pz, s) {
  const dx2 = s.x2 - s.x1, dz2 = s.z2 - s.z1;
  const L2 = dx2 * dx2 + dz2 * dz2;
  let t = L2 > 0 ? ((px - s.x1) * dx2 + (pz - s.z1) * dz2) / L2 : 0;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  return Math.hypot(px - (s.x1 + dx2 * t), pz - (s.z1 + dz2 * t));
}
// 压平参数（单位：米）：FLAT 内完全压平为 0，FLAT→BLEND 平滑过渡到自然地形
const ROAD_FLAT = 100, ROAD_BLEND = 185;
const BLD_FLAT = 95, BLD_BLEND = 175;
const WAT_FLAT = 95, WAT_BLEND = 175;
const LM_FLAT = 150, LM_BLEND = 265;
for (const r of data.roads || []) {
  if (!(r.c <= 2 || r.w >= 5) || r.w < 3.5) continue;
  const p = r.p;
  for (let i = 0; i + 3 < p.length; i += 2) addSegment(segBuckets, p[i], p[i + 1], p[i + 2], p[i + 3], {});
}
for (const b of data.buildings || []) {
  const p = b.p;
  let sx = 0, sz = 0; const n = p.length / 2;
  for (let i = 0; i < p.length; i += 2) { sx += p[i]; sz += p[i + 1]; }
  const cx = sx / n, cz = sz / n;
  bucketAdd(bldBuckets, Math.floor(cx / CELL), Math.floor(cz / CELL), { cx, cz });
}
const waterPolys = (data.water || []).map((w) => {
  const p = w.p; let a = 1e9, b = -1e9, c = 1e9, d = -1e9;
  for (let i = 0; i < p.length; i += 2) { a = Math.min(a, p[i]); b = Math.max(b, p[i]); c = Math.min(c, p[i + 1]); d = Math.max(d, p[i + 1]); }
  for (let i = 0; i + 3 < p.length; i += 2) addSegment(watBuckets, p[i], p[i + 1], p[i + 2], p[i + 3], {});
  return { p, bb: [a, c, b, d] };
});
for (const w of data.waters || []) {
  const p = w.p;
  for (let i = 0; i + 3 < p.length; i += 2) addSegment(watBuckets, p[i], p[i + 1], p[i + 2], p[i + 3], {});
}
function pointInPoly(x, z, p) {
  let inside = false;
  for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) {
    const xi = p[i], zi = p[i + 1], xj = p[j], zj = p[j + 1];
    if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}
const smoothstep = (a, b, v) => { const t = Math.max(0, Math.min(1, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
const SPAN = Math.ceil(ROAD_BLEND / CELL) + 1;

// ---------- 3) 逐格点计算遮罩与最终高度 ----------
const h = new Array(N);
let flatCount = 0, raisedCount = 0, maxMasked = 0, slopeMax = 0;
const mask = new Float32Array(N);
for (let iz = 0; iz < nz; iz++) {
  for (let ix = 0; ix < nx; ix++) {
    const x = x0 + ix * dx, z = z0 + iz * dz;
    const cx = Math.floor(x / CELL), cz = Math.floor(z / CELL);
    let m = 1;
    let bestRoad = 1e9;
    for (let ox = -SPAN; ox <= SPAN; ox++) for (let oz = -SPAN; oz <= SPAN; oz++) {
      const arr = segBuckets.get(keyOf(cx + ox, cz + oz)); if (!arr) continue;
      for (const s of arr) { const d = distSeg(x, z, s); if (d < ROAD_FLAT) { bestRoad = 0; } else if (d < ROAD_BLEND) bestRoad = Math.min(bestRoad, smoothstep(ROAD_FLAT, ROAD_BLEND, d)); }
      if (bestRoad === 0) break;
    }
    m = Math.min(m, bestRoad);
    if (m > 0) {
      let bestB = 1e9;
      for (let ox = -1; ox <= 1; ox++) for (let oz = -1; oz <= 1; oz++) {
        const arr = bldBuckets.get(keyOf(cx + ox, cz + oz)); if (!arr) continue;
        for (const b of arr) { const d = Math.hypot(x - b.cx, z - b.cz); if (d < BLD_FLAT) { bestB = 0; } else if (d < BLD_BLEND) bestB = Math.min(bestB, smoothstep(BLD_FLAT, BLD_BLEND, d)); }
      }
      m = Math.min(m, bestB);
    }
    for (const k of Object.keys(LANDMARKS)) {
      const lm = LANDMARKS[k];
      const d = Math.hypot(x - lm[0], z - lm[1]);
      if (d < LM_FLAT) m = 0; else if (d < LM_BLEND) m = Math.min(m, smoothstep(LM_FLAT, LM_BLEND, d));
    }
    if (m > 0) {
      let inWater = false;
      for (const wp of waterPolys) {
        if (x < wp.bb[0] - WAT_BLEND || x > wp.bb[2] + WAT_BLEND || z < wp.bb[1] - WAT_BLEND || z > wp.bb[3] + WAT_BLEND) continue;
        if (pointInPoly(x, z, wp.p)) { inWater = true; break; }
      }
      if (inWater) m = 0;
      else {
        let bestW = 1e9;
        for (let ox = -1; ox <= 1; ox++) for (let oz = -1; oz <= 1; oz++) {
          const arr = watBuckets.get(keyOf(cx + ox, cz + oz)); if (!arr) continue;
          for (const s of arr) { const d = distSeg(x, z, s); if (d < WAT_FLAT) { bestW = 0; } else if (d < WAT_BLEND) bestW = Math.min(bestW, smoothstep(WAT_FLAT, WAT_BLEND, d)); }
          if (bestW === 0) break;
        }
        m = Math.min(m, bestW);
      }
    }
    mask[iz * nx + ix] = m;
    const natural = Math.max(0, sampleRaw(x, z) - BASE);
    const hh = Math.max(0, natural * m);
    h[iz * nx + ix] = Math.round(hh * 10) / 10;
    if (m <= 0.001) flatCount++; else raisedCount++;
    if (hh > maxMasked) maxMasked = hh;
  }
}
for (let iz = 0; iz < nz - 1; iz++) for (let ix = 0; ix < nx - 1; ix++) {
  const a = h[iz * nx + ix], b = h[iz * nx + ix + 1];
  const sl = Math.abs(a - b) / dx; if (sl > slopeMax) slopeMax = sl;
}

data.terrain = { x0, z0, dx, dz, nx, nz, h };
fs.writeFileSync(path.join(dataDir, 'game-data.json'), JSON.stringify(data));
console.log(`terrain ${nx}x${nz}: flat nodes ${flatCount}, raised nodes ${raisedCount}, max hill ${maxMasked.toFixed(1)} m, max slope ${(slopeMax * 100).toFixed(1)}%, base ${BASE.toFixed(1)} m`);
// ASCII 预览（每格字符：数字=高度 12m 一档，'.' = 平地）
let art = '';
for (let iz = 0; iz < nz; iz++) {
  for (let ix = 0; ix < nx; ix++) { const v = h[iz * nx + ix]; art += v < 0.8 ? '.' : Math.min(9, Math.floor(v / 8)); }
  art += '\n';
}
console.log(art);
console.log('game-data.json', (fs.statSync(path.join(dataDir, 'game-data.json')).size / 1048576).toFixed(2), 'MB');