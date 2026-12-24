// V4.0 A3 P0-1 附属数据质检：OSM bridge 标签 vs 水体距离（离线、纯数据，不启动浏览器）
//
// 目的：全图 `b:true` 的桥里有多少根本不跨水（疑似 OSM bridge 标签误标 / 高架 / 路堑），
//       并与 tools/ground-result.json 的 humpSuspects 交叉核对，为 tools/bridge-whitelist.json 的销账提供依据。
//
// 口径（与运行时 brStat 一致）：
//   - 桥候选：roads 中 b=true && c<=2 && w>=6 && !tn && 折线长 L>=14 m（与 buildBridges 跳过口径一致）
//   - 采样：沿折线每 ≤4 m 一点
//   - 水体：DATA.water 多边形（湖/塘/河面，点在多边形内或到多边形边距离即距离）
//           + DATA.waters 河道中线（折线 + 半宽 w/2，距离 = 到中线距离 − w/2，负记 0）
//   - 一条桥的 dWaterM = 全线采样点到水体距离的最小值（0 = 桥面直接压在水面上 = 真跨水）
// 用法：node tools/bridge-water-qc.mjs [--json] [--out tools/bridge-water-qc.json] [--thr 80]
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const argv = process.argv.slice(2);
const arg = (k, d) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; };
const JSON_OUT = argv.includes('--json');
const OUT = path.resolve(root, arg('--out', 'tools/bridge-water-qc.json'));
const THR = +(arg('--thr', '80'));

const DATA = JSON.parse(fs.readFileSync(path.join(root, 'data/game-data.json'), 'utf8'));
let GR = null;
try { GR = JSON.parse(fs.readFileSync(path.join(root, 'tools/ground-result.json'), 'utf8')); } catch {}
const humps = (GR && GR.bridges && GR.bridges.humpSuspects) || [];

const bboxOf = (p, pad) => {
  let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
  for (let i = 0; i < p.length; i += 2) { if (p[i] < x0) x0 = p[i]; if (p[i] > x1) x1 = p[i]; if (p[i + 1] < z0) z0 = p[i + 1]; if (p[i + 1] > z1) z1 = p[i + 1]; }
  return [x0 - pad, z0 - pad, x1 + pad, z1 + pad];
};
const segDist = (px, pz, ax, az, bx, bz) => {
  const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz;
  let t = l2 ? ((px - ax) * dx + (pz - az) * dz) / l2 : 0; t = t < 0 ? 0 : t > 1 ? 1 : t;
  return Math.hypot(px - (ax + dx * t), pz - (az + dz * t));
};
const inPoly = (px, pz, p) => {
  let c = false; const n = p.length >> 1;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const xi = p[i * 2], zi = p[i * 2 + 1], xj = p[j * 2], zj = p[j * 2 + 1];
    if (((zi > pz) !== (zj > pz)) && (px < ((xj - xi) * (pz - zi)) / (zj - zi) + xi)) c = !c;
  }
  return c;
};
const polyEdgeDist = (px, pz, p) => {
  let d = 1e9; const n = p.length >> 1;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const dd = segDist(px, pz, p[j * 2], p[j * 2 + 1], p[i * 2], p[i * 2 + 1]);
    if (dd < d) d = dd;
  }
  return d;
};
const polyDist = (px, pz, p) => (inPoly(px, pz, p) ? 0 : polyEdgeDist(px, pz, p));
const lineDist = (px, pz, p) => {
  let d = 1e9; const n = p.length >> 1;
  for (let i = 1; i < n; i++) { const dd = segDist(px, pz, p[i * 2 - 2], p[i * 2 - 1], p[i * 2], p[i * 2 + 1]); if (dd < d) d = dd; }
  return d;
};

// 水体要素（预先算 bbox；pad 用 THR 做粗筛）
const waterPolys = (DATA.water || []).map((w) => ({ p: w.p, bb: bboxOf(w.p, 0), n: w.n || '' }));
const rivers = (DATA.waters || []).map((w) => ({ p: w.p, w: w.w || 8, bb: bboxOf(w.p, (w.w || 8) / 2), n: w.n || '' }));

const distToWater = (x, z, cap) => {
  // 返回距离（≤cap 才精算；找不到记 cap+1）
  let best = cap + 1;
  for (const wp of waterPolys) {
    const bb = wp.bb;
    if (x < bb[0] - cap || x > bb[2] + cap || z < bb[1] - cap || z > bb[3] + cap) continue;
    const d = polyDist(x, z, wp.p);
    if (d < best) { best = d; if (best === 0) return 0; }
  }
  for (const rv of rivers) {
    const bb = rv.bb, marg = rv.w / 2 + cap;
    if (x < bb[0] - marg || x > bb[2] + marg || z < bb[1] - marg || z > bb[3] + marg) continue;
    const d = Math.max(0, lineDist(x, z, rv.p) - rv.w / 2);
    if (d < best) { best = d; if (best === 0) return 0; }
  }
  return best;
};

const rows = [];
for (const r of DATA.roads) {
  if (!r.b || r.c > 2 || r.w < 6 || r.tn) continue;
  const p = r.p, n = p.length >> 1;
  if (n < 2) continue;
  const cum = new Float32Array(n);
  for (let i = 1; i < n; i++) cum[i] = cum[i - 1] + Math.hypot(p[i * 2] - p[i * 2 - 2], p[i * 2 + 1] - p[i * 2 - 1]);
  const L = cum[n - 1];
  if (L < 14) continue;
  const q = [];
  for (let i = 0; i < n - 1; i++) {
    const x1 = p[i * 2], z1 = p[i * 2 + 1], x2 = p[i * 2 + 2], z2 = p[i * 2 + 3];
    const segL = cum[i + 1] - cum[i], k = Math.max(1, Math.ceil(segL / 4));
    for (let m = 0; m < k; m++) q.push([x1 + ((x2 - x1) * m) / k, z1 + ((z2 - z1) * m) / k]);
  }
  q.push([p[(n - 1) * 2], p[(n - 1) * 2 + 1]]);
  let dMin = 1e9, at = 0;
  for (let i = 0; i < q.length; i++) {
    const d = distToWater(q[i][0], q[i][1], Math.min(THR, dMin));
    if (d < dMin) { dMin = d; at = i; if (dMin === 0) break; }
  }
  rows.push({
    n: r.n || '(未命名)', x: q[0][0], z: q[0][1], c: r.c, w: r.w, L: +L.toFixed(0),
    dWaterM: dMin > THR ? null : +dMin.toFixed(1), beyondThr: dMin > THR, atX: Math.round(q[at][0]), atZ: Math.round(q[at][1]),
    crossesWater: dMin <= 0.5,
  });
}

const sum = { bridges: rows.length, crossWater: 0, le20: 0, le80: 0, gt80: 0 };
for (const b of rows) { if (b.crossesWater) sum.crossWater++; if (!b.beyondThr && b.dWaterM <= 20) sum.le20++; if (!b.beyondThr) sum.le80++; else sum.gt80++; }
const noWater = rows.filter((b) => b.beyondThr).sort((a, b) => a.L - b.L);
// humpSuspects 交叉
const humpX = humps.map((h) => {
  let best = null;
  for (const b of rows) if (Math.abs(b.x - h.x) <= 5 && Math.abs(b.z - h.z) <= 5) { best = b; break; }
  return { ...h, dWaterM: best ? best.dWaterM : null, beyondThr: best ? best.beyondThr : null, crossesWater: best ? best.crossesWater : null };
});

const out = {
  date: new Date().toISOString(), thrM: THR,
  method: '桥候选口径同 buildBridges（b&&c<=2&&w>=6&&!tn&&L>=14）；每 ≤4 m 采样点；水体 = DATA.water 多边形 + DATA.waters 河道中线±w/2；dWaterM = 采样点到水体最小距离（0=压在水面）',
  summary: sum,
  noWaterWithinThr: noWater.map((b) => ({ n: b.n, x: Math.round(b.x), z: Math.round(b.z), c: b.c, w: b.w, L: b.L })),
  humpSuspects: humpX,
};

if (argv.includes('--out') || !JSON_OUT) fs.writeFileSync(OUT, JSON.stringify(out, null, 2));
if (JSON_OUT) console.log(JSON.stringify(out, null, 2));
else {
  const fd = (b) => (b.beyondThr ? `>${THR}` : String(b.dWaterM)).padStart(7) + ' m';
  console.log(`== OSM bridge 标签 vs 水体距离（离线数据质检，阈值 ${THR} m）==`);
  console.log(`桥候选 ${sum.bridges} 条：压在水面（dWater≤0.5 m，真跨水）${sum.crossWater} 条；≤20 m ${sum.le20} 条；≤${THR} m ${sum.le80} 条；>${THR} m（疑似非河桥）${sum.gt80} 条`);
  console.log(`-- 跨山脊疑似（humpSuspects，${humpX.length} 条）vs 水体 --`);
  for (const h of humpX) console.log(`  ${fd(h)}  ${h.crossesWater ? '跨水' : '不跨水'}  ${h.n}（${h.x},${h.z}）L=${h.L} needLift=${h.needLift} m`);
  console.log(`-- >${THR} m 的桥（按长度升序，全量 ${out.noWaterWithinThr.length} 条见 ${path.relative(root, OUT)}）--`);
  for (const b of out.noWaterWithinThr.slice(0, 25)) console.log(`  >${THR} m  ${b.n}（${b.x},${b.z}）L=${b.L} c=${b.c} w=${b.w}`);
  if (out.noWaterWithinThr.length > 25) console.log(`  …… 另 ${out.noWaterWithinThr.length - 25} 条`);
  console.log(`写入 ${path.relative(root, OUT)}`);
}