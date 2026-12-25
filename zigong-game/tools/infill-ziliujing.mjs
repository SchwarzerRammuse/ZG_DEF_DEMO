// V3.6 自流井区街区填充（独立补数脚本）：
// 本机 data/ 只有东块 OSM 原始抓取（raw_* 不入库），不方便整包重建；
// 这里直接读现有 data/game-data.json（已含 V3.1 西扩 + V3.2 贡井/艾叶填充），
// 沿自流井区（自流井老城 — 汇东 — 南湖）OSM 路网两侧追加确定性的街景建筑轮廓。
// 算法与 tools/build-data.mjs 的 ZONES 填充一致（固定种子，可复现）。
// 用法：node tools/infill-ziliujing.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { NOBUILD } from './landmarks.mjs'; // 地标禁建圆单一数据源（V3.8）

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dataFile = path.resolve(__dirname, '..', 'data', 'game-data.json');
const d = JSON.parse(fs.readFileSync(dataFile, 'utf8'));
const { roads, rails, waters, water, parks, greens, buildings } = d;
// V3.8 幂等 + id 段迁移：
//   旧版自流井填充 r = 900049423 + 7*i（与 OSM way id 9–10 亿段重叠，有碰撞风险）→ 按精确序列删除迁移；
//   新版 r = 1900000000 + i（OSM 最大 1.57e9 之上、街坊级填充 2e9 之下），重跑先删再建。
{
  const legacy = (r) => r >= 900049423 && r <= 900061666 && (r - 900049423) % 7 === 0;
  let nOld = 0;
  for (let i = buildings.length - 1; i >= 0; i--) { const r = buildings[i].r; if ((r >= 1900000000 && r < 2000000000) || legacy(r)) { buildings.splice(i, 1); nOld++; } }
  if (nOld) console.log('removed', nOld, 'old ziliujing infill buildings');
}
const mul = (a) => () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const rng = mul(20261223);
// NOBUILD：15 处地标禁建圆由 tools/landmarks.mjs 统一提供（V3.8 起不再硬编码，曾缺自流井老街、王爷庙 x 偏差 5 m）
const inPoly = (x, z, flat) => { let inside = false; for (let i = 0, j = flat.length - 2; i < flat.length; j = i, i += 2) { const xi = flat[i], zi = flat[i + 1], xj = flat[j], zj = flat[j + 1]; if (((zi > z) !== (zj > z)) && (x < ((xj - xi) * (z - zi)) / (zj - zi) + xi)) inside = !inside; } return inside; };
const blockers = [...water.map((w) => w.p), ...parks.map((p) => p.p), ...greens.map((g) => g.p)];
const blockerBB = blockers.map((p) => { let a = 1e9, b = -1e9, c = 1e9, e = -1e9; for (let i = 0; i < p.length; i += 2) { a = Math.min(a, p[i]); b = Math.max(b, p[i]); c = Math.min(c, p[i + 1]); e = Math.max(e, p[i + 1]); } return [a, c, b, e]; });
const inBlocked = (x, z) => { for (let k = 0; k < blockers.length; k++) { const bb = blockerBB[k]; if (x < bb[0] || x > bb[2] || z < bb[1] || z > bb[3]) continue; if (inPoly(x, z, blockers[k])) return true; } return false; };
const SC = 60, segGrid = new Map();
const addSeg = (x1, z1, x2, z2, hw) => { const c0x = Math.floor(Math.min(x1, x2) / SC), c1x = Math.floor(Math.max(x1, x2) / SC), c0z = Math.floor(Math.min(z1, z2) / SC), c1z = Math.floor(Math.max(z1, z2) / SC); const it = { x1, z1, x2, z2, hw }; for (let gx = c0x; gx <= c1x; gx++) for (let gz = c0z; gz <= c1z; gz++) { const k = gx + ',' + gz; let a = segGrid.get(k); if (!a) { a = []; segGrid.set(k, a); } a.push(it); } };
for (const r of roads) { if (r.w < 3.2) continue; for (let i = 0; i + 3 < r.p.length; i += 2) addSeg(r.p[i], r.p[i + 1], r.p[i + 2], r.p[i + 3], r.w / 2); }
for (const r of rails) { for (let i = 0; i + 3 < r.p.length; i += 2) addSeg(r.p[i], r.p[i + 1], r.p[i + 2], r.p[i + 3], 2.6); }
for (const w of waters) { for (let i = 0; i + 3 < w.p.length; i += 2) addSeg(w.p[i], w.p[i + 1], w.p[i + 2], w.p[i + 3], w.w / 2 + 3.5); }
const segClear = (x, z, pad) => {
  const gx = Math.floor(x / SC), gz = Math.floor(z / SC);
  for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
    const arr = segGrid.get((gx + a) + ',' + (gz + b)); if (!arr) continue;
    for (const s of arr) {
      const dx = s.x2 - s.x1, dz = s.z2 - s.z1, L2 = dx * dx + dz * dz || 1;
      let t = ((x - s.x1) * dx + (z - s.z1) * dz) / L2; t = t < 0 ? 0 : t > 1 ? 1 : t;
      if (Math.hypot(x - (s.x1 + dx * t), z - (s.z1 + dz * t)) < s.hw + pad) return false;
    }
  }
  return true;
};
const OC = 16, occList = [];
for (const b of buildings) { const p = b.p; let sx = 0, sz = 0; const n = p.length / 2; for (let i = 0; i < p.length; i += 2) { sx += p[i]; sz += p[i + 1]; } const cx = sx / n, cz = sz / n; let r = 0; for (let i = 0; i < p.length; i += 2) r = Math.max(r, Math.hypot(p[i] - cx, p[i + 1] - cz)); occList.push({ x: cx, z: cz, r: Math.max(2.5, Math.min(14, r)) }); }
const occIdx = new Map();
occList.forEach((o, i) => { const k = Math.floor(o.x / OC) + ',' + Math.floor(o.z / OC); let a = occIdx.get(k); if (!a) { a = []; occIdx.set(k, a); } a.push(i); });
const occAdd2 = (x, z, r) => { const i = occList.length; occList.push({ x, z, r }); const k = Math.floor(x / OC) + ',' + Math.floor(z / OC); let a = occIdx.get(k); if (!a) { a = []; occIdx.set(k, a); } a.push(i); };
const occHit2 = (x, z, r) => {
  const gx = Math.floor(x / OC), gz = Math.floor(z / OC);
  for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) { const arr = occIdx.get((gx + a) + ',' + (gz + b)); if (!arr) continue; for (const i of arr) { const o = occList[i]; if (Math.hypot(o.x - x, o.z - z) < r + o.r * 0.78 + 0.6) return true; } }
  return false;
};

const zn = { name: 'ziliujing', minX: -4750, maxX: -2800, minZ: 120, maxZ: 4650, target: 1750 };
const before = buildings.length;
const cand = [];
for (const r of roads) {
  if (r.c > 2 || r.w < 4 || r.b || r.tn) continue;
  if (/高速/.test(r.n || '')) continue;
  let len = 0, inside = false;
  for (let i = 0; i + 3 < r.p.length; i += 2) {
    const mx = (r.p[i] + r.p[i + 2]) / 2, mz = (r.p[i + 1] + r.p[i + 3]) / 2;
    if (mx >= zn.minX && mx <= zn.maxX && mz >= zn.minZ && mz <= zn.maxZ) inside = true;
    len += Math.hypot(r.p[i + 2] - r.p[i], r.p[i + 3] - r.p[i + 1]);
  }
  if (inside && len >= 16) cand.push(r);
}
for (let i = cand.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [cand[i], cand[j]] = [cand[j], cand[i]]; }
let placed = 0, tries = 0; const styleCount = {};
for (const r of cand) {
  if (placed >= zn.target) break;
  const p = r.p, hw = r.w / 2;
  let acc = 0;
  for (let i = 0; i + 3 < p.length && placed < zn.target; i += 2) {
    const x1 = p[i], z1 = p[i + 1], x2 = p[i + 2], z2 = p[i + 3];
    const segL = Math.hypot(x2 - x1, z2 - z1);
    if (segL < 4) continue;
    const tx = (x2 - x1) / segL, tz = (z2 - z1) / segL;
    const nx = -tz, nz = tx;
    for (let dd = (acc % 4); dd < segL && placed < zn.target;) {
      dd += 9 + rng() * 7;
      if (dd >= segL) break;
      const px = x1 + tx * dd, pz = z1 + tz * dd;
      if (px < zn.minX || px > zn.maxX || pz < zn.minZ || pz > zn.maxZ) continue;
      for (const side of [-1, 1]) {
        if (placed >= zn.target) break;
        if (rng() < 0.12) continue;
        tries++;
        const hx0 = (9 + rng() * 7) / 2;
        const hz0 = (7.5 + rng() * 4) / 2;
        const gap = 0.9 + rng() * 1.9;
        const off = hw + gap + hz0;
        const cx = px + nx * side * off, cz = pz + nz * side * off;
        const rad = Math.hypot(hx0, hz0);
        let no = false;
        for (const nb of NOBUILD) if (Math.hypot(cx - nb[0], cz - nb[1]) < nb[2] + rad * 0.75) { no = true; break; }
        if (no) continue;
        if (!segClear(cx, cz, 0.7)) continue;
        let cornerHit = false;
        for (const [cu, cv] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { const qx = cx + tx * hx0 * cu + nx * hz0 * cv, qz = cz + tz * hx0 * cu + nz * hz0 * cv; if (!segClear(qx, qz, 0.6)) { cornerHit = true; break; } }
        if (cornerHit) continue;
        if (inBlocked(cx, cz) || inBlocked(cx + hx0 * tx + hz0 * nx, cz + hx0 * tz + hz0 * nz)) continue;
        if (occHit2(cx, cz, rad)) continue;
        const oldCore = cz < 1450 && cx > -4700;
        const u = rng();
        let t = 0, h;
        if (oldCore) {
          if (u < 0.66) { t = 0; h = 7.0 + rng() * 6.5; }
          else if (u < 0.9) { t = 2; h = 10.0 + rng() * 6.0; }
          else { t = 1; h = 18 + rng() * 10; }
        } else {
          if (r.c === 0 && u < 0.24) { t = 1; h = 22 + rng() * 18; }
          else if (u < 0.06) { t = 1; h = 18 + rng() * 8; }
          else if (r.c <= 1 && u < 0.44) { t = 2; h = 11 + rng() * 9; }
          else { t = 0; h = 9 + rng() * 9; }
        }
        h = Math.round(Math.max(6, Math.min(40, h)) * 10) / 10;
        const pt = (su, sv) => [Math.round(cx + tx * hx0 * su + nx * hz0 * sv), Math.round(cz + tz * hx0 * su + nz * hz0 * sv)];
        const A = pt(-1, -1), B = pt(1, -1), C = pt(1, 1), D = pt(-1, 1);
        buildings.push({ p: [A[0], A[1], B[0], B[1], C[0], C[1], D[0], D[1]], h, t, n: '', r: 1900000000 + placed, hsrc: 'infill', conf: 0.2 });
        occAdd2(cx, cz, rad);
        placed++;
        const key = (oldCore ? 'old:' : 'new:') + 't' + t;
        styleCount[key] = (styleCount[key] || 0) + 1;
      }
    }
    acc += segL;
  }
}
d.meta.counts.buildings = buildings.length;
fs.writeFileSync(dataFile, JSON.stringify(d));
console.log('ziliujing infill placed', placed, 'tries', tries, 'roads', cand.length, JSON.stringify(styleCount));
console.log('buildings', before, '->', buildings.length, 'file MB', (fs.statSync(dataFile).size / 1048576).toFixed(2));