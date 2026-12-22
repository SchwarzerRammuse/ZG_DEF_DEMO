// Build compact game dataset for the Zigong city sandbox from raw Overpass JSON
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dataDir = path.resolve(__dirname, '..', 'data');

const LAT0 = 29.36, LON0 = 104.805;
const M_PER_LAT = 110540;
const M_PER_LON = 111320 * Math.cos((LAT0 * Math.PI) / 180);
const proj = (lat, lon) => [Math.round((lon - LON0) * M_PER_LON), Math.round((LAT0 - lat) * M_PER_LAT)];

// ---- 世界可玩范围裁剪：西到贡井区艾叶古镇（x=-12399），东到彩灯大世界（x=+4108）----
// OSM 跨边界道路会带出数公里以外的几何（曾把 bounds 撑到 ±15 km），统一在这里裁掉，保证地图视野与地形网格紧凑
const CLIP = { minX: -13100, maxX: 7600, minZ: -11100, maxZ: 8200 };
const inClip = (x, z) => x >= CLIP.minX && x <= CLIP.maxX && z >= CLIP.minZ && z <= CLIP.maxZ;
function clipPolyline(flat) {
  // 平铺 [x,z,x,z...] 按矩形做 Liang–Barsky 裁剪，返回若干段（每段平铺数组）
  const out = [];
  let cur = null;
  const n = flat.length / 2;
  for (let i = 0; i + 3 < n * 2; i += 2) {
    const x1 = flat[i], z1 = flat[i + 1], x2 = flat[i + 2], z2 = flat[i + 3];
    const dx = x2 - x1, dz = z2 - z1;
    let t0 = 0, t1 = 1, ok = true;
    for (const [p, q] of [[-dx, x1 - CLIP.minX], [dx, CLIP.maxX - x1], [-dz, z1 - CLIP.minZ], [dz, CLIP.maxZ - z1]]) {
      if (p === 0) { if (q < 0) { ok = false; break; } }
      else { const r = q / p; if (p < 0) { if (r > t1) { ok = false; break; } if (r > t0) t0 = r; } else { if (r < t0) { ok = false; break; } if (r < t1) t1 = r; } }
    }
    if (!ok) { cur = null; continue; }
    const ax = x1 + dx * t0, az = z1 + dz * t0, bx = x1 + dx * t1, bz = z1 + dz * t1;
    if (!cur) { cur = [ax, az]; out.push(cur); }
    else {
      const lx = cur[cur.length - 2], lz = cur[cur.length - 1];
      if (Math.hypot(lx - ax, lz - az) > 0.5) { cur = [ax, az]; out.push(cur); }
    }
    cur.push(bx, bz);
    if (t1 < 1) cur = null;
  }
  return out.filter((r) => {
    let len = 0; for (let i = 2; i < r.length; i += 2) len += Math.hypot(r[i] - r[i - 2], r[i + 1] - r[i - 1]);
    return len >= 3;
  });
}
const polyCenter = (flat) => { let sx = 0, sz = 0; const n = flat.length / 2; for (let i = 0; i < flat.length; i += 2) { sx += flat[i]; sz += flat[i + 1]; } return [sx / n, sz / n]; };

const rawFeat = JSON.parse(fs.readFileSync(path.join(dataDir, 'raw_osm_features.json'), 'utf8'));
const rawBuild = JSON.parse(fs.readFileSync(path.join(dataDir, 'raw_osm_buildings.json'), 'utf8'));

// ---- index feature elements ----
const nodes = new Map(); // id -> [lat, lon]
const featWays = new Map();
const relations = [];
for (const el of rawFeat.elements) {
  if (el.type === 'node' && el.lat !== undefined) nodes.set(el.id, [el.lat, el.lon]);
  else if (el.type === 'way') featWays.set(el.id, el);
  else if (el.type === 'relation') relations.push(el);
}
const wayCoords = (way) => {
  const pts = [];
  for (const nid of way.nodes || []) {
    const nd = nodes.get(nid);
    if (nd) pts.push(nd);
  }
  return pts;
};
const ringFromWays = (ways) => {
  // stitch member ways into closed rings
  const segs = ways.filter((w) => w && w.nodes && w.nodes.length > 1).map((w) => w.nodes.slice());
  const rings = [];
  while (segs.length) {
    let cur = segs.shift();
    let guard = 0;
    while (cur[0] !== cur[cur.length - 1] && guard++ < 200) {
      let joined = false;
      for (let i = 0; i < segs.length; i++) {
        const s = segs[i];
        if (s[0] === cur[cur.length - 1]) { cur = cur.concat(s.slice(1)); segs.splice(i, 1); joined = true; break; }
        if (s[s.length - 1] === cur[cur.length - 1]) { cur = cur.concat(s.slice(0, -1).reverse()); segs.splice(i, 1); joined = true; break; }
      }
      if (!joined) break;
    }
    if (cur.length >= 4 && cur[0] === cur[cur.length - 1]) rings.push(cur);
  }
  return rings.map((r) => r.map((id) => nodes.get(id)).filter(Boolean)).filter((r) => r.length >= 4);
};

// ---- roads ----
const ROAD_W = {
  motorway: 18, trunk: 16, primary: 14, secondary: 11, tertiary: 9,
  motorway_link: 9, trunk_link: 10, primary_link: 8, secondary_link: 7, tertiary_link: 7,
  residential: 7, unclassified: 6, living_street: 5, service: 4, pedestrian: 5,
  footway: 2.2, cycleway: 2.2, path: 1.8, steps: 2.2, track: 3, bus_stop: 2, rest_area: 4, services: 4,
};
const ROAD_CLASS = (hw) => {
  if (['motorway', 'trunk', 'primary', 'motorway_link', 'trunk_link', 'primary_link'].includes(hw)) return 0;
  if (['secondary', 'tertiary', 'secondary_link', 'tertiary_link'].includes(hw)) return 1;
  if (['residential', 'unclassified', 'living_street', 'pedestrian', 'service', 'track', 'bus_stop', 'rest_area', 'services'].includes(hw)) return 2;
  return 3;
};
const roads = [], rails = [];
for (const w of featWays.values()) {
  const t = w.tags || {};
  if (t.highway) {
    const hw = t.highway;
    if (['proposed', 'construction', 'abandoned', 'disused', 'platform', 'raceway', 'corridor'].includes(hw)) continue;
    const raw = wayCoords(w);
    if (raw.length < 2) continue;
    const pts = raw.map(([la, lo]) => proj(la, lo));
    const flatAll = []; for (const p of pts) flatAll.push(p[0], p[1]);
    for (const flat of clipPolyline(flatAll)) {
      let len = 0; for (let i = 2; i < flat.length; i += 2) len += Math.hypot(flat[i] - flat[i - 2], flat[i + 1] - flat[i - 1]);
      if (len < 3) continue;
      const rec = { c: ROAD_CLASS(hw), w: Math.round((ROAD_W[hw] || 5) * 10) / 10, p: flat, n: t.name || '' };
      if (t.bridge && t.bridge !== 'no') rec.b = 1;
      if (t.tunnel && t.tunnel !== 'no') rec.tn = 1;
      roads.push(rec);
    }
  } else if (t.railway === 'rail' || t.railway === 'narrow_gauge' || t.railway === 'light_rail') {
    const raw = wayCoords(w);
    if (raw.length < 2) continue;
    const flatAll = []; for (const [la, lo] of raw) { const p = proj(la, lo); flatAll.push(p[0], p[1]); }
    for (const flat of clipPolyline(flatAll)) {
      const rr = { p: flat, k: t.railway };
      if (t.bridge && t.bridge !== 'no') rr.b = 1;
      rails.push(rr);
    }
  }
}

// ---- water / green polygons ----
const sanitize = (pts) => {
  const out = [];
  for (const p of pts) {
    const q = proj(p[0], p[1]);
    if (!out.length || out[out.length - 1][0] !== q[0] || out[out.length - 1][1] !== q[1]) out.push(q);
  }
  if (out.length > 1 && out[0][0] === out[out.length - 1][0] && out[0][1] === out[out.length - 1][1]) out.pop();
  return out;
};
const flatOf = (pts) => { const f = []; for (const p of pts) f.push(p[0], p[1]); return f; };
const polyArea = (f) => { let a = 0; for (let i = 0; i < f.length; i += 2) { const j = (i + 2) % f.length; a += f[i] * f[j + 1] - f[j] * f[i + 1]; } return Math.abs(a) / 2; };

const water = [], greens = [], waters = [], forests = [], parks = [];
const WATER_KEEP = new Set(['water', 'reservoir', 'pond', 'wetland', 'riverbank']);
for (const w of featWays.values()) {
  const t = w.tags || {};
  if (!w.nodes || w.nodes.length < 4 || w.nodes[0] !== w.nodes[w.nodes.length - 1]) continue;
  const pts = sanitize(wayCoords(w));
  if (pts.length < 4) continue;
  const flat = flatOf(pts);
  const area = polyArea(flat);
  if (area < 80) continue;
  const [pcx, pcz] = polyCenter(flat);
  if (!inClip(pcx, pcz)) continue;
  const geom = { p: flat, a: Math.round(area), n: t.name || '' };
  const isWater = (t.natural && WATER_KEEP.has(t.natural)) || t.waterway === 'riverbank' || t.landuse === 'reservoir' || t.landuse === 'basin';
  if (isWater) { water.push(geom); continue; }
  const isPark = t.leisure === 'park' || t.leisure === 'garden' || t.leisure === 'nature_reserve' || t.landuse === 'recreation_ground' || t.landuse === 'village_green';
  const isPitch = t.leisure === 'pitch' || t.leisure === 'sports_centre' || t.leisure === 'track' || t.leisure === 'stadium';
  const isGrass = t.landuse === 'grass' || t.landuse === 'meadow' || t.landuse === 'farmland' || t.natural === 'grassland' || t.landuse === 'cemetery';
  const isForest = t.landuse === 'forest' || t.natural === 'wood' || t.natural === 'scrub';
  if (isPark) parks.push(geom);
  else if (isPitch) greens.push(geom);
  else if (isGrass) greens.push(geom);
  else if (isForest) forests.push(geom);
}
// relations (multipolygon water / parks)
for (const rel of relations) {
  const t = rel.tags || {};
  const outerWays = (rel.members || []).filter((m) => m.type === 'way' && (m.role === 'outer' || m.role === '')).map((m) => featWays.get(m.ref)).filter(Boolean);
  const rings = ringFromWays(outerWays);
  for (const ring of rings) {
    const pts = sanitize(ring);
    if (pts.length < 4) continue;
    const flat = flatOf(pts);
    const area = polyArea(flat);
    if (area < 200) continue;
    const [pcx, pcz] = polyCenter(flat);
    if (!inClip(pcx, pcz)) continue;
    const geom = { p: flat, a: Math.round(area), n: t.name || '' };
    if (t.natural === 'water' || t.waterway === 'riverbank') water.push(geom);
    else if (t.leisure === 'park' || t.leisure === 'garden') parks.push(geom);
    else if (t.landuse === 'forest' || t.natural === 'wood') forests.push(geom);
    else if (t.landuse === 'grass' || t.landuse === 'meadow') greens.push(geom);
  }
}
// waterway polylines (rivers + streams)
for (const w of featWays.values()) {
  const t = w.tags || {};
  if (!t.waterway || !['river', 'stream', 'canal'].includes(t.waterway)) continue;
  if (t.tunnel === 'culvert' || t.layer === '-1') continue;
  const raw = wayCoords(w);
  if (raw.length < 2) continue;
  const flatAll = []; for (const [la, lo] of raw) { const p = proj(la, lo); flatAll.push(p[0], p[1]); }
  for (const flat of clipPolyline(flatAll)) waters.push({ p: flat, w: t.waterway === 'river' ? 26 : 7, n: t.name || '' });
}

// ---- buildings ----
const B_HEIGHT = {
  apartments: 34, residential: 18, dormitory: 18, commercial: 26, office: 36, hotel: 36, hospital: 28,
  school: 15, university: 20, college: 18, industrial: 11, warehouse: 10, retail: 11, supermarket: 10,
  church: 12, temple: 8, train_station: 14, transportation: 12, public: 18, civic: 18, government: 20,
  museum: 16, stadium: 22, garage: 4, garages: 4, garage_boxes: 3, roof: 3, kiosk: 3, hut: 3, shed: 4,
  service: 4, farm_auxiliary: 5, barn: 6, terrace: 10, house: 9, detached: 9, bungalow: 5, conservatory: 6,
  pavilion: 5, construction: 8, yes: 14,
};
const hash01 = (n) => { let x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };
const parseNum = (s) => { if (!s) return NaN; const m = String(s).replace(',', '.').match(/-?\d+(\.\d+)?/); return m ? parseFloat(m[0]) : NaN; };
const buildingTypes = ['res', 'apt', 'com', 'off', 'ind', 'pub', 'land'];
const TYPE_IDX = { res: 0, apt: 1, com: 2, off: 3, ind: 4, pub: 5, land: 6 };
const typeOf = (t) => {
  const b = t.building || 'yes';
  if (['apartments', 'dormitory', 'terrace'].includes(b)) return 'apt';
  if (['commercial', 'retail', 'supermarket', 'hotel', 'office'].includes(b)) return b === 'office' ? 'off' : 'com';
  if (['industrial', 'warehouse', 'garage', 'garages', 'garage_boxes', 'service', 'shed', 'barn', 'farm_auxiliary', 'manufacture', 'factory'].includes(b)) return 'ind';
  if (['hospital', 'school', 'university', 'college', 'civic', 'government', 'public', 'museum', 'stadium', 'train_station', 'transportation', 'church', 'temple', 'mosque'].includes(b)) return 'pub';
  if (['roof', 'kiosk', 'hut', 'yes', 'house', 'detached', 'bungalow', 'residential', 'construction', 'pavilion', 'conservatory'].includes(b)) return 'res';
  return 'res';
};
const buildings = [];
const landmarkCenters = {};
for (const w of rawBuild.elements) {
  const t = w.tags || {};
  if (t.building === 'no' || !w.geometry || w.geometry.length < 3) continue;
  const pts = [];
  for (const g of w.geometry) {
    const q = proj(g.lat, g.lon);
    if (!pts.length || pts[pts.length - 1][0] !== q[0] || pts[pts.length - 1][1] !== q[1]) pts.push(q);
  }
  if (pts.length > 1 && pts[0][0] === pts[pts.length - 1][0] && pts[0][1] === pts[pts.length - 1][1]) pts.pop();
  if (pts.length < 3) continue;
  let minX = 1e9, maxX = -1e9, minZ = 1e9, maxZ = -1e9;
  for (const p of pts) { if (p[0] < minX) minX = p[0]; if (p[0] > maxX) maxX = p[0]; if (p[1] < minZ) minZ = p[1]; if (p[1] > maxZ) maxZ = p[1]; }
  const bw = maxX - minX, bd = maxZ - minZ;
  if (bw < 3 && bd < 3) continue;
  if (bw > 600 || bd > 600) continue;
  if (!inClip((minX + maxX) / 2, (minZ + maxZ) / 2)) continue;
  const flat = flatOf(pts);
  const area = polyArea(flat);
  if (area < 16) continue;
  const b = t.building || 'yes';
  let h = parseNum(t.height);
  if (!(h > 2 && h < 320)) {
    const lv = parseNum(t['building:levels']);
    if (lv > 0 && lv < 90) h = lv * 3.2 + 1;
  }
  if (!(h > 2)) h = B_HEIGHT[b] !== undefined ? B_HEIGHT[b] : 13;
  h *= 0.85 + hash01(w.id) * 0.45;
  h = Math.max(4.5, Math.min(125, Math.round(h * 10) / 10));
  const ty = typeOf(t);
  const rec = { p: flat, h, t: TYPE_IDX[ty], n: t.name || '', r: w.id };
  if (t.name) landmarkCenters[t.name] = [(minX + maxX) / 2, (minZ + maxZ) / 2];
  buildings.push(rec);
}

// ---- named POIs / polygons for landmarks ----
const pois = [];
for (const el of rawFeat.elements) {
  const t = el.tags;
  if (!t || !t.name) continue;
  let cx, cz;
  if (el.type === 'node' && el.lat !== undefined) { [cx, cz] = proj(el.lat, el.lon); }
  else if (el.type === 'way') {
    const raw = wayCoords(el);
    if (!raw.length) continue;
    let sx = 0, sz = 0; for (const [la, lo] of raw) { const p = proj(la, lo); sx += p[0]; sz += p[1]; }
    cx = Math.round(sx / raw.length); cz = Math.round(sz / raw.length);
  } else continue;
  if (!inClip(cx, cz)) continue;
  const kind = t.tourism || t.leisure || t.historic || t.amenity || t.place || '';
  if (!['museum', 'attraction', 'theme_park', 'zoo', 'park', 'stadium', 'sports_centre', 'townhall', 'place_of_worship', 'historic', 'suburb', 'city', 'town'].includes(kind)) continue;
  pois.push({ n: t.name, k: kind, x: cx, z: cz, alt: t.alt_name || '' });
}
// dedupe by name+kind
const seenP = new Set();
const poisU = pois.filter((p) => { const k = p.n + '|' + p.k; if (seenP.has(k)) return false; seenP.add(k); return true; });

const out = {
  meta: {
    city: '自贡', name: '守护盐都', lat0: LAT0, lon0: LON0,
    bounds: (() => { let minX = 1e9, maxX = -1e9, minZ = 1e9, maxZ = -1e9; for (const r of roads) for (let i = 0; i < r.p.length; i += 2) { minX = Math.min(minX, r.p[i]); maxX = Math.max(maxX, r.p[i]); minZ = Math.min(minZ, r.p[i + 1]); maxZ = Math.max(maxZ, r.p[i + 1]); } return [minX, minZ, maxX, maxZ]; })(),
    attribution: '地图数据 © OpenStreetMap contributors (ODbL 1.0)',
    counts: { roads: roads.length, rails: rails.length, buildings: buildings.length, water: water.length, parks: parks.length, greens: greens.length, forests: forests.length, pois: poisU.length },
  },
  roads, rails, water, waters, parks, greens, forests, buildings, pois: poisU, landmarkCenters,
};
fs.writeFileSync(path.join(dataDir, 'game-data.json'), JSON.stringify(out));
console.log('game-data.json', (fs.statSync(path.join(dataDir, 'game-data.json')).size / 1048576).toFixed(2), 'MB');
console.log('counts', out.meta.counts, 'bounds', out.meta.bounds);
const want = ['彩灯公园', '恐龍博物館', '自贡恐龙博物馆', '盐业历史博物馆', '燊海井', '方特恐龙王国', '自贡中华彩灯大世界', '老盐场1957', '南湖公园', '南湖体育中心', '自贡市体育中心', '彩灯公园动物园', '彩灯博物馆', '龙凤山公园', '恐龙河谷', '自贡桓侯宫', '桓侯宫'];
for (const k of want) if (landmarkCenters[k]) console.log('LM', k, landmarkCenters[k]);
console.log('POIS sample:', poisU.filter((p) => /彩灯|恐龙|盐|燊海|南湖/.test(p.n)).map((p) => `${p.n}[${p.k}]@${p.x},${p.z}`).join(' | '));