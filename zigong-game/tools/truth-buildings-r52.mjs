// R52：采用《守护软件园》式「多源真实足迹自动补层」思路（不生成任何程序填充楼）。
// 数据源：data/cmab_r52_footprints.json —— 从 CMAB v2 四川包（data/sichuan.zip，CC BY 4.0）逐栋解析出的
//   building 多边形 + Height/Function，经筛选：MODEL_DISTRICT R760 内、面积≥40 m²、卫星屋面绿度≤25%/亮度≥55、
//   不在公园/林地/精细水面/医院院区/施工场地、距道路中线≥9 m、与现有 game-data 及 raw Overture 无重叠。
// 补入 66 栋真实轮廓（r=1700100000+i，Overture 段允许 hsrc=cmab；高度取 CMAB Height，conf 0.55）。
// 用法：node tools/truth-buildings-r52.mjs [--write]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MODEL_DISTRICT } from './landmarks.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const DATA_PATH = path.join(root, 'data', 'game-data.json');
const CAND_PATH = path.join(root, 'data', 'cmab_r52_footprints.json');
const WRITE = process.argv.includes('--write');
const D = JSON.parse(fs.readFileSync(DATA_PATH, 'utf8'));
const C = JSON.parse(fs.readFileSync(CAND_PATH, 'utf8'));
const { cx, cz, r } = MODEL_DISTRICT;
const RID_BASE = 1700100000;
const centroid = (p) => { let sx = 0, sz = 0; const n = p.length / 2; for (let i = 0; i < p.length; i += 2) { sx += p[i]; sz += p[i + 1]; } return [sx / n, sz / n]; };
const area = (p) => { let a = 0; for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) a += p[j] * p[i + 1] - p[i] * p[j + 1]; return Math.abs(a) / 2; };
const insideDistrict = (x, z) => Math.hypot(x - cx, z - cz) <= r;
const stats = (arr) => {
  let n = 0, ar = 0, hs = 0, tall = 0;
  for (const b of arr) { const [x, z] = centroid(b.p); if (!insideDistrict(x, z)) continue; n++; ar += area(b.p); hs += b.h; if (b.h >= 30) tall++; }
  return { n, areaKm2: +(ar / 1e6).toFixed(4), coveragePct: +(ar / (Math.PI * r * r) * 100).toFixed(2), avgH: +(hs / n).toFixed(2), tall30: tall };
};
const before = stats(D.buildings);
const existingR = new Set(D.buildings.map((b) => b.r));
const typeOf = (fn) => (fn === 'Business' ? 2 : fn === 'Public service' ? 4 : 0);
const added = [];
for (let i = 0; i < C.buildings.length; i++) {
  const o = C.buildings[i];
  const rid = RID_BASE + i;
  if (existingR.has(rid)) continue;
  const [x, z] = centroid(o.p);
  if (!insideDistrict(x, z)) continue;
  const h = +Math.max(4.5, Math.min(125, o.h)).toFixed(1);
  const rec = { p: o.p.slice(), h, t: typeOf(o.fn), n: '', r: rid, hsrc: 'cmab', conf: 0.55 };
  if (WRITE) D.buildings.push(rec);
  added.push({ r: rid, x: +x.toFixed(1), z: +z.toFixed(1), area: Math.round(area(o.p)), h, fn: o.fn });
  existingR.add(rid);
}
if (WRITE) {
  D.meta.counts.buildings = D.buildings.length;
  fs.writeFileSync(DATA_PATH, JSON.stringify(D));
}
const after = WRITE ? stats(D.buildings) : before;
console.log(JSON.stringify({ write: WRITE, candidateCount: C.buildings.length, addedCount: added.length, addedAreaKm2: +(added.reduce((s, a) => s + a.area, 0) / 1e6).toFixed(4), before, after, totalBuildings: D.buildings.length }, null, 1));
