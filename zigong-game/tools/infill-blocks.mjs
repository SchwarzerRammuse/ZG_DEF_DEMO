// V3.7/V3.8 街坊级填充（红圈片区 1 km² 样板区：解放路南 · 自流井老城—汇东）
// 在既有沿街建筑之外，把可建地块用川南院落民居 / 沿巷铺面 / 多层点式住宅成排补齐。
// 确定性种子，重跑幂等（先删掉本脚本上次写入的 r>=2e9 建筑再重算）。
// V3.8 前置修复：四不压硬约束（逐栋 4 角 + 中心）
//   ① 压路：距非隧道道路车行道边缘 ≥ ROAD_PAD (2.5 m)（rb 里也含轨道 hw=3.2）
//   ② 压水：不在 water 多边形内，且距 waters 河道中线 ≥ w/2 + CORRIDOR_PAD (5 m)
//   ③ 压绿：不在 greens / parks / forests 多边形内
//   ④ 越界：4 角 + 中心全部在 BOX 内（行尾按框裁剪）
// 用法：node tools/infill-blocks.mjs [--stats]   （--stats 只统计不写盘）
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { LANDMARKS } from './landmarks.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dataPath = path.resolve(__dirname, '..', 'data', 'game-data.json');
const data = JSON.parse(fs.readFileSync(dataPath, 'utf8'));
const STATS_ONLY = process.argv.includes('--stats');

// 样板区（世界坐标米）：1000 m × 1000 m = 1.00 km²
const BOX = { minX: -4250, maxX: -3250, minZ: 1250, maxZ: 2250 };
const TARGET = 2400;             // 上限（实际受可建地块约束）
const SEED = 20261223;
// 注意：OSM way id 会超过 9.5 亿（实测已到 1.57 B），程序填充 id 必须用更高的独立段
const RID_BASE = 2000000000;
const ROAD_PAD = 2.5;            // 距车行道边缘最小净距（m）
const CORRIDOR_PAD = 5;          // 河道中线走廊：w/2 + 5 m
const BLD_GAP = 0.7;             // 与既有建筑巷缝（m）

function mulberry32(a) { return function () { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const rnd = mulberry32(SEED);
const area = (p) => { let a = 0; for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) a += p[j] * p[i + 1] - p[i] * p[j + 1]; return Math.abs(a) / 2; };
const polyCenter = (flat) => { let sx = 0, sz = 0; const n = flat.length / 2; for (let i = 0; i < flat.length; i += 2) { sx += flat[i]; sz += flat[i + 1]; } return [sx / n, sz / n]; };
const inPoly = (x, z, flat) => { let ins = false; for (let i = 0, j = flat.length - 2; i < flat.length; j = i, i += 2) { const xi = flat[i], zi = flat[i + 1], xj = flat[j], zj = flat[j + 1]; if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) ins = !ins; } return ins; };
const bbOf = (flat) => { let a = 1e9, b = -1e9, c = 1e9, d = -1e9; for (let i = 0; i < flat.length; i += 2) { a = Math.min(a, flat[i]); b = Math.max(b, flat[i]); c = Math.min(c, flat[i + 1]); d = Math.max(d, flat[i + 1]); } return [a, b, c, d]; };

// ---- 1) 清掉上次本脚本写入的建筑（幂等） ----
const before = data.buildings.length;
data.buildings = data.buildings.filter((b) => !(b.r >= RID_BASE));
if (data.buildings.length !== before) console.log(`removed ${before - data.buildings.length} old block-infill buildings`);

const coverIn = (box) => {
  let a = 0, n = 0;
  for (const b of data.buildings) {
    const [cx, cz] = polyCenter(b.p);
    if (cx >= box.minX && cx <= box.maxX && cz >= box.minZ && cz <= box.maxZ) { a += area(b.p); n++; }
  }
  const boxArea = (box.maxX - box.minX) * (box.maxZ - box.minZ);
  return { n, areaKm2: a / 1e6, boxKm2: boxArea / 1e6, pct: (a / boxArea) * 100 };
};
const CORE = { minX: -4700, maxX: -2800, minZ: 120, maxZ: 4650 };

// ---- 2) 障碍：道路/轨道线段空间桶（120 m） ----
const RB = 120, rb = new Map();
const rk = (i, j) => i * 100003 + j;
function addSeg(buckets, x1, z1, x2, z2, hw) {
  const i0 = Math.floor(Math.min(x1, x2) / RB), i1 = Math.floor(Math.max(x1, x2) / RB), j0 = Math.floor(Math.min(z1, z2) / RB), j1 = Math.floor(Math.max(z1, z2) / RB);
  const it = { x1, z1, x2, z2, hw };
  for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) { const k = rk(i, j); let a = buckets.get(k); if (!a) { a = []; buckets.set(k, a); } a.push(it); }
}
for (const r of data.roads) {
  if (r.w < 3.5 || r.tn) continue;
  for (let i = 0; i + 3 < r.p.length; i += 2) addSeg(rb, r.p[i], r.p[i + 1], r.p[i + 2], r.p[i + 3], r.w / 2);
}
for (const r of data.rails || []) for (let i = 0; i + 3 < r.p.length; i += 2) addSeg(rb, r.p[i], r.p[i + 1], r.p[i + 2], r.p[i + 3], 3.2);
function nearestSeg(buckets, x, z, maxD, spanMax = 4) {
  const ci = Math.floor(x / RB), cj = Math.floor(z / RB);
  let best = maxD + 1, ang = 0, hw = 0;
  const span = Math.min(spanMax, Math.ceil(maxD / RB) + 1);
  for (let i = -span; i <= span; i++) for (let j = -span; j <= span; j++) {
    const arr = buckets.get(rk(ci + i, cj + j)); if (!arr) continue;
    for (const s of arr) {
      const dx = s.x2 - s.x1, dz = s.z2 - s.z1, L2 = dx * dx + dz * dz;
      let t = L2 > 0 ? ((x - s.x1) * dx + (z - s.z1) * dz) / L2 : 0; t = t < 0 ? 0 : t > 1 ? 1 : t;
      const d = Math.hypot(x - (s.x1 + dx * t), z - (s.z1 + dz * t)) - s.hw;
      if (d < best) { best = d; ang = Math.atan2(dz, dx); hw = s.hw; }
    }
  }
  return { d: best, ang, hw };
}
const nearestRoad = (x, z, maxD) => nearestSeg(rb, x, z, maxD);
const roadOK = (x, z) => nearestRoad(x, z, 40).d >= ROAD_PAD;

// 河道中线走廊（w/2 + CORRIDOR_PAD），单独建桶
const cb = new Map();
for (const w of data.waters || []) {
  if (!w.p || w.p.length < 4) continue;
  const hw = (w.w || 10) / 2 + CORRIDOR_PAD;
  for (let i = 0; i + 3 < w.p.length; i += 2) addSeg(cb, w.p[i], w.p[i + 1], w.p[i + 2], w.p[i + 3], hw);
}
const corridorOK = (x, z) => nearestSeg(cb, x, z, 60, 2).d > 0;

// ---- 3) 面状障碍（水域多边形 water / 绿地 greens / 公园 parks / 林地 forests） ----
const polyBlockers = [];
for (const arr of [data.water || [], data.greens || [], data.parks || [], data.forests || []]) {
  for (const w of arr) {
    const b = bbOf(w.p);
    if (b[1] < BOX.minX - 20 || b[0] > BOX.maxX + 20 || b[3] < BOX.minZ - 20 || b[2] > BOX.maxZ + 20) continue;
    polyBlockers.push({ p: w.p, bb: b });
  }
}
const hitPoly = (x, z) => { for (const w of polyBlockers) { if (x < w.bb[0] || x > w.bb[1] || z < w.bb[2] || z > w.bb[3]) continue; if (inPoly(x, z, w.p)) return true; } return false; };
const inBox = (x, z) => x >= BOX.minX && x <= BOX.maxX && z >= BOX.minZ && z <= BOX.maxZ;
// 单点全套约束
const siteClear = (x, z, w, d, kindCheck) => {
  if (!inBox(x, z)) return 'box';
  if (!roadOK(x, z)) return 'road';
  if (hitPoly(x, z)) return 'poly';
  if (!corridorOK(x, z)) return 'corridor';
  return '';
};
// ---- 4) 既有建筑占位（64 m 桶，bbox + 余量） ----
const BB = 64, bbk = new Map();
function addBox(hash, a, b, c, d) {
  const i0 = Math.floor(a / BB), i1 = Math.floor(b / BB), j0 = Math.floor(c / BB), j1 = Math.floor(d / BB);
  for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) { const k = rk(i, j); let arr = hash.get(k); if (!arr) { arr = []; hash.set(k, arr); } arr.push([a, b, c, d]); }
}
const bhash = new Map();
for (const b of data.buildings) {
  const bb = bbOf(b.p);
  if (bb[1] < BOX.minX - 30 || bb[0] > BOX.maxX + 30 || bb[3] < BOX.minZ - 30 || bb[2] > BOX.maxZ + 30) continue;
  addBox(bhash, bb[0], bb[1], bb[2], bb[3]);
}
function boxFree(a, b, c, d, gap) {
  const i0 = Math.floor(a / BB) - 1, i1 = Math.floor(b / BB) + 1, j0 = Math.floor(c / BB) - 1, j1 = Math.floor(d / BB) + 1;
  for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
    const arr = bhash.get(rk(i, j)); if (!arr) continue;
    for (const o of arr) if (!(b + gap < o[0] || a - gap > o[1] || d + gap < o[2] || c - gap > o[3])) return false;
  }
  return true;
}
// 四不压复检（对最终 placed 建筑）：返回 { road, water, green, box }
function audit(list) {
  const greens = (data.greens || []).concat(data.parks || [], data.forests || []).map((w) => ({ p: w.p, bb: bbOf(w.p) }));
  const wats = (data.water || []).map((w) => ({ p: w.p, bb: bbOf(w.p) }));
  const hit = (arr, x, z) => { for (const w of arr) { if (x < w.bb[0] || x > w.bb[1] || z < w.bb[2] || z > w.bb[3]) continue; if (inPoly(x, z, w.p)) return true; } return false; };
  let road = 0, water = 0, green = 0, box = 0;
  for (const b of list) {
    const q = []; for (let i = 0; i < b.p.length; i += 2) q.push([b.p[i], b.p[i + 1]]);
    const [cx, cz] = polyCenter(b.p); q.push([cx, cz]);
    if (q.some(([x, z]) => !inBox(x, z))) box++;
    if (q.some(([x, z]) => nearestRoad(x, z, 60).d < ROAD_PAD)) road++;
    if (q.some(([x, z]) => hit(wats, x, z) || !corridorOK(x, z))) water++;
    if (q.some(([x, z]) => hit(greens, x, z))) green++;
  }
  return { road, water, green, box };
}

const st0 = coverIn(BOX), sc0 = coverIn(CORE);
console.log(`[before] 原型区 ${st0.n} 栋 ${st0.areaKm2.toFixed(3)} km² → 覆盖率 ${st0.pct.toFixed(2)}%  | 自流井核心 ${sc0.n} 栋 → ${sc0.pct.toFixed(2)}%`);
if (STATS_ONLY) {
  const a = audit(data.buildings.filter((b) => b.r >= RID_BASE));
  console.log(`四不压 audit（现有 r>=2e9 建筑）: 压路=${a.road} 压水=${a.water} 压绿=${a.green} 越界=${a.box}`);
  process.exit(0);
}

// ---- 5) 确定性候选点（8 m 抖动网格） ----
const PITCH = 6;
const placed = [];
const LM = LANDMARKS;
let tried = 0, rejRoad = 0, rejPoly = 0, rejCorr = 0, rejBox = 0, rejLm = 0, rejBld = 0;
for (let gz = BOX.minZ + 8; gz < BOX.maxZ && placed.length < TARGET; gz += PITCH) {
  for (let gx = BOX.minX + 8; gx < BOX.maxX && placed.length < TARGET; gx += PITCH) {
    const px = gx + (rnd() - 0.5) * 9, pz = gz + (rnd() - 0.5) * 9;
    tried++;
    // 一"排"连续铺面 / 院落：沿同一朝向前后咬合 3–8 栋（巷缝 0.8 m）；多层点式住宅单栋
    const kind = rnd();
    let w, d, h, t;
    if (kind < 0.58) { w = 13 + rnd() * 5; d = 10 + rnd() * 2.5; h = 7.2 + rnd() * 5.2; t = 0; }          // 老城院落民居
    else if (kind < 0.86) { w = 14 + rnd() * 5; d = 10 + rnd() * 2.5; h = 10.5 + rnd() * 6.5; t = 2; }    // 沿巷铺面 / 商住
    else { w = 24 + rnd() * 8; d = 11 + rnd() * 3; h = 18 + rnd() * 12; t = 1; }                           // 多层点式住宅
    const nr = nearestRoad(px, pz, 80);
    if (nr.d < ROAD_PAD) { rejRoad++; continue; }
    if (hitPoly(px, pz)) { rejPoly++; continue; }
    if (!corridorOK(px, pz)) { rejCorr++; continue; }
    if (!inBox(px, pz)) { rejBox++; continue; }
    const ang = nr.d < 60 ? nr.ang : (rnd() < 0.5 ? 0 : Math.PI / 2);
    const ca = Math.cos(ang), sa = Math.sin(ang);
    const rowLen = t === 1 ? 1 : 3 + Math.floor(rnd() * 6);
    const step = w + 0.8, startU = -((rowLen - 1) * step) / 2;
    for (let k = 0; k < rowLen; k++) {
      if (placed.length >= TARGET) break;
      const u0 = startU + k * step;
      const qx = px + u0 * ca, qz = pz + u0 * sa;
      const hw2 = w / 2, hd2 = d / 2;
      const pt = (u, v) => [qx + u * ca - v * sa, qz + u * sa + v * ca];
      const c4raw = [pt(-hw2, -hd2), pt(hw2, -hd2), pt(hw2, hd2), pt(-hw2, hd2)];
      // 先取整再校验（写入数据的是取整后的坐标，避免 0.5 m 舍入把楼推进路里 / 绿地）
      const c4 = c4raw.map(([x, z]) => [Math.round(x), Math.round(z)]);
      const [rcx, rcz] = polyCenter(c4.flat());
      const xs = c4.map((q) => q[0]), zs = c4.map((q) => q[1]);
      const a = Math.min(...xs), b = Math.max(...xs), c = Math.min(...zs), dd = Math.max(...zs);
      const q5 = c4.concat([[rcx, rcz]]);
      // 逐栋 4 角 + 中心：越界 / 压路 / 压水 / 压绿
      let bad = '', why = '';
      for (const [x, z] of q5) { const s = siteClear(x, z); if (s) { bad = s; break; } }

      if (bad) { if (bad === 'box') rejBox++; else if (bad === 'road') rejRoad++; else if (bad === 'poly') rejPoly++; else if (bad === 'corridor') rejCorr++; break; }
      let lmBlocked = false;
      for (const l of LM) if (Math.hypot(qx - l.x, qz - l.z) < l.nb + Math.max(w, d) * 0.5) { lmBlocked = true; break; }
      if (lmBlocked) { if (k === 0) rejLm++; break; }
      if (!boxFree(a, b, c, dd, BLD_GAP)) { if (k === 0) rejBld++; break; }
      const p = [];
      for (const q of c4) p.push(q[0], q[1]);
      const hh = Math.round((h + (rnd() - 0.5) * 2.2) * 10) / 10;
      const bld = { p, h: hh, t, n: '', r: RID_BASE + placed.length, hsrc: 'infill', conf: 0.2 };
      data.buildings.push(bld);
      addBox(bhash, a, b, c, dd);
      placed.push(bld);
    }
  }
}
data.meta = data.meta || {}; data.meta.counts = data.meta.counts || {};
data.meta.counts.buildings = data.buildings.length;
fs.writeFileSync(dataPath, JSON.stringify(data));
const st1 = coverIn(BOX), sc1 = coverIn(CORE);
const au = audit(placed);
console.log(`tried ${tried}, placed ${placed.length}  (rej road ${rejRoad} / water-poly ${rejPoly} / corridor ${rejCorr} / box ${rejBox} / landmark ${rejLm} / building ${rejBld})`);
console.log(`四不压: 压路=${au.road} 压水=${au.water} 压绿=${au.green} 越界=${au.box}`);
console.log(`[after]  原型区 ${st1.n} 栋 ${st1.areaKm2.toFixed(3)} km² → 覆盖率 ${st1.pct.toFixed(2)}%  | 自流井核心 ${sc1.n} 栋 → ${sc1.pct.toFixed(2)}%  | 总建筑 ${data.buildings.length}`);
console.log('game-data.json', (fs.statSync(dataPath).size / 1048576).toFixed(2), 'MB');