// 高分辨率真实高程：AWS Terrain Tiles（terrarium 编码，公开 S3，无需密钥）缩放级别 13（约 17 m/像素）
// 输出 data/raw_terrain_hires.json：{ nx, nz, x0, z0, dx, dz, elev:[米] }，10 m 级平滑后 ~110 m 网格
// 用法：node tools/fetch-terrain-hires.mjs
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dataDir = path.resolve(__dirname, '..', 'data');
fs.mkdirSync(dataDir, { recursive: true });

const LAT0 = 29.36, LON0 = 104.805;
const M_PER_LAT = 110540;
const M_PER_LON = 111320 * Math.cos((LAT0 * Math.PI) / 180);
// 覆盖可玩范围（build-data.mjs 的 CLIP：x -13100..7600, z -11100..8200，含贡井区 / 艾叶古镇）并留余量
const X0 = -13600, X1 = 8200, Z0 = -11400, Z1 = 8400;
const NX = 199, NZ = 177;   // 约 110 m × 112 m 网格
const DX = (X1 - X0) / (NX - 1), DZ = (Z1 - Z0) / (NZ - 1);
const ZOOM = 13;

const lon2px = (lon) => ((lon + 180) / 360) * 256 * 2 ** ZOOM;
const lat2py = (lat) => { const r = (lat * Math.PI) / 180; return ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * 256 * 2 ** ZOOM; };
const world2lonlat = (x, z) => [LON0 + x / M_PER_LON, LAT0 - z / M_PER_LAT];

// ---------- PNG 解码（8-bit，非隔行，支持 灰度/RGB/调色板/灰度A/RGBA）----------
function decodePNG(buf) {
  let p = 8, width = 0, height = 0, bitDepth = 0, colorType = 0, interlace = 0;
  let plte = null; const idat = [];
  while (p < buf.length) {
    const len = buf.readUInt32BE(p), type = buf.toString('ascii', p + 4, p + 8);
    const data = buf.subarray(p + 8, p + 8 + len);
    if (type === 'IHDR') { width = data.readUInt32BE(0); height = data.readUInt32BE(4); bitDepth = data[8]; colorType = data[9]; interlace = data[12]; }
    else if (type === 'PLTE') plte = data;
    else if (type === 'IDAT') idat.push(data);
    else if (type === 'IEND') break;
    p += 12 + len;
  }
  if (bitDepth !== 8 || interlace !== 0) throw new Error(`unsupported png depth=${bitDepth} interlace=${interlace}`);
  const ch = colorType === 0 ? 1 : colorType === 2 ? 3 : colorType === 3 ? 1 : colorType === 4 ? 2 : 4;
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const stride = width * ch;
  const out = Buffer.alloc(stride * height);
  let q = 0;
  for (let y = 0; y < height; y++) {
    const ft = raw[q++];
    const row = raw.subarray(q, q + stride); q += stride;
    const cur = out.subarray(y * stride, (y + 1) * stride);
    const prev = y > 0 ? out.subarray((y - 1) * stride, y * stride) : null;
    for (let i = 0; i < stride; i++) {
      const a = i >= ch ? cur[i - ch] : 0, b = prev ? prev[i] : 0, c = prev && i >= ch ? prev[i - ch] : 0;
      let v = row[i];
      if (ft === 1) v += a; else if (ft === 2) v += b; else if (ft === 3) v += (a + b) >> 1;
      else if (ft === 4) { const pa = Math.abs(b - c), pb = Math.abs(a - c), pc = Math.abs(a + b - 2 * c); v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
      cur[i] = v & 255;
    }
  }
  const rgb = Buffer.alloc(width * height * 3);
  for (let i = 0, n = width * height; i < n; i++) {
    if (colorType === 2) { rgb[i * 3] = out[i * 3]; rgb[i * 3 + 1] = out[i * 3 + 1]; rgb[i * 3 + 2] = out[i * 3 + 2]; }
    else if (colorType === 3) { const k = out[i] * 3; rgb[i * 3] = plte[k]; rgb[i * 3 + 1] = plte[k + 1]; rgb[i * 3 + 2] = plte[k + 2]; }
    else if (colorType === 0) { rgb[i * 3] = rgb[i * 3 + 1] = rgb[i * 3 + 2] = out[i]; }
    else { rgb[i * 3] = rgb[i * 3 + 1] = rgb[i * 3 + 2] = out[i * ch]; }
  }
  return { width, height, rgb };
}

// ---------- 1) 计算瓦片范围并下载 ----------
const [lonA, latA] = world2lonlat(X0, Z1); // 西南角
const [lonB, latB] = world2lonlat(X1, Z0); // 东北角
const tx0 = Math.floor(lon2px(lonA) / 256), tx1 = Math.floor(lon2px(lonB) / 256);
const ty0 = Math.floor(lat2py(latB) / 256), ty1 = Math.floor(lat2py(latA) / 256);
const tiles = new Map();
console.log(`lon ${lonA.toFixed(4)}..${lonB.toFixed(4)}  lat ${latA.toFixed(4)}..${latB.toFixed(4)}  tiles x ${tx0}..${tx1}, y ${ty0}..${ty1}`);
for (let tx = tx0; tx <= tx1; tx++) for (let ty = ty0; ty <= ty1; ty++) {
  const url = `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${ZOOM}/${tx}/${ty}.png`;
  for (let a = 1; a <= 4; a++) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(30000) });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const png = decodePNG(Buffer.from(await res.arrayBuffer()));
      tiles.set(`${tx},${ty}`, png);
      console.log(`  tile ${tx},${ty} ok ${png.width}x${png.height}`);
      break;
    } catch (e) { console.log(`  tile ${tx},${ty} retry ${a}: ${e.message}`); await new Promise((r) => setTimeout(r, 1500 * a)); }
  }
}
function elevAtPx(px, py) {
  const ix = Math.floor(px), iy = Math.floor(py);
  const tx = Math.floor(ix / 256), ty = Math.floor(iy / 256);
  const t = tiles.get(`${tx},${ty}`);
  if (!t) return null;
  const lx = ix - tx * 256, ly = iy - ty * 256;
  const k = (ly * t.width + lx) * 3;
  return t.rgb[k] * 256 + t.rgb[k + 1] + t.rgb[k + 2] / 256 - 32768;
}

// ---------- 2) 重采样到规则世界网格（最近像素 + 3×3 均值去噪）----------
const elev = new Float32Array(NX * NZ);
let mn = 1e9, mx = -1e9, sum = 0, miss = 0;
for (let iz = 0; iz < NZ; iz++) for (let ix = 0; ix < NX; ix++) {
  const x = X0 + ix * DX, z = Z0 + iz * DZ;
  const [lon, lat] = world2lonlat(x, z);
  const px = lon2px(lon), py = lat2py(lat);
  let s = 0, w = 0;
  for (let oy = -4; oy <= 4; oy += 4) for (let ox = -4; ox <= 4; ox += 4) {
    const e = elevAtPx(px + ox, py + oy);
    if (e !== null && isFinite(e)) { s += e; w++; } else miss++;
  }
  const v = w ? s / w : 0;
  elev[iz * NX + ix] = v;
  if (v < mn) mn = v; if (v > mx) mx = v; sum += v;
}
if (miss) console.log('missing samples:', miss);
if (!(mn > 50 && mx < 2000)) throw new Error('elevation sanity check failed: ' + mn + '..' + mx);
fs.writeFileSync(path.join(dataDir, 'raw_terrain_hires.json'), JSON.stringify({
  nx: NX, nz: NZ, x0: X0, z0: Z0, dx: Math.round(DX * 100) / 100, dz: Math.round(DZ * 100) / 100,
  elev: Array.from(elev, (v) => Math.round(v * 10) / 10),
}));
console.log(`saved raw_terrain_hires.json ${NX}x${NZ} (${(DX).toFixed(1)}m x ${(DZ).toFixed(1)}m)  range ${mn.toFixed(1)} .. ${mx.toFixed(1)} m, mean ${(sum / elev.length).toFixed(1)} m`);