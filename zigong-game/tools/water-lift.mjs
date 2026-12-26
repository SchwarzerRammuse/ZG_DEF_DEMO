// R9 P1-3：水面抬升量诊断 —— 运行时水面高程 wy（waterYFor ①②③）相对自然地形 hNat（raw DEM − 河面均值）的抬升量。
// 目的：防止以后靠整体抬水面掩盖地形问题（水面既用于绘制又用于埋没判定时，门禁无法自证）。
// 只输出 WARN，不改变任何门禁判定；阈值 liftMedian > 2.0 m 或 liftP90 > 4.0 m 标 WARN。
// 用法：node tools/water-lift.mjs [--out tools/water-lift.json]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { decodeTerrain, sampleTerrain } from '../src/core/terrain.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dataDir = path.resolve(__dirname, '..', 'data');
const D = JSON.parse(fs.readFileSync(path.join(dataDir, 'game-data.json'), 'utf8'));
const raw = JSON.parse(fs.readFileSync(path.join(dataDir, 'raw_terrain_hires.json'), 'utf8'));
const outFile = process.argv.includes('--out') ? process.argv[process.argv.indexOf('--out') + 1] : path.join(__dirname, 'water-lift.json');

// raw 3×3 平滑 + BASE（与 process-terrain.mjs 同口径）
function smooth() {
  const e = Float32Array.from(raw.elev), out = new Float32Array(raw.nx * raw.nz);
  for (let iz = 0; iz < raw.nz; iz++) for (let ix = 0; ix < raw.nx; ix++) {
    let s = 0, w = 0;
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) { const jx = ix + b, jz = iz + a; if (jx < 0 || jx >= raw.nx || jz < 0 || jz >= raw.nz) continue; const wt = (a === 0 ? 2 : 1) * (b === 0 ? 2 : 1); s += e[jz * raw.nx + jx] * wt; w += wt; }
    out[iz * raw.nx + ix] = s / w;
  }
  return out;
}
const e = smooth();
const sampleRaw = (x, z) => {
  let fx = Math.max(0, Math.min(raw.nx - 1.001, (x - raw.x0) / raw.dx)), fz = Math.max(0, Math.min(raw.nz - 1.001, (z - raw.z0) / raw.dz));
  const ix = Math.floor(fx), iz = Math.floor(fz), tx = fx - ix, tz = fz - iz, i0 = iz * raw.nx + ix, i1 = i0 + raw.nx;
  const a = e[i0] + (e[i0 + 1] - e[i0]) * tx, b = e[i1] + (e[i1 + 1] - e[i1]) * tx;
  return a + (b - a) * tz;
};
let riverSum = 0, riverN = 0;
for (const w of D.waters || []) { if (w.w < 20) continue; for (let i = 0; i < w.p.length; i += 2) { riverSum += sampleRaw(w.p[i], w.p[i + 1]); riverN++; } }
const BASE = riverN ? riverSum / riverN : 292;
// C5a：模范街区高密窗口内自然参考改用 z15 参考网格 − Y0=288（与 terrainHi 同基准）；窗口外保持 raw−BASE
let refS = null, refY0 = null, refW = null;
try {
  const rf = JSON.parse(fs.readFileSync(path.join(__dirname, 'district-dem-ref.json'), 'utf8'));
  const b = Buffer.from(rf.grid.hb, 'base64'), w = rf.window, q = new Int16Array(w.nx * w.nz);
  for (let i = 0; i < q.length; i++) q[i] = b.readInt16LE(i * 2);
  refW = w; refY0 = rf.y0;
  refS = (x, z) => {
    let fx = Math.max(0, Math.min(w.nx - 1.001, (x - w.x0) / w.dx)), fz = Math.max(0, Math.min(w.nz - 1.001, (z - w.z0) / w.dz));
    const ix = Math.floor(fx), iz = Math.floor(fz), u = fx - ix, v = fz - iz, i0 = iz * w.nx + ix;
    const ha = q[i0] / 10, hb = q[i0 + w.nx] / 10, hc = q[i0 + 1] / 10, hd = q[i0 + w.nx + 1] / 10;
    return u + v <= 1 ? ha + (hc - ha) * u + (hb - ha) * v : hd + (hb - hd) * (1 - u) + (hc - hd) * (1 - v);
  };
} catch { /* 参考网格缺失则退回 raw−BASE */ }
const hNat = (x, z) => {
  if (refS && x >= refW.x0 && x <= refW.x0 + (refW.nx - 1) * refW.dx && z >= refW.z0 && z <= refW.z0 + (refW.nz - 1) * refW.dz) return Math.max(0, refS(x, z) - refY0);
  return Math.max(0, sampleRaw(x, z) - BASE);
};

// 运行时地形（对角线三角剖分；C5a 起自动走 terrainHi 高密覆盖层）
const T = decodeTerrain(D.terrain, D.terrainHi);
function terrSample(x, z) { return sampleTerrain(T, x, z); }
const inPoly = (x, z, p) => { let ins = false; for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) { const xi = p[i], zi = p[i + 1], xj = p[j], zj = p[j + 1]; if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) ins = !ins; } return ins; };
const WATER_Y = 0.14;
const padCl = (D.landmarkPads || []).filter((p) => p.pad && p.r > 0).map((p) => ({ id: p.id, x: p.x, z: p.z, r: p.r, base: p.base }));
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
  const ts = pts.map(([x, z]) => terrSample(x, z)), sorted = [...ts].sort((x, y) => x - y), m = ts.length;
  const tMin = sorted[0], tMax = sorted[m - 1], med = sorted[m >> 1];
  let best = null;
  for (const cl of padCl) { let inside = 0; for (const [x, z] of pts) if (Math.hypot(x - cl.x, z - cl.z) <= cl.r) inside++; const frac = inside / pts.length; if (frac > 0 && (!best || frac > best.frac)) best = { c: cl, frac }; }
  if (best && best.frac >= 0.5) return best.c.base + 0.15;
  if (best && small) { const y = best.c.base + 0.15; if (ts.filter((t) => t < y - 0.5).length / m <= 0.25) return y; }
  if (tMax - tMin <= 2.0 && tMax > WATER_Y + 0.3) return tMax + 0.12;
  if (med <= WATER_Y + 0.3) return WATER_Y;
  const near = ts.filter((t) => Math.abs(t - med) <= 1.0).length / m;
  return near >= 0.85 ? med + 0.12 : WATER_Y;
}
const q = (arr, p) => arr.length ? arr[Math.min(arr.length - 1, Math.max(0, Math.floor((arr.length - 1) * p)))] : 0;
const rows = [];
for (let wi = 0; wi < (D.water || []).length; wi++) {
  const w = D.water[wi], p = w.p; let a = 1e9, b = -1e9, c = 1e9, d = -1e9;
  for (let i = 0; i < p.length; i += 2) { a = Math.min(a, p[i]); b = Math.max(b, p[i]); c = Math.min(c, p[i + 1]); d = Math.max(d, p[i + 1]); }
  const wy = waterYFor(w);
  const lifts = [];
  for (let z = c + 4; z < d; z += 8) for (let x = a + 4; x < b; x += 8) if (inPoly(x, z, p)) lifts.push(wy - hNat(x, z));
  if (!lifts.length) continue;
  lifts.sort((x, y) => x - y);
  const med = q(lifts, 0.5), p90 = q(lifts, 0.9), mx = lifts[lifts.length - 1], mn = lifts[0];
  let nearLm = null, bd = 1e9;
  for (const l of padCl) { const dd = Math.hypot((a + b) / 2 - l.x, (c + d) / 2 - l.z) - l.r; if (dd < bd) { bd = dd; nearLm = l.id; } }
  rows.push({ idx: wi, nearLandmark: nearLm, areaM2: Math.round(lifts.length * 64), wy: +wy.toFixed(2), natMedian: +(wy - med).toFixed(2), liftMedian: +med.toFixed(2), liftP90: +p90.toFixed(2), liftMax: +mx.toFixed(2), liftMin: +mn.toFixed(2), warn: med > 2.0 || p90 > 4.0 });
}
rows.sort((x, y) => y.liftMedian - x.liftMedian);
const warnRows = rows.filter((r) => r.warn);
const out = {
  date: new Date().toISOString(), generatedBy: 'tools/water-lift.mjs',
  baseline: { baseRiverM: +BASE.toFixed(2), refY0: refY0 ?? null, hiWindow: refW ? { x0: refW.x0, z0: refW.z0, x1: +(refW.x0 + (refW.nx - 1) * refW.dx).toFixed(1), z1: +(refW.z0 + (refW.nz - 1) * refW.dz).toFixed(1) } : null, note: '窗口内 hNat = z15 参考网格平滑 − Y0（C5a）；窗口外 = raw 3×3 平滑 DEM − BASE' },
  thresholds: { warnLiftMedianM: 2.0, warnLiftP90M: 4.0 },
  summary: { polygons: rows.length, warnCount: warnRows.length, maxLiftMedian: rows[0]?.liftMedian ?? null, maxLiftAt: rows[0] ?? null },
  warn: warnRows.slice(0, 20),
  top20: rows.slice(0, 20),
};
fs.writeFileSync(outFile, JSON.stringify(out));
console.log(`water-lift: ${rows.length} 片水面，超阈值 WARN ${warnRows.length} 片（阈值 median>2m / p90>4m）；最大抬升中位 ${rows[0]?.liftMedian ?? 0} m@${rows[0]?.nearLandmark ?? '-'} idx${rows[0]?.idx ?? '-'}`);
for (const r of rows.slice(0, 8)) console.log(`  idx${r.idx} near ${r.nearLandmark} wy=${r.wy} lift med ${r.liftMedian} p90 ${r.liftP90} max ${r.liftMax}${r.warn ? '  WARN' : ''}`);
if (warnRows.length) console.log(`WARN: ${warnRows.length} 片水面相对自然地形抬升超阈值，详见 ${path.relative(process.cwd(), outFile)}`);
