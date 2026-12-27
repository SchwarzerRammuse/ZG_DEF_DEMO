// R53：自贡市第一人民医院周边「全数据源自动补层」试验（仅补有卫星屋面依据的真实轮廓，无程序填充）。
// 数据源：data/hospital_r53_footprints.json —— 本轮首次从本地 CBMF v2 GDB（Sichuan.gdb，CC BY 4.0）解析建筑多边形+Height，
//   并与 CMAB v2、Overture 的医院周边未覆盖候选合并去重，经卫星裁切人工核验后只保留 7 栋真实建筑。
// 用法：node tools/truth-buildings-r53.mjs [--write]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MODEL_DISTRICT } from './landmarks.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const DATA_PATH = path.join(root, 'data', 'game-data.json');
const CAND_PATH = path.join(root, 'data', 'hospital_r53_footprints.json');
const WRITE = process.argv.includes('--write');
const D = JSON.parse(fs.readFileSync(DATA_PATH, 'utf8'));
const C = JSON.parse(fs.readFileSync(CAND_PATH, 'utf8'));
const { cx, cz, r } = MODEL_DISTRICT;
const RID_BASE = 1700200000;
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
const hsrcOf = (src) => (src === 'cmab' ? 'cmab' : src === 'cbmf' ? 'cbmf' : 'overture');
const confOf = (src) => (src === 'cmab' ? 0.55 : src === 'cbmf' ? 0.62 : 0.30);
const typeOf = (c) => (c.fn === 'Business' ? 2 : c.fn === 'Public service' ? 4 : 0);
const added = [];
for (let i = 0; i < C.buildings.length; i++) {
  const o = C.buildings[i];
  const rid = RID_BASE + i;
  if (existingR.has(rid)) continue;
  const [x, z] = centroid(o.p);
  if (!insideDistrict(x, z)) continue;
  const h = +Math.max(4.5, Math.min(125, o.h)).toFixed(1);
  const rec = { p: o.p.slice(), h, t: typeOf(o), n: '', r: rid, hsrc: hsrcOf(o.src), conf: confOf(o.src) };
  if (WRITE) D.buildings.push(rec);
  added.push({ r: rid, src: o.src, x: +x.toFixed(1), z: +z.toFixed(1), area: Math.round(area(o.p)), h });
  existingR.add(rid);
}
if (WRITE) {
  D.meta.counts.buildings = D.buildings.length;
  fs.writeFileSync(DATA_PATH, JSON.stringify(D));
}
const after = WRITE ? stats(D.buildings) : before;
console.log(JSON.stringify({ write: WRITE, candidateCount: C.buildings.length, addedCount: added.length, added, before, after, totalBuildings: D.buildings.length }, null, 1));
