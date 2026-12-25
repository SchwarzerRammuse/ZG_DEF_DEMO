// V4.5 A7-2：建筑溯源 schema 校验（hsrc / conf），挂进 verify:build（npm run check 与 verify:data 均覆盖）。
// 用法：node tools/check-building-schema.mjs [--data <path>]
// 规则：每栋建筑必须带 hsrc（允许值见 HSRC_ALLOWED）与 conf（0–1 有限数）；可选 hsrc2/conf2 成对出现；
//       保留既有字段形状 p/h/t/n/r 与全局计数/meta 归属声明，不改已有结构。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const argv = process.argv.slice(2);
const di = argv.indexOf('--data');
const dataPath = di >= 0 ? path.resolve(process.cwd(), argv[di + 1]) : path.join(root, 'data', 'game-data.json');
const HSRC_ALLOWED = ['osm', 'overture', 'cmab', 'cbmf', 'cnbh', 'default', 'infill'];

const D = JSON.parse(fs.readFileSync(dataPath, 'utf8'));
const errors = [];
if (!D.meta || !Array.isArray(D.buildings)) errors.push('缺少 meta/buildings 结构');
if (D.meta && D.meta.counts && D.meta.counts.buildings !== D.buildings.length) errors.push(`meta.counts.buildings=${D.meta.counts.buildings} ≠ buildings.length=${D.buildings.length}`);
if (D.meta && !/OpenStreetMap contributors \(ODbL 1\.0\)/.test(D.meta.attribution || '')) errors.push('meta.attribution 缺少 OpenStreetMap contributors (ODbL 1.0)');

let hasOverture = false, hasOsm = false, hasCmab = false, hasCbmf = false;
const noteSrc = (s) => {
  if (s === 'overture') hasOverture = true;
  if (s === 'osm') hasOsm = true;
  if (s === 'cmab') hasCmab = true;
  if (s === 'cbmf') hasCbmf = true;
};
const bySrc = {}, confMin = {}, confMax = {};
let bad = 0;
for (let i = 0; i < (D.buildings || []).length; i++) {
  const b = D.buildings[i];
  const err = (m) => { if (bad < 20) errors.push(`buildings[${i}] r=${b && b.r}: ${m}`); bad++; };
  if (!Array.isArray(b.p) || b.p.length < 6 || b.p.length % 2 !== 0 || b.p.some((v) => !Number.isFinite(v))) err('p 非偶数长度有限坐标数组');
  if (!Number.isFinite(b.h) || b.h < 4.5 || b.h > 125) err(`h=${b.h} 越界 [4.5,125]`);
  if (!Number.isInteger(b.t) || b.t < 0 || b.t > 6) err(`t=${b.t} 非 0..6 整数`);
  if (!Number.isFinite(b.r)) err(`r=${b.r} 非有限数`);
  if (typeof b.n !== 'string') err('n 非字符串');
  if (!Object.prototype.hasOwnProperty.call(b, 'hsrc')) err('缺 hsrc');
  else if (!HSRC_ALLOWED.includes(b.hsrc)) err(`hsrc=${b.hsrc} 不在允许集合`);
  if (!Object.prototype.hasOwnProperty.call(b, 'conf')) err('缺 conf');
  else if (!(typeof b.conf === 'number' && Number.isFinite(b.conf) && b.conf >= 0 && b.conf <= 1)) err(`conf=${b.conf} 非 0–1 有限数`);
  if (b.hsrc2 !== undefined || b.conf2 !== undefined) {
    if (!HSRC_ALLOWED.includes(b.hsrc2)) err(`hsrc2=${b.hsrc2} 不在允许集合`);
    if (!(typeof b.conf2 === 'number' && Number.isFinite(b.conf2) && b.conf2 >= 0 && b.conf2 <= 1)) err(`conf2=${b.conf2} 非 0–1 有限数`);
  }
  if (HSRC_ALLOWED.includes(b.hsrc2)) noteSrc(b.hsrc2);
  if (HSRC_ALLOWED.includes(b.hsrc)) {
    noteSrc(b.hsrc);
    bySrc[b.hsrc] = (bySrc[b.hsrc] || 0) + 1;
    confMin[b.hsrc] = confMin[b.hsrc] === undefined ? b.conf : Math.min(confMin[b.hsrc], b.conf);
    confMax[b.hsrc] = confMax[b.hsrc] === undefined ? b.conf : Math.max(confMax[b.hsrc], b.conf);
  }
}

if (hasOverture && !/Overture Maps Foundation.*ODbL 1\.0/.test(D.meta.attribution || '')) { bad++; errors.push('meta.attribution 缺少 Overture Maps Foundation ... ODbL 1.0 署名（数据含 hsrc=overture）'); }
if (hasOsm && !/© OpenStreetMap contributors \(ODbL 1\.0\)/.test(D.meta.attribution || '')) { bad++; errors.push('meta.attribution 缺少 © OpenStreetMap contributors (ODbL 1.0) 署名'); }
if (hasCmab && !/CMAB v2[\s\S]{0,160}?CC BY 4\.0/.test(D.meta.attribution || '')) { bad++; errors.push('meta.attribution 缺少 CMAB v2 ... CC BY 4.0 署名（数据含 hsrc/hsrc2=cmab）'); }
if (hasCbmf && !/CBMF v2[\s\S]{0,160}?CC BY 4\.0/.test(D.meta.attribution || '')) { bad++; errors.push('meta.attribution 缺少 CBMF v2 ... CC BY 4.0 署名（数据含 hsrc/hsrc2=cbmf）'); }
if (bad) {
  console.error(`BUILDING SCHEMA FAIL: ${bad} 处问题`);
  for (const e of errors) console.error('  - ' + e);
  process.exit(1);
}
const parts = Object.keys(bySrc).sort().map((k) => `${k}:${bySrc[k]} (conf ${confMin[k]}–${confMax[k]})`);
console.log(`BUILDING SCHEMA OK: ${D.buildings.length} 栋，hsrc/conf 100%；${parts.join(' / ')}；允许 hsrc=${HSRC_ALLOWED.join(',')}`);