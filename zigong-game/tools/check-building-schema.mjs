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
const HSRC_ALLOWED = ['osm', 'overture', 'cmab', 'cbmf', 'cnbh', 'ea', 'default', 'infill', 'streetview'];   // R46：streetview=百度全景/街景逐栋定层；R54：ea=东亚建筑足迹（Zenodo 8174931, CC BY 4.0）

const D = JSON.parse(fs.readFileSync(dataPath, 'utf8'));
const errors = [];
if (!D.meta || !Array.isArray(D.buildings)) errors.push('缺少 meta/buildings 结构');
if (D.meta && D.meta.counts && D.meta.counts.buildings !== D.buildings.length) errors.push(`meta.counts.buildings=${D.meta.counts.buildings} ≠ buildings.length=${D.buildings.length}`);
if (D.meta && !/OpenStreetMap contributors \(ODbL 1\.0\)/.test(D.meta.attribution || '')) errors.push('meta.attribution 缺少 OpenStreetMap contributors (ODbL 1.0)');

let hasOverture = false, hasOsm = false, hasCmab = false, hasCbmf = false, hasEa = false;
const noteSrc = (s) => {
  if (s === 'overture') hasOverture = true;
  if (s === 'osm') hasOsm = true;
  if (s === 'cmab') hasCmab = true;
  if (s === 'cbmf') hasCbmf = true;
  if (s === 'ea') hasEa = true;
};
const bySrc = {}, confMin = {}, confMax = {};
const seenR = new Map();
const OV_MIN = 1700000000, OV_MAX = 1710000000; // Overture 自贡小窗 r=1700000000+rawIndex，避开 2e9 四不压段
const OV_HEIGHT_SRC = ['overture', 'cbmf', 'cmab', 'cnbh']; // 高度合并后 Overture 轮廓的 hsrc 可被实测源替换
let overtureSeg = 0;
let bad = 0;
for (let i = 0; i < (D.buildings || []).length; i++) {
  const b = D.buildings[i];
  const err = (m) => { if (bad < 20) errors.push(`buildings[${i}] r=${b && b.r}: ${m}`); bad++; };
  if (!Array.isArray(b.p) || b.p.length < 6 || b.p.length % 2 !== 0 || b.p.some((v) => !Number.isFinite(v))) err('p 非偶数长度有限坐标数组');
  if (!Number.isFinite(b.h) || b.h < 4.5 || b.h > 125) err(`h=${b.h} 越界 [4.5,125]`);
  if (!Number.isInteger(b.t) || b.t < 0 || b.t > 6) err(`t=${b.t} 非 0..6 整数`);
  if (!Number.isFinite(b.r)) err(`r=${b.r} 非有限数`);
  else {
    if (seenR.has(b.r)) err(`r=${b.r} 重复（与 buildings[${seenR.get(b.r)}]）`); else seenR.set(b.r, i);
    const inOv = b.r >= OV_MIN && b.r < OV_MAX;
    if (inOv) {
      overtureSeg++;
      if (!OV_HEIGHT_SRC.includes(b.hsrc)) err(`r 落在 Overture 段但 hsrc=${b.hsrc}`);
      if (b.hsrc2 !== undefined && !OV_HEIGHT_SRC.includes(b.hsrc2)) err(`r 落在 Overture 段但 hsrc2=${b.hsrc2}`);
    }
    if (b.hsrc === 'overture' && !inOv) err(`hsrc=overture 但 r=${b.r} 不在 Overture 段 [${OV_MIN},${OV_MAX})`);
  }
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

if (overtureSeg > 0) hasOverture = true;
// R27 P2-4：独立分发（单文件/dist）的内嵌 attribution 必须能独立满足 ODbL / CC BY 署名，包含完整第三方来源指针与许可链接
if (D.meta) {
  const attr = String(D.meta.attribution || '');
  const need = [
    ['DATA_LICENSE.md', 'DATA_LICENSE.md 指针'],
    ['https://opendatacommons.org/licenses/odbl/1-0/', 'ODbL 1.0 许可链接'],
    ['https://docs.overturemaps.org/attribution/', 'Overture attribution 链接'],
    ['Esri Community Maps', 'Esri Community Maps 第三方来源'],
    ['Microsoft Global ML Building Footprints', 'Microsoft 建筑足迹来源'],
    ['Google Open Buildings', 'Google Open Buildings 来源'],
    ['USGS 3D Elevation Program', 'USGS 3D Elevation Program 来源'],
    ['BTN 2024 ign.es', 'BTN 2024 ign.es 来源'],
    ['Open Government Licence – Vancouver', 'OGL Vancouver 来源'],
    ['https://creativecommons.org/licenses/by/4.0/', 'CC BY 4.0 许可链接'],
  ];
  const missAttr = need.filter(([s]) => !attr.includes(s)).map(([, n]) => n);
  if (missAttr.length) { bad++; errors.push(`meta.attribution 缺少独立分发完整署名要素：${missAttr.join('、')}`); }
}
if (hasOverture && !/Overture Maps Foundation.*ODbL 1\.0/.test(D.meta.attribution || '')) { bad++; errors.push('meta.attribution 缺少 Overture Maps Foundation ... ODbL 1.0 署名（数据含 Overture 段建筑）'); }
if (hasOsm && !/© OpenStreetMap contributors \(ODbL 1\.0\)/.test(D.meta.attribution || '')) { bad++; errors.push('meta.attribution 缺少 © OpenStreetMap contributors (ODbL 1.0) 署名'); }
if (hasCmab && !/CMAB v2[\s\S]{0,160}?CC BY 4\.0/.test(D.meta.attribution || '')) { bad++; errors.push('meta.attribution 缺少 CMAB v2 ... CC BY 4.0 署名（数据含 hsrc/hsrc2=cmab）'); }
if (hasCbmf && !/CBMF v2[\s\S]{0,160}?CC BY 4\.0/.test(D.meta.attribution || '')) { bad++; errors.push('meta.attribution 缺少 CBMF v2 ... CC BY 4.0 署名（数据含 hsrc/hsrc2=cbmf）'); }
if (hasEa && !/东亚建筑足迹[\s\S]{0,180}?CC BY 4\.0/.test(D.meta.attribution || '')) { bad++; errors.push('meta.attribution 缺少 东亚建筑足迹（Shi et al. 2023, Zenodo 8174931）... CC BY 4.0 署名（数据含 hsrc=ea）'); }
if (bad) {
  console.error(`BUILDING SCHEMA FAIL: ${bad} 处问题`);
  for (const e of errors) console.error('  - ' + e);
  process.exit(1);
}
const parts = Object.keys(bySrc).sort().map((k) => `${k}:${bySrc[k]} (conf ${confMin[k]}–${confMax[k]})`);
console.log(`BUILDING SCHEMA OK: ${D.buildings.length} 栋，hsrc/conf 100%；r 唯一 ${seenR.size}/${D.buildings.length}（Overture 段 ${overtureSeg} 栋）；${parts.join(' / ')}；允许 hsrc=${HSRC_ALLOWED.join(',')}`);