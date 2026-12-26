// C3-B R41：模范街区「新增基底」候选复核（只读，不改数据）。
// 输入：data/game-data.json（现有建筑）、data/raw_overture_zigong.json（Overture 原始建筑）、
//       refs/C3_L1_模范街区/卫星_EsriWorldImagery_z18_模范街区.png（Esri z18，本地 gitignored）。
// 算法：在 MODEL_DISTRICT 圆内挑 raw Overture 中未落入现有建筑、面积≥16m² 的轮廓；
//       用 R41 修正后的投影（等距圆柱→Web Mercator z18）采样屋顶绿度/亮度；
//       再筛出“可见屋面”短名单（g≤40% 且 luma≥55 且面积≥30m²），按 公园 / 地标保护带 / 开阔街区 标注。
// 用法：node tools/c3b-overture-candidates.mjs [--json <path>]
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { MODEL_DISTRICT, LANDMARKS } from './landmarks.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const repo = path.resolve(root, '..');
const argv = process.argv.slice(2);
const arg = (k, d) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; };
const SAT = path.resolve(arg('--sat', path.join(repo, 'refs/C3_L1_模范街区/卫星_EsriWorldImagery_z18_模范街区.png')));
const JSON_OUT = arg('--json', '');
const D = JSON.parse(fs.readFileSync(path.join(root, 'data/game-data.json'), 'utf8'));
const raw = JSON.parse(fs.readFileSync(path.join(root, 'data/raw_overture_zigong.json'), 'utf8')).buildings;

function readPNG(file) {
  const b = fs.readFileSync(file);
  let pos = 8, W = 0, H = 0, bd = 0, ct = 0, inter = 0; const idat = [];
  while (pos < b.length) {
    const len = b.readUInt32BE(pos), type = b.toString('ascii', pos + 4, pos + 8);
    const data = b.subarray(pos + 8, pos + 8 + len); pos += 12 + len;
    if (type === 'IHDR') { W = data.readUInt32BE(0); H = data.readUInt32BE(4); bd = data[8]; ct = data[9]; inter = data[12]; }
    else if (type === 'IDAT') idat.push(data); else if (type === 'IEND') break;
  }
  if (bd !== 8 || inter !== 0 || (ct !== 2 && ct !== 6)) throw new Error(`unsupported PNG bd=${bd} ct=${ct} inter=${inter}`);
  const bpp = ct === 6 ? 4 : 3, stride = W * bpp, rawz = zlib.inflateSync(Buffer.concat(idat));
  const out = Buffer.alloc(H * stride); let prev = Buffer.alloc(stride);
  for (let y = 0; y < H; y++) {
    const ft = rawz[y * (stride + 1)], line = rawz.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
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
const LAT0 = 29.36, LON0 = 104.805, M_PER_LAT = 110540, M_PER_LON = 111320 * Math.cos((LAT0 * Math.PI) / 180);
const TILE_Z = 18, TX0 = 207356, TY0 = 108692;
export function worldToPx(x, z) {
  const lat = LAT0 - z / M_PER_LAT, lon = LON0 + x / M_PER_LON;
  const n = 2 ** TILE_Z;
  const wx = ((lon + 180) / 360) * n * 256 - TX0 * 256;
  const s = Math.sin((lat * Math.PI) / 180);
  const wy = (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * n * 256 - TY0 * 256;
  return [wx, wy];
}
const area = (p) => { let a = 0; for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) a += p[j] * p[i + 1] - p[i] * p[j + 1]; return Math.abs(a) / 2; };
const centroid = (p) => { let sx = 0, sz = 0, n = p.length / 2; for (let i = 0; i < p.length; i += 2) { sx += p[i]; sz += p[i + 1]; } return [sx / n, sz / n]; };
const inPoly = (x, z, p) => { let ins = false; for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) { const xi = p[i], zi = p[i + 1], xj = p[j], zj = p[j + 1]; if (((zi > z) !== (zj > z)) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) ins = !ins; } return ins; };
const png = readPNG(SAT);
function sample(p) {
  const [x, z] = centroid(p); let g = 0, n = 0, luma = 0;
  for (let i = 0; i < p.length; i += 2) {
    const [fx, fy] = worldToPx(p[i], p[i + 1]);
    const px = Math.max(0, Math.min(png.W - 1, Math.round(fx))), py = Math.max(0, Math.min(png.H - 1, Math.round(fy)));
    const k = (py * png.W + px) * png.bpp, r = png.data[k], gg = png.data[k + 1], bb = png.data[k + 2];
    if (gg > r + 10 && gg > bb + 8 && gg > 45) g++;
    luma += 0.299 * r + 0.587 * gg + 0.114 * bb; n++;
  }
  return { g: g / n, luma: luma / n };
}
export function computeOvertureCandidates() {
  const { cx: CX, cz: CZ, r: R } = MODEL_DISTRICT;
  const bcent = D.buildings.map((b) => { const [x, z] = centroid(b.p); let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9; for (let i = 0; i < b.p.length; i += 2) { x0 = Math.min(x0, b.p[i]); x1 = Math.max(x1, b.p[i]); z0 = Math.min(z0, b.p[i + 1]); z1 = Math.max(z1, b.p[i + 1]); } return { x, z, bx0: x0, bx1: x1, bz0: z0, bz1: z1, p: b.p }; });
  const orient = (ax, az, bx, bz, cx, cz) => (bx - ax) * (cz - az) - (bz - az) * (cx - ax);
  const segInt = (a, b, c, d) => { const d1 = orient(a[0], a[1], b[0], b[1], c[0], c[1]), d2 = orient(a[0], a[1], b[0], b[1], d[0], d[1]), d3 = orient(c[0], c[1], d[0], d[1], a[0], a[1]), d4 = orient(c[0], c[1], d[0], d[1], b[0], b[1]); return ((d1 > 1e-9 && d2 < -1e-9) || (d1 < -1e-9 && d2 > 1e-9)) && ((d3 > 1e-9 && d4 < -1e-9) || (d3 < -1e-9 && d4 > 1e-9)); };
  const ring = (p) => { const r = []; for (let i = 0; i < p.length; i += 2) r.push([p[i], p[i + 1]]); return r; };
  const polyOverlap = (aFlat, bFlat) => {
    for (let i = 0; i < aFlat.length; i += 2) if (inPoly(aFlat[i], aFlat[i + 1], bFlat)) return true;
    for (let i = 0; i < bFlat.length; i += 2) if (inPoly(bFlat[i], bFlat[i + 1], aFlat)) return true;
    const ra = ring(aFlat), rb = ring(bFlat);
    for (let i = 0; i < ra.length; i++) for (let j = 0; j < rb.length; j++) if (segInt(ra[i], ra[(i + 1) % ra.length], rb[j], rb[(j + 1) % rb.length])) return true;
    return false;
  };
  const hitsExisting = (p) => {
    let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9; for (let i = 0; i < p.length; i += 2) { x0 = Math.min(x0, p[i]); x1 = Math.max(x1, p[i]); z0 = Math.min(z0, p[i + 1]); z1 = Math.max(z1, p[i + 1]); }
    for (const b of bcent) { if (b.bx1 < x0 || b.bx0 > x1 || b.bz1 < z0 || b.bz0 > z1) continue; if (polyOverlap(p, b.p)) return true; }
    return false;
  };
  const existingR = new Set(D.buildings.map((b) => b.r));
  const out = [];
  for (let i = 0; i < raw.length; i++) {
    if (existingR.has(1700000000 + i)) continue; // R42 修正：同 r 已在库（同形轮廓 polyOverlap 边界点不判交叉会漏）
    const o = raw[i]; const [x, z] = centroid(o.p);
    if (Math.hypot(x - CX, z - CZ) > R) continue;
    const a = area(o.p); if (a < 16) continue;
    if (hitsExisting(o.p)) continue; // 与现有建筑多边形容积重叠
    const s = sample(o.p); if (s.g > 0.40 || s.luma < 55 || a < 30) continue;
    const inPark = (D.parks || []).some((pk) => inPoly(x, z, pk.p));
    let lm = '', best = 1e9;
    for (const l of LANDMARKS) { const dist = Math.hypot(x - l.x, z - l.z); if (dist < l.r && dist < best) { best = dist; lm = `${l.name} ${dist.toFixed(0)}/${l.r}m`; } }
    const [px, py] = worldToPx(x, z);
    out.push({ i, id: o.id, x: +x.toFixed(1), z: +z.toFixed(1), area: +a.toFixed(1), greenPct: Math.round(s.g * 100), luma: +s.luma.toFixed(0), px: +px.toFixed(1), py: +py.toFixed(1), inPark, lm, polyPx: (() => { const pts = []; for (let k = 0; k < o.p.length; k += 2) { const [qx, qy] = worldToPx(o.p[k], o.p[k + 1]); pts.push([+qx.toFixed(1), +qy.toFixed(1)]); } return pts; })() });
  }
  out.sort((a, b) => b.area - a.area);
  return out;
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const out = computeOvertureCandidates();
  console.log(`Overture 新增候选短名单 ${out.length} 栋；开敞街区 ${out.filter((c) => !c.inPark && !c.lm).length} / 地标保护带 ${out.filter((c) => !c.inPark && c.lm).length} / 公园内 ${out.filter((c) => c.inPark).length}`);
  if (JSON_OUT) fs.writeFileSync(path.resolve(JSON_OUT), JSON.stringify(out, null, 1), 'utf8');
}