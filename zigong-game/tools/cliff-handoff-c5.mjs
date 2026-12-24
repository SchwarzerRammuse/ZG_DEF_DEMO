// R9 移交清单：把 nat-eng-gate 的「距 ≥15 m 陡坎 ≤120 m 的陡坡路廊采样」导出为 C5 可施工清单。
// 口径与 nat-eng-gate.mjs 完全一致：10 m 步长采样、地形对角线三角剖分（src/game.js terrSample）、
// 陡坎边 = 55 m 格边落差 ≥15 m、陡坡 = |Δh|/ds > 8%；圈内/圈外均列出（圈内 38 条亦移交 C5）。
// 用法：node tools/cliff-handoff-c5.mjs [--out tools/cliff-handoff-c5.json]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { LANDMARKS } from './landmarks.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dataDir = path.resolve(__dirname, '..', 'data');
const D = JSON.parse(fs.readFileSync(path.join(dataDir, 'game-data.json'), 'utf8'));
const outFile = process.argv.includes('--out') ? process.argv[process.argv.indexOf('--out') + 1] : path.join(__dirname, 'cliff-handoff-c5.json');

// ---- 1) 还原每条 road 的 OSM way id（与 build-data.mjs 同序重建） ----
const LAT0 = 29.36, LON0 = 104.805, M_PER_LAT = 110540, M_PER_LON = 111320 * Math.cos((LAT0 * Math.PI) / 180);
const proj = (lat, lon) => [Math.round((lon - LON0) * M_PER_LON), Math.round((LAT0 - lat) * M_PER_LAT)];
const CLIP = { minX: -13100, maxX: 7600, minZ: -11100, maxZ: 8200 };
function clipPolyline(flat) {
  const out = []; let cur = null; const n = flat.length / 2;
  for (let i = 0; i + 3 < n * 2; i += 2) {
    const x1 = flat[i], z1 = flat[i + 1], x2 = flat[i + 2], z2 = flat[i + 3], dx = x2 - x1, dz = z2 - z1;
    let t0 = 0, t1 = 1, ok = true;
    for (const [p, q] of [[-dx, x1 - CLIP.minX], [dx, CLIP.maxX - x1], [-dz, z1 - CLIP.minZ], [dz, CLIP.maxZ - z1]]) {
      if (p === 0) { if (q < 0) { ok = false; break; } }
      else { const r = q / p; if (p < 0) { if (r > t1) { ok = false; break; } if (r > t0) t0 = r; } else { if (r < t0) { ok = false; break; } if (r < t1) t1 = r; } }
    }
    if (!ok) { cur = null; continue; }
    const ax = x1 + dx * t0, az = z1 + dz * t0, bx = x1 + dx * t1, bz = z1 + dz * t1;
    if (!cur) { cur = [ax, az]; out.push(cur); }
    else { const lx = cur[cur.length - 2], lz = cur[cur.length - 1]; if (Math.hypot(lx - ax, lz - az) > 0.5) { cur = [ax, az]; out.push(cur); } }
    cur.push(bx, bz); if (t1 < 1) cur = null;
  }
  return out.filter((r) => { let len = 0; for (let i = 2; i < r.length; i += 2) len += Math.hypot(r[i] - r[i - 2], r[i + 1] - r[i - 1]); return len >= 3; });
}
const raw = JSON.parse(fs.readFileSync(path.join(dataDir, 'raw_osm_features.json'), 'utf8'));
const nodes = new Map(), featWays = new Map();
for (const el of raw.elements || []) { if (el.type === 'node' && el.lat !== undefined) nodes.set(el.id, [el.lat, el.lon]); else if (el.type === 'way') featWays.set(el.id, el); }
const wayRoadIds = [];
const BAD_HW = new Set(['proposed', 'construction', 'abandoned', 'disused', 'platform', 'raceway', 'corridor']);
for (const w of featWays.values()) {
  const t = w.tags || {}; if (!t.highway || BAD_HW.has(t.highway)) continue;
  const rawPts = [];
  for (const nid of w.nodes || []) { const nd = nodes.get(nid); if (nd) rawPts.push([nd[0], nd[1]]); }
  if (rawPts.length < 2) continue;
  const flatAll = []; for (const [la, lo] of rawPts) { const p = proj(la, lo); flatAll.push(p[0], p[1]); }
  const pieces = clipPolyline(flatAll);
  for (let k = 0; k < pieces.length; k++) { if (pieces[k].length >= 4) wayRoadIds.push({ wayId: w.id, piece: k, n: pieces[k].length }); }
}
// 与 game-data roads 顺序对齐（build-data 的 clipPolyline 过滤与本函数一致；若数量不符则退化为坐标匹配）
let roadWay = [];
if (wayRoadIds.length === (D.roads || []).length) {
  let ok = true;
  for (let i = 0; i < D.roads.length; i += 4) { if (D.roads[i].p.length !== wayRoadIds[i].n) { ok = false; break; } }
  if (ok) roadWay = wayRoadIds;
}
if (!roadWay.length) {
  const key = (x, z) => `${Math.round(x * 2)},${Math.round(z * 2)}`;
  const map = new Map();
  for (const w of featWays.values()) {
    const t = w.tags || {}; if (!t.highway || BAD_HW.has(t.highway)) continue;
    for (const nid of w.nodes || []) { const nd = nodes.get(nid); if (!nd) continue; const [x, z] = proj(nd[0], nd[1]); const k = key(x, z); if (!map.has(k)) map.set(k, w.id); }
  }
  roadWay = D.roads.map((r) => { const votes = {}; for (let i = 0; i < r.p.length; i += 2) { const id = map.get(key(r.p[i], r.p[i + 1])); if (id !== undefined) votes[id] = (votes[id] || 0) + 1; } let best = null, bv = 0; for (const [id, v] of Object.entries(votes)) if (v > bv) { bv = v; best = +id; } return { wayId: best, piece: null, n: r.p.length }; });
}

// ---- 2) 地形 + 陡坎边 ----
const T = D.terrain, { nx, nz, x0, z0, dx, dz } = T, N = nx * nz;
const buf = Buffer.from(T.hb, 'base64'), q = new Int16Array(buf.buffer, buf.byteOffset, N), H = new Float64Array(N);
for (let i = 0; i < N; i++) H[i] = q[i] / 10;
const terr = (x, z) => {
  let fx = Math.max(0, Math.min(nx - 1.001, (x - x0) / dx)), fz = Math.max(0, Math.min(nz - 1.001, (z - z0) / dz));
  const ix = Math.floor(fx), iz = Math.floor(fz), u = fx - ix, v = fz - iz, i0 = iz * nx + ix;
  const ha = H[i0], hb = H[i0 + nx], hc = H[i0 + 1], hd = H[i0 + nx + 1];
  if (u + v <= 1) return ha + (hc - ha) * u + (hb - ha) * v;
  return hd + (hb - hd) * (1 - u) + (hc - hd) * (1 - v);
};
const cliffEdges = [];
for (let iz = 0; iz < nz; iz++) for (let ix = 0; ix < nx; ix++) {
  const k = iz * nx + ix, h0 = H[k];
  if (ix + 1 < nx && Math.abs(H[k + 1] - h0) >= 15) cliffEdges.push([x0 + ix * dx, z0 + iz * dz, x0 + (ix + 1) * dx, z0 + iz * dz]);
  if (iz + 1 < nz && Math.abs(H[k + nx] - h0) >= 15) cliffEdges.push([x0 + ix * dx, z0 + iz * dz, x0 + ix * dx, z0 + (iz + 1) * dz]);
}
const distCliff = (x, z) => {
  let best = 1e9;
  for (const [ax, az, bx, bz] of cliffEdges) {
    const ex = bx - ax, ez = bz - az, L2 = ex * ex + ez * ez;
    let t = L2 ? ((x - ax) * ex + (z - az) * ez) / L2 : 0; t = t < 0 ? 0 : t > 1 ? 1 : t;
    const d = Math.hypot(x - (ax + ex * t), z - (az + ez * t)); if (d < best) best = d;
  }
  return best;
};
const lmInRange = (x, z) => { for (const l of LANDMARKS) if (Math.hypot(x - l.x, z - l.z) <= l.r + 150) return l; return null; };
const nearestLm = (x, z) => { let b = null, bd = 1e9; for (const l of LANDMARKS) { const d = Math.hypot(x - l.x, z - l.z) - l.r - 150; if (d < bd) { bd = d; b = l; } } return b; };

// ---- 3) 扫描：按「连续陡坡采样段 × 地标归属」聚合 ----
const runs = [];
let steepAll = 0, nearAll = 0, inLmAll = 0, outLmAll = 0, segsSteep = 0, maxPct = 0, maxAt = null;
const byLm = {};
for (let ri = 0; ri < (D.roads || []).length; ri++) {
  const r = D.roads[ri]; if (r.w < 5) continue;
  const wayInfo = roadWay[ri] || { wayId: null, piece: null };
  let seq = 0, cur = null, segBad = false;
  const flush = () => { if (cur && cur.count) runs.push(cur); cur = null; };
  for (let i = 0; i + 3 < r.p.length; i += 2) {
    const x1 = r.p[i], z1 = r.p[i + 1], x2 = r.p[i + 2], z2 = r.p[i + 3], L = Math.hypot(x2 - x1, z2 - z1);
    if (L < 0.5) continue;
    const n = Math.max(1, Math.ceil(L / 10)); let prev = terr(x1, z1);
    for (let s = 1; s <= n; s++) {
      const t = s / n, X = x1 + (x2 - x1) * t, Z = z1 + (z2 - z1) * t, h = terr(X, Z), ds = L / n;
      const sl = Math.abs(h - prev) / ds; seq++; prev = h;
      if (sl > 0.08) {
        steepAll++; segBad = true;
        if (sl > maxPct) { maxPct = sl; maxAt = [Math.round(X), Math.round(Z)]; }
        const cd = distCliff(X, Z);
        if (cd <= 120) {
          nearAll++;
          const lm = lmInRange(X, Z), inLm = !!lm;
          if (inLm) { inLmAll++; byLm[lm.id] = (byLm[lm.id] || 0) + 1; } else outLmAll++;
          const lmKey = lm ? lm.id : '';
          const sameRun = cur && cur._seqEnd >= seq - 4 && cur._lmKey === lmKey && cur.wayId === wayInfo.wayId && cur.roadIndex === ri;
          if (!sameRun) {
            flush();
            const nl = nearestLm(X, Z);
            cur = {
              wayId: wayInfo.wayId, roadIndex: ri, roadName: r.n || '', roadClass: r.c, widthM: r.w,
              bridge: !!r.b, tunnel: !!r.tn, source: inLm ? 'inLandmarkRange' : 'outsideLandmarkRange',
              landmarkInRange: lm ? lm.id : null, nearestLandmark: nl ? nl.id : null, landmarkRangeMarginM: nl ? +(Math.hypot(X - nl.x, Z - nl.z) - nl.r - 150).toFixed(0) : null,
              from: [Math.round(X), Math.round(Z)], to: [Math.round(X), Math.round(Z)],
              count: 0, maxSlopePct: 0, minCliffDistM: 999, maxCliffDistM: 0, _seqStart: seq, _seqEnd: seq, _lmKey: lmKey,
            };
          }
          cur.to = [Math.round(X), Math.round(Z)]; cur.count++; cur._seqEnd = seq;
          cur.maxSlopePct = Math.max(cur.maxSlopePct, sl * 100);
          cur.minCliffDistM = Math.min(cur.minCliffDistM, cd); cur.maxCliffDistM = Math.max(cur.maxCliffDistM, cd);
        }
      }
    }
  }
  flush();
  if (segBad) segsSteep++;
}
const suggest = (pct, minCd) => {
  if (pct >= 20 || minCd <= 30) return '隧道 / 高架 / 盘山展线（跨断崖结构）';
  if (pct >= 12) return '挡墙 + 路堑 / 展线（纵坡整形）';
  return '局部纵坡整形 / 挡墙';
};
const acceptance = '改线或桥隧/挡墙完成后重跑 nat-eng-gate：本段 10 m 采样纵坡全部 ≤8%，路廊核心节点与相邻 NAT 高差 ≤2 m；在 tools/cliff-handoff-c5.json 对应条目回填 resolvedCommit 并从清单移除';
const segments = runs.map((s, i) => {
  const o = { id: `C5-${String(i + 1).padStart(3, '0')}`, ...s };
  delete o._seqStart; delete o._seqEnd; delete o._lmKey;
  o.approxLengthM = s.count * 10;
  o.maxSlopePct = +o.maxSlopePct.toFixed(1);
  o.minCliffDistM = +o.minCliffDistM.toFixed(1);
  o.maxCliffDistM = +o.maxCliffDistM.toFixed(1);
  o.suggestedMeasure = suggest(o.maxSlopePct, o.minCliffDistM);
  o.acceptance = acceptance;
  return o;
});
const out = {
  date: new Date().toISOString(),
  generatedBy: 'tools/cliff-handoff-c5.mjs',
  sampling: 'diagonal triangulation (src/game.js terrSample, b–c diagonal)',
  params: { steepPct: 8, cliffMinM: 15, cliffDistM: 120, sampleStepM: 10 },
  note: 'R9 裁决：圈内 38 条跨断崖道路与圈外陡坎陡坡采样一并移交 C5（移交非销账）；nat-eng-gate --gate 保持 FAIL，不因本清单改门槛/白名单。',
  totals: {
    steepSamples: steepAll, steepSegments: segsSteep, nearCliffSamples: nearAll,
    inLandmarkRange: inLmAll, outsideLandmarkRange: outLmAll,
    steepMaxPct: +(maxPct * 100).toFixed(1), steepMaxAt: maxAt,
    handoffRuns: segments.length, waysInHandoff: new Set(segments.map((s) => s.wayId).filter((v) => v != null)).size,
  },
  byLandmarkInRange: byLm,
  segments,
};
fs.writeFileSync(outFile, JSON.stringify(out));
console.log(`cliff-handoff-c5: steep ${steepAll} samples / ${segsSteep} ways; nearCliff ${nearAll} (inLm ${inLmAll}, outLm ${outLmAll}); runs ${segments.length}, ways ${out.totals.waysInHandoff} -> ${path.relative(process.cwd(), outFile)}`);
console.log('byLandmarkInRange', JSON.stringify(byLm));