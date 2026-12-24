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
import { LANDMARKS, ZILIUJING_ZONE } from './landmarks.mjs';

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
  BASE_DROP: envN('ZG_T_BASE_DROP', 7),   // 基准面下调：让河岸/平原从 0 m 抬成 1–7 m 缓坡（消除大片 0 m 干地，压平率降口径后 ≤40%）
  WAT_EDGE: envN('ZG_T_WATEDGE', 0.1),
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
const inWaterPoly = (x, z) => { for (const wp of waterPolys) { if (x < wp.bb[0] || x > wp.bb[2] || z < wp.bb[1] || z > wp.bb[3]) continue; if (pointInPoly(x, z, wp.p)) return true; } return false; };
// V3.8.1 水面掩膜（修 R3 P0）：只对水域多边形本身清零，不做 w/2+40 m 水平走廊、不削沿岸山体
//   ZG_T_WATMASK=cell（默认）：与 water 多边形相交的网格单元 4 角节点清零（膨胀半格）
//   ZG_T_WATMASK=poly：只把落在 water 多边形内的节点清零
const WAT_MASK_MODE = process.env.ZG_T_WATMASK || 'cell';
const waterMask = new Uint8Array(N);
const waterCore = new Uint8Array(N);   // 节点落在 water 多边形内部（真正水面）
{
  const mark = (ix, iz) => { if (ix >= 0 && ix < nx && iz >= 0 && iz < nz) waterMask[iz * nx + ix] = 1; };
  for (const wp of waterPolys) {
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
// 地标中心的台地高度（压平区内广场取这个高度，保持水平）
const lmInfo = LANDMARKS.map((l) => ({ ...l, tC: terraceAt(l.x, l.z) }));

// 建筑脚下保护：建筑轮廓中心所在单元格的 4 个角节点不参与水掩膜（避免河岸建筑被削平/降幅 >1 m）
const bProtect = new Uint8Array(N);
for (const b of data.buildings || []) {
  const p = b.p; let sx = 0, sz = 0; const n = p.length / 2;
  for (let i = 0; i < p.length; i += 2) { sx += p[i]; sz += p[i + 1]; }
  const fx = Math.max(0, Math.min(nx - 1.001, (sx / n - x0) / dx)), fz = Math.max(0, Math.min(nz - 1.001, (sz / n - z0) / dz));
  const ix = Math.floor(fx), iz = Math.floor(fz);
  bProtect[iz * nx + ix] = 1; bProtect[iz * nx + ix + 1] = 1; bProtect[(iz + 1) * nx + ix] = 1; bProtect[(iz + 1) * nx + ix + 1] = 1;
}

// ---------- 3) 逐格点 ----------
const h = new Float32Array(N);
const hPre = new Float32Array(N);   // 不参与水掩膜的陆地地形（建筑基底高程 b.y 取自此）
const hpNoLm = new Float32Array(N); // V4.0 A3：不含地标压平影响的陆地地形（地标台地高程取此，避免 terraceAt=0 的 0 m 圆盘）
const noPad = new Uint8Array(N);    // V4.0 A3：水域节点不参与台地（台地不许填水）
let flatNodes = 0, raisedNodes = 0, terNodes = 0, maxH = 0, maxMasked = 0;
let coreTot = 0, coreZero = 0, coreLow = 0;      // 红圈片区平面率
const maskStat = new Float32Array(N);
for (let iz = 0; iz < nz; iz++) {
  for (let ix = 0; ix < nx; ix++) {
    const x = x0 + ix * dx, z = z0 + iz * dz;
    const idx = iz * nx + ix;
    // ---- 自然地形保留遮罩 m（1 自然，0 压平）----
    const natural = Math.max(0, sampleRaw(x, z) - BASE);
    let nearEdge = false;
    if (waterCore[idx] === 1) nearEdge = true;
    else if (waterMask[idx] === 1) nearEdge = P.EDGE_D <= 0 ? true : minDist(watBuckets, x, z, Math.ceil(P.EDGE_D / CELL) + 2, P.EDGE_D) <= P.EDGE_D;
    const forcedWater = !LEGACY && nearEdge && natural <= P.BANK_MAX;
    let m = 1;
    {
      const dR = minDist(segBuckets, x, z, SPAN_ROAD, P.ROAD_BLEND);
      if (dR < P.ROAD_FLAT) m = 0; else if (dR < P.ROAD_BLEND) m = Math.min(m, smoothstep(P.ROAD_FLAT, P.ROAD_BLEND, dR));
      if (m > 0) {
        const cx = Math.floor(x / CELL), cz = Math.floor(z / CELL);
        let bestB = 1e9;
        for (let ox = -1; ox <= 1; ox++) for (let oz = -1; oz <= 1; oz++) {
          const arr = bldBuckets.get(keyOf(cx + ox, cz + oz)); if (!arr) continue;
          for (const b of arr) { const d = Math.hypot(x - b.cx, z - b.cz); if (d < P.BLD_FLAT) { bestB = 0; } else if (d < P.BLD_BLEND) bestB = Math.min(bestB, smoothstep(P.BLD_FLAT, P.BLD_BLEND, d)); }
        }
        m = Math.min(m, bestB);
      }
      if (m > 0) {
        const dW = minDist(watBuckets, x, z, Math.ceil(P.WAT_BLEND / CELL) + 1, P.WAT_BLEND);
        if (dW < P.WAT_FLAT) m = 0; else if (dW < P.WAT_BLEND) m = Math.min(m, smoothstep(P.WAT_FLAT, P.WAT_BLEND, dW));
      }
    }
    const mBase = m;   // V4.0 A3：地标影响前的自然保留权重（用于 hpNoLm）
    let lmFlat = false, lmT = 0, nearRim = 1, nearLmT = 0, lmD = 1e9;
    for (const l of lmInfo) {
      const d = Math.hypot(x - l.x, z - l.z);
      if (d < l.r) { m = 0; lmFlat = true; lmT = l.tC; nearRim = 0; nearLmT = l.tC; lmD = d; break; }
      if (d < l.r + P.LM_BLEND) {
        const w = smoothstep(l.r, l.r + P.LM_BLEND, d); // 0 在地标边缘 → 1 在过渡带外
        m = Math.min(m, w);
        if (w < nearRim) { nearRim = w; nearLmT = l.tC; }
      }
    }
    maskStat[idx] = m;
    // 陆地高程（含水掩膜前/后两套：hp = 供水前地形，建筑基底用）
    let hp;
    if (lmFlat) hp = lmT;
    else {
      const t = terraceAt(x, z);
      hp = Math.max(natural * m, t);
      if (nearRim < 1) hp = nearLmT * (1 - nearRim) + hp * nearRim;
      if (hp > 0 && natural * m <= 0.05 && t > 0.05) terNodes++;
    }
    if (!lmFlat && x > -6000 && hp < P.LAND_FLOOR) hp = P.LAND_FLOOR;
    hp = Math.round(hp * 10) / 10;
    hPre[idx] = hp;
    {   // V4.0 A3：不含地标压平影响的陆地地形（地标台地高程取此）
      let v = Math.max(natural * mBase, terraceAt(x, z));
      if (x > -6000 && v < P.LAND_FLOOR) v = P.LAND_FLOOR;
      hpNoLm[idx] = v;
    }
    let hh;
    // 地标 r40 核心区最优先（r40 高差 ≤1 m）；r40 以外水域多边形优先（公园湖面不被台地埋掉）
    if (forcedWater && !(lmFlat && lmD < 40)) hh = waterCore[idx] ? 0 : P.WAT_EDGE;   // 水面内 0；仅网格相交的岸角节点给 0.1
    else hh = hp;
    h[idx] = hh;
    noPad[idx] = (hh < 0.05 || forcedWater) ? 1 : 0;
    if (hh < 0.05) flatNodes++; else raisedNodes++;
    if (hh > maxH) maxH = hh;
    if (natural * m > maxMasked) maxMasked = natural * m;
    if (x >= ZILIUJING_ZONE.minX && x <= ZILIUJING_ZONE.maxX && z >= ZILIUJING_ZONE.minZ && z <= ZILIUJING_ZONE.maxZ) {
      coreTot++; if (hh < 0.05) coreZero++; if (hh < 1.0) coreLow++;
    }
  }
}
// ---------- 4) 地标台地（V4.0 A3：由运行时移到数据侧，运行时不再改地形）----------
// 口径：
//   · 台地高程 = 地标中心「不含地标压平」的陆地地形（hpNoLm：自然地形 × 道路/建筑/水系保留权重 与 河谷台地取大），
//     既不是原始 DEM（会把河谷台地抬回 35–62 m），也不是 terraceAt（会得到 0 m 圆盘，R4）；
//   · 相邻地标（中心距 < 260 m）并簇**共用高程**（避免两个台地互相压平、0.6r 处仍差 2.9 m）；
//   · 平区半径按**每个地标**取 0.6r + PAD_MARGIN（55 m 格距下保证 0.6r 处采样全落在平区），
//     不再用「簇半径 = 成员到簇中心距离 + 0.6r + 80」（R5 判运行时削山 444 节点 / 最大 −62.8 m）；
//   · 节点落在多个平区时取**最近地标**；平区外 PAD_BLEND 米做 smoothstep 过渡，过渡以台地前地形为起点；
//   · 同时改 h 与 hPre，避免建筑基底 b.y 因台地产生多余堡坎。
// 开关：ZG_T_PAD=0 关闭（用于与旧数据对比）；ZG_T_LEGACY=1 时不处理。
const PAD_BLEND = envN('ZG_T_PAD_BLEND', 45);
const PAD_MARGIN = envN('ZG_T_PAD_MARGIN', 80);
const PAD_ON = process.env.ZG_T_PAD !== '0';
const lmPads = [];
let padStats = { on: false, changed: 0, maxCut: 0, maxFill: 0, cutOver10m: 0, nodes: 0 };
if (PAD_ON && !LEGACY) {
  const bil = (arr, x, z) => {
    let fx = (x - x0) / dx, fz = (z - z0) / dz;
    fx = Math.max(0, Math.min(nx - 1.001, fx)); fz = Math.max(0, Math.min(nz - 1.001, fz));
    const ix = Math.floor(fx), iz = Math.floor(fz), tx = fx - ix, tz = fz - iz, i0 = iz * nx + ix, i1 = i0 + nx;
    const a = arr[i0] + (arr[i0 + 1] - arr[i0]) * tx, b = arr[i1] + (arr[i1 + 1] - arr[i1]) * tx;
    return a + (b - a) * tz;
  };
  // ① 每地标：台地高程 = **地标自身半径 r 内**、非水域节点的台地前实际地形 h 的中位数
  //    （用实际地形而不是陆地值 hpNoLm：河畔/水中地标不会被周边山体拉高；用中位数而不是中心点：抗偏）
  //    若 r 内非水域节点不足 30%（地标落在河道/湖面里）→ 不做台地，base 取中心实际高程（与 V3.8 行为一致）
  const PAD_MAX_DELTA = envN('ZG_T_PAD_MAXDELTA', 12);   // 平区内允许的最大 |Δ|，超出则缩小平区
  const vals = [];
  const hAt = (x, z) => {
    const ix = Math.max(0, Math.min(nx - 1, Math.round((x - x0) / dx)));
    const iz = Math.max(0, Math.min(nz - 1, Math.round((z - z0) / dz)));
    return h[iz * nx + ix];
  };
  for (const l of LANDMARKS) {
    const R0 = l.r * 0.6 + PAD_MARGIN;
    vals.length = 0; let tot = 0;
    for (let iz = 0; iz < nz; iz++) for (let ix = 0; ix < nx; ix++) {
      const x = x0 + ix * dx, z = z0 + iz * dz;
      if (Math.hypot(x - l.x, z - l.z) > l.r) continue;
      tot++;
      if (!noPad[iz * nx + ix]) vals.push(h[iz * nx + ix]);
    }
    const landFrac = tot ? vals.length / tot : 0;
    vals.sort((a, b) => a - b);
    const med = vals.length ? vals[vals.length >> 1] : hAt(l.x, l.z);
    lmPads.push({ id: l.id, x: l.x, z: l.z, lmR: l.r, R: R0, R0, base: med, landFrac, cluster: [] });
  }
  // ② 并簇：中心距 <260 m 共用高程（成员中位数取平均，避免两个台地互相压平、0.6r 处仍差 2.9 m）
  const clusters = [];
  for (const p of lmPads) {
    let c = clusters.find((k) => Math.hypot(k.x - p.x, k.z - p.z) < 260);
    if (!c) { c = { x: p.x, z: p.z, members: [] }; clusters.push(c); }
    c.members.push(p);
  }
  for (const c of clusters) {
    const base = c.members.reduce((a, p) => a + p.base, 0) / c.members.length;
    for (const p of c.members) { p.base = Math.round(base * 10) / 10; p.cluster = c.members.map((m) => m.id); }
  }
  // ③ 收缩：平区内 |h−base| 超过 PAD_MAX_DELTA 时按 20 m 步长缩小平区（不小于 0.6r + 20 m），
  //    缩不下来的高差交给运行时地标台基（堡坎）承担，避免 R5 那种大削山 / 大填方
  for (const p of lmPads) {
    if (p.landFrac < 0.3) {   // 地标落在河道/湖面里：不做台地，保持中心实际高程（与 V3.8 一致），后续由运行时台基处理
      p.base = Math.round(hAt(p.x, p.z) * 10) / 10; p.pad = false; p.R = 0; p.maxDelta = 0; p.flat06 = false;
      continue;
    }
    let md = 0;
    for (;;) {
      md = 0;
      for (let iz = 0; iz < nz; iz++) for (let ix = 0; ix < nx; ix++) {
        const x = x0 + ix * dx, z = z0 + iz * dz;
        if (!noPad[iz * nx + ix] && Math.hypot(x - p.x, z - p.z) <= p.R) md = Math.max(md, Math.abs(h[iz * nx + ix] - p.base));
      }
      if (md <= PAD_MAX_DELTA || p.R <= p.lmR * 0.6 + 20) break;
      p.R -= 20;
    }
    p.maxDelta = Math.round(md * 10) / 10;
    p.pad = md <= PAD_MAX_DELTA;          // 缩到最小仍超限 → 不做台地，完全交给运行时台基（堡坎）
    if (!p.pad) { p.R = 0; }
    p.flat06 = p.pad && p.R >= p.lmR * 0.6 + PAD_MARGIN;
  }
  const h0 = Float32Array.from(h), hp0 = Float32Array.from(hPre);
  const flat = new Uint8Array(N);
  let changed = 0, changedPre = 0, maxCut = 0, maxFill = 0, maxBand = 0, cut10 = 0, nodes = 0;
  for (let iz = 0; iz < nz; iz++) for (let ix = 0; ix < nx; ix++) {
    const x = x0 + ix * dx, z = z0 + iz * dz, k = iz * nx + ix;
    let best = -1, bd = 1e9;
    for (let i = 0; i < lmPads.length; i++) {
      const p = lmPads[i]; if (!p.pad) continue;
      const d = Math.hypot(x - p.x, z - p.z);
      if (d <= p.R && d < bd) { bd = d; best = i; }
    }
    if (best >= 0) {
      if (noPad[k]) continue;   // 水域节点不填
      flat[k] = 1; nodes++;
      const base = lmPads[best].base, before = h[k];
      if (Math.abs(before - base) > 0.01) {
        const dlt = before - base;
        if (dlt > 0) { if (dlt > maxCut) maxCut = dlt; if (dlt > 10) cut10++; } else if (-dlt > maxFill) maxFill = -dlt;
        h[k] = base; changed++;
        if (Math.abs(hPre[k] - base) > 0.01) { hPre[k] = base; changedPre++; }
      }
      continue;
    }
    // 过渡带：最近地标优先；单节点改动同样受 PAD_MAX_DELTA 约束
    // （否则 smoothstep 在陡坡上会产生远超平区口径的落差——实测 hb 最大差 14.5 m 就是这么来的）
    let tb = -1, td = 1e9;
    for (let i = 0; i < lmPads.length; i++) {
      const p = lmPads[i]; if (!p.pad) continue;
      const d = Math.hypot(x - p.x, z - p.z);
      if (d > p.R && d <= p.R + PAD_BLEND && d < td) { td = d; tb = i; }
    }
    if (tb < 0) continue;
    const p = lmPads[tb], t = (td - p.R) / PAD_BLEND, sm = t * t * (3 - 2 * t);
    const clampD = (v, from) => { const dl = v - from; return dl > PAD_MAX_DELTA ? from + PAD_MAX_DELTA : dl < -PAD_MAX_DELTA ? from - PAD_MAX_DELTA : v; };
    const nh = clampD(p.base + (h0[k] - p.base) * sm, h0[k]);
    const nhp = clampD(p.base + (hp0[k] - p.base) * sm, hp0[k]);
    if (Math.abs(nh - h[k]) > 0.01) { const dl = Math.abs(nh - h0[k]); if (dl > maxBand) maxBand = dl; h[k] = nh; changed++; }
    if (Math.abs(nhp - hPre[k]) > 0.01) { hPre[k] = nhp; changedPre++; }
  }
  padStats = { on: true, changed, changedPre, maxCut: Math.round(maxCut * 10) / 10, maxFill: Math.round(maxFill * 10) / 10, maxBandDelta: Math.round(maxBand * 10) / 10, cutOver10m: cut10, nodes, maxDelta: Math.round(PAD_MAX_DELTA * 10) / 10 };
  console.log(`地标台地：${lmPads.length} 处，平区节点 ${nodes}，h 改动 ${changed}（hPre 改动 ${changedPre}），最大削低 ${padStats.maxCut} m，最大抬升 ${padStats.maxFill} m，过渡带最大改动 ${padStats.maxBandDelta} m，削低 >10 m 的节点 ${cut10}`);
  console.log('  ' + lmPads.map((p) => `${p.id}=${p.base}(${p.pad ? `R${Math.round(p.R)}/R0${Math.round(p.R0)},Δ${p.maxDelta}${p.flat06 ? '' : ',收缩'}` : `无台地,Δ${p.maxDelta}`})`).join(' '));
}
// 建筑基底高程 b.y：水掩膜前的地形（仅当水掩膜把建筑脚下削低 >0.3 m 时写入；游戏里配堡坎基座）
const bilinear = (arr, x, z) => {
  let fx = (x - x0) / dx, fz = (z - z0) / dz;
  fx = Math.max(0, Math.min(nx - 1.001, fx)); fz = Math.max(0, Math.min(nz - 1.001, fz));
  const ix = Math.floor(fx), iz = Math.floor(fz), tx = fx - ix, tz = fz - iz, i0 = iz * nx + ix, i1 = i0 + nx;
  const a = arr[i0] + (arr[i0 + 1] - arr[i0]) * tx, b = arr[i1] + (arr[i1 + 1] - arr[i1]) * tx;
  return a + (b - a) * tz;
};
let bAdjusted = 0;
if (!LEGACY) for (const b of data.buildings || []) {
  const p = b.p; let sx = 0, sz = 0; const n = p.length / 2;
  for (let i = 0; i < p.length; i += 2) { sx += p[i]; sz += p[i + 1]; }
  const cx = sx / n, cz = sz / n;
  const yp = Math.round(bilinear(hPre, cx, cz) * 10) / 10, yc = Math.round(bilinear(h, cx, cz) * 10) / 10;
  if (yc - yp < -0.3) { b.y = yp; bAdjusted++; } else if (b.y !== undefined) delete b.y;
}
console.log('building base y adjusted (plinth):', bAdjusted);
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
  data.landmarkPads = lmPads.map((p) => ({ id: p.id, x: p.x, z: p.z, pad: !!p.pad, r: Math.round(p.R * 10) / 10, r0: Math.round(p.R0 * 10) / 10, lmR: p.lmR, base: p.base, maxDelta: p.maxDelta, flat06: !!p.flat06, cluster: p.cluster }));
  data.padStats = padStats;
} else { delete data.landmarkPads; delete data.padStats; }
const outFile = process.env.ZG_T_OUT || 'game-data.json';
fs.writeFileSync(path.join(dataDir, outFile), JSON.stringify(data));
console.log(`terrain ${nx}x${nz}: flat(h<0.05) ${(flatNodes / N * 100).toFixed(1)}% / raised ${(raisedNodes / N * 100).toFixed(1)}% / terrace-only ${(terNodes / N * 100).toFixed(1)}% / max hill ${maxMasked.toFixed(1)} m / max H ${maxH.toFixed(1)} m / max slope ${(slopeMax * 100).toFixed(1)}%`);
console.log(`红圈片区节点 ${coreTot}: h<0.05 ${(coreZero / coreTot * 100).toFixed(1)}%  h<1m ${(coreLow / coreTot * 100).toFixed(1)}%  (旧值约 96% 压平为 0)`);
console.log(`landmarks terrace at center: ` + lmInfo.map((l) => `${l.id}=${l.tC.toFixed(1)}`).join(' '));
console.log('game-data.json', (fs.statSync(path.join(dataDir, 'game-data.json')).size / 1048576).toFixed(2), 'MB');