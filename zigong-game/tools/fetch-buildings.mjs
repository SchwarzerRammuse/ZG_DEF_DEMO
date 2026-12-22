// Fetch buildings for Zigong bbox in tiles with `out geom;` for speed/robustness
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dataDir = path.resolve(__dirname, '..', 'data');
const ENDPOINTS = [
  'https://overpass.openstreetmap.fr/api/interpreter',
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
];

const S = 29.305, W = 104.745, N = 29.415, E = 104.865;
const ROWS = 3, COLS = 3;

async function fetchOnce(ep, query, timeoutMs = 100000) {
  const res = await fetch(ep, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': 'ZigongGameBuilder/1.0' },
    body: 'data=' + encodeURIComponent(query),
    signal: AbortSignal.timeout(timeoutMs),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`HTTP ${res.status}: ${text.slice(0, 100)}`);
  if (!text.trimStart().startsWith('{')) throw new Error('non-JSON: ' + text.slice(0, 120));
  return JSON.parse(text);
}

const allWays = [];
for (let r = 0; r < ROWS; r++) {
  for (let c = 0; c < COLS; c++) {
    const s = S + ((N - S) * r) / ROWS;
    const n = S + ((N - S) * (r + 1)) / ROWS;
    const w = W + ((E - W) * c) / COLS;
    const e = W + ((E - W) * (c + 1)) / COLS;
    const tileFile = path.join(dataDir, `tile_b_${r}_${c}.json`);
    if (fs.existsSync(tileFile)) {
      const j = JSON.parse(fs.readFileSync(tileFile, 'utf8'));
      allWays.push(...j.elements);
      console.log(`tile ${r},${c} cached: ${j.elements.length}`);
      continue;
    }
    const bbox = `${s.toFixed(5)},${w.toFixed(5)},${n.toFixed(5)},${e.toFixed(5)}`;
    const q = `[out:json][timeout:80];way["building"](${bbox});out geom;`;
    let ok = false;
    for (const ep of ENDPOINTS) {
      for (let attempt = 1; attempt <= 3 && !ok; attempt++) {
        const t0 = Date.now();
        try {
          const j = await fetchOnce(ep, q);
          fs.writeFileSync(tileFile, JSON.stringify(j));
          allWays.push(...j.elements);
          console.log(`tile ${r},${c} OK ${j.elements.length} ways, ${((Date.now() - t0) / 1000).toFixed(1)}s (${ep.split('/')[2]})`);
          ok = true;
        } catch (err) {
          console.log(`tile ${r},${c} fail ${ep.split('/')[2]} #${attempt}: ${err.message}`);
          await new Promise((res) => setTimeout(res, 2000));
        }
      }
      if (ok) break;
    }
    if (!ok) { console.log(`tile ${r},${c} FAILED, continuing`); }
  }
}
// dedupe by id
const seen = new Set();
const dedup = allWays.filter((w) => (seen.has(w.id) ? false : (seen.add(w.id), true)));
fs.writeFileSync(path.join(dataDir, 'raw_osm_buildings.json'), JSON.stringify({ elements: dedup }));
console.log('total buildings ways:', dedup.length);