// V4.5 A7-2：Overture Buildings 首片接入（自贡小窗 = 模范街区 R520 + 周边 1 km，R=1520 m）。
// 数据源：data/raw_overture_zigong.json（Overture Maps Buildings 2026-12-16.0，自贡 bbox 切片，gitignored）。
// 规则（A7-1 报告 + 2026-12-26 试采）：
//   ① 仅取自贡小窗内轮廓（质心距 MODEL_DISTRICT 圆心 ≤ WINDOW_R）；
//   ② 面积 < MIN_AREA (16 m²) 的大概率是附属小件，丢弃；非简单环丢弃；
//   ③ 与 OSM 已有轮廓重叠的视为 OSM 副本，跳过（OSM 优先）；A7-2 高度合并会改写 OSM 的 hsrc，故按保留 r 段识别 OSM
//      （<1.6e9 且排除 infill-ziliujing 的 800,000,000..800,100,000），不能只看 hsrc='osm'；
//   ④ 与程序 infill 重叠的：保留 Overture 真实轮廓，并删掉与之重叠面积 > INFILL_DROP_AREA 的合成 infill；
//   ⑤ Overture 自身明显重叠的只保留先到者（按 raw 切片顺序）；
//   ⑤b 保护带（R27 P1/P2-3 + R28 P3-1）：面积质心或任一顶点/轮廓边与 data.parks 公园多边形相交，或足迹距任一地标中心 ≤ LANDMARKS.r（地形/景观核心圈）的候选跳过，
//       避免外源楼压入彩灯公园等禁建区、遮挡出生点视野；被保护候选不落盘但登记为占位阻塞块，防止后被选中的重叠候选侵入；保护带内的 Overture 不替换其下 infill。
//   ⑥ 无 height/num_floors 时用默认高度 DEFAULT_H=13.3 m（A7-1 默认值），hsrc='overture'、conf=0.30（高度低置信度）。
// 幂等：每次先移除本脚本旧产物（r ∈ [RID_BASE, RID_BASE+1e7)，仅按 r 段识别，不依赖 hsrc——
//       A7-2 高度合并后部分 Overture 的 hsrc 已变为 cbmf/cmab，r 段仍是唯一标识），再按 raw 切片重建；
// 用法：node tools/merge-overture-buildings.mjs          # 只读统计，不写盘
//       node tools/merge-overture-buildings.mjs --write  # 写回 data/game-data.json
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MODEL_DISTRICT, LANDMARKS } from './landmarks.mjs';
import { ensureFullAttr } from './attribution.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const dataPath = path.join(root, 'data', 'game-data.json');
const rawPath = path.join(root, 'data', 'raw_overture_zigong.json');
const WRITE = process.argv.includes('--write');

const RID_BASE = 1700000000;
const RID_SPAN = 10000000;
const WINDOW_R = 1520;
const MIN_AREA = 16;
const INFILL_DROP_AREA = 2;
const DEFAULT_H = 13.3;
const DEFAULT_CONF = 0.30;
const OVERTURE_ATTR = 'Overture Maps Foundation Buildings 2026-12-16.0 (ODbL 1.0; © OpenStreetMap contributors, overturemaps.org)';

const data = JSON.parse(fs.readFileSync(dataPath, 'utf8'));
const raw = JSON.parse(fs.readFileSync(rawPath, 'utf8'));

const area = (p) => { let a = 0; for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) a += p[j] * p[i + 1] - p[i] * p[j + 1]; return Math.abs(a) / 2; };
const centroid = (p) => {
  let a = 0, cx = 0, cz = 0;
  for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) {
    const f = p[j] * p[i + 1] - p[i] * p[j + 1];
    a += f; cx += (p[j] + p[i]) * f; cz += (p[j + 1] + p[i + 1]) * f;
  }
  if (Math.abs(a) < 1e-9) { let sx = 0, sz = 0, n = p.length / 2; for (let i = 0; i < p.length; i += 2) { sx += p[i]; sz += p[i + 1]; } return [sx / n, sz / n]; }
  return [cx / (3 * a), cz / (3 * a)];
};
const bbox = (p) => { let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9; for (let i = 0; i < p.length; i += 2) { if (p[i] < x0) x0 = p[i]; if (p[i] > x1) x1 = p[i]; if (p[i + 1] < z0) z0 = p[i + 1]; if (p[i + 1] > z1) z1 = p[i + 1]; } return [x0, x1, z0, z1]; };
const pointInPoly = (x, z, p) => { let ins = false; for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) { const xi = p[i], zi = p[i + 1], xj = p[j], zj = p[j + 1]; if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) ins = !ins; } return ins; };
const orient = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
const segInt = (a, b, c, d) => {
  const d1 = orient(a, b, c), d2 = orient(a, b, d), d3 = orient(c, d, a), d4 = orient(c, d, b);
  return ((d1 > 1e-9 && d2 < -1e-9) || (d1 < -1e-9 && d2 > 1e-9)) && ((d3 > 1e-9 && d4 < -1e-9) || (d3 < -1e-9 && d4 > 1e-9));
};
const ring = (p) => { const r = []; for (let i = 0; i < p.length; i += 2) r.push([p[i], p[i + 1]]); return r; };
const isSimple = (p) => {
  const r = ring(p), n = r.length;
  for (let i = 0; i < n; i++) {
    const a = r[i], b = r[(i + 1) % n];
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue;
      const c = r[j], d = r[(j + 1) % n];
      if (segInt(a, b, c, d)) return false;
    }
  }
  return true;
};
const isConvex = (p) => {
  const r = ring(p), n = r.length; let sign = 0;
  for (let i = 0; i < n; i++) {
    const c = orient(r[i], r[(i + 1) % n], r[(i + 2) % n]);
    if (Math.abs(c) < 1e-9) continue;
    if (!sign) sign = Math.sign(c); else if (Math.sign(c) !== sign) return false;
  }
  return true;
};
// Sutherland–Hodgman：subject 被凸 clip 裁剪；返回交集面积
function clipArea(subFlat, clipFlat) {
  const clip = ring(clipFlat), sgn = (() => { let s = 0; let s0 = 0; for (let i = 0; i < clip.length; i++) { const c = orient(clip[i], clip[(i + 1) % clip.length], clip[(i + 2) % clip.length]); if (Math.abs(c) > 1e-9) { s0 = Math.sign(c); break; } } s = s0 || 1; return s; })();
  let out = ring(subFlat);
  for (let i = 0; i < clip.length && out.length; i++) {
    const a = clip[i], b = clip[(i + 1) % clip.length];
    const inp = out; out = [];
    const inside = (q) => (orient(a, b, q) * sgn) >= -1e-9;
    for (let k = 0; k < inp.length; k++) {
      const cur = inp[k], prev = inp[(k + inp.length - 1) % inp.length];
      const ci = inside(cur), pi = inside(prev);
      if (ci) {
        if (!pi) { const t = orient(a, b, prev) / (orient(a, b, prev) - orient(a, b, cur)); out.push([prev[0] + (cur[0] - prev[0]) * t, prev[1] + (cur[1] - prev[1]) * t]); }
        out.push(cur);
      } else if (pi) {
        const t = orient(a, b, prev) / (orient(a, b, prev) - orient(a, b, cur)); out.push([prev[0] + (cur[0] - prev[0]) * t, prev[1] + (cur[1] - prev[1]) * t]);
      }
    }
  }
  if (out.length < 3) return 0;
  let a = 0; for (let i = 0, j = out.length - 1; i < out.length; j = i, i++) a += out[j][0] * out[i][1] - out[i][0] * out[j][1];
  return Math.abs(a) / 2;
}
const polyOverlap = (aFlat, bFlat) => {
  const ra = ring(aFlat), rb = ring(bFlat);
  if (ra.some((q) => pointInPoly(q[0], q[1], bFlat)) || rb.some((q) => pointInPoly(q[0], q[1], aFlat))) return true;
  for (let i = 0; i < ra.length; i++) for (let j = 0; j < rb.length; j++) if (segInt(ra[i], ra[(i + 1) % ra.length], rb[j], rb[(j + 1) % rb.length])) return true;
  return false;
};

// ---- 1) 幂等：移除本脚本上次写入的 Overture 建筑（仅按保留 r 段识别） ----
const isOurs = (b) => b.r >= RID_BASE && b.r < RID_BASE + RID_SPAN;
const oldOurs = data.buildings.filter(isOurs).length;
data.buildings = data.buildings.filter((b) => !isOurs(b));
// 断言 r 段无碰撞
const collision = data.buildings.filter((b) => b.r >= RID_BASE && b.r < RID_BASE + RID_SPAN).length;
if (collision) { console.error(`Overture r 段 ${RID_BASE}.. 与现有 ${collision} 栋建筑冲突`); process.exit(1); }

// ---- 2) 既有建筑空间索引（OSM / infill） ----
const CELL = 64, grid = new Map();
const key = (i, j) => i * 100003 + j;
const bbOf = new Map();
data.buildings.forEach((b, idx) => {
  const bb = bbox(b.p); bbOf.set(idx, bb);
  for (let i = Math.floor(bb[0] / CELL); i <= Math.floor(bb[1] / CELL); i++) for (let j = Math.floor(bb[2] / CELL); j <= Math.floor(bb[3] / CELL); j++) {
    const k = key(i, j); let a = grid.get(k); if (!a) { a = []; grid.set(k, a); } a.push(idx);
  }
});
function query(bb) {
  const set = new Set();
  for (let i = Math.floor(bb[0] / CELL); i <= Math.floor(bb[1] / CELL); i++) for (let j = Math.floor(bb[2] / CELL); j <= Math.floor(bb[3] / CELL); j++) {
    const a = grid.get(key(i, j)); if (a) for (const v of a) set.add(v);
  }
  return set;
}
const bbHit = (a, b) => !(a[1] < b[0] || a[0] > b[1] || a[3] < b[2] || a[2] > b[3]);

// 保护带（R27 P1/P2-3 + R28 P3-1）：保护判定看整个足迹——面积质心、任一顶点落在保护区内，
// 或轮廓边与公园边界相交 / 距地标中心 <= r（含边到圆心距离），不再只按面积质心导致压线楼漏网。
const segPointDist2 = (a, b, x, z) => {
  const dx = b[0] - a[0], dz = b[1] - a[1], l2 = dx * dx + dz * dz;
  let t = l2 > 0 ? ((x - a[0]) * dx + (z - a[1]) * dz) / l2 : 0;
  t = Math.max(0, Math.min(1, t));
  const px = a[0] + dx * t - x, pz = a[1] + dz * t - z;
  return px * px + pz * pz;
};
const protectReason = (p) => {
  const pc = centroid(p), verts = ring(p);
  for (const pk of data.parks || []) {
    if (!Array.isArray(pk.p) || pk.p.length < 6) continue;
    if (pointInPoly(pc[0], pc[1], pk.p)) return 'park';
    for (const q of verts) if (pointInPoly(q[0], q[1], pk.p)) return 'park';
    const pr = ring(pk.p);
    for (let i = 0; i < verts.length; i++) {
      const a = verts[i], b = verts[(i + 1) % verts.length];
      for (let j = 0; j < pr.length; j++) if (segInt(a, b, pr[j], pr[(j + 1) % pr.length])) return 'park';
    }
  }
  for (const l of LANDMARKS) {
    if (Math.hypot(pc[0] - l.x, pc[1] - l.z) <= l.r) return 'landmark';
    for (const q of verts) if (Math.hypot(q[0] - l.x, q[1] - l.z) <= l.r) return 'landmark';
    for (let i = 0; i < verts.length; i++) {
      if (segPointDist2(verts[i], verts[(i + 1) % verts.length], l.x, l.z) <= l.r * l.r) return 'landmark';
    }
  }
  return '';
};
// A7-2 高度合并会把 OSM 建筑的 hsrc 改成 cbmf/cmab，重跑本脚本不能只看 hsrc='osm'，改按保留 r 段识别 OSM：
//   OSM r 段 < 1.6e9 但排除 infill-ziliujing 的 800,000,000..800,100,000；Overture=1.7e9、infill-blocks≥2e9 均排除。
const isOsmSource = (b) => b.hsrc === 'osm' || (b.r < 1600000000 && !(b.r >= 800000000 && b.r < 800100000));

// ---- 3) 选候选 ----
const { cx, cz } = MODEL_DISTRICT;
let inWin = 0, small = 0, nonsimple = 0, protectedSkip = 0, protectedPark = 0, protectedLandmark = 0, osmHit = 0, selfHit = 0;
const picked = [], pickedGrid = new Map(), dropInfill = new Set();
const pickBbs = [];
for (let oi = 0; oi < raw.buildings.length; oi++) {
  const o = raw.buildings[oi];
  if (!Array.isArray(o.p) || o.p.length < 6 || o.p.length % 2) continue;
  const c = centroid(o.p);
  if (Math.hypot(c[0] - cx, c[1] - cz) > WINDOW_R) continue;
  inWin++;
  if (area(o.p) < MIN_AREA) { small++; continue; }
  if (!isSimple(o.p)) { nonsimple++; continue; }
  const bb = bbox(o.p);
  const pr = protectReason(o.p);
  if (pr) {
    protectedSkip++; if (pr === 'park') protectedPark++; else protectedLandmark++;
    // 保护带候选本身不落盘，但仍登记为占位阻塞块：避免后被选中的重叠 Overture 变相侵入公园/地标核心圈
    const bi = picked.length;
    picked.push({ oi, o, blocked: true });
    pickBbs.push(bb);
    for (let i = Math.floor(bb[0] / CELL); i <= Math.floor(bb[1] / CELL); i++) for (let j = Math.floor(bb[2] / CELL); j <= Math.floor(bb[3] / CELL); j++) {
      const k = key(i, j); let a = pickedGrid.get(k); if (!a) { a = []; pickedGrid.set(k, a); } a.push(bi);
    }
    continue;
  }
  let hitOsm = false, overlaps = [];
  for (const j of query(bb)) {
    if (!bbHit(bb, bbOf.get(j))) continue;
    const eb = data.buildings[j];
    if (isOsmSource(eb)) { if (polyOverlap(o.p, eb.p)) { hitOsm = true; break; } }
    else if (eb.hsrc === 'infill') {
      const ia = isConvex(eb.p) ? clipArea(o.p, eb.p) : (polyOverlap(o.p, eb.p) ? Math.min(area(o.p), area(eb.p)) * 0.5 : 0);
      if (ia > 0) overlaps.push([j, ia]);
    }
  }
  if (hitOsm) { osmHit++; continue; }
  // 与已选 Overture 明显重叠（>1 m²）则跳过；简单环按凸多边形保守估算
  let dup = false;
  for (let i = Math.floor(bb[0] / CELL); i <= Math.floor(bb[1] / CELL) && !dup; i++) for (let j = Math.floor(bb[2] / CELL); j <= Math.floor(bb[3] / CELL) && !dup; j++) {
    const a = pickedGrid.get(key(i, j)); if (!a) continue;
    for (const pi of a) {
      if (!bbHit(bb, pickBbs[pi])) continue;
      const po = picked[pi].o;
      const ia = (isConvex(po.p) && isConvex(o.p)) ? clipArea(o.p, po.p) : (polyOverlap(o.p, po.p) ? Math.min(area(o.p), area(po.p)) * 0.5 : 0);
      if (ia > 1) { dup = true; break; }
    }
  }
  if (dup) { selfHit++; continue; }
  const pi = picked.length;
  picked.push({ oi, o });
  pickBbs.push(bb);
  for (let i = Math.floor(bb[0] / CELL); i <= Math.floor(bb[1] / CELL); i++) for (let j = Math.floor(bb[2] / CELL); j <= Math.floor(bb[3] / CELL); j++) {
    const k = key(i, j); let a = pickedGrid.get(k); if (!a) { a = []; pickedGrid.set(k, a); } a.push(pi);
  }
  for (const [j, ia] of overlaps) if (ia > INFILL_DROP_AREA) dropInfill.add(j);
}

// ---- 4) 组装 Overture 建筑 ----
const newB = picked.filter((e) => !e.blocked).map(({ oi, o }) => {
  let h = DEFAULT_H, conf = DEFAULT_CONF;
  if (Number.isFinite(o.h) && o.h >= 4.5 && o.h <= 125) { h = Math.round(o.h * 10) / 10; conf = 0.60; }
  else if (Number.isFinite(o.fl) && o.fl > 0 && o.fl < 40) { h = Math.round(Math.min(125, Math.max(4.5, o.fl * 3.3)) * 10) / 10; conf = 0.45; }
  return { p: o.p.slice(), h, t: h >= 30 ? 1 : 0, n: '', r: RID_BASE + oi, hsrc: 'overture', conf };
});

const keptBuildings = data.buildings.filter((_, idx) => !dropInfill.has(idx));
const before = data.buildings.length;
data.buildings = keptBuildings.concat(newB);
data.meta.counts.buildings = data.buildings.length;
if (!data.meta.attribution || !data.meta.attribution.includes('Overture Maps Foundation')) {
  data.meta.attribution = (data.meta.attribution ? data.meta.attribution + '; ' : '') + OVERTURE_ATTR;
}
ensureFullAttr(data.meta);

// ---- 5) 统计 ----
const inDistrict = (b) => { const c = centroid(b.p); return Math.hypot(c[0] - cx, c[1] - cz) <= MODEL_DISTRICT.r; };
const db = data.buildings.filter(inDistrict);
const dArea = db.reduce((s, b) => s + area(b.p), 0);
const dAvg = db.reduce((s, b) => s + b.h, 0) / Math.max(1, db.length);
const circle = Math.PI * MODEL_DISTRICT.r * MODEL_DISTRICT.r;
const bySrc = {}; for (const b of data.buildings) bySrc[b.hsrc] = (bySrc[b.hsrc] || 0) + 1;
console.log(`merge-overture-buildings: ${WRITE ? 'WRITE' : 'DRY-RUN'} raw=${raw.buildings.length} window(R=${WINDOW_R})=${inWin}`);
console.log(`  skip: small(<${MIN_AREA}m²)=${small} nonsimple=${nonsimple} protected=${protectedSkip} (park=${protectedPark} landmark=${protectedLandmark}) osmHit=${osmHit} selfOverlap=${selfHit}`);
console.log(`  selected=${newB.length}  droppedInfill=${dropInfill.size}  oldOvertureRemoved=${oldOurs}  buildings ${before} -> ${data.buildings.length}`);
console.log('  hsrc:', bySrc);
console.log(`  MODEL_DISTRICT: ${db.length} 栋 / 覆盖率 ${((dArea / circle) * 100).toFixed(2)}% / 均高 ${dAvg.toFixed(2)} m / ≥30m ${db.filter((b) => b.h >= 30).length}`);

if (WRITE) {
  fs.writeFileSync(dataPath, JSON.stringify(data));
  console.log(`写入 data/game-data.json（${(fs.statSync(dataPath).size / 1048576).toFixed(2)} MB）`);
}
