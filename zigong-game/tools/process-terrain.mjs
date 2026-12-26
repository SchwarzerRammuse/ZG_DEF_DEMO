// V3.7 地形高度场（参数化压平 + 河谷台地剖面 + 55 m 细网格）
// 输入：data/raw_terrain_hires.json（AWS Terrain Tiles，~110 m 重采样）+ data/game-data.json（道路/建筑/水系/地标）
// 输出：写回 data/game-data.json 的 terrain 字段 { x0,z0,dx,dz,nx,nz,hb }（hb = Int16(0.1 m) 小端 base64）
//
// 与 V2.4–V3.6 的差别：
//   ① 网格 ~110 m → ~55 m（397×353，自然高程由 raw 双线性插值，压平/台地边缘更精细）
//   ② 压平不再"大圆盘全压 0"：道路只压路廊（ROAD_FLAT 14 m→渐变 52 m）、建筑只压 9 m→40 m、
//      地标按压平半径（tools/landmarks.mjs 单一数据源）、水系面内压 0；
//   ③ 新增「河谷台地剖面」：河道水面 0 → 岸外 10→55 m 抬升 VALLEY_H（红圈片区 11 m）→ 55–180 m 台地
//      → 300 m 渐隐回自然地形；桥梁道路 130 m 内抑制（避免埋掉固定标高的桥面 / 引道）；
//      地标压平区内取地标中心的台地高度（广场保持水平）。
// 用法：node tools/process-terrain.mjs             （可用环境变量 ZG_T_H=11 等覆盖参数）
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { LANDMARKS, ZILIUJING_ZONE, MODEL_DISTRICT } from './landmarks.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dataDir = path.resolve(__dirname, '..', 'data');
const rawPath = path.join(dataDir, 'raw_terrain_hires.json');
if (!fs.existsSync(rawPath)) { console.error('缺少 raw_terrain_hires.json，请先运行 node tools/fetch-terrain-hires.mjs'); process.exit(1); }
const raw = JSON.parse(fs.readFileSync(rawPath, 'utf8'));
const data = JSON.parse(fs.readFileSync(path.join(dataDir, 'game-data.json'), 'utf8'));

const envN = (k, d) => (process.env[k] !== undefined ? +process.env[k] : d);
const P = {
  NX: envN('ZG_T_NX', 397), NZ: envN('ZG_T_NZ', 353),
  ROAD_FLAT: envN('ZG_T_ROAD_FLAT', 14), ROAD_BLEND: envN('ZG_T_ROAD_BLEND', 52),
  BLD_FLAT: envN('ZG_T_BLD_FLAT', 9), BLD_BLEND: envN('ZG_T_BLD_BLEND', 40),
  WAT_FLAT: envN('ZG_T_WAT_FLAT', 6), WAT_BLEND: envN('ZG_T_WAT_BLEND', 22),
  LM_BLEND: envN('ZG_T_LM_BLEND', 70),
  VALLEY_H: envN('ZG_T_VALLEY_H', 11), VALLEY_IN: envN('ZG_T_VALLEY_IN', 10), VALLEY_PEAK: envN('ZG_T_VALLEY_PEAK', 55),
  VALLEY_OUT: envN('ZG_T_VALLEY_OUT', 180), VALLEY_END: envN('ZG_T_VALLEY_END', 300),
  BRIDGE_CLEAR: envN('ZG_T_BRIDGE_CLEAR', 130),
  LAND_FLOOR: envN('ZG_T_LAND_FLOOR', 0.8),
  BASE_DROP: envN('ZG_T_BASE_DROP', 0),   // V4.0 A3（R5 口径）：撤 BASE_DROP（默认 0，BASE=河面均值≈303.1 m，全图不整体抬高 7 m）；仅 A/B 时可传旧值 7
  WAT_EDGE: envN('ZG_T_WATEDGE', 0.1),
  LAKE_DEPTH: envN('ZG_T_LAKE_DEPTH', 1.2),   // 地标台地内整片水面（≥50% 在台地 r 内）：湖床 = 台地 base − 1.2 m（本地水位，对齐 game.js waterYFor ①）
  BANK_MAX: envN('ZG_T_BANK_MAX', 999),
  EDGE_D: envN('ZG_T_EDGE_D', 0),   // 0 = 整个水单元格 4 角节点参与水掩膜；>0 仅距岸线 ≤EDGE_D 的节点（实验用）   // 陆地最低台面（防洪堤 / 驳岸基座，m），水面强制 0
};
const LEGACY = process.env.ZG_T_LEGACY === '1';   // 1 = 只算同数据 V3.7 口径地形（无水掩膜/无 floor/原 BASE）作隔离基线
if (LEGACY) { P.BASE_DROP = 0; P.LAND_FLOOR = 0; }
const x0 = raw.x0, z0 = raw.z0;
const X1 = raw.x0 + (raw.nx - 1) * raw.dx, Z1 = raw.z0 + (raw.nz - 1) * raw.dz;
const nx = P.NX, nz = P.NZ, N = nx * nz;
const dx = (X1 - x0) / (nx - 1), dz = (Z1 - z0) / (nz - 1);

// ---------- 1) 原始高程轻度平滑 ----------
let e = Float32Array.from(raw.elev);
{
  const out = new Float32Array(raw.nx * raw.nz);
  for (let iz = 0; iz < raw.nz; iz++) for (let ix = 0; ix < raw.nx; ix++) {
    let s = 0, w = 0;
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
      const jx = ix + b, jz = iz + a;
      if (jx < 0 || jx >= raw.nx || jz < 0 || jz >= raw.nz) continue;
      const wt = (a === 0 ? 2 : 1) * (b === 0 ? 2 : 1);
      s += e[jz * raw.nx + jx] * wt; w += wt;
    }
    out[iz * raw.nx + ix] = s / w;
  }
  e = out;
}
const sampleRaw = (x, z) => {
  let fx = (x - raw.x0) / raw.dx, fz = (z - raw.z0) / raw.dz;
  fx = Math.max(0, Math.min(raw.nx - 1.001, fx)); fz = Math.max(0, Math.min(raw.nz - 1.001, fz));
  const ix = Math.floor(fx), iz = Math.floor(fz), tx = fx - ix, tz = fz - iz;
  const i0 = iz * raw.nx + ix, i1 = i0 + raw.nx;
  const a = e[i0] + (e[i0 + 1] - e[i0]) * tx, b = e[i1] + (e[i1 + 1] - e[i1]) * tx;
  return a + (b - a) * tz;
};
// 基准面 = 主要河道（宽河段）沿线平均高程，让河面接近 y=0
let riverSum = 0, riverN = 0;
for (const w of data.waters || []) {
  if (w.w < 20) continue;
  for (let i = 0; i < w.p.length; i += 2) { riverSum += sampleRaw(w.p[i], w.p[i + 1]); riverN++; }
}
const BASE = (riverN ? riverSum / riverN : 292) - P.BASE_DROP;
// 自然层参考（V4.0 A3 R5 口径）：平滑 DEM − 河面均值；与 tools/nat-eng-gate.mjs 同口径
const natAt = (x, z) => Math.max(0, sampleRaw(x, z) - BASE);
let hMin = 1e9, hMax = -1e9;
for (let i = 0; i < raw.nx * raw.nz; i++) { hMin = Math.min(hMin, e[i] - BASE); hMax = Math.max(hMax, e[i] - BASE); }
console.log(`base(河面高程)=${BASE.toFixed(1)}m  world relief ${hMin.toFixed(1)} .. ${hMax.toFixed(1)} m  grid ${nx}x${nz} (${dx.toFixed(1)} m x ${dz.toFixed(1)} m)`);

// ---------- 2) 空间桶 ----------
const CELL = 220;
const keyOf = (cx, cz) => cx + ',' + cz;
const segBuckets = new Map(), bldBuckets = new Map(), watBuckets = new Map(), brBuckets = new Map();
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
for (const r of data.roads || []) {
  if (r.w < 3.5) continue;
  const p = r.p;
  for (let i = 0; i + 3 < p.length; i += 2) {
    const extra = {};
    if (r.w >= 5) addSegment(segBuckets, p[i], p[i + 1], p[i + 2], p[i + 3], extra);
    if (r.b && r.c <= 2 && r.w >= 6 && !r.tn) addSegment(brBuckets, p[i], p[i + 1], p[i + 2], p[i + 3], {});
  }
}
for (const b of data.buildings || []) {
  const p = b.p;
  let sx = 0, sz = 0; const n = p.length / 2;
  for (let i = 0; i < p.length; i += 2) { sx += p[i]; sz += p[i + 1]; }
  const cx = sx / n, cz = sz / n;
  // V4.0 A3（R5/进度 41）：建筑目标高程 = footprint 全部轮廓顶点 + 中心 的 natT 均值（与 nat-eng-gate 同口径）
  bucketAdd(bldBuckets, Math.floor(cx / CELL), Math.floor(cz / CELL), { cx, cz, p, ny: 0 });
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
const inWaterPoly = (x, z) => { for (const wp of waterPolys) { if (x < wp.bb[0] || x > wp.bb[2] || z < wp.bb[1] || z > wp.bb[3]) continue; if (pointInPoly(x, z, wp.p)) return true; } return false; };
// V4.0 A3（进度 47）：高处小水面（<80,000 m²）若自然高程基本同高（极差 ≤2 m）且明显高于河面（min >2 m），
//   不做水掩膜 —— 否则 cell 模式会把 ~40 m 小塘周围 3×3 格点全削成 0.1 m，形成 15–20 m 假坑与断崖（dinomuseum/shenhai/fangte 实测）。
//   水面由 game.js waterYFor ②/③ 抬到本地高程（或贴地），与地形同高不悬空。
for (const wp of waterPolys) {
  const p = wp.p; let ar = 0;
  for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) ar += p[j] * p[i + 1] - p[i] * p[j + 1];
  const area = Math.abs(ar) / 2; if (area >= 80000) continue;
  const [bx0, bz0, bx1, bz1] = wp.bb; const pts = [];
  for (let i = 0; i < p.length; i += 2) pts.push([p[i], p[i + 1]]);
  const step = Math.max(12, Math.sqrt(area) / 8);
  for (let z = bz0 + step / 2; z < bz1; z += step) for (let x = bx0 + step / 2; x < bx1; x += step) if (pointInPoly(x, z, p)) pts.push([x, z]);
  let mn = 1e9, mx = -1e9; for (const [x, z] of pts) { const t = natAt(x, z); if (t < mn) mn = t; if (t > mx) mx = t; }
  if (mx - mn <= 2.0 && mn > 2.0) { wp.noMask = true; console.log('water noMask (高处小塘不动地形):', wp.bb.map(v => Math.round(v)).join(','), 'area', Math.round(area), 'nat', mn.toFixed(1), '-', mx.toFixed(1)); }
}
// V3.8.1 水面掩膜（修 R3 P0）：只对水域多边形本身清零，不做 w/2+40 m 水平走廊、不削沿岸山体
//   ZG_T_WATMASK=cell（默认）：与 water 多边形相交的网格单元 4 角节点清零（膨胀半格）
//   ZG_T_WATMASK=poly：只把落在 water 多边形内的节点清零
const WAT_MASK_MODE = process.env.ZG_T_WATMASK || 'cell';
const waterMask = new Uint8Array(N);
const waterCore = new Uint8Array(N);   // 节点落在 water 多边形内部（真正水面）
{
  const mark = (ix, iz) => { if (ix >= 0 && ix < nx && iz >= 0 && iz < nz) waterMask[iz * nx + ix] = 1; };
  for (const wp of waterPolys) {
    if (wp.noMask) continue;
    const [bx0, bz0, bx1, bz1] = wp.bb;
    const i0 = Math.max(0, Math.floor((bx0 - x0) / dx) - 1), i1 = Math.min(nx - 2, Math.floor((bx1 - x0) / dx) + 1);
    const j0 = Math.max(0, Math.floor((bz0 - z0) / dz) - 1), j1 = Math.min(nz - 2, Math.floor((bz1 - z0) / dz) + 1);
    if (WAT_MASK_MODE === 'poly') {
      for (let iz = Math.max(0, j0); iz <= Math.min(nz - 1, j1 + 1); iz++) for (let ix = Math.max(0, i0); ix <= Math.min(nx - 1, i1 + 1); ix++) {
        const X = x0 + ix * dx, Z = z0 + iz * dz;
        if (X < bx0 || X > bx1 || Z < bz0 || Z > bz1) continue;
        if (pointInPoly(X, Z, wp.p)) { waterMask[iz * nx + ix] = 1; waterCore[iz * nx + ix] = 1; }
      }
      continue;
    }
    for (let k = 0; k < wp.p.length; k += 2) {
      const vx = Math.floor((wp.p[k] - x0) / dx), vz = Math.floor((wp.p[k + 1] - z0) / dz);
      mark(vx, vz); mark(vx + 1, vz); mark(vx, vz + 1); mark(vx + 1, vz + 1);
    }
    for (let iz = j0; iz <= j1; iz++) for (let ix = i0; ix <= i1; ix++) {
      const cx0 = x0 + ix * dx, cz0 = z0 + iz * dz, mx = cx0 + dx / 2, mz = cz0 + dz / 2;
      let hit = false;
      for (let a = 0; a < 3 && !hit; a++) for (let b = 0; b < 3 && !hit; b++) {
        const X = a === 0 ? cx0 : a === 1 ? mx : cx0 + dx, Z = b === 0 ? cz0 : b === 1 ? mz : cz0 + dz;
        if (X < bx0 || X > bx1 || Z < bz0 || Z > bz1) continue;
        if (pointInPoly(X, Z, wp.p)) hit = true;
      }
      if (hit) { mark(ix, iz); mark(ix + 1, iz); mark(ix, iz + 1); mark(ix + 1, iz + 1); }
    }
  }
  // cell 模式下补充 waterCore：节点严格落在多边形内
  for (const wp of waterPolys) {
    const [bx0, bz0, bx1, bz1] = wp.bb;
    const i0 = Math.max(0, Math.floor((bx0 - x0) / dx)), i1 = Math.min(nx - 1, Math.ceil((bx1 - x0) / dx));
    const j0 = Math.max(0, Math.floor((bz0 - z0) / dz)), j1 = Math.min(nz - 1, Math.ceil((bz1 - z0) / dz));
    for (let iz = j0; iz <= j1; iz++) for (let ix = i0; ix <= i1; ix++) {
      const X = x0 + ix * dx, Z = z0 + iz * dz;
      if (pointInPoly(X, Z, wp.p)) waterCore[iz * nx + ix] = 1;
    }
  }
}const SPAN_ROAD = Math.ceil(P.ROAD_BLEND / CELL) + 1;
const SPAN_WAT = Math.ceil(P.VALLEY_END / CELL) + 1;
const SPAN_BR = Math.ceil(P.BRIDGE_CLEAR / CELL) + 2;

// 沿桶扫最小距离（>limit 时返回 limit+1）
function minDist(buckets, x, z, span, limit) {
  const cx = Math.floor(x / CELL), cz = Math.floor(z / CELL);
  let best = limit + 1;
  for (let ox = -span; ox <= span; ox++) for (let oz = -span; oz <= span; oz++) {
    const arr = buckets.get(keyOf(cx + ox, cz + oz)); if (!arr) continue;
    for (const s of arr) { const d = distSeg(x, z, s); if (d < best) best = d; }
  }
  return best;
}
// V4.0 A3（R5）：路廊最近中线点（用于沿中线纵坡插值）——返回 {d, tx, tz}
function nearestRoad(x, z) {
  const cx = Math.floor(x / CELL), cz = Math.floor(z / CELL);
  let best = P.ROAD_BLEND + 1, bx = x, bz = z;
  for (let ox = -SPAN_ROAD; ox <= SPAN_ROAD; ox++) for (let oz = -SPAN_ROAD; oz <= SPAN_ROAD; oz++) {
    const arr = segBuckets.get(keyOf(cx + ox, cz + oz)); if (!arr) continue;
    for (const s of arr) {
      const ddx = s.x2 - s.x1, ddz = s.z2 - s.z1, L2 = ddx * ddx + ddz * ddz;
      let t = L2 > 0 ? ((x - s.x1) * ddx + (z - s.z1) * ddz) / L2 : 0;
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      const qx = s.x1 + ddx * t, qz = s.z1 + ddz * t, d = Math.hypot(x - qx, z - qz);
      if (d < best) { best = d; bx = qx; bz = qz; }
    }
  }
  return { d: best, tx: bx, tz: bz };
}
// 河谷台地剖面（不含地标校正）：d 为到最近水岸线距离
function terraceAt(x, z) {
  const dW = Math.min(minDist(watBuckets, x, z, SPAN_WAT, P.VALLEY_END), P.VALLEY_END + 1);
  if (dW <= P.VALLEY_IN) return 0;
  let t = Math.max(0, sampleRaw(x, z) - BASE); // 占位保证 natural 已在外面算；这里只算剖面
  const prof = smoothstep(P.VALLEY_IN, P.VALLEY_PEAK, dW) * (1 - smoothstep(P.VALLEY_OUT, P.VALLEY_END, dW));
  if (prof <= 0) return 0;
  // 片区权重：贡井/艾叶（x < −6000）不做台地；−6000..−5600 线性过渡
  const zf = smoothstep(-6000, -5600, x);
  if (zf <= 0) return 0;
  // 桥梁抑制：桥梁道路 BRIDGE_CLEAR 内不做台地（0..130 m）
  const dB = minDist(brBuckets, x, z, SPAN_BR, P.BRIDGE_CLEAR);
  const bf = dB >= P.BRIDGE_CLEAR ? 1 : smoothstep(40, P.BRIDGE_CLEAR, dB);
  if (bf <= 0) return 0;
  return P.VALLEY_H * prof * zf * bf;
}
// V4.0 A3（R5）：局部自然参考 = max(自然层, 河岸台地叠加)；目标高程（路廊/建筑/地标）与闸门 B 的 hRef 都用它，
// 这样「设计层 vs 自然层」对比不受 11 m 河谷台地再叠加的干扰。
const natT = (x, z) => Math.max(natAt(x, z), terraceAt(x, z));
for (const arr of bldBuckets.values()) for (const b of arr) {
  const p = b.p;
  let ny = natT(b.cx, b.cz), nc = 1;
  for (let i = 0; i < p.length; i += 2) { ny += natT(p[i], p[i + 1]); nc++; }
  b.ny = ny / nc;
}
// V4.0 A3（R5）：地标台地高程 = 地标 r 内**局部自然参考**中位数（非水域节点优先，全水时退回 r 内全部节点）；
// 王爷庙保留低台 0（keepLow）。不再用 terraceAt（V3.7 会得到 0 m 圆盘）。
const lmInfo = LANDMARKS.map((l) => {
  const land = [], all = [];
  const i0 = Math.max(0, Math.floor((l.x - l.r - x0) / dx)), i1 = Math.min(nx - 1, Math.ceil((l.x + l.r - x0) / dx));
  const j0 = Math.max(0, Math.floor((l.z - l.r - z0) / dz)), j1 = Math.min(nz - 1, Math.ceil((l.z + l.r - z0) / dz));
  for (let iz = j0; iz <= j1; iz++) for (let ix = i0; ix <= i1; ix++) {
    const X = x0 + ix * dx, Z = z0 + iz * dz;
    if (Math.hypot(X - l.x, Z - l.z) > l.r) continue;
    const nn = natT(X, Z); all.push(nn);
    if (waterCore[iz * nx + ix] !== 1) land.push(nn);   // 仅严格在多边形内算水域（岸角节点仍算陆地参考）
  }
  const arr = land.length ? land : all; arr.sort((a, b) => a - b);
  const med = arr.length ? arr[arr.length >> 1] : natT(l.x, l.z);
  const keepLow = l.id === 'wangyemiao';
  // R5 闸门 B：除王爷庙外 base > 0.5 m（低洼/河心公园取 LAND_FLOOR 作为最小台面，避免 0 m 圆盘）
  const baseNat = keepLow ? 0 : Math.max(P.LAND_FLOOR, Math.round(med * 10) / 10);
  return { ...l, tC: terraceAt(l.x, l.z), baseNat, keepLow, landFrac: all.length ? land.length / all.length : 0 };
});

// V4.0 A3（R6/R7）：地标台地内整片水面（与 game.js waterYFor ① 同口径：≥50% 采样在某个非 keepLow 地标 r 内）
//   → 湖床 = 台地 base − LAKE_DEPTH（本地水位），不再强制 0；否则 caideng 湖在 33 m 台地里被挖成 0 m 深坑，
//     台基采样被湖岸格点拉到 16 m → 台基超 12 m 被拒（manual），spawn 在 caideng 正对深坑。湖外水面仍为 0。
const lakeBed = new Float32Array(N);
if (!LEGACY && process.env.ZG_T_PAD !== '0') {
  for (const wp of waterPolys) {
    const [bx0, bz0, bx1, bz1] = wp.bb;
    const pts = [];
    for (let z = bz0 + 4; z < bz1; z += 8) for (let x = bx0 + 4; x < bx1; x += 8) if (pointInPoly(x, z, wp.p)) pts.push([x, z]);
    if (!pts.length) continue;
    let best = null, bestFrac = 0;
    for (const l of lmInfo) {
      if (l.keepLow) continue;
      let c = 0; for (const [x, z] of pts) if (Math.hypot(x - l.x, z - l.z) <= l.r) c++;
      const frac = c / pts.length;
      if (frac > bestFrac) { bestFrac = frac; best = l; }
    }
    // 进度 49：大湖（nanhu 84,501 m²，湖体远大于 r=112 台地，仅 19% 采样在 r 内）也纳入湖床统一：
    //   否则 pad 只盖住湖中心一小块、其余湖面仍是 cell 水掩膜挖出的 0.1 m、~15 m 深坑，滨湖路沿湖岸从 0.3→12.7 m 爬升。
    let ar = 0; for (let i = 0, j = wp.p.length - 2; i < wp.p.length; j = i, i += 2) ar += wp.p[j] * wp.p[i + 1] - wp.p[i] * wp.p[j + 1];
    const wpArea = Math.abs(ar) / 2;
    const minFrac = wpArea >= 80000 ? 0.15 : 0.5;
    if (!best || bestFrac < minFrac) continue;
    const bed = Math.round(Math.max(0, best.baseNat - P.LAKE_DEPTH) * 10) / 10;
    const i0 = Math.max(0, Math.floor((bx0 - x0) / dx)), i1 = Math.min(nx - 1, Math.ceil((bx1 - x0) / dx));
    const j0 = Math.max(0, Math.floor((bz0 - z0) / dz)), j1 = Math.min(nz - 1, Math.ceil((bz1 - z0) / dz));
    for (let iz = j0; iz <= j1; iz++) for (let ix = i0; ix <= i1; ix++) {
      const idx = iz * nx + ix, X = x0 + ix * dx, Z = z0 + iz * dz;
      // 进度 48：台地湖床统一到整片水面 + 岸角水掩膜节点（cell 模式外扩 1 圈的角点），否则 r 边界外的岸角仍是 0.1 m 深坑，与 33 m 台面形成断崖；
      // 但岸角落进其他地标 r 内时不动（否则会盖掉紧邻的 cldmuseum 台面 23.3→31.9）
      const otherLm = waterCore[idx] !== 1 && lmInfo.some((l) => l.id !== best.id && !l.keepLow && Math.hypot(X - l.x, Z - l.z) <= l.r);
      if (waterCore[idx] === 1 || (waterMask[idx] === 1 && !otherLm)) lakeBed[idx] = bed;
    }
  }
}

// 建筑脚下保护：建筑轮廓中心所在单元格的 4 个角节点不参与水掩膜（避免河岸建筑被削平/降幅 >1 m）
const bProtect = new Uint8Array(N);
for (const b of data.buildings || []) {
  const p = b.p; let sx = 0, sz = 0; const n = p.length / 2;
  for (let i = 0; i < p.length; i += 2) { sx += p[i]; sz += p[i + 1]; }
  const fx = Math.max(0, Math.min(nx - 1.001, (sx / n - x0) / dx)), fz = Math.max(0, Math.min(nz - 1.001, (sz / n - z0) / dz));
  const ix = Math.floor(fx), iz = Math.floor(fz);
  bProtect[iz * nx + ix] = 1; bProtect[iz * nx + ix + 1] = 1; bProtect[(iz + 1) * nx + ix] = 1; bProtect[(iz + 1) * nx + ix + 1] = 1;
}

// ---------- 3) 逐格点（V4.0 A3 R5 口径：自然层 ↔ 局部设计层混合，不再「压平=归零」）----------
//   · 自然层 natural = max(0, sampleRaw − BASE)（BASE = 河面均值，撤 BASE_DROP）；
//   · 路廊：目标 = 最近中线点的自然高程（沿中线纵坡插值），ROAD_FLAT 内贴合、ROAD_BLEND 内 smoothstep 混合；
//   · 建筑：目标 = footprint 局部自然均值（bldBuckets[].ny），BLD_FLAT/BLD_BLEND 同样混合；
//   · 地标：目标 = r 内自然层中位数 baseNat（lmInfo），r 内贴合、r..r+LM_BLEND 混合；王爷庙 keepLow 保留 0；
//   · 河谷台地：terraceAt 只做河岸 11 m 台地叠加 max(hp, t)；LAND_FLOOR 全图生效（王爷庙平区例外）；
//   · 水面：waterCore（严格在多边形内）最优先置 0；仅与多边形相交格单元的岸角节点给 WAT_EDGE。
const PAD_ON = process.env.ZG_T_PAD !== '0';
const h = new Float32Array(N);
const hPre = new Float32Array(N);   // 水掩膜前的陆地地形（建筑基底高程 b.y 取自此）
let flatNodes = 0, raisedNodes = 0, terNodes = 0, maxH = 0, maxMasked = 0;
let coreTot = 0, coreZero = 0, coreLow = 0;      // 红圈片区平面率
const padAcc = { nodes: 0, maxCut: 0, maxFill: 0, cut10: 0 };
for (let iz = 0; iz < nz; iz++) {
  for (let ix = 0; ix < nx; ix++) {
    const x = x0 + ix * dx, z = z0 + iz * dz;
    const idx = iz * nx + ix;
    const natural = natAt(x, z);
    // 路廊
    let wR = 1, tR = natural;
    if (!LEGACY && PAD_ON) {
      const nr = nearestRoad(x, z);
      if (nr.d < P.ROAD_FLAT) wR = 0; else if (nr.d < P.ROAD_BLEND) wR = smoothstep(P.ROAD_FLAT, P.ROAD_BLEND, nr.d);
      if (wR < 1) tR = natT(nr.tx, nr.tz);
    }
    // 建筑
    let dB2 = 1e9, bNy = natural;
    {
      const cx = Math.floor(x / CELL), cz = Math.floor(z / CELL);
      for (let ox = -1; ox <= 1; ox++) for (let oz = -1; oz <= 1; oz++) {
        const arr = bldBuckets.get(keyOf(cx + ox, cz + oz)); if (!arr) continue;
        for (const b of arr) { const d = Math.hypot(x - b.cx, z - b.cz); if (d < dB2) { dB2 = d; bNy = b.ny; } }
      }
    }
    let wB = 1;
    if (!LEGACY && PAD_ON) { if (dB2 < P.BLD_FLAT) wB = 0; else if (dB2 < P.BLD_BLEND) wB = smoothstep(P.BLD_FLAT, P.BLD_BLEND, dB2); }
    // 地标（最近边界余量优先）
    let lmW = 1, lmT = 0, lmKeepLow = false;
    if (!LEGACY && PAD_ON) {
      let bestM = 1e9, bestL = null;
      for (const l of lmInfo) {
        const mg = Math.hypot(x - l.x, z - l.z) - l.r;
        if (mg < bestM) { bestM = mg; bestL = l; }
      }
      if (bestL && bestM <= 0) { lmW = 0; lmT = bestL.baseNat; lmKeepLow = bestL.keepLow; }
      else if (bestL && bestM < P.LM_BLEND) { lmW = smoothstep(0, P.LM_BLEND, bestM); lmT = bestL.baseNat; lmKeepLow = bestL.keepLow; }
    }
    let hp = natT(x, z);   // 局部自然参考（自然层 + 河岸台地叠加）
    // 混合顺序：地标（大面）→ 路廊 → 建筑（小面优先），细节设计不被台地覆盖
    if (lmW < 1) hp = (hp * lmW + lmT * (1 - lmW));
    if (wR < 1) hp = hp * wR + tR * (1 - wR);
    if (wB < 1) hp = hp * wB + bNy * (1 - wB);
    if (!lmKeepLow) hp = Math.max(hp, P.LAND_FLOOR); else if (lmW === 0) hp = 0;
    hp = Math.round(hp * 10) / 10;
    if (lmW === 0 && hp > 0 && natural <= 0.05) terNodes++;
    if (lmW === 0) {
      padAcc.nodes++;
      const dl = natural - hp;
      if (dl > padAcc.maxCut) padAcc.maxCut = dl; else if (-dl > padAcc.maxFill) padAcc.maxFill = -dl;
      if (dl > 10) padAcc.cut10++;
    }
    hPre[idx] = hp;
    let hh = hp;
    if (!LEGACY) {
      if (waterCore[idx] === 1) hh = lakeBed[idx] > 0 ? lakeBed[idx] : ((lmW === 0 && !lmKeepLow) ? hp : 0);   // 地标台地内整片水面 → 本地湖床（base−1.2）；未抬升水面与台地重叠（仅 nanhu 2 节点）→ 台面填平，避免台地内 0.1 m 深洞；其余严格在内 → 0（最优先）
      else if (waterMask[idx] === 1) hh = lakeBed[idx] > 0 ? lakeBed[idx] : ((lmW === 0 && !lmKeepLow) ? hp : P.WAT_EDGE);   // 岸角节点：台地湖床 > 地标平区保留台面 > 0.1
    }
    h[idx] = hh;
    if (hh < 0.05) flatNodes++; else raisedNodes++;
    if (hh > maxH) maxH = hh;
    if (natural > maxMasked) maxMasked = natural;
    if (x >= ZILIUJING_ZONE.minX && x <= ZILIUJING_ZONE.maxX && z >= ZILIUJING_ZONE.minZ && z <= ZILIUJING_ZONE.maxZ) {
      coreTot++; if (hh < 0.05) coreZero++; if (hh < 1.0) coreLow++;
    }
  }
}
// ---------- 3b) C5a 试点：MODEL_DISTRICT 局部 10 m 高密网格（terrainHi） ----------
// 只在固定 R=520 m 街区窗口内生效（窗口=若干完整 55 m 底图单元，边界与底图节点严格对齐）；
// 真实 DEM 参考网格来自 tools/district-dem-ref.json（z15 3x3 像素均值 + 3x3 二项平滑），统一基准 Y0=288 m；
// 街区内停用 VALLEY_H 台地剖面；道路只压 半幅+2 m、15 m 过渡；建筑只压 基底外 1 m、4 m 过渡；
// 地标不做 r 圆盘压平（跟随真实台地标高）；水面多边形内河道=0、高处湖=本地湖床；窗口外侧 60 m 与 55 m 底图混合。
const REF_PATH = process.env.ZG_T_DISTRICT_REF || path.join(__dirname, 'district-dem-ref.json');
const districtHiOn = process.env.ZG_T_HI !== '0' && fs.existsSync(REF_PATH);
const KEEP_BLD = process.env.ZG_T_KEEP_BLD === '1';
const q10 = (v) => Math.round(v * 10) / 10;
const sampleGrid = (arr, gx0, gz0, gdx, gdz, gnx, gnz, x, z) => {
  let fx = (x - gx0) / gdx, fz = (z - gz0) / gdz;
  fx = Math.max(0, Math.min(gnx - 1.001, fx)); fz = Math.max(0, Math.min(gnz - 1.001, fz));
  const ix = Math.floor(fx), iz = Math.floor(fz), u = fx - ix, v = fz - iz, i0 = iz * gnx + ix;
  const ha = arr[i0], hb = arr[i0 + gnx], hc = arr[i0 + 1], hd = arr[i0 + gnx + 1];
  if (u + v <= 1) return ha + (hc - ha) * u + (hb - ha) * v;
  return hd + (hb - hd) * (1 - u) + (hc - hd) * (1 - v);
};
const baseSampleH = (x, z) => sampleGrid(h, x0, z0, dx, dz, nx, nz, x, z);
function polyDist(x, z, p) {
  let inside = false, best = 1e9;
  for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) {
    const xi = p[i], zi = p[i + 1], xj = p[j], zj = p[j + 1];
    if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
    const ex = xj - xi, ez = zj - zi, L2 = ex * ex + ez * ez;
    let t = L2 > 0 ? ((x - xi) * ex + (z - zi) * ez) / L2 : 0; t = t < 0 ? 0 : t > 1 ? 1 : t;
    const d = Math.hypot(x - (xi + ex * t), z - (zi + ez * t)); if (d < best) best = d;
  }
  return inside ? 0 : best;
}
let hiInfo = null;
if (districtHiOn && PAD_ON && !LEGACY) {
  const ref = JSON.parse(fs.readFileSync(REF_PATH, 'utf8'));
  const rg = ref.window, Y0 = ref.y0;
  const hnx = rg.nx, hnz = rg.nz, H0 = rg.x0, HZ0 = rg.z0, HX1 = H0 + (hnx - 1) * rg.dx, HZ1 = HZ0 + (hnz - 1) * rg.dz;
  const hdx = rg.dx, hdz = rg.dz, HN = hnx * hnz;
  // 与底图 55 m 节点严格对齐校验（四角都应是底图节点）
  const fi0 = (H0 - x0) / dx, fi1 = (HX1 - x0) / dx, fj0 = (HZ0 - z0) / dz, fj1 = (HZ1 - z0) / dz;
  if (Math.abs(fi0 - Math.round(fi0)) > 1e-3 || Math.abs(fi1 - Math.round(fi1)) > 1e-3 || Math.abs(fj0 - Math.round(fj0)) > 1e-3 || Math.abs(fj1 - Math.round(fj1)) > 1e-3) throw new Error('terrainHi 窗口与 55m 底图未对齐');
  const qb = Buffer.from(ref.grid.hb, 'base64'), qr = new Int16Array(HN);
  for (let i = 0; i < HN; i++) qr[i] = qb.readInt16LE(i * 2);
  const refAbs = new Float32Array(HN); for (let i = 0; i < HN; i++) refAbs[i] = qr[i] / 10;
  const refS = (x, z) => sampleGrid(refAbs, H0, HZ0, hdx, hdz, hnx, hnz, x, z);
  const HIC = { x0: H0, z0: HZ0, dx: hdx, dz: hdz, nx: hnx, nz: hnz };
  const inRect = (x, z, a) => x >= a.bb[0] && x <= a.bb[2] && z >= a.bb[1] && z <= a.bb[3];
  // 水体分类：大河面(≥8万m²)=河道平面；小湖(彩灯公园湖)=本地湖床（保留真实高台水位）
  const waterHi = waterPolys.map((wp) => {
    const area = (() => { let ar = 0; for (let i = 0, j = wp.p.length - 2; i < wp.p.length; j = i, i += 2) ar += wp.p[j] * wp.p[i + 1] - wp.p[i] * wp.p[j + 1]; return Math.abs(ar) / 2; })();
    const river = area >= 80000; let bedRel = 0, lakeMed = null;
    const intersects = !(wp.bb[2] < H0 || wp.bb[0] > HX1 || wp.bb[3] < HZ0 || wp.bb[1] > HZ1);
    if (!river && intersects) {
      const [bx0, bz0, bx1, bz1] = wp.bb, vals = [];
      for (let z = bz0 + 4; z < bz1; z += 8) for (let x = bx0 + 4; x < bx1; x += 8) if (pointInPoly(x, z, wp.p)) vals.push(refS(x, z) - Y0);
      if (vals.length) { vals.sort((a, b) => a - b); lakeMed = vals[vals.length >> 1]; bedRel = Math.max(P.LAND_FLOOR, q10(lakeMed - 0.3)); }
    }
    return { ...wp, area, river, bedRel, lakeMed, intersects };
  });
  // C5a 水掩膜：与水面多边形相交的 10 m 高密单元，4 角统一置为水面值（河道 0 / 湖床 bed），
  // 保证任意落在多边形内的三角形插值都 ≤ 水面值；高密格下等效岸线外扩 ≤ 1 格（≈10 m），再由 20 m 河廊起坡。
  const hiWaterVal = new Float32Array(HN); hiWaterVal.fill(NaN);
  for (const wp of waterHi) {
    if (!wp.intersects) continue;
    const val = wp.river ? 0 : wp.bedRel;
    const [bx0, bz0, bx1, bz1] = wp.bb;
    const i0 = Math.max(0, Math.floor((bx0 - H0) / hdx) - 1), i1 = Math.min(hnx - 2, Math.floor((bx1 - H0) / hdx) + 1);
    const j0 = Math.max(0, Math.floor((bz0 - HZ0) / hdz) - 1), j1 = Math.min(hnz - 2, Math.floor((bz1 - HZ0) / hdz) + 1);
    const verts = []; for (let k = 0; k < wp.p.length; k += 2) verts.push([wp.p[k], wp.p[k + 1]]);
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const X0 = H0 + i * hdx, Z0 = HZ0 + j * hdz, X1 = X0 + hdx, Z1 = Z0 + hdz;
      let hit = false;
      // 河道：保留 3×3 + 顶点落入兜底（河道水面 0，岸线外扩削低属既定河廊设计）；
      // 小湖（本地高台湖床）：用 5×5 内部采样判相交，不用「多边形顶点落格」兜底，避免尖锐湖角把 10 m 外对角节点也压成湖床而挖出环沟。
      const SN = wp.river ? 3 : 5;
      for (let a = 0; a < SN && !hit; a++) for (let b = 0; b < SN && !hit; b++) {
        const X = X0 + (X1 - X0) * (a / (SN - 1)), Z = Z0 + (Z1 - Z0) * (b / (SN - 1));
        if (X >= bx0 && X <= bx1 && Z >= bz0 && Z <= bz1 && pointInPoly(X, Z, wp.p)) hit = true;
      }
      if (!hit && wp.river) for (const [vx, vz] of verts) if (vx >= X0 && vx <= X1 && vz >= Z0 && vz <= Z1) { hit = true; break; }
      if (!hit) continue;
      for (const [di, dj] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
        const k = (j + dj) * hnx + (i + di);
        if (Number.isNaN(hiWaterVal[k]) || (wp.river && hiWaterVal[k] !== 0)) hiWaterVal[k] = val;
      }
    }
  }
  const inWaterKind = (x, z) => { for (const wp of waterHi) { if (!inRect(x, z, wp)) continue; if (pointInPoly(x, z, wp.p)) return wp; } return null; };
  // R33 P1：20 m 河廊只作用于「河道」（大水面），不作用于彩灯公园湖等本地高台湖床；
  //   否则 hNat*smoothstep(0,20,dW) 会把湖岸外 0–20 m 从 0 起坡，在 40.9 m 湖床外挖出环沟。
  const riverBuckets = new Map();
  for (const wp of waterHi) {
    if (!wp.river) continue;
    const p = wp.p;
    for (let i = 0; i + 3 < p.length; i += 2) addSegment(riverBuckets, p[i], p[i + 1], p[i + 2], p[i + 3], {});
  }
  const CORRIDOR = 20, BLEND_HI = 60;
  const dNat = (x, z) => {
    const hNat = Math.max(0, refS(x, z) - Y0);
    const dW = minDist(riverBuckets, x, z, 1, CORRIDOR);
    if (dW >= CORRIDOR) return hNat;
    if (dW <= 0) return 0;
    return hNat * smoothstep(0, CORRIDOR, dW);
  };
  // 街区道路桶：保留 w，按“边距 = 距离 - 半幅”判定（flat = 半幅 + 2 m，blend 15 m）
  const dRoadBuckets = new Map();
  for (const r of data.roads || []) {
    if (r.w < 3.5) continue;
    for (let i = 0; i + 3 < r.p.length; i += 2) addSegment(dRoadBuckets, r.p[i], r.p[i + 1], r.p[i + 2], r.p[i + 3], { w: r.w, c: r.c });
  }
  function nearestDistrictRoad(x, z) {
    const cx = Math.floor(x / CELL), cz = Math.floor(z / CELL);
    let best = 1e9, bx = x, bz = z, bw = 8;
    for (let ox = -1; ox <= 1; ox++) for (let oz = -1; oz <= 1; oz++) {
      const arr = dRoadBuckets.get(keyOf(cx + ox, cz + oz)); if (!arr) continue;
      for (const s of arr) {
        const ddx = s.x2 - s.x1, ddz = s.z2 - s.z1, L2 = ddx * ddx + ddz * ddz;
        let t = L2 > 0 ? ((x - s.x1) * ddx + (z - s.z1) * ddz) / L2 : 0; t = t < 0 ? 0 : t > 1 ? 1 : t;
        const qx = s.x1 + ddx * t, qz = s.z1 + ddz * t, edge = Math.hypot(x - qx, z - qz) - s.w / 2;
        if (edge < best) { best = edge; bx = qx; bz = qz; bw = s.w; }
      }
    }
    return { edge: best, tx: bx, tz: bz, w: bw };
  }
  // 街区建筑桶（质心 220 m 桶；逐节点只判同桶/邻桶）
  const dBldBuckets = new Map();
  for (const b of data.buildings || []) {
    const p = b.p, n = p.length / 2; let sx = 0, sz = 0, bx0 = 1e9, bx1 = -1e9, bz0 = 1e9, bz1 = -1e9;
    for (let i = 0; i < p.length; i += 2) { sx += p[i]; sz += p[i + 1]; bx0 = Math.min(bx0, p[i]); bx1 = Math.max(bx1, p[i]); bz0 = Math.min(bz0, p[i + 1]); bz1 = Math.max(bz1, p[i + 1]); }
    const cx = sx / n, cz = sz / n;
    if (bx1 < H0 - 10 || bx0 > HX1 + 10 || bz1 < HZ0 - 10 || bz0 > HZ1 + 10) continue;
    let ty = dNat(cx, cz), tn = 1; for (let i = 0; i < p.length; i += 2) { ty += dNat(p[i], p[i + 1]); tn++; }
    bucketAdd(dBldBuckets, Math.floor(cx / CELL), Math.floor(cz / CELL), { p, bb: [bx0 - 6, bz0 - 6, bx1 + 6, bz1 + 6], ty: ty / tn });
  }
  function nearestDistrictBld(x, z) {
    const cx = Math.floor(x / CELL), cz = Math.floor(z / CELL);
    let best = 1e9, ty = 0;
    for (let ox = -1; ox <= 1; ox++) for (let oz = -1; oz <= 1; oz++) {
      const arr = dBldBuckets.get(keyOf(cx + ox, cz + oz)); if (!arr) continue;
      for (const b of arr) {
        if (x < b.bb[0] || x > b.bb[2] || z < b.bb[1] || z > b.bb[3]) continue;
        const d = polyDist(x, z, b.p); if (d < best) { best = d; ty = b.ty; }
      }
    }
    return { d: best, ty };
  }
  const hiH = new Float32Array(HN);
  const BW = 15, BLD_FLAT = 1.0, BLD_BLEND = 4.0;
  // C5a 地标局部台地（R32「跟随真实台地标高，逐个定 pad 标高」）：
  //   · 仅山顶景区/博物馆这类建筑与广场模型本身自带大面积平广场（caideng 模型广场 r=52 m、cldmuseum 前广场 66×46 m）；
  //   · 台地标高 = 参考 DEM 在地标中心的真实高程；半径只覆盖模型落地 + check-ground 0.6r 校验圈，边缘 10–14 m 堡坎过渡；
  //   · 其余三处（salt / wangyemiao / zilaostreet）不压平，由台基/沿街自适应当前真实地形。
  const LM_TERRACE = [
    { id: 'caideng', x: -3772, z: 451, r: 68, blend: 14, base: Math.max(P.LAND_FLOOR, Math.round((refS(-3772, 451) - Y0) * 10) / 10) },
    { id: 'cldmuseum', x: -3759, z: 623, r: 45, blend: 10, base: Math.max(P.LAND_FLOOR, Math.round((refS(-3759, 623) - Y0) * 10) / 10) },
  ];
  let hiWater = 0, hiLake = 0, hiRoad = 0, hiBld = 0, hiMax = 0, hiMin = 99;
  for (let j = 0; j < hnz; j++) {
    for (let i = 0; i < hnx; i++) {
      const x = H0 + i * hdx, z = HZ0 + j * hdz, idx = j * hnx + i;
      const wp = inWaterKind(x, z);
      let hh;
      if (wp) { hh = wp.river ? 0 : wp.bedRel; if (wp.river) hiWater++; else hiLake++; }
      else {
        hh = dNat(x, z);
        const nr = nearestDistrictRoad(x, z);
        const wR = nr.edge <= 2.0 ? 0 : nr.edge >= 2.0 + BW ? 1 : smoothstep(2.0, 2.0 + BW, nr.edge);
        if (wR < 1) { hh = hh * wR + dNat(nr.tx, nr.tz) * (1 - wR); hiRoad++; }
        const nb = nearestDistrictBld(x, z);
        const wB = nb.d <= BLD_FLAT ? 0 : nb.d >= BLD_BLEND ? 1 : smoothstep(BLD_FLAT, BLD_BLEND, nb.d);
        if (wB < 1) { hh = hh * wB + nb.ty * (1 - wB); hiBld++; }
        hh = Math.max(P.LAND_FLOOR, hh);
      }
      // C5a 地标局部台地：覆盖道路/建筑压平结果，台地外按 blend 平滑回真实地形
      for (const lt of LM_TERRACE) {
        const d = Math.hypot(x - lt.x, z - lt.z);
        if (d <= lt.r) hh = lt.base;
        else if (d < lt.r + lt.blend) { const t = smoothstep(lt.r, lt.r + lt.blend, d); hh = lt.base * (1 - t) + hh * t; }
      }
      // 窗口边界 60 m 与 55 m 底图混合（边界节点 == 底图对角采样，保证无缝）
      const edge = Math.min(x - H0, HX1 - x, z - HZ0, HZ1 - z);
      if (edge < BLEND_HI) { const t = smoothstep(0, BLEND_HI, edge); hh = baseSampleH(x, z) * (1 - t) + hh * t; }
      if (!Number.isNaN(hiWaterVal[idx])) {
        hh = hiWaterVal[idx];
        // R33 P1：小湖 1 格掩膜会把湖岸外 1 格对角节点也压成湖床；多边形外节点保留为岸坡（相对参考削低 ≤4.9 m），
        // 避免在 10 m 格尺度上形成 5 m 以上的环沟断坎；多边形内节点仍严格等于本地水面值。
        if (hh > 0 && !inWaterKind(x, z)) {
          const refRel = Math.max(0, refS(x, z) - Y0);
          if (refRel - hh > 4.9) hh = refRel - 4.9;
        }
      }
      hiH[idx] = q10(hh);
      if (hiH[idx] > hiMax) hiMax = hiH[idx]; if (hiH[idx] < hiMin) hiMin = hiH[idx];
    }
  }
  // R33 P1 断言：本地高台湖（彩灯公园湖）湖外 25 m、台地圈外的岸坡不得被挖沟：
  //   要求 min >= 35 m（湖床 40.9 - 约 5 m）且相对参考最大削低 <= 5 m；否则直接 throw，阻止带病数据入库。
  const lakeShore = { n: 0, min: 1e9, minAt: null, maxDrop: 0, maxDropAt: null, minRef: 1e9 };
  for (const wp of waterHi) {
    if (wp.river || !wp.intersects) continue;
    for (let j = 0; j < hnz; j++) for (let i = 0; i < hnx; i++) {
      const x = H0 + i * hdx, z = HZ0 + j * hdz;
      if (inRect(x, z, wp) && pointInPoly(x, z, wp.p)) continue;
      const dEdge = polyDist(x, z, wp.p); if (dEdge > 25) continue;
      if (LM_TERRACE.some((lt) => Math.hypot(x - lt.x, z - lt.z) <= lt.r + lt.blend)) continue;
      const hh = hiH[j * hnx + i], refRel = Math.max(0, refS(x, z) - Y0), drop = refRel - hh;
      lakeShore.n++;
      if (hh < lakeShore.min) { lakeShore.min = hh; lakeShore.minAt = [+x.toFixed(1), +z.toFixed(1)]; }
      if (refRel < lakeShore.minRef) lakeShore.minRef = refRel;
      if (drop > lakeShore.maxDrop) { lakeShore.maxDrop = drop; lakeShore.maxDropAt = [+x.toFixed(1), +z.toFixed(1)]; }
    }
  }
  lakeShore.min = +lakeShore.min.toFixed(1); lakeShore.maxDrop = +lakeShore.maxDrop.toFixed(1); lakeShore.minRef = +lakeShore.minRef.toFixed(1);
  if (lakeShore.n > 0 && (lakeShore.min < 35 || lakeShore.maxDrop > 5)) {
    throw new Error(`terrainHi 湖岸环异常：n=${lakeShore.n} min=${lakeShore.min} m (${lakeShore.minAt}) 最大削低=${lakeShore.maxDrop} m (${lakeShore.maxDropAt})，要求 min>=35 且削低<=5`);
  }
  const qh = new Int16Array(HN); for (let i = 0; i < HN; i++) qh[i] = Math.round(hiH[i] * 10);
  data.terrainHi = {
    id: 'model-district', ref: 'tools/district-dem-ref.json', source: ref.source?.name || 'AWS Terrain Tiles z15',
    y0: Y0, corridorM: CORRIDOR, blendM: BLEND_HI, marginM: ref.marginM || 120,
    x0: +H0.toFixed(3), z0: +HZ0.toFixed(3), dx: +hdx.toFixed(5), dz: +hdz.toFixed(5), nx: hnx, nz: hnz,
    hb: Buffer.from(qh.buffer).toString('base64'),
  };
  hiInfo = { x0: H0, z0: HZ0, x1: HX1, z1: HZ1, nx: hnx, nz: hnz, h: hiH, x2: hdx, z2: hdz, count: HN, y0: Y0, refS, hiWater, hiLake, hiRoad, hiBld, hiMin, hiMax, waterHi, lakeShore };
  console.log(`terrainHi[C5a] ${hnx}x${hnz} (${hdx.toFixed(2)} x ${hdz.toFixed(2)} m) 窗口 [${H0.toFixed(1)}, ${HZ0.toFixed(1)}]..[${HX1.toFixed(1)}, ${HZ1.toFixed(1)}] Y0=${Y0} 高密高度 ${hiMin.toFixed(1)}..${hiMax.toFixed(1)} m；水面节点 河道 ${hiWater}/湖 ${hiLake}；受路廊/建筑压平节点 ${hiRoad}/${hiBld}`);
  console.log('  terrainHi 水面: ' + waterHi.filter((w) => w.intersects && (w.river || w.lakeMed != null)).map((w) => `${w.river ? '河道' : '湖'}:${Math.round(w.area)}m²${w.river ? '' : ` ref中位=${w.lakeMed?.toFixed(1)}→bed=${w.bedRel}`}`).join(' | '));
  console.log(`  terrainHi 湖岸环（湖外 25 m、台地圈外）n=${lakeShore.n} min=${lakeShore.min} m @${JSON.stringify(lakeShore.minAt)} 最大削低=${lakeShore.maxDrop} m @${JSON.stringify(lakeShore.maxDropAt)}（参考最低 ${lakeShore.minRef} m；门槛 min>=35 / 削低<=5）`);
  console.log('  terrainHi 地标局部台地: ' + LM_TERRACE.map((lt) => `${lt.id} r=${lt.r} base=${lt.base}m`).join(' | ') + '（其余三处跟随地形，不压平）');
} else {
  delete data.terrainHi;
}
const sampleHiH = (x, z) => hiInfo ? sampleGrid(hiInfo.h, hiInfo.x0, hiInfo.z0, hiInfo.x2, hiInfo.z2, hiInfo.nx, hiInfo.nz, x, z) : null;
// ---------- 4) 地标台地（数据侧，运行时只读）----------
//   V4.0 A3 R5 口径：地标平区已在上面的自然层混合里完成（r 内 = baseNat，r..r+LM_BLEND 过渡），
//   这里只产出 landmarkPads（供运行时 PAD_BASE/PAD_CLUSTERS 与台基落位），不再改地形。
const lmPads = [];
let padStats = { on: false, changed: 0, maxCut: 0, maxFill: 0, cutOver10m: 0, nodes: 0 };
if (PAD_ON && !LEGACY) {
  for (const l of lmInfo) {
    lmPads.push({
      id: l.id, x: l.x, z: l.z, pad: !l.keepLow, r: l.keepLow ? 0 : l.r, r0: l.r, lmR: l.r,
      base: l.baseNat, maxDelta: 0, flat06: false, cluster: [],
    });
  }
  padStats = {
    on: true, changed: padAcc.nodes, changedPre: 0,
    maxCut: Math.round(padAcc.maxCut * 10) / 10, maxFill: Math.round(padAcc.maxFill * 10) / 10,
    maxBandDelta: 0, cutOver10m: padAcc.cut10, nodes: padAcc.nodes, maxDelta: 0,
  };
  console.log(`地标台地（R5 口径：r 内自然层中位数）：${lmPads.length} 处，平区节点 ${padAcc.nodes}，最大削低 ${padStats.maxCut} m，最大抬升 ${padStats.maxFill} m，削低 >10 m 节点 ${padAcc.cut10}`);
  console.log('  ' + lmPads.map((p) => `${p.id}=${p.base}(${p.pad ? `R${Math.round(p.lmR)}` : '无台地'},keepLow=${lmInfo.find((l) => l.id === p.id).keepLow})`).join(' '));
}
// C5a 街区地标：跟随真实台地标高，取消 r 圆盘压平（试点）
if (hiInfo && lmPads.length) {
  const inHi = (p) => p.x >= hiInfo.x0 && p.x <= hiInfo.x1 && p.z >= hiInfo.z0 && p.z <= hiInfo.z1;
  for (const p of lmPads) {
    if (!inHi(p)) continue;
    p.base = q10(sampleHiH(p.x, p.z)); p.pad = false; p.r = 0; p.maxDelta = 0; p.cluster = [];
  }
  if (padStats && padStats.on) padStats.districtHi = { count: lmPads.filter(inHi).length, mode: 'follow-terrain-no-flatten' };
  console.log('  C5a 街区地标跟随真实台地标高（不整平；caideng/cldmuseum 另设局部山顶台地 LM_TERRACE）: ' + lmPads.filter(inHi).map((p) => `${p.id}=${p.base}`).join(' '));
}
// 建筑基底高程 b.y：水掩膜前的地形（仅当水掩膜把建筑脚下削低 >0.3 m 时写入；游戏里配堡坎基座）
const bilinear = (arr, x, z) => {
  let fx = (x - x0) / dx, fz = (z - z0) / dz;
  fx = Math.max(0, Math.min(nx - 1.001, fx)); fz = Math.max(0, Math.min(nz - 1.001, fz));
  const ix = Math.floor(fx), iz = Math.floor(fz), tx = fx - ix, tz = fz - iz, i0 = iz * nx + ix, i1 = i0 + nx;
  const a = arr[i0] + (arr[i0 + 1] - arr[i0]) * tx, b = arr[i1] + (arr[i1 + 1] - arr[i1]) * tx;
  return a + (b - a) * tz;
};
let bAdjusted = 0, bDeleted = 0;
if (!LEGACY && !KEEP_BLD && districtHiOn && hiInfo) {
  // C2：街区高密地形下的逐栋 b.y 重算（只改建筑基座高程，不改 terrainHi）：
  //   旧 b.y 来自 55 m 时代水掩膜前的自然面，套在 C5a 10 m 地形上会悬空/掩埋（实测旧值最大高于新地形 10.2 m）。
  //   规则同旧口径：实际落位面（建筑压平后的 10 m hi 均值）比参考自然面低 >0.3 m 时，b.y = 参考自然面 footprint 均值；
  //   否则删除旧 b.y，由运行时按逐栋 tMax 采样落位（cluster-geometry buildingTerrRange）。
  //   规则同旧口径：仅临水（距 waterHi 多边形 ≤25 m，覆盖河道 20 m 过渡廊与湖岸）且实际落位面（建筑压平后的 10 m hi 均值）
//   比参考自然面低 >0.3 m 时，b.y = 参考自然面 footprint 均值；窗口边缘与 55 m 底图的 60 m 混合带不写 b.y（否则会凭空抬成 20 m 悬空）；
//   其余旧 b.y 一律删除，由运行时按逐栋 tMax 采样落位（cluster-geometry buildingTerrRange）。
  const bldWaterHi = hiInfo.waterHi.filter((wp) => wp && wp.p);
  for (const b of data.buildings || []) {
    const p = b.p; let sx = 0, sz = 0; const n = p.length / 2;
    for (let i = 0; i < p.length; i += 2) { sx += p[i]; sz += p[i + 1]; }
    const cx = sx / n, cz = sz / n;
    if (!(cx >= hiInfo.x0 && cx <= hiInfo.x1 && cz >= hiInfo.z0 && cz <= hiInfo.z1)) continue;
    const nearWater = bldWaterHi.some((wp) => polyDist(cx, cz, wp.p) <= 25);
    let keep = false;
    if (nearWater) {
      let fSum = sampleHiH(cx, cz), nSum = Math.max(P.LAND_FLOOR, hiInfo.refS(cx, cz) - hiInfo.y0), cnt = 1;
      for (let i = 0; i < p.length; i += 2) {
        fSum += sampleHiH(p[i], p[i + 1]);
        nSum += Math.max(P.LAND_FLOOR, hiInfo.refS(p[i], p[i + 1]) - hiInfo.y0);
        cnt++;
      }
      const yFinal = fSum / cnt, yNat = nSum / cnt;
      if (yFinal - yNat < -0.3) { b.y = Math.round(yNat * 10) / 10; bAdjusted++; keep = true; }
    }
    if (!keep && b.y !== undefined) { delete b.y; bDeleted++; }
  }
  console.log(`building base y adjusted (plinth, hi): ${bAdjusted} set / ${bDeleted} stale removed`);
} else if (!LEGACY && !KEEP_BLD && !districtHiOn) for (const b of data.buildings || []) {
  const p = b.p; let sx = 0, sz = 0; const n = p.length / 2;
  for (let i = 0; i < p.length; i += 2) { sx += p[i]; sz += p[i + 1]; }
  const cx = sx / n, cz = sz / n;
  const yp = Math.round(bilinear(hPre, cx, cz) * 10) / 10, yc = Math.round(bilinear(h, cx, cz) * 10) / 10;
  // R6/进度 41：b.y 对齐 footprint natT 均值（同 bldBuckets 目标高程 & 闸门 hRef），
  // 不再取格点 hPre 双线性——55 m 网格下小建筑平区抓不住节点，hPre 会被路廊/台地混高数米。
  if (yc - yp < -0.3) {
    let ny = natT(cx, cz), nc = 1;
    for (let i = 0; i < p.length; i += 2) { ny += natT(p[i], p[i + 1]); nc++; }
    b.y = Math.round((ny / nc) * 10) / 10; bAdjusted++;
  } else if (b.y !== undefined) delete b.y;
}
if (!(districtHiOn && hiInfo)) console.log('building base y adjusted (plinth):', bAdjusted, KEEP_BLD ? '(保持建筑数据不变)' : '');
let slopeMax = 0;
for (let iz = 0; iz < nz - 1; iz++) for (let ix = 0; ix < nx - 1; ix++) {
  const a = h[iz * nx + ix], b = h[iz * nx + ix + 1];
  const sl = Math.abs(a - b) / dx; if (sl > slopeMax) slopeMax = sl;
}
// Int16 0.1 m 量化 + base64（比 JSON 数组省 ~55%）
const q = new Int16Array(N);
for (let i = 0; i < N; i++) q[i] = Math.round(h[i] * 10);
data.terrain = { x0, z0, dx: Math.round(dx * 100) / 100, dz: Math.round(dz * 100) / 100, nx, nz, hb: Buffer.from(q.buffer).toString('base64') };
// V4.0 A3：地标台地随地形一起写回数据，运行时只读（不再改 TERR.h）
if (lmPads.length) {
  data.landmarkPads = lmPads.map((p) => ({ id: p.id, x: p.x, z: p.z, pad: !!p.pad, r: Math.round(p.r * 10) / 10, r0: Math.round(p.r0 * 10) / 10, lmR: p.lmR, base: p.base, maxDelta: p.maxDelta, flat06: !!p.flat06, cluster: p.cluster }));
  data.padStats = padStats;
} else { delete data.landmarkPads; delete data.padStats; }
const outFile = process.env.ZG_T_OUT || 'game-data.json';
fs.writeFileSync(path.join(dataDir, outFile), JSON.stringify(data));
console.log(`terrain ${nx}x${nz}: flat(h<0.05) ${(flatNodes / N * 100).toFixed(1)}% / raised ${(raisedNodes / N * 100).toFixed(1)}% / terrace-only ${(terNodes / N * 100).toFixed(1)}% / max hill ${maxMasked.toFixed(1)} m / max H ${maxH.toFixed(1)} m / max slope ${(slopeMax * 100).toFixed(1)}%`);
console.log(`红圈片区节点 ${coreTot}: h<0.05 ${(coreZero / coreTot * 100).toFixed(1)}%  h<1m ${(coreLow / coreTot * 100).toFixed(1)}%  (旧值约 96% 压平为 0)`);
console.log(`landmarks base (natural median in r; R5 口径): ` + lmInfo.map((l) => `${l.id}=${l.baseNat}`).join(' '));
console.log(outFile, (fs.statSync(path.join(dataDir, outFile)).size / 1048576).toFixed(2), 'MB');
