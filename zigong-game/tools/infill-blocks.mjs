// V3.7 街坊级填充原型（红圈片区「彩灯公园—盐业历史博物馆—王爷庙」约 0.55 km²）
// 在既有沿街建筑之外，把可建地块（避开道路/水系/公园/林地/地标/既有建筑）用老城院落式低层建筑补齐，
// 走确定性种子，可重复运行（先删掉本脚本上次写入的 r>=950000000 的建筑再重算）。
// 用法：node tools/infill-blocks.mjs [--stats]   （--stats 只统计不写盘）
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { LANDMARKS } from './landmarks.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dataPath = path.resolve(__dirname, '..', 'data', 'game-data.json');
const data = JSON.parse(fs.readFileSync(dataPath, 'utf8'));
const STATS_ONLY = process.argv.includes('--stats');

// 原型范围（解放路南 · 自流井老城—汇东 1 km² 样板区，世界坐标米）：1000 m × 1000 m = 1.00 km²
const BOX = { minX: -4250, maxX: -3250, minZ: 1250, maxZ: 2250 };
const TARGET = 2400;             // 目标新增栋数
const SEED = 20261223;
// 注意：OSM way id 会超过 9.5 亿（实测已到 1.57 B），程序填充 id 必须用更高的独立段
const RID_BASE = 2000000000;

function mulberry32(a) { return function () { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const rnd = mulberry32(SEED);
const area = (p) => { let a = 0; for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) a += p[j] * p[i + 1] - p[i] * p[i + 1]; return Math.abs(a) / 2; };
const polyCenter = (flat) => { let sx = 0, sz = 0; const n = flat.length / 2; for (let i = 0; i < flat.length; i += 2) { sx += flat[i]; sz += flat[i + 1]; } return [sx / n, sz / n]; };
const inPoly = (x, z, flat) => { let ins = false; for (let i = 0, j = flat.length - 2; i < flat.length; j = i, i += 2) { const xi = flat[i], zi = flat[i + 1], xj = flat[j], zj = flat[j + 1]; if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) ins = !ins; } return ins; };
const bbOf = (flat) => { let a = 1e9, b = -1e9, c = 1e9, d = -1e9; for (let i = 0; i < flat.length; i += 2) { a = Math.min(a, flat[i]); b = Math.max(b, flat[i]); c = Math.min(c, flat[i + 1]); d = Math.max(d, flat[i + 1]); } return [a, b, c, d]; };

// ---- 1) 清掉上次本脚本写入的建筑（幂等） ----
const before = data.buildings.length;
data.buildings = data.buildings.filter((b) => !(b.r >= RID_BASE));
if (data.buildings.length !== before) console.log(`removed ${before - data.buildings.length} old block-infill buildings`);

const coverIn = (box) => {
  let a = 0, n = 0, tot = 0;
  for (const b of data.buildings) {
    const [cx, cz] = polyCenter(b.p);
    // 只统计整栋位于框内（质心+角点）的建筑
    let inside = cx >= box.minX && cx <= box.maxX && cz >= box.minZ && cz <= box.maxZ;
    if (inside) { a += area(b.p); n++; }
  }
  const boxArea = (box.maxX - box.minX) * (box.maxZ - box.minZ);
  return { n, areaKm2: a / 1e6, boxKm2: boxArea / 1e6, pct: (a / boxArea) * 100 };
};
const CORE = { minX: -4700, maxX: -2800, minZ: 120, maxZ: 4650 };
const st0 = coverIn(BOX), sc0 = coverIn(CORE);
console.log(`[before] 原型区 ${st0.n} 栋 ${st0.areaKm2.toFixed(3)} km² → 覆盖率 ${st0.pct.toFixed(2)}%  | 自流井核心 ${sc0.n} 栋 → ${sc0.pct.toFixed(2)}%`);
if (STATS_ONLY) process.exit(0);

// ---- 2) 障碍：道路/轨道线段空间桶（120 m） ----
const RB = 120, rb = new Map();
const rk = (i, j) => i * 100003 + j;
function addSeg(x1, z1, x2, z2, hw) {
  const i0 = Math.floor(Math.min(x1, x2) / RB), i1 = Math.floor(Math.max(x1, x2) / RB), j0 = Math.floor(Math.min(z1, z2) / RB), j1 = Math.floor(Math.max(z1, z2) / RB);
  const it = { x1, z1, x2, z2, hw };
  for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) { const k = rk(i, j); let a = rb.get(k); if (!a) { a = []; rb.set(k, a); } a.push(it); }
}
for (const r of data.roads) {
  if (r.w < 3.5 || r.tn) continue;
  for (let i = 0; i + 3 < r.p.length; i += 2) addSeg(r.p[i], r.p[i + 1], r.p[i + 2], r.p[i + 3], r.w / 2);
}
for (const r of data.rails || []) for (let i = 0; i + 3 < r.p.length; i += 2) addSeg(r.p[i], r.p[i + 1], r.p[i + 2], r.p[i + 3], 3.2);
function nearestRoad(x, z, maxD) {
  const ci = Math.floor(x / RB), cj = Math.floor(z / RB);
  let best = maxD + 1, ang = 0, hw = 0;
  const span = Math.ceil(maxD / RB) + 1;
  for (let i = -span; i <= span; i++) for (let j = -span; j <= span; j++) {
    const arr = rb.get(rk(ci + i, cj + j)); if (!arr) continue;
    for (const s of arr) {
      const dx = s.x2 - s.x1, dz = s.z2 - s.z1, L2 = dx * dx + dz * dz;
      let t = L2 > 0 ? ((x - s.x1) * dx + (z - s.z1) * dz) / L2 : 0; t = t < 0 ? 0 : t > 1 ? 1 : t;
      const d = Math.hypot(x - (s.x1 + dx * t), z - (s.z1 + dz * t)) - s.hw;
      if (d < best) { best = d; ang = Math.atan2(dz, dx); hw = s.hw; }
    }
  }
  return { d: best, ang, hw };
}
// ---- 3) 面状障碍（水/公园/林地），只取可能与原型区相交的 ----
const polyBlockers = [];
for (const arr of [data.waters || [], data.parks || [], data.forests || []]) {
  for (const w of arr) {
    const b = bbOf(w.p);
    if (b[1] < BOX.minX || b[0] > BOX.maxX || b[3] < BOX.minZ || b[2] > BOX.maxZ) continue;
    polyBlockers.push({ p: w.p, bb: b });
  }
}
const hitPoly = (x, z) => { for (const w of polyBlockers) { if (x < w.bb[0] || x > w.bb[1] || z < w.bb[2] || z > w.bb[3]) continue; if (inPoly(x, z, w.p)) return true; } return false; };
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
// ---- 5) 确定性候选点（18 m 抖动网格） ----
const PITCH = 8;
const placed = [];
const LM = LANDMARKS;
let tried = 0, rejRoad = 0, rejPoly = 0, rejLm = 0, rejBld = 0;
for (let gz = BOX.minZ + 8; gz < BOX.maxZ; gz += PITCH) {
  for (let gx = BOX.minX + 8; gx < BOX.maxX; gx += PITCH) {
    if (placed.length >= TARGET) break;
    const px = gx + (rnd() - 0.5) * 9, pz = gz + (rnd() - 0.5) * 9;
    tried++;
    // 一"排"连续铺面 / 院落：沿同一朝向前后咬合 2–6 栋（巷缝 0.8 m）；多层点式住宅单栋
    const kind = rnd();
    let w, d, h, t;
    if (kind < 0.58) { w = 13 + rnd() * 5; d = 10 + rnd() * 2.5; h = 7.2 + rnd() * 5.2; t = 0; }          // 老城院落民居
    else if (kind < 0.86) { w = 14 + rnd() * 5; d = 10 + rnd() * 2.5; h = 10.5 + rnd() * 6.5; t = 2; }    // 沿巷铺面 / 商住
    else { w = 24 + rnd() * 8; d = 11 + rnd() * 3; h = 18 + rnd() * 12; t = 1; }                           // 多层点式住宅
    const nr = nearestRoad(px, pz, 80);
    if (nr.d < 3.4) { rejRoad++; continue; }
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
      const c4 = [pt(-hw2, -hd2), pt(hw2, -hd2), pt(hw2, hd2), pt(-hw2, hd2)];
      if (c4.some(([x, z]) => hitPoly(x, z)) || hitPoly(qx, qz)) { if (k === 0) rejPoly++; break; }
      let lmBlocked = false;
      for (const l of LM) if (Math.hypot(qx - l.x, qz - l.z) < l.nb + Math.max(w, d) * 0.5) { lmBlocked = true; break; }
      if (lmBlocked) { if (k === 0) rejLm++; break; }
      const xs = c4.map((q) => q[0]), zs = c4.map((q) => q[1]);
      const a = Math.min(...xs), b = Math.max(...xs), c = Math.min(...zs), dd = Math.max(...zs);
      if (!boxFree(a, b, c, dd, 0.9)) { if (k === 0) rejBld++; break; }
      const p = [];
      for (const q of c4) p.push(Math.round(q[0]), Math.round(q[1]));
      const hh = Math.round((h + (rnd() - 0.5) * 2.2) * 10) / 10;
      const bld = { p, h: hh, t, n: '', r: RID_BASE + placed.length };
      data.buildings.push(bld);
      addBox(bhash, a, b, c, dd);
      placed.push(bld);
    }
  }
  if (placed.length >= TARGET) break;
}
data.meta = data.meta || {}; data.meta.counts = data.meta.counts || {};
data.meta.counts.buildings = data.buildings.length;
fs.writeFileSync(dataPath, JSON.stringify(data));
const st1 = coverIn(BOX), sc1 = coverIn(CORE);
console.log(`tried ${tried}, placed ${placed.length}  (rej road ${rejRoad} / poly ${rejPoly} / landmark ${rejLm} / building ${rejBld})`);
console.log(`[after]  原型区 ${st1.n} 栋 ${st1.areaKm2.toFixed(3)} km² → 覆盖率 ${st1.pct.toFixed(2)}%  | 自流井核心 ${sc1.n} 栋 → ${sc1.pct.toFixed(2)}%  | 总建筑 ${data.buildings.length}`);
console.log('game-data.json', (fs.statSync(dataPath).size / 1048576).toFixed(2), 'MB');