// R50：模范街区建筑真实性清理（幂等）。
// 1) 清除 MODEL_DISTRICT 圆内全部 hsrc='infill' 的程序填充建筑（r=900000000/1900000000/2000000000 三批）；
// 2) 只补入带实景屋顶依据的 Overture 真实足迹（白名单 RAW 索引，卫星采样绿度/亮度合格且不在公园/地标/医院院区/施工场地/既有建筑内）；
// 3) 不在本轮新增任何程序性建筑。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MODEL_DISTRICT } from './landmarks.mjs';
import { HOSPITAL_SITE_POLY, pointInRing } from './hospital-model.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const DATA_PATH = path.join(root, 'data', 'game-data.json');
const RAW_PATH = path.join(root, 'data', 'raw_overture_zigong.json');
const WRITE = process.argv.includes('--write');
const D = JSON.parse(fs.readFileSync(DATA_PATH, 'utf8'));
const rawOv = JSON.parse(fs.readFileSync(RAW_PATH, 'utf8')).buildings;
const { cx, cz, r } = MODEL_DISTRICT;
const centroid = (p) => { let sx = 0, sz = 0; const n = p.length / 2; for (let i = 0; i < p.length; i += 2) { sx += p[i]; sz += p[i + 1]; } return [sx / n, sz / n]; };
const area = (p) => { let a = 0; for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) a += p[j] * p[i + 1] - p[i] * p[j + 1]; return Math.abs(a) / 2; };
const inD = (x, z) => Math.hypot(x - cx, z - cz) <= r;
const stats = (arr) => { let n = 0, ar = 0, hs = 0; for (const b of arr) { const c = centroid(b.p); if (!inD(c[0], c[1])) continue; n++; ar += area(b.p); hs += Number.isFinite(b.h) ? b.h : 0; } return { n, areaKm2: +(ar / 1e6).toFixed(4), coveragePct: +(ar / (Math.PI * r * r) * 100).toFixed(2), avgH: +(hs / n).toFixed(2) }; };
const before = stats(D.buildings);

// 1) 清除圆内程序填充（infill）
let removedInfill = 0; const removedBy = {};
D.buildings = D.buildings.filter((b) => {
  const [x, z] = centroid(b.p);
  if (b.hsrc === 'infill' && inD(x, z)) { removedInfill++; const k = Math.floor(b.r / 1e8) * 1e8; removedBy[k] = (removedBy[k] || 0) + 1; return false; }
  return true;
});

// 2) 白名单：经 R41/R50 卫星核实的 Overture 真实屋顶足迹（不在公园/地标保护带/医院院区/施工场地内，绿度≤25%、亮度≥60、面积≥40 m²）
const APPROVED_OVERTURE = [28874, 28875];   // (-3453.5,381.3) 51.5 m² / (-3463.5,380) 56 m²
const existingR = new Set(D.buildings.map((b) => b.r));
const added = [];
for (const oi of APPROVED_OVERTURE) {
  const rid = 1700000000 + oi;
  if (existingR.has(rid)) continue;
  const o = rawOv[oi]; if (!o) continue;
  const [x, z] = centroid(o.p);
  if (!inD(x, z) || pointInRing(x, z, HOSPITAL_SITE_POLY)) continue;
  // 高度：取 120 m 内既有真实建筑（排除 infill）的面积加权中位附近值，夹 6.6–15 m；没有邻居给 9.9 m（3 层）
  const near = [];
  for (const b of D.buildings) { if (b.hsrc === 'infill') continue; const [bx, bz] = centroid(b.p); const d = Math.hypot(bx - x, bz - z); if (d < 120) near.push(b.h); }
  near.sort((a, b) => a - b);
  const h = Math.max(6.6, Math.min(15, near.length ? near[Math.floor(near.length / 2)] : 9.9));
  const rec = { p: o.p.slice(), h: +h.toFixed(1), t: 0, n: '', r: rid, hsrc: 'overture', conf: 0.30 };
  if (WRITE) D.buildings.push(rec);
  added.push({ oi, r: rid, x: +x.toFixed(1), z: +z.toFixed(1), area: +area(o.p).toFixed(1), h: rec.h });
  existingR.add(rid);
}
if (WRITE) {
  D.meta.counts.buildings = D.buildings.length;
  fs.writeFileSync(DATA_PATH, JSON.stringify(D));
}
const after = stats(D.buildings);
console.log(JSON.stringify({ write: WRITE, removedInfill, removedBy, added, before, after, totalBuildings: D.buildings.length }, null, 1));
