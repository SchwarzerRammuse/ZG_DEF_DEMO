// 彩灯公园林冠色调验收统计（R41 P3-R40-4 口径固化）
// 用法：node tools/caideng-canopy-stats.mjs <截图.png> [...]
// 口径（整张 1280×720 截图，不裁剪）：
//   全绿像素 = G > R+6 且 G > B+6 且 G ≥ 30
//   暗冠子集 = 全绿像素中 G < 115
// 输出均值 R/G/B 与平均亮度 L = 0.299R + 0.587G + 0.114B；验收阈值：全绿像素 G ≤ 95 且 L ≤ 75。
// R42 P3-R41-4 追加：WB 宽口径（G>R+18 & G>B+28 & G>60）作为 01/02b 验收机位的第二阈值（G≤95 & L≤75）。
import fs from 'node:fs';
import zlib from 'node:zlib';
import path from 'node:path';

function readPNG(file) {
  const b = fs.readFileSync(file); let pos = 8, W = 0, H = 0, ct = 0; const idat = [];
  while (pos < b.length) {
    const len = b.readUInt32BE(pos), type = b.toString('ascii', pos + 4, pos + 8);
    const data = b.subarray(pos + 8, pos + 8 + len); pos += 12 + len;
    if (type === 'IHDR') { W = data.readUInt32BE(0); H = data.readUInt32BE(4); ct = data[9]; }
    else if (type === 'IDAT') idat.push(data); else if (type === 'IEND') break;
  }
  const bpp = ct === 6 ? 4 : ct === 2 ? 3 : ct === 0 ? 1 : 4; const stride = W * bpp;
  const raw = zlib.inflateSync(Buffer.concat(idat)); const out = Buffer.alloc(H * stride); let prev = Buffer.alloc(stride);
  for (let y = 0; y < H; y++) {
    const ft = raw[y * (stride + 1)], line = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    const cur = out.subarray(y * stride, (y + 1) * stride);
    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? cur[x - bpp] : 0, bb = prev[x], c = x >= bpp ? prev[x - bpp] : 0; let v = line[x];
      if (ft === 1) v += a; else if (ft === 2) v += bb; else if (ft === 3) v += (a + bb) >> 1;
      else if (ft === 4) { const p = a + bb - c, pa = Math.abs(p - a), pb = Math.abs(p - bb), pc = Math.abs(p - c); v += (pa <= pb && pa <= pc) ? a : (pb <= pc ? bb : c); }
      cur[x] = v & 255;
    }
    prev = cur;
  }
  return { W, H, bpp, data: out };
}

const files = process.argv.slice(2);
if (!files.length) { console.error('用法: node tools/caideng-canopy-stats.mjs <png> [...]'); process.exit(2); }
let fail = false;
for (const f of files) {
  const im = readPNG(f);
  const acc = { all: { n: 0, R: 0, G: 0, B: 0, L: 0 }, dark: { n: 0, R: 0, G: 0, B: 0, L: 0 }, wide: { n: 0, R: 0, G: 0, B: 0, L: 0 } };
  for (let i = 0; i < im.W * im.H; i++) {
    const o = i * im.bpp, r = im.data[o], g = im.data[o + 1], b = im.data[o + 2];
    if (g > r + 18 && g > b + 28 && g > 60) { const l = 0.299 * r + 0.587 * g + 0.114 * b; const s = acc.wide; s.n++; s.R += r; s.G += g; s.B += b; s.L += l; }
    if (!(g > r + 6 && g > b + 6 && g >= 30)) continue;
    const l = 0.299 * r + 0.587 * g + 0.114 * b;
    for (const key of (g < 115 ? ['all', 'dark'] : ['all'])) { const s = acc[key]; s.n++; s.R += r; s.G += g; s.B += b; s.L += l; }
  }
  const fmt = (s) => ({ n: s.n, R: +(s.R / s.n).toFixed(1), G: +(s.G / s.n).toFixed(1), B: +(s.B / s.n).toFixed(1), L: +(s.L / s.n).toFixed(1) });
  const a = fmt(acc.all), d = fmt(acc.dark), w = fmt(acc.wide);
  // R42 P3-R41-4：验收机位 01_全园俯瞰 / 02b_湖面廊桥_俯视 同时加严 WB 宽口径阈值（G≤95 & L≤75）；
  // 其余机位（如 02 平视，天空/远景占比不同）宽口径只作参考，不作失败条件。
  const strictWide = /^(01_|02b_)/.test(path.basename(f));
  const ok = a.G <= 95 && a.L <= 75 && (!strictWide || (w.G <= 95 && w.L <= 75)); if (!ok) fail = true;
  console.log(`${ok ? 'PASS' : 'FAIL'} ${path.basename(f)} | 全绿像素 n=${a.n} R=${a.R} G=${a.G} B=${a.B} L=${a.L} | 暗冠子集G<115 n=${d.n} R=${d.R} G=${d.G} B=${d.B} L=${d.L} | WB宽口径(G>R+18&G>B+28&G>60) n=${w.n} R=${w.R} G=${w.G} B=${w.B} L=${w.L}${strictWide ? ' (验收机位：两口径阈值均 G≤95 L≤75)' : ' (参考，不参与判失败)'}`);
}
process.exit(fail ? 1 : 0);