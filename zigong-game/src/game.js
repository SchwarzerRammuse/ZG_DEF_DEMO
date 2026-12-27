import { pointInPoly, simplifyPolyline, clipAxis, clipDiag, pushQuad } from './core/geom.js';
import { decodeTerrain, sampleTerrain } from './core/terrain.js';
import { computeWaterY } from './core/water.js';
import { createBridgeIndex } from './core/bridge.js';
import { buildConformalPolygons as _buildConformalPolygons } from './terrain/conformal.js';
import { buildRibbonGeometry as _buildRibbonGeometry, buildPolygons as _buildPolygons } from './terrain/surface.js';
import { buildWaterRibbon as _buildWaterRibbon } from './terrain/water-ribbon.js';
import { createTextures } from './render/textures.js';
import { createMaterials } from './render/materials.js';
import { createFacadeMaterial } from './render/facade-material.js';
import { createMaterialIdPass, MATERIAL_IDS, encodeMaterialId, decodeMaterialId, tagMaterial } from './render/material-id.js';
import { createShadowCache } from './render/shadow-cache.js';
import { createShaderWarmup } from './render/shader-warmup.js';
import { createMsaaResolvePass, MSAA_SAMPLES } from './render/msaa-resolve.js';
import { createBuildings } from './city/buildings.js';
import { createClusterGeometry } from './city/cluster-geometry.js';
import { createSpatialIndex } from './city/spatial-index.js';
import { createLandmarkHelpers } from './city/landmark-helpers.js';
import { createLandmarkUtils } from './city/landmark-utils.js';
import { createLandmarks } from './city/landmarks.js';
import { createSampleHouse } from './city/sample-house.js';
import { createTerrainBuild } from './world/terrain-build.js';
import { createChunkCuller, chunkStaticGroup, chunkingEnabled, buildHouseLodMesh } from './render/static-chunks.js';
import { createScenery } from './world/scenery.js';
import { createActorModels } from './actors/models.js';
import { createVehicles } from './actors/vehicles.js';
import { createPeds } from './actors/peds.js';
import { createEffects } from './fx/effects.js';
import { createAudio } from './audio/sfx.js';
import { createHud } from './ui/hud.js';
import { createActions } from './gameplay/actions.js';
import { createUpdate } from './gameplay/update.js';
import { createInput } from './input/controls.js';
import { HOSPITAL_ROADS, SHIZIKOU } from '../tools/hospital-model.mjs';

/* =====================================================================
   守护盐都 · ZIGONG GUARDIANS
   以 OpenStreetMap 自贡真实路网 / 建筑 / 水系为底图的 3D 开放世界沙盒
   地图数据 © OpenStreetMap contributors · © Overture Maps Foundation (ODbL 1.0；含 Esri / Microsoft / Google / USGS / East Asian 2023 / BTN ign.es / OGL Vancouver) · 建筑高度 CMAB v2 / CBMF v2 (CC BY 4.0) · 完整来源与许可见 DATA_LICENSE.md
   ===================================================================== */
(() => {
'use strict';

// V4.5 序 2.5b：three r180 兼容 r128 线性观感（见 引擎升级预研报告_2.5a_2026-12-25.md）
// 1) 关闭 r180 默认 ColorManagement；2) 输出保持线性 sRGB 空间（等价 r128 LinearEncoding）；
// 3) 主光强度 ×π 抵消 r180 Lambert BRDF 的 1/π；4) PointLight 衰减补回 r128 legacy 公式。
THREE.ColorManagement.enabled = false;
const LEGACY_LIGHT_SCALE = Math.PI;
if (THREE.ShaderChunk && typeof THREE.ShaderChunk.lights_pars_begin === 'string') {
  const _lpSrc = THREE.ShaderChunk.lights_pars_begin;
  const _lpNext = _lpSrc.replace(
    /float getDistanceAttenuation\([^)]*\)\s*\{[\s\S]*?\n\}/,
    `float getDistanceAttenuation( const in float lightDistance, const in float cutoffDistance, const in float decayExponent ) {
\tif ( cutoffDistance > 0.0 && decayExponent > 0.0 ) {
\t\treturn pow( saturate( 1.0 - lightDistance / cutoffDistance ), decayExponent );
\t}
\treturn 1.0;
}`
  );
  if (_lpNext !== _lpSrc) THREE.ShaderChunk.lights_pars_begin = _lpNext;
  else console.warn('[three180] lights_pars_begin 未匹配 r128 点光衰减补丁（可能 three 升级改了 shader 文本），夜景点光/爆炸闪光观感需复核');
}

const { makeCanvas, makeFacadeTextures, makeFacadeAtlas, makeSignAtlas, ZG_SIGN_LIST, makeGroundTexture, makeGreenTexture, makeSignTexture, makeRoadTexture, makeUrbanTexture, makeGlowTexture, makeBeamTexture } = createTextures({ THREE, document });
const facadeAtlas = makeFacadeAtlas();
const signAtlas = makeSignAtlas();
window.__zgSignAtlas = signAtlas; window.__zgFacadeAtlas = facadeAtlas;
const { makeWaterMaterial, makeRoadMaterial } = createMaterials({ THREE, makeRoadTexture });
const { makeFacadeMaterial } = createFacadeMaterial({ THREE, getNight: () => facadeNight, facadeAtlas, signAtlas });

const $ = (id) => document.getElementById(id);
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;
const rand = (a, b) => a + Math.random() * (b - a);
const TAU = Math.PI * 2;
const tick = () => new Promise((r) => setTimeout(r, 0));

// ---------- error overlay ----------
window.addEventListener('error', (e) => {
  const box = $('errorBox');
  if (!box) return;
  box.hidden = false;
  box.textContent += `[错误] ${e.message} @${(e.filename || '').split('/').pop()}:${e.lineno}\n`;
});

// ---------- DOM ----------
const canvas = $('world');
const hud = $('hud');
const startScreen = $('startScreen');
const helpScreen = $('helpScreen');
const pauseScreen = $('pauseScreen');
const mapScreen = $('mapScreen');
const toastWrap = $('toastWrap');
const bigBanner = $('bigBanner');

// ---------- data ----------
const _dataEl = $('map-data');
const DATA = _dataEl ? JSON.parse(_dataEl.textContent) : window.__MAP_DATA_TEXT__;
const { buildings, bGrid, clusters, dirtyClusters, CELL, CLUSTER, hash01, prepareBuildings, buildingsNear, buildingAt } = createBuildings({ DATA, clamp, pointInPoly });
const spatialIndex = createSpatialIndex();   // V4.0 A4：72 m cell 建筑统计 + frustumCulled 审计
// ---- 真实高程地形（SRTM → 山城台地高度场，见 tools/process-terrain.mjs）----
// V3.7 起高程序列以 Int16(0.1 m) 小端 base64 存于 terrain.hb（省体积）；兼容旧版 terrain.h 数组
const TERR = decodeTerrain(DATA.terrain, new URLSearchParams(location.search).get('hi') === '0' ? null : DATA.terrainHi);   // C5a 调试：?hi=0 关闭高密覆盖层做旧地形 A/B
function terrSample(x, z) { return sampleTerrain(TERR, x, z); }
// C3-A：高密 10 m 地形网格按 (a,b,c)/(b,d,c) 两三角面插值，供贴地园路/台基与可见网格严格贴合
function terrainMeshY(x, z) {
  const hi = TERR && TERR.hi;
  if (!hi) return terrSample(x, z);
  const fx = (x - hi.x0) / hi.dx, fz = (z - hi.z0) / hi.dz;
  if (fx < 0 || fz < 0 || fx > hi.nx - 1 || fz > hi.nz - 1) return terrSample(x, z);
  const i = Math.min(hi.nx - 2, Math.floor(fx)), j = Math.min(hi.nz - 2, Math.floor(fz));
  const u = fx - i, v = fz - j, x0 = hi.x0 + i * hi.dx, z0 = hi.z0 + j * hi.dz;
  const ha = terrSample(x0, z0), hb = terrSample(x0, z0 + hi.dz), hc = terrSample(x0 + hi.dx, z0), hd = terrSample(x0 + hi.dx, z0 + hi.dz);
  return u + v < 1 ? ha + v * (hb - ha) + u * (hc - ha) : hd + (1 - u) * (hb - hd) + (1 - v) * (hc - hd);
}
// ---- 桥梁：桥面段登记表 + 行走/行驶用地面高度（地形与桥面取较高者）----
// 桥面段按 64 m 网格分桶，查询时只看 3×3 格，避免每帧全量扫描（实现见 core/bridge.js）
const BR = createBridgeIndex(64);
function bridgeDeckAt(x, z) { return BR.deckAt(x, z); }
function groundH(x, z) {
  const ty = terrSample(x, z);
  const by = bridgeDeckAt(x, z);
  return by > ty ? by : ty;
}
// R50：悬崖/峭壁不可通行 —— 高密地形坡度 > CLIFF_SLOPE 且不在道路/梯道/自建医院路与前庭/步行线走廊内判为崖壁（5 m 掩码，O(1) 查询）
const CLIFF_SLOPE = 0.58;      // ≈30°；C5a 道路最大纵坡约 58.1% 位于道路豁免带内，不会误封道路
const CLIFF = { x0: 0, z0: 0, dx: 5, dz: 5, nx: 0, nz: 0, m: null, cells: 0 };
function buildCliffMask() {
  const hi = TERR && TERR.hi;
  if (!hi) return;
  const x0 = hi.x0, z0 = hi.z0, dx = 5, dz = 5;
  const nx = Math.ceil((hi.nx - 1) * hi.dx / dx) + 1, nz = Math.ceil((hi.nz - 1) * hi.dz / dz) + 1;
  const ex = new Uint8Array(nx * nz);
  const markCircle = (x, z, r) => {
    const i0 = Math.max(0, Math.floor((x - r - x0) / dx)), i1 = Math.min(nx - 1, Math.floor((x + r - x0) / dx));
    const j0 = Math.max(0, Math.floor((z - r - z0) / dz)), j1 = Math.min(nz - 1, Math.floor((z + r - z0) / dz));
    const r2 = r * r;
    for (let j = j0; j <= j1; j++) { const cz = z0 + (j + 0.5) * dz; for (let i = i0; i <= i1; i++) { const cx = x0 + (i + 0.5) * dx; if ((cx - x) ** 2 + (cz - z) ** 2 <= r2) ex[j * nx + i] = 1; } }
  };
  const markSeg = (x1, z1, x2, z2, rad) => {
    const L = Math.hypot(x2 - x1, z2 - z1), n = Math.max(1, Math.ceil(L / 3));
    for (let k = 0; k <= n; k++) markCircle(x1 + (x2 - x1) * k / n, z1 + (z2 - z1) * k / n, rad);
  };
  const markLine = (p, rad) => { for (let i = 0; i + 3 < p.length; i += 2) markSeg(p[i], p[i + 1], p[i + 2], p[i + 3], rad); };
  // 1) 既有道路/巷道/台阶走廊（至少 2.4 m 半宽），保证路与梯道不被崖壁掩码封死
  for (const r of DATA.roads) { if (!r.p || r.p.length < 4) continue; markLine(r.p, Math.max(2.4, (r.w || 2) / 2 + 2.0)); }
  // 2) 医院自建接入路/牌坊支路/两环岛/前庭步行线
  markLine(HOSPITAL_ROADS.access, 4.6); markLine(HOSPITAL_ROADS.south, 4.2);
  markCircle(SHIZIKOU.x, SHIZIKOU.z, SHIZIKOU.rOuter + 3.4);
  markCircle(HOSPITAL_ROADS.ring.x, HOSPITAL_ROADS.ring.z, HOSPITAL_ROADS.ring.rOuter + 3.4);
  for (const wp of HOSPITAL_ROADS.walkPaths || []) { const p = []; for (const q of wp.p) p.push(q[0], q[1]); markLine(p, 2.2); }
  // 3) 前庭矩形内全豁免
  {
    const i0 = Math.max(0, Math.floor((-4188 - 2 - x0) / dx)), i1 = Math.min(nx - 1, Math.floor((-4088 + 2 - x0) / dx));
    const j0 = Math.max(0, Math.floor((404 - 2 - z0) / dz)), j1 = Math.min(nz - 1, Math.floor((494 + 2 - z0) / dz));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) ex[j * nx + i] = 1;
  }
  const m = new Uint8Array(nx * nz); let cells = 0;
  for (let j = 1; j < nz - 1; j++) for (let i = 1; i < nx - 1; i++) {
    const k = j * nx + i; if (ex[k]) continue;
    const cx = x0 + (i + 0.5) * dx, cz = z0 + (j + 0.5) * dz;
    const sx = (terrSample(cx + 2.5, cz) - terrSample(cx - 2.5, cz)) / 5;
    const sz = (terrSample(cx, cz + 2.5) - terrSample(cx, cz - 2.5)) / 5;
    if (Math.hypot(sx, sz) > CLIFF_SLOPE) { m[k] = 1; cells++; }
  }
  Object.assign(CLIFF, { x0, z0, dx, dz, nx, nz, m, cells });
}
buildCliffMask();
function cliffAt(x, z) {
  const C = CLIFF; if (!C.m) return false;
  const i = Math.floor((x - C.x0) / C.dx), j = Math.floor((z - C.z0) / C.dz);
  if (i < 0 || j < 0 || i >= C.nx || j >= C.nz) return false;
  return C.m[j * C.nx + i] === 1;
}
window.__zgCliff = { slope: CLIFF_SLOPE, at: cliffAt, info: () => ({ cells: CLIFF.cells, nx: CLIFF.nx, nz: CLIFF.nz }) };
// 绿地/林地贴地顶点高度：落在桥面投影下方、且桥面离地不足 1.5 m（桥头引道 / 低桥）的顶点下沉 2.5 m，
// 让三角形斜穿地形被遮挡，避免贴地绿化与桥面/引道穿插；高架桥下（净空 >1.5 m）与其余地方保持原样
function drapeCut(x, z, base) {
  const ty = terrSample(x, z) + base;
  if (BR.count) {
    const by = bridgeDeckAt(x, z);
    if (by > -1e8 && by - ty < 1.5) return ty - 2.5;
  }
  return ty;
}
// V3.8.2 S2：地标地形压平保护半径（镜像 tools/landmarks.mjs 的 r 字段；check-landmarks.mjs 会校验二者一致）
const LM_R = { caideng: 110, salt: 74, shenhai: 64, dinomuseum: 104, fangte: 134, lanternworld: 150, nanhu: 112, laoyan: 88, ziliujing: 78, gongjing: 96, zhangboqing: 72, aiye: 72, wangyemiao: 58, cldmuseum: 56, zilaostreet: 48, hospital: 150 };
const PAD_BASE = {};   // V4.0 A3：各地标落位高程（数据侧 landmarkPads[].base；pad:false 的地标为其中心实际高程）
const PAD_INFO = {};   // V4.0 A3：数据侧台地条目原样缓存 { pad, base, r }；落位时**显式**判断 pad，不用 0 的 falsy 语义
// V4.0 A3：台地模式。默认 data = 读数据侧台地、运行时**不改地形**；runtime = 旧的运行时台地（仅负向验证用）；
// 0 = 完全不处理（与旧数据做 A/B）。
const PAD_MODE = (() => {
  const v = new URLSearchParams(location.search).get('pad');
  return v === '0' ? 'off' : v === 'runtime' ? 'runtime' : 'data';
})();
const PAD_ON = PAD_MODE !== 'off';
const CARVE_ON = new URLSearchParams(location.search).get('carve') === '1';   // 实验：地形挖湖盆（默认关；55 m 格距下会连带压低地标台地，实测 shenhai 6.2 m / cldmuseum 3.56 m）
const WATER_Y = 0.14;   // 水域多边形默认水面高程（河道水位）
// V3.8.2 S2：水域多边形水面高程。地形被地标台地抬平后（实测 caideng 湖 28.4% → 100% 被埋、
// lanternworld 84.9% → 100%），若整片水域的最低地面已明显高于河道水位，就把水面抬到「最低地面 − 0.1 m」，
// 让湖面与公园同层；地形高低起伏的水域保持原水位不变。
function waterYFor(poly) {
  return computeWaterY(poly, { terrSample, padClusters: PAD_CLUSTERS, waterY: WATER_Y });
}
// V3.8.2 S2：地标局部台地（运行时改 TERR.h，不改数据）。数据侧 lmFlat 把部分地标压成 0 m 圆盘（R4 判不达标），
// 这里按「中心自然高程」把台地范围内的节点压平、外圈 45 m 平滑过渡，使地标组与地面严格同高。
// 关键口径：
//   · 台地高程取「原始地形快照」在地标中心的自然高程（不能读已改过的地形，否则后一个地标会被前一个带偏）；
//   · 相邻地标（中心距 < 260 m，如 彩灯公园+彩灯博物馆、盐业博物馆+自流井老街）并成一个台地簇，
//     共用一个高程与一个平区半径 —— 否则两个台地互相压平，0.6r 处仍会差 2.9 m；
//   · 平区半径 = max(成员到簇中心距离 + 0.6r + 80 m)：地形格距 ~55 m，0.6r 处采样点最多受 78 m 外节点影响；
//   · 任何节点只要落在某个簇的平区内就取该簇高程且不再被别的簇改写（先平区、后过渡带）。
// 实测未做前：shenhai 7.06 m / cldmuseum 6.98 m / caideng 4.42 m 的基底—地形高差。?pad=0 可关闭做 A/B。
const PAD_CLUSTERS = [];   // { x, z, r(平区半径), base(台地高程), members: [lm] }
// V4.0 A3：数据侧台地（tools/process-terrain.mjs 写入 DATA.landmarkPads）。运行时**不再改 TERR.h**。
//   · PAD_BASE[id] = landmarkPads[].base；pad:false 的地标取其中心实际高程，高差交给 addLandmarkBase 的台基（堡坎）承担；
//   · PAD_CLUSTERS 只收 pad:true 的地标（waterYFor 用它判断湖面是否与台地齐平）；
//   · 返回 { changed: 0, pads, noPad }，changed 恒为 0 即「地形单一数据源」的运行时证据。
function applyLandmarkPadsFromData() {
  const pads = (typeof DATA !== 'undefined' && DATA && DATA.landmarkPads) || [];
  PAD_CLUSTERS.length = 0;
  for (const k of Object.keys(PAD_BASE)) delete PAD_BASE[k];
  for (const k of Object.keys(PAD_INFO)) delete PAD_INFO[k];
  const keyOf = (p) => (p.cluster && p.cluster.length ? p.cluster : [p.id]).slice().sort().join('|');
  const seen = new Set(), noPad = [];
  let n = 0;
  for (const p of pads) {
    PAD_BASE[p.id] = p.base;
    PAD_INFO[p.id] = { pad: !!p.pad, base: p.base, r: p.r || 0 };
    if (!p.pad || !(p.r > 0)) { noPad.push(p.id); continue; }
    n++;
    const key = keyOf(p);
    if (seen.has(key)) continue;
    seen.add(key);
    const members = pads.filter((q) => q.pad && q.r > 0 && keyOf(q) === key);
    PAD_CLUSTERS.push({
      x: p.x, z: p.z,
      r: Math.max.apply(null, members.map((q) => Math.hypot(q.x - p.x, q.z - p.z) + q.r)),
      base: p.base,
      members: members.map((q) => ({ id: q.id, x: q.x, z: q.z, r: q.lmR })),
    });
  }
  return { changed: 0, pads: n, noPad };
}
function applyLandmarkPadsRuntime() {
  if (!TERR || !PAD_ON) return 0;
  const h = TERR.h, nx = TERR.nx, nz = TERR.nz, blend = 45;
  const h0 = Float32Array.from(h);   // 原始地形快照
  // ① 各地标中心的自然高程（临时换快照采样）
  const keep = TERR.h; TERR.h = h0;
  const baseOf = LM.map((lm) => terrSample(lm.x, lm.z));
  TERR.h = keep;
  // ② 相邻地标并簇
  PAD_CLUSTERS.length = 0;
  LM.forEach((lm, i) => {
    let c = PAD_CLUSTERS.find((k) => Math.hypot(k.x - lm.x, k.z - lm.z) < 260);
    if (!c) { c = { x: lm.x, z: lm.z, members: [], bases: [], r: 0, base: 0 }; PAD_CLUSTERS.push(c); }
    c.members.push(lm); c.bases.push(baseOf[i]);
  });
  for (const c of PAD_CLUSTERS) {
    c.base = c.bases.reduce((a, b) => a + b, 0) / c.bases.length;
    c.r = Math.max.apply(null, c.members.map((lm) => Math.hypot(lm.x - c.x, lm.z - c.z) + (LM_R[lm.id] || 60) * 0.6 + 80));
    for (const lm of c.members) { PAD_BASE[lm.id] = c.base; PAD_INFO[lm.id] = { pad: true, base: c.base, r: c.r }; }
  }
  // ③ 先压平区（平区内的节点不再被任何簇改写）
  const flat = new Uint8Array(nx * nz);
  let changed = 0;
  for (const c of PAD_CLUSTERS) {
    const R = c.r;
    const i0 = Math.max(0, Math.floor((c.x - R - TERR.x0) / TERR.dx)), i1 = Math.min(nx - 1, Math.ceil((c.x + R - TERR.x0) / TERR.dx));
    const j0 = Math.max(0, Math.floor((c.z - R - TERR.z0) / TERR.dz)), j1 = Math.min(nz - 1, Math.ceil((c.z + R - TERR.z0) / TERR.dz));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const x = TERR.x0 + i * TERR.dx, z = TERR.z0 + j * TERR.dz;
      if (Math.hypot(x - c.x, z - c.z) > R) continue;
      const k = j * nx + i;
      if (flat[k]) continue;
      flat[k] = 1;
      if (Math.abs(h[k] - c.base) > 0.01) { h[k] = c.base; changed++; }
    }
  }
  // ④ 再做过渡带（只改不在任何平区内的节点；重叠时后处理的簇为准，均以原始地形为起点）
  for (const c of PAD_CLUSTERS) {
    const R = c.r;
    const i0 = Math.max(0, Math.floor((c.x - R - blend - TERR.x0) / TERR.dx)), i1 = Math.min(nx - 1, Math.ceil((c.x + R + blend - TERR.x0) / TERR.dx));
    const j0 = Math.max(0, Math.floor((c.z - R - blend - TERR.z0) / TERR.dz)), j1 = Math.min(nz - 1, Math.ceil((c.z + R + blend - TERR.z0) / TERR.dz));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const x = TERR.x0 + i * TERR.dx, z = TERR.z0 + j * TERR.dz;
      const d = Math.hypot(x - c.x, z - c.z);
      if (d <= R || d > R + blend) continue;
      const k = j * nx + i;
      if (flat[k]) continue;
      const t = (d - R) / blend, sm = t * t * (3 - 2 * t);
      const nh = c.base + (h0[k] - c.base) * sm;
      if (Math.abs(nh - h[k]) > 0.01) { h[k] = nh; changed++; }
    }
  }
  // ⑤ 小水面（湖泊）挖盆（实验，默认关）
  // 台地把湖面埋掉（实测 caideng 湖 28.4% → 100%、lanternworld 84.9% → 100%），本段把湖底压到水面以下：
  // 多边形内 + 外扩 45 m 的节点压到 WATER_Y − 0.6 m。只处理小水面（面积 < 8 万 m²），大河不动。
  // 默认关闭：55 m 格距下挖盆会连带压低地标台地（实测 shenhai 6.2 m / cldmuseum 3.56 m）。?carve=1 开启。
  if (CARVE_ON) {
    const BED = WATER_Y - 0.6, DIL = 45;
    const wp = (DATA.water || []).map((w) => {
      const p = w.p; let a = 1e9, b = -1e9, c = 1e9, d = -1e9, ar = 0;
      for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) {
        a = Math.min(a, p[i]); b = Math.max(b, p[i]); c = Math.min(c, p[i + 1]); d = Math.max(d, p[i + 1]);
        ar += p[j] * p[i + 1] - p[i] * p[j + 1];
      }
      return { p, a, b, c, d, small: Math.abs(ar) / 2 < 80000 };
    });
    const inPoly = (p, x, z) => {
      let ins = false;
      for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) {
        const xi = p[i], zi = p[i + 1], xj = p[j], zj = p[j + 1];
        if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) ins = !ins;
      }
      return ins;
    };
    const distToPoly = (p, x, z) => {
      let m = 1e18;
      for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) {
        const ax = p[j], az = p[j + 1], bx = p[i], bz = p[i + 1];
        const vx = bx - ax, vz = bz - az, L = vx * vx + vz * vz;
        let t = L > 0 ? ((x - ax) * vx + (z - az) * vz) / L : 0; t = t < 0 ? 0 : t > 1 ? 1 : t;
        const dx = x - (ax + vx * t), dz = z - (az + vz * t), d2 = dx * dx + dz * dz;
        if (d2 < m) m = d2;
      }
      return Math.sqrt(m);
    };
    for (const w of wp) {
      if (!w.small) continue;
      const i0 = Math.max(0, Math.floor((w.a - DIL - TERR.x0) / TERR.dx)), i1 = Math.min(nx - 1, Math.ceil((w.b + DIL - TERR.x0) / TERR.dx));
      const j0 = Math.max(0, Math.floor((w.c - DIL - TERR.z0) / TERR.dz)), j1 = Math.min(nz - 1, Math.ceil((w.d + DIL - TERR.z0) / TERR.dz));
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        const x = TERR.x0 + i * TERR.dx, z = TERR.z0 + j * TERR.dz, k = j * nx + i;
        if (flat[k] || h[k] <= BED) continue;   // 台地平区不挖（地标按 PAD_BASE 落位）
        if (inPoly(w.p, x, z) || distToPoly(w.p, x, z) < DIL) { h[k] = BED; changed++; }
      }
    }
  }
  return changed;
}

const LM = [
  { id: 'caideng', name: '彩灯公园', x: -3772, z: 451, desc: '摩天轮 · 自贡灯会' },
  { id: 'salt', name: '盐业历史博物馆', x: -3559, z: 911, desc: '西秦会馆 · 盐史' },
  { id: 'shenhai', name: '燊海井', x: -1917, z: -1866, desc: '井盐深钻汲制遗址' },
  { id: 'dinomuseum', name: '自贡恐龙博物馆', x: 2060, z: -4330, desc: '大山铺 · 恐龙化石群' },
  { id: 'fangte', name: '方特恐龙王国', x: 1864, z: -4866, desc: '恐龙主题乐园' },
  { id: 'lanternworld', name: '中华彩灯大世界', x: 4108, z: -1258, desc: '彩灯主题园区' },
  { id: 'nanhu', name: '南湖公园', x: -2818, z: 4133, desc: '南湖 · 体育馆' },
  { id: 'laoyan', name: '老盐场1957', x: -2846, z: -1418, desc: '工业遗产' },
  { id: 'ziliujing', name: '自流井区政府', x: -2952, z: 2194, desc: '自流井老城' },
  // V3.1 西扩贡井区（坐标取自 OSM：贡井老街-河街历史文化街区 / 张伯卿公馆 / 艾叶镇）
  { id: 'gongjing', name: '贡井老街', x: -9370, z: 1046, desc: '河街盐运 · 贡井盐场' },
  { id: 'zhangboqing', name: '张家花园', x: -8749, z: 1828, desc: '张伯卿公馆 · 民国园林' },
  { id: 'aiye', name: '艾叶古镇', x: -12388, z: 409, desc: '盐运古道 · 艾叶滩' },
  // V3.6 自流井区精修（坐标取自 OSM POI：王爷庙 / 中国彩灯博物馆）
  { id: 'wangyemiao', name: '王爷庙', x: -3625, z: 1198, desc: '釜溪河 · 盐运古庙' },
  { id: 'cldmuseum', name: '中国彩灯博物馆', x: -3759, z: 623, desc: '彩灯公园 · 宫灯造型' },
  { id: 'zilaostreet', name: '自流井老街', x: -3560, z: 800, desc: '安全巷 · 川南传统民居' },
  { id: 'hospital', name: '自贡市第一人民医院', x: -4200, z: 420, desc: '公园口院区 · 三甲综合医院' },
];
const TIME_MODES = [
  { name: '黄昏', clock: '17:34', top: 0x263f86, horizon: 0xff9458, bottom: 0xb65a3c, sun: 0xffc98a, sunI: 0.84, skyH: 0xbcc4f0, groundH: 0x6a6058, hemiI: 0.94, fog: 0xd08a6c, near: 300, far: 3100, sunDir: [-0.6, 0.2, 0.34], sunVis: 1.0, night: 0.22, winNight: 0.0, cloudAmt: 0.9, cloudLit: 0xffb47e, cloudDark: 0x4c4674, haze: 0xff9c66, lamp: 1.0 },
  { name: '白天', clock: '10:24', top: 0x2e6fd0, horizon: 0xb9d9f4, bottom: 0x8fb5d6, sun: 0xfff3d6, sunI: 1.02, skyH: 0xd6e9ff, groundH: 0x717b6d, hemiI: 0.92, fog: 0xc7dbeb, near: 420, far: 3600, sunDir: [0.42, 0.72, 0.3], sunVis: 1.0, night: 0.0, winNight: 0.0, cloudAmt: 0.85, cloudLit: 0xffffff, cloudDark: 0x9db2c9, haze: 0xd9e9f5, lamp: 0.25 },
  { name: '夜晚', clock: '21:08', top: 0x040817, horizon: 0x16264c, bottom: 0x0a1326, sun: 0x93aef0, sunI: 0.52, skyH: 0x6c82be, groundH: 0x363c52, hemiI: 1.0, fog: 0x0b1630, near: 240, far: 2600, sunDir: [0.3, 0.55, -0.4], sunVis: 0.55, night: 1.0, winNight: 1.0, cloudAmt: 0.6, cloudLit: 0x33436a, cloudDark: 0x0d1528, haze: 0x1c2c50, lamp: 1.7 },
];

// runtime world state
const state = {
  mode: 'start',
  timeIdx: 0,
  score: 0, combo: 1, comboTimer: 0, hitStreak: 0,
  destroyed: 0, kills: 0, lanterns: 0, lanternTotal: 45,
  wave: 0, waveActive: false, waveAlive: 0, waveTotal: 0, waveTimer: 0, waveIntro: 0,
  weapon: 0, view: 'tps',
  cooldownQ: 0, fireCd: 0, rebuildHold: 0,
  fps: 60, frameAcc: 0, frameCnt: 0,
  mapOpenFrom: 'start',
  muted: false,
  locked: false,
  ignoreUnlock: false,
  isTouch: false,
  freeLook: false, lockFails: 0,   // 指针锁定失败时的自由鼠标视角回退
};
// 程序化音效已迁至 audio/sfx.js：createAudio({...})
const { initAudio, tone, noise, sfx, setMasterMuted: setAudioMuted } = createAudio({ state });
const keys = {};
const touch = { moveX: 0, moveY: 0, fire: false, lookX: 0, lookY: 0 };

// =====================================================================
//  RENDERER / SCENE
// =====================================================================
let renderer, scene, camera, clock;
let shadowCache = null;   // V4.0 B3 静态阴影缓存（render/shadow-cache.js）
const perfWindow = [];    // B3 返工：近 60 帧 calls/tris 环形采样（阴影缓存后存在跳过帧/含阴影帧两相位）
const PERF_WINDOW_N = 60;
// 后处理（Bloom + ACES 电影级调色 + FXAA），由 initPostFX 初始化；V4.5 B6 增加 MSAA 4× + 自写选择性 resolve
let composer, bloomPass, gradePass, fxaaPass, postEnabled = false;
let renderPass = null, msaaResolve = null, msaaActive = false, msaaSupported = false, msaaOption = 'auto', resolveStrength = 0.30, postAllowed = true;
const materialIdPass = createMaterialIdPass({ THREE });   // V4.5 B4：调试/回归用材质 ID pass（不参与正常渲染）
let QUALITY = 'high';
function qProfile(q) {
  if (q === 'low') return { pr: 0.85, shadow: 512, post: false, bloom: 0, fxaa: false, msaa: 0, roofDetail: 'lite' };
  if (q === 'mid') return { pr: 1, shadow: 1024, post: true, bloom: 0.16, fxaa: false, msaa: 0, roofDetail: 'lite' };
  return { pr: Math.min(window.devicePixelRatio || 1, 1.5), shadow: 2048, post: true, bloom: POSTFX_DEFAULT.strength, fxaa: true, msaa: MSAA_SAMPLES, roofDetail: 'full' };
}
function autoQuality(gpu) {
  if (/RTX|GTX|NVIDIA|Radeon RX|Apple M|Apple GPU/i.test(gpu)) return 'high';
  return 'mid';
}
function applyQuality(q, save) {
  QUALITY = q;
  const p = qProfile(q);
  if (save) { try { localStorage.setItem('zg_quality', q); } catch (e) {} }
  if (renderer) { renderer.setPixelRatio(p.pr); renderer.setSize(window.innerWidth, window.innerHeight); }
  if (sunLight) {
    sunLight.castShadow = p.shadow > 0;
    sunLight.shadow.mapSize.set(p.shadow, p.shadow);
    if (sunLight.shadow.map) { sunLight.shadow.map.dispose(); sunLight.shadow.map = null; }
  }
  if (renderer && renderer.shadowMap) renderer.shadowMap.enabled = p.shadow > 0;
  if (shadowCache) shadowCache.markDirty('quality');
  if (composer) {
    postEnabled = p.post && !!composer;
    if (bloomPass) bloomPass.strength = p.bloom;
    if (fxaaPass) fxaaPass.enabled = p.fxaa;
    applyMsaaForQuality();
    resizePostFX();
  }
  const qb = $('btnPauseQuality');
  if (qb) qb.textContent = '画质：' + ({ low: '低', mid: '中', high: '高' }[q]);
}
const POSTFX_DEFAULT = { strength: 0.35, radius: 0.45, threshold: 0.84, exposure: 0.6, sat: 1.12, con: 1.08, vig: 0.16 };
// 各时间模式的后处理参数：s=Bloom 强度, r=扩散半径, t=亮度阈值, e=曝光, sat=饱和度, con=对比度, vig=暗角
const POSTFX_MODES = [
  { s: 0.34, r: 0.45, t: 0.85, e: 0.56, sat: 1.07, con: 1.07, vig: 0.17 }, // 黄昏
  { s: 0.16, r: 0.34, t: 0.9, e: 0.56, sat: 1.09, con: 1.07, vig: 0.12 },  // 白天
  { s: 0.46, r: 0.4, t: 0.85, e: 0.62, sat: 1.12, con: 1.08, vig: 0.2 },   // 夜晚
];
// 电影级调色着色器：Narkowicz ACES 近似曲线（S 形对比 + 高光卷收）+ 饱和度 + 暗角
const FILMIC_GRADE_SHADER = {
  uniforms: {
    tDiffuse: { value: null },
    exposure: { value: 1.0 },
    saturation: { value: 1.1 },
    contrast: { value: 1.05 },
    vignette: { value: 0.14 },
  },
  vertexShader: `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: `
    uniform sampler2D tDiffuse; uniform float exposure, saturation, contrast, vignette; varying vec2 vUv;
    vec3 acesFit(vec3 x) { x = max(vec3(0.0), x); return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }
    void main() {
      vec3 c = texture2D(tDiffuse, vUv).rgb * exposure;
      c = acesFit(c * 1.2) / 0.84;                       // 1.2 对应纯白 1.0 的输出锚点
      float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
      c = mix(vec3(l), c, saturation);                   // 饱和度
      c = (c - 0.5) * contrast + 0.5;                    // 对比度
      vec2 q = vUv - 0.5;
      c *= 1.0 - vignette * smoothstep(0.35, 0.95, length(q) * 1.25); // 暗角
      gl_FragColor = vec4(clamp(c, 0.0, 1.0), 1.0);
    }`,
};
let skyDome, skyMat, sunMesh, stars, hemi, sunLight, moonLight;
let facadeMat, roofMat, glowMats = [];
let facadeNight = 0;
const LAMPS = [];          // 路灯注册表（buildScenery 填充）：{ x, z, a, hx, hz, down?, fallT?, dx?, dz?, v? }
let player, camYaw = 0, camPitch = 0.34, camDist = 8.5, camShake = 0;
const tmpV = null; // created after THREE loads (THREE is loaded as global)

// =====================================================================
//  BUILDING RECORDS（已迁至 city/buildings.js：createBuildings({ DATA, clamp, pointInPoly })）
// =====================================================================
const effH = (b) => (b.alive ? b.h * (1 - 0.24 * b.stage) : 0);
// R46：百度全景实拍店招街道段（signAtlas 16..31 起号/数量）——自由路 富安娜/富华家私/悠优家居/唯听/金大福/聚佛阁，解放路 亿家西门子/天立视，滨江路 铭扬婚庆/滨江茶楼，中华路 名小吃/灯会纪念品/盐都特产/便民药房
const SIGN_ROAD_DEFS = { '自由路': [16, 6], '解放路': [22, 2], '滨江路': [24, 2], '中华路': [26, 4] };
const signRoadSegs = [];
for (const r of DATA.roads) {
  const def = SIGN_ROAD_DEFS[r.n]; if (!def || !r.p) continue;
  for (let i = 0; i + 3 < r.p.length; i += 2) signRoadSegs.push({ x1: r.p[i], z1: r.p[i + 1], x2: r.p[i + 2], z2: r.p[i + 3], base: def[0], count: def[1] });
}
const { buildClusterGeometry, buildAllBuildings, buildClusterMesh, resetBuildingBatches, markClusterDirty, flushDirtyClusters, clusterStats, updateBuildingLOD, withShadowCasters, buildingLodStats, lodEnabled, pieceDamage, collapseFrom, restoreBuilding, pieceStats, pieceInfo } = createClusterGeometry({
  THREE, buildings, effH, terrSample, clamp, hash01, qProfile, getQuality: () => QUALITY, getFacadeMat: () => facadeMat, getRoofMat: () => roofMat, getScene: () => scene, clusters, dirtyClusters, spatialIndex, signRoadSegs,
});

// =====================================================================
//  TEXTURES
// =====================================================================
// （贴图生成函数已迁至 render/textures.js：makeCanvas / makeFacadeTextures / makeGroundTexture / makeSignTexture / makeRoadTexture / makeUrbanTexture）

// ---------------------------------------------------------------------
//  程序化建筑立面材质已迁至 render/facade-material.js：createFacadeMaterial({ THREE, getNight })
//  （FACADE_GLSL_HEAD / FACADE_GLSL_BODY / makeFacadeMaterial 原样迁出）
// ---------------------------------------------------------------------

function makeSign(text, sub, w, h, bg, fg) {
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: makeSignTexture(text, sub, bg, fg), transparent: true, depthWrite: false }));
  sp.scale.set(w, h, 1);
  return sp;
}

// =====================================================================
//  WORLD GEOMETRY HELPERS
// =====================================================================
// pushQuad 已迁至 core/geom.js（import 引入）

// 世界地形/道路/桥梁/隧道/水面/绿地生成已迁至 world/terrain-build.js：createTerrainBuild({...})
const chunkCuller = createChunkCuller(THREE);   // V4.0 B2a：非 caster 拆块的紧致 AABB 相机剔除（每帧 update）
let landmarkLod = null;   // V4.0 B2b：自流井老街远端整体 LOD（与全量 chunk 二选一）
let sampleHouse = null;   // V4.0 A5b：1 栋独立样板楼（默认不入 scene，?a5b=1 或 __zgCtl.sampleHouse.enable() 才显示）
const { LAYER, LAYERED, TN_SEGS, inTunnel, buildGround, buildUrbanGround, buildRoads, buildHospitalRoadworks, buildBridges, buildTunnels, buildWaterRibbon, buildNature, buildC5Structures, getWaterMat, layerClipBias, setLayerBias, getLayerBias } = createTerrainBuild({
  chunkCuller,
  THREE, TERR, DATA, getScene: () => scene, terrSample, drapeCut, BR, getQuality: () => QUALITY, hash01, clamp, waterYFor, WATER_Y,
  makeRoadTexture, makeRoadMaterial, makeGroundTexture, makeGreenTexture, makeUrbanTexture, makeWaterMaterial,
  _buildRibbonGeometry, _buildConformalPolygons, _buildPolygons, _buildWaterRibbon,
});


// 行道树/路灯/车灯已迁至 world/scenery.js：createScenery({...})
const { buildScenery, attachHeadlights, updateCarLights, getLampGlowMat, getLampMeshes, getLampPoolMat, getLampPoolMesh } = createScenery({
  THREE, DATA, LM, TAU, terrSample, groundH, buildingAt, pointInPoly, isInWater: (...a) => isInWater(...a), BR, bridgeDeckAt, TN_SEGS, inTunnel, getQuality: () => QUALITY, getScene: () => scene, getState: () => state, getPlayer: () => player, TIME_MODES, makeCanvas, makeGlowTexture, makeBeamTexture, signAtlas, knockLamp, LAMPS,
});


// 建筑集群几何已迁至 city/cluster-geometry.js：createClusterGeometry({...})
// 原 roofQuad/roofTri/roofBox、buildClusterGeometry、buildClusterMesh、markClusterDirty、flushDirtyClusters 已迁出

// =====================================================================
//  LANDMARKS
// =====================================================================
const glowRefs = []; // emissive-ish materials adjusted at night
// 地标辅助函数（basicGlow / lambert / box / cyl / groundNear / mergeStaticGroup / addLandmarkBase）
// 已迁至 city/landmark-helpers.js：createLandmarkHelpers({...})
let ferrisWheel = null, bigLanterns = [], landmarkGroups = [], pickups = [], rideableDinos = [];

const { basicGlow, lambert, box, cyl, groundNear, mergeStaticGroup, mergeColorLambert, addLandmarkBase } = createLandmarkHelpers({
  THREE, glowRefs, buildingAt, TAU, terrSample, PAD_INFO, LM_R, getScene: () => scene, getLandmarkGroups: () => landmarkGroups, window,
});
const { beamBetween, cylBetween, signPlane, makeChineseRoof, archShellGeo, doubleLambert, nearestRiverAt, riverBankSegs, lmTexMat, PLANK_M, LATTICE_M, WOODWALL_M, STONE_TEX_M } = createLandmarkUtils({
  THREE, DATA, glowRefs, makeSignTexture, makeCanvas, box,
});
// 地标落位台基（addLandmarkBase）与静态合批（mergeStaticGroup）已迁至 city/landmark-helpers.js
// 15 处地标生成已迁至 city/landmarks.js：createLandmarks({...})（buildLandmarkCaideng … buildLandmarkAiye）
// 恐龙/玩家模型构建已迁至 actors/models.js：createActorModels({...})
const { makeDinoModel, spawnRideableDino, makePlayerModel } = createActorModels({ THREE, box, findSpawnNear, groundNear, buildingAt, groundH, TAU, getScene: () => scene, getRideableDinos: () => rideableDinos });
const { buildLandmarkCaideng, buildCaidengPark, buildLandmarkSalt, buildLandmarkShenhai, buildLandmarkDinoMuseum, buildLandmarkFangte, buildLandmarkLanternWorld, buildLandmarkNanhu, buildLandmarkLaoyan, buildLandmarkGov, buildLandmarkWangyemiao, buildLandmarkCldMuseum, buildLandmarkZiliujingOldStreet, buildLandmarkGongjing, buildLandmarkZhangGarden, buildLandmarkAiye, buildLandmarkHospital } = createLandmarks({
  THREE, DATA, LM, TAU, lerp, terrSample, window, setFerrisWheel: (v) => { ferrisWheel = v; },
  makeSign, makeCanvas, makeChineseRoof, signPlane, beamBetween, archShellGeo, doubleLambert,
  basicGlow, lambert, box, cyl, cylBetween, lmTexMat, PLANK_M, LATTICE_M, WOODWALL_M, STONE_TEX_M,
  nearestRiverAt, riverBankSegs, addLandmarkBase, makeDinoModel,
  getScene: () => scene, getLandmarkGroups: () => landmarkGroups, mergeStaticGroup, mergeColorLambert, waterYFor, terrainMeshY,
});



function createPlayer() {
  const model = makePlayerModel();
  scene.add(model);
  player = {
    pos: new THREE.Vector3(0, 0, 0), vy: 0, grounded: true, heading: 0,
    jumpBuf: 0, coyote: 0,   // 跳跃输入缓冲 / 离地宽限
    hp: 100, hpMax: 100, lastHurt: -99,
    model, walkT: 0, moving: 0,
    inCar: null, onDino: null,
    dead: false, deadTimer: 0,
  };
  // spawn near 彩灯公园
  teleportTo(LM[0].x, LM[0].z, true);
}

function findSpawnNear(x, z) {
  let best = null, bd = Infinity;
  for (const cls of [[0, 1], [2], [3]]) {
    for (const r of DATA.roads) {
      if (!cls.includes(r.c)) continue;
      const p = r.p;
      for (let i = 0; i < p.length - 2; i += 2) {
        const d = (p[i] - x) ** 2 + (p[i + 1] - z) ** 2;
        if (d < bd) { bd = d; best = [p[i], p[i + 1], p[i + 2], p[i + 3]]; }
      }
    }
    if (best && bd < 400 * 400) break;
  }
  if (!best) return [x, z, 0];
  const dx = best[2] - best[0], dz = best[3] - best[1];
  const len = Math.hypot(dx, dz) || 1;
  const nx = -dz / len, nz = dx / len;
  for (const off of [5.5, -5.5, 9, -9, 0]) {
    const px = best[0] + nx * off, pz = best[1] + nz * off;
    if (!buildingAt(px, pz)) return [px, pz, Math.atan2(nx * off, nz * off)];
  }
  return [best[0], best[1], 0];
}

function teleportTo(x, z, silent) {
  if (player.inCar) exitCar();
  if (player.onDino) dismountDino();
  const s = findSpawnNear(x, z);
  player.pos.set(s[0], groundH(s[0], s[1]), s[1]);
  player.vy = 0; player.grounded = true;
  const tdx = x - s[0], tdz = z - s[1], tl = Math.hypot(tdx, tdz);
  if (tl > 4) {
    player.heading = Math.atan2(tdx, tdz);
    camYaw = Math.atan2(-tdx, -tdz);
  } else {
    player.heading = s[2] || 0; camYaw = player.heading + Math.PI;
  }
  player.hp = player.hpMax;
  camPitch = 0.34;
  camShake = 0;
  camPos = null;
  if (!silent) toast('已传送 · 位置已更新', 'mint');
}

// =====================================================================
// 车辆/车流已迁至 actors/vehicles.js：createVehicles({...})
const cars = [];
const traffic = [];
const { makeCarModel, spawnCars, buildTraffic, trafficPose, updateTraffic, _crashFx, collidePlayerCar, updateLooseCars, syncCarBatches, carBatchStats, applyCarDamage, carStats } = createVehicles({
  THREE, box, DATA, cars, traffic, getPeds: () => peds, getPlayer: () => player, getScene: () => scene, state, getCamShake: () => camShake, setCamShake: (v) => { camShake = v; }, groundH, buildingAt, clamp, rand, TAU, lerp,
  attachHeadlights, mergeStaticGroup, spawnPuff: (...a) => spawnPuff(...a), hitPeds: (...a) => hitPeds(...a), knockLamp, spawnDebrisBurst: (...a) => spawnDebrisBurst(...a), addScore: (...a) => addScore(...a), toast: (...a) => toast(...a), sfx, LAMPS,
});


// 行人系统已迁至 actors/peds.js：createPeds({...})
const { peds, spawnPeds, writePedMatrices, updatePeds, panicPeds, hitPeds, pedStats } = createPeds({
  THREE, DATA, TAU, groundH, clamp, buildingAt, inTunnel, rand, getCamShake: () => camShake, setCamShake: (v) => { camShake = v; }, getScene: () => scene, isInWater: (...a) => isInWater(...a), cars, traffic, spawnPuff: (...a) => spawnPuff(...a), addScore: (...a) => addScore(...a), sfx, collidePlayerCar,
});

// =====================================================================
//  V2.8 路灯可被撞倒：注册表 LAMPS + 单实例矩阵改写（绕底座倒向撞击方向）
// =====================================================================
const lampDummy = new THREE.Object3D();
const _lq1 = new THREE.Quaternion(), _lq2 = new THREE.Quaternion(), _lAxis = new THREE.Vector3(), _lY = new THREE.Vector3(0, 1, 0);
function knockLamp(x, z, r, vx, vz, spd) {
  if (!LAMPS.length || !getLampMeshes()) return false;
  let any = false;
  const l = Math.hypot(vx, vz) || 1;
  for (let i = 0; i < LAMPS.length; i++) {
    const L = LAMPS[i];
    if (L.down) continue;
    const dx = L.x - x, dz = L.z - z;
    if (dx * dx + dz * dz > r * r) continue;
    L.down = true; L.fallT = 0; L.dx = vx / l; L.dz = vz / l; L.v = spd;
    any = true;
    const ly = L.y !== undefined ? L.y : groundH(L.x, L.z);
    spawnPuff('dust', L.x, ly + 1.0, L.z, 2.0, 0.9, { op: 0.4 });
    spawnDebrisBurst(L.x, ly + 3.2, L.z, 5, [214, 204, 176], 3 + spd * 0.2);
    if (getLampMeshes().halo) { getLampMeshes().halo.setY(i, -999); getLampMeshes().halo.needsUpdate = true; }
    if (getLampPoolMesh()) {
      const arr = getLampPoolMesh().instanceMatrix.array, o = i * 16;
      for (let k = 0; k < 16; k++) arr[o + k] = 0;
      getLampPoolMesh().instanceMatrix.needsUpdate = true;
    }
  }
  if (any) {
    sfx(spd > 8 ? 'boom' : 'thud');
    camShake = Math.max(camShake, Math.min(0.45, spd * 0.03));
    addScore(150);
    state.lampsDown = (state.lampsDown || 0) + 1;
    toast(`撞倒路灯 ×${state.lampsDown}`, 'gold');
  }
  return any;
}
// C8-C：爆炸/坍塌波及范围内的路灯倒伏（街具倒伏）
function blastLamps(x, z, r, power) {
  if (!LAMPS.length || !getLampMeshes()) return 0;
  let n = 0;
  for (let i = 0; i < LAMPS.length; i++) {
    const L = LAMPS[i];
    if (L.down) continue;
    const dx = L.x - x, dz = L.z - z, d = Math.hypot(dx, dz);
    if (d > r) continue;
    const spd = clamp(power / 65, 3, 13) * (1 - 0.45 * (d / r));
    const l = d || 1;
    const ly = L.y !== undefined ? L.y : groundH(L.x, L.z);
    L.down = true; L.fallT = 0; L.dx = dx / l; L.dz = dz / l; L.v = spd;
    spawnPuff('dust', L.x, ly + 0.9, L.z, 2.2, 1.0, { op: 0.42 });
    spawnDebrisBurst(L.x, ly + 2.8, L.z, 5, [214, 204, 176], 3 + spd * 0.2);
    if (getLampMeshes().halo) { getLampMeshes().halo.setY(i, -999); getLampMeshes().halo.needsUpdate = true; }
    if (getLampPoolMesh()) {
      const arr = getLampPoolMesh().instanceMatrix.array, o = i * 16;
      for (let k = 0; k < 16; k++) arr[o + k] = 0;
      getLampPoolMesh().instanceMatrix.needsUpdate = true;
    }
    n++;
    if (n >= 8) break;
  }
  if (n) {
    state.lampsDown = (state.lampsDown || 0) + n;
    addScore(140 * n);
    camShake = Math.max(camShake, 0.2);
    sfx('thud');
  }
  return n;
}
function updateLamps(dt) {
  if (!getLampMeshes() || !LAMPS.length) return;
  let any = false;
  for (let i = 0; i < LAMPS.length; i++) {
    const L = LAMPS[i];
    if (!L.down || L.done) continue;
    L.fallT += dt * (0.62 + Math.min(1.8, L.v * 0.04));
    const p = Math.min(1, L.fallT / 0.9);
    const e = p * p * (3 - 2 * p);
    const ang = 1.5 * e;
    _lAxis.set(L.dz, 0, -L.dx);
    _lq1.setFromAxisAngle(_lAxis, ang);
    _lq2.setFromAxisAngle(_lY, L.a);
    lampDummy.position.set(L.x, L.y !== undefined ? L.y : groundH(L.x, L.z), L.z);
    lampDummy.quaternion.copy(_lq1).multiply(_lq2);
    lampDummy.scale.set(1, 1, 1);
    lampDummy.updateMatrix();
    getLampMeshes().pole.setMatrixAt(i, lampDummy.matrix);
    getLampMeshes().arm.setMatrixAt(i, lampDummy.matrix);
    getLampMeshes().head.setMatrixAt(i, lampDummy.matrix);
    any = true;
    if (p >= 1) L.done = true;
  }
  if (any) {
    getLampMeshes().pole.instanceMatrix.needsUpdate = true;
    getLampMeshes().arm.instanceMatrix.needsUpdate = true;
    getLampMeshes().head.instanceMatrix.needsUpdate = true;
  }
}

function nearestCar(maxDist) {
  let best = null, bd = maxDist * maxDist;
  for (const c of cars) {
    if (c.occupied) continue;
    const d = (c.x - player.pos.x) ** 2 + (c.z - player.pos.z) ** 2;
    if (d < bd) { bd = d; best = c; }
  }
  return best;
}

function enterCar(car) {
  if (player.onDino) dismountDino();
  attachHeadlights(car.model, car.type, true);   // R16 P1：玩家车走共享灯槽，不按换车次数占槽；先挂灯成功再置 occupied
  car.occupied = true; car.speed = 0; car.vx = 0; car.vz = 0; car.steer = 0; car.roll = 0; car.pitch = 0; car.smokeT = 0; car.prevVF = 0;
  player.inCar = car;
  player.model.visible = false;
  player.vy = 0; player.grounded = true; player.jumpBuf = 0; keys[' '] = false;  // 空格是手刹：上车时清掉，避免误触发
  camDist = 13; camPos = null; camClipT = 1;
  toast(`已上车 · ${car.type.name}`, 'gold');
  sfx('honk');
  updateHint();
}
function exitCar() {
  const car = player.inCar; if (!car) return;
  car.occupied = false; car.speed = 0; car.vx = 0; car.vz = 0; car.steer = 0;
  car.model.rotation.set(0, car.heading, 0);
  for (const p of car.model.userData.frontPivots || []) p.rotation.y = 0;
  const fx = Math.sin(car.heading), fz = Math.cos(car.heading);
  let px = car.x + fz * (car.type.w / 2 + 1.2) * -1, pz = car.z - fx * (car.type.w / 2 + 1.2) * -1;
  // try left side first
  px = car.x - fz * (car.type.w / 2 + 1.4); pz = car.z + fx * (car.type.w / 2 + 1.4);
  if (buildingAt(px, pz)) { px = car.x + fz * (car.type.w / 2 + 1.4); pz = car.z - fx * (car.type.w / 2 + 1.4); }
  if (buildingAt(px, pz)) { px = car.x; pz = car.z + 2.4; }
  player.pos.set(px, groundH(px, pz), pz);
  player.inCar = null; player.model.visible = true;
  player.vy = 0; player.grounded = true; player.jumpBuf = 0; keys[' '] = false;  // 下车时不继承手刹按键
  camDist = 8.5; camPos = null; camClipT = 1;
  toast('已下车', '');
  updateHint();
}

// 碎片/特效/投射物/怪物/拾取物已迁至 fx/effects.js：createEffects({...})
const { initDebris, spawnDebris, spawnDebrisBurst, spawnPieceFall, clearPieceDebris, debrisStats, spawnBuildingCollapse, initFx, spawnPuff, spawnFlashLight, spawnExplosionFx, spawnFx, updateFx, spawnDust, initProjectiles, fireProjectile, updateProjectiles, explode, spawnMonster, damageMonster, updateMonsters, spawnPickups, monsters } = createEffects({
  THREE, DATA, LM, TAU, rand, clamp, groundH, buildingAt, getScene: () => scene, getCamera: () => camera, getPlayer: () => player, getCamShake: () => camShake, setCamShake: (v) => { camShake = v; }, getFacadeNight: () => facadeNight, state, getPickups: () => pickups, buildings, bGrid, CELL, effH, groundNear, lambert, cyl, makeCanvas, damageBuilding: (...a) => damageBuilding(...a), hitMarker: (...a) => hitMarker(...a), hurtPlayer: (...a) => hurtPlayer(...a), toast: (...a) => toast(...a), panicPeds, addScore: (...a) => addScore(...a), sfx, blastLamps: (...a) => blastLamps(...a),
});


// 键鼠/触屏输入已迁至 input/controls.js：createInput({...})
const { initInput, setupTouch } = createInput({ $, clamp, sfx, setAudioMuted, state, keys, touch, canvas, helpScreen, getPlayer: () => player, getCamYaw: () => camYaw, setCamYaw: (v) => { camYaw = v; }, getCamPitch: () => camPitch, setCamPitch: (v) => { camPitch = v; }, closeMap: (...a) => closeMap(...a), openMap: (...a) => openMap(...a), pauseGame: (...a) => pauseGame(...a), resumeGame: (...a) => resumeGame(...a), resetMapView: (...a) => resetMapView(...a), zoomMapAt: (...a) => zoomMapAt(...a), cycleTime: (...a) => cycleTime(...a), interact: (...a) => interact(...a), setWeapon: (...a) => setWeapon(...a), shockwave: (...a) => shockwave(...a), toggleWave: (...a) => toggleWave(...a), toggleView: (...a) => toggleView(...a), toggleLookMode: (...a) => toggleLookMode(...a), enableFreeLook: (...a) => enableFreeLook(...a), requestLock: (...a) => requestLock(...a), syncLookClass: (...a) => syncLookClass(...a), toast: (...a) => toast(...a) });

// 玩法动作已迁至 gameplay/actions.js：createActions({...})
const { setWeapon, toggleView, cycleTime, shockwave, interact, makeRiderFigure, mountDino, dismountDino, addScore, resetCombo, damageBuilding, spawnBuildingCollapseStage, destroyBuilding, rebuildNearby, hurtPlayer, respawnPlayer, toggleWave, spawnWave, updateWave, toast, bigBannerShow, hitMarker } = createActions({ $, CELL, LM, TAU, THREE, TIME_MODES, applyTime, bGrid, bigBanner, box, buildClusterMesh, buildingAt, buildings, getCamera: () => camera, clamp, getClock: () => clock, dirtyClusters, effH, enterCar, exitCar, explode, groundH, markClusterDirty, pieceDamage, collapseFrom, spawnPieceFall: (...a) => spawnPieceFall(...a), clearPieceDebris: (...a) => clearPieceDebris(...a), monsters, nearestCar, getPlayer: () => player, rand, getRideableDinos: () => rideableDinos, getScene: () => scene, sfx, spawnBuildingCollapse, spawnDebris, spawnDust, spawnFx, spawnMonster, spawnPuff, state, teleportTo, toastWrap, getCamPos: () => camPos, setCamPos: (v) => { camPos = v; }, getCamClipT: () => camClipT, setCamClipT: (v) => { camClipT = v; }, getCamDist: () => camDist, setCamDist: (v) => { camDist = v; }, getCamShake: () => camShake, setCamShake: (v) => { camShake = v; } });

// =====================================================================
//  CAMERA
// =====================================================================
let camPos = null, camTarget = null, camClipT = 1;
const _v1 = { x: 0, y: 0, z: 0 };
function updateCamera(dt) {
  if (!player) return;
  if (state.debugOrbit) {
    const o = state.debugOrbit;
    camera.position.set(o.x, o.y, o.z);
    camera.lookAt(o.tx, o.ty, o.tz);
    camPos = null;
    return;
  }
  let tx, ty, tz, dist = camDist, minPitch = 0.05;
  if (player.inCar) {
    const car = player.inCar;
    tx = car.x; ty = groundH(car.x, car.z) + 3.2; tz = car.z;
    const want = car.heading + Math.PI;
    let d = want - camYaw;
    while (d > Math.PI) d -= TAU; while (d < -Math.PI) d += TAU;
    camYaw += d * Math.min(1, dt * 3.2);
    camPitch = lerp(camPitch, 0.26, Math.min(1, dt * 2));
    dist = 13 + Math.min(car.speed * 0.08, 4);
  } else if (player.onDino) {
    const d = player.onDino;
    tx = d.x; ty = groundH(d.x, d.z) + 4.4; tz = d.z;
    dist = 16;
  } else {
    tx = player.pos.x; ty = player.pos.y + 2.0; tz = player.pos.z;
  }
  const fps = state.view === 'fps' && !player.inCar && !player.onDino;
  if (fps) {
    ty += 0.42;
    const camY = ty + 0.13;
    // FPS camera: look direction from yaw/pitch; camPitch here = look pitch inverted sign: we keep pitch>0 = looking down
    const lookY = -camPitch;
    camera.position.set(tx, camY, tz);
    const dx = -Math.sin(camYaw) * Math.cos(lookY), dz = -Math.cos(camYaw) * Math.cos(lookY), dy = Math.sin(lookY);
    camera.lookAt(tx + dx * 30, camY + dy * 30, tz + dz * 30);
    camPos = null;
  } else {
    const cp = Math.cos(camPitch), sp = Math.sin(camPitch);
    const ox = Math.sin(camYaw) * cp * dist, oz = Math.cos(camYaw) * cp * dist, oy = sp * dist + 1.2;
    // 相机避障：从角色向相机方向步进，遇到建筑就把镜头拉近
    let wantT = 1;
    for (let t = 1; t >= 0.22; t -= 0.085) {
      const px = tx + ox * t, pz = tz + oz * t, py = Math.max(ty - 0.5, ty + oy * t, terrSample(px, pz) + 0.9);
      const bb = buildingAt(px, pz);
      if (!bb || py > effH(bb) + 1.5) { wantT = t; break; }
      if (t - 0.085 < 0.22) wantT = 0.22;
    }
    camClipT = wantT < 0.99 ? lerp(camClipT || 1, wantT, 0.6) : lerp(camClipT || 1, wantT, 0.12);
    const ct = camClipT;
    const wantX = tx + ox * ct, wantZ = tz + oz * ct;
    const wantY = Math.max(ty - 0.5, ty + oy * ct, terrSample(wantX, wantZ) + 0.9);
    if (!camPos) { camPos = { x: wantX, y: wantY, z: wantZ }; camClipT = 1; }
    const k = Math.min(1, dt * (ct < 0.98 ? 18 : 10));
    camPos.x = lerp(camPos.x, wantX, k); camPos.y = lerp(camPos.y, wantY, k); camPos.z = lerp(camPos.z, wantZ, k);
    // 相机不允许钻进山坡
    const cgy = terrSample(camPos.x, camPos.z) + 0.8;
    if (camPos.y < cgy) camPos.y = cgy;
    camera.position.set(camPos.x, camPos.y, camPos.z);
    camera.lookAt(tx, ty + 1.0, tz);
  }
  // shake
  if (camShake > 0.001) {
    camera.position.x += (Math.random() - 0.5) * camShake * 0.9;
    camera.position.y += (Math.random() - 0.5) * camShake * 0.9;
    camera.position.z += (Math.random() - 0.5) * camShake * 0.9;
    camShake = Math.max(0, camShake - dt * 2.6);
  }
  // fog / sky follow
  if (skyDome) skyDome.position.copy(camera.position);
  if (skyMat) skyMat.uniforms.uTime.value = clock.elapsed;
  if (sunLight) {
    const px = player.pos.x, pz = player.pos.z, pgy = terrSample(px, pz);
    const sd = skySunDir;
    sunLight.position.set(px + sd[0] * 420, pgy + Math.max(140, sd[1] * 420), pz + sd[2] * 420);
    sunLight.target.position.set(px, pgy, pz);
    sunLight.target.updateMatrixWorld();
  }
}
let skySunDir = [0, 1, 0];

// =====================================================================
//  SKY / TIME
//  天空参考《守护软件园》(Raytto/shrjy) render/sky.js 的分层思路：
//  渐变天空 + 太阳/月亮光晕 + 程序化云层 + 星空 + 地平线雾化
// =====================================================================
const SKY_FRAG = `
uniform vec3 uTop, uHorizon, uBottom, uSunCol, uCloudLit, uCloudDark, uHaze;
uniform vec3 uSunDir;
uniform float uNight, uTime, uSunVis, uCloudAmt;
varying vec3 vDir;
float sHash(vec2 p){ vec3 q = fract(vec3(p.xyx) * vec3(0.1031, 0.103, 0.0973)); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float sNoise(vec2 x){ vec2 p = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f); return mix(mix(sHash(p), sHash(p + vec2(1., 0.)), f.x), mix(sHash(p + vec2(0., 1.)), sHash(p + 1.), f.x), f.y); }
float sFbm(vec2 x){ mat2 m = mat2(0.8, 0.6, -0.6, 0.8); float v = 0.53 * sNoise(x); x = m * x * 2.1; v += 0.27 * sNoise(x); x = m * x * 2.23; v += 0.14 * sNoise(x); x = m * x * 2.35; v += 0.06 * sNoise(x); return v; }
void main(){
  vec3 d = normalize(vDir);
  float h = d.y;
  vec3 sky = mix(uHorizon, uTop, pow(clamp(h, 0.0, 1.0), 0.52));
  sky = mix(sky, uBottom, smoothstep(0.0, -0.16, h));
  vec3 sd3 = normalize(uSunDir);
  float sd = max(dot(d, sd3), 0.0);
  float md = max(dot(d, normalize(vec3(-sd3.x, max(0.12, abs(sd3.y)), -sd3.z))), 0.0);
  // sun halo + disc
  sky += uSunCol * (0.22 * pow(sd, 9.0) + 0.5 * pow(sd, 70.0) + 1.1 * pow(sd, 620.0)) * uSunVis;
  float sunDisc = smoothstep(0.99938, 0.99972, sd) * smoothstep(-0.04, 0.03, sd3.y);
  sky = mix(sky, vec3(1.0, 0.96, 0.86) * 1.45, sunDisc * (0.35 + 0.65 * uSunVis));
  // moon (at night, opposite the sun in azimuth)
  float moonDisc = smoothstep(0.99905, 0.99945, md) * uNight;
  float moonHalo = pow(md, 340.0) * 0.5 + pow(md, 36.0) * 0.12;
  sky += vec3(0.55, 0.68, 0.95) * moonHalo * uNight;
  sky = mix(sky, vec3(0.88, 0.94, 1.0), moonDisc * 0.92);
  // stars
  if (uNight > 0.02) {
    vec2 sp = d.xz / (0.52 + h) * 236.0;
    vec2 cell = floor(sp);
    float rnd = sHash(cell + 7.0);
    float star = step(0.9915, rnd) * (1.0 - smoothstep(0.02, 0.22, length(fract(sp) - 0.5)));
    float tw = 0.72 + 0.28 * sin(uTime * 1.9 + rnd * 680.0);
    sky += vec3(0.78, 0.89, 1.0) * star * tw * uNight * smoothstep(0.015, 0.26, h);
  }
  // procedural clouds on a virtual dome plane
  if (h > 0.002 && uCloudAmt > 0.01) {
    vec2 cp = (d.xz + vec2(0.14, 0.08)) / (h + 0.16) * 1.35 + vec2(uTime * 0.0045, uTime * 0.0018);
    float f = sFbm(cp);
    float fluff = sFbm(cp + sd3.xz * 0.18);
    float cover = smoothstep(0.47, 0.70, f + 0.06 * sNoise(cp * 4.7));
    float rim = smoothstep(0.0, 0.22, f - fluff + 0.1);
    vec3 ccol = mix(uCloudDark, uCloudLit, rim + 0.35 * pow(sd, 6.0) * uSunVis);
    ccol += vec3(0.9, 0.75, 0.55) * 0.25 * pow(sd, 18.0) * uSunVis;
    float fade = smoothstep(0.002, 0.17, h);
    sky = mix(sky, ccol, cover * fade * uCloudAmt * 0.9);
  }
  // horizon haze band
  sky = mix(sky, uHaze, (1.0 - smoothstep(0.0, 0.11, abs(h))) * 0.32);
  gl_FragColor = vec4(sky, 1.0);
}`;
function buildSky() {
  skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: {
      uTop: { value: new THREE.Color() }, uHorizon: { value: new THREE.Color() }, uBottom: { value: new THREE.Color() },
      uSunCol: { value: new THREE.Color() }, uCloudLit: { value: new THREE.Color() }, uCloudDark: { value: new THREE.Color() },
      uHaze: { value: new THREE.Color() }, uSunDir: { value: new THREE.Vector3(0, 1, 0) },
      uNight: { value: 0 }, uTime: { value: 0 }, uSunVis: { value: 1 }, uCloudAmt: { value: 1 },
    },
    vertexShader: 'varying vec3 vDir; void main(){ vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: SKY_FRAG,
  });
  skyDome = new THREE.Mesh(new THREE.SphereGeometry(9000, 40, 20), skyMat);
  skyDome.userData.zgExcludeMatId = true;   // B4 material-id pass：天空不参与 ID 写入
  skyDome.frustumCulled = false; skyDome.renderOrder = -10;
  scene.add(skyDome);
  sunMesh = null; stars = null;
}

function ensureMsaaResolve() {
  if (msaaResolve || !msaaSupported || !composer) return msaaResolve;
  const w = window.innerWidth, h = window.innerHeight, pr = renderer.getPixelRatio();
  msaaResolve = createMsaaResolvePass({
    THREE, getScene: () => scene, getCamera: () => camera, samples: MSAA_SAMPLES,
    width: Math.max(1, Math.round(w * pr)), height: Math.max(1, Math.round(h * pr)), getStrength: () => resolveStrength,
  });
  msaaResolve.pass.enabled = false;
  composer.insertPass(msaaResolve.pass, 1);   // renderPass 之后、Bloom 之前
  return msaaResolve;
}
function applyMsaaForQuality() {
  const p = qProfile(QUALITY);
  const want = !!(msaaSupported && postAllowed && p.post && msaaOption !== 'off' && (msaaOption === 'on' || p.msaa > 0));
  if (want && !msaaResolve && composer) ensureMsaaResolve();
  const active = !!(want && msaaResolve);
  if (msaaResolve) msaaResolve.pass.enabled = active;
  if (renderPass) renderPass.enabled = !active;
  msaaActive = active;
  if (msaaResolve) resizePostFX();
  return active;
}
function initPostFX(params) {
  const ok = !!THREE.EffectComposer && !!THREE.RenderPass && !!THREE.UnrealBloomPass && !!THREE.ShaderPass && !!THREE.FXAAShader;
  const qp = qProfile(QUALITY);
  postAllowed = params.get('post') !== '0';
  postEnabled = ok && postAllowed && qp.post;
  if (!ok) { if (postAllowed) console.warn('后处理模块缺失，已回退到直接渲染'); return; }
  // V4.5 B6：默认高画质档启用 samples=4 的 MSAA + 自写 resolve；?msaa=0 回退旧 RenderPass（独立验收/回滚），
  // ?msaa=4 可强制开启（测试用），?resolve=0 仅关闭选择性 resolve（保留硬件 MSAA 做 A/B）。
  msaaOption = params.get('msaa') === '0' ? 'off' : params.get('msaa') === '4' ? 'on' : 'auto';
  resolveStrength = params.get('resolve') === '0' ? 0 : 0.30;
  let maxSamples = 0;
  try { maxSamples = (renderer.capabilities && renderer.capabilities.maxSamples) || 0; } catch (e) { maxSamples = 0; }
  msaaSupported = maxSamples >= MSAA_SAMPLES;
  window.__zgMsaaCap = { maxSamples, samples: MSAA_SAMPLES, supported: msaaSupported };
  const w = window.innerWidth, h = window.innerHeight, pr = renderer.getPixelRatio();
  composer = new THREE.EffectComposer(renderer);
  renderPass = new THREE.RenderPass(scene, camera);
  composer.addPass(renderPass);
  applyMsaaForQuality();   // 仅高画质档/强制开启时惰性创建 MSAA RT + resolve pass（低/中档不占离屏内存）
  bloomPass = new THREE.UnrealBloomPass(new THREE.Vector2(w, h), qp.bloom, POSTFX_DEFAULT.radius, POSTFX_DEFAULT.threshold);
  composer.addPass(bloomPass);
  gradePass = new THREE.ShaderPass(FILMIC_GRADE_SHADER);
  gradePass.uniforms.exposure.value = POSTFX_DEFAULT.exposure;
  gradePass.uniforms.saturation.value = POSTFX_DEFAULT.sat;
  gradePass.uniforms.contrast.value = POSTFX_DEFAULT.con;
  gradePass.uniforms.vignette.value = POSTFX_DEFAULT.vig;
  composer.addPass(gradePass);
  fxaaPass = new THREE.ShaderPass(THREE.FXAAShader);
  fxaaPass.material.uniforms.resolution.value.set(1 / (w * pr), 1 / (h * pr));
  fxaaPass.enabled = qp.fxaa;
  composer.addPass(fxaaPass);
  resizePostFX();
}
function resizePostFX() {
  if (!composer) return;
  composer.setSize(window.innerWidth, window.innerHeight);
  const pr = renderer.getPixelRatio();
  if (fxaaPass) fxaaPass.material.uniforms.resolution.value.set(1 / (window.innerWidth * pr), 1 / (window.innerHeight * pr));
  if (msaaResolve) msaaResolve.setSize(Math.round(window.innerWidth * pr), Math.round(window.innerHeight * pr));
}
function togglePostFX() {
  if (!composer) return;
  postEnabled = !postEnabled;
  const b = $('btnPausePost');
  if (b) b.textContent = '后处理：' + (postEnabled ? '开' : '关');
  toast('后处理（Bloom / ACES / FXAA / MSAA）：' + (postEnabled ? '已开启' : '已关闭'), '');
}

function applyTime() {
  const T = TIME_MODES[state.timeIdx];
  const u = skyMat.uniforms;
  u.uTop.value.setHex(T.top); u.uHorizon.value.setHex(T.horizon); u.uBottom.value.setHex(T.bottom);
  u.uSunCol.value.setHex(T.sun); u.uCloudLit.value.setHex(T.cloudLit); u.uCloudDark.value.setHex(T.cloudDark);
  u.uHaze.value.setHex(T.haze); u.uSunDir.value.set(...T.sunDir);
  u.uNight.value = T.night; u.uSunVis.value = T.sunVis; u.uCloudAmt.value = T.cloudAmt;
  scene.fog.color.setHex(T.fog);
  scene.fog.near = T.near; scene.fog.far = T.far;
  renderer.setClearColor(T.horizon);
  if (bloomPass && gradePass) {
    const P = POSTFX_MODES[state.timeIdx] || POSTFX_MODES[0];
    bloomPass.strength = P.s; bloomPass.radius = P.r; bloomPass.threshold = P.t;
    gradePass.uniforms.exposure.value = P.e;
    gradePass.uniforms.saturation.value = P.sat;
    gradePass.uniforms.contrast.value = P.con;
    gradePass.uniforms.vignette.value = P.vig;
  }
  sunLight.color.setHex(T.sun); sunLight.intensity = T.sunI * LEGACY_LIGHT_SCALE;
  hemi.color.setHex(T.skyH); hemi.groundColor.setHex(T.groundH); hemi.intensity = T.hemiI * LEGACY_LIGHT_SCALE;
  skySunDir = T.sunDir;
  // 建筑立面 shader 的夜灯
  facadeNight = T.winNight;
  if (facadeMat.userData.shader) facadeMat.userData.shader.uniforms.uNight.value = T.winNight;
  if (roofMat.userData.shader) roofMat.userData.shader.uniforms.uNight.value = T.winNight;
  // glow materials
  for (const g of glowRefs) {
    if (g.kind === 'glow') {
      g.mat.color.copy(g.base).multiplyScalar(0.75 + 0.45 * T.lamp);
    } else if (g.kind === 'lamp') {
      g.mat.emissiveIntensity = g.baseI * T.lamp;
    }
  }
  if (typeof getLampGlowMat() !== 'undefined' && getLampGlowMat()) getLampGlowMat().opacity = clamp((T.night - 0.15) * 1.25, 0, 0.95);
  // 夜间照明强度：白天 0，黄昏 0.5，夜晚 1（路灯光斑 + 车辆前照灯）
  const nightLamp = T.night >= 0.5 ? 1 : (T.night > 0.15 ? 0.5 : 0);
  if (getLampPoolMat()) getLampPoolMat().opacity = 0.3 * nightLamp;
  if (getLampPoolMesh()) getLampPoolMesh().visible = nightLamp > 0;
  updateCarLights();
  if (shadowCache) shadowCache.markDirty('time');
  document.body.style.background = '#' + T.fog.toString(16).padStart(6, '0');
}

// HUD / 小地图 / 大地图已迁至 ui/hud.js：createHud({...})
const { renderBigMap, buildBigMapScreen, initMinimap, drawMinimap, updateHUD, refreshAreaName, updateHint, mapView, clickablePOIs, zoomMapAt, resetMapView } = createHud({ DATA, LM, TAU, clamp, makeCanvas, $, getPlayer: () => player, cars, monsters, getPickups: () => pickups, TIME_MODES, state, nearestCar, getRideableDinos: () => rideableDinos, closeMap, teleportTo, getCamYaw: () => camYaw });

// 逐帧更新已迁至 gameplay/update.js：createUpdate({...})
const { getMoveInput, updatePlayer, animateDino, firePulse, fireRocket, getAimDir, getShotDir, getShotOrigin, updateCar, updateDinos, isInWater, updatePickups, updateAmbient, updateGame } = createUpdate({ DATA, THREE, addScore, buildingAt, cliffAt, getCamShake: () => camShake, setCamShake: (v) => { camShake = v; }, getCamYaw: () => camYaw, clamp, collidePlayerCar, applyCarDamage, damageBuilding, resetCombo, respawnPlayer, fireProjectile, flushDirtyClusters, getWaterMat, groundH, keys, lerp, getPickups: () => pickups, rand, getRideableDinos: () => rideableDinos, sfx, spawnDebrisBurst, spawnPuff, state, toast, touch, traffic, updateCarLights, updateFx, updateLamps, updateLooseCars, updateMonsters, updatePeds, updateProjectiles, updateTraffic, updateWave, getPlayer: () => player, getCamera: () => camera, getClock: () => clock, getFerrisWheel: () => ferrisWheel, pointInPoly, rebuildNearby });

// =====================================================================
//  FLOW: START / PAUSE / MAP / LOAD
// =====================================================================
function syncLookClass() {
  document.body.classList.toggle('freelook', !!(state.freeLook && state.mode === 'play' && !state.isTouch));
}
function enableFreeLook(silent) {
  if (state.freeLook) return;
  state.freeLook = true; state.lockFails = 0;
  if (document.pointerLockElement) { state.ignoreUnlock = true; document.exitPointerLock(); }
  syncLookClass();
  if (!silent && state.mode === 'play') toast('已切换自由鼠标视角：直接移动鼠标转视角 · 左键开火 · 右键拖拽亦可 · 按 R 切回指针锁定', 'mint');
}
function toggleLookMode() {
  if (state.isTouch) return;
  if (state.freeLook) {
    state.freeLook = false; state.lockFails = 0;
    state.ignoreUnlock = true; if (document.pointerLockElement) document.exitPointerLock();
    syncLookClass();
    requestLock();
    toast('鼠标视角：指针锁定 · 点击画面锁定鼠标', '');
  } else {
    enableFreeLook(true);
    toast('鼠标视角：自由模式 · 移动鼠标即转视角（无需锁定），按 R 切回', 'mint');
  }
}
// V3.8.2 C①：无头自动化（puppeteer/HeadlessChrome/URL 带 nolock=1）不请求指针锁，
// 否则无头 Chrome 会用 Windows ClipCursor 把系统鼠标裁进无头窗口矩形并移到中心（用户实机确认）
const NO_LOCK = navigator.webdriver === true || /HeadlessChrome/.test(navigator.userAgent) || new URLSearchParams(location.search).has('nolock');
function requestLock() {
  if (state.isTouch || state.freeLook || NO_LOCK) return;
  try { const p = canvas.requestPointerLock(); if (p && p.catch) p.catch(() => {}); } catch (e) {}
}
function startGame() {
  initAudio();
  startScreen.hidden = true;
  hud.hidden = false;
  state.mode = 'play';
  state.lockFails = 0;
  if (state.isTouch) $('touchUI').hidden = false;
  applyTime();
  requestLock();
  syncLookClass();
  if (NO_LOCK) enableFreeLook(true);   // V3.8.2 C①：自动化环境直接走自由视角，不启看门狗、不锁鼠标
  else setTimeout(() => {
    // 看门狗：有些内嵌浏览器会静默忽略 requestPointerLock（不报错也不锁定）→ 900ms 后仍未锁定则自动进入自由鼠标视角
    if (state.mode === 'play' && !state.locked && !state.freeLook && !state.isTouch && !document.pointerLockElement) enableFreeLook(false);
  }, 900);
  refreshAreaName();
  toast('欢迎来到盐都 · 点击画面锁定鼠标，按 J 开启守城挑战', 'gold');
  bigBannerShow('守护盐都', '自贡 · 盐都 · 恐龙 · 彩灯', 2.2);
}
function pauseGame() {
  if (state.mode !== 'play') return;
  state.mode = 'pause';
  keys.fire = false; keys.lookDrag = false;
  for (const k in keys) keys[k] = false;
  $('pauseInfo').innerHTML = `破坏积分 <b>${state.score}</b> · 已拆建筑 <b>${state.destroyed}</b> · 彩灯 <b>${state.lanterns}/${state.lanternTotal}</b><br>地图数据 © OpenStreetMap contributors · © Overture Maps Foundation（ODbL 1.0；含 Esri / Microsoft / Google / USGS / East Asian 2023 / BTN ign.es / OGL Vancouver）· 建筑高度 CMAB v2 / CBMF v2（CC BY 4.0）· 完整第三方来源与许可见随仓库分发的 DATA_LICENSE.md（<a href="https://opendatacommons.org/licenses/odbl/1-0/" target="_blank" rel="noopener">ODbL 1.0</a> / <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener">CC BY 4.0</a>）`;
  const lookBtn = $('btnPauseLook'); if (lookBtn) lookBtn.textContent = '鼠标视角：' + (state.freeLook ? '自由' : '指针锁定');
  pauseScreen.hidden = false;
  $('touchUI').hidden = true;
  syncLookClass();
  if (document.pointerLockElement) { state.ignoreUnlock = true; document.exitPointerLock(); }
}
function resumeGame() {
  pauseScreen.hidden = true;
  state.mode = 'play';
  state.lockFails = 0;
  if (state.isTouch) $('touchUI').hidden = false;
  requestLock();
  syncLookClass();
  clock && (clock.last = performance.now());
  lastFrame = performance.now();
}
function openMap() {
  if (state.mode === 'pause') { state.mapOpenFrom = 'pause'; pauseScreen.hidden = true; }
  else if (state.mode === 'play') { state.mapOpenFrom = 'play'; state.ignoreUnlock = true; if (document.pointerLockElement) document.exitPointerLock(); }
  else if (state.mode !== 'start') return;
  else state.mapOpenFrom = 'start';
  state.mode = 'map';
  keys.fire = false; keys.lookDrag = false;
  for (const k in keys) keys[k] = false;
  syncLookClass();
  buildBigMapScreen();
  mapScreen.hidden = false;
  $('touchUI').hidden = true;
}
function closeMap() {
  mapScreen.hidden = true;
  if (state.mapOpenFrom === 'start') { state.mode = 'start'; return; }
  if (state.mapOpenFrom === 'pause') { state.mode = 'pause'; pauseScreen.hidden = false; return; }
  state.mode = 'play';
  if (state.isTouch) $('touchUI').hidden = false;
  requestLock();
  syncLookClass();
  lastFrame = performance.now();
}

// =====================================================================
//  MAIN LOOP
// =====================================================================
const FROZEN = new URLSearchParams(location.search).has('freeze');   // V3.8.2 S1 调试：冻结全部动态内容（车流/行人/水面/云/时间），仅用于闪烁探针
let lastFrame = 0;
function loop(now) {
  requestAnimationFrame(loop);
  const rawDt = (now - lastFrame) / 1000;
  let dt = Math.min(0.05, rawDt);
  if (!(dt > 0)) dt = 0.016;
  lastFrame = now;
  if (!FROZEN) clock.elapsed += dt;
  // V3.8.1 HUD fps 用未截断的真实 rAF 间隔（此前 dt 截断在 0.05 → 实测 <20 fps 恒显 20）
  if (rawDt > 0 && rawDt < 2) { state.frameAcc += rawDt; state.frameCnt++; if (state.frameAcc >= 0.5) { state.fps = state.frameCnt / state.frameAcc; state.frameAcc = 0; state.frameCnt = 0; } }

  if (!FROZEN) { if (state.mode === 'play') updateGame(dt); else { updateFx(dt); } }
  updateCamera(dt);
  if (state.debugJitter) {   // V3.8.2 S1 调试：相机微抖动（世界坐标米；旧口径，保留兼容）
    camera.position.x += state.debugJitter[0]; camera.position.y += state.debugJitter[1]; camera.position.z += state.debugJitter[2];
    camera.updateMatrixWorld(true);
  }
  if (state.debugJitterPx) {   // V4.0 A6-1 探针 v3 屏幕空间口径（R19 P2-3）：纯旋转，使整屏等效位移固定像素（无视差）
    const k = 2 * Math.tan((camera.fov * Math.PI / 180) / 2) / Math.max(1, renderer.domElement.height || window.innerHeight);
    const px = state.debugJitterPx, q = new THREE.Quaternion();
    if (px[0]) { q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), -px[0] * k); camera.quaternion.multiply(q); }
    if (px[1]) { q.setFromAxisAngle(new THREE.Vector3(1, 0, 0), px[1] * k); camera.quaternion.multiply(q); }
    camera.updateMatrixWorld(true);
  }
  if (state.debugTop && player) {
    const tp = groundH(player.pos.x, player.pos.z);
    camera.position.set(player.pos.x + 150, tp + 330, player.pos.z + 300);
    camera.lookAt(player.pos.x, tp, player.pos.z - 80);
  }
  if (!FROZEN) updateAmbient(dt);
  updateBuildingLOD(camera);   // V4.0 B2b：建筑 tile 距离 LOD（主 pass 切换；阴影 pass 由 withShadowCasters 恢复全量 caster）
  chunkCuller.update(camera);   // V4.0 B2a：先于渲染更新非 caster 拆块可见性（caster 块不在此列表）
  if (landmarkLod) {
    if (!lodEnabled()) landmarkLod.lodMesh.visible = false;
    else {
      const cp = camera.position, lim2 = landmarkLod.dist * landmarkLod.dist;
      let near = false;
      for (let i = 0; i < landmarkLod.boxes.length; i++) {
        const b = landmarkLod.boxes[i];
        const dx = cp.x < b.min.x ? b.min.x - cp.x : cp.x > b.max.x ? cp.x - b.max.x : 0;
        const dy = cp.y < b.min.y ? b.min.y - cp.y : cp.y > b.max.y ? cp.y - b.max.y : 0;
        const dz = cp.z < b.min.z ? b.min.z - cp.z : cp.z > b.max.z ? cp.z - b.max.z : 0;
        if (dx * dx + dy * dy + dz * dz <= lim2) { near = true; break; }
      }
      if (near) landmarkLod.lodMesh.visible = false;
      else {
        landmarkLod.lodMesh.visible = true;
        for (let i = 0; i < landmarkLod.chunks.length; i++) landmarkLod.chunks[i].visible = false;
      }
    }
  }
  syncCarBatches();   // V4.0 B1：车辆 InstancedMesh 批次增量同步（仅变化实例局部上传）
  if (player) player.model.visible = !player.inCar && !player.onDino && !(state.view === 'fps' && !player.inCar && !player.onDino) && state.mode !== 'start';
  if (state.mode === 'play' || state.mode === 'pause' || state.mode === 'map') updateHUD(dt);
  const shadowFrame = !!(shadowCache && shadowCache.tick(dt));
  renderer.info.reset();
  if (postEnabled && composer) composer.render(); else renderer.render(scene, camera);
  perfWindow.push({ calls: renderer.info.render.calls, tris: renderer.info.render.triangles, shadow: shadowFrame });
  if (perfWindow.length > PERF_WINDOW_N) perfWindow.shift();
}

// =====================================================================
//  BOOTSTRAP / LOADING
// =====================================================================
function setLoad(pct, text) {
  $('loadFill').style.width = pct + '%';
  $('loadText').textContent = `${text || '正在构建盐都 3D 场景'} ${Math.round(pct)}%`;
}

async function boot() {
  const params = new URLSearchParams(location.search);
  window.__probe = params.has('probe');
  setLoad(3, '正在解析自贡路网数据');
  await tick();

  renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.outputColorSpace = THREE.LinearSRGBColorSpace;   // V4.5 2.5b：保持 r128 线性输出观感
  try { const gl = renderer.getContext(); const dbg = gl.getExtension('WEBGL_debug_renderer_info'); window.__zgGPU = dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : ''; } catch (e) { window.__zgGPU = ''; }
  let qInit = params.get('q');
  if (!qInit || !/^(low|mid|high)$/.test(qInit)) { try { qInit = localStorage.getItem('zg_quality'); } catch (e) { qInit = null; } }
  if (!qInit || !/^(low|mid|high)$/.test(qInit)) qInit = autoQuality(window.__zgGPU || '');
  QUALITY = qInit;
  const qp0 = qProfile(QUALITY);
  renderer.setPixelRatio(qp0.pr);
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.setClearColor(0x142032);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.info.autoReset = false;   // 累计整帧（含后处理 pass）draw calls，perf() 读取前每帧 reset
  scene = new THREE.Scene();
  window.__zgSceneRef = scene;   // V3.8.2 S2：供 tools/check-ground.mjs 遍历场景
  scene.fog = new THREE.Fog(0xd08a6c, 240, 2500);
  camera = new THREE.PerspectiveCamera(62, window.innerWidth / window.innerHeight, 1.0, 12000);   // V3.8.2 S1：near 0.25→1.0 / far 26000→12000，深度精度提升约 8 倍（雾远 ≤3600 m，不影响可见范围）
  camera.position.set(0, 30, 60);
  clock = { elapsed: 0 };
  initPostFX(params);

  hemi = new THREE.HemisphereLight(0x9aa6de, 0x5c5046, 0.7 * LEGACY_LIGHT_SCALE);
  scene.add(hemi);
  sunLight = new THREE.DirectionalLight(0xffb25c, 0.95 * LEGACY_LIGHT_SCALE);
  sunLight.position.set(-200, 600, 300);
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.set(qp0.shadow, qp0.shadow);
  sunLight.shadow.camera.left = -170; sunLight.shadow.camera.right = 170;
  sunLight.shadow.camera.top = 170; sunLight.shadow.camera.bottom = -170;
  sunLight.shadow.camera.near = 20; sunLight.shadow.camera.far = 1000;
  sunLight.shadow.bias = -0.0007;
  scene.add(sunLight);
  scene.add(sunLight.target);
  shadowCache = createShadowCache({ getRenderer: () => renderer, getPlayer: () => player, getState: () => state });
  shadowCache.init();   // 关闭每帧阴影重绘（autoUpdate=false），由 loop 内 tick 脏标记触发 needsUpdate
  // V4.0 B2b：r128 阴影 pass 与主 pass 共用 visible；LOD tile 在全量 caster 恢复后渲染阴影，保证阴影区 A/B 不变
  if (renderer.shadowMap && typeof renderer.shadowMap.render === 'function') {
    const origShadowRender = renderer.shadowMap.render.bind(renderer.shadowMap);
    renderer.shadowMap.render = function (lights, sc, cam) {
      return withShadowCasters(() => origShadowRender(lights, sc, cam));
    };
  }

  window.addEventListener('resize', () => {
    renderer.setSize(window.innerWidth, window.innerHeight);
    resizePostFX();
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
  });

  // textures & materials
  facadeMat = makeFacadeMaterial();
  roofMat = tagMaterial(new THREE.MeshLambertMaterial({ vertexColors: true }), MATERIAL_IDS.ROOF);
  setLoad(10, '正在组装天空与地面');
  await tick();
  window.__zgPads = PAD_MODE === 'runtime' ? applyLandmarkPadsRuntime() : PAD_MODE === 'data' ? applyLandmarkPadsFromData() : 0;
  window.__zgPadMode = PAD_MODE;
  window.__zgPadClusters = PAD_CLUSTERS.map((c) => ({ x: c.x, z: c.z, r: c.r, base: c.base, ids: c.members.map((m) => m.id) }));   // 地标台地（须在 buildGround 之前）
  buildSky();
  buildGround();
  buildUrbanGround(); // V3.7 建成区地表铺装罩面（建筑 / 道路覆盖格）
  setLoad(16, '正在铺设 {n} 条道路'.replace('{n}', DATA.roads.length));
  await tick();
  buildBridges(); // 先登记桥面段，buildRoads / buildNature 的贴地要素才能避开桥面投影
  buildRoads();
  buildHospitalRoadworks(); // R47：医院/十字口环岛 + 主干道路缘/抬高人行道 + 院区前庭
  buildTunnels();
  setLoad(28, '正在注入釜溪河与公园绿地');
  await tick();
  buildNature();
  buildC5Structures(); // C5：山坡道路堡坎/梯坎（按 terrainHi 实时采样）
  setLoad(38, '正在计算 {n} 栋建筑'.replace('{n}', DATA.buildings.length));
  await tick();
  prepareBuildings();
  setLoad(42, '正在种植行道树与架设路灯');
  await tick();
  buildScenery();
  setLoad(46, '正在堆叠盐都楼群 0%');
  await tick();
  // V4.0 B1：建筑基础几何按 tile 合并（72 m cell 分桶、每栋 index 区间可局部隐藏/恢复），损伤用 72 m cell overlay
  setLoad(50, '正在合并盐都楼群 0%');
  await tick();
  buildAllBuildings();
  setLoad(80, `正在合并盐都楼群 100%（${clusterStats().baseTiles} tile / ${clusterStats().buildingCells} cell）`);
  await tick();
  setLoad(82, '正在点亮彩灯与地标');
  await tick();
  buildLandmarkCaideng(LM[0]);
  buildCaidengPark(LM[0]);
  buildLandmarkSalt(LM[1]);
  buildLandmarkShenhai(LM[2]);
  buildLandmarkDinoMuseum(LM[3]);
  buildLandmarkFangte(LM[4]);
  buildLandmarkLanternWorld(LM[5]);
  buildLandmarkNanhu(LM[6]);
  buildLandmarkLaoyan(LM[7]);
  buildLandmarkGov(LM[8]);
  buildLandmarkGongjing(LM[9]);
  buildLandmarkZhangGarden(LM[10]);
  buildLandmarkAiye(LM[11]);
  buildLandmarkWangyemiao(LM[12]);
  buildLandmarkCldMuseum(LM[13]);
  buildLandmarkZiliujingOldStreet(LM[14]);
  buildLandmarkHospital(LM[15]);
  // B4 P3-R29-1：地标不透明材质补打 LANDMARK id（让 ID pass 覆盖 QA 可细分；透明光效仍不参与）
  let landmarkTagged = 0;
  for (const e of landmarkGroups) {
    const g = e && e.group; if (!g) continue;
    g.traverse((o) => {
      if (!o.isMesh) return;
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      for (const m of mats) {
        if (!m || (m.userData && m.userData.zgMatId)) continue;
        if (m.transparent || m.depthWrite === false) continue;
        tagMaterial(m, MATERIAL_IDS.LANDMARK);
        landmarkTagged++;
      }
    });
  }
  window.__zgLandmarkTag = { materials: landmarkTagged, groups: landmarkGroups.length };
  // V4.0 B2 收口：自流井老街合并网格按空间拆块（同格多材质合并为 1 个多材质 Mesh，紧致 AABB 相机剔除）
  if (chunkingEnabled()) {
    const zg = landmarkGroups.find((e) => e && e.lm && e.lm.id === 'zilaostreet');
    if (zg && zg.group) {
      const zs = chunkStaticGroup(THREE, zg.group, { nx: 4, nz: 3, src: 'LM:zilaostreet', culler: chunkCuller });
      if (zs) {
        window.__zgLandmarkChunkStat = zs;
        if (window.__zgChunkStat) window.__zgChunkStat.cullers = chunkCuller && chunkCuller.count ? chunkCuller.count() : 0;
      }
      // V4.0 B2b：远端 LOD（相机距任一全量 chunk > 160 m 时整体切单 Mesh 代理，近处恢复全量分块）
      const houses = zg.group.userData && zg.group.userData.zgOldStreetHouses;
      const lodMesh = buildHouseLodMesh(THREE, houses, { name: 'LM:zilaostreet~lod' });
      if (lodMesh) {
        zg.group.add(lodMesh);
        zg.group.updateMatrixWorld(true);
        const chunks = zg.group.children.filter((o) => o && o.userData && o.userData.zgChunk);
        const boxes = chunks.map((m) => m.geometry.boundingBox.clone().applyMatrix4(m.matrixWorld));
        landmarkLod = { chunks, lodMesh, boxes, dist: 160 };
        window.__zgLandmarkLodStat = { houses: (houses || []).length, lodTris: lodMesh.userData.zgLod.tris, chunks: chunks.length, dist: 160 };
      }
    }
  }
  // rideable dinos
  spawnRideableDino(LM[0].x, LM[0].z, '盐都霸王龙');
  spawnRideableDino(LM[3].x, LM[3].z, '恐龙博物馆霸王龙');
  spawnRideableDino(LM[4].x, LM[4].z, '方特霸王龙');
  setLoad(90, '正在停放街车与放置彩灯');
  await tick();
  initDebris();
  initFx();
  initProjectiles();
  spawnCars();
  spawnPeds();
  spawnPickups();
  createPlayer();
  initMinimap();
  setLoad(96, '正在绘制盐都地图');
  await tick();
  renderBigMap();
  setLoad(98, '正在校对时间与光照');
  await tick();
  state.timeIdx = params.has('time') ? clamp(parseInt(params.get('time')) || 0, 0, 2) : 0;
  applyTime();
  initInput();
  // V4.0 A5b：独立样板楼（默认关闭且延迟创建——关闭时连几何/材质对象都不创建，保证与旧版画面/对象 ID 零差异）
  const ensureSampleHouse = () => {
    if (!sampleHouse) sampleHouse = createSampleHouse({ THREE, getScene: () => scene, groundH });
    return sampleHouse;
  };
  if (params.has('a5b') && params.get('a5b') !== '0') ensureSampleHouse().setEnabled(true);
  // V4.5 B5：着色器预热（并行扩展存在→compileAsync；否则分帧 compile；?warm=off 可关）
  const warmArg = params.get('warm') || 'auto';
  setLoad(99, warmArg === 'off' ? '正在校对时间与光照' : '正在预热着色器（并行）');
  await tick();
  const warmup = createShaderWarmup({ getRenderer: () => renderer, getScene: () => scene, getCamera: () => camera, modeArg: warmArg });
  const wstat = await warmup.run((ratio, batch, total) => {
    setLoad(99, total > 1 ? `正在预热着色器 ${Math.round(ratio * 100)}%` : '正在预热着色器（并行）');
  });
  window.__zgWarmup = wstat;
  if (wstat.mode === 'frame' && wstat.batches > 1) setLoad(99, `正在预热着色器 100%（${wstat.batches} 帧）`);
  setLoad(100, '盐都已就绪');
  $('btnStart').disabled = false;
  const qb = document.createElement('button'); qb.id = 'btnPauseQuality'; qb.className = 'btn ghost'; qb.textContent = '画质：' + ({ low: '低', mid: '中', high: '高' }[QUALITY]);
  qb.style.cssText = 'margin-top:8px';
  const pb = $('btnPausePost');
  if (pb && pb.parentNode) pb.parentNode.insertBefore(qb, pb.nextSibling);
  qb.addEventListener('click', () => { const ord = ['low', 'mid', 'high']; applyQuality(ord[(ord.indexOf(QUALITY) + 1) % 3], true); toast('画质档：' + ({ low: '低', mid: '中', high: '高' }[QUALITY]) + '（分辨率/阴影/后处理已切换；模型细节档位重启后生效）', ''); });
  window.__zgScene = scene; window.__zgTHREE = THREE; window.__zgCamera = camera;
  window.__zgCtl = {
    state, keys,
    hurt: (n) => hurtPlayer(n),
    setQuality: (q) => { if (/^(low|mid|high)$/.test(q)) applyQuality(q, true); return QUALITY; },
    gpu: () => window.__zgGPU || '',
    warmup: () => window.__zgWarmup || null,   // V4.5 B5：预热模式/耗时/程序数统计
    programs: () => (renderer.info.programs || []).map((p) => ({ key: p.cacheKey || '', name: p.name || '', id: p.id || 0 })),   // R30 P2-1：program cache key 核验
    postfx: () => ({   // V4.5 B6：MSAA / resolve 状态（探针断言用）
      quality: QUALITY, post: postEnabled, postAllowed,
      msaaOption, msaaSupported, msaaActive: !!(msaaActive && postEnabled),
      msaaSamples: msaaActive ? MSAA_SAMPLES : 0,
      resolveStrength, resolveActive: !!(msaaActive && postEnabled && resolveStrength > 0),
      sceneRT: msaaResolve ? { width: msaaResolve.stats.width, height: msaaResolve.stats.height, samples: msaaResolve.stats.samples } : null,
      fxaa: !!(fxaaPass && fxaaPass.enabled),
      cap: window.__zgMsaaCap || null,
    }),
    // V4.5 B4：材质 ID 分派骨架（离屏 ID pass 精确回读，不改变正常帧）
    materialId: {
      ids: MATERIAL_IDS,
      encode: (id, part) => encodeMaterialId(id, part),
      decode: (r, g, b) => decodeMaterialId(r, g, b),
      render: () => materialIdPass.render(renderer, scene, camera),
      readAt: (x, y) => materialIdPass.readAt(x, y),
      readNdc: (nx, ny) => materialIdPass.readNdc(nx, ny),
      histogram: () => materialIdPass.histogram(),
    },
    carBatches: () => carBatchStats(),   // V4.0 B1：车辆批次分配/局部上传区间（instanced-batch updateRange）
    buildingBatches: () => clusterStats(),   // V4.0 B1：建筑基础 tile / 隐藏建筑 / 72 m cell overlay
    // V4.5 C8：件级破坏探针（只读统计 / 楼内件分布 / 可重复脚本化拆楼）
    pieceStats: () => pieceStats(),
    pieceFx: (rid) => debrisStats(rid),   // V4.6 C8-C：落件/碎屑池统计（可选 rid 按栋过滤；alive/rest/pieces/restingPieces）
    pieces: (x, z, r) => pieceInfo(
      Number.isFinite(x) ? x : (player ? player.pos.x : 0),
      Number.isFinite(z) ? z : (player ? player.pos.z : 0),
      Number.isFinite(r) ? r : 12,
    ),
    collapseTest: (x, z, opts) => {
      const o = opts || {};
      const px = Number.isFinite(x) ? x : (player ? player.pos.x : 0);
      const pz = Number.isFinite(z) ? z : (player ? player.pos.z : 0);
      const b = buildingAt(px, pz);
      if (!b) return { ok: false, reason: 'no-building', x: px, z: pz };
      if (!b._pieces) return { ok: false, reason: 'not-piece-building', rid: b.rid };
      const liveBefore = pieceInfo(px, pz, 1).find((it) => it.rid === b.rid);
      const res = Number.isFinite(o.level)
        ? collapseFrom(b, Math.max(0, Math.min(b._floors - 1, o.level | 0)))
        : pieceDamage(b, px, Number.isFinite(o.y) ? o.y : (b._baseY || 0) + 2.5, pz, clamp(o.r || 3.6, 0.5, 12), o.pow || 46);
      const after = pieceInfo(px, pz, 1).find((it) => it.rid === b.rid);
      return {
        ok: true, rid: b.rid, floors: b._floors,
        piecesRemoved: res.removed, levelsLost: res.levels,
        piecesBefore: liveBefore ? liveBefore.live : 0, piecesAfter: after ? after.live : 0,
        damaged: !!(b._base && b._base.dirty), alive: b.alive, stage: b.stage, errs: [],
      };
    },
    restorePieces: (x, z) => {
      const px = Number.isFinite(x) ? x : (player ? player.pos.x : 0);
      const pz = Number.isFinite(z) ? z : (player ? player.pos.z : 0);
      let b = buildingAt(px, pz);
      if (!b) {   // 已全毁建筑 alive=false，buildingAt 不再返回：按邻近格找最近的件级楼
        const gx = Math.floor(px / CELL), gz = Math.floor(pz / CELL);
        let bd = 1e9;
        for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
          const arr = bGrid.get((gx + dx) * 100003 + gz + dz);
          if (!arr) continue;
          for (const bi of arr) {
            const bb = buildings[bi];
            if (!bb || !bb._pieces) continue;
            const d = Math.hypot(bb.cx - px, bb.cz - pz);
            if (d < bd && d <= bb.radius + 1.5) { bd = d; b = bb; }
          }
        }
      }
      if (!b) return { ok: false, reason: 'no-building' };
      b.alive = true; b.hp = b.hpMax; b.stage = 0;
      restoreBuilding(b);
      clearPieceDebris(px, pz, 40, b.rid);   // P2-R43-1：按栋 rid 清落件（不受坡地滑落 >40 m 影响）
      markClusterDirty(b);
      flushDirtyClusters(8);
      const it = pieceInfo(px, pz, 1).find((s) => s.rid === b.rid);
      return { ok: true, rid: b.rid, live: it ? it.live : 0 };
    },
    // V4.6 C4/C5/C6/C7/C9 合并开发探针
    c4: () => {
      const themes = {}, signIds = {};
      let total = 0, withSign = 0;
      for (const b of buildings) {
        if (b._c4Theme === undefined) continue;
        total++;
        themes[b._c4Theme] = (themes[b._c4Theme] || 0) + 1;
        if (b._c4Sign >= 0) { withSign++; signIds[b._c4Sign] = (signIds[b._c4Sign] || 0) + 1; }
      }
      return {
        facadeAtlas: facadeAtlas ? Object.assign({ anisotropy: facadeAtlas.anisotropy }, facadeAtlas.userData) : null,
        signAtlas: signAtlas ? Object.assign({ anisotropy: signAtlas.anisotropy }, signAtlas.userData) : null,
        alphaMask: 'facadeAtlas.a < 0.35 glass / >= 0.75 wall',
        buildings: total, themes, signBuildings: withSign, signIds,
        signList: ZG_SIGN_LIST.map((s) => s[0]),
      };
    },
    c5: () => {
      let skirts = 0, skirtsDeep = 0, maxSkirt = 0;
      for (const b of buildings) {
        if (!b._pieces) continue;   // 仅模范街区件级建筑（C5 重点区）
        const s = b._c5Skirt || 0;
        if (s >= 0.8) skirts++;
        if (s >= 1.5) skirtsDeep++;
        if (s > maxSkirt) maxSkirt = s;
      }
      return Object.assign({}, window.__zgC5 || {}, { buildingSkirts: { count: skirts, deep: skirtsDeep, maxM: +maxSkirt.toFixed(2) }, profile: window.__zgC5Profile || null });
    },
    c6: () => window.__zgC6 || null,
    c7: () => ({ cars: carStats(), peds: pedStats(), street: window.__zgC7Street || null }),
    carDamage: (idx, vn) => {
      const car = cars[((idx | 0) % cars.length + cars.length) % cars.length];
      const d = applyCarDamage(car, vn || 8);
      return { damage: d, color: car.color, roll: car.dmgRoll || 0, pitch: car.dmgPitch || 0, stats: carStats() };
    },
    c9: () => Object.assign({}, window.__zgC9Road || {}, { materials: { facadeAtlas: !!facadeAtlas, signAtlas: !!signAtlas, carBody: 'MeshStandard(PBR)', carHubs: 'MeshStandard(PBR)', water: 'MeshPhong+ripple', sidewalkPaving: true }, nearDetails: 'cornice/pipes/awning/balcony/AC' }),
    buildingLod: () => buildingLodStats(),
    landmarkChunk: () => window.__zgLandmarkChunkStat || null,
    landmarkLod: () => window.__zgLandmarkLodStat || null,
    // V4.0 A5b：独立样板楼调试接口（默认关；首次访问才创建；stats 含构件数/层数/支撑计数/index 校验和）
    sampleHouse: {
      stats: () => ensureSampleHouse().stats(),
      enable: () => ensureSampleHouse().setEnabled(true),
      disable: () => ensureSampleHouse().setEnabled(false),
      toggle: (on) => { const s = ensureSampleHouse(); return s.setEnabled(on === undefined ? !s.stats().enabled : !!on); },
      demolish: () => ensureSampleHouse().demolish(),
      rebuild: () => ensureSampleHouse().rebuild(),
      checksum: () => ensureSampleHouse().stats().checksum,
    },
    cameraPos: () => camera.position.toArray(),
    spatialIndex: () => spatialIndex.snapshot(),
    frustumAudit: (detailLimit = 0) => spatialIndex.auditScene(scene, detailLimit),   // B2a：传 40 可看未剔除大网格的包围盒/材质
    chunkReport: (all = false) => {   // V4.0 B2a：当前相机下各拆块来源的可见块数/三角形（all=true 时按类别统计全部可见 Mesh 的 calls 归属）
      camera.updateMatrixWorld(true);
      const fr = new THREE.Frustum(), pm = new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
      fr.setFromProjectionMatrix(pm);
      const per = {};
      let total = 0, visible = 0;
      const add = (key, tris, grid) => {
        let e = per[key]; if (!e) { e = per[key] = grid ? { visible: 0, total: 0, visTris: 0, allTris: 0, grid } : { visible: 0, total: 0, visTris: 0, allTris: 0 }; }
        e.total++; e.visible++; e.visTris += tris; e.allTris += tris;
      };
      scene.traverse((o) => {
        if (!(o.isMesh || o.isPoints || o.isSprite)) return;
        const idx = o.geometry && o.geometry.index, p = o.geometry && o.geometry.attributes && o.geometry.attributes.position;
        const tris = idx ? idx.count / 3 : (p ? p.count / 3 : 0);
        const c = o.userData && o.userData.zgChunk;
        if (c) {
          let e = per[c.src]; if (!e) { e = per[c.src] = { visible: 0, total: 0, visTris: 0, allTris: 0, grid: c.grid }; }
          e.total++; total++; e.allTris += tris;
          if (o.visible && (o.frustumCulled === false || fr.intersectsObject(o))) { e.visible++; visible++; e.visTris += tris; }
          return;
        }
        if (!all) return;
        let pv = true; for (let q = o; q; q = q.parent) if (q.visible === false) { pv = false; break; }
        if (!pv) return;
        if (o.frustumCulled !== false && !fr.intersectsObject(o)) return;
        let key;
        if (o.isInstancedMesh) key = 'inst:' + (o.name || (o.parent && o.parent.name) || 'unnamed');
        else { const par = o.parent; let gid = par && (par.name || par.type) || ''; if (par && par.userData && par.userData.zgLandmark) gid = 'LM:' + par.userData.zgLandmark.id; else if (par && par.userData && (par.userData.legs || par.userData.dynamic)) gid = 'actor'; key = (o.name || 'mesh') + '@' + gid + '/' + (o.material && o.material.type || '?'); }
        add(key, tris);
      });
      for (const k of Object.keys(per)) { per[k].visTris = Math.round(per[k].visTris); per[k].allTris = Math.round(per[k].allTris); }
      return { visible, total, per };
    },
    perf: () => {
      let mc = 0, inst = 0, caster = 0, cm = 0, grpM = 0, directM = 0;
      scene.traverse((o) => { if (o.isMesh || o.isSprite) mc++; if (o.isInstancedMesh) inst++; if (o.isMesh && o.castShadow) caster++; });
      for (const ch of scene.children) {
        if (ch.isMesh || ch.isSprite) { directM++; continue; }
        let k = 0; ch.traverse((o) => { if (o.isMesh || o.isSprite) k++; });
        if (ch.userData && ch.userData.wheels) cm += k; else grpM += k;
      }
      let pSumC = 0, pSumT = 0, pMaxC = 0, pMaxT = 0, pSkC = 0, pSkT = 0, pSkN = 0, pShC = 0, pShT = 0, pShN = 0;
      for (const f of perfWindow) {
        pSumC += f.calls; pSumT += f.tris; if (f.calls > pMaxC) pMaxC = f.calls; if (f.tris > pMaxT) pMaxT = f.tris;
        if (f.shadow) { pShN++; pShC += f.calls; pShT += f.tris; } else { pSkN++; pSkC += f.calls; pSkT += f.tris; }
      }
      const pN = perfWindow.length;
      const pAvg = (s, n) => (n ? Math.round(s / n) : 0);
      return { fps: state.fps, calls: renderer.info.render.calls, tris: renderer.info.render.triangles,
        callsAvg: pAvg(pSumC, pN), callsMax: pMaxC, trisAvg: pAvg(pSumT, pN), trisMax: pMaxT, perfWindow: pN,
        shadowFrames: pShN, callsAvgCached: pAvg(pSkC, pSkN), trisAvgCached: pAvg(pSkT, pSkN), callsAvgShadow: pAvg(pShC, pShN), trisAvgShadow: pAvg(pShT, pShN),
        shadow: !!(sunLight && sunLight.castShadow && renderer.shadowMap.enabled), shadowCache: shadowCache ? shadowCache.stats() : null,
        directMeshes: directM, childGroups: scene.children.filter((o) => o.isGroup).length, inst, caster, carMeshes: cm, grpMeshes: grpM, meshes: mc, geo: renderer.info.memory.geometries, tex: renderer.info.memory.textures, pr: renderer.getPixelRatio(), post: postEnabled, quality: QUALITY, mergeRemoved: window.__zgMergeStat || 0 };
    },
    jitter: (x, y, z) => { state.debugJitter = (x === undefined || x === null) ? null : [x, y, z]; return state.debugJitter; },
    jitterPx: (px, py) => { state.debugJitterPx = (px === undefined || px === null) ? null : [Number(px), Number(py) || 0]; return state.debugJitterPx; },   // R19 P2-3：屏幕空间像素抖动（纯旋转）
    layers: (mode) => {
      // B7：'po' | 'clip' | 'both' | 'off'；true=默认模式，false=off；旧调用兼容。
      if (mode === undefined) return getLayerBias();
      return setLayerBias(mode) ? LAYERED.length : false;   // R30 P3-1：非法 mode 返回 false（合法调用仍返回层数）
    },
    layerBias: () => getLayerBias(),
    layerClipBias: (level) => layerClipBias(level),
    clip: (near, far) => { camera.near = near; camera.far = far; camera.updateProjectionMatrix(); return [camera.near, camera.far]; },
    get player() { return player; },
    get yaw() { return camYaw; }, get pitch() { return camPitch; }, get dist() { return camDist; },
    get t() { return clock.elapsed; },
    gh: (x, z) => groundH(x, z),
    terr: (x, z) => terrSample(x, z),
    drape: (x, z, b) => drapeCut(x, z, b || 0),   // V3.8.2 S2：纯地形采样（不含桥面等），供 check-ground 复算高程一致性
    mapView, clickablePOIs, zoomMapAt, resetMapView,
  };
  window.__zgBooted = true;

  // events
  $('btnStart').addEventListener('click', () => startGame());
  $('btnGuide').addEventListener('click', () => { helpScreen.hidden = false; });
  $('btnMapStart').addEventListener('click', () => openMap());
  helpScreen.querySelector('.closeOverlay').addEventListener('click', () => { helpScreen.hidden = true; });
  $('btnResume').addEventListener('click', () => resumeGame());
  $('btnPauseMap').addEventListener('click', () => openMap());
  $('btnPauseGuide').addEventListener('click', () => { helpScreen.hidden = false; });
  $('btnPauseTime').addEventListener('click', () => cycleTime());
  const postBtn = $('btnPausePost');
  if (postBtn) { postBtn.textContent = '后处理：' + (postEnabled ? '开' : '关'); postBtn.addEventListener('click', () => togglePostFX()); }
  const lookBtn0 = $('btnPauseLook');
  if (lookBtn0) lookBtn0.addEventListener('click', () => { toggleLookMode(); lookBtn0.textContent = '鼠标视角：' + (state.freeLook ? '自由' : '指针锁定'); });
  $('btnPauseRestart').addEventListener('click', () => { pauseScreen.hidden = true; state.mode = 'play'; state.score = 0; state.destroyed = 0; state.kills = 0; state.lanterns = 0; state.waveActive = false; state.wave = 0; for (const m of monsters) scene.remove(m.model); monsters.length = 0; for (const p of pickups) { p.taken = false; p.group.visible = true; } for (const b of buildings) { b.alive = true; b.hp = b.hpMax; b.stage = 0; } for (const c of cars) c.occupied = false; resetBuildingBatches(); teleportTo(LM[0].x, LM[0].z, true); resumeGame(); toast('街区已重置', 'mint'); });
  // pause when map screen closed with Esc handled in keydown

  lastFrame = performance.now();
  requestAnimationFrame(loop);

  if (params.has('autostart')) setTimeout(() => startGame(), 200);
  if (params.has('top')) state.debugTop = true;
  if (params.has('orbit')) {
    const [oid, dx, dy, dz, ty] = params.get('orbit').split(',');
    const lm = LM.find((l) => l.id === oid) || LM[0];
    const lmGy = terrSample(lm.x, lm.z);
    state.debugOrbit = { x: lm.x + (+dx || 0), y: lmGy + (+dy || 30), z: lm.z + (+dz || 80), tx: lm.x, ty: lmGy + (isFinite(+ty) && ty !== '' ? +ty : 10), tz: lm.z };
    if (player) player.pos.set(lm.x, terrSample(lm.x, lm.z + 200), lm.z + 200); // 让角色离开镜头
  }
  if (params.has('cam')) {
    // 自由机位调试：cam=x,y,z,tx,ty,tz
    const a = params.get('cam').split(',').map(Number);
    if (a.length >= 6 && a.every(isFinite)) {
      state.debugOrbit = { x: a[0], y: a[1], z: a[2], tx: a[3], ty: a[4], tz: a[5] };
      if (player) player.pos.set(a[3], terrSample(a[3], a[5] + 30), a[5] + 30);
    }
  }
  if (params.has('clean') && hud) hud.style.display = 'none';
  if (params.has('at')) {
    const [ax, az] = params.get('at').split(',').map(Number);
    if (isFinite(ax) && isFinite(az)) teleportTo(ax, az, true);
  }
  if (params.has('map')) setTimeout(() => openMap(), 300);
  const testMode = params.get('test');
  if (testMode) {
    setTimeout(() => {
      if (testMode === 'boom') {
        const b1x = player.pos.x - Math.sin(camYaw) * 40, b1z = player.pos.z - Math.cos(camYaw) * 40;
        const b2x = player.pos.x - Math.sin(camYaw) * 62 + 12, b2z = player.pos.z - Math.cos(camYaw) * 58;
        explode(b1x, groundH(b1x, b1z) + 3, b1z, 22, 1400);
        setTimeout(() => explode(b2x, groundH(b2x, b2z) + 3, b2z, 18, 900), 500);
        window.__zgTestOk = 'boom';
      } else if (testMode === 'wave') { toggleWave(); }
      else if (testMode === 'dino') { if (rideableDinos[0]) { teleportTo(rideableDinos[0].x, rideableDinos[0].z, true); mountDino(rideableDinos[0]); } }
      else if (testMode === 'car') {
        const c = cars[0];
        if (c) { player.pos.set(c.x + 2, groundH(c.x + 2, c.z + 2), c.z + 2); enterCar(c); keys['w'] = true; }
      } else if (testMode === 'hop') {
        // R16 P1 回归：连续换乘全部停放车（不再受车灯槽容量限制），最后停在最后一辆车上，
        // 供 smoke 校验夜间共享灯槽 on=18→19 与下车后回到 18。
        const total = cars.length;
        let entered = 0;
        for (let i = 0; i < total; i++) {
          const c = cars[i];
          player.pos.set(c.x + 2, groundH(c.x + 2, c.z + 2), c.z + 2);
          enterCar(c);
          if (player.inCar === c) entered++;
          if (i < total - 1) exitCar();
        }
        window.__zgHop = { total, entered };
        window.__zgTestOk = 'hop';
      }
    }, 1400);
  }
}

boot().catch((err) => {
  console.error(err);
  const box = $('errorBox'); box.hidden = false; box.textContent += '[启动失败] ' + (err && err.stack ? err.stack : err) + '\n';
});

})();

