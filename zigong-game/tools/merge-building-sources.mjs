// V4.5 A7-2：建筑数据首片 —— 为 game-data.json 的每栋建筑补齐 hsrc / conf 溯源字段（幂等，只补缺失）。
// 当前首片数据源（尚未接入外部 Overture/CMAB/CBMF/CNBH，待用户确认 ODbL 1.0 衍生数据库条款后另批接入）：
//   - hsrc='osm'    ：r 命中 data/raw_osm_buildings.json 的 OSM way id
//       · OSM height tag（有效 2–320 m）→ conf 0.85（build-data 按 way id 做 ±20% 高度抖动）
//       · OSM building:levels（0–90 层）→ conf 0.75
//       · OSM 类型默认高度 B_HEIGHT → conf 0.55（build-data 内同表）
//       · OSM 未知类型回退 13 m → conf 0.45
//   - hsrc='infill' ：非 OSM 建筑（build-data V3.2 贡井/艾叶填充、infill-ziliujing、infill-blocks 等确定性程序生成）→ conf 0.20
// 用法：node tools/merge-building-sources.mjs          # 只读统计，不写盘
//       node tools/merge-building-sources.mjs --write  # 写回 data/game-data.json
// 外部源接入预留：后续按 Overture/CMAB/CBMF/CNBH 的置信度合并（conf 高者覆盖，冲突记 hsrc2/conf2），不得静默覆盖现有 hsrc。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const dataPath = path.join(root, 'data', 'game-data.json');
const rawPath = path.join(root, 'data', 'raw_osm_buildings.json');
const WRITE = process.argv.includes('--write');

// 与 tools/build-data.mjs 保持同口径（仅用于区分“有默认高度” vs “回退 13 m”）
const B_HEIGHT = {
  apartments: 34, residential: 18, dormitory: 18, commercial: 26, office: 36, hotel: 36, hospital: 28,
  school: 15, university: 20, college: 18, industrial: 11, warehouse: 10, retail: 11, supermarket: 10,
  church: 12, temple: 8, train_station: 14, transportation: 12, public: 18, civic: 18, government: 20,
  museum: 16, stadium: 22, garage: 4, garages: 4, garage_boxes: 3, roof: 3, kiosk: 3, hut: 3, shed: 4,
  service: 4, farm_auxiliary: 5, barn: 6, terrace: 10, house: 9, detached: 9, bungalow: 5, conservatory: 6,
  pavilion: 5, construction: 8, yes: 14,
};
const parseNum = (s) => { if (!s) return NaN; const m = String(s).replace(',', '.').match(/-?\d+(\.\d+)?/); return m ? parseFloat(m[0]) : NaN; };

function classifyOsm(tags) {
  const h = parseNum(tags.height);
  if (h > 2 && h < 320) return { hsrc: 'osm', conf: 0.85, why: 'height-tag' };
  const lv = parseNum(tags['building:levels']);
  if (lv > 0 && lv < 90) return { hsrc: 'osm', conf: 0.75, why: 'levels-tag' };
  const b = tags.building || 'yes';
  if (B_HEIGHT[b] !== undefined) return { hsrc: 'osm', conf: 0.55, why: 'type-default' };
  return { hsrc: 'osm', conf: 0.45, why: 'fallback-13m' };
}

const data = JSON.parse(fs.readFileSync(dataPath, 'utf8'));
const raw = JSON.parse(fs.readFileSync(rawPath, 'utf8'));
const rawTags = new Map();
for (const el of raw.elements || []) rawTags.set(el.id, el.tags || {});

let filled = 0, kept = 0;
const bySrc = {}, byWhy = {}, near = [];
for (const b of data.buildings) {
  if (b.hsrc && typeof b.conf === 'number') { kept++; bySrc[b.hsrc] = (bySrc[b.hsrc] || 0) + 1; continue; }
  const tags = rawTags.get(b.r);
  const cls = tags ? classifyOsm(tags) : { hsrc: 'infill', conf: 0.20, why: 'procedural-infill' };
  b.hsrc = cls.hsrc;
  b.conf = cls.conf;
  filled++;
  bySrc[cls.hsrc] = (bySrc[cls.hsrc] || 0) + 1;
  byWhy[cls.why] = (byWhy[cls.why] || 0) + 1;
  near.push({ r: b.r, h: b.h, hsrc: cls.hsrc, conf: cls.conf, why: cls.why });
}

function centroid(p) {
  let sx = 0, sz = 0; const n = p.length / 2;
  for (let i = 0; i < p.length; i += 2) { sx += p[i]; sz += p[i + 1]; }
  return [sx / n, sz / n];
}
// 复用 district-gate 的圆心口径（MODEL_DISTRICT cx=-3650 cz=830 r=520）
const insideDistrict = data.buildings.filter((b) => { const [x, z] = centroid(b.p); return Math.hypot(x + 3650, z - 830) <= 520; });

console.log(`merge-building-sources: ${WRITE ? 'WRITE' : 'DRY-RUN'} total=${data.buildings.length} filled=${filled} kept=${kept}`);
console.log('by hsrc:', bySrc);
console.log('filled by rule:', byWhy);
console.log(`MODEL_DISTRICT 内 ${insideDistrict.length} 栋，hsrc/conf 齐全 ${insideDistrict.filter((b) => b.hsrc && typeof b.conf === 'number').length}`);
console.log('sample:', near.slice(0, 5).map((x) => `${x.r}:${x.hsrc}/${x.conf}(${x.why})`).join(' | '));

if (WRITE) {
  if (filled) fs.writeFileSync(dataPath, JSON.stringify(data));
  console.log(`写入 data/game-data.json（${(fs.statSync(dataPath).size / 1048576).toFixed(2)} MB）`);
}