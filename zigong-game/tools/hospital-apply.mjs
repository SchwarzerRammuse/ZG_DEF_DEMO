// R46 实景还原：清除自贡市第一人民医院院区与东南施工场地的旧数据轮廓（单体由 landmark-hospital 建模）
// 用法：node tools/hospital-apply.mjs（幂等；写出 data/game-data.json 后须再跑 node tools/process-terrain.mjs）
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { HOSPITAL_BLOCKS, HOSPITAL_SITE_POLY, HOSPITAL_SITE_EXCLUDE, pointInRing, pointInBlock } from './hospital-model.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dataPath = path.resolve(__dirname, '..', 'data', 'game-data.json');
const d = JSON.parse(fs.readFileSync(dataPath, 'utf8'));
const cen = (b) => { let x = 0, z = 0, n = b.p.length / 2; for (let i = 0; i < b.p.length; i += 2) { x += b.p[i]; z += b.p[i + 1]; } return [x / n, z / n]; };

const removed = [], keptSite = [];
const before = d.buildings.length;
d.buildings = d.buildings.filter((b) => {
  const [x, z] = cen(b);
  if (pointInRing(x, z, HOSPITAL_SITE_POLY)) {
    if (HOSPITAL_SITE_EXCLUDE.has(String(b.r))) { keptSite.push(b.r); return true; }
    removed.push({ r: b.r, x: +x.toFixed(1), z: +z.toFixed(1), h: b.h, src: b.hsrc, why: 'site' });
    return false;
  }
  for (const bl of HOSPITAL_BLOCKS) {
    if (pointInBlock(x, z, bl, 1.0)) {
      removed.push({ r: b.r, x: +x.toFixed(1), z: +z.toFixed(1), h: b.h, src: b.hsrc, why: 'campus:' + bl.id });
      return false;
    }
  }
  return true;
});
if (d.meta && d.meta.counts) d.meta.counts.buildings = d.buildings.length;
fs.writeFileSync(dataPath, JSON.stringify(d));
console.log(`hospital-apply: buildings ${before} -> ${d.buildings.length} (removed ${removed.length}, keptSite ${keptSite.length})`);
for (const r of removed) console.log(`  - ${r.r} @${r.x},${r.z} h${r.h} ${r.src} (${r.why})`);
if (!removed.length) console.log('  （已清理，无新增变更）');
