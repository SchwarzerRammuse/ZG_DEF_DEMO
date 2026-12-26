// C3-B 第 1 批：模范街区 523 栋建筑逐栋分类表（只读数据 + Esri z18 卫星屋顶像素采样）
// 用法：node tools/c3b-classify.mjs [--sat <png>] [--out-prefix C3-B_建筑逐栋分类表_2026-12-26]
// 输出：仓库根 <prefix>.csv、<prefix>.md（JSON 中间结果在 --json 指定，默认不落盘）
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { MODEL_DISTRICT } from './landmarks.mjs';
import { decodeTerrain, sampleTerrain } from '../src/core/terrain.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const repo = path.resolve(root, '..');
const argv = process.argv.slice(2);
const arg = (k, d) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; };
const SAT = path.resolve(arg('--sat', path.join(repo, 'refs/C3_L1_模范街区/卫星_EsriWorldImagery_z18_模范街区.png')));
const PREFIX = arg('--out-prefix', 'C3-B_建筑逐栋分类表_2026-12-26');
const D = JSON.parse(fs.readFileSync(path.join(root, 'data/game-data.json'), 'utf8'));
const TERR = decodeTerrain(D.terrain, D.terrainHi);

// ---- minimal PNG decoder (8-bit RGB/RGBA, non-interlaced) ----
function readPNG(file) {
  const b = fs.readFileSync(file);
  let pos = 8, W = 0, H = 0, bd = 0, ct = 0, inter = 0; const idat = [];
  while (pos < b.length) {
    const len = b.readUInt32BE(pos), type = b.toString('ascii', pos + 4, pos + 8);
    const data = b.subarray(pos + 8, pos + 8 + len); pos += 12 + len;
    if (type === 'IHDR') { W = data.readUInt32BE(0); H = data.readUInt32BE(4); bd = data[8]; ct = data[9]; inter = data[12]; }
    else if (type === 'IDAT') idat.push(data);
    else if (type === 'IEND') break;
  }
  if (bd !== 8 || inter !== 0 || (ct !== 2 && ct !== 6)) throw new Error(`unsupported PNG bd=${bd} ct=${ct} inter=${inter}`);
  const bpp = ct === 6 ? 4 : 3, stride = W * bpp, raw = zlib.inflateSync(Buffer.concat(idat));
  const out = Buffer.alloc(H * stride); let prev = Buffer.alloc(stride);
  for (let y = 0; y < H; y++) {
    const ft = raw[y * (stride + 1)], line = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    const cur = out.subarray(y * stride, (y + 1) * stride);
    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? cur[x - bpp] : 0, bb = prev[x], c = x >= bpp ? prev[x - bpp] : 0;
      let v = line[x];
      if (ft === 1) v += a; else if (ft === 2) v += bb; else if (ft === 3) v += (a + bb) >> 1;
      else if (ft === 4) { const p = a + bb - c, pa = Math.abs(p - a), pb = Math.abs(p - bb), pc = Math.abs(p - c); v += (pa <= pb && pa <= pc) ? a : (pb <= pc ? bb : c); }
      cur[x] = v & 255;
    }
    prev = cur;
  }
  return { W, H, bpp, data: out };
}
// R41 修正：R40 误用 C3-A 公园小图的 0.375/0.3516 m/px 线性比例套 12×12 z18 拼接图（实际约 0.52 m/px），
// 导致远离公园采样点整体偏移（最远 ~160 m）；改按 build-data 同一投影（LAT0/LON0 + M_PER_LAT/M_PER_LON）→ Web Mercator z18
// 像素（tileRange tx0=207356 / ty0=108692，与 refs/C3_L1_模范街区/卫星_EsriWorldImagery_z18_模范街区.json 的 mapping 一致；
// R42 已把该 refs JSON 的 mapping 同步改为本 Web Mercator z18 公式，废弃旧 0.375/0.3516 线性/bbox 映射）。
const LAT0 = 29.36, LON0 = 104.805, M_PER_LAT = 110540, M_PER_LON = 111320 * Math.cos((LAT0 * Math.PI) / 180);
const TILE_Z = 18, TX0 = 207356, TY0 = 108692;
function worldToPx(x, z) {
  const lat = LAT0 - z / M_PER_LAT, lon = LON0 + x / M_PER_LON;
  const n = 2 ** TILE_Z;
  const wx = ((lon + 180) / 360) * n * 256 - TX0 * 256;
  const s = Math.sin((lat * Math.PI) / 180);
  const wy = (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * n * 256 - TY0 * 256;
  return [wx, wy];
}
const png = readPNG(SAT);
function satRGB(x, z) {
  const [fx, fy] = worldToPx(x, z);
  const px = Math.max(0, Math.min(png.W - 1, Math.floor(fx)));
  const py = Math.max(0, Math.min(png.H - 1, Math.floor(fy)));
  const i = (py * png.W + px) * png.bpp;
  return [png.data[i], png.data[i + 1], png.data[i + 2]];
}

const area = (p) => { let a = 0; for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) a += p[j] * p[i + 1] - p[i] * p[j + 1]; return Math.abs(a) / 2; };
const centroid = (p) => { let sx = 0, sz = 0; const n = p.length / 2; for (let i = 0; i < p.length; i += 2) { sx += p[i]; sz += p[i + 1]; } return [sx / n, sz / n]; };
const inPoly = (x, z, p) => { let ins = false; for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) { const xi = p[i], zi = p[i + 1], xj = p[j], zj = p[j + 1]; if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) ins = !ins; } return ins; };
const segDist = (x, z, ax, az, bx, bz) => { const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz || 1e-9; const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2)); return Math.hypot(x - (ax + dx * t), z - (az + dz * t)); };
const edgeDist = (x, z, p) => { let d = 1e9; for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) d = Math.min(d, segDist(x, z, p[j], p[j + 1], p[i], p[i + 1])); return d; };
const slopeAt = (x, z) => Math.max(Math.abs(sampleTerrain(TERR, x + 6, z) - sampleTerrain(TERR, x - 6, z)), Math.abs(sampleTerrain(TERR, x, z + 6) - sampleTerrain(TERR, x, z - 6))) / 12;
const roads = (D.roads || []).filter((r) => r.p && r.p.length >= 4 && (r.c ?? 0) >= 2);
function nearestRoad(x, z) {
  let best = { d: 1e9, c: 99, name: '' };
  for (const r of roads) {
    const p = r.p;
    for (let i = 0; i + 3 < p.length; i += 2) {
      const d = segDist(x, z, p[i], p[i + 1], p[i + 2], p[i + 3]);
      if (d < best.d) best = { d, c: r.c ?? 0, name: r.n || '' };
    }
  }
  return best;
}

// Cseng / 穿斗老街 + 公园 + 地标排除带（用于辅助建议，不直接改数据）
const CX = MODEL_DISTRICT.cx, CZ = MODEL_DISTRICT.cz, R = MODEL_DISTRICT.r;
const baseSrc = (b) => {
  const r = b.r;
  if (r >= 1700000000 && r < 1710000000) return 'Overture';
  if (r >= 1900000000 && r < 2000000000) return 'infill-ziliujing(老街细部)';
  if (r >= 2000000000) return 'infill-blocks(街坊填充)';
  if (r >= 800000000 && r < 800100000) return 'infill-builddata';
  return 'OSM';
};
const TNAME = ['res', 'apt', 'com', 'off', 'ind', 'pub', 'landmark'];
const TCN = { res: '低层民居/临街铺面', apt: '住宅楼/公寓', com: '商业/综合体', off: '办公', ind: '厂房/棚架', pub: '公共建筑/配套', landmark: '地标' };

function roofClass(mean, frac) {
  const [r, g, b] = mean, luma = 0.299 * r + 0.587 * g + 0.114 * b;
  if (frac.green >= 0.45) return '绿化/空地（疑非建筑）';
  if (frac.green >= 0.25) return '混杂（阴影/局部绿化）';
  if (frac.blue >= 0.35) return '蓝/蓝灰彩钢屋面';
  if (frac.red >= 0.30) return '红褐瓦/砖屋面';
  if (luma >= 150 && frac.lowSat >= 0.55) return '浅灰水泥平顶';
  if (luma < 75 || frac.dark >= 0.55) return '深色/阴影屋面';
  if (luma >= 128) return '浅灰棚顶/平顶';
  return '深灰瓦/旧平顶';
}

const out = [];
let idx = 0;
for (const b of D.buildings) {
  const [cx, cz] = centroid(b.p);
  if (Math.hypot(cx - CX, cz - CZ) > R) continue;
  idx++;
  const a = area(b.p), poly = b.p;
  // 采样建筑内部像素（边内缩 1.2m，避免把檐口道路/树冠算进屋顶）
  let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
  for (let i = 0; i < poly.length; i += 2) { x0 = Math.min(x0, poly[i]); x1 = Math.max(x1, poly[i]); z0 = Math.min(z0, poly[i + 1]); z1 = Math.max(z1, poly[i + 1]); }
  const step = Math.max(0.75, Math.min(2.0, Math.sqrt(a) / 10));
  let samples = [];
  for (let x = x0 + step / 2; x < x1; x += step) for (let z = z0 + step / 2; z < z1; z += step) {
    if (inPoly(x, z, poly) && edgeDist(x, z, poly) >= Math.min(1.2, Math.sqrt(a) * 0.08)) samples.push([x, z]);
  }
  if (!samples.length) { for (let x = x0 + step / 2; x < x1; x += step) for (let z = z0 + step / 2; z < z1; z += step) if (inPoly(x, z, poly)) samples.push([x, z]); }
  if (!samples.length) samples = [[cx, cz]];
  if (samples.length > 300) samples = samples.filter((_, i) => i % Math.ceil(samples.length / 300) === 0);
  let sr = 0, sg = 0, sb = 0; const frac = { green: 0, blue: 0, red: 0, dark: 0, lowSat: 0 };
  for (const [x, z] of samples) {
    const [r, g, bb] = satRGB(x, z); sr += r; sg += g; sb += bb;
    const mx = Math.max(r, g, bb), mn = Math.min(r, g, bb), luma = 0.299 * r + 0.587 * g + 0.114 * bb;
    if (g > r + 10 && g > bb + 8 && g > 45) frac.green++;
    if (bb > r + 12 && bb >= g - 4) frac.blue++;
    if (r > g + 16 && r > bb + 20 && r > 80) frac.red++;
    if (luma < 75) frac.dark++;
    if (mx - mn <= 22) frac.lowSat++;
  }
  const n = samples.length;
  const mean = [sr / n, sg / n, sb / n];
  for (const k of Object.keys(frac)) frac[k] /= n;
  const rc = roofClass(mean, frac);
  const near = nearestRoad(cx, cz);
  const slope = slopeAt(cx, cz) * 100;
  const nm = b.n || '';
  const src = baseSrc(b);
  // 建议类型
  let t = 0;
  if (/大门|物业|教学楼|小学|中学|医院|博物|泵站|公厕|社区|学校|幼儿园|车站/.test(nm)) t = 5;
  else if (/商业|大厦|广场|酒店/.test(nm)) t = 2;
  else if (/B1|B2|#|临江居|经信委/.test(nm)) t = 1;
  else if (b.h >= 30) t = near.d <= 18 ? 2 : 1;
  else if (rc === '红褐瓦/砖屋面' && a <= 280 && b.h <= 15) t = 0;
  else if (/蓝|彩钢/.test(rc)) t = (a >= 450 || b.h <= 9) ? 4 : 2;
  else if (/浅灰/.test(rc) && b.h >= 18) t = 1;
  else if (b.h <= 9 && a < 160) t = 0;
  else if (near.d <= 14 && b.h >= 8) t = 2;
  else if (a >= 520 && b.h <= 12) t = 4;
  else t = 1;
  // 建议定高
  let sugH = Math.round(b.h * 10) / 10, note = '保留', action = '保留';
  const isTarget = b.r === 1900000679;
  if (rc.indexOf('绿化/空地') >= 0) { action = '建议删除'; note = '卫星屋顶为绿化/空地，逐栋实景核实后可删'; }
  else if (rc.indexOf('混杂') >= 0) { action = '复核'; note = '卫星屋顶混杂阴影/局部绿化，需叠卫星/街景核实'; }
  if (b.h >= 30) {
    const okSlope = slope < 10, okNode = near.d <= 45 || /名人世代春天|自由大厦|商业楼|大厦/.test(nm);
    if (!(okSlope && okNode)) { sugH = 24.0; action = '复核降高'; note = `≥30 m 需坡度<10%且脊线/主街节点（坡度 ${slope.toFixed(1)}%，临路 ${near.d.toFixed(0)} m）`; }
    else note = `≥30 m 实景/主街节点依据：${nm || '未命名'}（坡度 ${slope.toFixed(1)}%，临路 ${near.d.toFixed(0)} m）`;
  } else if (!isTarget && action === '保留' && (b.hsrc === 'infill' || b.hsrc === 'overture')) {
    const floors = Math.max(1, Math.min(8, Math.round(b.h / 3.3)));
    sugH = Math.round(floors * 3.2 * 10) / 10;
    note = `低置信(${b.hsrc} conf=${b.conf})，按 ${floors} 层×3.2 m 初定，待街景实评`;
    action = '核高';
  }
  if (isTarget) {
    action = rc.indexOf('绿化/空地') >= 0 ? '建议删除（核心超限复核）' : '核心超限复核';
    sugH = rc.indexOf('绿化/空地') >= 0 ? 0 : 6.4;
    note = `核心唯一 nat-eng 超限（infill-ziliujing 老街细部遗留，conf 0.2）；卫星类别=${rc}，需现场/街景确认是否保留`;
  }
  out.push({
    idx, r: b.r, x: +cx.toFixed(1), z: +cz.toFixed(1), area: +a.toFixed(1),
    h: b.h, hsrc: b.hsrc, conf: b.conf, hsrc2: b.hsrc2 || '', conf2: b.conf2 ?? '', base: src,
    roof: rc, rgb: mean.map((v) => Math.round(v)).join('/'), greenPct: +(frac.green * 100).toFixed(0), bluePct: +(frac.blue * 100).toFixed(0), redPct: +(frac.red * 100).toFixed(0),
    roadDist: +near.d.toFixed(1), roadC: near.c, slopePct: +slope.toFixed(1),
    name: nm, type: TNAME[t], typeCN: TCN[TNAME[t]], sugH: action.startsWith('建议删除') ? 0 : sugH, action, note,
  });
}
const srcCount = {}, roofCount = {}, typeCount = {}, actCount = {};
for (const o of out) {
  srcCount[o.base] = (srcCount[o.base] || 0) + 1;
  roofCount[o.roof] = (roofCount[o.roof] || 0) + 1;
  typeCount[o.type] = (typeCount[o.type] || 0) + 1;
  actCount[o.action] = (actCount[o.action] || 0) + 1;
}
const hAvg = out.reduce((s, o) => s + o.h, 0) / out.length;
const hAvgSug = out.filter((o) => o.sugH > 0).reduce((s, o) => s + o.sugH, 0) / out.filter((o) => o.sugH > 0).length;

// CSV
const csvEsc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
const header = ['序号', 'r', 'x', 'z', '面积m²', '现状h', 'hsrc', 'conf', 'hsrc2', 'conf2', '基底来源', '卫星屋顶类别', '屋顶RGB', '绿%', '蓝%', '红%', '临路m', '路c', '坡度%', '名称', '建议类型', '建议定高', '增删/复核建议', '依据'];
const lines = [header.map(csvEsc).join(',')];
for (const o of out) lines.push([o.idx, o.r, o.x, o.z, o.area, o.h, o.hsrc, o.conf, o.hsrc2, o.conf2, o.base, o.roof, o.rgb, o.greenPct, o.bluePct, o.redPct, o.roadDist, o.roadC, o.slopePct, o.name, `${o.type}(${o.typeCN})`, o.sugH, o.action, o.note].map(csvEsc).join(','));
fs.writeFileSync(path.join(repo, PREFIX + '.csv'), '\uFEFF' + lines.join('\n') + '\n', 'utf8');

// MD
const md = [];
md.push(`# ${PREFIX.replace(/_/g, ' ')}`);
md.push('');
md.push('- 生成：`node tools/c3b-classify.mjs`（只读数据；卫星采样 Esri World Imagery z18，R41 修正配准：`world(x,z)→(lat,lon) 等距圆柱投影→Web Mercator z18 像素`，tileRange tx0=207356..207367 / ty0=108692..108703，地面约 0.519 m/px）');
md.push(`- 范围：MODEL_DISTRICT 圆心 (${CX},${CZ}) R=${R} m，质心口径共 **${out.length}** 栋`);
md.push(`- 现状：均高 **${hAvg.toFixed(2)} m**；建议定高均 **${hAvgSug.toFixed(2)} m**（不含建议删除）；≥30 m 现状 ${out.filter((o) => o.h >= 30).length} 栋`);
md.push('- 说明：**本表为 C3-B 第 1 批分类清单，未改 `game-data.json`**；`基底来源` 按 r 段识别（OSM / Overture / infill-ziliujing 老街细部 / infill-blocks）；`hsrc` 为高度来源；建议定高对低置信 infill/overture 仅按层高初定（待街景实评），高置信源维持现状 h；不硬凑 A7-1 参考区间。');
md.push('- 增删口径：**本表只对现有 523 栋给出保留/核高/复核/删除建议，不含新增**；新增基底须逐栋附卫星+街景实景依据另行报审（遵守 A7-1 两条约束）。删除候选共 86 栋（按卫星屋顶绿化/空地判定，其中多栋为 infill-ziliujing 老街细部/山坡林地/河岸），须叠图+街景逐栋核实后登记移除清单再改数据。');
md.push('- 配套叠图：`C3-B_分类叠图_2026-12-26.jpg`（红=建议删除候选，橙=混杂复核，黄=≥30 m，蓝=其余保留；卫星 Esri z18）。');
md.push('');
md.push('## 汇总');
md.push('');
md.push('- 基底来源：' + Object.entries(srcCount).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join(' / '));
md.push('- 屋顶类别：' + Object.entries(roofCount).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join(' / '));
md.push('- 建议类型：' + Object.entries(typeCount).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k}(${TCN[k]}) ${v}`).join(' / '));
md.push('- 增删/复核：' + Object.entries(actCount).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join(' / '));
const srcOf = (arr) => { const m = {}; for (const o of arr) m[o.base] = (m[o.base] || 0) + 1; return Object.entries(m).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join(' / '); };
const suspects = out.filter((o) => o.action.startsWith('建议删除'));
const mixed = out.filter((o) => o.action === '复核');
md.push(`- 删除候选按基底来源：${srcOf(suspects)}`);
md.push(`- 混杂/复核按基底来源：${srcOf(mixed)}`);
const tall = out.filter((o) => o.h >= 30);
md.push('');
md.push(`## 建议删除候选（${suspects.length} 栋，逐栋待卫星叠图/街景核实后登记移除清单）`);
md.push('');
if (suspects.length) {
  md.push('| 序号 | r | x,z | 面积m² | 现状h | 基底来源 | 屋顶类别 | RGB / 绿% | 备注 |');
  md.push('| --- | --- | --- | --- | --- | --- | --- | --- | --- |');
  for (const o of suspects) md.push(`| ${o.idx} | ${o.r} | ${o.x},${o.z} | ${o.area} | ${o.h} | ${o.base} | ${o.roof} | ${o.rgb} / ${o.greenPct}% | ${o.note} |`);
} else md.push('（无）');
md.push('');
md.push(`## 混杂/复核候选（${mixed.length} 栋）`);
md.push('');
if (mixed.length) {
  md.push('| 序号 | r | x,z | 面积m² | 现状h | 基底来源 | 屋顶类别 | RGB / 绿% | 备注 |');
  md.push('| --- | --- | --- | --- | --- | --- | --- | --- | --- |');
  for (const o of mixed) md.push(`| ${o.idx} | ${o.r} | ${o.x},${o.z} | ${o.area} | ${o.h} | ${o.base} | ${o.roof} | ${o.rgb} / ${o.greenPct}% | ${o.note} |`);
} else md.push('（无）');
md.push('');
md.push(`## ≥30 m 现状 ${tall.length} 栋（按 A7-1 两条约束逐栋复核）`);
md.push('');
md.push('| 序号 | r | x,z | 名称 | 现状h | 坡度% | 临路m | 屋顶类别 | 处置 |');
md.push('| --- | --- | --- | --- | --- | --- | --- | --- | --- |');
for (const o of tall) md.push(`| ${o.idx} | ${o.r} | ${o.x},${o.z} | ${o.name || '—'} | ${o.h} | ${o.slopePct} | ${o.roadDist} | ${o.roof} | ${o.action}：${o.note} |`);
md.push('');
md.push('## 逐栋分类表（523 栋）');
md.push('');
md.push('| 序号 | r | 坐标(x,z) | 面积 | 现状h | hsrc(conf) | 基底来源 | 卫星屋顶类别 | 临路/坡度 | 名称 | 建议类型 | 建议定高 | 建议 |');
md.push('| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |');
for (const o of out) md.push(`| ${o.idx} | ${o.r} | ${o.x},${o.z} | ${o.area} | ${o.h} | ${o.hsrc}(${o.conf})${o.hsrc2 ? ' / ' + o.hsrc2 + '(' + o.conf2 + ')' : ''} | ${o.base} | ${o.roof} | ${o.roadDist}m / ${o.slopePct}% | ${o.name || '—'} | ${o.typeCN} | ${o.sugH || '—'} | ${o.action} |`);
md.push('');
fs.writeFileSync(path.join(repo, PREFIX + '.md'), md.join('\n'), 'utf8');
console.log(JSON.stringify({ count: out.length, hAvg: +hAvg.toFixed(2), hAvgSug: +hAvgSug.toFixed(2), srcCount, roofCount, typeCount, actCount, suspects: suspects.length, mixed: mixed.length, tall: tall.length }, null, 1));
console.log('target', JSON.stringify(out.find((o) => o.r === 1900000679)));
const JSON_OUT = arg('--json', '');
if (JSON_OUT) fs.writeFileSync(path.resolve(JSON_OUT), JSON.stringify(out, null, 1), 'utf8');
console.log('wrote', path.join(repo, PREFIX + '.md'), path.join(repo, PREFIX + '.csv'), JSON_OUT || '');