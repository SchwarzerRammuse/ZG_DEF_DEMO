// V4.0 A3 收口诊断：悬崖 / 陡坎病灶清单（离线只读，~6 s）
// 目的（R6 评审 三-3 / 三-4）：把 3 条 hump 桥、7 个 manual 地标、779 段陡坡、145.5% 最陡点
//   放到同一张地形病灶图上归因——先定位悬崖/陡坎，再谈「地标 vs 路 vs 建筑优先级」。
// 用法：node tools/cliff-diagnose.mjs [--out tools/cliff-diagnose.json] [--svg tools/cliff-diagnose.svg] [--min 15]
//   --min  单条网格边（55 m）落差 ≥ N m 记为陡坎边（默认 15 m ≈ 坡度 27%）
// 输出：JSON（陡坎聚类 / 陡坡归属 / hump 桥 / manual 地标）+ SVG 叠加图（tools/cliff-diagnose.svg）
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { LANDMARKS } from './landmarks.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const argv = process.argv.slice(2);
const arg = (k, d) => { const i = argv.indexOf(k); return i >= 0 && argv[i + 1] ? argv[i + 1] : d; };
const OUT = path.resolve(root, arg('--out', 'tools/cliff-diagnose.json'));
const SVG = path.resolve(root, arg('--svg', 'tools/cliff-diagnose.svg'));
const CLIFF_MIN = +arg('--min', '15');

const D = JSON.parse(fs.readFileSync(path.join(root, 'data/game-data.json'), 'utf8'));
const T = D.terrain;
const { nx, nz, x0, z0, dx, dz } = T;
const N = nx * nz;
const H = new Float32Array(N);
{ const b = Buffer.from(T.hb, 'base64'); for (let i = 0; i < N; i++) H[i] = b.readInt16LE(i * 2) / 10; }
const cellKm2 = (dx * dz) / 1e6;
const bil = (h, x, z) => {
  let fx = (x - x0) / dx, fz = (z - z0) / dz;
  if (fx < 0) fx = 0; else if (fx > nx - 1.001) fx = nx - 1.001;
  if (fz < 0) fz = 0; else if (fz > nz - 1.001) fz = nz - 1.001;
  const ix = Math.floor(fx), iz = Math.floor(fz), u = fx - ix, v = fz - iz, i0 = iz * nx + ix;
  return h[i0] * (1 - u) * (1 - v) + h[i0 + 1] * u * (1 - v) + h[i0 + nx] * (1 - u) * v + h[i0 + nx + 1] * u * v;
};
// 与 game.js terrSample 一致的对角线三角剖分
function terr(x, z) {
  let fx = (x - x0) / dx, fz = (z - z0) / dz;
  if (fx < 0) fx = 0; else if (fx > nx - 1.001) fx = nx - 1.001;
  if (fz < 0) fz = 0; else if (fz > nz - 1.001) fz = nz - 1.001;
  const ix = Math.floor(fx), iz = Math.floor(fz), u = fx - ix, v = fz - iz, i0 = iz * nx + ix;
  const ha = H[i0], hb = H[i0 + nx], hc = H[i0 + 1], hd = H[i0 + nx + 1];
  return u + v <= 1 ? ha + (hc - ha) * u + (hb - ha) * v : hd + (hb - hd) * (1 - u) + (hc - hd) * (1 - v);
}
const wx = (ix) => x0 + ix * dx, wz = (iz) => z0 + iz * dz;

// ---------- 1. 陡坎边 + 连通聚类（并查集） ----------
const edges = [];
for (let iz = 0; iz < nz; iz++) for (let ix = 0; ix < nx; ix++) {
  const k = iz * nx + ix, h0 = H[k];
  if (ix + 1 < nx) { const d = H[k + 1] - h0; if (Math.abs(d) >= CLIFF_MIN) edges.push({ a: k, b: k + 1, drop: Math.abs(d), dist: dx, dir: 'x', hi: d > 0 ? k + 1 : k }); }
  if (iz + 1 < nz) { const d = H[k + nx] - h0; if (Math.abs(d) >= CLIFF_MIN) edges.push({ a: k, b: k + nx, drop: Math.abs(d), dist: dz, dir: 'z', hi: d > 0 ? k + nx : k }); }
}
const par = new Int32Array(N).fill(-1);
const find = (x) => { while (par[x] !== x) { par[x] = par[par[x]]; x = par[x]; } return x; };
const uni = (a, b) => { a = find(a); b = find(b); if (a !== b) par[a] = b; };
for (const e of edges) { if (par[e.a] < 0) par[e.a] = e.a; if (par[e.b] < 0) par[e.b] = e.b; uni(e.a, e.b); }
const comps = new Map();
for (const e of edges) { const r = find(e.a); if (!comps.has(r)) comps.set(r, []); comps.get(r).push(e); }
const clusters = [];
for (const [r, es] of comps) {
  const drops = es.map((e) => e.drop).sort((a, b) => b - a);
  let minx = 1e9, maxx = -1e9, minz = 1e9, maxz = -1e9, sx = 0, sz = 0;
  for (const e of es) for (const k of [e.a, e.b]) { const x = wx(k % nx), z = wz(Math.floor(k / nx)); minx = Math.min(minx, x); maxx = Math.max(maxx, x); minz = Math.min(minz, z); maxz = Math.max(maxz, z); sx += x; sz += z; }
  clusters.push({ obs: true, root: r, edges: es, n: es.length, maxDrop: drops[0], p90Drop: drops[Math.floor(drops.length * 0.1)], sumDrop: drops.reduce((a, b) => a + b, 0), lenKm: es.reduce((a, e) => a + e.dist, 0) / 1000, bbox: [Math.round(minx), Math.round(maxx), Math.round(minz), Math.round(maxz)], cx: Math.round(sx / (es.length * 2)), cz: Math.round(sz / (es.length * 2)) });
}
clusters.sort((a, b) => b.maxDrop * Math.sqrt(b.n) - a.maxDrop * Math.sqrt(a.n));
clusters.forEach((c, i) => { c.id = 'C' + (i + 1); for (const e of c.edges) { e.cid = c.id; } });
const edgeByNode = new Map();
for (const c of clusters) for (const e of c.edges) { for (const k of [e.a, e.b]) { if (!edgeByNode.has(k)) edgeByNode.set(k, c.id); } }
const clusterById = new Map(clusters.map((c) => [c.id, c]));
const nodeXZ = (k) => [wx(k % nx), wz(Math.floor(k / nx))];

// ---------- 2. 陡坡路廊（与 nat-eng-gate 同口径：w≥5、≤10 m 采样、纵坡 >8%） ----------
const steep = [];
const roadStat = [];
for (const r of D.roads || []) {
  if (r.w < 5) continue;
  let samples = 0, steepSteps = 0, maxSl = 0, maxAt = null, segBad = false;
  const pts = [];
  for (let i = 0; i + 3 < r.p.length; i += 2) {
    const x1 = r.p[i], z1 = r.p[i + 1], x2 = r.p[i + 2], z2 = r.p[i + 3];
    const L = Math.hypot(x2 - x1, z2 - z1); if (L < 0.5) continue;
    const n = Math.max(1, Math.ceil(L / 10));
    let prev = bil(H, x1, z1);
    for (let s = 1; s <= n; s++) {
      const t = s / n, X = x1 + (x2 - x1) * t, Z = z1 + (z2 - z1) * t, cur = bil(H, X, Z);
      const sl = Math.abs(cur - prev) / (L / n); samples++; prev = cur;
      if (sl > 0.08) { steepSteps++; segBad = true; pts.push([X, Z, sl]); if (sl > maxSl) { maxSl = sl; maxAt = [Math.round(X), Math.round(Z)]; } }
    }
  }
  if (steepSteps) roadStat.push({ name: r.n || '(未命名)', c: r.c, w: r.w, samples, steepSteps, maxPct: +(maxSl * 100).toFixed(1), maxAt });
  for (const [X, Z, sl] of pts) steep.push({ x: X, z: Z, sl, road: r.n || '(未命名)', w: r.w, c: r.c });
}
roadStat.sort((a, b) => b.steepSteps - a.steepSteps);
// 每个陡坡点归属最近陡坎聚类（距陡坎端点 ≤ 120 m 才算；否则记为 natural-slope）
const nearestClusterEdge = (x, z, maxD = 120) => {
  let best = null, bd = maxD;
  for (const c of clusters) {
    if (x < c.bbox[0] - maxD || x > c.bbox[1] + maxD || z < c.bbox[2] - maxD || z > c.bbox[3] + maxD) continue;
    for (const e of c.edges) {
      for (const k of [e.a, e.b]) {
        const [ex, ez] = nodeXZ(k); const d = Math.hypot(ex - x, ez - z);
        if (d < bd) { bd = d; best = c.id; }
      }
    }
  }
  return best ? { cid: best, d: +bd.toFixed(0) } : null;
};
const steepByCluster = {};
for (const s of steep) { const m = nearestClusterEdge(s.x, s.z); s.cid = m ? m.cid : null; if (m) { steepByCluster[m.cid] = (steepByCluster[m.cid] || 0) + 1; } }
const steepMax = steep.reduce((a, b) => (b.sl > a.sl ? b : a), steep[0] || { sl: 0 });
const steepMaxNear = nearestClusterEdge(steepMax.x, steepMax.z);
const steepNoCliff = steep.filter((s) => !s.cid).length;
// 病区合并（相邻 ≤250 m 的陡坎聚类并为一个病灶区，便于同图归因）
const sites = [];
for (const c of clusters) {
  let s = sites.find((x) => Math.hypot(x.cx - c.cx, x.cz - c.cz) <= 250);
  if (!s) { s = { id: 'S' + (sites.length + 1), clusters: [], cx: c.cx, cz: c.cz, n: 0, maxDrop: 0, steepSamples: 0 }; sites.push(s); }
  s.clusters.push(c.id); s.n += c.n; s.maxDrop = Math.max(s.maxDrop, c.maxDrop); s.cx = Math.round((s.cx * (s.clusters.length - 1) + c.cx) / s.clusters.length); s.cz = Math.round((s.cz * (s.clusters.length - 1) + c.cz) / s.clusters.length);
}
for (const c of clusters) { const s = sites.find((x) => x.clusters.includes(c.id)); c.site = s.id; s.steepSamples += steepByCluster[c.id] || 0; }

// ---------- 3. hump 桥（与 game.js buildBridges 同口径） ----------
const humps = [];
const bridgeGradeTop = [];
const HUMP_LIFT_MAX = 5.0;
for (const r of D.roads || []) {
  if (!r.b || r.c > 2 || r.w < 6 || r.tn) continue;
  const p = r.p, n = p.length >> 1;
  if (n < 2) continue;
  const cum = new Float32Array(n);
  for (let i = 1; i < n; i++) cum[i] = cum[i - 1] + Math.hypot(p[i * 2] - p[i * 2 - 2], p[i * 2 + 1] - p[i * 2 - 1]);
  const L = cum[n - 1]; if (L < 14) continue;
  const q = [];
  for (let i = 0; i < n - 1; i++) {
    const x1 = p[i * 2], z1 = p[i * 2 + 1], x2 = p[i * 2 + 2], z2 = p[i * 2 + 3];
    const segL = cum[i + 1] - cum[i], k = Math.max(1, Math.ceil(segL / 4));
    for (let m = 0; m < k; m++) q.push([x1 + ((x2 - x1) * m) / k, z1 + ((z2 - z1) * m) / k, cum[i] + (segL * m) / k]);
  }
  q.push([p[(n - 1) * 2], p[(n - 1) * 2 + 1], L]);
  const Hb = r.c === 0 ? (r.w >= 14 ? 3.0 : 2.4) : r.c === 1 ? 2.0 : 1.4;
  const ramp = Math.min(22, L * 0.5);   // R6 P0-1：与 game.js 同口径（短桥 0.5L）
  const eA = terr(q[0][0], q[0][1]), eB = terr(q[q.length - 1][0], q[q.length - 1][1]);
  const deckNom = (s) => eA + (eB - eA) * (s / L) + 0.12 + Hb * Math.min(1, s / ramp, (L - s) / ramp);
  let needLift = 0;
  for (const [x, z, s] of q) { const d = terr(x, z) - deckNom(s); if (d > needLift) needLift = d; }
  const hump = needLift > HUMP_LIFT_MAX;
  let ys;
  if (hump) ys = q.map(([x, z, s]) => deckNom(s));
  else {
    const G = 0.28, ds = (i) => Math.max(0.01, q[i][2] - q[i - 1][2]);
    ys = q.map(([x, z, s]) => Math.max(deckNom(s), terr(x, z) + 0.05));
    for (let i = 1; i < ys.length; i++) ys[i] = Math.max(ys[i], ys[i - 1] - G * ds(i));
    for (let i = ys.length - 2; i >= 0; i--) ys[i] = Math.max(ys[i], ys[i + 1] - G * ds(i + 1));
  }
  // 主跨段净空
  const s0 = L > 2 * ramp ? ramp : Math.max(0, L / 2 - 2), s1 = L > 2 * ramp ? L - ramp : Math.min(L, L / 2 + 2);
  let spanMinCl = 1e9, spanMaxBury = 0;
  for (let i = 0; i < q.length; i++) {
    const s = q[i][2]; if (s < s0 || s > s1) continue;
    const cl = ys[i] - terr(q[i][0], q[i][1]); if (cl < spanMinCl) spanMinCl = cl; if (-cl > spanMaxBury) spanMaxBury = -cl;
  }
  // 桥面局部纵坡（相邻采样点）
  let maxGrade = 0, atS = 0;
  for (let i = 1; i < q.length; i++) { const g = Math.abs(ys[i] - ys[i - 1]) / Math.max(0.01, q[i][2] - q[i - 1][2]); if (g > maxGrade) { maxGrade = g; atS = q[i][2]; } }
  const cx = Math.round(q[0][0]), cz = Math.round(q[0][1]);   // 与 game.js humpSuspects 记录口径一致（起点）
  const near = nearestClusterEdge(cx, cz, 150);
  const rec = { name: r.n || '(未命名)', x: cx, z: cz, L: +L.toFixed(0), c: r.c, w: r.w, eA: +eA.toFixed(2), eB: +eB.toFixed(2), baseGradePct: +(Math.abs(eB - eA) / L * 100).toFixed(1), needLift: +needLift.toFixed(2), spanMinCl: +spanMinCl.toFixed(2), spanMaxBury: +spanMaxBury.toFixed(2), maxGradePct: +(maxGrade * 100).toFixed(1), maxGradeAtS: +atS.toFixed(0), hump, cid: near ? near.cid : null, cliffDistM: near ? near.d : null };
  if (hump) humps.push({ ...rec, hump: true });
  if (maxGrade > 0.3) bridgeGradeTop.push(rec);
}
humps.sort((a, b) => b.needLift - a.needLift);
bridgeGradeTop.sort((a, b) => b.maxGradePct - a.maxGradePct);

// ---------- 4. 地标（ground-result.json 的 manual / 1.5 m 口径） ----------
let lmRows = [];
try { lmRows = JSON.parse(fs.readFileSync(path.join(root, 'tools/ground-result.json'), 'utf8')).models.landmarks.list || []; } catch { lmRows = []; }
const manual = [];
for (const r of lmRows) {
  const l = LANDMARKS.find((x) => x.id === r.id); if (!l) continue;
  const near = nearestClusterEdge(l.x, l.z, 200);
  manual.push({ id: r.id, name: l.name, x: l.x, z: l.z, r: l.r, manual: !!r.manual, plinth: !!r.plinth, worstGapM: r.worstGapM, terrMin: r.terrMin, terrMax: r.terrMax, baseY: r.baseY, cliffDistM: near ? near.d : null, cliffCid: near ? near.cid : null });
}

// ---------- 5. 汇总输出 ----------
const cliffEdgesByDrop = { ge10: 0, ge20: 0, ge30: 0, ge50: 0 };
for (const e of edges) { if (e.drop >= 10) cliffEdgesByDrop.ge10++; if (e.drop >= 20) cliffEdgesByDrop.ge20++; if (e.drop >= 30) cliffEdgesByDrop.ge30++; if (e.drop >= 50) cliffEdgesByDrop.ge50++; }
// 输出：Top 40 + 被 hump / manual 引用的聚类与病区（避免小聚类被截断）
const refCids = new Set([...humps.map((h) => h.cid), ...manual.filter((m) => m.manual).map((m) => m.cliffCid)].filter(Boolean));
const selCluster = clusters.filter((c, i) => i < 40 || refCids.has(c.id));
const refSids = new Set(selCluster.filter((c) => refCids.has(c.id)).map((c) => c.site));
const selSite = sites.filter((s) => s.steepSamples > 0 || refSids.has(s.id)).sort((a, b) => b.steepSamples * 50 + b.maxDrop - (a.steepSamples * 50 + a.maxDrop)).slice(0, 40);
for (const s of sites) if (refSids.has(s.id) && !selSite.includes(s)) selSite.push(s);
const siteOut = (s) => ({ id: s.id, cx: s.cx, cz: s.cz, clusters: s.clusters.length, edges: s.n, maxDrop: +s.maxDrop.toFixed(1), steepSamples: s.steepSamples, humps: humps.filter((h) => h.cid && clusterById.get(h.cid)?.site === s.id).map((h) => h.name + '(' + h.x + ',' + h.z + ')'), manual: manual.filter((m) => m.manual && m.cliffCid && clusterById.get(m.cliffCid)?.site === s.id).map((m) => m.id + ' ' + m.worstGapM + 'm') });
const out = {
  date: new Date().toISOString(),
  params: { cliffMinM: CLIFF_MIN, cellDx: +dx.toFixed(2), cellDz: +dz.toFixed(2) },
  summary: {
    cliffEdges: edges.length, cliffEdgesByDrop,
    cliffClusters: clusters.length,
    steepSamples: steep.length, steepRoads: roadStat.length, steepNoCliff,
    steepMax: { pct: +(steepMax.sl * 100).toFixed(1), x: Math.round(steepMax.x), z: Math.round(steepMax.z), road: steepMax.road, cid: steepMax.cid, cliffDistM: steepMaxNear ? steepMaxNear.d : null },
    humps: humps.length, bridgeGradeOver30: bridgeGradeTop.length,
    manualLandmarks: manual.filter((m) => m.manual).length,
  },
  clusters: selCluster.map((c) => ({ id: c.id, site: c.site, n: c.n, lenKm: +c.lenKm.toFixed(2), maxDrop: +c.maxDrop.toFixed(1), p90Drop: +c.p90Drop.toFixed(1), bbox: c.bbox, cx: c.cx, cz: c.cz, steepSamples: steepByCluster[c.id] || 0 })),
  sites: selSite.map(siteOut),
  steepRoadsTop: roadStat.slice(0, 20),
  humps,
  bridgeGradeTop: bridgeGradeTop.slice(0, 10),
  manualLandmarks: manual,
};
fs.writeFileSync(OUT, JSON.stringify(out, null, 2));

// ---------- 6. SVG 病灶图（背景高程 PNG + 陡坎边 + 陡坡点 + hump/manual 标记） ----------
function pngRGB(w, h, fn) {
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) { raw[y * (w * 3 + 1)] = 0; for (let x = 0; x < w; x++) { const [r, g, b] = fn(x, y); const o = y * (w * 3 + 1) + 1 + x * 3; raw[o] = r; raw[o + 1] = g; raw[o + 2] = b; } }
  const crc = (buf) => { let c, t = []; for (let n = 0; n < 256; n++) { c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } let crc = 0xffffffff; for (let i = 0; i < buf.length; i++) crc = t[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8); return (crc ^ 0xffffffff) >>> 0; };
  const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([len, td, c]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}
const S = 3;                                 // 背景放大倍数（397×353 → 1191×1059）
const W = nx * S, Hp = nz * S;
const hMin = 0, hMax = 80;
const bg = pngRGB(W, Hp, (px, py) => {
  const ix = Math.min(nx - 1, Math.floor(px / S)), iz = Math.min(nz - 1, Math.floor(py / S)), h = H[iz * nx + ix];
  const t = Math.max(0, Math.min(1, (h - hMin) / (hMax - hMin)));
  const gy = Math.floor(30 + 190 * t), gx = Math.floor(70 + 150 * t), gb = Math.floor(60 + 150 * t);
  return [gx, gy, gb]; // 低=深绿，高=浅黄绿
});
const X = (x) => ((x - x0) / dx * S).toFixed(1), Z = (z) => ((z - z0) / dz * S).toFixed(1);
const vb = `${W} ${Hp}`;
let svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${Hp}" viewBox="0 0 ${vb}">`;
svg += `<image href="data:image/png;base64,${bg.toString('base64')}" width="${W}" height="${Hp}"/>`;
// 陡坎边（按落差着色）
const edgeColor = (d) => d >= 50 ? '#ff2d2d' : d >= 30 ? '#ff7a00' : '#ffd400';
for (const e of edges) {
  const [x1, z1] = nodeXZ(e.a), [x2, z2] = nodeXZ(e.b);
  svg += `<line x1="${X(x1)}" y1="${Z(z1)}" x2="${X(x2)}" y2="${Z(z2)}" stroke="${edgeColor(e.drop)}" stroke-width="${e.drop >= 50 ? 3.2 : e.drop >= 30 ? 2.4 : 1.6}" stroke-linecap="round"/>`;
}
// 陡坡采样点
for (const s of steep) {
  svg += `<circle cx="${X(s.x)}" cy="${Z(s.z)}" r="${s.sl > 0.5 ? 3.4 : 1.8}" fill="${s.sl > 0.5 ? '#ff00ff' : '#ffa8ff'}" opacity="0.85"/>`;
}
// manual 地标
for (const m of manual) {
  if (!m.manual) continue;
  const px = X(m.x), pz = Z(m.z), col = m.worstGapM >= 10 ? '#ff1010' : '#ffb000';
  svg += `<circle cx="${px}" cy="${pz}" r="${m.worstGapM >= 10 ? 13 : 9}" fill="none" stroke="${col}" stroke-width="3"/>`;
  svg += `<text x="${+px + 15}" y="${+pz - 6}" font-size="16" font-family="sans-serif" font-weight="bold" fill="#fff" stroke="#000" stroke-width="3" paint-order="stroke">${m.id} ${m.worstGapM}m</text>`;
}
// 非 manual 地标（小点）
for (const m of manual) { if (m.manual) continue; svg += `<circle cx="${X(m.x)}" cy="${Z(m.z)}" r="3" fill="#7cf" stroke="#000" stroke-width="1"/>`; }
// hump 桥
for (const h of humps) {
  const px = X(h.x), pz = Z(h.z);
  svg += `<rect x="${+px - 9}" y="${+pz - 9}" width="18" height="18" fill="none" stroke="#00e5ff" stroke-width="3"/>`;
  svg += `<text x="${+px + 12}" y="${+pz + 22}" font-size="15" font-family="sans-serif" fill="#e0ffff" stroke="#000" stroke-width="3" paint-order="stroke">hump ${h.name} 埋${Math.abs(h.spanMinCl)}m</text>`;
}
// 最陡点
{
  const px = +X(steepMax.x), pz = +Z(steepMax.z);
  svg += `<polygon points="${px},${pz - 16} ${px - 14},${pz + 12} ${px + 14},${pz + 12}" fill="#fff" stroke="#000" stroke-width="2"/>`;
  svg += `<text x="${px + 18}" y="${pz - 8}" font-size="17" font-family="sans-serif" font-weight="bold" fill="#fff" stroke="#000" stroke-width="3" paint-order="stroke">最陡 ${(steepMax.sl * 100).toFixed(1)}% @(${Math.round(steepMax.x)},${Math.round(steepMax.z)}) ${steepMax.road}</text>`;
}
// 聚类编号（前 12 大）
for (const c of clusters.slice(0, 12)) {
  svg += `<text x="${X(c.cx)}" y="${Z(c.cz)}" font-size="15" font-family="sans-serif" font-weight="bold" fill="#ffd400" stroke="#000" stroke-width="3" paint-order="stroke">${c.id} ${c.maxDrop.toFixed(0)}m</text>`;
}
// 图例
const lg = ['<rect x="12" y="12" width="560" height="190" fill="rgba(0,0,0,0.62)" rx="8"/>',
  `<text x="24" y="38" font-size="19" font-weight="bold" fill="#fff" font-family="sans-serif">守护盐都 · 悬崖/陡坎病灶图（${new Date().toISOString().slice(0, 10)}，陡坎边≥${CLIFF_MIN}m）</text>`,
  `<line x1="24" y1="58" x2="70" y2="58" stroke="#ffd400" stroke-width="2.4"/><text x="78" y="63" font-size="14" fill="#fff" font-family="sans-serif">陡坎 15–30 m</text>`,
  `<line x1="190" y1="58" x2="236" y2="58" stroke="#ff7a00" stroke-width="2.4"/><text x="244" y="63" font-size="14" fill="#fff" font-family="sans-serif">30–50 m</text>`,
  `<line x1="310" y1="58" x2="356" y2="58" stroke="#ff2d2d" stroke-width="3.2"/><text x="364" y="63" font-size="14" fill="#fff" font-family="sans-serif">≥50 m</text>`,
  `<circle cx="30" cy="86" r="2.5" fill="#ffa8ff"/><text x="40" y="91" font-size="14" fill="#fff" font-family="sans-serif">陡坡采样 &gt;8%（大点 &gt;50%）</text>`,
  `<circle cx="30" cy="112" r="9" fill="none" stroke="#ff1010" stroke-width="3"/><text x="46" y="117" font-size="14" fill="#fff" font-family="sans-serif">manual 地标（红：≥10 m；黄：&lt;10 m）</text>`,
  `<rect x="22" y="130" width="14" height="14" fill="none" stroke="#00e5ff" stroke-width="3"/><text x="46" y="143" font-size="14" fill="#fff" font-family="sans-serif">hump 桥（仍被埋）</text>`,
  `<polygon points="30,160 20,178 40,178" fill="#fff" stroke="#000" stroke-width="2"/><text x="46" y="175" font-size="14" fill="#fff" font-family="sans-serif">最陡纵坡点</text>`,
  `<text x="24" y="196" font-size="13" fill="#ddd" font-family="sans-serif">陡坎边 ${edges.length} 条 · 聚类 ${clusters.length} · 陡坡采样 ${steep.length}（无线索归属 ${steepNoCliff}）· hump ${humps.length} · manual ${manual.filter((m) => m.manual).length}</text>`,
  '</svg>'];
svg += lg.join('');
fs.writeFileSync(SVG, svg);

// ---------- 7. 控制台摘要 ----------
console.log(`== 悬崖/陡坎病灶清单（陡坎边≥${CLIFF_MIN} m）==`);
console.log(`陡坎边 ${edges.length} 条（≥10 ${cliffEdgesByDrop.ge10} / ≥20 ${cliffEdgesByDrop.ge20} / ≥30 ${cliffEdgesByDrop.ge30} / ≥50 ${cliffEdgesByDrop.ge50}），聚类 ${clusters.length}`);
console.log('Top 12 陡坎聚类：');
for (const c of clusters.slice(0, 12)) console.log(`  ${c.id}（${c.site}）边${String(c.n).padStart(3)} 最长落差${c.maxDrop.toFixed(1)}m p90 ${c.p90Drop.toFixed(1)}m 中心(${c.cx},${c.cz}) 陡坡采样${steepByCluster[c.id] || 0}`);
const siteTop = selSite.slice(0, 12);
console.log('Top 10 病灶区（陡坎聚类按 ≤250 m 合并）：');
for (const s of siteTop) {
  const hs = humps.filter((h) => h.cid && clusterById.get(h.cid)?.site === s.id).map((h) => `${h.name}(${h.x},${h.z})被埋${Math.abs(h.spanMinCl)}m`);
  const ms = manual.filter((m) => m.manual && m.cliffCid && clusterById.get(m.cliffCid)?.site === s.id).map((m) => `${m.id} ${m.worstGapM}m`);
  console.log(`  ${s.id} 中心(${s.cx},${s.cz}) 聚类${s.clusters.length} 边${s.n} 最大落差${s.maxDrop.toFixed(1)}m 陡坡采样${s.steepSamples}` + (hs.length ? ' | hump: ' + hs.join('、') : '') + (ms.length ? ' | manual: ' + ms.join('、') : ''));
}
console.log(`陡坡采样 ${steep.length}（${roadStat.length} 条路），无线索归属 ${steepNoCliff}；最陡 ${(steepMax.sl * 100).toFixed(1)}% @(${Math.round(steepMax.x)},${Math.round(steepMax.z)}) ${steepMax.road} → 最近陡坎 ${steepMaxNear ? steepMaxNear.cid + ' ' + steepMaxNear.d + 'm' : '无'}`);
console.log(`hump 桥 ${humps.length}：` + humps.map((h) => `${h.name}(${h.x},${h.z}) 埋${Math.abs(h.spanMinCl)}m 基坡${h.baseGradePct}% 局部${h.maxGradePct}% → ${h.cid || '无陡坎'} ${h.cliffDistM ?? ''}m`).join('；'));
console.log(`桥面局部纵坡 >30%：${bridgeGradeTop.length} 条；Top5：` + bridgeGradeTop.slice(0, 5).map((b) => `${b.name}(${b.x},${b.z}) ${b.maxGradePct}%`).join('、'));
console.log('manual 地标（worstGapM）：' + manual.filter((m) => m.manual).map((m) => `${m.id} ${m.worstGapM}m→${m.cliffCid || '无陡坎'}`).join('、'));
console.log(`写入 ${path.relative(root, OUT)} / ${path.relative(root, SVG)}`);