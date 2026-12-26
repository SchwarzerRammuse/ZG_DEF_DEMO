// V3.8 数据/渲染口径复算脚本（文档里的每个百分比都能由它复算，避免手填）
// 用法：node tools/check-stats.mjs           打印全部指标
//       node tools/check-stats.mjs --strict  出现未达标（四不压非 0 / 水域埋没 >2%）时退出码 1
// 指标：
//   ① 覆盖率：原型区 BOX（x −4250..−3250, z 1250..2250，1 km²）与自流井核心 CORE（x −4700..−2800, z 120..4650）
//   ② 四不压（仅街坊级填充 r≥2e9）：压路 / 压水 / 压绿 / 越界 —— 逐栋 4 角 + 中心判定
//   ③ 水域埋没：水域多边形（data.water）内 8 m 采样点地形高于该水面实际高程（waterYFor ①②③）的占比（另打印原始 h>0.15 参考）
//   ④ 地形压平率：红圈片区（ZILIUJING_ZONE）节点 h<0.05 占比（55 m 网格）
//   ⑤ 硬地：按 src/game.js buildUrbanGround 同一算法复算 18 m 铺装格（全图 + 红圈分区）
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { LANDMARKS, ZILIUJING_ZONE } from './landmarks.mjs';
import { decodeTerrain, sampleTerrain } from '../src/core/terrain.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_PATH = process.env.ZG_DATA || path.resolve(__dirname, '..', 'data', 'game-data.json');
const D = JSON.parse(fs.readFileSync(DATA_PATH, 'utf8'));
const STRICT = process.argv.includes('--strict');
const RID_BASE = 2000000000;
const BOX = { minX: -4250, maxX: -3250, minZ: 1250, maxZ: 2250 };
const CORE = { minX: -4700, maxX: -2800, minZ: 120, maxZ: 4650 };

const area = (p) => { let a = 0; for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) a += p[j] * p[i + 1] - p[i] * p[j + 1]; return Math.abs(a) / 2; };
const pts = (p) => { const o = []; for (let i = 0; i + 1 < p.length; i += 2) o.push([p[i], p[i + 1]]); return o; };
const centroid = (p) => { let sx = 0, sz = 0; const n = p.length / 2; for (let i = 0; i < p.length; i += 2) { sx += p[i]; sz += p[i + 1]; } return [sx / n, sz / n]; };
const inPoly = (x, z, flat) => { let ins = false; for (let i = 0, j = flat.length - 2; i < flat.length; j = i, i += 2) { const xi = flat[i], zi = flat[i + 1], xj = flat[j], zj = flat[j + 1]; if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) ins = !ins; } return ins; };
const bbOf = (p) => { let a = 1e9, b = -1e9, c = 1e9, d = -1e9; for (let i = 0; i < p.length; i += 2) { a = Math.min(a, p[i]); b = Math.max(b, p[i]); c = Math.min(c, p[i + 1]); d = Math.max(d, p[i + 1]); } return [a, b, c, d]; };

// ---- ① 覆盖率 ----
function cover(box) {
  let a = 0, n = 0;
  for (const b of D.buildings) { const [cx, cz] = centroid(b.p); if (cx >= box.minX && cx <= box.maxX && cz >= box.minZ && cz <= box.maxZ) { a += area(b.p); n++; } }
  const A = (box.maxX - box.minX) * (box.maxZ - box.minZ);
  return { n, km2: a / 1e6, pct: (a / A) * 100 };
}
const cvProto = cover(BOX), cvCore = cover(CORE);

// ---- ② 四不压 ----
const RB = 120; const roadHash = new Map();
const rk = (i, j) => i * 100003 + j;
function addRoadSeg(x1, z1, x2, z2, hw) {
  const i0 = Math.floor(Math.min(x1, x2) / RB), i1 = Math.floor(Math.max(x1, x2) / RB), j0 = Math.floor(Math.min(z1, z2) / RB), j1 = Math.floor(Math.max(z1, z2) / RB);
  const it = { x1, z1, x2, z2, hw };
  for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) { const k = rk(i, j); let a = roadHash.get(k); if (!a) { a = []; roadHash.set(k, a); } a.push(it); }
}
for (const r of D.roads) { if (r.tn || r.w < 4) continue; for (let i = 0; i + 3 < r.p.length; i += 2) addRoadSeg(r.p[i], r.p[i + 1], r.p[i + 2], r.p[i + 3], r.w / 2); }
function roadClearance(x, z, maxD = 80) { // 距最近车行道边缘的距离（米），>maxD 返回 maxD
  const ci = Math.floor(x / RB), cj = Math.floor(z / RB), span = Math.ceil(maxD / RB) + 1;
  let best = maxD;
  for (let i = -span; i <= span; i++) for (let j = -span; j <= span; j++) {
    const arr = roadHash.get(rk(ci + i, cj + j)); if (!arr) continue;
    for (const s of arr) { const dx = s.x2 - s.x1, dz = s.z2 - s.z1, L2 = dx * dx + dz * dz; let t = L2 > 0 ? ((x - s.x1) * dx + (z - s.z1) * dz) / L2 : 0; t = t < 0 ? 0 : t > 1 ? 1 : t; const d = Math.hypot(x - (s.x1 + dx * t), z - (s.z1 + dz * t)) - s.hw; if (d < best) best = d; }
  }
  return best;
}
const polysWithBB = (arr) => (arr || []).map((w) => ({ p: w.p, bb: bbOf(w.p) }));
const hitAny = (list, x, z) => { for (const w of list) { if (x < w.bb[0] || x > w.bb[1] || z < w.bb[2] || z > w.bb[3]) continue; if (inPoly(x, z, w.p)) return true; } return false; };
const waterP = polysWithBB(D.water), greenP = polysWithBB([...(D.greens || []), ...(D.parks || []), ...(D.forests || [])]);
const newB = D.buildings.filter((b) => b.r >= RID_BASE);
let pressRoad = 0, pressWater = 0, pressGreen = 0, outBox = 0, worst = 0, nonZero = 0;
for (const b of newB) {
  const [cx, cz] = centroid(b.p);
  const q = [...pts(b.p), [cx, cz]];
  let wr = 60, w = false, g = false;
  for (const [x, z] of q) { const c = roadClearance(x, z, 60); if (c < wr) wr = c; if (hitAny(waterP, x, z)) w = true; if (hitAny(greenP, x, z)) g = true; }
  if (wr < 2.5) { pressRoad++; worst = Math.min(worst, wr); }
  if (w) pressWater++;
  if (g) pressGreen++;
  if (cx < BOX.minX || cx > BOX.maxX || cz < BOX.minZ || cz > BOX.maxZ) outBox++;
  if (wr < 2.5 || w || g) nonZero++;
}

// ---- ③ 水域埋没 ----
const T = decodeTerrain(D.terrain, D.terrainHi);
const hi = T.hi || null;
const hiX1 = hi ? hi.x0 + (hi.nx - 1) * hi.dx : 0, hiZ1 = hi ? hi.z0 + (hi.nz - 1) * hi.dz : 0;
const inHiRect = (x, z) => !!(hi && x >= hi.x0 && x <= hiX1 && z >= hi.z0 && z <= hiZ1);
const hbBuf = Buffer.from(T.hb, 'base64');
const q16 = new Int16Array(hbBuf.buffer, hbBuf.byteOffset, hbBuf.length / 2);
const H = (i) => q16[i] / 10;
// R9：与运行时 sampleTerrain 同口径（网格三角剖分，对角线 b–c），C5a 起自动走 terrainHi 高密覆盖层。
function terrSample(x, z) { return sampleTerrain(T, x, z); }
let wTot = 0, wHi15 = 0, wHi30 = 0, wMax = 0, wpBad = 0, wpPart = 0, wpOk = 0;
// 进度 49：水域被埋改为按「该水面实际高程」判定（与 src/game.js waterYFor ①②③ 同口径），
//   否则台地湖床（nanhu 11.5 / caideng 31.9 等本地水位）全部被误判成被埋。
const WATER_Y = 0.14;
const padCl = (D.landmarkPads || []).filter((p) => p.pad && p.r > 0 && Math.abs((p.base ?? 0) - 0) >= 0).map((p) => ({ x: p.x, z: p.z, r: p.r, base: p.base }));
function waterYFor(poly) {
  const p = poly.p; let a = 1e9, b = -1e9, c = 1e9, d = -1e9, ar = 0;
  for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) { a = Math.min(a, p[i]); b = Math.max(b, p[i]); c = Math.min(c, p[i + 1]); d = Math.max(d, p[i + 1]); ar += p[j] * p[i + 1] - p[i] * p[j + 1]; }
  const n = p.length / 2; if (!n) return WATER_Y;
  const area = Math.abs(ar) / 2, small = area < 80000;
  const pts = [];
  for (let i = 0; i < p.length; i += 2) pts.push([p[i], p[i + 1]]);
  const step = Math.max(20, Math.sqrt(area) / 8);
  for (let x = a + step / 2; x < b; x += step) for (let z = c + step / 2; z < d; z += step) if (inPoly(x, z, p)) pts.push([x, z]);
  if (!pts.length) return WATER_Y;
  const ts = pts.map(([x, z]) => terrSample(x, z));
  const sorted = [...ts].sort((x, y) => x - y), m = ts.length, tMin = sorted[0], tMax = sorted[m - 1], med = sorted[m >> 1];
  let best = null;
  for (const cl of padCl) { let inside = 0; for (const [x, z] of pts) if (Math.hypot(x - cl.x, z - cl.z) <= cl.r) inside++; const frac = inside / pts.length; if (frac > 0 && (!best || frac > best.frac)) best = { c: cl, frac }; }
  if (best && best.frac >= 0.5) return best.c.base + 0.15;
  if (best && small) { const y = best.c.base + 0.15; if (ts.filter((t) => t < y - 0.5).length / m <= 0.25) return y; }
  if (tMax - tMin <= 2.0 && tMax > WATER_Y + 0.3) return tMax + 0.12;
  if (med <= WATER_Y + 0.3) return WATER_Y;
  const near = ts.filter((t) => Math.abs(t - med) <= 1.0).length / m;
  return near >= 0.85 ? med + 0.12 : WATER_Y;
}
let wMaxRaw = 0;
for (const w of D.water || []) {
  const [a, b, c, d] = bbOf(w.p); let tot = 0, bad = 0, hi = 0; const wy = waterYFor(w);
  for (let z = c + 4; z < d; z += 8) for (let x = a + 4; x < b; x += 8) {
    if (!inPoly(x, z, w.p)) continue;
    const h = terrSample(x, z); tot++; wTot++; if (h > 0.15) wHi15++; if (h > wy + 0.01) { hi++; wHi30++; } if (h - wy > wMax) wMax = h - wy; if (h > wMaxRaw) wMaxRaw = h;
  }
  if (tot === 0) continue; // 过窄多边形无采样
  if (hi / tot > 0.9) wpBad++; else if (hi > 0) wpPart++; else wpOk++;
}

// ---- ④ 地形压平率 ----
let rzN = 0, rzFlat = 0;
for (let iz = 0; iz < T.nz; iz++) for (let ix = 0; ix < T.nx; ix++) {
  const x = T.x0 + ix * T.dx, z = T.z0 + iz * T.dz;
  if (x < ZILIUJING_ZONE.minX || x > ZILIUJING_ZONE.maxX || z < ZILIUJING_ZONE.minZ || z > ZILIUJING_ZONE.maxZ) continue;
  rzN++; if (H(iz * T.nx + ix) < 0.05) rzFlat++;
}

// ---- ④b V3.8.1 地形硬闸（相对 V3.7 基线 tools/terrain_v37.baseline.b64）----
const baseBuf = Buffer.from(fs.readFileSync(path.resolve(__dirname, 'terrain_v37.baseline.b64'), 'utf8').trim(), 'base64');
const q37 = new Int16Array(baseBuf.buffer, baseBuf.byteOffset, baseBuf.length / 2);
const H37 = (i) => q37[i] / 10;
const isoBuf = Buffer.from(fs.readFileSync(path.resolve(__dirname, 'terrain_v37iso.baseline.b64'), 'utf8').trim(), 'base64');
const qIso = new Int16Array(isoBuf.buffer, isoBuf.byteOffset, isoBuf.length / 2);
const HIso = (i) => qIso[i] / 10;
function triSample(get, x, z) {
  let fx = (x - T.x0) / T.dx, fz = (z - T.z0) / T.dz;
  fx = Math.max(0, Math.min(T.nx - 1.001, fx)); fz = Math.max(0, Math.min(T.nz - 1.001, fz));
  const ix = Math.floor(fx), iz = Math.floor(fz), u = fx - ix, v = fz - iz, i0 = iz * T.nx + ix;
  const ha = get(i0), hb = get(i0 + T.nx), hc = get(i0 + 1), hd = get(i0 + T.nx + 1);
  if (u + v <= 1) return ha + (hc - ha) * u + (hb - ha) * v;
  return hd + (hb - hd) * (1 - u) + (hc - hd) * (1 - v);
}
function terrIso(x, z) { return triSample(HIso, x, z); }
function terr37(x, z) { return triSample(H37, x, z); }
const hiCellKm2 = hi ? (hi.dx * hi.dz) / 1e6 : 0;
// 水域内 = 落在 water 多边形内的节点 ∪ 与 water 多边形相交的网格单元（与 process-terrain waterMask 同定义）
const wCell = new Uint8Array(T.nx * T.nz);
{
  const mark = (a, b) => { if (a >= 0 && a < T.nx && b >= 0 && b < T.nz) wCell[b * T.nx + a] = 1; };
  for (const wp of waterP) {
    for (let k = 0; k < wp.p.length; k += 2) {
      const vx = Math.floor((wp.p[k] - T.x0) / T.dx), vz = Math.floor((wp.p[k + 1] - T.z0) / T.dz);
      mark(vx, vz); mark(vx + 1, vz); mark(vx, vz + 1); mark(vx + 1, vz + 1);
    }
    const [bx0, bx1, bz0, bz1] = wp.bb;
    for (let k = 0; k < wp.p.length; k += 2) {
      const vx = Math.floor((wp.p[k] - T.x0) / T.dx), vz = Math.floor((wp.p[k + 1] - T.z0) / T.dz);
      mark(vx, vz); mark(vx + 1, vz); mark(vx, vz + 1); mark(vx + 1, vz + 1);
    }
    const i0 = Math.max(0, Math.floor((bx0 - T.x0) / T.dx) - 1), i1 = Math.min(T.nx - 2, Math.floor((bx1 - T.x0) / T.dx) + 1);
    const j0 = Math.max(0, Math.floor((bz0 - T.z0) / T.dz) - 1), j1 = Math.min(T.nz - 2, Math.floor((bz1 - T.z0) / T.dz) + 1);
    for (let iz = j0; iz <= j1; iz++) for (let ix = i0; ix <= i1; ix++) {
      const cx0 = T.x0 + ix * T.dx, cz0 = T.z0 + iz * T.dz;
      let hit = false;
      for (let a = 0; a < 3 && !hit; a++) for (let b = 0; b < 3 && !hit; b++) {
        const X = a === 0 ? cx0 : a === 1 ? cx0 + T.dx / 2 : cx0 + T.dx, Z = b === 0 ? cz0 : b === 1 ? cz0 + T.dz / 2 : cz0 + T.dz;
        if (X < bx0 || X > bx1 || Z < bz0 || Z > bz1) continue;
        if (inPoly(X, Z, wp.p)) hit = true;
      }
      if (hit) { mark(ix, iz); mark(ix + 1, iz); mark(ix, iz + 1); mark(ix + 1, iz + 1); }
    }
  }
}
// C5a：高密网格水域单元掩膜（与底图同定义：与水面多边形相交的单元或落在多边形内 → 水域节点）
let wCellHi = null;
if (hi) {
  wCellHi = new Uint8Array(hi.nx * hi.nz);
  const markHi = (a, b) => { if (a >= 0 && a < hi.nx && b >= 0 && b < hi.nz) wCellHi[b * hi.nx + a] = 1; };
  for (const wp of waterP) {
    if (wp.bb[1] < hi.x0 || wp.bb[0] > hiX1 || wp.bb[3] < hi.z0 || wp.bb[2] > hiZ1) continue;
    const small = area(wp.p) < 80000, SN = small ? 5 : 3;
    for (let k = 0; k < wp.p.length; k += 2) {
      const vx = Math.floor((wp.p[k] - hi.x0) / hi.dx), vz = Math.floor((wp.p[k + 1] - hi.z0) / hi.dz);
      markHi(vx, vz); markHi(vx + 1, vz); markHi(vx, vz + 1); markHi(vx + 1, vz + 1);
    }
    const [bx0, bx1, bz0, bz1] = wp.bb;
    const i0 = Math.max(0, Math.floor((bx0 - hi.x0) / hi.dx) - 1), i1 = Math.min(hi.nx - 2, Math.floor((bx1 - hi.x0) / hi.dx) + 1);
    const j0 = Math.max(0, Math.floor((bz0 - hi.z0) / hi.dz) - 1), j1 = Math.min(hi.nz - 2, Math.floor((bz1 - hi.z0) / hi.dz) + 1);
    for (let iz = j0; iz <= j1; iz++) for (let ix = i0; ix <= i1; ix++) {
      const cx0 = hi.x0 + ix * hi.dx, cz0 = hi.z0 + iz * hi.dz;
      let hit = false;
      for (let a = 0; a < SN && !hit; a++) for (let b = 0; b < SN && !hit; b++) {
        const X = cx0 + hi.dx * (a / (SN - 1)), Z = cz0 + hi.dz * (b / (SN - 1));
        if (X < bx0 || X > bx1 || Z < bz0 || Z > bz1) continue;
        if (inPoly(X, Z, wp.p)) hit = true;
      }
      if (hit) { markHi(ix, iz); markHi(ix + 1, iz); markHi(ix, iz + 1); markHi(ix + 1, iz + 1); }
    }
  }
}
// C5a：高密 10 m 口径统计（④压平率 / ④b地形硬闸 / 地标 r40 均接入；55 m 底图口径保留作对照）
const hiStats = (() => {
  if (!hi) return null;
  let N = 0, landN = 0, flatLandN = 0, zeroDryN = 0, drop1 = 0, drop1Max = 0, drop1At = null, drop1Iso = 0, drop1Any = 0, dropIsoAny = 0;
  for (let j = 0; j < hi.nz; j++) for (let i = 0; i < hi.nx; i++) {
    const x = hi.x0 + i * hi.dx, z = hi.z0 + j * hi.dz;
    if (x < ZILIUJING_ZONE.minX || x > ZILIUJING_ZONE.maxX || z < ZILIUJING_ZONE.minZ || z > ZILIUJING_ZONE.maxZ) continue;
    const idx = j * hi.nx + i, h = hi.h[idx]; N++;
    const b37 = triSample(H37, x, z), bIso = triSample(HIso, x, z);
    if (b37 - h > 1.0) drop1Any++; if (bIso - h > 1.0) dropIsoAny++;
    if (wCellHi[idx] === 1 || hitAny(waterP, x, z)) continue;
    landN++;
    if (h < 1.0) flatLandN++;
    if (h < 0.05) zeroDryN++;
    if (b37 - h > 1.0) { drop1++; if (b37 - h > drop1Max) { drop1Max = b37 - h; drop1At = [Math.round(x), Math.round(z)]; } }
    if (bIso - h > 1.0) drop1Iso++;
  }
  return { N, landN, flatLandN, zeroDryN, zeroDryKm2: zeroDryN * hiCellKm2, drop1, drop1Max, drop1At, drop1Iso, drop1Any, dropIsoAny };
})();
const isWaterNode = (x, z, idx) => wCell[idx] === 1 || hitAny(waterP, x, z);
let drop1 = 0, drop1Max = 0, drop1At = null, zeroDryN = 0, drop1Any = 0, drop1Iso = 0, dropIsoAny = 0;
let rzLandN = 0, rzLandFlat = 0, baseOutLandN = 0, baseOutFlatN = 0, baseOutZeroDryN = 0;
for (let iz = 0; iz < T.nz; iz++) for (let ix = 0; ix < T.nx; ix++) {
  const idx = iz * T.nx + ix; const x = T.x0 + ix * T.dx, z = T.z0 + iz * T.dz;
  if (H37(idx) - H(idx) > 1.0) drop1Any++; if (HIso(idx) - H(idx) > 1.0) dropIsoAny++;
  if (isWaterNode(x, z, idx)) continue;
  const cur = H(idx), b0 = H37(idx), d = b0 - cur;
  if (d > 1.0) { drop1++; if (d > drop1Max) { drop1Max = d; drop1At = [Math.round(x), Math.round(z)]; } }
  if (HIso(idx) - cur > 1.0) drop1Iso++;
  if (cur < 0.05) zeroDryN++;
  if (x >= ZILIUJING_ZONE.minX && x <= ZILIUJING_ZONE.maxX && z >= ZILIUJING_ZONE.minZ && z <= ZILIUJING_ZONE.maxZ) {
    rzLandN++; if (cur < 1.0) rzLandFlat++;
    if (!inHiRect(x, z)) { baseOutLandN++; if (cur < 1.0) baseOutFlatN++; if (cur < 0.05) baseOutZeroDryN++; }
  }
}
const cellKm2T = T.dx * T.dz / 1e6;
const zeroDryKm2 = zeroDryN * cellKm2T;
let waterAreaKm2 = 0; for (const w of D.water || []) waterAreaKm2 += area(w.p) / 1e6;
const zeroRatio = zeroDryKm2 / waterAreaKm2;
// 混合口径：街区高密 10 m + 红圈其余 55 m；零高度干地按各自网格单元面积分别累加；
// R34 P3-2：压平率同样按面积加权（hi 单元约 100 m²、55 m 单元约 3,096 m²，不能按节点数直接相加），并同时保留节点数口径作对照
const mixedLandN = (hiStats ? hiStats.landN : 0) + baseOutLandN;
const mixedFlatN = (hiStats ? hiStats.flatLandN : 0) + baseOutFlatN;
const mixedLandAreaKm2 = (hiStats ? hiStats.landN * hiCellKm2 : 0) + baseOutLandN * cellKm2T;
const mixedFlatAreaKm2 = (hiStats ? hiStats.flatLandN * hiCellKm2 : 0) + baseOutFlatN * cellKm2T;
const mixedZeroDryKm2 = (hiStats ? hiStats.zeroDryKm2 : 0) + baseOutZeroDryN * cellKm2T;
const flatMixedPctNode = mixedLandN ? (mixedFlatN / mixedLandN) * 100 : 0;
const flatMixedPct = mixedLandAreaKm2 ? (mixedFlatAreaKm2 / mixedLandAreaKm2) * 100 : 0;
const zeroRatioMixed = waterAreaKm2 > 0 ? mixedZeroDryKm2 / waterAreaKm2 : 0;
// R35 P3-1：旧 iso 对照行必须用同一口径（55 m 底图）的地标 r40 高差，不能混用 10 m hi 的 lmWorst。
let lmWorstHi = { id: '', range: 0 }, lmWorstBase = { id: '', range: 0 }; const lmTableHi = [], lmTableBase = [];
for (const l of LANDMARKS) {
  let mn = 1e9, mx = -1e9, cnt = 0;
  const useHi = hi && l.x - 40 >= hi.x0 && l.x + 40 <= hiX1 && l.z - 40 >= hi.z0 && l.z + 40 <= hiZ1;
  if (useHi) {
    const i0 = Math.max(0, Math.floor((l.x - 40 - hi.x0) / hi.dx)), i1 = Math.min(hi.nx - 1, Math.ceil((l.x + 40 - hi.x0) / hi.dx));
    const j0 = Math.max(0, Math.floor((l.z - 40 - hi.z0) / hi.dz)), j1 = Math.min(hi.nz - 1, Math.ceil((l.z + 40 - hi.z0) / hi.dz));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const x = hi.x0 + i * hi.dx, z = hi.z0 + j * hi.dz;
      if (Math.hypot(x - l.x, z - l.z) > 40) continue;
      const h = hi.h[j * hi.nx + i]; cnt++; if (h < mn) mn = h; if (h > mx) mx = h;
    }
  } else {
    const i0 = Math.max(0, Math.floor((l.x - 45 - T.x0) / T.dx)), i1 = Math.min(T.nx - 1, Math.ceil((l.x + 45 - T.x0) / T.dx));
    const j0 = Math.max(0, Math.floor((l.z - 45 - T.z0) / T.dz)), j1 = Math.min(T.nz - 1, Math.ceil((l.z + 45 - T.z0) / T.dz));
    for (let iz = j0; iz <= j1; iz++) for (let ix = i0; ix <= i1; ix++) {
      const x = T.x0 + ix * T.dx, z = T.z0 + iz * T.dz;
      if (Math.hypot(x - l.x, z - l.z) > 40) continue;
      const h = H(iz * T.nx + ix); cnt++; if (h < mn) mn = h; if (h > mx) mx = h;
    }
  }
  if (!cnt) { mn = 0; mx = 0; }
  const rg = mx - mn; (useHi ? lmTableHi : lmTableBase).push(`${l.id} ${mn.toFixed(1)}..${mx.toFixed(1)}`);
  const wCur = useHi ? lmWorstHi : lmWorstBase;
  if (!wCur.id || rg > wCur.range) { const w = { id: l.id, range: rg, source: useHi ? '10m-hi' : '55m-base' }; if (useHi) lmWorstHi = w; else lmWorstBase = w; }
}
let bldDrop = 0, bldDrop2 = 0, bldDropInW = 0, bldDropOut = 0, bldDropBase = 0, bldBaseN = 0;
for (const b of D.buildings) {
  const [cx, cz] = centroid(b.p);
  const d = terr37(cx, cz) - terrSample(cx, cz);
  if (d > 1.0) { bldDrop++; const fi = Math.round((cx - T.x0) / T.dx), fj = Math.round((cz - T.z0) / T.dz); if (wCell[fj * T.nx + fi] === 1) bldDropInW++; else bldDropOut++; }
  if (d > 2.0) bldDrop2++;
  if (b.y !== undefined) bldBaseN++;
  const eff = (b.y !== undefined ? b.y : terrSample(cx, cz));
  if (terrIso(cx, cz) - eff > 1.0) { bldDropBase++; }
}
const flatNewPct = rzLandFlat / rzLandN * 100;
// ---- ⑤ 硬地（与 src/game.js buildUrbanGround 同算法复算） ----
const CS = 18, cells = new Map();
const put = (cx, cz, kind) => { const i = Math.floor(cx / CS), j = Math.floor(cz / CS), k = i * 100003 + j; const old = cells.get(k); if (!old || kind > old) cells.set(k, kind); };
const stamp = (x, z, r, kind) => {
  if (r < CS * 0.5) r = CS * 0.5;
  const i0 = Math.floor((x - r) / CS), i1 = Math.floor((x + r) / CS), j0 = Math.floor((z - r) / CS), j1 = Math.floor((z + r) / CS);
  for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) { const cx = (i + 0.5) * CS, cz = (j + 0.5) * CS; if (Math.hypot(cx - x, cz - z) <= r + CS * 0.35) put(cx, cz, kind); }
};
for (const r of D.roads) {
  if (r.w < 4 || r.tn) continue;
  const p = r.p, rad = r.w / 2 + 3.5 + (r.c <= 1 ? 2 : 0);
  for (let i = 0; i + 3 < p.length; i += 2) {
    const x1 = p[i], z1 = p[i + 1], x2 = p[i + 2], z2 = p[i + 3], L = Math.hypot(x2 - x1, z2 - z1), n = Math.max(1, Math.ceil(L / 6));
    for (let k = 0; k <= n; k++) stamp(x1 + ((x2 - x1) * k) / n, z1 + ((z2 - z1) * k) / n, rad, 1);
  }
}
for (const b of D.buildings) {
  const p = b.p; const [a, bb, c, d] = bbOf(p);
  if (bb - a > 180 || d - c > 180) continue;
  const i0 = Math.floor((a - 5) / CS), i1 = Math.floor((bb + 5) / CS), j0 = Math.floor((c - 5) / CS), j1 = Math.floor((d + 5) / CS);
  for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) put((i + 0.5) * CS, (j + 0.5) * CS, 2);
}
const parksP = polysWithBB(D.parks), waterP2 = polysWithBB(D.water);
let uTotal = 0, uRed = 0;
for (const [k] of cells) {
  const i = Math.round(k / 100003), j = k - i * 100003, cx = (i + 0.5) * CS, cz = (j + 0.5) * CS;
  if (hitAny(waterP2, cx, cz) || hitAny(parksP, cx, cz)) continue;
  uTotal++;
  if (cx >= ZILIUJING_ZONE.minX && cx <= ZILIUJING_ZONE.maxX && cz >= ZILIUJING_ZONE.minZ && cz <= ZILIUJING_ZONE.maxZ) uRed++;
}
const cellKm2 = CS * CS / 1e6;
const rzArea = ((ZILIUJING_ZONE.maxX - ZILIUJING_ZONE.minX) * (ZILIUJING_ZONE.maxZ - ZILIUJING_ZONE.minZ)) / 1e6;

// 标头版本取 package.json（V4.0 A3：避免基线存档的口径标签与实际数据版本脱节）
const PKG = JSON.parse(fs.readFileSync(path.resolve(__dirname, '..', 'package.json'), 'utf8'));
console.log(`== check-stats (${PKG.version || 'unknown'}) ==`);
console.log(`buildings total ${D.buildings.length} (block-infill r>=2e9: ${newB.length})`);
console.log(`[覆盖] 原型区 ${cvProto.n} 栋 ${cvProto.km2.toFixed(3)} km² → ${cvProto.pct.toFixed(2)}% | 自流井核心 ${cvCore.n} 栋 ${cvCore.km2.toFixed(3)} km² → ${cvCore.pct.toFixed(2)}%`);
console.log(`[四不压] 压路 ${pressRoad} (最差侵入 ${(-worst).toFixed(2)} m) / 压水 ${pressWater} / 压绿 ${pressGreen} / 越界 ${outBox} / 违规合计 ${nonZero}`);
console.log(`[水域埋没] 采样 ${wTot} 点：超水面 h>wy+0.01 ${(wHi30 / wTot * 100).toFixed(1)}%  最高超出 ${wMax.toFixed(2)} m  | 水道 ${wpBad} 片重度被埋 / ${wpPart} 片部分 / ${wpOk} 片正常（参考：原始 h>0.15 为 ${(wHi15 / wTot * 100).toFixed(1)}%，含台地湖床本地水位）`);
console.log(`[地形] 红圈节点(55m底图口径) ${rzN}：h<0.05 ${(rzFlat / rzN * 100).toFixed(1)}%  (全图 flat ${(function () { let f = 0; for (let i = 0; i < q16.length; i++) if (q16[i] / 10 < 0.05) f++; return (f / q16.length * 100).toFixed(1); })()}%)`);
console.log(`[地形硬闸] 陆地节点降幅>1m（55m底图口径）：隔离基线(同数据 V3.7 口径，水域外) ${drop1Iso} | 对比已提交 V3.7 hb ${drop1}（全量含水域 ${drop1Any}，最大 ${drop1Max.toFixed(2)} m @ ${JSON.stringify(drop1At)}）`);
if (hiStats) console.log(`[地形硬闸·10m] 街区高密节点 ${hiStats.N}（陆地 ${hiStats.landN}）：H37-hi>1m ${hiStats.drop1}（最大 ${hiStats.drop1Max.toFixed(2)} m @ ${JSON.stringify(hiStats.drop1At)}）| HIso-hi>1m ${hiStats.drop1Iso} | 全量含水域 H37-hi>1m ${hiStats.drop1Any} / HIso-hi>1m ${hiStats.dropIsoAny}（旧基线对照，不计入 STRICT）`);
console.log(`[地形硬闸] 零高度干地 ${zeroDryKm2.toFixed(2)} km² / 水域 ${waterAreaKm2.toFixed(2)} km² = ${zeroRatio.toFixed(2)}× | 地标 r40 最大高差（55m 底图口径，与旧 iso 同口径） ${lmWorstBase.range.toFixed(2)} m (${lmWorstBase.id}) | 10m hi 口径 ${lmWorstHi.range.toFixed(2)} m (${lmWorstHi.id}) | 建筑基底高程降幅>1m ${bldDropBase} 栋（有堡坎基底 b.y ${bldBaseN} 栋）| 原始地形采样降幅>1m ${bldDrop} 栋（水域单元内 ${bldDropInW} / 外 ${bldDropOut}，已由 b.y+堡坎补偿；>2m ${bldDrop2}）`);
if (hiStats) console.log(`[压平率·10m口径] 街区高密节点(排除水域) ${hiStats.landN}: h<1.0 ${(hiStats.flatLandN / Math.max(1, hiStats.landN) * 100).toFixed(1)}% | h<0.05 ${(hiStats.zeroDryN / Math.max(1, hiStats.landN) * 100).toFixed(1)}%`);
console.log(`[压平率·新口径] 红圈陆地面积加权（街区10m+其余55m，排除水域）${mixedLandAreaKm2.toFixed(2)} km²: h<1.0 ${flatMixedPct.toFixed(1)}%（节点数口径 ${flatMixedPctNode.toFixed(1)}%；55m底图口径 ${rzLandN}: ${flatNewPct.toFixed(1)}%；STRICT 阈值 40% 沿用 V3.8.2 反退化上限）`);
console.log(`[地标 r40·10m hi] ${lmTableHi.join(' | ') || '无'}`);
console.log(`[地标 r40·55m 底图] ${lmTableBase.join(' | ') || '无'}`);
console.log(`[硬地] 全图 ${uTotal} 格 ${(uTotal * cellKm2).toFixed(2)} km² | 红圈 ${uRed} 格 ${(uRed * cellKm2).toFixed(2)} km² / ${rzArea.toFixed(2)} km² = ${(uRed * cellKm2 / rzArea * 100).toFixed(1)}%`);

// V4.0 A3（R5 口径）：旧 iso 基线闸门（drop1Iso / lmWorst r40 / bldDropBase）只对旧「压平=归零」地形成立，
// 改自然层 ↔ 设计层混合后，设计格的高程变化是有意的 → 这三项只打印作对照，不参与 STRICT 判定；
// 地形双向闸门改由 tools/nat-eng-gate.mjs（NAT/ENG 分类，闸门 A/B/C）负责。
// C5a R33 P2 → R34 P3-2：零高度干地/压平率均按「街区 10m 高密 + 其余 55m」**面积加权**计算（不再按节点数混加）；
//   阈值 1.2× / 40% 沿用 V3.8.2 反退化上限（55m 口径旧基线约 20.4%），另打印 10m 独立口径 6.2% 供复核。
const LEGACY_ISO_OK = drop1Iso === 0 && lmWorstBase.range <= 1.0 && bldDropBase === 0; // 全项均为 55m 底图口径
const ok = pressRoad === 0 && pressWater === 0 && pressGreen === 0 && outBox === 0 && (wHi30 / wTot) <= 0.02 && zeroRatioMixed <= 1.2 && flatMixedPct <= 40;
if (STRICT) { console.log(`（旧 iso 对照闸门：${LEGACY_ISO_OK ? 'OK' : 'FAIL'} — 不计入 STRICT；地形闸门见 nat-eng-gate）`); console.log(ok ? 'STRICT OK' : 'STRICT FAIL'); process.exit(ok ? 0 : 1); }
