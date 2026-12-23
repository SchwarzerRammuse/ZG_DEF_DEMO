// V3.8 数据/渲染口径复算脚本（文档里的每个百分比都能由它复算，避免手填）
// 用法：node tools/check-stats.mjs           打印全部指标
//       node tools/check-stats.mjs --strict  出现未达标（四不压非 0 / 水域埋没 >2%）时退出码 1
// 指标：
//   ① 覆盖率：原型区 BOX（x −4250..−3250, z 1250..2250，1 km²）与自流井核心 CORE（x −4700..−2800, z 120..4650）
//   ② 四不压（仅街坊级填充 r≥2e9）：压路 / 压水 / 压绿 / 越界 —— 逐栋 4 角 + 中心判定
//   ③ 水域埋没：水域多边形（data.water）内 8 m 采样点地形 h>0.15 / >0.30 占比
//   ④ 地形压平率：红圈片区（ZILIUJING_ZONE）节点 h<0.05 占比（55 m 网格）
//   ⑤ 硬地：按 src/game.js buildUrbanGround 同一算法复算 18 m 铺装格（全图 + 红圈分区）
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { LANDMARKS, ZILIUJING_ZONE } from './landmarks.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const D = JSON.parse(fs.readFileSync(path.resolve(__dirname, '..', 'data', 'game-data.json'), 'utf8'));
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
const T = D.terrain;
const hbBuf = Buffer.from(T.hb, 'base64');
const q16 = new Int16Array(hbBuf.buffer, hbBuf.byteOffset, hbBuf.length / 2);
const H = (i) => q16[i] / 10;
function terrSample(x, z) {
  let fx = (x - T.x0) / T.dx, fz = (z - T.z0) / T.dz;
  fx = Math.max(0, Math.min(T.nx - 1.001, fx)); fz = Math.max(0, Math.min(T.nz - 1.001, fz));
  const ix = Math.floor(fx), iz = Math.floor(fz), tx = fx - ix, tz = fz - iz, i0 = iz * T.nx + ix, i1 = i0 + T.nx;
  const a = H(i0) + (H(i0 + 1) - H(i0)) * tx, b = H(i1) + (H(i1 + 1) - H(i1)) * tx;
  return a + (b - a) * tz;
}
let wTot = 0, wHi15 = 0, wHi30 = 0, wMax = 0, wpBad = 0, wpPart = 0, wpOk = 0;
for (const w of D.water || []) {
  const [a, b, c, d] = bbOf(w.p); let tot = 0, bad = 0, hi = 0;
  for (let z = c + 4; z < d; z += 8) for (let x = a + 4; x < b; x += 8) {
    if (!inPoly(x, z, w.p)) continue;
    const h = terrSample(x, z); tot++; wTot++; if (h > 0.15) { wHi15++; hi++; } if (h > 0.3) wHi30++; if (h > wMax) wMax = h;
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

console.log('== check-stats (V3.8) ==');
console.log(`buildings total ${D.buildings.length} (block-infill r>=2e9: ${newB.length})`);
console.log(`[覆盖] 原型区 ${cvProto.n} 栋 ${cvProto.km2.toFixed(3)} km² → ${cvProto.pct.toFixed(2)}% | 自流井核心 ${cvCore.n} 栋 ${cvCore.km2.toFixed(3)} km² → ${cvCore.pct.toFixed(2)}%`);
console.log(`[四不压] 压路 ${pressRoad} (最差侵入 ${(-worst).toFixed(2)} m) / 压水 ${pressWater} / 压绿 ${pressGreen} / 越界 ${outBox} / 违规合计 ${nonZero}`);
console.log(`[水域埋没] 采样 ${wTot} 点：h>0.15 ${(wHi15 / wTot * 100).toFixed(1)}%  h>0.30 ${(wHi30 / wTot * 100).toFixed(1)}%  最高 ${wMax.toFixed(2)} m  | 水域 ${wpBad} 片重度被埋 / ${wpPart} 片部分 / ${wpOk} 片正常`);
console.log(`[地形] 红圈节点 ${rzN}：h<0.05 ${(rzFlat / rzN * 100).toFixed(1)}%  (全图 flat ${(function () { let f = 0; for (let i = 0; i < q16.length; i++) if (q16[i] / 10 < 0.05) f++; return (f / q16.length * 100).toFixed(1); })()}%)`);
console.log(`[硬地] 全图 ${uTotal} 格 ${(uTotal * cellKm2).toFixed(2)} km² | 红圈 ${uRed} 格 ${(uRed * cellKm2).toFixed(2)} km² / ${rzArea.toFixed(2)} km² = ${(uRed * cellKm2 / rzArea * 100).toFixed(1)}%`);

const ok = pressRoad === 0 && pressWater === 0 && pressGreen === 0 && outBox === 0 && (wHi15 / wTot) <= 0.02;
if (STRICT) { console.log(ok ? 'STRICT OK' : 'STRICT FAIL'); process.exit(ok ? 0 : 1); }