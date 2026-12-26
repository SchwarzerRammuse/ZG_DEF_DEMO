// C0/C5a 前置：模范街区真实地形 DEM 参考网格（固定、留档、可复现）
// 数据源：AWS Open Data Terrain Tiles（Terrarium 编码，z15 实测约 4.16 m/像素；原始 SRTM 约 30 m，10 m 是插值采样分辨率）
// 用法：
//   node tools/district-terrain-study.mjs                 # 拉取/复用瓦片 → 写 tools/district-dem-ref.json 并打印实测
//   node tools/district-terrain-study.mjs --figure        # 同时用真实参考网格 + 当前游戏地形直出对比配图
//   ZG_DEM15_TILES=<目录> 可指定瓦片缓存目录（默认系统临时目录 zg-dem15-tiles）
// R32 口径：统计统一使用与运行时相同的对角线三角剖分（不是双线性）；参考网格做 3x3 二项平滑规整。
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { MODEL_DISTRICT, LANDMARKS } from './landmarks.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const REPO = path.resolve(ROOT, '..');
const DATA_PATH = process.env.ZG_DATA || path.join(ROOT, 'data', 'game-data.json');
const D = JSON.parse(fs.readFileSync(DATA_PATH, 'utf8'));
const ARGS = process.argv.slice(2);
const argVal = (k) => { const i = ARGS.indexOf(k); return i >= 0 && ARGS[i + 1] && !ARGS[i + 1].startsWith('--') ? ARGS[i + 1] : null; };
const OUT = path.resolve(argVal('--out') || path.join(__dirname, 'district-dem-ref.json'));
const WANT_FIGURE = ARGS.includes('--figure');
const NO_FETCH = ARGS.includes('--no-fetch');

// ---------- 1) 坐标系（与 tools/build-data.mjs / 运行时一致） ----------
const LAT0 = 29.36, LON0 = 104.805;
const M_PER_LAT = 110540;
const M_PER_LON = 111320 * Math.cos(LAT0 * Math.PI / 180);
const ZOOM = 15;
const lon2px = (lon) => ((lon + 180) / 360) * 256 * 2 ** ZOOM;
const lat2py = (lat) => { const r = lat * Math.PI / 180; return ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * 256 * 2 ** ZOOM; };
const px2lon = (px) => (px / (256 * 2 ** ZOOM)) * 360 - 180;
const py2lat = (py) => { const n = Math.PI - 2 * Math.PI * py / (256 * 2 ** ZOOM); return (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n))); };
const w2ll = (x, z) => [LON0 + x / M_PER_LON, LAT0 - z / M_PER_LAT];
const Y0 = 288.0;                       // 统一基准面（m）：河道水面/临河低台=0，高于 288 m 的部分为模型高程
const CORRIDOR_M = 20;                  // 河道走廊过渡宽度（R32：15–25 m）
const MARGIN_M = 120;                   // 高密窗口相对 R 的外扩（≥ 边界混合带 60 m + 安全余量）
const BLEND_HI_M = 60;                  // 运行时高密窗口边界与 55 m 底图的混合带宽

// ---------- 2) 高密窗口：与 55 m 全局网格节点严格对齐（矩形 = 若干完整底图单元） ----------
const T = D.terrain;
const xEnd = T.x0 + (T.nx - 1) * T.dx, zEnd = T.z0 + (T.nz - 1) * T.dz;
const ci0 = Math.floor((MODEL_DISTRICT.cx - MODEL_DISTRICT.r - MARGIN_M - T.x0) / T.dx);
const ci1 = Math.ceil((MODEL_DISTRICT.cx + MODEL_DISTRICT.r + MARGIN_M - T.x0) / T.dx);
const cj0 = Math.floor((MODEL_DISTRICT.cz - MODEL_DISTRICT.r - MARGIN_M - T.z0) / T.dz);
const cj1 = Math.ceil((MODEL_DISTRICT.cz + MODEL_DISTRICT.r + MARGIN_M - T.z0) / T.dz);
const hx0 = T.x0 + ci0 * T.dx, hx1 = T.x0 + ci1 * T.dx, hz0 = T.z0 + cj0 * T.dz, hz1 = T.z0 + cj1 * T.dz;
if (ci0 < 0 || ci1 > T.nx - 1 || cj0 < 0 || cj1 > T.nz - 1) throw new Error('高密窗口超出底图网格范围');
const hnx = Math.round((hx1 - hx0) / 10) + 1, hnz = Math.round((hz1 - hz0) / 10) + 1;
const hdx = (hx1 - hx0) / (hnx - 1), hdz = (hz1 - hz0) / (hnz - 1);
const HN = hnx * hnz;

// ---------- 3) 瓦片读取（PNG + Terrarium 编码） ----------
function decodePNG(buf) {
  let p = 8, w = 0, h = 0, bd = 0, ct = 0, il = 0; const idat = [];
  while (p < buf.length) {
    const len = buf.readUInt32BE(p), type = buf.toString('ascii', p + 4, p + 8), data = buf.subarray(p + 8, p + 8 + len);
    if (type === 'IHDR') { w = data.readUInt32BE(0); h = data.readUInt32BE(4); bd = data[8]; ct = data[9]; il = data[12]; }
    else if (type === 'IDAT') idat.push(data);
    else if (type === 'IEND') break;
    p += 12 + len;
  }
  if (bd !== 8 || il !== 0) throw new Error('unsupported png: bitDepth=' + bd + ' interlace=' + il);
  const ch = ct === 0 ? 1 : ct === 2 ? 3 : ct === 4 ? 2 : ct === 6 ? 4 : 0;
  if (!ch) throw new Error('unsupported png colorType ' + ct);
  const raw = zlib.inflateSync(Buffer.concat(idat)), stride = w * ch, out = Buffer.alloc(stride * h);
  let q = 0;
  for (let y = 0; y < h; y++) {
    const ft = raw[q++], row = raw.subarray(q, q + stride); q += stride;
    const cur = out.subarray(y * stride, (y + 1) * stride), prev = y > 0 ? out.subarray((y - 1) * stride, y * stride) : null;
    for (let i = 0; i < stride; i++) {
      const a = i >= ch ? cur[i - ch] : 0, b = prev ? prev[i] : 0, c = prev && i >= ch ? prev[i - ch] : 0;
      let v = row[i];
      if (ft === 1) v += a; else if (ft === 2) v += b; else if (ft === 3) v += (a + b) >> 1;
      else if (ft === 4) { const pa = Math.abs(b - c), pb = Math.abs(a - c), pc = Math.abs(a + b - 2 * c); v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
      cur[i] = v & 255;
    }
  }
  return { w, h, ch, out };
}
const tileDir = process.env.ZG_DEM15_TILES || path.join(os.tmpdir(), 'zg-dem15-tiles');
fs.mkdirSync(tileDir, { recursive: true });
const [lonA, latA] = w2ll(hx0, hz1), [lonB, latB] = w2ll(hx1, hz0);
const tx0 = Math.floor(lon2px(lonA) / 256) - 1, tx1 = Math.floor(lon2px(lonB) / 256) + 1;
const ty0 = Math.floor(lat2py(latB) / 256) - 1, ty1 = Math.floor(lat2py(latA) / 256) + 1;
const tiles = new Map(), tileMeta = [];
for (let tx = tx0; tx <= tx1; tx++) for (let ty = ty0; ty <= ty1; ty++) {
  const fp = path.join(tileDir, `${tx}_${ty}.png`);
  let buf = null;
  if (fs.existsSync(fp) && fs.statSync(fp).size > 1000) buf = fs.readFileSync(fp);
  else if (!NO_FETCH) {
    const url = `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${ZOOM}/${tx}/${ty}.png`;
    for (let a = 1; a <= 5 && !buf; a++) {
      try {
        const res = await fetch(url, { signal: AbortSignal.timeout(30000) });
        if (!res.ok) throw new Error('HTTP ' + res.status);
        buf = Buffer.from(await res.arrayBuffer()); fs.writeFileSync(fp, buf);
      } catch (e) { console.error('tile retry', tx, ty, a, e.message); await new Promise((r) => setTimeout(r, 1200 * a)); }
    }
  }
  if (!buf) throw new Error(`缺少瓦片 ${tx}/${ty}（缓存目录 ${tileDir}；去掉 --no-fetch 可自动下载）`);
  tiles.set(`${tx},${ty}`, decodePNG(buf));
  tileMeta.push({ z: ZOOM, x: tx, y: ty, sha256: crypto.createHash('sha256').update(buf).digest('hex') });
}
function elevAtPx(px, py) {
  const ix = Math.floor(px), iy = Math.floor(py), tx = Math.floor(ix / 256), ty = Math.floor(iy / 256);
  const t = tiles.get(`${tx},${ty}`); if (!t) return null;
  const lx = ix - tx * 256, ly = iy - ty * 256, k = (ly * t.w + lx) * t.ch;
  if (t.ch < 3) return t.out[k] - 32768;
  return t.out[k] * 256 + t.out[k + 1] + t.out[k + 2] / 256 - 32768;
}
function elevRaw(x, z) { // 3x3 像素均值（z15 像素约 4.16 m）
  const [lon, lat] = w2ll(x, z), px = lon2px(lon), py = lat2py(lat);
  let s = 0, w = 0;
  for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) { const e = elevAtPx(px + ox, py + oy); if (e != null) { s += e; w++; } }
  return s / w;
}

// ---------- 4) 参考网格采样 + 3x3 二项平滑规整 ----------
const rawAbs = new Float32Array(HN);
for (let j = 0; j < hnz; j++) for (let i = 0; i < hnx; i++) rawAbs[j * hnx + i] = elevRaw(hx0 + i * hdx, hz0 + j * hdz);
const refAbs = new Float32Array(HN);
for (let j = 0; j < hnz; j++) for (let i = 0; i < hnx; i++) {
  let s = 0, w = 0;
  for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
    const jx = i + b, jz = j + a; if (jx < 0 || jx >= hnx || jz < 0 || jz >= hnz) continue;
    const wt = (a === 0 ? 2 : 1) * (b === 0 ? 2 : 1);
    s += rawAbs[jz * hnx + jx] * wt; w += wt;
  }
  refAbs[j * hnx + i] = s / w;
}

// ---------- 5) 共享采样/统计口径：对角线三角剖分（与运行时 terrain.js 完全一致） ----------
function sampleGrid(grid, h, x, z) {
  let fx = (x - grid.x0) / grid.dx, fz = (z - grid.z0) / grid.dz;
  fx = Math.max(0, Math.min(grid.nx - 1.001, fx)); fz = Math.max(0, Math.min(grid.nz - 1.001, fz));
  const ix = Math.floor(fx), iz = Math.floor(fz), u = fx - ix, v = fz - iz, i0 = iz * grid.nx + ix;
  const ha = h[i0], hb = h[i0 + grid.nx], hc = h[i0 + 1], hd = h[i0 + grid.nx + 1];
  if (u + v <= 1) return ha + (hc - ha) * u + (hb - ha) * v;
  return hd + (hb - hd) * (1 - u) + (hc - hd) * (1 - v);
}
const refSample = (x, z) => sampleGrid({ x0: hx0, z0: hz0, dx: hdx, dz: hdz, nx: hnx, nz: hnz }, refAbs, x, z);
const rawSample = (x, z) => sampleGrid({ x0: hx0, z0: hz0, dx: hdx, dz: hdz, nx: hnx, nz: hnz }, rawAbs, x, z);

// 当前游戏地形（支持 terrainHi 叠加，统计与运行时同口径）
function decodeField(t) {
  if (!t) return null;
  const n = t.nx * t.nz, q = new Int16Array(n), b = Buffer.from(t.hb, 'base64');
  for (let i = 0; i < n; i++) q[i] = b.readInt16LE(i * 2);
  const h = new Float32Array(n); for (let i = 0; i < n; i++) h[i] = q[i] / 10;
  return { x0: t.x0, z0: t.z0, dx: t.dx, dz: t.dz, nx: t.nx, nz: t.nz, h };
}
const baseField = decodeField(D.terrain);
const hiField = decodeField(D.terrainHi);
const curSample = (x, z) => {
  if (hiField && x >= hiField.x0 && x <= hiField.x0 + (hiField.nx - 1) * hiField.dx && z >= hiField.z0 && z <= hiField.z0 + (hiField.nz - 1) * hiField.dz) return sampleGrid(hiField, hiField.h, x, z);
  return sampleGrid(baseField, baseField.h, x, z);
};

// 几何 helpers
const inPoly = (x, z, flat) => { let ins = false; for (let i = 0, j = flat.length - 2; i < flat.length; j = i, i += 2) { const xi = flat[i], zi = flat[i + 1], xj = flat[j], zj = flat[j + 1]; if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) ins = !ins; } return ins; };
const hullArea = (p) => { let a = 0; for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) a += p[j] * p[i + 1] - p[i] * p[j + 1]; return Math.abs(a) / 2; };
const waterPolys = (D.water || []).map((w) => { let a = 1e9, b = -1e9, c = 1e9, d = -1e9; for (let i = 0; i < w.p.length; i += 2) { a = Math.min(a, w.p[i]); b = Math.max(b, w.p[i]); c = Math.min(c, w.p[i + 1]); d = Math.max(d, w.p[i + 1]); } return { p: w.p, a, b, c, d, area: hullArea(w.p) }; });
const inAnyWater = (x, z) => { for (const w of waterPolys) { if (x < w.a || x > w.b || z < w.c || z > w.d) continue; if (inPoly(x, z, w.p)) return true; } return false; };
const pct = (arr, p) => { if (!arr.length) return 0; const s = [...arr].sort((a, b) => a - b); return +s[Math.floor((s.length - 1) * p)].toFixed(2); };
const mean = (arr) => arr.reduce((s, v) => s + v, 0) / Math.max(1, arr.length);
const std = (arr) => { const m = mean(arr); return Math.sqrt(arr.reduce((s, v) => s + (v - m) ** 2, 0) / Math.max(1, arr.length)); };
const corr = (a, b) => { const ma = mean(a), mb = mean(b); let sa = 0, sb = 0, sab = 0; for (let i = 0; i < a.length; i++) { const da = a[i] - ma, db = b[i] - mb; sa += da * da; sb += db * db; sab += da * db; } return sab / Math.sqrt(sa * sb); };
const rmseRel = (a, b) => { const ma = mean(a), mb = mean(b); return Math.sqrt(a.reduce((s, v, i) => s + (v - ma - (b[i] - mb)) ** 2, 0) / a.length); };

// 10 m 高密网格节点在 R 圆内的样本集（参考网格节点）
const circle = [];
for (let j = 0; j < hnz; j++) for (let i = 0; i < hnx; i++) {
  const x = hx0 + i * hdx, z = hz0 + j * hdz;
  if (Math.hypot(x - MODEL_DISTRICT.cx, z - MODEL_DISTRICT.cz) <= MODEL_DISTRICT.r) circle.push({ i, j, x, z });
}
const landNodes = circle.filter((n) => !inAnyWater(n.x, n.z));
const gridAt = (h, i, j) => h[j * hnx + i];
function slopeStats(h) {
  const out = [];
  for (const n of landNodes) {
    if (n.i < 1 || n.i >= hnx - 1 || n.j < 1 || n.j >= hnz - 1) continue;
    const dHx = (gridAt(h, n.i + 1, n.j) - gridAt(h, n.i - 1, n.j)) / (2 * hdx);
    const dHz = (gridAt(h, n.i, n.j + 1) - gridAt(h, n.i, n.j - 1)) / (2 * hdz);
    out.push(Math.hypot(dHx, dHz));
  }
  return out;
}
const slopeOfRef = slopeStats(refAbs);
const refRelVal = (x, z) => Math.max(0, refSample(x, z) - Y0);
const refRelAtCircles = circle.map((n) => refRelVal(n.x, n.z));
const rawAbsCircles = circle.map((n) => rawSample(n.x, n.z));
const curAtCircles = circle.map((n) => curSample(n.x, n.z));
const landRefRel = landNodes.map((n) => refRelVal(n.x, n.z));
const landCur = landNodes.map((n) => curSample(n.x, n.z));

// 关键地标 / 山脊 / 最低点
const lmPoints = [
  ['caideng', '彩灯公园', -3772, 451], ['cldmuseum', '中国彩灯博物馆', -3759, 623],
  ['zilaostreet', '自流井老街', -3560, 800], ['salt', '盐业历史博物馆', -3559, 911],
  ['wangyemiao', '王爷庙', -3625, 1198], ['center', '街区中心', MODEL_DISTRICT.cx, MODEL_DISTRICT.cz],
];
const landmarks = lmPoints.map(([id, name, x, z]) => ({ id, name, x, z, refAbs: +refSample(x, z).toFixed(2), refRel: +refRelVal(x, z).toFixed(2), cur: +curSample(x, z).toFixed(2) }));
let northHill = { abs: -1e9, rel: 0, x: 0, z: 0 }, lowest = { abs: 1e9, rel: 0, x: 0, z: 0 };
for (const n of circle) {
  const h = refSample(n.x, n.z);
  if (h > northHill.abs) northHill = { abs: +h.toFixed(2), rel: +(h - Y0).toFixed(2), x: +n.x.toFixed(0), z: +n.z.toFixed(0) };
  if (h < lowest.abs) lowest = { abs: +h.toFixed(2), rel: +(h - Y0).toFixed(2), x: +n.x.toFixed(0), z: +n.z.toFixed(0) };
}

// 水面与河道基准
const waterPts = [], riverWaterPts = [], lakeWaterPts = [];
for (const w of waterPolys) {
  const kind = w.area >= 80000 ? riverWaterPts : lakeWaterPts;
  for (let z = w.c + 4; z < w.d; z += 8) for (let x = w.a + 4; x < w.b; x += 8) {
    if (!inPoly(x, z, w.p)) continue;
    if (Math.hypot(x - MODEL_DISTRICT.cx, z - MODEL_DISTRICT.cz) <= MODEL_DISTRICT.r) { const v = refSample(x, z); waterPts.push(v); kind.push(v); }
  }
}
const riverLinePts = [];
for (const w of D.waters || []) {
  for (let i = 0; i + 1 < w.p.length; i += 2) {
    const x = w.p[i], z = w.p[i + 1];
    if (Math.hypot(x - MODEL_DISTRICT.cx, z - MODEL_DISTRICT.cz) <= MODEL_DISTRICT.r) riverLinePts.push(refSample(x, z));
    if (i + 3 < w.p.length) {
      const x2 = w.p[i + 2], z2 = w.p[i + 3], L = Math.hypot(x2 - x, z2 - z), n = Math.max(1, Math.ceil(L / 25));
      for (let k = 1; k < n; k++) { const xx = x + (x2 - x) * k / n, zz = z + (z2 - z) * k / n; if (Math.hypot(xx - MODEL_DISTRICT.cx, zz - MODEL_DISTRICT.cz) <= MODEL_DISTRICT.r) riverLinePts.push(refSample(xx, zz)); }
    }
  }
}

// 建筑分布（街区内按质心，保持原有 523 栋口径）
const bStats = { n: 0, areaM2: 0, hList: [], z15List: [], refRelList: [], curElev: [], slopeRef: [], slopeCur: [], buckets: {}, hsrc: {}, diffs: [] };
const BIN_DEFS = [['-15..0', -15, 0], ['0..5', 0, 5], ['5..15', 5, 15], ['15..25', 15, 25], ['25..35', 25, 35], ['35..45', 35, 45], ['45..80', 45, 80]];
for (const b of D.buildings || []) {
  let sx = 0, sz = 0; const n = b.p.length / 2; for (let i = 0; i < b.p.length; i += 2) { sx += b.p[i]; sz += b.p[i + 1]; }
  const cx = sx / n, cz = sz / n; if (Math.hypot(cx - MODEL_DISTRICT.cx, cz - MODEL_DISTRICT.cz) > MODEL_DISTRICT.r) continue;
  bStats.n++; bStats.areaM2 += hullArea(b.p); bStats.hList.push(b.h || 0); bStats.z15List.push(rawSample(cx, cz));
  const rr = refRelVal(cx, cz), cc = curSample(cx, cz); bStats.refRelList.push(rr); bStats.curElev.push(cc); bStats.diffs.push(cc - (refSample(cx, cz) - Y0));
  const grad = (fn, x, z) => Math.hypot((fn(x + 10, z) - fn(x - 10, z)) / 20, (fn(x, z + 10) - fn(x, z - 10)) / 20);
  bStats.slopeRef.push(grad(refSample, cx, cz)); bStats.slopeCur.push(grad(curSample, cx, cz));
  for (const [name, lo, hi] of BIN_DEFS) if (rr >= lo && rr < hi) bStats.buckets[name] = (bStats.buckets[name] || 0) + 1;
  const hs = b.hsrc || 'none'; bStats.hsrc[hs] = (bStats.hsrc[hs] || 0) + 1;
}

// 纵剖面 / 横剖面（对角网格采样，全部脚本直出）
const profileDefs = [
  ['彩灯公园→王爷庙', -3772, 451, -3625, 1198],
  ['彩灯公园→盐业历史博物馆', -3772, 451, -3559, 911],
  ['盐业历史博物馆→自流井老街', -3559, 911, -3560, 800],
  ['西→东穿中心', -4170, 830, -3130, 830],
  ['北→南穿中心', -3650, 310, -3650, 1350],
];
const profiles = profileDefs.map(([name, x1, z1, x2, z2]) => {
  const p = [];
  for (let k = 0; k <= 10; k++) { const t = k / 10, x = x1 + (x2 - x1) * t, z = z1 + (z2 - z1) * t; p.push({ t, x: +x.toFixed(1), z: +z.toFixed(1), refAbs: +refSample(x, z).toFixed(2), cur: +curSample(x, z).toFixed(2) }); }
  return { name, x1, z1, x2, z2, points: p };
});

// 真实参考网格原始/规整统计
const rawCircleAbs = circle.map((n) => rawSample(n.x, n.z));
const refAbsCircle = circle.map((n) => refSample(n.x, n.z));
const refRelAllPositive = refAbsCircle.map((v) => Math.max(0, v - Y0));
const curAll = circle.map((n) => curSample(n.x, n.z));
const stats = {
  district: { ...MODEL_DISTRICT, areaKm2: +(Math.PI * MODEL_DISTRICT.r ** 2 / 1e6).toFixed(3) },
  y0: Y0, corridorM: CORRIDOR_M, hiBlendM: BLEND_HI_M, marginM: MARGIN_M,
  window: { x0: +hx0.toFixed(2), z0: +hz0.toFixed(2), dx: +hdx.toFixed(4), dz: +hdz.toFixed(4), nx: hnx, nz: hnz, baseCell: [ci0, ci1, cj0, cj1] },
  sampleN: circle.length, landN: landNodes.length,
  rawZ15: { min: pct(rawCircleAbs, 0), p50: pct(rawCircleAbs, .5), p90: pct(rawCircleAbs, .9), max: pct(rawCircleAbs, 1), relief: +(pct(rawCircleAbs, 1) - pct(rawCircleAbs, 0)).toFixed(2), mean: +mean(rawCircleAbs).toFixed(2), std: +std(rawCircleAbs).toFixed(2), p10: pct(rawCircleAbs, .1) },
  refGrid: { min: pct(refAbsCircle, 0), p50: pct(refAbsCircle, .5), p90: pct(refAbsCircle, .9), max: pct(refAbsCircle, 1), relief: +(pct(refAbsCircle, 1) - pct(refAbsCircle, 0)).toFixed(2), mean: +mean(refAbsCircle).toFixed(2), std: +std(refAbsCircle).toFixed(2), p10: pct(refAbsCircle, .1) },
  refRelY0: { min: +Math.min(...refRelAllPositive).toFixed(2), p50: pct(refRelAllPositive, .5), p90: pct(refRelAllPositive, .9), max: pct(refRelAllPositive, 1), std: +std(refRelAllPositive).toFixed(2) },
  slopePctRef: { p10: +(pct(slopeOfRef, .1) * 100).toFixed(1), p50: +(pct(slopeOfRef, .5) * 100).toFixed(1), p90: +(pct(slopeOfRef, .9) * 100).toFixed(1), max: +(Math.max(...slopeOfRef) * 100).toFixed(1), lt5: +(slopeOfRef.filter((v) => v < .05).length / slopeOfRef.length * 100).toFixed(1), ge10: +(slopeOfRef.filter((v) => v >= .1).length / slopeOfRef.length * 100).toFixed(1), ge15: +(slopeOfRef.filter((v) => v >= .15).length / slopeOfRef.length * 100).toFixed(1), ge20: +(slopeOfRef.filter((v) => v >= .2).length / slopeOfRef.length * 100).toFixed(1), n: slopeOfRef.length },
  slopePctCur: null,
  current: { min: pct(curAll, 0), max: pct(curAll, 1), relief: +(pct(curAll, 1) - pct(curAll, 0)).toFixed(2), std: +std(curAll).toFixed(2), corrWithRefRel: +corr(landCur, landRefRel).toFixed(3) },
  water: { nodesN: waterPts.length, riverN: riverWaterPts.length, riverRefMin: riverWaterPts.length ? pct(riverWaterPts, 0) : null, riverRefP50: riverWaterPts.length ? pct(riverWaterPts, .5) : null, riverRefMean: riverWaterPts.length ? +mean(riverWaterPts).toFixed(2) : null, riverRefMax: riverWaterPts.length ? pct(riverWaterPts, 1) : null, lakeN: lakeWaterPts.length, lakeRefMin: lakeWaterPts.length ? pct(lakeWaterPts, 0) : null, lakeRefP50: lakeWaterPts.length ? pct(lakeWaterPts, .5) : null, lakeRefMean: lakeWaterPts.length ? +mean(lakeWaterPts).toFixed(2) : null, centerlineN: riverLinePts.length, centerlineMin: riverLinePts.length ? pct(riverLinePts, 0) : null, centerlineMean: riverLinePts.length ? +mean(riverLinePts).toFixed(2) : null, centerlineMax: riverLinePts.length ? pct(riverLinePts, 1) : null },
  northHill, lowest, landmarks,
  buildings: { n: bStats.n, footprintKm2: +(bStats.areaM2 / 1e6).toFixed(4), coveragePct: +(bStats.areaM2 / (Math.PI * MODEL_DISTRICT.r ** 2) * 100).toFixed(2), meanH: +mean(bStats.hList).toFixed(2), hP10: pct(bStats.hList, .1), hP50: pct(bStats.hList, .5), hP90: pct(bStats.hList, .9), hMax: pct(bStats.hList, 1), ge30: bStats.hList.filter((h) => h >= 30).length, ge50: bStats.hList.filter((h) => h >= 50).length, hsrc: bStats.hsrc, binsRefRel: bStats.buckets, slopeRefGe10: bStats.slopeRef.filter((v) => v >= .1).length, slopeRefGe20: bStats.slopeRef.filter((v) => v >= .2).length, slopeRefP50: +(pct(bStats.slopeRef, .5) * 100).toFixed(2), slopeRefP90: +(pct(bStats.slopeRef, .9) * 100).toFixed(2), slopeCurGe10: bStats.slopeCur.filter((v) => v >= .1).length, slopeCurLt5: bStats.slopeCur.filter((v) => v < .05).length, refElevP50: +pct(bStats.refRelList, .5).toFixed(2), curElevP50: null },
  profiles,
};
// 补充：当前地形坡度 & 建筑高差中位
{
  const curSl = [];
  for (const n of landNodes) {
    const dHx = (curSample(n.x + 10, n.z) - curSample(n.x - 10, n.z)) / 20, dHz = (curSample(n.x, n.z + 10) - curSample(n.x, n.z - 10)) / 20;
    curSl.push(Math.hypot(dHx, dHz));
  }
  stats.slopePctCur = { p50: +(pct(curSl, .5) * 100).toFixed(1), p90: +(pct(curSl, .9) * 100).toFixed(1), lt5: +(curSl.filter((v) => v < .05).length / curSl.length * 100).toFixed(1), ge10: +(curSl.filter((v) => v >= .1).length / curSl.length * 100).toFixed(1), ge15: +(curSl.filter((v) => v >= .15).length / curSl.length * 100).toFixed(1), n: curSl.length };
  stats.buildings.curElevP50 = +pct(bStats.curElev, .5).toFixed(2);
  stats.buildings.curDiffP50 = +pct(bStats.diffs, .5).toFixed(2);
  stats.buildings.binsRefRel = Object.fromEntries(BIN_DEFS.map(([n]) => [n, bStats.buckets[n] || 0]));
  stats.buildings.slopeCurP50 = +(pct(bStats.slopeCur, .5) * 100).toFixed(2);
  stats.buildings.slopeCurP90 = +(pct(bStats.slopeCur, .9) * 100).toFixed(2);
}

// ---------- 6) 输出参考网格（Int16 0.1 m 绝对高程，小端 base64） ----------
const q = new Int16Array(HN);
for (let i = 0; i < HN; i++) q[i] = Math.round(refAbs[i] * 10);
const out = {
  schema: 'zg-district-dem-ref@1',
  generated: new Date().toISOString(),
  source: { name: 'AWS Open Data Terrain Tiles (Mapzen Terrarium)', zoom: ZOOM, pixelM: +(40075016.686 * Math.cos(LAT0 * Math.PI / 180) / (256 * 2 ** ZOOM)).toFixed(2), nativeApproxM: 30, note: '原始 SRTM 等约 30 m 级；z15 像素约 4.16 m；本网格 10 m 为插值采样分辨率（不是 10 m 实测精度）' },
  district: MODEL_DISTRICT, y0: Y0, corridorM: CORRIDOR_M, hiBlendM: BLEND_HI_M,
  window: { x0: +hx0.toFixed(3), z0: +hz0.toFixed(3), dx: +hdx.toFixed(5), dz: +hdz.toFixed(5), nx: hnx, nz: hnz, baseCell: [ci0, ci1, cj0, cj1] },
  regularization: '每节点取 z15 3x3 像素均值 → 3x3 二项权重(1-2-1×1-2-1)平滑；高度为 WGS84 绝对高程(m)，建模前统一减 Y0=288 m',
  tiles: tileMeta,
  stats,
  grid: { hb: Buffer.from(q.buffer).toString('base64') },
};
fs.writeFileSync(OUT, JSON.stringify(out));
console.log('[district-terrain-study] wrote', OUT, (fs.statSync(OUT).size / 1024).toFixed(1) + ' KB');
console.log(JSON.stringify({ window: out.window, rawZ15: stats.rawZ15, refGrid: stats.refGrid, refRelY0: stats.refRelY0, slopePctRef: stats.slopePctRef, water: stats.water, northHill, lowest, landmarks, buildings: stats.buildings }, null, 2));

// ---------- 7) 可选：直出配图（四面板，全部数据由本脚本计算） ----------
if (WANT_FIGURE) {
  const puppeteer = (await import('puppeteer-core')).default;
  const B = { x0: hx0, x1: hx1, z0: hz0, z1: hz1 }, CX = MODEL_DISTRICT.cx, CZ = MODEL_DISTRICT.cz, R = MODEL_DISTRICT.r;
  const hit = (p) => p.some((v, i) => i % 2 === 0 && v >= B.x0 - 80 && v <= B.x1 + 80 && p[i + 1] >= B.z0 - 80 && p[i + 1] <= B.z1 + 80);
  const pick = (arr) => (arr || []).filter((o) => o.p && hit(o.p));
  const gridOut = [];
  for (const n of circle) gridOut.push({ i: n.i, j: n.j, x: +n.x.toFixed(2), z: +n.z.toFixed(2), ref: +refSample(n.x, n.z).toFixed(2), cur: +curSample(n.x, n.z).toFixed(2) });
  const data = {
    roads: pick(D.roads).map((r) => ({ p: r.p, c: r.c })), waters: pick(D.waters).map((w) => ({ p: w.p, w: w.w })),
    water: pick(D.water).map((w) => ({ p: w.p })), parks: pick(D.parks).map((w) => ({ p: w.p })), greens: pick(D.greens).map((w) => ({ p: w.p })),
    buildings: pick(D.buildings).map((b) => ({ p: b.p })), grid: { cells: gridOut, dx: +hdx.toFixed(4), dz: +hdz.toFixed(4) }, lms: landmarks.filter((l) => l.id !== 'center'),
  };
  const html = `<!doctype html><meta charset="utf-8"><body style="margin:0;background:#0e1418;color:#e8eef3;font-family:'Microsoft YaHei',sans-serif">
<canvas id="c" width="1720" height="1080"></canvas><script>
const D=${JSON.stringify(data)},P=${JSON.stringify(profiles.slice(0, 2))},B=${JSON.stringify(B)},CX=${CX},CZ=${CZ},R=${R},Y0=${Y0};
const cv=document.getElementById('c'),ctx=cv.getContext('2d');ctx.fillStyle='#0e1418';ctx.fillRect(0,0,1720,1080);
ctx.fillStyle='#e9f1f7';ctx.font='bold 27px "Microsoft YaHei"';ctx.fillText('模范街区地形地貌研究 · 真实 DEM 参考网格 vs 当前游戏地形 vs 建筑分布',28,42);
ctx.font='14px "Microsoft YaHei"';ctx.fillStyle='#9fb0be';ctx.fillText('MODEL_DISTRICT 圆心(-3650, 830) R=520m（0.85 km²）· 上方为北 · Y0=288m · 参考网格由 tools/district-terrain-study.mjs 直出 · 2026-12-26',28,66);
const S=520,PW=540,PH=620,Y=92;
function mapXY(x,z,ox,oy){return [ox+(x-B.x0)/(B.x1-B.x0)*S,oy+(z-B.z0)/(B.z1-B.z0)*S];}
function ramp(t){t=Math.max(0,Math.min(1,t));const st=[[26,62,102],[43,136,160],[86,177,122],[222,204,90],[226,119,54],[173,49,40]];const u=t*(st.length-1),i=Math.min(st.length-2,Math.floor(u)),f=u-i;return st[i].map((v,k)=>Math.round(v+(st[i+1][k]-v)*f));}
function drawGrid(ox,oy,key,min,max,mode){
  const gw=document.createElement('canvas'),g=gw.getContext('2d');gw.width=gw.height=520;g.fillStyle='#111920';g.fillRect(0,0,520,520);
  const map=new Map(D.grid.cells.map(r=>[r.i+','+r.j,r]));
  const w=B.x1-B.x0,h=B.z1-B.z0;
  for(const r of D.grid.cells){
    const x=r.x,z=r.z,px=(x-B.x0)/w*520,pz=(z-B.z0)/h*520,sz=10/w*520+1;
    if(mode==='slope'){
      const rE=map.get((r.i+1)+','+r.j),rW=map.get((r.i-1)+','+r.j),rS=map.get(r.i+','+(r.j+1)),rN=map.get(r.i+','+(r.j-1));
      const dx=((rE?rE.ref:r.ref)-(rW?rW.ref:r.ref))/((rE&&rW)?20:10),dz=((rS?rS.ref:r.ref)-(rN?rN.ref:r.ref))/((rS&&rN)?20:10);
      const sl=Math.hypot(dx,dz),c=sl<.05?[42,105,74]:sl<.10?[105,148,80]:sl<.15?[196,171,76]:sl<.20?[215,125,56]:sl<.30?[199,73,48]:[133,40,40];g.fillStyle='rgb('+c.join(',')+')';
    }else{
      const val=r[key],t=(val-min)/(max-min),rE=map.get((r.i+1)+','+r.j),rN=map.get(r.i+','+(r.j-1));
      const vx=((rE?rE.ref:r.ref)-r.ref)/10,vz=((rN?rN.ref:r.ref)-r.ref)/10,shade=Math.max(.62,Math.min(1.12,1+(-vx*0.55-vz*0.35))),c=ramp(t).map(v=>Math.round(Math.min(255,v*shade)));g.fillStyle='rgb('+c.join(',')+')';
    }
    g.fillRect(px,pz,sz,sz);
  }
  ctx.save();ctx.beginPath();const cc=mapXY(CX,CZ,ox,oy);ctx.arc(cc[0],cc[1],R/(B.x1-B.x0)*S,0,7);ctx.clip();ctx.drawImage(gw,ox,oy,S,S);
  const poly=(p,fill,stroke,lw)=>{ctx.beginPath();for(let i=0;i<p.length;i+=2){const [X,Y]=mapXY(p[i],p[i+1],ox,oy);i?ctx.lineTo(X,Y):ctx.moveTo(X,Y);}ctx.closePath();if(fill){ctx.fillStyle=fill;ctx.fill();}if(stroke){ctx.strokeStyle=stroke;ctx.lineWidth=lw||1;ctx.stroke();}};
  const line=(p,color,lw,dash)=>{ctx.beginPath();for(let i=0;i<p.length;i+=2){const [X,Y]=mapXY(p[i],p[i+1],ox,oy);i?ctx.lineTo(X,Y):ctx.moveTo(X,Y);}ctx.strokeStyle=color;ctx.lineWidth=lw;ctx.setLineDash(dash||[]);ctx.stroke();ctx.setLineDash([]);};
  D.parks.forEach(f=>poly(f.p,'rgba(36,96,56,.22)','rgba(88,180,118,.35)',1));D.greens.forEach(f=>poly(f.p,'rgba(36,96,56,.20)','rgba(88,180,118,.3)',.8));
  D.water.forEach(f=>poly(f.p,'rgba(30,109,176,.65)','#65b6ee',1.2));D.waters.forEach(w=>line(w.p,'rgba(52,139,209,.75)',Math.max(2,(w.w||10)/(B.x1-B.x0)*S)));
  D.roads.forEach(r=>line(r.p,r.c===0?'rgba(255,214,102,.95)':'rgba(240,243,245,.72)',r.c===0?1.8:1.05));
  D.buildings.forEach(b=>poly(b.p,'rgba(255,168,76,.92)','rgba(92,45,12,.95)',.8));
  for(const l of D.lms){const [X,Y]=mapXY(l.x,l.z,ox,oy);ctx.beginPath();ctx.arc(X,Y,4.5,0,7);ctx.fillStyle='#fff';ctx.fill();ctx.strokeStyle='#111';ctx.lineWidth=1.2;ctx.stroke();ctx.font='bold 12px "Microsoft YaHei"';ctx.lineWidth=3;ctx.strokeStyle='rgba(0,0,0,.85)';ctx.strokeText(l.name,X+7,Y-6);ctx.fillStyle='#fff';ctx.fillText(l.name,X+7,Y-6);}
  ctx.restore();ctx.beginPath();const cc2=mapXY(CX,CZ,ox,oy);ctx.arc(cc2[0],cc2[1],R/(B.x1-B.x0)*S,0,7);ctx.strokeStyle='#ff4d4f';ctx.lineWidth=2;ctx.stroke();
}
function frame(ox,oy,title,subs){ctx.fillStyle='#121b21';ctx.strokeStyle='#2a3a44';ctx.lineWidth=1;ctx.fillRect(ox-10,oy-74,PW,644);ctx.strokeRect(ox-10,oy-74,PW,644);ctx.fillStyle='#f2f7fb';ctx.font='bold 17px "Microsoft YaHei"';ctx.fillText(title,ox,oy-49);ctx.fillStyle='#9fb0be';ctx.font='12.5px "Microsoft YaHei"';for(let i=0;i<subs.length;i++)ctx.fillText(subs[i],ox,oy-30+i*17);}
const st=${JSON.stringify(stats)};
const ox1=34,ox2=598,ox3=1162,oy=170;
frame(ox1,oy,'A · 真实 DEM 参考网格（z15 像素≈4.16m / 源≈30m，10m 插值）',['参考网格 '+st.refGrid.min+'–'+st.refGrid.max+' m，高差 '+st.refGrid.relief+' m；相对 Y0：'+st.refRelY0.min+'–'+st.refRelY0.max+' m','坡度中位 '+st.slopePctRef.p50+'% / p90 '+st.slopePctRef.p90+'%（10 m 为插值采样间距）']);drawGrid(ox1,oy,'ref',st.refGrid.min,st.refGrid.max);
ctx.fillStyle='#c9d6df';ctx.font='12px "Microsoft YaHei"';ctx.fillText('蓝→红：'+st.refGrid.min+' m（釜溪河岸）→ '+st.refGrid.max+' m（北山）',ox1,oy+S+22);ctx.fillText('统计口径：对角线三角剖分（u+v≤1），3×3 二项平滑参考网格',ox1,oy+S+39);
frame(ox2,oy,'B · 当前游戏地形（运行时采样：terrain + terrainHi）',['高差 '+st.current.relief+' m；北山峰值 '+st.northHill.rel+' m；与参考相关 r='+st.current.corrWithRefRel,'坡度中位 '+st.slopePctCur.p50+'% / p90 '+st.slopePctCur.p90+'% / <5% '+st.slopePctCur.lt5+'%（10 m 高密覆盖层）']);
drawGrid(ox2,oy,'cur',0,Math.max(55,st.current.max));
ctx.fillStyle='#c9d6df';ctx.font='12px "Microsoft YaHei"';ctx.fillText('0 m（河面 Y0=288m）→ '+st.current.max+' m（相对高度）',ox2,oy+S+22);ctx.fillText('街区窗口内 133×130 高密网格；窗口外仍为 55 m 底图',ox2,oy+S+39);
frame(ox3,oy,'C · 真实坡度与建筑分布（R=520m 内 '+st.buildings.n+' 栋）',['真实坡度≥10%：'+st.buildings.slopeRefGe10+'/'+st.buildings.n+' 栋（≥20% '+st.buildings.slopeRefGe20+' 栋）','当前地形建筑点：≥10% '+st.buildings.slopeCurGe10+' 栋、<5% '+st.buildings.slopeCurLt5+' 栋']);
drawGrid(ox3,oy,'ref',st.refGrid.min,st.refGrid.max,'slope');
ctx.fillStyle='#c9d6df';ctx.font='12px "Microsoft YaHei"';ctx.fillText('底色：<5% 绿 / 5–10% 黄绿 / 15–20% 橙 / ≥20% 红 / ≥30% 深红',ox3,oy+S+22);ctx.fillText('橙框=建筑轮廓；坡度按参考 DEM 相对 Y0 计算',ox3,oy+S+39);
const py=790;ctx.fillStyle='#121b21';ctx.fillRect(24,py-46,1672,284);ctx.strokeStyle='#2a3a44';ctx.strokeRect(24,py-46,1672,284);
ctx.fillStyle='#f2f7fb';ctx.font='bold 17px "Microsoft YaHei"';ctx.fillText('D · 典型纵剖面（脚本对角网格采样直出）：彩灯公园山脊→王爷庙 / 盐业历史博物馆',44,py-24);
ctx.fillStyle='#9fb0be';ctx.font='12.5px "Microsoft YaHei"';ctx.fillText('灰蓝=参考网格绝对高程(m)；橙色=当前游戏地形绝对高程(=相对 Y0 高度 + 288 m)，同轴对比；横轴=起终点之间 0→100%',44,py-6);
P.forEach((pr,idx)=>{const x0=64+idx*820,w=740,h=168,y0=py+18;ctx.fillStyle='#0d1419';ctx.fillRect(x0,y0,w,h);ctx.strokeStyle='#2a3a44';ctx.strokeRect(x0,y0,w,h);ctx.strokeStyle='rgba(255,255,255,.08)';ctx.lineWidth=1;for(let k=0;k<=4;k++){const yy=y0+h*k/4;ctx.beginPath();ctx.moveTo(x0,yy);ctx.lineTo(x0+w,yy);ctx.stroke();}
 const rmin=270,rmax=360;const draw=(arr,min,max,color)=>{ctx.beginPath();arr.forEach((v,i)=>{const X=x0+i/(arr.length-1)*w,Y=y0+h-(v-min)/(max-min)*h;i?ctx.lineTo(X,Y):ctx.moveTo(X,Y);});ctx.strokeStyle=color;ctx.lineWidth=2.6;ctx.stroke();arr.forEach((v,i)=>{const X=x0+i/(arr.length-1)*w,Y=y0+h-(v-min)/(max-min)*h;ctx.beginPath();ctx.arc(X,Y,2.8,0,7);ctx.fillStyle=color;ctx.fill();});};
 const real=pr.points.map(p=>p.refAbs),cur=pr.points.map(p=>p.cur),curAbs=cur.map(v=>v+Y0);draw(real,rmin,rmax,'#78c6ff');draw(curAbs,rmin,rmax,'#ffad4d');
 ctx.fillStyle='rgba(13,20,25,.86)';ctx.fillRect(x0+8,y0+8,184,62);
 ctx.fillStyle='#e9f1f7';ctx.font='bold 13px "Microsoft YaHei"';ctx.fillText(pr.name,x0+16,y0+23);ctx.font='11.5px "Microsoft YaHei"';ctx.fillStyle='#78c6ff';ctx.fillText('参考：'+real[0].toFixed(0)+' → '+real[real.length-1].toFixed(0)+' m',x0+16,y0+41);ctx.fillStyle='#ffad4d';ctx.fillText('当前：'+curAbs[0].toFixed(0)+' → '+curAbs[curAbs.length-1].toFixed(0)+' m',x0+16,y0+57);
 ctx.fillStyle='#7f93a2';ctx.fillText('0%',x0,y0+h+15);ctx.fillText('100%',x0+w-28,y0+h+15);
});
</script></body>`;
  const figOut = path.resolve(argVal('--figure-out') || path.join(REPO, '模范街区地形地貌对比_2026-12-26.png'));
  const browser = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: 'new', args: ['--hide-scrollbars', '--force-device-scale-factor=1', '--no-sandbox'] });
  try {
    const page = await browser.newPage(); await page.setViewport({ width: 1720, height: 1080 });
    await page.setContent(html, { waitUntil: 'load' });
    await page.screenshot({ path: figOut });
    console.log('[district-terrain-study] figure saved', figOut);
  } finally { await browser.close(); }
}
