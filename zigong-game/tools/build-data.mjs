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
  if (t.name === '王爷庙') continue; // V3.6：王爷庙改为手工建模地标（buildLandmarkWangyemiao），跳过 OSM 轮廓避免重叠
  const rec = { p: flat, h, t: TYPE_IDX[ty], n: t.name || '', r: w.id };
  if (t.name) landmarkCenters[t.name] = [(minX + maxX) / 2, (minZ + maxZ) / 2];
  buildings.push(rec);
}

// ---- V3.2 贡井城区 + 艾叶古镇：程序化街区填充 ----
// OSM 在贡井以西的建筑轮廓极稀（贡井老街 600 m 内仅 ~45 栋），3D 里贡井基本是空地。
// 这里沿现有 OSM 路网两侧生成确定性的川南低层民居 / 多层住宅 / 沿街商铺轮廓，写入 buildings 数组，
// 由游戏端既有管线统一渲染（低层 res 自动出坡屋顶）、碰撞与拆迁。所有随机数固定种子，重建结果可复现。
const infill = (() => {
  const mul = (a) => () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const rng = mul(20261222);
  // 地标广场禁建圆（与 game.js 的 LM 坐标一致，半径为地标底座大小）
  const NOBUILD = [[-3772, 451, 72], [-3559, 911, 62], [-1917, -1866, 54], [2060, -4330, 96], [1864, -4866, 126], [4108, -1258, 140], [-2818, 4133, 84], [-2846, -1418, 82], [-2952, 2194, 72], [-9370, 1046, 74], [-8749, 1828, 68], [-12388, 409, 62], [-3625, 1198, 52], [-3759, 623, 46], [-3560, 800, 38]];
  const polyPts = (flat) => { const out = []; for (let i = 0; i < flat.length; i += 2) out.push([flat[i], flat[i + 1]]); return out; };
  const inPoly = (x, z, flat) => { let inside = false; for (let i = 0, j = flat.length - 2; i < flat.length; j = i, i += 2) { const xi = flat[i], zi = flat[i + 1], xj = flat[j], zj = flat[j + 1]; if (((zi > z) !== (zj > z)) && (x < ((xj - xi) * (z - zi)) / (zj - zi) + xi)) inside = !inside; } return inside; };
  const blockers = [...water.map((w) => w.p), ...parks.map((p) => p.p), ...greens.map((g) => g.p)];
  const blockerBB = blockers.map((p) => { let a = 1e9, b = -1e9, c = 1e9, d = -1e9; for (let i = 0; i < p.length; i += 2) { a = Math.min(a, p[i]); b = Math.max(b, p[i]); c = Math.min(c, p[i + 1]); d = Math.max(d, p[i + 1]); } return [a, c, b, d]; });
  const inBlocked = (x, z) => { for (let k = 0; k < blockers.length; k++) { const bb = blockerBB[k]; if (x < bb[0] || x > bb[2] || z < bb[1] || z > bb[3]) continue; if (inPoly(x, z, blockers[k])) return true; } return false; };
  // 线段空间索引（道路/铁路/河道）用于净距检查
  const SC = 60, segGrid = new Map();
  const addSeg = (x1, z1, x2, z2, hw) => { const c0x = Math.floor(Math.min(x1, x2) / SC), c1x = Math.floor(Math.max(x1, x2) / SC), c0z = Math.floor(Math.min(z1, z2) / SC), c1z = Math.floor(Math.max(z1, z2) / SC); const it = { x1, z1, x2, z2, hw }; for (let gx = c0x; gx <= c1x; gx++) for (let gz = c0z; gz <= c1z; gz++) { const k = gx + ',' + gz; let a = segGrid.get(k); if (!a) { a = []; segGrid.set(k, a); } a.push(it); } };
  for (const r of roads) { if (r.w < 3.2) continue; for (let i = 0; i + 3 < r.p.length; i += 2) addSeg(r.p[i], r.p[i + 1], r.p[i + 2], r.p[i + 3], r.w / 2); }
  for (const r of rails) { for (let i = 0; i + 3 < r.p.length; i += 2) addSeg(r.p[i], r.p[i + 1], r.p[i + 2], r.p[i + 3], 2.6); }
  for (const w of waters) { for (let i = 0; i + 3 < w.p.length; i += 2) addSeg(w.p[i], w.p[i + 1], w.p[i + 2], w.p[i + 3], w.w / 2 + 3.5); }
  const segClear = (x, z, pad) => {
    const gx = Math.floor(x / SC), gz = Math.floor(z / SC);
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
      const arr = segGrid.get((gx + a) + ',' + (gz + b)); if (!arr) continue;
      for (const s of arr) {
        const dx = s.x2 - s.x1, dz = s.z2 - s.z1, L2 = dx * dx + dz * dz || 1;
        let t = ((x - s.x1) * dx + (z - s.z1) * dz) / L2; t = t < 0 ? 0 : t > 1 ? 1 : t;
        if (Math.hypot(x - (s.x1 + dx * t), z - (s.z1 + dz * t)) < s.hw + pad) return false;
      }
    }
    return true;
  };
  // 占位索引（已有 OSM 建筑 + 本次新增）
  const OC = 16, occList = [];
  for (const b of buildings) { const p = b.p; let sx = 0, sz = 0; const n = p.length / 2; for (let i = 0; i < p.length; i += 2) { sx += p[i]; sz += p[i + 1]; } const cx = sx / n, cz = sz / n; let r = 0; for (let i = 0; i < p.length; i += 2) r = Math.max(r, Math.hypot(p[i] - cx, p[i + 1] - cz)); occList.push({ x: cx, z: cz, r: Math.max(2.5, Math.min(14, r)) }); }
  const occIdx = new Map(); // cell -> indices（避免每次全表扫描）
  occList.forEach((o, i) => { const k = Math.floor(o.x / OC) + ',' + Math.floor(o.z / OC); let a = occIdx.get(k); if (!a) { a = []; occIdx.set(k, a); } a.push(i); });
  const occAdd2 = (x, z, r) => { const i = occList.length; occList.push({ x, z, r }); const k = Math.floor(x / OC) + ',' + Math.floor(z / OC); let a = occIdx.get(k); if (!a) { a = []; occIdx.set(k, a); } a.push(i); };
  const occHit2 = (x, z, r) => {
    const gx = Math.floor(x / OC), gz = Math.floor(z / OC);
    for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) { const arr = occIdx.get((gx + a) + ',' + (gz + b)); if (!arr) continue; for (const i of arr) { const o = occList[i]; if (Math.hypot(o.x - x, o.z - z) < r + o.r * 0.78 + 0.6) return true; } }
    return false;
  };
  const ZONES = [
    { name: 'gongjing', minX: -11150, maxX: -7250, minZ: -450, maxZ: 5250, target: 1550 },
    { name: 'aiye', minX: -12950, maxX: -11850, minZ: -350, maxZ: 940, target: 220 },
    // V3.6：自流井区（红圈片区：自流井老城 — 汇东 — 南湖），OSM 建筑极稀，按街景风格沿路补齐
    { name: 'ziliujing', minX: -4750, maxX: -2800, minZ: 120, maxZ: 4650, target: 1750 },
  ];
  const distOld = (x, z) => Math.min(Math.hypot(x + 9370, z - 1046), Math.hypot(x + 8749, z - 1828), Math.hypot(x + 12388, z - 409));
  const stats = {};
  const line = (rec) => buildings.push(rec);
  for (const zn of ZONES) {
    // 候选道路：城区支路及以上，避开高速/桥隧，打乱顺序保证分布均匀
    const cand = [];
    for (const r of roads) {
      if (r.c > 2 || r.w < 4 || r.b || r.tn) continue;   // w>=4：贡井老街周边多是 4 m 巷子/服务路，同样沿街布局
      if (/高速/.test(r.n)) continue;
      let len = 0, inside = false;
      for (let i = 0; i + 3 < r.p.length; i += 2) {
        const mx = (r.p[i] + r.p[i + 2]) / 2, mz = (r.p[i + 1] + r.p[i + 3]) / 2;
        if (mx >= zn.minX && mx <= zn.maxX && mz >= zn.minZ && mz <= zn.maxZ) inside = true;
        len += Math.hypot(r.p[i + 2] - r.p[i], r.p[i + 3] - r.p[i + 1]);
      }
      if (inside && len >= 16) cand.push(r);
    }
    for (let i = cand.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [cand[i], cand[j]] = [cand[j], cand[i]]; }
    let placed = 0, tries = 0;
    for (const r of cand) {
      if (placed >= zn.target) break;
      const p = r.p, hw = r.w / 2;
      let acc = 0;
      for (let i = 0; i + 3 < p.length && placed < zn.target; i += 2) {
        const x1 = p[i], z1 = p[i + 1], x2 = p[i + 2], z2 = p[i + 3];
        const segL = Math.hypot(x2 - x1, z2 - z1);
        if (segL < 4) continue;
        const tx = (x2 - x1) / segL, tz = (z2 - z1) / segL;
        const nx = -tz, nz = tx;
        for (let d = (acc % 4); d < segL && placed < zn.target; ) {
          d += 9 + rng() * 7;
          if (d >= segL) break;
          const px = x1 + tx * d, pz = z1 + tz * d;
          if (px < zn.minX || px > zn.maxX || pz < zn.minZ || pz > zn.maxZ) continue;
          for (const side of [-1, 1]) {
            if (placed >= zn.target) break;
            if (rng() < 0.12) continue;
            tries++;
            const hx0 = (9 + rng() * 7) / 2;      // 沿街面宽的一半 4.5~8 m（保证坡屋顶判定 hx0>4.2）
            const hz0 = (7.5 + rng() * 4) / 2;    // 进深的一半 3.75~5.75 m
            const gap = 0.9 + rng() * 1.9;
            const off = hw + gap + hz0;
            const cx = px + nx * side * off, cz = pz + nz * side * off;
            const rad = Math.hypot(hx0, hz0);
            let no = false;
            for (const nb of NOBUILD) if (Math.hypot(cx - nb[0], cz - nb[1]) < nb[2] + rad * 0.75) { no = true; break; }
            if (no) continue;
            if (!segClear(cx, cz, 0.7)) continue;
            // 四角也各检查一次，避免斜向/交叉路口的路面切入建筑轮廓
            let cornerHit = false;
            for (const [cu, cv] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { const qx = cx + tx * hx0 * cu + nx * hz0 * cv, qz = cz + tz * hx0 * cu + nz * hz0 * cv; if (!segClear(qx, qz, 0.6)) { cornerHit = true; break; } }
            if (cornerHit) continue;
            if (inBlocked(cx, cz) || inBlocked(cx + hx0 * tx + hz0 * nx, cz + hx0 * tz + hz0 * nz)) continue;
            if (occHit2(cx, cz, rad)) continue;
            // ---- 造型：老城/古镇周边低层川南民居为主，主干道旁穿插多层住宅与商铺 ----
            const dOld = distOld(cx, cz);
            let t = 0, h;
            if (zn.name === 'ziliujing') {
              // 自流井老城（釜溪河以北、彩灯公园/盐业历史博物馆/王爷庙一带）以川南低层民居、沿街铺面为主；
              // 汇东新区 / 南湖片区以多层住宅、沿街商铺与少量高层为主
              const oldCore = cz < 1450 && cx > -4700;
              const u = rng();
              if (oldCore) {
                if (u < 0.66) { t = 0; h = 7.0 + rng() * 6.5; }
                else if (u < 0.9) { t = 2; h = 10.0 + rng() * 6.0; }
                else { t = 1; h = 18 + rng() * 10; }
              } else {
                if (r.c === 0 && u < 0.24) { t = 1; h = 22 + rng() * 18; }
                else if (u < 0.06) { t = 1; h = 18 + rng() * 8; }
                else if (r.c <= 1 && u < 0.44) { t = 2; h = 11 + rng() * 9; }
                else { t = 0; h = 9 + rng() * 9; }
              }
            } else if (zn.name === 'aiye' || dOld < 950) {
              if (rng() < 0.84) { t = 0; h = 6.8 + rng() * 6.8; }
              else if (rng() < 0.55) { t = 0; h = 13.5 + rng() * 4; }
              else { t = 2; h = 9.5 + rng() * 4.5; }
            } else {
              const u = rng();
              if (r.c === 0 && u < 0.26) { t = 1; h = 21 + rng() * 15; }
              else if (u < 0.07) { t = 1; h = 17 + rng() * 8; }
              else if (r.c <= 1 && u < 0.36) { t = 2; h = 10.5 + rng() * 8.5; }
              else { t = 0; h = 8.5 + rng() * 10; }
            }
            h = Math.round(Math.max(6, Math.min(40, h)) * 10) / 10;
            // 轮廓：A(-t,-n) B(+t,-n) C(+t,+n) D(-t,+n)
            const pt = (su, sv) => [Math.round(cx + tx * hx0 * su + nx * hz0 * sv), Math.round(cz + tz * hx0 * su + nz * hz0 * sv)];
            const A = pt(-1, -1), B = pt(1, -1), C = pt(1, 1), D = pt(-1, 1);
            const rec = { p: [A[0], A[1], B[0], B[1], C[0], C[1], D[0], D[1]], h, t, n: '', r: 800000000 + buildings.length * 7 + 3 };
            line(rec);
            occAdd2(cx, cz, rad);
            placed++;
          }
        }
        acc += segL;
      }
    }
    stats[zn.name] = { placed, tries, roads: cand.length };
  }
  return { stats, total: buildings.length };
})();
console.log('V3.2 infill', JSON.stringify(infill.stats), 'buildings total', infill.total);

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