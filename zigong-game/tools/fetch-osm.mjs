// Fetch Zigong urban-area OSM data from Overpass (openstreetmap.fr mirror)
// 分块抓取（缓存到 data/feat_*.json）后合并为 raw_osm_features.json：
//   东块 104.745–104.865 = 自流井 / 汇东 / 大山铺（首版数据，缓存文件 feat_east.json）
//   西块 104.665–104.745 = 贡井区 / 艾叶古镇（上下两行 feat_west_r0 / r1）
// 用法：node tools/fetch-osm.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dataDir = path.resolve(__dirname, '..', 'data');
fs.mkdirSync(dataDir, { recursive: true });

const S = 29.305, N = 29.415, WEST = 104.665, MID = 104.745, EAST = 104.865; // south,north,west,mid,east
const FEAT_TILES = [
  { name: 'feat_east.json', bbox: `${S},${MID},${N},${EAST}` },
  { name: 'feat_west_r0.json', bbox: `${S},${WEST},${(S + N) / 2},${MID}` },
  { name: 'feat_west_r1.json', bbox: `${(S + N) / 2},${WEST},${N},${MID}` },
];
const ENDPOINTS = [
  'https://overpass.openstreetmap.fr/api/interpreter',
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
  'https://overpass-api.de/api/interpreter',
];

const featuresQuery = (BBOX) => `[out:json][timeout:200];
(
  way["highway"](${BBOX});
  way["railway"](${BBOX});
  way["natural"](${BBOX});
  relation["natural"="water"](${BBOX});
  way["waterway"](${BBOX});
  way["leisure"](${BBOX});
  relation["leisure"](${BBOX});
  way["landuse"](${BBOX});
  way["tourism"](${BBOX});
  node["tourism"](${BBOX});
  node["historic"](${BBOX});
  way["historic"](${BBOX});
  node["amenity"~"^(museum|place_of_worship|hospital|university|college|townhall|theatre|cinema|bus_station|ferry_terminal)$"](${BBOX});
  node["leisure"~"^(park|stadium|sports_centre|pitch)$"](${BBOX});
  node["place"](${BBOX});
  node["office"="government"](${BBOX});
);
out body;
>;
out skel qt;`;

async function fetchOverpass(name, query) {
  const outFile = path.join(dataDir, name);
  if (fs.existsSync(outFile)) {
    const cached = JSON.parse(fs.readFileSync(outFile, 'utf8'));
    if (cached.elements && cached.elements.length) { console.log(`[${name}] cached ${cached.elements.length} elements`); return cached; }
  }
  for (const ep of ENDPOINTS) {
    for (let attempt = 1; attempt <= 2; attempt++) {
      const t0 = Date.now();
      try {
        console.log(`[${name}] trying ${ep} (attempt ${attempt})...`);
        const res = await fetch(ep, {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': 'ZigongGameBuilder/1.0' },
          body: 'data=' + encodeURIComponent(query),
          signal: AbortSignal.timeout(240000),
        });
        const text = await res.text();
        if (!res.ok) throw new Error(`HTTP ${res.status}: ${text.slice(0, 120)}`);
        if (!text.trimStart().startsWith('{')) throw new Error('non-JSON response: ' + text.slice(0, 160));
        const json = JSON.parse(text);
        if (!json.elements) throw new Error('missing elements');
        fs.writeFileSync(outFile, text);
        console.log(`[${name}] OK ${json.elements.length} elements, ${(text.length / 1048576).toFixed(1)} MB, ${((Date.now() - t0) / 1000).toFixed(1)}s`);
        return json;
      } catch (err) {
        console.log(`[${name}] failed on ${ep}: ${err.message}`);
      }
    }
  }
  throw new Error(`[${name}] all endpoints failed`);
}

// ---- features：分块抓取 → 按 type/id 去重合并 ----
const merged = new Map();
for (const t of FEAT_TILES) {
  const j = await fetchOverpass(t.name, featuresQuery(t.bbox));
  for (const el of j.elements) merged.set(el.type + '/' + el.id, el);
}
const out = { elements: Array.from(merged.values()) };
const outText = JSON.stringify(out);
fs.writeFileSync(path.join(dataDir, 'raw_osm_features.json'), outText);
console.log(`raw_osm_features.json merged: ${out.elements.length} elements, ${(outText.length / 1048576).toFixed(1)} MB`);
console.log('(buildings: node tools/fetch-buildings.mjs)');