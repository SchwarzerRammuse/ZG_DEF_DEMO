// Fetch Zigong urban-area OSM data from Overpass (openstreetmap.fr mirror)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dataDir = path.resolve(__dirname, '..', 'data');
fs.mkdirSync(dataDir, { recursive: true });

const BBOX = '29.305,104.745,29.415,104.865'; // south,west,north,east (Zigong core + Da Shanpu)
const ENDPOINTS = [
  'https://overpass.openstreetmap.fr/api/interpreter',
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
  'https://overpass-api.de/api/interpreter',
];

async function fetchOverpass(name, query) {
  const outFile = path.join(dataDir, name);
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
        return;
      } catch (err) {
        console.log(`[${name}] failed on ${ep}: ${err.message}`);
      }
    }
  }
  throw new Error(`[${name}] all endpoints failed`);
}

const featuresQuery = `[out:json][timeout:200];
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

const buildingsQuery = `[out:json][timeout:300];
(
  way["building"](${BBOX});
  relation["building"](${BBOX});
);
out body;
>;
out skel qt;`;

await fetchOverpass('raw_osm_features.json', featuresQuery);
await fetchOverpass('raw_osm_buildings.json', buildingsQuery);
console.log('done');