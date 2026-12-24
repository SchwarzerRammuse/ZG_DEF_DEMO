// V4.0 A3 P0-1 附属：humpSuspects（跨山脊疑似误标的 OSM bridge）逐条标签诊断（离线，不启动浏览器）
//
// 对 tools/bridge-water-qc.json 里的 humpSuspects（或 --all 全部 bridge 候选）：
//   1. 关联原始 OSM way（raw_osm_features.json），打印 bridge / layer / highway / lanes / oneway 等标签；
//   2. 统计桥面沿线附近（±8 m）穿过的其他道路 / 铁轨（是否有立交下穿）；
//   3. 结合 bridge-water-qc.json 的 dWaterM（是否跨水）；
//   4. 给出启发式分类：likely-mislabel（不跨水且无立交下穿）/ likely-overpass（有道路或铁路下穿）/ culvert-or-ditch（近水但不压水）/ cross-water（压在水面）。
//
// 用法：node tools/bridge-tag-diagnose.mjs [--json] [--out tools/bridge-tag-diagnose.json] [--all]
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const argv = process.argv.slice(2);
const arg = (k, d) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; };
const JSON_OUT = argv.includes('--json');
const ALL = argv.includes('--all');
const OUT = path.resolve(root, arg('--out', 'tools/bridge-tag-diagnose.json'));

const LAT0 = 29.36, LON0 = 104.805;
const M_PER_LAT = 110540; // 必须与 tools/build-data.mjs 一致（不是 111320）
const M_PER_LON = 111320 * Math.cos((LAT0 * Math.PI) / 180);
const proj = (lat, lon) => [Math.round((lon - LON0) * M_PER_LON), Math.round((LAT0 - lat) * M_PER_LAT)];

const DATA = JSON.parse(fs.readFileSync(path.join(root, 'data/game-data.json'), 'utf8'));
const QC = JSON.parse(fs.readFileSync(path.join(root, 'tools/bridge-water-qc.json'), 'utf8'));
// 原始 OSM：raw_osm_features.json 与分块缓存 feat_*.json 取并集
// （注意：raw_osm_features.json 的合并结果与 feat_west_r0.json 并不同步——贡井部分 bridge way 只在 feat_west_r0.json 里，
//   见 (-6470,4525) 的 way 1036453628；只用 raw_osm_features 会漏配）
const rawSets = ['data/raw_osm_features.json', 'data/feat_east.json', 'data/feat_west_r0.json', 'data/feat_west_r1.json']
  .map((f) => { try { return JSON.parse(fs.readFileSync(path.join(root, f), 'utf8')); } catch { return null; } }).filter(Boolean);

const nodePos = new Map();
for (const RAW of rawSets) for (const e of RAW.elements) if (e.type === 'node' && e.lat !== undefined) nodePos.set(e.id, [e.lat, e.lon]);
const rawWays = new Map();
for (const RAW of rawSets) for (const e of RAW.elements) {
  if (e.type !== 'way' || !e.tags || !e.tags.highway) continue;
  const pts = [];
  for (const id of e.nodes || []) { const n = nodePos.get(id); if (n) pts.push(proj(n[0], n[1])); }
  if (pts.length < 2) continue;
  rawWays.set(e.id, { id: e.id, tags: e.tags, pts });
}

const segDist = (px, pz, ax, az, bx, bz) => {
  const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz;
  let t = l2 ? ((px - ax) * dx + (pz - az) * dz) / l2 : 0; t = t < 0 ? 0 : t > 1 ? 1 : t;
  return Math.hypot(px - (ax + dx * t), pz - (az + dz * t));
};
const polyLen = (flat) => { let l = 0; for (let i = 2; i < flat.length; i += 2) l += Math.hypot(flat[i] - flat[i - 2], flat[i + 1] - flat[i - 1]); return l; };
const sample = (flat, step) => {
  const q = [];
  for (let i = 0; i + 3 < flat.length; i += 2) {
    const ax = flat[i], az = flat[i + 1], bx = flat[i + 2], bz = flat[i + 3];
    const l = Math.hypot(bx - ax, bz - az), k = Math.max(1, Math.ceil(l / step));
    for (let m = 0; m < k; m++) q.push([ax + ((bx - ax) * m) / k, az + ((bz - az) * m) / k]);
  }
  q.push([flat[flat.length - 2], flat[flat.length - 1]]);
  return q;
};
const distPoly = (q, flat) => {
  let d = 1e9;
  for (let i = 0; i + 3 < flat.length; i += 2) {
    const dd = segDist(q[0], q[1], flat[i], flat[i + 1], flat[i + 2], flat[i + 3]);
    if (dd < d) d = dd;
  }
  return d;
};

// 桥候选（与 buildBridges / bridge-water-qc 一致）
const bridges = [];
for (const r of DATA.roads) {
  if (!r.b || r.c > 2 || r.w < 6 || r.tn) continue;
  const L = polyLen(r.p);
  if (L < 14) continue;
  bridges.push({ n: r.n || '(未命名)', x: r.p[0], z: r.p[1], c: r.c, w: r.w, L: +L.toFixed(0), p: r.p });
}

const targets = ALL
  ? bridges
  : (QC.humpSuspects || []).map((h) => {
    const b = bridges.find((bb) => Math.abs(bb.x - h.x) <= 5 && Math.abs(bb.z - h.z) <= 5);
    return b ? { ...b, needLift: h.needLift, eA: h.eA, eB: h.eB, spanMinCl: h.spanMinCl, dWaterM: h.dWaterM, beyondThr: h.beyondThr } : { ...h, p: null };
  });

const rows = [];
for (const t of targets) {
  const rec = { n: t.n, x: Math.round(t.x), z: Math.round(t.z), c: t.c, w: t.w, L: t.L, needLift: t.needLift ?? null, dWaterM: t.dWaterM ?? null, beyondThr: t.beyondThr ?? null };
  if (!t.p) { rec.error = 'no matching bridge road'; rows.push(rec); continue; }
  const q = sample(t.p, 4);
  const interior = q.filter((_, i) => i >= 2 && i <= q.length - 3);
  // 关联原始 OSM way：bridge 标签 + 与桥面采样点最小距离 ≤10 m（取长度最接近的）
  const tb = [1e9, 1e9, -1e9, -1e9];
  for (const pt of q) { if (pt[0] < tb[0]) tb[0] = pt[0]; if (pt[1] < tb[1]) tb[1] = pt[1]; if (pt[0] > tb[2]) tb[2] = pt[0]; if (pt[1] > tb[3]) tb[3] = pt[1]; }
  let best = null, bestScore = 1e9, bestD = 1e9;
  for (const w of rawWays.values()) {
    if (!w.tags.bridge || w.tags.bridge === 'no') continue;
    let wx0 = 1e9, wx1 = -1e9, wz0 = 1e9, wz1 = -1e9;
    for (const p of w.pts) { if (p[0] < wx0) wx0 = p[0]; if (p[0] > wx1) wx1 = p[0]; if (p[1] < wz0) wz0 = p[1]; if (p[1] > wz1) wz1 = p[1]; }
    if (wx1 < tb[0] - 12 || wx0 > tb[2] + 12 || wz1 < tb[1] - 12 || wz0 > tb[3] + 12) continue;
    const flat = []; for (const p of w.pts) flat.push(p[0], p[1]);
    let d = 1e9;
    for (const s of q) { if (s[0] < wx0 - 12 || s[0] > wx1 + 12 || s[1] < wz0 - 12 || s[1] > wz1 + 12) continue; const dd = distPoly(s, flat); if (dd < d) d = dd; if (d === 0) break; }
    if (d > 10) continue;
    const score = Math.abs(polyLen(flat) - t.L) + d * 4;
    if (score < bestScore) { bestScore = score; best = w; bestD = d; }
  }
  if (best) {
    rec.osmId = best.id;
    rec.osmMatchD = +bestD.toFixed(1);
    rec.tags = {};
    for (const k of ['bridge', 'layer', 'highway', 'lanes', 'oneway', 'name', 'tunnel', 'embankment', 'cutting', 'bridge:structure', 'construction']) if (best.tags[k] !== undefined) rec.tags[k] = best.tags[k];
    const bf = []; for (const p of best.pts) bf.push(p[0], p[1]);
    rec.osmLen = Math.round(polyLen(bf));
  } else rec.tags = null;
  // 沿线附近穿过的其他道路 / 铁轨：只统计「斜交 / 横穿」桥面中段（±8 m）的（排除同向续接、双幅并行）
  const dirDeg = (flat, i) => Math.atan2(flat[i + 3] - flat[i + 1], flat[i + 2] - flat[i]) * 180 / Math.PI;
  const cross = [];
  for (const r of DATA.roads) {
    if (Math.abs(r.p[0] - t.p[0]) <= 2 && Math.abs(r.p[1] - t.p[1]) <= 2 && Math.abs(polyLen(r.p) - t.L) < 2) continue; // 自身（同一记录）
    // 与目标共享端点 → 续接段，跳过
    const sharesEnd = (ax, az, bx, bz) => (Math.hypot(ax - bx, az - bz) <= 4);
    const r0x = r.p[0], r0z = r.p[1], r1x = r.p[r.p.length - 2], r1z = r.p[r.p.length - 1];
    if (sharesEnd(r0x, r0z, q[0][0], q[0][1]) || sharesEnd(r0x, r0z, q[q.length - 1][0], q[q.length - 1][1]) ||
      sharesEnd(r1x, r1z, q[0][0], q[0][1]) || sharesEnd(r1x, r1z, q[q.length - 1][0], q[q.length - 1][1])) continue;
    let minD = 1e9, angR = 0, angT = 0, atS = null;
    for (let qi = 0; qi < q.length; qi++) {
      const pt = q[qi];
      for (let i = 0; i + 3 < r.p.length; i += 2) {
        const d = segDist(pt[0], pt[1], r.p[i], r.p[i + 1], r.p[i + 2], r.p[i + 3]);
        if (d < minD) { minD = d; angR = dirDeg(r.p, i); atS = qi; }
      }
    }
    if (minD > 8) continue;
    // 桥面方向（最近样本处）
    const ti = Math.max(0, Math.min(q.length - 2, atS ?? 0));
    angT = Math.atan2(q[ti + 1][1] - q[ti][1], q[ti + 1][0] - q[ti][0]) * 180 / Math.PI;
    let dA = Math.abs(angR - angT) % 180; if (dA > 90) dA = 180 - dA;
    if (dA < 25) continue; // 同向续接 / 双幅并行
    cross.push({ kind: 'road', n: r.n || '(未命名)', c: r.c, w: r.w, b: !!r.b, tn: !!r.tn, d: +minD.toFixed(1), ang: Math.round(dA), x: r.p[0], z: r.p[1], L: Math.round(polyLen(r.p)) });
  }
  for (const rr of DATA.rails || []) {
    let hit = false, minD = 1e9;
    for (const pt of q) {
      for (let i = 0; i + 3 < rr.p.length; i += 2) {
        const d = segDist(pt[0], pt[1], rr.p[i], rr.p[i + 1], rr.p[i + 2], rr.p[i + 3]);
        if (d < minD) minD = d;
        if (minD <= 8) { hit = true; break; }
      }
      if (hit) break;
    }
    if (hit) cross.push({ kind: 'rail', n: rr.k || 'rail', b: !!rr.b, d: +minD.toFixed(1), x: rr.p[0], z: rr.p[1] });
  }
  rec.cross = cross;
  // 启发式
  const crossRoad = cross.filter((c) => c.kind === 'road' && c.c < 3 && !c.tn);
  const crossRail = cross.filter((c) => c.kind === 'rail');
  const layer = rec.tags && rec.tags.layer !== undefined ? parseFloat(rec.tags.layer) : NaN;
  let label;
  const isRamp = !!(rec.tags && /_link$/.test(rec.tags.highway || ''));
  if (rec.dWaterM === 0 || (rec.dWaterM !== null && rec.dWaterM !== undefined && rec.dWaterM <= 1)) label = 'cross-water';
  else if (layer >= 1 || crossRoad.length || crossRail.length || isRamp) label = 'likely-overpass';
  else if (rec.dWaterM !== null && rec.dWaterM !== undefined && rec.dWaterM <= 80) label = 'culvert-or-ditch';
  else label = 'likely-mislabel';
  rec.layerTag = Number.isNaN(layer) ? null : layer;
  rec.label = label;
  rows.push(rec);
}

const summary = {};
for (const r of rows) summary[r.label] = (summary[r.label] || 0) + 1;
const out = {
  date: new Date().toISOString(),
  method: 'hump 目标来自 tools/bridge-water-qc.json.humpSuspects；OSM way 按 bridge 标签 + 与桥面采样点最小距离 ≤10 m 匹配 raw_osm_features.json ∪ feat_*.json（raw 合并结果与 feat_west_r0 不同步，须取并集）；cross = 桥面沿线 ≤8 m 斜交（夹角≥25°）穿过的其他道路/铁轨（已排除续接与双幅并行）；label 启发式：cross-water（dWater≤1 m）/ likely-overpass（layer≥1 或 有下穿道路/铁轨）/ culvert-or-ditch（≤80 m 近水但不压水）/ likely-mislabel（其余）',
  summary, rows,
};
if (argv.includes('--out') || !JSON_OUT) fs.writeFileSync(OUT, JSON.stringify(out, null, 2));
if (JSON_OUT) console.log(JSON.stringify(out, null, 2));
else {
  console.log(`== OSM bridge 标签诊断（${rows.length} 条，离线）==`);
  console.log('分类：' + JSON.stringify(summary));
  for (const r of rows) {
    console.log(`\n[${r.label}] ${r.n}（${r.x},${r.z}）L=${r.L} m needLift=${r.needLift} m dWater=${r.beyondThr ? '>80' : r.dWaterM} m`);
    console.log(`  OSM way ${r.osmId || '-'}：${r.tags ? JSON.stringify(r.tags) : '（未找到对应 bridge way）'}`);
    if (r.cross && r.cross.length) console.log('  穿过：' + r.cross.slice(0, 6).map((c) => `${c.kind}:${c.n}(c=${c.c ?? '-'},w=${c.w ?? '-'},b=${c.b ? 1 : 0}${c.tn ? ',tn' : ''}) d=${c.d}m`).join('；'));
    else console.log('  穿过：无（±8 m 内无其他道路/铁轨）');
  }
  console.log(`\n写入 ${path.relative(root, OUT)}`);
}