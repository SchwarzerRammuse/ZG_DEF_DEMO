// A7-1 复评（C2 R36，只读离线）：模范街区 523 栋在「真实山城地形 + 公园/水系/道路」约束下的
// 覆盖率、均高与可建用地口径。用法：node tools/a7-1-reeval.mjs [--json]
// 口径：district-gate 的 MODEL_DISTRICT（-3650,830,R520，0.8495 km²）；10 m 网格质心统计；
// 可建用地 = 圆内 − 水域多边形 − 公园多边形 − 道路缓冲（w/2+1.5 m）；坡度按 10 m 中心差分。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MODEL_DISTRICT } from './landmarks.mjs';
import { makeTerrainSampler } from './terrain-hi.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const D = JSON.parse(fs.readFileSync(path.join(root, 'data/game-data.json'), 'utf8'));
const T = D.terrain, S = makeTerrainSampler(T, D.terrainHi);
const { cx: CX, cz: CZ, r: R } = MODEL_DISTRICT;
const AS_JSON = process.argv.includes('--json');
const polyArea = (p) => { let a = 0; for (let i = 0; i < p.length; i += 2) { const j = (i + 2) % p.length; a += p[i] * p[j + 1] - p[j] * p[i + 1]; } return Math.abs(a) / 2; };
const centroid = (p) => { let x = 0, z = 0, n = p.length / 2; for (let i = 0; i < p.length; i += 2) { x += p[i]; z += p[i + 1]; } return [x / n, z / n]; };
const inPoly = (p, x, z) => { let c = false; for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) { const xi = p[i], zi = p[i + 1], xj = p[j], zj = p[j + 1]; if (((zi > z) !== (zj > z)) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) c = !c; } return c; };
const bboxNear = (p) => { let a = 1e9, b = -1e9, c = 1e9, d = -1e9; for (let i = 0; i < p.length; i += 2) { a = Math.min(a, p[i]); b = Math.max(b, p[i]); c = Math.min(c, p[i + 1]); d = Math.max(d, p[i + 1]); } return b >= CX - R && a <= CX + R && d >= CZ - R && c <= CZ + R; };
const pct = (arr, q) => { const a = arr.slice().sort((x, y) => x - y); return a.length ? a[Math.min(a.length - 1, Math.floor(q * (a.length - 1)))] : 0; };

const bs = [];
for (const b of D.buildings || []) {
  const [x, z] = centroid(b.p);
  if (Math.hypot(x - CX, z - CZ) <= R) bs.push({ b, x, z, area: polyArea(b.p) });
}
const hs = bs.map((o) => o.b.h || 0);
const foot = bs.map((o) => o.area);
const hsrc = {};
for (const o of bs) hsrc[o.b.hsrc || 'none'] = (hsrc[o.b.hsrc || 'none'] || 0) + 1;
const bAreaM2 = foot.reduce((s, v) => s + v, 0);

// 道路缓冲（w/2+1.5 m）：3 m 采样点 + 20 m 分桶
const roadPts = [];
let roadInsideM = 0, roadWidthSumM = 0;
for (const r of D.roads || []) {
  if (r.w < 4 || r.tn) continue;
  const rad = r.w / 2 + 1.5;
  for (let i = 0; i + 3 < r.p.length; i += 2) {
    const x1 = r.p[i], z1 = r.p[i + 1], x2 = r.p[i + 2], z2 = r.p[i + 3], L = Math.hypot(x2 - x1, z2 - z1);
    if (L < 0.5) continue;
    const n = Math.max(1, Math.ceil(L / 3));
    for (let k = 0; k <= n; k++) { const t = k / n; roadPts.push([x1 + (x2 - x1) * t, z1 + (z2 - z1) * t, rad]); }
    for (let k = 0; k < n; k++) {
      const t = (k + 0.5) / n, mx = x1 + (x2 - x1) * t, mz = z1 + (z2 - z1) * t;
      if (Math.hypot(mx - CX, mz - CZ) <= R) { roadInsideM += L / n; roadWidthSumM += (L / n) * r.w; }
    }
  }
}
const BIN = 20, rb = new Map();
for (const [x, z, rad] of roadPts) {
  const i = Math.floor(x / BIN), j = Math.floor(z / BIN), k = i + ',' + j;
  if (!rb.has(k)) rb.set(k, []);
  rb.get(k).push([x, z, rad]);
}
const nearRoad = (x, z) => {
  const i = Math.floor(x / BIN), j = Math.floor(z / BIN);
  for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
    const arr = rb.get((i + a) + ',' + (j + b)); if (!arr) continue;
    for (const [px, pz, rad] of arr) if (Math.hypot(x - px, z - pz) <= rad) return true;
  }
  return false;
};
const waterPolys = (D.water || []).filter((w) => bboxNear(w.p));
const parkPolys = (D.parks || []).filter((w) => bboxNear(w.p));
const CK = 10, cellKm2 = (CK * CK) / 1e6;
let tot = 0, water = 0, park = 0, road = 0, buildable = 0;
const slopes = [];
for (let x = CX - R; x <= CX + R; x += CK) for (let z = CZ - R; z <= CZ + R; z += CK) {
  if (Math.hypot(x - CX, z - CZ) > R) continue;
  tot++;
  if (waterPolys.some((w) => inPoly(w.p, x, z))) { water++; continue; }
  if (parkPolys.some((w) => inPoly(w.p, x, z))) { park++; continue; }
  if (nearRoad(x, z)) { road++; continue; }
  buildable++;
  const sx = (S.sample(x + 5, z) - S.sample(x - 5, z)) / 10, sz = (S.sample(x, z + 5) - S.sample(x, z - 5)) / 10;
  slopes.push(Math.hypot(sx, sz));
}
const bKm2 = buildable * cellKm2;
const gentleKm2 = bKm2 * (slopes.filter((v) => v < 0.20).length / Math.max(1, slopes.length));
const circleKm2 = (Math.PI * R * R) / 1e6;
const out = {
  date: new Date().toISOString(), schema: 'a7-1-reeval-v1',
  district: { ...MODEL_DISTRICT, circleKm2: +circleKm2.toFixed(4) },
  buildings: {
    count: bs.length, footprintKm2: +(bAreaM2 / 1e6).toFixed(4), districtCoveragePct: +((bAreaM2 / 1e6) / circleKm2 * 100).toFixed(2),
    buildableCoveragePct: +((bAreaM2 / 1e6) / bKm2 * 100).toFixed(1), gentleCoveragePct: +((bAreaM2 / 1e6) / gentleKm2 * 100).toFixed(1),
    heightAvgM: +(hs.reduce((s, v) => s + v, 0) / Math.max(1, hs.length)).toFixed(2), heightP10: pct(hs, 0.1), heightP50: pct(hs, 0.5), heightP90: pct(hs, 0.9), heightMax: Math.max(...hs),
    heightBuckets: { lt9: hs.filter((h) => h < 9).length, h9to18: hs.filter((h) => h >= 9 && h < 18).length, h18to30: hs.filter((h) => h >= 18 && h < 30).length, ge30: hs.filter((h) => h >= 30).length, ge50: hs.filter((h) => h >= 50).length },
    footprintM2: { p10: Math.round(pct(foot, 0.1)), p50: Math.round(pct(foot, 0.5)), p90: Math.round(pct(foot, 0.9)), max: Math.round(Math.max(...foot)) },
    hsrc,
  },
  land: {
    totalKm2: +(tot * cellKm2).toFixed(3), waterKm2: +(water * cellKm2).toFixed(3), parkKm2: +(park * cellKm2).toFixed(3), roadBufferKm2: +(road * cellKm2).toFixed(3),
    roadInsideKm: +(roadInsideM / 1000).toFixed(1), roadMeanWidthM: +(roadInsideM > 0 ? roadWidthSumM / roadInsideM : 0).toFixed(1),
    buildableKm2: +bKm2.toFixed(3), gentleLt20Km2: +gentleKm2.toFixed(3),
    buildableSlopeP50Pct: +(pct(slopes, 0.5) * 100).toFixed(1), buildableSlopeP90Pct: +(pct(slopes, 0.9) * 100).toFixed(1),
    buildableSlopeLt10Pct: +(slopes.filter((v) => v < 0.10).length / Math.max(1, slopes.length) * 100).toFixed(1),
    buildableSlopeLt20Pct: +(slopes.filter((v) => v < 0.20).length / Math.max(1, slopes.length) * 100).toFixed(1),
    buildableSlopeGE30Pct: +(slopes.filter((v) => v >= 0.30).length / Math.max(1, slopes.length) * 100).toFixed(1),
  },
  targets: {
    note: 'C3-B 目标建议（待 R36 评审/用户确认；district-gate 现行 floor 5.3%/11.0 本轮不改）',
    districtCoveragePct: [13.5, 15.5], avgHeightM: [12.0, 13.5], tall30: [4, 8],
    districtCoverageFootprintKm2: [+(circleKm2 * 0.135).toFixed(3), +(circleKm2 * 0.155).toFixed(3)],
    equivalentBuildableCoveragePct: [+((circleKm2 * 0.135) / bKm2 * 100).toFixed(1), +((circleKm2 * 0.155) / bKm2 * 100).toFixed(1)],
    oldTarget20Pct: { districtFootprintKm2: +(circleKm2 * 0.20).toFixed(3), asBuildablePct: +((circleKm2 * 0.20) / bKm2 * 100).toFixed(1), asGentlePct: +((circleKm2 * 0.20) / gentleKm2 * 100).toFixed(1) },
  },
};
if (AS_JSON) console.log(JSON.stringify(out, null, 2));
else {
  console.log(`== A7-1 复评（模范街区 R=${R} m）==`);
  console.log(`建筑 ${out.buildings.count} 栋 / 基底 ${out.buildings.footprintKm2} km² / 区块覆盖 ${out.buildings.districtCoveragePct}%（可建用地 ${out.buildings.buildableCoveragePct}%、缓坡<20% ${out.buildings.gentleCoveragePct}%）`);
  console.log(`高度均 ${out.buildings.heightAvgM} / P10 ${out.buildings.heightP10} / P50 ${out.buildings.heightP50} / P90 ${out.buildings.heightP90} / max ${out.buildings.heightMax} m；<9m ${out.buildings.heightBuckets.lt9} / 9-18m ${out.buildings.heightBuckets.h9to18} / 18-30m ${out.buildings.heightBuckets.h18to30} / ≥30m ${out.buildings.heightBuckets.ge30} / ≥50m ${out.buildings.heightBuckets.ge50}`);
  console.log(`土地 ${out.land.totalKm2} km² = 水域 ${out.land.waterKm2} + 公园 ${out.land.parkKm2} + 道路缓冲 ${out.land.roadBufferKm2} + 可建 ${out.land.buildableKm2}（缓坡<20% ${out.land.gentleLt20Km2}；圆内道路 ${out.land.roadInsideKm} km，均宽 ${out.land.roadMeanWidthM} m）`);
  console.log(`可建用地坡度 P50 ${out.land.buildableSlopeP50Pct}% / P90 ${out.land.buildableSlopeP90Pct}% / <10% ${out.land.buildableSlopeLt10Pct}% / <20% ${out.land.buildableSlopeLt20Pct}% / ≥30% ${out.land.buildableSlopeGE30Pct}%`);
  console.log(`旧 20% 区块覆盖 = ${out.targets.oldTarget20Pct.districtFootprintKm2} km² = 可建 ${out.targets.oldTarget20Pct.asBuildablePct}% / 缓坡 ${out.targets.oldTarget20Pct.asGentlePct}%`);
  console.log(`建议 C3-B 目标：区块覆盖 ${out.targets.districtCoveragePct[0]}–${out.targets.districtCoveragePct[1]}% / 均高 ${out.targets.avgHeightM[0]}–${out.targets.avgHeightM[1]} m / ≥30m ${out.targets.tall30[0]}–${out.targets.tall30[1]} 栋`);
}