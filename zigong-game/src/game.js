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
import { createBuildings } from './city/buildings.js';
import { createClusterGeometry } from './city/cluster-geometry.js';
import { createLandmarkHelpers } from './city/landmark-helpers.js';
import { createLandmarkUtils } from './city/landmark-utils.js';
import { createLandmarks } from './city/landmarks.js';

/* =====================================================================
   守护盐都 · ZIGONG GUARDIANS
   以 OpenStreetMap 自贡真实路网 / 建筑 / 水系为底图的 3D 开放世界沙盒
   地图数据 © OpenStreetMap contributors (ODbL 1.0)
   ===================================================================== */
(() => {
'use strict';

const { makeCanvas, makeFacadeTextures, makeGroundTexture, makeSignTexture, makeRoadTexture, makeUrbanTexture, makeGlowTexture, makeBeamTexture } = createTextures({ THREE, document });
const { makeWaterMaterial } = createMaterials({ THREE });
const { makeFacadeMaterial } = createFacadeMaterial({ THREE, getNight: () => facadeNight });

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
// ---- 真实高程地形（SRTM → 山城台地高度场，见 tools/process-terrain.mjs）----
// V3.7 起高程序列以 Int16(0.1 m) 小端 base64 存于 terrain.hb（省体积）；兼容旧版 terrain.h 数组
const TERR = decodeTerrain(DATA.terrain);
function terrSample(x, z) { return sampleTerrain(TERR, x, z); }
// ---- 桥梁：桥面段登记表 + 行走/行驶用地面高度（地形与桥面取较高者）----
// 桥面段按 64 m 网格分桶，查询时只看 3×3 格，避免每帧全量扫描（实现见 core/bridge.js）
const BR = createBridgeIndex(64);
function bridgeDeckAt(x, z) { return BR.deckAt(x, z); }
function groundH(x, z) {
  const ty = terrSample(x, z);
  const by = bridgeDeckAt(x, z);
  return by > ty ? by : ty;
}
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
const LM_R = { caideng: 110, salt: 74, shenhai: 64, dinomuseum: 104, fangte: 134, lanternworld: 150, nanhu: 112, laoyan: 88, ziliujing: 78, gongjing: 96, zhangboqing: 72, aiye: 72, wangyemiao: 58, cldmuseum: 56, zilaostreet: 48 };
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
  { id: 'zilaostreet', name: '自流井老街', x: -3560, z: 800, desc: '解放路 · 川南穿斗铺面' },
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
const keys = {};
const touch = { moveX: 0, moveY: 0, fire: false, lookX: 0, lookY: 0 };

// =====================================================================
//  RENDERER / SCENE
// =====================================================================
let renderer, scene, camera, clock;
// 后处理（Bloom + ACES 电影级调色 + FXAA），由 initPostFX 初始化
let composer, bloomPass, gradePass, fxaaPass, postEnabled = false;
let QUALITY = 'high';
function qProfile(q) {
  if (q === 'low') return { pr: 0.85, shadow: 512, post: false, bloom: 0, fxaa: false, roofDetail: 'lite' };
  if (q === 'mid') return { pr: 1, shadow: 1024, post: true, bloom: 0.16, fxaa: false, roofDetail: 'lite' };
  return { pr: Math.min(window.devicePixelRatio || 1, 1.5), shadow: 2048, post: true, bloom: POSTFX_DEFAULT.strength, fxaa: true, roofDetail: 'full' };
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
  if (composer) {
    postEnabled = p.post && !!composer;
    if (bloomPass) bloomPass.strength = p.bloom;
    if (fxaaPass) fxaaPass.enabled = p.fxaa;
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
let facadeNight = 0, lampGlowMat = null, waterMat = null;
const LAMPS = [];          // 路灯注册表（buildScenery 填充）：{ x, z, a, hx, hz, down?, fallT?, dx?, dz?, v? }
let lampMeshes = null;     // 路灯 InstancedMesh 引用（可被撞倒后单独更新实例矩阵）
let lampPoolMat = null, lampPoolMesh = null;   // 夜间路灯光斑（贴地 Additive 实例化光斑）
let headConeGeo = null, headPoolGeo = null, headConeMat = null, headPoolMat = null;  // 车灯锥 / 车头地面光斑
const carLights = [];      // 所有车辆（停放 + 车流）的 { cone, pool }
let bigMapCanvas, mmCtx;
let player, camYaw = 0, camPitch = 0.34, camDist = 8.5, camShake = 0;
const tmpV = null; // created after THREE loads (THREE is loaded as global)

// =====================================================================
//  BUILDING RECORDS（已迁至 city/buildings.js：createBuildings({ DATA, clamp, pointInPoly })）
// =====================================================================
const effH = (b) => (b.alive ? b.h * (1 - 0.24 * b.stage) : 0);
const { buildClusterGeometry, buildClusterMesh, markClusterDirty, flushDirtyClusters } = createClusterGeometry({
  THREE, buildings, effH, terrSample, clamp, hash01, qProfile, getQuality: () => QUALITY, getFacadeMat: () => facadeMat, getRoofMat: () => roofMat, getScene: () => scene, CLUSTER, clusters, dirtyClusters,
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

// V3.8.2 S1：地表分层深度策略（polygonOffset + renderOrder），消除多层贴地贴图的 z-fighting。
// 层级自下而上：地形 0 < 建成区铺装 1 < 绿地/林地/公园 2 < 人行道 3 < 道路 4 < 铁轨 5 < 水域 6
const LAYER = { pave: 1, green: 2, walk: 3, road: 4, rail: 5, water: 6 };
const LAYERED = [];   // V3.8.2 S1：已分层的地表网格登记表（供 __zgCtl.layers 运行时开关做 A/B 探针）
// V3.8.2 S1 修订：factor 收敛到 0.6~1.4（v2 探针实测：factor 1.6~4.6 在近景掠射角下偏移量被放大，
// 老街/王爷庙近景闪烁反而上升；远景收益主要来自 near/far 精度与 units，故取小 factor + 递增 units）
function layerOffset(level) { return { factor: -(0.5 + level * 0.15), units: -(1 + level * 2) }; }
function layerize(mesh, level) {
  const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
  const off = layerOffset(level);
  for (const m of mats) {
    if (!m) continue;
    m.polygonOffset = true;
    m.polygonOffsetFactor = off.factor;
    m.polygonOffsetUnits = off.units;
    m.needsUpdate = true;
  }
  mesh.renderOrder = level;
  mesh.userData.zgLayer = level;   // V3.8.2 S2：供 tools/check-ground.mjs 识别地表层
  LAYERED.push({ mesh, level });
  return mesh;
}

// 贴地 ribbon 共形开关：默认开；?conform=0 关闭（调试 / 三角面归因用）
const CONFORM_ON = new URLSearchParams(location.search).get('conform') !== '0';

function buildRibbonGeometry(items, yBase, useUv, drape) {
  return _buildRibbonGeometry(items, yBase, useUv, drape, { THREE, TERR, CONFORM_ON, terrSample });
}

// （polygonGeometry 已废弃删除：无调用点；平面多边形水面由 buildPolygons 生成）

// V3.8.2 S2：多边形按地形格裁剪 → 与地形三角网严格共形贴地（绿地/林地/公园）。
// 原实现是「递归细分 + 顶点采样」，三角形仍会横跨地形格与格内对角线 → 坡地互相吞没（实测穿插面积 56%~59%）。
// 新实现：先把多边形三角化，再把每个三角形按地形格矩形裁剪、再按格内对角线（b–c）裁成两块，
// 每块都落在单个地形三角形内，顶点取该三角面上的精确高程 → 与地形严格平行，且三角面数反而更少。
function buildConformalPolygons(list, y, colorFn, material) {
  return _buildConformalPolygons(list, y, colorFn, material, { THREE, TERR, drapeCut });
}

function buildPolygons(list, y, colorFn, opacity, material, drape) {
  return _buildPolygons(list, y, colorFn, opacity, material, drape, { THREE, QUALITY, drapeCut });
}

// 道路贴图：x 沿路长（8 米一循环），y 横跨路面（0..1）
// =====================================================================
//  WORLD BUILD
// =====================================================================
function buildGround() {
  const tex = makeGroundTexture();
  if (!TERR) {
    const geo = new THREE.PlaneGeometry(40000, 40000);
    geo.rotateX(-Math.PI / 2);
    const mat = new THREE.MeshLambertMaterial({ map: tex });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.y = 0;
    mesh.frustumCulled = false;
    mesh.receiveShadow = true;
    scene.add(mesh);
    return;
  }
  // 非均匀网格：数据网格外再各加两圈延伸顶点（高度按边缘钳制），避免地图边缘露出空洞
  const xs = [TERR.x0 - 14000, TERR.x0 - 4200], zs = [TERR.z0 - 14000, TERR.z0 - 4200];
  for (let i = 0; i < TERR.nx; i++) xs.push(TERR.x0 + i * TERR.dx);
  for (let j = 0; j < TERR.nz; j++) zs.push(TERR.z0 + j * TERR.dz);
  xs.push(TERR.x0 + (TERR.nx - 1) * TERR.dx + 4200, TERR.x0 + (TERR.nx - 1) * TERR.dx + 14000);
  zs.push(TERR.z0 + (TERR.nz - 1) * TERR.dz + 4200, TERR.z0 + (TERR.nz - 1) * TERR.dz + 14000);
  const W = xs.length, H = zs.length;
  const pos = new Float32Array(W * H * 3), col = new Float32Array(W * H * 3), uv = new Float32Array(W * H * 2);
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const x = xs[i], z = zs[j], y = terrSample(x, z), k = j * W + i;
    pos[k * 3] = x; pos[k * 3 + 1] = y; pos[k * 3 + 2] = z;
    // 山坡提亮偏黄绿（城市台地保持原色），叠加低频斑驳
    const hN = clamp(y / 75, 0, 1);
    const n = hash01(x * 0.013 + z * 0.037) * 0.1 + 0.95;
    const a = (1.0 + hN * 0.42) * n;
    col[k * 3] = a * (0.94 + hN * 0.04); col[k * 3 + 1] = a * 1.02; col[k * 3 + 2] = a * 0.86;
    uv[k * 2] = x / 76.9; uv[k * 2 + 1] = z / 76.9;
  }
  const idx = [];
  for (let j = 0; j < H - 1; j++) for (let i = 0; i < W - 1; i++) {
    const a = j * W + i, b = (j + 1) * W + i, c = a + 1, d = b + 1;
    idx.push(a, b, c, b, d, c);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  const mat = new THREE.MeshLambertMaterial({ map: tex, vertexColors: true });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.receiveShadow = true;
  scene.add(mesh);
}

function buildUrbanGround() {
  if (!TERR || !TERR.h || !DATA.buildings) return;
  const CS = 18; // 铺装单元边长（米）
  const cells = new Map(); // key(i,j) -> 1 道路沥青 / 2 建筑混凝土
  const put = (cx, cz, kind) => {
    const i = Math.floor(cx / CS), j = Math.floor(cz / CS), k = i * 100003 + j;
    const old = cells.get(k);
    if (!old || kind > old) cells.set(k, kind);
  };
  const stamp = (x, z, r, kind) => {
    if (r < CS * 0.5) r = CS * 0.5;
    const i0 = Math.floor((x - r) / CS), i1 = Math.floor((x + r) / CS), j0 = Math.floor((z - r) / CS), j1 = Math.floor((z + r) / CS);
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
      const cx = (i + 0.5) * CS, cz = (j + 0.5) * CS;
      if (Math.hypot(cx - x, cz - z) <= r + CS * 0.35) put(cx, cz, kind);
    }
  };
  // 1) 道路：沿折线每 6 m 落圆，半径 = 半幅 + 3.5 m（宽路再加 2 m）
  for (const r of DATA.roads) {
    if (r.w < 4) continue;
    if (r.tn) continue;                       // 隧道段不铺地面
    const p = r.p, rad = r.w / 2 + 3.5 + (r.c <= 1 ? 2 : 0);
    for (let i = 0; i + 3 < p.length; i += 2) {
      const x1 = p[i], z1 = p[i + 1], x2 = p[i + 2], z2 = p[i + 3];
      const L = Math.hypot(x2 - x1, z2 - z1), n = Math.max(1, Math.ceil(L / 6));
      for (let k = 0; k <= n; k++) stamp(x1 + ((x2 - x1) * k) / n, z1 + ((z2 - z1) * k) / n, rad, 1);
    }
  }
  // 2) 建筑：轮廓包围盒外扩 5 m 的单元铺混凝土
  for (const b of DATA.buildings) {
    const p = b.p; let a = 1e9, bb = -1e9, c = 1e9, d = -1e9;
    for (let i = 0; i < p.length; i += 2) { a = Math.min(a, p[i]); bb = Math.max(bb, p[i]); c = Math.min(c, p[i + 1]); d = Math.max(d, p[i + 1]); }
    if (bb - a > 180 || d - c > 180) continue;
    const i0 = Math.floor((a - 5) / CS), i1 = Math.floor((bb + 5) / CS), j0 = Math.floor((c - 5) / CS), j1 = Math.floor((d + 5) / CS);
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) put((i + 0.5) * CS, (j + 0.5) * CS, 2);
  }
  // 公园 / 水域：命中的单元不铺
  const prep = (polys) => {
    for (const w of polys || []) {
      const p = w.p; let a = 1e9, b = -1e9, c = 1e9, d = -1e9;
      for (let i = 0; i < p.length; i += 2) { a = Math.min(a, p[i]); b = Math.max(b, p[i]); c = Math.min(c, p[i + 1]); d = Math.max(d, p[i + 1]); }
      w._a = a; w._b = b; w._c = c; w._d = d;
    }
  };
  prep(DATA.parks); prep(DATA.water || []); // V3.8: 水域多边形是 DATA.water（DATA.waters 是河道中线）
  const insideAny = (polys, x, z) => {
    for (const w of polys || []) {
      if (x < w._a || x > w._b || z < w._c || z > w._d) continue;
      const p = w.p; let ins = false;
      for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) {
        const xi = p[i], zi = p[i + 1], xj = p[j], zj = p[j + 1];
        if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) ins = !ins;
      }
      if (ins) return true;
    }
    return false;
  };
  // ---- V3.8.2 S2：贴地铺装改为与地形三角网严格共形 ----
  // 原实现：18 m 栅格四角各自采样地形并沿栅格对角线切分，但栅格与 55 m 地形格不对齐，
  //         栅格边会横跨地形格 → 铺装与地形互相穿插（用户反馈问题 2「贴图和建模不在一个高度」）。
  // 新实现：把每个地形格 3×3 细分成子格（≈18.4 m），子格顶点取地形三角面上的精确高程；
  //         跨地形格对角线（b–c）的子格再沿该对角线裁成两块，各自落在单个地形三角形内 → 与地形严格平行。
  const SUB = 3, PAVE_Y = 0.04;
  const pos = [], col = [], uv = [], idx = [];
  const RZ = { minX: -4750, maxX: -2700, minZ: 100, maxZ: 4700 }; // 红圈片区（与 tools/landmarks.mjs ZILIUJING_ZONE 一致）
  const rzAreaKm2 = (RZ.maxX - RZ.minX) * (RZ.maxZ - RZ.minZ) / 1e6;
  let redTiles = 0, okTiles = 0;
  const tri = (a, b, c) => {   // 保证法线朝上（+Y）
    const ny = (pos[b * 3 + 2] - pos[a * 3 + 2]) * (pos[c * 3] - pos[a * 3]) - (pos[b * 3] - pos[a * 3]) * (pos[c * 3 + 2] - pos[a * 3 + 2]);
    if (ny >= 0) idx.push(a, b, c); else idx.push(a, c, b);
  };
  const emitPoly = (pts, X0, Z0, tone) => {   // pts 为地形格归一化坐标 [u,v]
    const b0 = pos.length / 3;
    for (const [u, v] of pts) {
      const x = X0 + u * TERR.dx, z = Z0 + v * TERR.dz;
      pos.push(x, terrSample(x, z) + PAVE_Y, z);
      col.push(tone, tone * 0.985, tone * 0.955);
      uv.push(x / 30, z / 30);
    }
    for (let q = 1; q + 1 < pts.length; q++) tri(b0, b0 + q, b0 + q + 1);
  };
  // Sutherland–Hodgman：保留 sign*(u+v-1) <= 0 的一侧（sign=-1 → 对角线左下；+1 → 右上）
  const clipHalf = (poly, sign) => {
    const out = [];
    for (let i = 0; i < poly.length; i++) {
      const A = poly[i], B = poly[(i + 1) % poly.length];
      const fa = (A[0] + A[1] - 1) * sign, fb = (B[0] + B[1] - 1) * sign;
      if (fa <= 0) out.push(A);
      if ((fa < 0 && fb > 0) || (fa > 0 && fb < 0)) { const t = fa / (fa - fb); out.push([A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t]); }
    }
    return out;
  };
  const subArea = (TERR.dx / SUB) * (TERR.dz / SUB);
  for (let cj = 0; cj < TERR.nz - 1; cj++) {
    for (let ci = 0; ci < TERR.nx - 1; ci++) {
      const X0 = TERR.x0 + ci * TERR.dx, Z0 = TERR.z0 + cj * TERR.dz;
      for (let sv = 0; sv < SUB; sv++) for (let su = 0; su < SUB; su++) {
        const u0 = su / SUB, u1 = (su + 1) / SUB, v0 = sv / SUB, v1 = (sv + 1) / SUB;
        const cx = X0 + (u0 + u1) / 2 * TERR.dx, cz = Z0 + (v0 + v1) / 2 * TERR.dz;
        const ti = Math.floor(cx / CS), tj = Math.floor(cz / CS), key = ti * 100003 + tj;
        const kind = cells.get(key);
        if (!kind) continue;
        if (insideAny(DATA.water || [], cx, cz) || insideAny(DATA.parks, cx, cz)) continue;
        if (cx >= RZ.minX && cx <= RZ.maxX && cz >= RZ.minZ && cz <= RZ.maxZ) redTiles++;
        okTiles++;
        const n = hash01(ti * CS * 0.031 + tj * CS * 0.017);
        // kind 1 沥青（暗冷灰）/ 2 混凝土院坝（浅暖灰）——整体压暗，避免过曝发白
        const tone = (kind === 2 ? 0.60 : 0.46) * (0.86 + n * 0.24);
        const rect = [[u0, v0], [u1, v0], [u1, v1], [u0, v1]];
        const dmin = u0 + v0, dmax = u1 + v1;   // 与对角线 u+v=1 的关系
        if (dmax <= 1 + 1e-9) emitPoly(rect, X0, Z0, tone);
        else if (dmin >= 1 - 1e-9) emitPoly(rect, X0, Z0, tone);
        else { emitPoly(clipHalf(rect, -1), X0, Z0, tone); emitPoly(clipHalf(rect, 1), X0, Z0, tone); }
      }
    }
  }
  if (!pos.length) return;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  const mesh = layerize(new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ map: makeUrbanTexture(), vertexColors: true })), LAYER.pave);
  mesh.frustumCulled = false; mesh.receiveShadow = true;
  scene.add(mesh);
  window.__zgUrban = { tiles: okTiles, km2: +(okTiles * subArea / 1e6).toFixed(2), cs: +(TERR.dx / SUB).toFixed(2), sub: SUB, conformal: true, redZoneTiles: redTiles, redZoneKm2: +(redTiles * subArea / 1e6).toFixed(2), redZoneAreaKm2: +rzAreaKm2.toFixed(2), zoneShare: +(redTiles * subArea / 1e6 / rzAreaKm2 * 100).toFixed(1) };
}

function buildRoads() {
  const ROAD_COL = [
    [64, 70, 78],   // major
    [70, 76, 84],   // secondary
    [78, 84, 92],   // local
    [156, 162, 170], // path / pedestrian
  ];
  const groups = [[], [], [], []];
  const walks = [];
  for (const r of DATA.roads) {
    // 可通行桥梁由 buildBridges 单独绘制（桥面、护墙、桥墩），这里跳过
    if (r.b && r.c <= 2 && r.w >= 6) continue;
    // 隧道段只保留路面（隧道罩自带宽高截面，不再另铺人行道）
    const inTun = r.tn && r.c <= 2 && r.w >= 6;
    groups[r.c].push({ p: r.p, w: r.w, col: ROAD_COL[r.c], y: 0.09 - r.c * 0.006 });
    if (inTun) continue;
    if (r.c <= 1 && r.w >= 6) walks.push({ p: r.p, w: r.w + (r.c === 0 ? 3.4 : 2.6), col: [70, 70, 67], y: 0.052 });
    else if (r.c === 2 && r.w >= 4.5) walks.push({ p: r.p, w: r.w + 1.8, col: [64, 64, 61], y: 0.052 });
  }
  for (let c = 0; c < 4; c++) {
    if (!groups[c].length) continue;
    const g = buildRibbonGeometry(groups[c], 0.09, true, true);
    const m = layerize(new THREE.Mesh(g, new THREE.MeshLambertMaterial({ map: makeRoadTexture(c) })), LAYER.road);
    m.frustumCulled = false; m.receiveShadow = true; scene.add(m);
  }
  if (walks.length) {
    const g = buildRibbonGeometry(walks, 0.052, false, true);
    const m = layerize(new THREE.Mesh(g, new THREE.MeshLambertMaterial({ vertexColors: true })), LAYER.walk);
    m.frustumCulled = false; m.receiveShadow = true; scene.add(m);
  }
  // rails
  if (DATA.rails.length) {
    const rails = DATA.rails.map((r) => ({ p: r.p, w: 3.2, col: [46, 50, 56], y: 0.1 }));
    const g = buildRibbonGeometry(rails, 0.1, false, true);
    const m = layerize(new THREE.Mesh(g, new THREE.MeshLambertMaterial({ vertexColors: true })), LAYER.rail); m.frustumCulled = false; scene.add(m);
  }
}

// =====================================================================
//  BRIDGES：把 OSM bridge=* 的车行道建成真正的桥
//  平面按 4 m 加密采样 → 桥面沿程做「缓坡引道 + 抬高主跨」纵断面、逐段贴图桥面、
//  两侧连续护墙（外/内/顶三面）、主跨下方薄壁桥墩；桥面登记进桥面索引（core/bridge.js）供角色贴地。
// =====================================================================
function buildBridges() {
  BR.reset();
  if (!DATA.roads) { window.__zgBridges = { ways: 0, segs: 0, stat: null }; return; }
  const decks = { 0: null, 1: null, 2: null };
  for (const c of [0, 1, 2]) decks[c] = { pos: [], nor: [], uv: [], idx: [], acc: 0 };
  const con = { pos: [], nor: [], col: [], idx: [] };
  // 定向盒（作用于 con，写顶点色法线）
  const obox = (cx, cy, cz, ux, uz, hu, hy, hv, r, g, b) => {
    const vx = -uz, vz = ux;
    const P = (a, bb, c) => [cx + ux * a + vx * bb, cy + c, cz + uz * a + vz * bb];
    const faces = [
      { n: [ux, 0, uz], q: [P(hu, -hv, -hy), P(hu, hv, -hy), P(hu, hv, hy), P(hu, -hv, hy)] },
      { n: [-ux, 0, -uz], q: [P(-hu, hv, -hy), P(-hu, -hv, -hy), P(-hu, -hv, hy), P(-hu, hv, hy)] },
      { n: [vx, 0, vz], q: [P(-hu, hv, -hy), P(hu, hv, -hy), P(hu, hv, hy), P(-hu, hv, hy)] },
      { n: [-vx, 0, -vz], q: [P(hu, -hv, -hy), P(-hu, -hv, -hy), P(-hu, -hv, hy), P(hu, -hv, hy)] },
      { n: [0, 1, 0], q: [P(-hu, -hv, hy), P(hu, -hv, hy), P(hu, hv, hy), P(-hu, hv, hy)] },
      { n: [0, -1, 0], q: [P(-hu, hv, -hy), P(hu, hv, -hy), P(hu, -hv, -hy), P(-hu, -hv, -hy)] },
    ];
    for (const f of faces) {
      const b0 = con.pos.length / 3;
      for (const w of f.q) { con.pos.push(w[0], w[1], w[2]); con.nor.push(f.n[0], f.n[1], f.n[2]); con.col.push(r / 255, g / 255, b / 255); }
      con.idx.push(b0, b0 + 1, b0 + 2, b0, b0 + 2, b0 + 3);
    }
  };
  // 单面（法线显式给出；材质双面渲染兜底）
  const cquad = (w0, w1, w2, w3, nx, ny, nz, r, g, b) => {
    const b0 = con.pos.length / 3;
    for (const w of [w0, w1, w2, w3]) { con.pos.push(w[0], w[1], w[2]); con.nor.push(nx, ny, nz); con.col.push(r / 255, g / 255, b / 255); }
    con.idx.push(b0, b0 + 1, b0 + 2, b0, b0 + 2, b0 + 3);
  };
  let nBridge = 0;
  // V4.0 P0-1 指标（只量化；P0-1② 起桥面相对地形）：记录每条桥「桥面 − 地形」的净空（负 = 地形高于桥面 = 被埋），
  // 供 check-ground 打印 / WARN，P0-1③ 起供其做硬门禁（非 hump 桥主跨被埋 = FAIL）。
  const brStat = { ways: 0, samples: 0, skippedShort: 0, midBuried: 0, midLow: 0, spanBuried: 0, spanLow: 0, buriedWays: 0, zeroWays: 0,
    liftedWays: 0, maxLiftM: 0, humpSuspect: 0, humpSuspects: [],
    spanBuriedNonHump: 0, spanLowNonHump: 0, spanBuriedList: [], spanLowList: [],
    spanMinClearNonHumpM: 1e9, spanMinClearNonHumpName: '',
    spanMinClearM: 1e9, spanMinClearName: '', spanMaxBuryM: 0, spanMaxBuryName: '',
    minClearM: 1e9, minClearName: '', maxBuryM: 0, maxBuryName: '', midBuriedList: [], mode: 'relative',
    gradeOver30: 0, gradeOver30NonHump: 0, gradeList: [], gradeWarnList: [], maxGradeNonHumpPct: 0, maxGradeNonHumpName: '' };
  for (const r of DATA.roads) {
    if (!r.b || r.c > 2 || r.w < 6 || r.tn) continue;
    const p = r.p, n = p.length >> 1;
    if (n < 2) { brStat.skippedShort++; continue; }
    // 原始折线累计弧长
    const cum = new Float32Array(n);
    for (let i = 1; i < n; i++) cum[i] = cum[i - 1] + Math.hypot(p[i * 2] - p[i * 2 - 2], p[i * 2 + 1] - p[i * 2 - 1]);
    const L = cum[n - 1];
    if (L < 14) { brStat.skippedShort++; continue; }
    // 按 ≤4 m 加密采样，得到 (x, z, s) 序列
    const q = [];
    for (let i = 0; i < n - 1; i++) {
      const x1 = p[i * 2], z1 = p[i * 2 + 1], x2 = p[i * 2 + 2], z2 = p[i * 2 + 3];
      const segL = cum[i + 1] - cum[i], k = Math.max(1, Math.ceil(segL / 4));
      for (let m = 0; m < k; m++) q.push([x1 + ((x2 - x1) * m) / k, z1 + ((z2 - z1) * m) / k, cum[i] + (segL * m) / k]);
    }
    q.push([p[(n - 1) * 2], p[(n - 1) * 2 + 1], L]);
    const H = r.c === 0 ? (r.w >= 14 ? 3.0 : 2.4) : r.c === 1 ? 2.0 : 1.4;
    const ramp = Math.min(22, L * 0.5);   // R6 P0-1：短桥坡道由 0.3L 放宽到 0.5L（L=21 时 3 m/6.3 m=47.6% → 3 m/10.5 m=28.6%）
    // V4.0 P0-1②：桥面改相对地形——基线 = 两端地形线性插值（桥头各按自身地面落位，沿用 +0.12 铺装），
    //   纵断面沿用 0.12 + H·prof(s)；按全线采样点求「桥面低于地形」的最大欠量 needLift：
    //   needLift ≤ 5 m → 非跨山脊桥：桥面 = max(端点插值基线 + 纵断面, 地形 + 0.05)，地形局部凸起处桥面跟随抬升（引道端点仍贴地，不悬空）；
    //   needLift > 5 m → 跨山脊疑似误标（humpSuspect）：不抬升（否则会成 15–21 m 悬崖高架），保持基线纵断面、单独判定。
    const HUMP_LIFT_MAX = 5.0;
    const eA = terrSample(q[0][0], q[0][1]), eB = terrSample(q[q.length - 1][0], q[q.length - 1][1]);
    const prof = (s) => Math.min(1, s / ramp, (L - s) / ramp);
    const deckNom = (s) => eA + (eB - eA) * (s / L) + 0.12 + H * prof(s);
    let needLift = 0;
    for (let i = 0; i < q.length; i++) { const d = terrSample(q[i][0], q[i][1]) - deckNom(q[i][2]); if (d > needLift) needLift = d; }
    const humpSuspect = needLift > HUMP_LIFT_MAX;
    let lift = 0;   // 本桥最大抬升量（桥面超出基线纵断面的幅度，仅统计用）
    let ys;
    if (humpSuspect) ys = q.map(([x, z, s]) => deckNom(s));
    else {
      // R6 P0-1：局部纵坡上限——先取 lb=max(nom, 地形+0.05)，再做斜率 ≤30% 的最小上包络（McShane 双向传播），
      //   替代原先逐点 max 造成的地形凸起处 64% 折线；仍保证全线桥面 ≥ 地形+0.05 且引道/主跨连续。
      const G = 0.28, ds = (i) => Math.max(0.01, q[i][2] - q[i - 1][2]);
      ys = q.map(([x, z, s]) => Math.max(deckNom(s), terrSample(x, z) + 0.05));
      for (let i = 1; i < ys.length; i++) ys[i] = Math.max(ys[i], ys[i - 1] - G * ds(i));
      for (let i = ys.length - 2; i >= 0; i--) ys[i] = Math.max(ys[i], ys[i + 1] - G * ds(i + 1));
      for (let i = 0; i < ys.length; i++) { const l = ys[i] - deckNom(q[i][2]); if (l > lift) lift = l; }
    }
    // 局部纵坡统计（P0-1 R6）：相邻加密点（≤4 m）高差 / 弧长
    let maxGrade = 0, maxGradeAtS = 0;
    for (let i = 1; i < ys.length; i++) { const g = Math.abs(ys[i] - ys[i - 1]) / Math.max(0.01, q[i][2] - q[i - 1][2]); if (g > maxGrade) { maxGrade = g; maxGradeAtS = q[i][2]; } }
    const deckY = (s) => {   // 沿 q 对 ys 线性插值（桥墩等中间 s 取值用）
      let j = 0; while (j < q.length - 2 && q[j + 1][2] < s) j++;
      const segL = q[j + 1][2] - q[j][2] || 1, t = Math.max(0, Math.min(1, (s - q[j][2]) / segL));
      return ys[j] + (ys[j + 1] - ys[j]) * t;
    };
    const hw = r.w / 2;
    // --- V4.0 P0-1 指标：桥面净空 / 被埋（沿加密采样点，桥面中线；P0-1② 起桥面已相对地形，用于验证）---
    {
      const midS = L / 2;
      // 「主跨段」= s ∈ [ramp, L-ramp]（桥面纵断面平台段；L ≤ 2·ramp 时整条都算）；引道两端贴地（deckY≈0.12）属设计，不计入净空口径
      const s0 = L > 2 * ramp ? ramp : Math.max(0, L / 2 - 2), s1 = L > 2 * ramp ? L - ramp : Math.min(L, L / 2 + 2);   // 短桥 ramp=L/2：主跨取坡顶 ±2 m，避免端点 0.05 m 贴地计入主跨净空
      let minCl = 1e9, maxBury = -1e9, zeroPts = 0, buriedPts = 0;
      let spanMinCl = 1e9, spanMaxBury = -1e9, spanN = 0;
      let midCl = 1e9, midTy = 0, midDy = 0, midD = 1e9;
      for (let i = 0; i < q.length; i++) {
        const x = q[i][0], z = q[i][1], s = q[i][2];
        const dy = deckY(s), ty = terrSample(x, z), cl = dy - ty;
        if (cl < minCl) minCl = cl;
        if (-cl > maxBury) maxBury = -cl;
        if (cl < 0.5) zeroPts++;
        if (cl < 0) buriedPts++;
        if (s >= s0 && s <= s1) { spanN++; if (cl < spanMinCl) spanMinCl = cl; if (-cl > spanMaxBury) spanMaxBury = -cl; }
        const dmid = Math.abs(s - midS);
        if (dmid < midD) { midD = dmid; midCl = cl; midTy = ty; midDy = dy; }
      }
      if (!spanN) { spanMinCl = minCl; spanMaxBury = maxBury; }
      const nm = r.n || '(未命名)';
      brStat.ways++; brStat.samples += q.length;
      if (lift > 0.01) { brStat.liftedWays++; if (lift > brStat.maxLiftM) brStat.maxLiftM = lift; }
      if (humpSuspect) {
        brStat.humpSuspect++;
        brStat.humpSuspects.push({ n: nm, x: +q[0][0].toFixed(0), z: +q[0][1].toFixed(0), c: r.c, w: r.w, L: +L.toFixed(0), eA: +eA.toFixed(2), eB: +eB.toFixed(2), needLift: +needLift.toFixed(2), spanMinCl: +spanMinCl.toFixed(2) });
      }
      if (maxGrade > 0.30) {
        brStat.gradeOver30++;
        const gRec = { n: nm, x: +q[0][0].toFixed(0), z: +q[0][1].toFixed(0), L: +L.toFixed(0), maxGradePct: +(maxGrade * 100).toFixed(1), atS: +maxGradeAtS.toFixed(0), hump: humpSuspect };
        if (humpSuspect) brStat.gradeWarnList.push(gRec);
        else { brStat.gradeOver30NonHump++; brStat.gradeList.push(gRec); }
      }
      if (!humpSuspect && maxGrade * 100 > brStat.maxGradeNonHumpPct) { brStat.maxGradeNonHumpPct = +(maxGrade * 100).toFixed(1); brStat.maxGradeNonHumpName = nm; }
      if (midCl < 0) {
        brStat.midBuried++;
        brStat.midBuriedList.push({ n: nm, x: +q[0][0].toFixed(0), z: +q[0][1].toFixed(0), c: r.c, w: r.w, L: +L.toFixed(0), midCl: +midCl.toFixed(2), midTy: +midTy.toFixed(2), midDy: +midDy.toFixed(2), maxBury: +Math.max(0, maxBury).toFixed(2), spanMinCl: +spanMinCl.toFixed(2) });
      }
      if (midCl < 0.5) brStat.midLow++;
      if (spanMinCl < 0) brStat.spanBuried++;
      if (spanMinCl < 0.5) brStat.spanLow++;
      // P0-1③ 硬门禁口径：非 hump 桥的主跨净空（hump 桥走白名单 WARN；<0 即被埋）
      if (!humpSuspect && spanMinCl < 0) {
        brStat.spanBuriedNonHump++;
        brStat.spanBuriedList.push({ n: nm, x: +q[0][0].toFixed(0), z: +q[0][1].toFixed(0), c: r.c, w: r.w, L: +L.toFixed(0), spanMinCl: +spanMinCl.toFixed(2), needLift: +needLift.toFixed(2), lift: +lift.toFixed(2) });
      }
      if (!humpSuspect && spanMinCl < 0.5) {
        brStat.spanLowNonHump++;
        brStat.spanLowList.push({ n: nm, x: +q[0][0].toFixed(0), z: +q[0][1].toFixed(0), c: r.c, w: r.w, L: +L.toFixed(0), spanMinCl: +spanMinCl.toFixed(2) });
      }
      if (!humpSuspect && spanMinCl < brStat.spanMinClearNonHumpM) { brStat.spanMinClearNonHumpM = spanMinCl; brStat.spanMinClearNonHumpName = nm; }
      if (buriedPts > 0) brStat.buriedWays++;
      if (zeroPts > 0) brStat.zeroWays++;
      if (spanMinCl < brStat.spanMinClearM) { brStat.spanMinClearM = spanMinCl; brStat.spanMinClearName = nm; }
      if (spanMaxBury > brStat.spanMaxBuryM) { brStat.spanMaxBuryM = spanMaxBury; brStat.spanMaxBuryName = nm; }
      if (minCl < brStat.minClearM) { brStat.minClearM = minCl; brStat.minClearName = nm; }
      if (maxBury > brStat.maxBuryM) { brStat.maxBuryM = maxBury; brStat.maxBuryName = nm; }
    }
    const SW = 1.3;             // 两侧外挑人行道宽（双幅桥各挑 1.3 m，可合上 ≤2.6 m 的中央缝，如解放桥 0.7 m 缝）
    const hwOut = hw + SW;
    const rib = decks[r.c];
    const th = 0.16;          // 护墙半厚
    const wallT = 0.85;       // 护墙顶相对桥面的高度
    for (let i = 0; i < q.length - 1; i++) {
      const ax0 = q[i][0], az0 = q[i][1], bx0 = q[i + 1][0], bz0 = q[i + 1][1];
      let dx = bx0 - ax0, dz = bz0 - az0;
      const len = Math.hypot(dx, dz);
      if (len < 0.01) continue;
      dx /= len; dz /= len;
      const nx = -dz, nz = dx;
      const y1 = deckY(q[i][2]), y2 = deckY(q[i + 1][2]);
      // 桥面
      const b0 = rib.pos.length / 3, u0 = rib.acc / 8, u1 = (rib.acc + len) / 8;
      rib.pos.push(ax0 + nx * hw, y1, az0 + nz * hw, ax0 - nx * hw, y1, az0 - nz * hw, bx0 - nx * hw, y2, bz0 - nz * hw, bx0 + nx * hw, y2, bz0 + nz * hw);
      rib.nor.push(0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0);
      rib.uv.push(u0, 0, u0, 1, u1, 1, u1, 0);
      rib.idx.push(b0, b0 + 2, b0 + 1, b0, b0 + 3, b0 + 2);
      rib.acc += len;
      const seg = { x1: ax0, z1: az0, y1: y1 - 0.1, x2: bx0, z2: bz0, y2: y2 - 0.1, hw: hwOut + 0.15 };
      BR.add(seg);
      // 两侧：外挑人行道（内路缘立面 / 顶面 / 外缘边梁立面）+ 护栏（外立面 / 内立面 / 压顶）
      for (const s of [-1, 1]) {
        const off = (px, pz, k, y) => [px + nx * k, y, pz + nz * k];
        const o0 = s * hw, o1 = s * hwOut, oW = s * (hwOut - th);
        // 人行道内路缘立面（高 0.14）
        cquad(off(ax0, az0, o0, y1), off(ax0, az0, o0, y1 + 0.14), off(bx0, bz0, o0, y2 + 0.14), off(bx0, bz0, o0, y2), -nx * s, 0.2, -nz * s, 156, 154, 148);
        // 人行道顶面（混凝土砖）
        cquad(off(ax0, az0, o0, y1 + 0.14), off(ax0, az0, o1, y1 + 0.14), off(bx0, bz0, o1, y2 + 0.14), off(bx0, bz0, o0, y2 + 0.14), 0, 1, 0, 186, 184, 176);
        // 外缘边梁立面（从人行道顶一直落到桥面以下 1.05 m，兼作箱梁侧板）
        cquad(off(ax0, az0, o1, y1 - 1.05), off(bx0, bz0, o1, y2 - 1.05), off(bx0, bz0, o1, y2 + 0.14), off(ax0, az0, o1, y1 + 0.14), nx * s, 0, nz * s, 168, 166, 160);
        // 边梁底面（防止仰视露空）
        cquad(off(ax0, az0, o0, y1 - 1.05), off(ax0, az0, o1, y1 - 1.05), off(bx0, bz0, o1, y2 - 1.05), off(bx0, bz0, o0, y2 - 1.05), 0, -1, 0, 146, 146, 142);
        // 护栏：外立面 / 内立面 / 压顶
        const kOut = oW + s * th, kIn = oW - s * th;
        const wallB = 0.0, wallTp = wallT;
        cquad(off(ax0, az0, kOut, y1 + wallB), off(bx0, bz0, kOut, y2 + wallB), off(bx0, bz0, kOut, y2 + wallTp), off(ax0, az0, kOut, y1 + wallTp), nx * s, 0.15, nz * s, 196, 194, 186);
        cquad(off(ax0, az0, kIn, y1 + wallB), off(ax0, az0, kIn, y1 + wallTp), off(bx0, bz0, kIn, y2 + wallTp), off(bx0, bz0, kIn, y2 + wallB), -nx * s, 0.15, -nz * s, 176, 174, 168);
        cquad(off(ax0, az0, kIn, y1 + wallTp), off(bx0, bz0, kIn, y2 + wallTp), off(bx0, bz0, kOut, y2 + wallTp), off(ax0, az0, kOut, y1 + wallTp), 0, 1, 0, 214, 212, 204);
      }
    }
    // 薄壁桥墩：沿加密采样点按 ~26 m 间隔布置（避开两端引道 9 m）
    const inner = L - 18;
    if (inner > 10) {
      const cnt = Math.max(1, Math.round(inner / 26));
      for (let k = 0; k <= cnt; k++) {
        const s = 9 + (inner * k) / cnt;
        let j = 0; while (j < q.length - 2 && q[j + 1][2] < s) j++;
        const segL = q[j + 1][2] - q[j][2] || 1, tt = (s - q[j][2]) / segL;
        let tx = q[j + 1][0] - q[j][0], tz = q[j + 1][1] - q[j][1];
        const tl = Math.hypot(tx, tz) || 1; tx /= tl; tz /= tl;
        const px = q[j][0] + (q[j + 1][0] - q[j][0]) * tt, pz = q[j][1] + (q[j + 1][1] - q[j][1]) * tt;
        // 桥墩底：V4.0 P0-1② 改随桥位地形（原来固定 -2.4 绝对高程，桥面改相对地形后会把桥墩悬在半空）
        const top = deckY(s) - 1.05, bot = Math.min(-2.4, terrSample(px, pz) - 1.5);
        if (top - bot < 1.2) continue;
        obox(px, (top + bot) / 2, pz, tx, tz, 0.75, (top - bot) / 2, hw * 0.62, 170, 166, 158);
      }
    }
    nBridge++;
  }
  for (const c of [0, 1, 2]) {
    const rib = decks[c];
    if (!rib.pos.length) continue;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(rib.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(rib.nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(rib.uv, 2));
    g.setIndex(rib.idx);
    const m = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ map: makeRoadTexture(c) }));
    m.frustumCulled = false; m.receiveShadow = true; scene.add(m);
  }
  if (con.pos.length) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(con.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(con.nor, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(con.col, 3));
    g.setIndex(con.idx);
    const m = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }));
    m.frustumCulled = false; m.receiveShadow = true; m.castShadow = true; scene.add(m);
  }
  BR.setCount(nBridge);
  brStat.minClearM = +brStat.minClearM.toFixed(2); brStat.maxBuryM = +brStat.maxBuryM.toFixed(2);
  brStat.spanMinClearM = +brStat.spanMinClearM.toFixed(2); brStat.spanMaxBuryM = +brStat.spanMaxBuryM.toFixed(2);
  brStat.maxLiftM = +brStat.maxLiftM.toFixed(2);
  if (brStat.spanMinClearNonHumpM > 1e8) brStat.spanMinClearNonHumpM = null; else brStat.spanMinClearNonHumpM = +brStat.spanMinClearNonHumpM.toFixed(2);
  brStat.humpSuspects.sort((a, b) => b.needLift - a.needLift);
  brStat.midBuriedList.sort((a, b) => a.midCl - b.midCl);
  window.__zgBridges = { ways: nBridge, segs: BR.segs.length, stat: brStat };
}

// =====================================================================
//  TUNNELS：把 OSM tunnel=* 的车行道建成真隧道
//  隧道罩 = 两侧内壁（暗） + 洞顶棚（暗） + 外壁/覆土顶板（浅混凝土/绿化）
//         + 两端 U 形洞门（门柱/门楣/翼墙/铭牌） + 洞顶自发光灯带 + 洞内路面压暗层
//  洞口两端地形沿路已压平为 0，路网原路面照常绘制（隧道只是给路加了个“罩子”）
// =====================================================================
const TN_SEGS = []; // { x1, z1, x2, z2, hw } 原始折线段（树木避让用）
function inTunnel(x, z) {
  for (let i = 0; i < TN_SEGS.length; i++) {
    const s = TN_SEGS[i], dx = s.x2 - s.x1, dz = s.z2 - s.z1, L2 = dx * dx + dz * dz;
    let t = L2 > 0 ? ((x - s.x1) * dx + (z - s.z1) * dz) / L2 : 0;
    if (t < 0 || t > 1) continue;
    const px = s.x1 + dx * t, pz = s.z1 + dz * t;
    if ((x - px) * (x - px) + (z - pz) * (z - pz) <= s.hw * s.hw) return true;
  }
  return false;
}
function buildTunnels() {
  TN_SEGS.length = 0;
  const pos = [], nor = [], col = [], idx = [];  // 隧道结构（Lambert + 顶点色）
  const ovP = [], ovI = [];                      // 洞内路面压暗层（半透明黑）
  const lp = [];                                 // 顶灯发光条（Basic 自发光）
  const quad = (w0, w1, w2, w3, nx, ny, nz, r, g, b) => {
    const b0 = pos.length / 3;
    for (const w of [w0, w1, w2, w3]) { pos.push(w[0], w[1], w[2]); nor.push(nx, ny, nz); col.push(r / 255, g / 255, b / 255); }
    idx.push(b0, b0 + 1, b0 + 2, b0, b0 + 2, b0 + 3);
  };
  let nTun = 0, totalLen = 0, lampN = 0;
  for (const r of DATA.roads) {
    if (!r.tn || r.b || r.c > 2 || r.w < 6) continue;
    const p = r.p, n = p.length >> 1;
    if (n < 2) continue;
    const cum = new Float32Array(n);
    for (let i = 1; i < n; i++) cum[i] = cum[i - 1] + Math.hypot(p[i * 2] - p[i * 2 - 2], p[i * 2 + 1] - p[i * 2 - 1]);
    const L = cum[n - 1];
    if (L < 16) continue;
    // 加密 ≤6 m 采样
    const q = [];
    for (let i = 0; i < n - 1; i++) {
      const x1 = p[i * 2], z1 = p[i * 2 + 1], x2 = p[i * 2 + 2], z2 = p[i * 2 + 3];
      const segL = cum[i + 1] - cum[i], k = Math.max(1, Math.ceil(segL / 6));
      for (let m = 0; m < k; m++) q.push([x1 + ((x2 - x1) * m) / k, z1 + ((z2 - z1) * m) / k, cum[i] + (segL * m) / k]);
    }
    q.push([p[(n - 1) * 2], p[(n - 1) * 2 + 1], L]);
    const hw = r.w / 2;
    const hwIn = hw + 0.2, WT = 0.45, hwOut = hwIn + WT, hwR = hwOut + 0.3; // hwR：顶板出挑 0.3 m 盖住外壁顶边
    const H = r.c === 0 ? 5.0 : r.c === 1 ? 4.6 : 4.2;   // 净高
    const ROOF = H + 0.55;
    const dy = (nTun % 2) * 0.07;                         // 双洞顶板错开 7 cm，避免共面闪烁
    const eOff = (nTun % 2) * 0.09;                       // 双洞洞门错开 9 cm
    for (let i = 0; i < n - 1; i++) TN_SEGS.push({ x1: p[i * 2], z1: p[i * 2 + 1], x2: p[i * 2 + 2], z2: p[i * 2 + 3], hw: hwOut + 0.6 });
    for (let i = 0; i < q.length - 1; i++) {
      const ax = q[i][0], az = q[i][1], bx = q[i + 1][0], bz = q[i + 1][1];
      let tx = bx - ax, tz = bz - az; const len = Math.hypot(tx, tz); if (len < 0.01) continue;
      tx /= len; tz /= len;
      const nx = -tz, nz = tx;
      const P = (px, pz, off, y) => [px + nx * off, y, pz + nz * off];
      // 内壁左（法线朝洞内 +n）
      quad(P(ax, az, -hwIn, 0), P(bx, bz, -hwIn, 0), P(bx, bz, -hwIn, H), P(ax, az, -hwIn, H), nx, 0, nz, 38, 40, 44);
      // 内壁右（法线朝洞内 -n）
      quad(P(ax, az, hwIn, 0), P(ax, az, hwIn, H), P(bx, bz, hwIn, H), P(bx, bz, hwIn, 0), -nx, 0, -nz, 38, 40, 44);
      // 内顶棚（朝下）
      quad(P(ax, az, -hwIn, H), P(ax, az, hwIn, H), P(bx, bz, hwIn, H), P(bx, bz, -hwIn, H), 0, -1, 0, 24, 26, 30);
      // 外壁（浅混凝土）
      quad(P(ax, az, -hwOut, 0), P(ax, az, -hwOut, ROOF + dy), P(bx, bz, -hwOut, ROOF + dy), P(bx, bz, -hwOut, 0), -nx, 0, -nz, 98, 96, 90);
      quad(P(ax, az, hwOut, 0), P(bx, bz, hwOut, 0), P(bx, bz, hwOut, ROOF + dy), P(ax, az, hwOut, ROOF + dy), nx, 0, nz, 98, 96, 90);
      // 顶板（覆土绿化）
      quad(P(ax, az, -hwR, ROOF + dy), P(bx, bz, -hwR, ROOF + dy), P(bx, bz, hwR, ROOF + dy), P(ax, az, hwR, ROOF + dy), 0, 1, 0, 100, 116, 92);
      // 洞内路面压暗层
      const b0 = ovP.length / 3;
      const o1 = P(ax, az, -hwIn, 0.115), o2 = P(ax, az, hwIn, 0.115), o3 = P(bx, bz, hwIn, 0.115), o4 = P(bx, bz, -hwIn, 0.115);
      ovP.push(o1[0], o1[1], o1[2], o2[0], o2[1], o2[2], o3[0], o3[1], o3[2], o4[0], o4[1], o4[2]);
      ovI.push(b0, b0 + 1, b0 + 2, b0, b0 + 2, b0 + 3);
    }
    // 两端 U 形洞门（门柱 + 上梁 + 翼墙 + 红褐铭牌）
    const endList = [[q[0], q[1], 1], [q[q.length - 1], q[q.length - 2], -1]];
    for (const [e, ein, sgn] of endList) {
      let tx = (e[0] - ein[0]) * sgn, tz = (e[1] - ein[1]) * sgn; const tl = Math.hypot(tx, tz) || 1; tx /= tl; tz /= tl;
      const nx = -tz, nz = tx;
      const ex = e[0] + tx * eOff, ez = e[1] + tz * eOff;
      const WING = 2.6, TOPH = ROOF + 1.15;
      const P2 = (off, y) => [ex + nx * off, y, ez + nz * off];
      // 左门柱 + 左翼墙
      quad(P2(-hwOut - WING, 0), P2(-hwOut - WING, TOPH), P2(-hwIn, TOPH), P2(-hwIn, 0), tx, 0, tz, 178, 176, 168);
      // 右门柱 + 右翼墙
      quad(P2(hwIn, 0), P2(hwIn, TOPH), P2(hwOut + WING, TOPH), P2(hwOut + WING, 0), tx, 0, tz, 178, 176, 168);
      // 门楣
      quad(P2(-hwOut - WING, H), P2(-hwOut - WING, TOPH), P2(hwOut + WING, TOPH), P2(hwOut + WING, H), tx, 0, tz, 178, 176, 168);
      // 铭牌（红褐色横条）
      quad(P2(-hw, H + 0.16), P2(-hw, H + 0.46), P2(hw, H + 0.46), P2(hw, H + 0.16), tx, 0, tz, 122, 52, 44);
    }
    // 洞顶灯带：约 22 m 一条，贴顶棚中线下方（自发光暖白）
    const nl = Math.max(2, Math.round(L / 22));
    for (let k = 0; k < nl; k++) {
      const s = ((k + 0.5) / nl) * L;
      let j = 0; while (j < q.length - 2 && q[j + 1][2] < s) j++;
      const segL = q[j + 1][2] - q[j][2] || 1, tt = (s - q[j][2]) / segL;
      const px = q[j][0] + (q[j + 1][0] - q[j][0]) * tt, pz = q[j][1] + (q[j + 1][1] - q[j][1]) * tt;
      let ltx = q[j + 1][0] - q[j][0], ltz = q[j + 1][1] - q[j][1]; const ll = Math.hypot(ltx, ltz) || 1; ltx /= ll; ltz /= ll;
      const lnx = -ltz, lnz = ltx, hl = 0.8, hwL = 0.17, ly = H - 0.08;
      const b0 = lp.length / 3;
      lp.push(px - ltx * hl - lnx * hwL, ly, pz - ltz * hl - lnz * hwL, px + ltx * hl - lnx * hwL, ly, pz + ltz * hl - lnz * hwL, px + ltx * hl + lnx * hwL, ly, pz + ltz * hl + lnz * hwL, px - ltx * hl + lnx * hwL, ly, pz - ltz * hl + lnz * hwL);
      lampN++;
    }
    nTun++; totalLen += L;
  }
  if (pos.length) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.setIndex(idx);
    const m = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }));
    m.frustumCulled = false; m.receiveShadow = true; m.castShadow = true; scene.add(m);
  }
  if (ovP.length) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(ovP, 3));
    g.setIndex(ovI);
    const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: 0x06080c, transparent: true, opacity: 0.46, depthWrite: false, side: THREE.DoubleSide }));
    m.frustumCulled = false; m.renderOrder = 2; scene.add(m);
  }
  if (lp.length) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(lp, 3));
    const li = [];
    for (let i = 0; i < lp.length / 3; i += 4) li.push(i, i + 1, i + 2, i, i + 2, i + 3);
    g.setIndex(li);
    const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: 0xffe2a4, side: THREE.DoubleSide }));
    m.frustumCulled = false; scene.add(m);
  }
  window.__zgTunnels = { ways: nTun, len: Math.round(totalLen), lamps: lampN };
}

function buildWaterRibbon(waters, y, polys) {
  return _buildWaterRibbon(waters, y, polys, { THREE });
}

function buildNature() {
  waterMat = makeWaterMaterial();
  if (DATA.water.length) {
    // V4.0 A3 水面单层/贴地规则：小水面（<8 万 m²）若回落到河道水位且轮廓地形高差 >4 m（陡坡溪/塘），
    // 平面水片无解（必然被埋或悬空）→ 改贴地水面（随本地地形 +0.06 m）；其余保持平面按 waterYFor 抬水。
    const flatW = [], drapeW = [];
    for (const w of DATA.water) {
      const yy = waterYFor(w);
      let steep = false;
      if (Math.abs(yy - WATER_Y) < 0.01) {
        const p = w.p; let area = 0, mn = 1e9, mx = -1e9;
        for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) area += p[j] * p[i + 1] - p[i] * p[j + 1];
        area = Math.abs(area) / 2;
        if (area < 80000) {
          for (let i = 0; i < p.length; i += 2) { const t = terrSample(p[i], p[i + 1]); if (t < mn) mn = t; if (t > mx) mx = t; }
          // 进度 47：即使坡度不大，若回落河道水位时整片地形都远高于水面（mn > WATER_Y+1.5），平面水片会被 100% 被埋 → 改贴地
          if (mx - mn > 4 || mn > WATER_Y + 1.5) steep = true;
        }
      }
      (steep ? drapeW : flatW).push(w);
    }
    if (flatW.length) {
      const water = layerize(buildPolygons(flatW, waterYFor, () => [46, 122, 164], 0.93, waterMat), LAYER.water);
      water.userData.zgWater = 'poly';   // V3.8.2 S2：水域多边形（湖/塘），供 check-ground 区分统计
      scene.add(water);
    }
    if (drapeW.length) {
      const dw = buildConformalPolygons(drapeW, 0.06, () => [46, 122, 164], waterMat);
      if (dw) { const water = layerize(dw, LAYER.water); water.userData.zgWater = 'poly'; scene.add(water); }
    }
  }
  if (DATA.waters.length) {
    const g = buildWaterRibbon(DATA.waters, 0.15, DATA.water);   // 水面单层：多边形范围内的河道 ribbon 不重复生成
    const m = layerize(new THREE.Mesh(g, waterMat), LAYER.water);
    m.userData.zgWater = 'river';   // V3.8.2 S2：河道 ribbon（固定水位，非贴地要素）
    m.frustumCulled = false; scene.add(m);
  }
  // V3.8.2 S2：绿地/林地/公园改为「按地形格裁剪的严格共形贴地」（原递归细分实测穿插面积 56%~59%）
  const addGreen = (list, y, colorFn) => { const m = buildConformalPolygons(list, y, colorFn); if (m) { m.receiveShadow = true; scene.add(layerize(m, LAYER.green)); } };
  if (DATA.parks.length) addGreen(DATA.parks, 0.06, () => [100, 180, 108]);
  if (DATA.greens.length) addGreen(DATA.greens, 0.05, (p) => (p.n ? [114, 180, 102] : [106, 176, 106]));
  if (DATA.forests.length) addGreen(DATA.forests, 0.055, () => [84, 152, 96]);
}

// =====================================================================
//  SCENERY: 树木 + 路灯（InstancedMesh 合批）
// =====================================================================
// （makeGlowTexture / makeBeamTexture 已迁至 render/textures.js）

function buildScenery() {
  let seedNum = 998244353;
  const rng = () => { seedNum = (seedNum * 1664525 + 1013904223) >>> 0; return seedNum / 4294967296; };
  const nearLM = (x, z, r) => { for (const lm of LM) if ((lm.x - x) ** 2 + (lm.z - z) ** 2 < r * r) return true; return false; };
  const trees = [];
  const addTrees = (list, density, capPer, minScale, maxScale) => {
    for (const poly of list) {
      const p = poly.p;
      let a = 1e9, b = -1e9, c = 1e9, d = -1e9;
      for (let i = 0; i < p.length; i += 2) { a = Math.min(a, p[i]); b = Math.max(b, p[i]); c = Math.min(c, p[i + 1]); d = Math.max(d, p[i + 1]); }
      const area = (b - a) * (d - c);
      if (area < 140) continue;
      const want = Math.min(capPer, Math.max(2, Math.round(area / density)));
      let tries = want * 3, placed = 0;
      while (placed < want && tries-- > 0 && trees.length < 5200) {
        const x = a + rng() * (b - a), z = c + rng() * (d - c);
        if (!pointInPoly(x, z, p)) continue;
        if (buildingAt(x, z) || isInWater(x, z) || nearLM(x, z, 62)) continue;
        if (BR.count && bridgeDeckAt(x, z) > terrSample(x, z) + 0.22) continue; // 桥面投影内不种树
        if (TN_SEGS.length && inTunnel(x, z)) continue; // 隧道罩内不种树
        trees.push({ x, z, s: minScale + rng() * (maxScale - minScale), rot: rng() * TAU, hue: rng() });
        placed++;
      }
    }
  };
  addTrees(DATA.parks, 58, 95, 1.05, 1.75);
  addTrees(DATA.greens, 260, 14, 0.8, 1.35);
  addTrees(DATA.forests, 90, 220, 1.15, 1.95);

  const dummy = new THREE.Object3D(), col = new THREE.Color();
  if (trees.length) {
    const N = trees.length;
    const trunkGeo = new THREE.CylinderGeometry(0.16, 0.3, 1, 6); trunkGeo.translate(0, 0.5, 0);
    const crownGeo = new THREE.IcosahedronGeometry(1, QUALITY === 'high' ? 1 : 0);   // V3.8.1: mid/low 树冠 20 面（省 ~450k 三角）
    const trunkMesh = new THREE.InstancedMesh(trunkGeo, new THREE.MeshLambertMaterial({ color: 0xffffff }), N);
    const crownMesh = new THREE.InstancedMesh(crownGeo, new THREE.MeshLambertMaterial({ color: 0xffffff }), N);
    const crownPal = [[60, 122, 66], [74, 140, 74], [50, 106, 64], [92, 152, 80], [102, 160, 86], [126, 148, 72]];
    const trunkPal = [[92, 66, 46], [104, 76, 52], [78, 56, 42]];
    for (let i = 0; i < N; i++) {
      const t = trees[i];
      const th = (2.4 + t.hue * 1.7) * t.s;
      const ty = terrSample(t.x, t.z) - 0.15;
      dummy.position.set(t.x, ty, t.z); dummy.rotation.set(0, t.rot, 0); dummy.scale.set(t.s, th, t.s); dummy.updateMatrix();
      trunkMesh.setMatrixAt(i, dummy.matrix);
      const tp = trunkPal[i % 3]; col.setRGB(tp[0] / 255, tp[1] / 255, tp[2] / 255); trunkMesh.setColorAt(i, col);
      const cr = (2.0 + (1 - t.hue) * 1.15) * t.s;
      dummy.position.set(t.x, ty + th + cr * 0.56, t.z); dummy.rotation.set(0, t.rot, 0); dummy.scale.set(cr, cr * (0.92 + t.hue * 0.4), cr); dummy.updateMatrix();
      crownMesh.setMatrixAt(i, dummy.matrix);
      const cp = crownPal[Math.floor(t.hue * 131) % crownPal.length]; col.setRGB(cp[0] / 255, cp[1] / 255, cp[2] / 255); crownMesh.setColorAt(i, col);
    }
    trunkMesh.castShadow = false; crownMesh.castShadow = true;
    trunkMesh.userData.zgGround = 'tree';   // V3.8.2 S2：供 check-ground 复算落地高差（树干底面即实例原点）
    trunkMesh.frustumCulled = false; crownMesh.frustumCulled = false;
    trunkMesh.instanceMatrix.needsUpdate = true; crownMesh.instanceMatrix.needsUpdate = true;
    if (trunkMesh.instanceColor) trunkMesh.instanceColor.needsUpdate = true;
    if (crownMesh.instanceColor) crownMesh.instanceColor.needsUpdate = true;
    scene.add(trunkMesh, crownMesh);
  }

  // ---- 路灯：主干道 / 次干道两侧交替 ----
  const lamps = LAMPS; lamps.length = 0;
  for (const r of DATA.roads) {
    if (r.c > 1 || r.w < 8) continue;
    const p = r.p; let acc = 0, side = 1;
    const step = 46;
    for (let i = 0; i < p.length - 2; i += 2) {
      const x1 = p[i], z1 = p[i + 1], x2 = p[i + 2], z2 = p[i + 3];
      const len = Math.hypot(x2 - x1, z2 - z1);
      if (len < 1) continue;
      const dx = (x2 - x1) / len, dz = (z2 - z1) / len;
      let d = step - acc;
      while (d < len && lamps.length < 2600) {
        const t = d / len;
        const off = r.w / 2 + 1.0;
        const x = x1 + (x2 - x1) * t - dz * side * off;
        const z = z1 + (z2 - z1) * t + dx * side * off;
        if (!buildingAt(x, z) && !isInWater(x, z) && !nearLM(x, z, 60)) {
          const ax = -dz * side, az = dx * side;
          lamps.push({ x, z, a: Math.atan2(-az, ax), hx: x + ax * 1.72, hz: z + az * 1.72 });
        }
        side = -side; d += step;
      }
      acc = (acc + len) % step;
    }
  }
  if (lamps.length) {
    const NL = lamps.length;
    const poleGeo = new THREE.CylinderGeometry(0.085, 0.15, 7.4, 6); poleGeo.translate(0, 3.7, 0);
    const armGeo = new THREE.BoxGeometry(1.75, 0.1, 0.1); armGeo.translate(0.85, 7.36, 0);
    const headGeo = new THREE.BoxGeometry(0.64, 0.16, 0.3); headGeo.translate(1.72, 7.26, 0);
    const poleMat = new THREE.MeshLambertMaterial({ color: 0x2c3136 });
    const poleMesh = new THREE.InstancedMesh(poleGeo, poleMat, NL);
    poleMesh.userData.zgGround = 'lamp';   // V3.8.2 S2：供 check-ground 复算落地高差（灯杆底面即实例原点）
    const armMesh = new THREE.InstancedMesh(armGeo, poleMat, NL);
    const headMesh = new THREE.InstancedMesh(headGeo, new THREE.MeshBasicMaterial({ color: 0xffe2a8 }), NL);
    const haloPos = new Float32Array(NL * 3);
    for (let i = 0; i < NL; i++) {
      const L = lamps[i];
      const ly = groundH(L.x, L.z);   // V3.8.2 S2：灯杆落地（此前写死 y=0，与地形高差最大 39 m，灯杆被埋/悬空）
      dummy.position.set(L.x, ly, L.z); dummy.rotation.set(0, L.a, 0); dummy.scale.set(1, 1, 1); dummy.updateMatrix();
      L.y = ly;
      poleMesh.setMatrixAt(i, dummy.matrix); armMesh.setMatrixAt(i, dummy.matrix); headMesh.setMatrixAt(i, dummy.matrix);
      haloPos[i * 3] = L.hx; haloPos[i * 3 + 1] = ly + 7.2; haloPos[i * 3 + 2] = L.hz;
    }
    poleMesh.frustumCulled = false; armMesh.frustumCulled = false; headMesh.frustumCulled = false;
    poleMesh.instanceMatrix.needsUpdate = true; armMesh.instanceMatrix.needsUpdate = true; headMesh.instanceMatrix.needsUpdate = true;
    scene.add(poleMesh, armMesh, headMesh);
    const haloGeo = new THREE.BufferGeometry();
    haloGeo.setAttribute('position', new THREE.BufferAttribute(haloPos, 3));
    lampGlowMat = new THREE.PointsMaterial({ map: makeGlowTexture(), size: 9.5, sizeAttenuation: true, transparent: true, opacity: 0, color: 0xffc98a, depthWrite: false, blending: THREE.AdditiveBlending, fog: false });
    const halos = new THREE.Points(haloGeo, lampGlowMat);
    halos.frustumCulled = false;
    scene.add(halos);
    lampMeshes = { pole: poleMesh, arm: armMesh, head: headMesh, halo: haloGeo.getAttribute('position') };
    window.__zgLamps = { count: LAMPS.length, list: LAMPS, meshes: lampMeshes, knock: knockLamp };
    // 夜间地面光斑：每根路灯在灯头正下方一块贴地渐变光斑（白天 opacity=0，不产生明显开销）
    const poolGeo = new THREE.PlaneGeometry(1, 1); poolGeo.rotateX(-Math.PI / 2);
    lampPoolMat = new THREE.MeshBasicMaterial({ map: makeGlowTexture(), color: 0xffc98a, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, fog: false });
    lampPoolMesh = new THREE.InstancedMesh(poolGeo, lampPoolMat, NL);
    lampPoolMesh.frustumCulled = false;
    lampPoolMesh.renderOrder = 2;
    const pd = new THREE.Object3D();
    for (let i = 0; i < NL; i++) {
      const L = lamps[i];
      pd.position.set(L.hx, terrSample(L.hx, L.hz) + 0.16, L.hz);
      pd.rotation.set(0, 0, 0);
      pd.scale.set(11.5, 1, 11.5);
      pd.updateMatrix(); lampPoolMesh.setMatrixAt(i, pd.matrix);
    }
    lampPoolMesh.instanceMatrix.needsUpdate = true;
    scene.add(lampPoolMesh);
  }
}

// 车灯光束贴图：顶点（车头，v=1）亮 → 远端（v=0）淡出
// 车辆前照灯：锥形光束 + 车头地面光斑（Additive，夜间由 updateCarLights 点亮）
function attachHeadlights(g, type) {
  if (!headConeGeo) {
    headConeGeo = new THREE.ConeGeometry(2.9, 13, 14, 1, true);
    headConeGeo.rotateX(-Math.PI / 2);
    headConeGeo.translate(0, 0, 6.5);
    headConeMat = new THREE.MeshBasicMaterial({ map: makeBeamTexture(), color: 0xfff1cf, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false });
    headPoolGeo = new THREE.PlaneGeometry(1, 1); headPoolGeo.rotateX(-Math.PI / 2);
    headPoolMat = new THREE.MeshBasicMaterial({ map: makeGlowTexture(), color: 0xffe2b0, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, fog: false });
  }
  const cone = new THREE.Mesh(headConeGeo, headConeMat);
  cone.position.set(0, 0.74, type.len / 2 - 0.02);
  cone.renderOrder = 4;
  g.add(cone);
  const pool = new THREE.Mesh(headPoolGeo, headPoolMat);
  pool.position.set(0, 0.17, type.len / 2 + 6.2);
  pool.scale.set(7.2, 1, 11.5);
  pool.renderOrder = 3;
  g.add(pool);
  cone.visible = false; pool.visible = false;
  cone.userData.dynamic = true; pool.userData.dynamic = true;
  const entry = { cone, pool, model: g, always: false };
  carLights.push(entry);
  g.userData.lights = entry;
}
// 只在夜间 / 黄昏点亮：AI 车流（always）+ 玩家当前驾驶的车
function updateCarLights() {
  if (!carLights.length) return;
  const T = TIME_MODES[state.timeIdx];
  const nk = T.night >= 0.5 ? 1 : (T.night > 0.15 ? 0.5 : 0);
  const pcModel = player && player.inCar ? player.inCar.model : null;
  if (headConeMat) { headConeMat.opacity = 0.13 * nk; headPoolMat.opacity = 0.34 * nk; }
  for (const cl of carLights) {
    const on = nk > 0 && (cl.always || cl.model === pcModel);
    if (cl.cone.visible !== on) { cl.cone.visible = on; cl.pool.visible = on; }
  }
}

// 建筑集群几何已迁至 city/cluster-geometry.js：createClusterGeometry({...})
// 原 roofQuad/roofTri/roofBox、buildClusterGeometry、buildClusterMesh、markClusterDirty、flushDirtyClusters 已迁出

// =====================================================================
//  LANDMARKS
// =====================================================================
const glowRefs = []; // emissive-ish materials adjusted at night
// 地标辅助函数（basicGlow / lambert / box / cyl / groundNear / mergeStaticGroup / addLandmarkBase）
// 已迁至 city/landmark-helpers.js：createLandmarkHelpers({...})
let ferrisWheel = null, bigLanterns = [], landmarkGroups = [], pickups = [], rideableDinos = [];

const { basicGlow, lambert, box, cyl, groundNear, mergeStaticGroup, addLandmarkBase } = createLandmarkHelpers({
  THREE, glowRefs, buildingAt, TAU, terrSample, PAD_INFO, LM_R, getScene: () => scene, landmarkGroups, window,
});
const { beamBetween, cylBetween, signPlane, makeChineseRoof, archShellGeo, doubleLambert, nearestRiverAt, riverBankSegs, lmTexMat, PLANK_M, LATTICE_M, WOODWALL_M, STONE_TEX_M } = createLandmarkUtils({
  THREE, DATA, glowRefs, makeSignTexture, makeCanvas, box,
});
// 地标落位台基（addLandmarkBase）与静态合批（mergeStaticGroup）已迁至 city/landmark-helpers.js
// 15 处地标生成已迁至 city/landmarks.js：createLandmarks({...})（buildLandmarkCaideng … buildLandmarkAiye）
const { buildLandmarkCaideng, buildLandmarkSalt, buildLandmarkShenhai, buildLandmarkDinoMuseum, buildLandmarkFangte, buildLandmarkLanternWorld, buildLandmarkNanhu, buildLandmarkLaoyan, buildLandmarkGov, buildLandmarkWangyemiao, buildLandmarkCldMuseum, buildLandmarkZiliujingOldStreet, buildLandmarkGongjing, buildLandmarkZhangGarden, buildLandmarkAiye } = createLandmarks({
  THREE, DATA, LM, TAU, lerp, terrSample, window, setFerrisWheel: (v) => { ferrisWheel = v; },
  makeSign, makeCanvas, makeChineseRoof, signPlane, beamBetween, archShellGeo, doubleLambert,
  basicGlow, lambert, box, cyl, cylBetween, lmTexMat, PLANK_M, LATTICE_M, WOODWALL_M, STONE_TEX_M,
  nearestRiverAt, riverBankSegs, addLandmarkBase, makeDinoModel,
});


// =====================================================================
//  DINO MODEL (statue + rideable + mount)
// =====================================================================
function makeDinoModel(colBody, colBelly, isStatue) {
  const g = new THREE.Group();
  const bodyMat = new THREE.MeshLambertMaterial({ color: colBody });
  const bellyMat = new THREE.MeshLambertMaterial({ color: colBelly });
  const darkMat = new THREE.MeshLambertMaterial({ color: 0x272b33 });
  const goldMat = new THREE.MeshLambertMaterial({ color: 0xffc94d });
  const teethMat = new THREE.MeshLambertMaterial({ color: 0xf5f0e0 });
  // 躯干（参考霸王龙比例：窄而深，前倾）
  const body = box(1.9, 2.15, 4.4, bodyMat, 0, 3.62, -0.15); body.rotation.x = -0.1; g.add(body);
  g.add(box(1.72, 1.55, 1.7, bodyMat, 0, 3.78, 1.6));            // 胸
  g.add(box(1.45, 1.05, 3.5, bellyMat, 0, 3.0, 0.15));            // 腹
  g.add(box(1.1, 1.9, 0.9, bellyMat, 0, 3.45, 2.35));             // 颈前浅色
  // 颈 + 头
  const neck = box(1.12, 1.75, 1.35, bodyMat, 0, 5.02, 2.38); neck.rotation.x = -0.52; g.add(neck);
  g.add(box(1.34, 1.22, 2.1, bodyMat, 0, 6.06, 3.5));             // 头
  g.add(box(1.06, 0.72, 1.45, bodyMat, 0, 5.94, 4.55));           // 吻部
  g.add(box(1.42, 0.22, 0.72, bodyMat, 0, 6.6, 3.92));            // 眉骨
  g.add(box(1.02, 0.3, 1.75, bellyMat, 0, 5.42, 4.02));           // 下颌
  // 牙
  for (let i = 0; i < 5; i++) {
    for (const s of [-1, 1]) {
      const t = new THREE.Mesh(new THREE.ConeGeometry(0.085, 0.3, 5), teethMat);
      t.position.set(s * 0.44, 5.5, 3.95 + i * 0.34); t.rotation.x = Math.PI; g.add(t);
    }
  }
  // 眼睛
  for (const s of [-1, 1]) {
    const e = new THREE.Mesh(new THREE.SphereGeometry(0.17, 8, 8), new THREE.MeshBasicMaterial({ color: 0xffe36a }));
    e.position.set(s * 0.68, 6.3, 4.3); g.add(e);
    const brow = box(0.36, 0.14, 0.42, bodyMat, s * 0.66, 6.52, 4.2); brow.rotation.z = -s * 0.25; g.add(brow);
  }
  // 头顶金色角冠
  for (const s of [-1, 1]) {
    const horn = new THREE.Mesh(new THREE.ConeGeometry(0.17, 0.62, 6), goldMat);
    horn.position.set(s * 0.4, 6.92, 3.25); horn.rotation.x = -0.35; g.add(horn);
  }
  // 尾巴（4 段渐细）
  const tailSegs = [];
  const ty = [3.55, 3.5, 3.42, 3.34], tz = [-2.55, -4.05, -5.45, -6.65], tw = [1.6, 1.25, 0.9, 0.6], th = [1.55, 1.2, 0.9, 0.62], tl = [1.65, 1.5, 1.35, 1.1];
  for (let i = 0; i < 4; i++) {
    const seg = box(tw[i], th[i], tl[i], bodyMat, 0, ty[i], tz[i]);
    g.add(seg); tailSegs.push(seg);
  }
  // 后肢（大腿 / 小腿 / 脚掌 成组，便于摆动）
  const legs = [];
  for (const s of [-1, 1]) {
    const leg = new THREE.Group();
    leg.add(box(1.0, 1.75, 1.55, bodyMat, 0, 2.05, 0.12));
    leg.add(box(0.72, 1.25, 0.78, bodyMat, 0, 0.95, 0.32));
    leg.add(box(0.95, 0.36, 1.55, darkMat, 0, 0.2, 0.62));
    leg.position.set(s * 0.98, 0, -0.45);
    g.add(leg); legs.push(leg);
    // 小短手
    const arm = box(0.3, 0.82, 0.34, bodyMat, s * 1.02, 3.82, 2.22); arm.rotation.x = 0.8; g.add(arm);
  }
  // 背棘
  for (let i = 0; i < 7; i++) {
    const sp = new THREE.Mesh(new THREE.ConeGeometry(0.24 - i * 0.02, 0.66 - i * 0.04, 5), goldMat);
    sp.position.set(0, 4.86 - i * 0.07, 1.35 - i * 0.82); g.add(sp);
  }
  // 鞍座
  if (!isStatue) {
    g.add(box(1.5, 0.26, 1.85, new THREE.MeshLambertMaterial({ color: 0x4a2f22 }), 0, 4.76, 0.05));
    g.add(box(1.62, 0.16, 0.34, new THREE.MeshLambertMaterial({ color: 0xffc94d }), 0, 4.94, 0.9));
  }
  g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  g.userData = { legs, tailSegs };
  return g;
}

function spawnRideableDino(nearX, nearZ, name) {
  let pos;
  const s = (typeof findSpawnNear === 'function') ? findSpawnNear(nearX, nearZ) : null;
  if (s && (s[0] !== nearX || s[1] !== nearZ)) {
    // 放在出生视线轴线的侧旁，既不挡路又一眼能看到
    const dx = nearX - s[0], dz = nearZ - s[1];
    const dl = Math.hypot(dx, dz) || 1;
    const ox = s[0] + (-dz / dl) * 11 + (dx / dl) * 15, oz = s[1] + (dx / dl) * 11 + (dz / dl) * 15;
    pos = buildingAt(ox, oz) ? groundNear(s[0], s[1], 8) : [ox, oz];
  } else {
    pos = groundNear(nearX, nearZ, 26);
  }
  const model = makeDinoModel(0xd97a3e, 0xf2d5a0, false);
  model.scale.set(1.15, 1.15, 1.15);
  model.position.set(pos[0], groundH(pos[0], pos[1]), pos[1]);
  model.rotation.y = Math.random() * TAU;
  scene.add(model);
  const d = { model, x: pos[0], z: pos[1], heading: model.rotation.y, mounted: false, name, walkT: 0 };
  rideableDinos.push(d);
  return d;
}

// =====================================================================
//  PLAYER
// =====================================================================
function makePlayerModel() {
  const g = new THREE.Group();
  const yellow = new THREE.MeshLambertMaterial({ color: 0xffc43a });
  const skin = new THREE.MeshLambertMaterial({ color: 0xf1c9a5 });
  const navy = new THREE.MeshLambertMaterial({ color: 0x1e2b3d });
  const pack = new THREE.MeshLambertMaterial({ color: 0x2b3a4a });
  const mint = new THREE.MeshBasicMaterial({ color: 0x93f5d6 });
  const torso = box(0.86, 0.95, 0.5, yellow, 0, 1.45, 0); g.add(torso);
  const head = box(0.56, 0.56, 0.56, skin, 0, 2.25, 0); g.add(head);
  g.add(box(0.62, 0.2, 0.62, yellow, 0, 2.58, 0)); // cap
  g.add(box(0.64, 0.08, 0.3, navy, 0, 2.56, 0.38)); // brim
  // backpack
  g.add(box(0.66, 0.72, 0.3, pack, 0, 1.48, -0.38));
  g.add(box(0.36, 0.1, 0.05, mint, 0, 1.56, -0.56));
  const eyes = new THREE.MeshBasicMaterial({ color: 0x1b2430 });
  for (const s of [-1, 1]) g.add(box(0.08, 0.08, 0.04, eyes, s * 0.14, 2.28, 0.29));
  // arms
  const armL = new THREE.Group(); armL.position.set(-0.56, 1.86, 0);
  const armLM = box(0.26, 0.78, 0.28, yellow, 0, -0.36, 0); armL.add(armLM);
  const handL = box(0.24, 0.2, 0.26, skin, 0, -0.82, 0); armL.add(handL);
  g.add(armL);
  const armR = new THREE.Group(); armR.position.set(0.56, 1.86, 0);
  const armRM = box(0.26, 0.78, 0.28, yellow, 0, -0.36, 0); armR.add(armRM);
  const handR = box(0.24, 0.2, 0.26, skin, 0, -0.82, 0); armR.add(handR);
  g.add(armR);
  // gun on right hand
  const gun = box(0.18, 0.42, 0.95, new THREE.MeshLambertMaterial({ color: 0x263240 }), 0, -0.86, 0.36); armR.add(gun);
  const gunTip = box(0.14, 0.14, 0.16, mint, 0, -0.86, 0.86); armR.add(gunTip);
  // legs
  const legL = new THREE.Group(); legL.position.set(-0.22, 0.95, 0);
  legL.add(box(0.3, 0.86, 0.32, navy, 0, -0.43, 0)); legL.add(box(0.32, 0.16, 0.46, new THREE.MeshLambertMaterial({ color: 0xf2f2f2 }), 0, -0.86, 0.06));
  g.add(legL);
  const legR = new THREE.Group(); legR.position.set(0.22, 0.95, 0);
  legR.add(box(0.3, 0.86, 0.32, navy, 0, -0.43, 0)); legR.add(box(0.32, 0.16, 0.46, new THREE.MeshLambertMaterial({ color: 0xf2f2f2 }), 0, -0.86, 0.06));
  g.add(legR);
  g.userData = { armL, armR, legL, legR, head, torso, gunTip };
  return g;
}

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
//  VEHICLES
// =====================================================================
const cars = [];
const traffic = [];
const CAR_TYPES = [
  { name: '旅行轿车', w: 1.9, h: 1.35, len: 4.5, max: 42 },
  { name: '盐都出租车', w: 1.9, h: 1.45, len: 4.6, max: 38, taxi: true },
  { name: '面包车', w: 2.0, h: 1.9, len: 4.9, max: 32 },
  { name: '盐都巴士', w: 2.5, h: 3.0, len: 10.5, max: 26, bus: true },
  { name: '红色跑车', w: 2.0, h: 1.15, len: 4.4, max: 52, sports: true },
];
const CAR_COLORS = [0x3f7fd6, 0xe9eef2, 0xd8453a, 0x6c7a89, 0xffc43a, 0x42b883, 0x8e5cd9, 0x2fa8c9];

function makeCarModel(type, color, noLights) {
  const g = new THREE.Group();
  g.rotation.order = 'YXZ';
  const bodyMat = new THREE.MeshLambertMaterial({ color });
  // V3.8.1: 合并车身材质桶（bodyDark/glass 并入主色/深色，减少每车 Mesh 桶数 10→7）
  const darkMat = new THREE.MeshLambertMaterial({ color: 0x171b20 });
  const bodyDark = bodyMat;
  const glassMat = darkMat;
  const tireMat = new THREE.MeshLambertMaterial({ color: 0x13161a });
  const hubMat = new THREE.MeshLambertMaterial({ color: 0x9aa2ab });
  const headMat = new THREE.MeshBasicMaterial({ color: 0xfff0c2 });
  const tailMat = new THREE.MeshBasicMaterial({ color: 0x8a1d16 });   // V3.8.2 C：尾灯独立材质（V3.8.1 曾与前灯共用，刹车时前灯被改成暗红）
  const len = type.len, w = type.w, h = type.h;
  const wy = 0.44;
  const wheelGeo = new THREE.CylinderGeometry(0.44, 0.44, 0.32, 14); wheelGeo.rotateZ(Math.PI / 2);
  const hubGeo = new THREE.CylinderGeometry(0.24, 0.24, 0.34, 8); hubGeo.rotateZ(Math.PI / 2);
  if (type.bus) {
    const fy = 0.42;
    g.add(box(w, h * 0.82, len, bodyMat, 0, fy + h * 0.45, 0));
    g.add(box(w * 1.01, h * 0.26, len * 0.96, glassMat, 0, fy + h * 0.62, 0));
    g.add(box(w * 0.9, h * 0.2, 0.12, glassMat, 0, fy + h * 0.58, len / 2 + 0.02));
    g.add(box(w * 0.98, 0.22, len * 0.99, new THREE.MeshLambertMaterial({ color: 0xffc43a }), 0, fy + h * 0.18, 0));
    g.add(box(w * 0.6, 0.22, len * 0.3, darkMat, 0, fy + h * 0.95, -len * 0.1));
    g.add(box(w * 0.9, 0.3, 0.18, darkMat, 0, fy + 0.3, len / 2 + 0.05));
    g.add(box(w * 0.9, 0.3, 0.18, darkMat, 0, fy + 0.3, -len / 2 - 0.05));
    for (const sx of [-1, 1]) {
      g.add(box(0.34, 0.22, 0.1, headMat, sx * w * 0.32, fy + 0.55, len / 2 + 0.06));
      g.add(box(0.3, 0.3, 0.1, tailMat, sx * w * 0.36, fy + 0.72, -len / 2 - 0.04));
    }
  } else {
    const low = h * 0.34;
    const bodyY = 0.56;
    g.add(box(w, low, len, bodyMat, 0, bodyY + low / 2 - 0.05, 0));
    g.add(box(w * 0.94, 0.12, len * 0.96, bodyDark, 0, bodyY + low + 0.02, 0));
    const cabLen = len * (type.sports ? 0.44 : 0.5);
    const cabH = h * 0.46;
    const cabZ = -len * 0.06;
    g.add(box(w * 0.84, cabH, cabLen, bodyMat, 0, bodyY + low + cabH / 2 - 0.02, cabZ));
    g.add(box(w * 0.86, cabH * 0.62, cabLen * 1.01, glassMat, 0, bodyY + low + cabH * 0.52, cabZ));
    g.add(box(w * 0.8, 0.08, cabLen * 0.84, bodyMat, 0, bodyY + low + cabH, cabZ));
    g.add(box(w * 0.84, 0.07, 0.16, darkMat, 0, bodyY + low + cabH * 0.2, cabZ + cabLen * 0.53));
    g.add(box(w * 0.84, 0.07, 0.16, darkMat, 0, bodyY + low + cabH * 0.2, cabZ - cabLen * 0.53));
    g.add(box(w * 1.02, 0.24, 0.3, darkMat, 0, 0.52, len / 2 - 0.08));
    g.add(box(w * 1.02, 0.24, 0.3, darkMat, 0, 0.52, -len / 2 + 0.08));
    g.add(box(w * 0.46, 0.16, 0.08, darkMat, 0, bodyY + low * 0.5, len / 2 + 0.03));
    for (const sx of [-1, 1]) {
      g.add(box(w * 0.2, 0.14, 0.08, headMat, sx * w * 0.33, bodyY + low * 0.66, len / 2 + 0.04));
      g.add(box(w * 0.22, 0.13, 0.08, tailMat, sx * w * 0.32, bodyY + low * 0.72, -len / 2 - 0.04));
      g.add(box(0.18, 0.12, 0.1, bodyDark, sx * (w / 2 + 0.08), bodyY + low + cabH * 0.42, cabZ + cabLen * 0.42));
    }
    if (type.taxi) g.add(box(0.72, 0.2, 0.42, new THREE.MeshLambertMaterial({ color: 0xfff2b0 }), 0, bodyY + low + cabH + 0.12, cabZ));
    if (type.sports) {
      g.add(box(w * 0.92, 0.07, 0.34, darkMat, 0, bodyY + low + 0.34, -len / 2 + 0.18));
      for (const sx of [-1, 1]) g.add(box(0.1, 0.26, 0.1, darkMat, sx * w * 0.38, bodyY + low + 0.2, -len / 2 + 0.18));
      g.add(box(w * 1.03, 0.14, len * 0.62, darkMat, 0, 0.34, 0));
    }
  }
  // 车轮（前轮带转向枢轴）
  const wheels = [], frontPivots = [];
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const pivot = new THREE.Group();
    pivot.position.set(sx * (w / 2 - 0.06), wy, sz * (len * 0.31));
    pivot.userData.dynamic = true;   // 车轮/转向枢轴不参与车身合批
    const wh = new THREE.Group();
    wh.add(new THREE.Mesh(wheelGeo, tireMat));
    pivot.add(wh); g.add(pivot); wheels.push(wh);
    if (sz > 0) frontPivots.push(pivot);
  }
  g.traverse((o) => { if (o.isMesh) { o.castShadow = false; o.receiveShadow = false; } });   // 阴影白名单：车辆不投影
  g.userData.wheels = wheels;
  g.userData.frontPivots = frontPivots;
  g.userData.tailMat = tailMat;
  g.userData.headMat = headMat;
  if (!noLights) attachHeadlights(g, type);   // V3.8.1: 停放车辆不预建车灯（进车时再挂），省 116 Mesh
  mergeStaticGroup(g);   // V3.8.1 车身按材质合批（每车 ~30 Mesh → ~6 桶 + 4 轮 + 2 灯）
  return g;
}

function spawnCars() {
  const rng = (() => { let s = 20261222; return () => { s = (s * 1664525 + 1013904223) % 4294967296; return s / 4294967296; }; })();
  const candidates = DATA.roads.filter((r) => r.c <= 2 && r.w >= 5 && r.p.length >= 6 && /[\u4e00-\u9fa5]/.test(r.n));
  let placed = 0, guard = 0;
  const used = new Set();
  while (placed < 58 && guard++ < 4000) {
    const r = candidates[Math.floor(rng() * candidates.length)];
    if (!r || used.has(r)) continue;
    used.add(r);
    const segs = r.p.length / 2 - 1;
    const si = Math.floor(rng() * segs);
    const x1 = r.p[si * 2], z1 = r.p[si * 2 + 1], x2 = r.p[si * 2 + 2], z2 = r.p[si * 2 + 3];
    const len = Math.hypot(x2 - x1, z2 - z1);
    if (len < 18 || len > 400) continue;
    const t = 0.3 + rng() * 0.4;
    const dx = (x2 - x1) / len, dz = (z2 - z1) / len;
    const off = r.w / 2 - 1.6;
    const x = x1 + (x2 - x1) * t - dz * off, z = z1 + (z2 - z1) * t + dx * off;
    if (buildingAt(x, z)) continue;
    const ti = rng() < 0.22 ? 1 : Math.floor(rng() * CAR_TYPES.length);
    const type = CAR_TYPES[ti];
    const color = type.taxi ? 0xffc43a : CAR_COLORS[Math.floor(rng() * CAR_COLORS.length)];
    const model = makeCarModel(type, color, true);
    const heading = Math.atan2(dx, dz);
    model.position.set(x, groundH(x, z), z);
    model.rotation.y = heading;
    scene.add(model);
    cars.push({ model, type, x, z, heading, speed: 0, occupied: false, color, vx: 0, vz: 0, steer: 0, roll: 0, pitch: 0, smokeT: 0 });
    placed++;
  }
  buildTraffic();
}

// ---- 巡航车流：沿主干道车道匀速行驶，到路端折返 ----
function buildTraffic() {
  let s = 777001;
  const rng = () => { s = (s * 1664525 + 1013904223) % 4294967296; return s / 4294967296; };
  const cands = DATA.roads.filter((r) => r.c <= 1 && r.w >= 9 && r.p.length >= 18);
  let guard = 0;
  while (traffic.length < 18 && cands.length && guard++ < 400) {
    const k = Math.floor(rng() * cands.length);
    const r = cands[k];
    let L = 0;
    for (let i = 0; i < r.p.length - 2; i += 2) L += Math.hypot(r.p[i + 2] - r.p[i], r.p[i + 3] - r.p[i + 1]);
    cands.splice(k, 1);
    if (L < 280) continue;
    const ri = rng();
    const type = CAR_TYPES[ri < 0.28 ? 1 : ri < 0.42 ? 3 : ri < 0.58 ? 4 : ri < 0.76 ? 0 : 2];
    const color = type.taxi ? 0xffc43a : CAR_COLORS[Math.floor(rng() * CAR_COLORS.length)];
    const model = makeCarModel(type, color);
    if (model.userData.lights) model.userData.lights.always = true;   // AI 车流夜间常亮前照灯
    scene.add(model);
    traffic.push({ model, type, road: r, total: L, t: 20 + rng() * (L - 40), dir: rng() < 0.5 ? 1 : -1, speed: 8.5 + rng() * 4.5, heading: 0, x: r.p[0], z: r.p[1] });
  }
}
function trafficPose(tr, dist, out) {
  const p = tr.road.p; let acc = dist;
  for (let i = 0; i < p.length - 2; i += 2) {
    const x1 = p[i], z1 = p[i + 1], x2 = p[i + 2], z2 = p[i + 3];
    const L = Math.hypot(x2 - x1, z2 - z1);
    if (acc <= L || i === p.length - 4) {
      const t = L > 0 ? clamp(acc / L, 0, 1) : 0;
      out.x = x1 + (x2 - x1) * t; out.z = z1 + (z2 - z1) * t;
      out.tx = (x2 - x1) / (L || 1); out.tz = (z2 - z1) / (L || 1);
      return out;
    }
    acc -= L;
  }
  return out;
}
const _tp = { x: 0, z: 0, tx: 0, tz: 1 };
function updateTraffic(dt) {
  const pc = player.inCar || null;
  for (const tr of traffic) {
    let spd = tr.speed;
    if (tr.stun > 0) { tr.stun -= dt; spd *= 0.1; }   // 被玩家车撞后短暂失控
    // ---- 前方感知：减速让行 + 横向避让（V2.8）----
    // 静态障碍（停放车 / 行人 / 步行玩家）：就近绕行并减速；动态障碍（车流 / 玩家车）：跟车减速，
    // 前车明显更慢或停下时借道绕行。卡死超过 4.5 s 会短暂无视静态障碍（ghost），防止永久堵死。
    if (tr.ghostT > 0) tr.ghostT -= dt;
    const ghost = tr.ghostT > 0;
    const hx = Math.sin(tr.heading), hz = Math.cos(tr.heading);
    let slow = 1, avoidT = 0;
    const scan = (ox, oz, half, dynamic, tSpd) => {
      const rx = ox - tr.x, rz = oz - tr.z;
      const along = rx * hx + rz * hz;
      if (along < 1.2 || along > 26) return;
      const lat = -rx * hz + rz * hx;               // >0：障碍在行进方向右侧
      const lim = half + 1.5;
      if (Math.abs(lat) > lim) return;
      if (!dynamic && ghost) return;
      const f = dynamic ? clamp((along - half - 5.5) / 13, 0, 1) : clamp((along - half - 2.6) / 9, 0, 1);
      if (f < slow) slow = f;
      if (!dynamic || tSpd < tr.speed * 0.65) {
        const shift = (lat > 0 ? -1 : 1) * 2.8;     // 往障碍另一侧让
        if (Math.abs(shift) > Math.abs(avoidT)) avoidT = shift;
      }
    };
    if (pc) scan(pc.x, pc.z, 1.5, true, pc.vx * hx + pc.vz * hz);
    else scan(player.pos.x, player.pos.z, 0.6, false, 0);
    for (const o of traffic) {
      if (o === tr) continue;
      const rx = o.x - tr.x, rz = o.z - tr.z;
      if (rx * rx + rz * rz > 900) continue;
      scan(o.x, o.z, 1.5, true, o.vx * hx + o.vz * hz);
    }
    for (const c of cars) {
      if (c.occupied) continue;
      const rx = c.x - tr.x, rz = c.z - tr.z;
      if (rx * rx + rz * rz > 676) continue;
      scan(c.x, c.z, 1.5, false, 0);
    }
    for (const p of peds) {                          // 车让人
      const rx = p.x - tr.x, rz = p.z - tr.z;
      if (rx * rx + rz * rz > 256) continue;
      scan(p.x, p.z, 0.45, false, 0);
    }
    // 绕行保持：发现障碍后锁住避让方向 1.8 s，避免在临界线上来回抖
    if (avoidT !== 0) { tr.avoidHold = 1.8; tr.avoidDir = Math.sign(avoidT); }
    else if ((tr.avoidHold || 0) > 0) tr.avoidHold = Math.max(0, tr.avoidHold - dt);
    const maxShift = Math.max(0, tr.road.w / 2 - 1.1);
    const targetAvoid = (tr.avoidHold || 0) > 0 ? clamp((tr.avoidDir || 0) * 2.8, -maxShift, maxShift) : 0;
    tr.avoid = lerp(tr.avoid || 0, targetAvoid, Math.min(1, dt * 2.6));
    if (Math.abs(tr.avoid - targetAvoid) < 0.02) tr.avoid = targetAvoid;
    spd *= Math.max(0.03, slow);
    tr.stuckT = spd < 0.6 ? (tr.stuckT || 0) + dt : 0;
    if (tr.stuckT > 4.5) { tr.stuckT = 0; tr.ghostT = 2.5; }
    tr.curSpd = spd;
    tr.t += spd * dt * tr.dir;
    if (tr.t > tr.total - 8) { tr.t = tr.total - 8; tr.dir = -1; }
    else if (tr.t < 8) { tr.t = 8; tr.dir = 1; }
    const pose = trafficPose(tr, tr.t, _tp);
    const dx = pose.tx * tr.dir, dz = pose.tz * tr.dir;
    const off = tr.road.w / 2 - 1.9 + (tr.avoid || 0);
    // 被动偏移（车辆碰撞冲量）与偏移回正
    let ox = tr.ox || 0, oz = tr.oz || 0;
    if (tr.ovx || tr.ovz || ox || oz) {
      ox += (tr.ovx || 0) * dt; oz += (tr.ovz || 0) * dt;
      const k = Math.exp(-dt * 2.4), rec = Math.exp(-dt * 0.55);
      tr.ovx = (tr.ovx || 0) * k; tr.ovz = (tr.ovz || 0) * k;
      if (Math.abs(tr.ovx) < 0.08) tr.ovx = 0; if (Math.abs(tr.ovz) < 0.08) tr.ovz = 0;
      ox *= rec; oz *= rec;
      if (Math.abs(ox) < 0.03) ox = 0; if (Math.abs(oz) < 0.03) oz = 0;
      tr.ox = ox; tr.oz = oz;
    }
    const x = pose.x - dz * off + ox, z = pose.z + dx * off + oz;
    const want = Math.atan2(dx, dz);
    if (tr.spin) {
      tr.heading += tr.spin * dt;
      tr.spin *= Math.exp(-dt * 1.5);
      if (Math.abs(tr.spin) < 0.015) tr.spin = 0;
    } else {
      let dh = want - tr.heading;
      while (dh > Math.PI) dh -= TAU; while (dh < -Math.PI) dh += TAU;
      tr.heading += dh * Math.min(1, dt * 5);
    }
    tr.x = x; tr.z = z;
    tr.vx = dx * spd; tr.vz = dz * spd;
    tr.model.position.set(x, groundH(x, z), z);
    tr.model.rotation.set(0, tr.heading, 0);
    const wheels = tr.model.userData.wheels || [];
    for (const w of wheels) w.rotation.x += spd * dt * 2.4;
    // 绕行失败时蹭到停放车：把停放车顶开
    for (const c of cars) {
      if (c.occupied) continue;
      const rx = c.x - x, rz = c.z - z;
      const d2 = rx * rx + rz * rz;
      const rr = (tr.type.len + c.type.len) * 0.33;
      if (d2 > rr * rr || d2 < 1e-4) continue;
      const d = Math.sqrt(d2), nx = rx / d, nz = rz / d;
      const vn = (tr.vx - (c.kvx || 0)) * nx + (tr.vz - (c.kvz || 0)) * nz;
      if (vn > 0.5) {
        const push = Math.min(14, vn * 0.7);
        c.kvx = (c.kvx || 0) + nx * push; c.kvz = (c.kvz || 0) + nz * push;
        c.kspin = (c.kspin || 0) + (rand(0, 1) < 0.5 ? -1 : 1) * Math.min(1.6, push * 0.12);
        tr.vx *= 0.6; tr.vz *= 0.6;
        sfx('thud');
        spawnPuff('dust', (x + c.x) / 2, groundH(x, z) + 0.8, (z + c.z) / 2, 1.6, 0.7, { op: 0.35 });
      }
    }
    // 来不及避让时撞到行人（不计分，只倒地）
    if (spd > 2.5) hitPeds(x + dx * tr.type.len * 0.4, z + dz * tr.type.len * 0.4, dx * spd, dz * spd, tr.type.len * 0.85, tr.type.w, true);
  }
}
// 车-车碰撞：把玩家车与车流 / 停放车的接触冲量放进统一入口
function _crashFx(x, z, vn) {
  const y = groundH(x, z);
  sfx(vn > 9 ? 'boom' : 'thud');
  camShake = Math.max(camShake, Math.min(0.7, vn * 0.04));
  spawnPuff('dust', x, y + 0.9, z, 1.6 + vn * 0.08, 0.8, { op: 0.4 });
  if (vn > 9) {
    spawnPuff('smoke', x, y + 0.7, z, 2.2, 1.2, { op: 0.5, color: 0x8c8c94 });
    spawnDebrisBurst(x, y + 1.0, z, 6, [190, 190, 200], 4 + vn * 0.25);
  }
  addScore(Math.round(20 + vn * 6));
  state.crashes = (state.crashes || 0) + 1;
  if (vn > 14) toast(`猛烈碰撞 · 撞车 ${state.crashes}`, 'gold');
}
function collidePlayerCar(car) {
  // 1) 与 AI 车流
  for (const tr of traffic) {
    const dx = tr.x - car.x, dz = tr.z - car.z;
    const rr = (car.type.len + tr.type.len) * 0.33;
    const d2 = dx * dx + dz * dz;
    if (d2 >= rr * rr || d2 < 1e-4) continue;
    const d = Math.sqrt(d2), nx = dx / d, nz = dz / d;
    const vn = car.vx * nx + car.vz * nz;
    car.x -= nx * (rr - d) * 0.55; car.z -= nz * (rr - d) * 0.55;
    if (vn > 0.6) {
      const push = Math.min(24, vn * 0.75);
      tr.ovx = (tr.ovx || 0) + nx * push; tr.ovz = (tr.ovz || 0) + nz * push;
      tr.spin = (tr.spin || 0) + (rand(0, 1) < 0.5 ? -1 : 1) * Math.min(2.4, push * 0.13);
      tr.stun = 1.8;
      car.vx -= nx * vn * 0.5; car.vz -= nz * vn * 0.5;
      _crashFx((car.x + tr.x) / 2, (car.z + tr.z) / 2, vn);
    }
  }
  // 2) 与停放车（被撞后滑出去）
  for (const c of cars) {
    if (c === car || c.occupied) continue;
    const dx = c.x - car.x, dz = c.z - car.z;
    const rr = (car.type.len + c.type.len) * 0.33;
    const d2 = dx * dx + dz * dz;
    if (d2 >= rr * rr || d2 < 1e-4) continue;
    const d = Math.sqrt(d2), nx = dx / d, nz = dz / d;
    const vn = car.vx * nx + car.vz * nz;
    car.x -= nx * (rr - d) * 0.6; car.z -= nz * (rr - d) * 0.6;
    if (vn > 0.6) {
      const push = Math.min(24, vn * 0.82);
      c.kvx = (c.kvx || 0) + nx * push; c.kvz = (c.kvz || 0) + nz * push;
      c.kspin = (c.kspin || 0) + (rand(0, 1) < 0.5 ? -1 : 1) * Math.min(2.4, push * 0.14);
      car.vx -= nx * vn * 0.55; car.vz -= nz * vn * 0.55;
      _crashFx((car.x + c.x) / 2, (car.z + c.z) / 2, vn);
    }
  }
  // 3) 撞到行人
  const fx = Math.sin(car.heading), fz = Math.cos(car.heading);
  hitPeds(car.x + fx * car.type.len * 0.4, car.z + fz * car.type.len * 0.4, car.vx, car.vz, car.type.len * 0.85, car.type.w);
  // 4) 撞倒路灯（车头 / 车身中 / 车尾三点检测）
  const spd4 = Math.hypot(car.vx, car.vz);
  if (spd4 > 4 && LAMPS.length) {
    const r = car.type.w * 0.5 + 0.5;
    let hitLamp = false;
    for (const s of [-0.32, 0, 0.32]) {
      if (knockLamp(car.x + fx * car.type.len * s, car.z + fz * car.type.len * s, r, car.vx, car.vz, spd4)) { hitLamp = true; break; }
    }
    if (hitLamp) { car.vx *= 0.86; car.vz *= 0.86; }
  }
}
function updateLooseCars(dt) {
  for (const c of cars) {
    if (c.occupied) continue;
    if (!c.kvx && !c.kvz && !c.kspin) continue;
    const nx = c.x + (c.kvx || 0) * dt, nz = c.z + (c.kvz || 0) * dt;
    if (buildingAt(nx, nz)) {
      c.kvx = (c.kvx || 0) * -0.25; c.kvz = (c.kvz || 0) * -0.25; c.kspin = (c.kspin || 0) * -0.3;
    } else { c.x = nx; c.z = nz; }
    const k = Math.exp(-dt * 3.0);
    c.kvx = (c.kvx || 0) * k; c.kvz = (c.kvz || 0) * k;
    c.kspin = (c.kspin || 0) * Math.exp(-dt * 2.4);
    if (Math.abs(c.kvx) < 0.06) c.kvx = 0; if (Math.abs(c.kvz) < 0.06) c.kvz = 0;
    if (Math.abs(c.kspin) < 0.02) c.kspin = 0;
    c.heading += (c.kspin || 0) * dt;
    c.model.position.set(c.x, groundH(c.x, c.z), c.z);
    c.model.rotation.set(0, c.heading, 0);
    // 撞到停放的其它车 / 行人 / 路灯
    const kv = Math.hypot(c.kvx || 0, c.kvz || 0);
    hitPeds(c.x, c.z, c.kvx || 0, c.kvz || 0, c.type.len, c.type.w);
    if (kv > 4) knockLamp(c.x, c.z, c.type.w * 0.5 + 0.5, c.kvx, c.kvz, kv);
  }
}

// =====================================================================
//  V2.7 PEDESTRIANS：沿人行道游走的低模行人（InstancedMesh 合批）
// =====================================================================
const peds = [];
let pedMesh = null;
const pedDummy = new THREE.Object3D();
pedDummy.rotation.order = 'YXZ';
const _pp = { x: 0, z: 0, tx: 0, tz: 1 };
const PED_TORSO_COLS = [[214, 64, 56], [58, 116, 196], [236, 186, 58], [66, 158, 110], [226, 226, 232], [188, 88, 150], [72, 120, 180], [246, 128, 58], [120, 72, 150]];
const PED_LEG_COLS = [[42, 52, 76], [58, 58, 64], [76, 66, 56], [36, 44, 60]];
const PED_HEAD_COLS = [[234, 198, 162], [212, 170, 130], [52, 42, 36], [72, 54, 42]];
function roadCum(r) {
  if (r._cum) return r._cum;
  const p = r.p, n = p.length / 2;
  const cum = new Float32Array(n); let acc = 0;
  for (let i = 1; i < n; i++) { acc += Math.hypot(p[i * 2] - p[i * 2 - 2], p[i * 2 + 1] - p[i * 2 - 1]); cum[i] = acc; }
  r._cum = cum; r._len = acc;
  return cum;
}
function roadAt(r, t, out) {
  const p = r.p, cum = r._cum;
  let lo = 0, hi = cum.length - 1;
  while (lo + 1 < hi) { const mid = (lo + hi) >> 1; if (cum[mid] <= t) lo = mid; else hi = mid; }
  const x1 = p[lo * 2], z1 = p[lo * 2 + 1], x2 = p[lo * 2 + 2], z2 = p[lo * 2 + 3];
  const L = (cum[lo + 1] - cum[lo]) || 1;
  const k = clamp((t - cum[lo]) / L, 0, 1);
  out.x = x1 + (x2 - x1) * k; out.z = z1 + (z2 - z1) * k;
  out.tx = (x2 - x1) / L; out.tz = (z2 - z1) / L;
  return out;
}
function spawnPeds() {
  let s = 20261223;
  const rng = () => { s = (s * 1664525 + 1013904223) % 4294967296; return s / 4294967296; };
  const cands = DATA.roads.filter((r) => r.c <= 1 && r.w >= 7 && r.p.length >= 6 && !r.tn);
  for (const r of cands) roadCum(r);
  // 城区（彩灯公园 2.6 km 内）道路：优先在此投放，避免行人全散在郊外
  const down = cands.filter((r) => {
    const n = r.p.length / 2, i = (Math.floor(n / 2) * 2) | 0;
    return r._len >= 40 && Math.hypot(r.p[i] - (-3772), r.p[i + 1] - 451) < 2600;
  });
  // V3.1 第二热点：贡井老街 1.6 km 内道路（贡井城区）
  const gjHot = cands.filter((r) => {
    if (down.includes(r)) return false;
    const n = r.p.length / 2, i = (Math.floor(n / 2) * 2) | 0;
    return r._len >= 40 && Math.hypot(r.p[i] - (-9370), r.p[i + 1] - 1046) < 1600;
  });
  const target = 420;
  let guard = 0;
  const P = _pp;
  while (peds.length < target && guard++ < 40000) {
    let r, t;
    if (peds.length > 8 && rng() < 0.34) {
      // 结伴：跟着已有的某个行人走同一段路，前后错开 4~22 m
      const o = peds[Math.floor(rng() * peds.length)];
      r = o.road;
      t = clamp(o.t + (rng() < 0.5 ? -1 : 1) * (4 + rng() * 18), 3, r._len - 3);
    } else {
      const pick = rng();
      const pool = (down.length && pick < 0.5) ? down : (gjHot.length && pick < 0.72) ? gjHot : cands;
      r = pool[Math.floor(rng() * pool.length)];
      if (r._len < 40) continue;
      t = 4 + rng() * (r._len - 8);
    }
    roadAt(r, t, P);
    const dir = rng() < 0.5 ? 1 : -1;
    const dx = P.tx * dir, dz = P.tz * dir;
    const off = r.w / 2 + 1.15;                    // 人行道外沿
    const x = P.x - dz * off, z = P.z + dx * off;  // 行进方向右侧
    if (buildingAt(x, z) || isInWater(x, z)) continue;
    if (inTunnel && inTunnel(x, z)) continue;
    peds.push({ road: r, t, dir, x, z, heading: Math.atan2(dx, dz), speed: 1.15 + rng() * 0.85, phase: rng() * TAU, state: 'walk', timer: 0, dvx: 0, dvz: 0,
      scale: 0.9 + rng() * 0.16, torso: PED_TORSO_COLS[Math.floor(rng() * PED_TORSO_COLS.length)], legs: PED_LEG_COLS[Math.floor(rng() * PED_LEG_COLS.length)], head: PED_HEAD_COLS[Math.floor(rng() * PED_HEAD_COLS.length)] });
  }
  const geo = new THREE.BoxGeometry(1, 1, 1);
  const mat = new THREE.MeshLambertMaterial({ color: 0xffffff });
  pedMesh = new THREE.InstancedMesh(geo, mat, Math.max(1, peds.length * 6));
  pedMesh.frustumCulled = false;
  pedMesh.castShadow = true;
  pedMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  const col = new THREE.Color();
  for (let i = 0; i < peds.length; i++) {
    const p = peds[i], b = i * 6;
    col.setRGB(p.legs[0] / 255, p.legs[1] / 255, p.legs[2] / 255); pedMesh.setColorAt(b, col); pedMesh.setColorAt(b + 1, col);
    col.setRGB(p.torso[0] / 255, p.torso[1] / 255, p.torso[2] / 255); pedMesh.setColorAt(b + 2, col);
    col.setRGB(p.head[0] / 255, p.head[1] / 255, p.head[2] / 255); pedMesh.setColorAt(b + 3, col);
    col.setRGB(p.torso[0] * 0.82 / 255, p.torso[1] * 0.82 / 255, p.torso[2] * 0.82 / 255); pedMesh.setColorAt(b + 4, col); pedMesh.setColorAt(b + 5, col);
  }
  if (pedMesh.instanceColor) pedMesh.instanceColor.needsUpdate = true;
  scene.add(pedMesh);
  window.__zgPeds = { count: peds.length, mesh: pedMesh, list: peds, traffic, cars, collide: collidePlayerCar, hit: hitPeds, panic: panicPeds, gh: groundH };
  writePedMatrices();
}
// 每行人 6 个实例：左腿、右腿（绕髋部前后摆）、躯干、头、左臂、右臂
function writePedMatrices() {
  if (!pedMesh || !peds.length) return;
  const d = pedDummy;
  for (let i = 0; i < peds.length; i++) {
    const p = peds[i], s = p.scale, b = i * 6;
    const y0 = groundH(p.x, p.z);
    const fx = Math.sin(p.heading), fz = Math.cos(p.heading);
    const rxv = -fz, rzv = fx;   // 右手方向
    if (p.state === 'down') {
      // 被撞倒：六块躺平在地
      d.rotation.set(1.42, p.heading, 0);
      d.position.set(p.x - fx * 0.62 * s - rxv * 0.11 * s, y0 + 0.2, p.z - fz * 0.62 * s - rzv * 0.11 * s); d.scale.set(0.19 * s, 0.80 * s, 0.26 * s); d.updateMatrix(); pedMesh.setMatrixAt(b, d.matrix);
      d.position.set(p.x - fx * 0.62 * s + rxv * 0.11 * s, y0 + 0.2, p.z - fz * 0.62 * s + rzv * 0.11 * s); d.updateMatrix(); pedMesh.setMatrixAt(b + 1, d.matrix);
      d.position.set(p.x, y0 + 0.24, p.z); d.scale.set(0.52 * s, 0.60 * s, 0.34 * s); d.updateMatrix(); pedMesh.setMatrixAt(b + 2, d.matrix);
      d.position.set(p.x + fx * 0.7 * s, y0 + 0.22, p.z + fz * 0.7 * s); d.scale.set(0.30 * s, 0.30 * s, 0.30 * s); d.updateMatrix(); pedMesh.setMatrixAt(b + 3, d.matrix);
      d.position.set(p.x - rxv * 0.36 * s + fx * 0.05 * s, y0 + 0.2, p.z - rzv * 0.36 * s + fz * 0.05 * s); d.scale.set(0.14 * s, 0.56 * s, 0.20 * s); d.updateMatrix(); pedMesh.setMatrixAt(b + 4, d.matrix);
      d.position.set(p.x + rxv * 0.36 * s + fx * 0.05 * s, y0 + 0.2, p.z + rzv * 0.36 * s + fz * 0.05 * s); d.updateMatrix(); pedMesh.setMatrixAt(b + 5, d.matrix);
      continue;
    }
    const speedK = p.state === 'flee' ? 1.5 : 1;
    const swing = Math.sin(p.phase) * 0.52 * speedK;
    const bob = Math.abs(Math.sin(p.phase)) * 0.05 * s * speedK;
    const hipY = 0.80 * s, half = 0.40 * s;
    // 左腿 / 右腿：绕髋部旋转（腿中心 = 髋部沿腿方向下移半个腿长）
    for (let k = 0; k < 2; k++) {
      const a = k === 0 ? swing : -swing;
      const lat = (k === 0 ? -1 : 1) * 0.115 * s;
      const lz = -half * Math.sin(a), ly = -half * Math.cos(a);
      d.rotation.set(a, p.heading, 0);
      d.position.set(p.x + rxv * lat + fx * lz, y0 + hipY + ly + bob * 0.4, p.z + rzv * lat + fz * lz);
      d.scale.set(0.19 * s, 0.80 * s, 0.26 * s);
      d.updateMatrix(); pedMesh.setMatrixAt(b + k, d.matrix);
    }
    // 躯干（奔跑前倾 + 轻微左右晃）
    d.rotation.set((p.state === 'flee' ? 0.24 : 0.04) + Math.abs(swing) * 0.07, p.heading, Math.sin(p.phase) * 0.05 * speedK);
    d.position.set(p.x, y0 + 1.08 * s + bob, p.z); d.scale.set(0.52 * s, 0.62 * s, 0.30 * s); d.updateMatrix(); pedMesh.setMatrixAt(b + 2, d.matrix);
    // 头
    d.rotation.set(0, p.heading, 0);
    d.position.set(p.x, y0 + 1.54 * s + bob, p.z); d.scale.set(0.30 * s, 0.30 * s, 0.30 * s); d.updateMatrix(); pedMesh.setMatrixAt(b + 3, d.matrix);
    // 左臂 / 右臂：与同侧腿反相摆动
    for (let k = 0; k < 2; k++) {
      const a = (k === 0 ? -swing : swing) * 0.62;
      const lat = (k === 0 ? -1 : 1) * 0.33 * s;
      const ah = 0.28 * s;
      const lz = -ah * Math.sin(a), ly = -ah * Math.cos(a);
      d.rotation.set(a, p.heading, lat > 0 ? -0.06 : 0.06);
      d.position.set(p.x + rxv * lat + fx * lz, y0 + 1.31 * s + bob + ly, p.z + rzv * lat + fz * lz);
      d.scale.set(0.14 * s, 0.56 * s, 0.20 * s);
      d.updateMatrix(); pedMesh.setMatrixAt(b + 4 + k, d.matrix);
    }
  }
  pedMesh.instanceMatrix.needsUpdate = true;
}
function updatePeds(dt) {
  if (!pedMesh || !peds.length) return;
  const P = _pp;
  let moved = false;
  for (let i = 0; i < peds.length; i++) {
    const p = peds[i];
    moved = true;
    if (p.state === 'down') {
      p.timer -= dt;
      const nx = p.x + p.dvx * dt, nz = p.z + p.dvz * dt;
      if (!buildingAt(nx, nz)) { p.x = nx; p.z = nz; }
      const k = Math.exp(-dt * 3.2); p.dvx *= k; p.dvz *= k;
      if (p.timer <= 0) { p.state = 'flee'; p.timer = 3 + Math.random() * 1.5; p.dvx = 0; p.dvz = 0; }
      continue;
    }
    if (p.state === 'flee') { p.timer -= dt; if (p.timer <= 0) p.state = 'walk'; }
    const sp = p.state === 'flee' ? 5.8 : p.speed;
    p.t += sp * dt * p.dir;
    if (p.t >= p.road._len - 3) { p.t = p.road._len - 3; p.dir = -1; }
    else if (p.t <= 3) { p.t = 3; p.dir = 1; }
    roadAt(p.road, p.t, P);
    const dx = P.tx * p.dir, dz = P.tz * p.dir;
    const off = p.road.w / 2 + 1.15;
    p.x = P.x - dz * off; p.z = P.z + dx * off;
    const want = Math.atan2(dx, dz);
    let dh = want - p.heading;
    while (dh > Math.PI) dh -= TAU; while (dh < -Math.PI) dh += TAU;
    p.heading += dh * Math.min(1, dt * 8);
    p.phase += sp * dt * 2.1;
  }
  if (moved) writePedMatrices();
}
function panicPeds(x, z, radius) {
  const R = Math.max(radius * 3.4, 42);
  for (const p of peds) {
    if (p.state === 'down') continue;
    const dx = p.x - x, dz = p.z - z;
    const d2 = dx * dx + dz * dz;
    if (d2 > R * R) continue;
    roadAt(p.road, p.t, _pp);
    const ahead = (_pp.tx * p.dir) * dx + (_pp.tz * p.dir) * dz;  // >0 表示正在远离爆点
    if (ahead < 0) p.dir = -p.dir;
    p.state = 'flee'; p.timer = 3.2 + Math.random() * 2.4;
  }
}
function hitPeds(x, z, vx, vz, carLen, carW, silent) {
  const sp = Math.hypot(vx, vz);
  if (sp < 2.5) return 0;
  const rr = Math.max(carW, 1.9) * 0.6 + carLen * 0.42 + 0.4;
  let hits = 0;
  for (const p of peds) {
    if (p.state === 'down') continue;
    const dx = p.x - x, dz = p.z - z;
    if (dx * dx + dz * dz > rr * rr) continue;
    p.state = 'down'; p.timer = 1.5;
    const k = 0.6 + 0.4 * Math.min(1, sp / 14);
    p.dvx = vx * k + rand(-1.2, 1.2); p.dvz = vz * k + rand(-1.2, 1.2);
    hits++;
  }
  if (hits) {
    if (!silent) { addScore(30 * hits); camShake = Math.max(camShake, 0.16); }
    sfx('thud');
    spawnPuff('dust', x, groundH(x, z) + 0.6, z, 1.5, 0.7, { op: 0.35 });
  }
  return hits;
}
// =====================================================================
//  V2.8 路灯可被撞倒：注册表 LAMPS + 单实例矩阵改写（绕底座倒向撞击方向）
// =====================================================================
const lampDummy = new THREE.Object3D();
const _lq1 = new THREE.Quaternion(), _lq2 = new THREE.Quaternion(), _lAxis = new THREE.Vector3(), _lY = new THREE.Vector3(0, 1, 0);
function knockLamp(x, z, r, vx, vz, spd) {
  if (!LAMPS.length || !lampMeshes) return false;
  let any = false;
  const l = Math.hypot(vx, vz) || 1;
  for (let i = 0; i < LAMPS.length; i++) {
    const L = LAMPS[i];
    if (L.down) continue;
    const dx = L.x - x, dz = L.z - z;
    if (dx * dx + dz * dz > r * r) continue;
    L.down = true; L.fallT = 0; L.dx = vx / l; L.dz = vz / l; L.v = spd;
    any = true;
    spawnPuff('dust', L.x, 1.0, L.z, 2.0, 0.9, { op: 0.4 });
    spawnDebrisBurst(L.x, 3.2, L.z, 5, [214, 204, 176], 3 + spd * 0.2);
    if (lampMeshes.halo) { lampMeshes.halo.setY(i, -999); lampMeshes.halo.needsUpdate = true; }
    if (lampPoolMesh) {
      const arr = lampPoolMesh.instanceMatrix.array, o = i * 16;
      for (let k = 0; k < 16; k++) arr[o + k] = 0;
      lampPoolMesh.instanceMatrix.needsUpdate = true;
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
function updateLamps(dt) {
  if (!lampMeshes || !LAMPS.length) return;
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
    lampDummy.position.set(L.x, 0, L.z);
    lampDummy.quaternion.copy(_lq1).multiply(_lq2);
    lampDummy.scale.set(1, 1, 1);
    lampDummy.updateMatrix();
    lampMeshes.pole.setMatrixAt(i, lampDummy.matrix);
    lampMeshes.arm.setMatrixAt(i, lampDummy.matrix);
    lampMeshes.head.setMatrixAt(i, lampDummy.matrix);
    any = true;
    if (p >= 1) L.done = true;
  }
  if (any) {
    lampMeshes.pole.instanceMatrix.needsUpdate = true;
    lampMeshes.arm.instanceMatrix.needsUpdate = true;
    lampMeshes.head.instanceMatrix.needsUpdate = true;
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
  car.occupied = true; car.speed = 0; car.vx = 0; car.vz = 0; car.steer = 0; car.roll = 0; car.pitch = 0; car.smokeT = 0; car.prevVF = 0;
  if (!car.model.userData.lights) attachHeadlights(car.model, car.type);   // V3.8.1 上车时再挂车灯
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

// =====================================================================
//  DEBRIS / FX / PROJECTILES
// =====================================================================
const DEBRIS_MAX = 1000;
let debrisMesh;
const debris = [];
let debrisCursor = 0;

function initDebris() {
  const geo = new THREE.BoxGeometry(1, 1, 1);
  const mat = new THREE.MeshLambertMaterial({ color: 0xffffff });
  debrisMesh = new THREE.InstancedMesh(geo, mat, DEBRIS_MAX);
  debrisMesh.frustumCulled = false;
  debrisMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  scene.add(debrisMesh);
  for (let i = 0; i < DEBRIS_MAX; i++) debris.push({ alive: false, pos: new THREE.Vector3(), vel: new THREE.Vector3(), rot: new THREE.Euler(), rv: new THREE.Vector3(), sx: 1, sy: 1, sz: 1, life: 0, maxLife: 1, rest: false });
  const dummy = new THREE.Object3D(); dummy.scale.set(0, 0, 0); dummy.updateMatrix();
  for (let i = 0; i < DEBRIS_MAX; i++) debrisMesh.setMatrixAt(i, dummy.matrix);
  const c = new THREE.Color(0xffffff);
  for (let i = 0; i < DEBRIS_MAX; i++) debrisMesh.setColorAt(i, c);
}

function spawnDebris(x, y, z, vx, vy, vz, sx, sy, sz, color, life) {
  const d = debris[debrisCursor];
  const idx = debrisCursor;
  debrisCursor = (debrisCursor + 1) % DEBRIS_MAX;
  d.alive = true; d.rest = false;
  d.pos.set(x, y, z); d.vel.set(vx, vy, vz);
  d.rot.set(Math.random() * TAU, Math.random() * TAU, Math.random() * TAU);
  d.rv.set(rand(-5, 5), rand(-5, 5), rand(-5, 5));
  d.sx = sx; d.sy = sy; d.sz = sz;
  d.life = life || rand(2.5, 5); d.maxLife = d.life;
  colorTmp.setRGB(color[0] / 255, color[1] / 255, color[2] / 255);
  debrisMesh.setColorAt(idx, colorTmp);
  debrisMesh.instanceColor.needsUpdate = true;
}
const colorTmp = new THREE.Color();
const dummy = new THREE.Object3D();
function updateDebris(dt) {
  let any = false;
  for (let i = 0; i < DEBRIS_MAX; i++) {
    const d = debris[i];
    if (!d.alive) continue;
    any = true;
    d.life -= dt;
    if (d.life <= 0) {
      d.alive = false; dummy.position.set(0, -999, 0); dummy.scale.set(0, 0, 0); dummy.rotation.set(0, 0, 0); dummy.updateMatrix(); debrisMesh.setMatrixAt(i, dummy.matrix);
      continue;
    }
    if (!d.rest) {
      d.vel.y -= 30 * dt;
      d.pos.addScaledVector(d.vel, dt);
      d.rot.x += d.rv.x * dt; d.rot.y += d.rv.y * dt; d.rot.z += d.rv.z * dt;
      const half = Math.min(d.sx, d.sy, d.sz) * 0.5;
      if (d.pos.y < half) {
        d.pos.y = half;
        if (Math.abs(d.vel.y) < 2.2) { d.vel.set(0, 0, 0); d.rest = true; }
        else { d.vel.y *= -0.32; d.vel.x *= 0.62; d.vel.z *= 0.62; d.rv.multiplyScalar(0.5); }
      }
    }
    const fade = clamp(d.life / 0.6, 0, 1);
    dummy.position.copy(d.pos);
    dummy.rotation.copy(d.rot);
    dummy.scale.set(d.sx * fade, d.sy * fade, d.sz * fade);
    dummy.updateMatrix();
    debrisMesh.setMatrixAt(i, dummy.matrix);
  }
  if (any) debrisMesh.instanceMatrix.needsUpdate = true;
}

function spawnDebrisBurst(x, y, z, count, color, speed) {
  for (let i = 0; i < count; i++) {
    const a = Math.random() * TAU, up = Math.random() * 0.9 + 0.25;
    const s = speed * (0.4 + Math.random());
    const sz = rand(0.35, 1.1);
    spawnDebris(x + rand(-1.5, 1.5), y + rand(-1, 1), z + rand(-1.5, 1.5),
      Math.cos(a) * s, up * s * 0.9, Math.sin(a) * s, sz * rand(0.8, 1.5), sz, sz, color, rand(2, 4.5));
  }
}
function spawnBuildingCollapse(b) {
  const h = effH(b), p = b.pts, n = p.length / 2;
  let minX2 = 1e9, maxX2 = -1e9, minZ2 = 1e9, maxZ2 = -1e9;
  for (let i = 0; i < p.length; i += 2) { minX2 = Math.min(minX2, p[i]); maxX2 = Math.max(maxX2, p[i]); minZ2 = Math.min(minZ2, p[i + 1]); maxZ2 = Math.max(maxZ2, p[i + 1]); }
  const count = clamp(Math.round(b.area / 55 + h * 0.9), 14, 46);
  for (let i = 0; i < count; i++) {
    const x = rand(minX2, maxX2), z = rand(minZ2, maxZ2), y = rand(0.5, h);
    const sz = rand(0.7, 2.2);
    spawnDebris(x, y, z, rand(-4, 4), rand(0, 7), rand(-4, 4), sz * rand(0.8, 1.6), sz, sz, b.color, rand(3, 6));
  }
}

// explosion visuals pool：闪光球 + 冲击波环 + 广告牌粒子（火球 / 烟 / 尘土）
// 参考《守护软件园》destruction/particles.js 的 billboard 粒子思路，用 Sprite 池实现
const flashes = [];
const PUFF_MAX = 170;
const puffs = [];
let puffCursor = 0, puffFireTex = null, puffSmokeTex = null;
const flashLights = [];
function makePuffTexture(kind) {
  const S = 128, c = makeCanvas(S, S), x = c.getContext('2d');
  if (kind === 'fire') {
    const g = x.createRadialGradient(S / 2, S / 2, 2, S / 2, S / 2, S / 2);
    g.addColorStop(0, 'rgba(255,255,235,1)');
    g.addColorStop(0.25, 'rgba(255,225,140,.95)');
    g.addColorStop(0.55, 'rgba(255,150,50,.75)');
    g.addColorStop(0.85, 'rgba(200,60,15,.25)');
    g.addColorStop(1, 'rgba(120,20,0,0)');
    x.fillStyle = g; x.fillRect(0, 0, S, S);
  } else {
    for (let i = 0; i < 30; i++) {
      const a = Math.random() * TAU, r = Math.random() * S * 0.22, bx = S / 2 + Math.cos(a) * r, by = S / 2 + Math.sin(a) * r;
      const br = S * (0.14 + Math.random() * 0.17);
      const g = x.createRadialGradient(bx, by, 0, bx, by, br);
      g.addColorStop(0, 'rgba(255,255,255,.34)');
      g.addColorStop(0.6, 'rgba(255,255,255,.15)');
      g.addColorStop(1, 'rgba(255,255,255,0)');
      x.fillStyle = g; x.beginPath(); x.arc(bx, by, br, 0, TAU); x.fill();
    }
  }
  const t = new THREE.CanvasTexture(c);
  return t;
}
function initFx() {
  for (let i = 0; i < 10; i++) {
    const m = new THREE.Mesh(new THREE.SphereGeometry(1, 14, 10), new THREE.MeshBasicMaterial({ color: 0xffc468, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
    m.visible = false; scene.add(m);
    flashes.push({ mesh: m, life: 0, maxLife: 0.26, r: 10, kind: 'flash' });
  }
  for (let i = 0; i < 8; i++) {
    const m = new THREE.Mesh(new THREE.RingGeometry(0.93, 1, 52), new THREE.MeshBasicMaterial({ color: 0xffd27a, transparent: true, opacity: 0, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false }));
    m.rotation.x = -Math.PI / 2; m.visible = false; scene.add(m);
    flashes.push({ mesh: m, life: 0, maxLife: 0.55, r: 20, kind: 'ring' });
  }
  puffFireTex = makePuffTexture('fire');
  puffSmokeTex = makePuffTexture('smoke');
  for (let i = 0; i < PUFF_MAX; i++) {
    const mat = new THREE.SpriteMaterial({ map: puffSmokeTex, transparent: true, depthWrite: false, opacity: 0 });
    const sp = new THREE.Sprite(mat);
    sp.visible = false; scene.add(sp);
    puffs.push({ sp, life: 0, maxLife: 1, vx: 0, vy: 0, vz: 0, s0: 1, s1: 2, op: 0.6, drag: 0.92, kind: 'smoke' });
  }
  for (let i = 0; i < 3; i++) {
    const l = new THREE.PointLight(0xffa850, 0, 110, 1.6);
    scene.add(l);
    flashLights.push({ light: l, life: 0, maxLife: 0.35, peak: 3.2 });
  }
}
function spawnPuff(kind, x, y, z, size, life, opts) {
  const o = opts || {};
  let p = null;
  for (let k = 0; k < PUFF_MAX; k++) {
    const q = puffs[(puffCursor + k) % PUFF_MAX];
    if (q.life <= 0) { p = q; puffCursor = (puffCursor + k + 1) % PUFF_MAX; break; }
  }
  if (!p) { p = puffs[puffCursor]; puffCursor = (puffCursor + 1) % PUFF_MAX; }
  p.kind = kind;
  p.sp.visible = true;
  const sm = p.sp.material;
  sm.map = kind === 'fire' ? puffFireTex : puffSmokeTex;
  sm.blending = kind === 'fire' ? THREE.AdditiveBlending : THREE.NormalBlending;
  sm.color.setHex(o.color !== undefined ? o.color : (kind === 'fire' ? 0xffffff : kind === 'dust' ? 0xa89c8c : 0x6c6c72));
  sm.rotation = Math.random() * TAU;
  p.sp.position.set(x, y, z);
  p.vx = o.vx !== undefined ? o.vx : rand(-1.4, 1.4);
  p.vy = o.vy !== undefined ? o.vy : (kind === 'fire' ? 3.2 : 1.7);
  p.vz = o.vz !== undefined ? o.vz : rand(-1.4, 1.4);
  p.life = p.maxLife = life || 1.2;
  p.s0 = o.s0 !== undefined ? o.s0 : size * 0.55;
  p.s1 = o.s1 !== undefined ? o.s1 : size * (kind === 'fire' ? 1.15 : 1.9);
  p.op = o.op !== undefined ? o.op : (kind === 'fire' ? 0.95 : kind === 'dust' ? 0.34 : 0.58);
  p.drag = o.drag !== undefined ? o.drag : 0.92;
  p.sp.scale.set(p.s0, p.s0, 1);
  sm.opacity = p.op;
  return p;
}
function spawnFlashLight(x, y, z, peak) {
  for (const fl of flashLights) {
    if (fl.life > 0) continue;
    fl.life = fl.maxLife; fl.peak = peak || 3.2;
    fl.light.position.set(x, y, z);
    return;
  }
}
function spawnExplosionFx(x, y, z, r) {
  const nf = 7 + Math.round(r * 0.12), ns = 9 + Math.round(r * 0.16), nd = 5 + Math.round(r * 0.08);
  for (let i = 0; i < nf; i++) {
    const a = Math.random() * TAU, sp = rand(2, 7) * (r / 12);
    spawnPuff('fire', x + rand(-r, r) * 0.22, y + rand(-0.2, 0.5) * Math.max(1, r * 0.25), z + rand(-r, r) * 0.22, r * rand(0.55, 1.05), rand(0.32, 0.62), { vx: Math.cos(a) * sp, vy: rand(2.5, 6.5), vz: Math.sin(a) * sp, s1: r * rand(0.9, 1.5), op: 0.95, drag: 0.9 });
  }
  for (let i = 0; i < ns; i++) {
    const a = Math.random() * TAU, sp = rand(1.5, 5.5) * (r / 12);
    spawnPuff('smoke', x + rand(-r, r) * 0.3, y + rand(0, 0.5) * r * 0.4, z + rand(-r, r) * 0.3, r * rand(0.6, 1.1), rand(1.3, 2.8), { vx: Math.cos(a) * sp, vy: rand(1.2, 3.8), vz: Math.sin(a) * sp, s1: r * rand(1.5, 2.6), op: rand(0.45, 0.7), color: i % 3 === 0 ? 0x55565c : 0x84848a });
  }
  for (let i = 0; i < nd; i++) {
    const a = (i / nd) * TAU + Math.random() * 0.6, sp = rand(5, 9) * (r / 14);
    spawnPuff('dust', x + Math.cos(a) * r * 0.35, 1.2 + Math.random() * 1.4, z + Math.sin(a) * r * 0.35, r * rand(0.8, 1.3), rand(1.5, 2.6), { vx: Math.cos(a) * sp, vy: rand(0.4, 1.2), vz: Math.sin(a) * sp, s1: r * rand(1.5, 2.2), op: 0.3, drag: 0.9 });
  }
  spawnFlashLight(x, y + 4, z, 3.6);
}
function spawnFx(kind, x, y, z, r, life) {
  for (const f of flashes) {
    if (f.life > 0 || f.kind !== kind) continue;
    f.life = life || f.maxLife; f.maxLife = f.life; f.r = r;
    f.mesh.position.set(x, y, z); f.mesh.visible = true;
    if (kind === 'ring') { f.mesh.position.y = 0.5; f.mesh.scale.setScalar(1); }
    return;
  }
}
function updateFx(dt) {
  for (const f of flashes) {
    if (f.life <= 0 || !f.mesh.visible) continue;
    f.life -= dt;
    const k = 1 - clamp(f.life / f.maxLife, 0, 1);
    if (f.life <= 0) { f.mesh.visible = false; continue; }
    if (f.kind === 'flash') { f.mesh.scale.setScalar(1 + k * f.r); f.mesh.material.opacity = (1 - k) * 0.85; }
    else if (f.kind === 'ring') { f.mesh.scale.setScalar(1 + k * f.r); f.mesh.material.opacity = (1 - k) * 0.85; }
    else { f.mesh.scale.setScalar(1 + k * f.r); f.mesh.material.opacity = (1 - k) * 0.38; f.mesh.position.y += dt * 2.2; }
  }
  for (const p of puffs) {
    if (p.life <= 0) continue;
    p.life -= dt;
    if (p.life <= 0) { p.sp.visible = false; continue; }
    const k = 1 - p.life / p.maxLife;
    p.sp.position.x += p.vx * dt; p.sp.position.y += p.vy * dt; p.sp.position.z += p.vz * dt;
    const damp = Math.pow(p.drag, dt * 60);
    p.vx *= damp; p.vz *= damp;
    p.vy = p.vy * damp + (p.kind === 'smoke' || p.kind === 'dust' ? 0.85 * dt : -0.6 * dt);
    const s = p.s0 + (p.s1 - p.s0) * Math.pow(k, 0.6);
    p.sp.scale.set(s, s, 1);
    const sm = p.sp.material;
    sm.opacity = p.op * (1 - k) * (0.55 + 0.45 * Math.min(1, k * 6));
    sm.rotation += dt * 0.4;
  }
  for (const fl of flashLights) {
    if (fl.life <= 0) { if (fl.light.intensity > 0) fl.light.intensity = 0; continue; }
    fl.life -= dt;
    const k = clamp(fl.life / fl.maxLife, 0, 1);
    const bright = 0.65 + 0.7 * facadeNight;
    fl.light.intensity = fl.peak * k * k * bright;
    if (fl.life <= 0) fl.light.intensity = 0;
  }
}
function spawnDust(x, y, z, r) {
  spawnFx('dust', x, y, z, r, 1.1);
  for (let i = 0; i < 5; i++) {
    const a = Math.random() * TAU;
    spawnPuff('dust', x + Math.cos(a) * r * 0.5, y + rand(-0.3, 0.6) * r, z + Math.sin(a) * r * 0.5, r * rand(0.9, 1.5), rand(1.2, 2.2), { vx: Math.cos(a) * rand(1.5, 4), vy: rand(0.6, 2), vz: Math.sin(a) * rand(1.5, 4), op: 0.3, s1: r * rand(1.5, 2.2) });
  }
}

// projectiles
const projPool = [];
const projectiles = [];
const PROJ_MAX = 28;
function initProjectiles() {
  for (let i = 0; i < PROJ_MAX; i++) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.16, 1), new THREE.MeshBasicMaterial({ color: 0x9ff6ff }));
    m.visible = false; scene.add(m);
    projPool.push(m);
  }
  for (let i = 0; i < 8; i++) {
    const m = new THREE.Mesh(new THREE.SphereGeometry(0.55, 10, 8), new THREE.MeshBasicMaterial({ color: 0xffa040 }));
    m.visible = false; scene.add(m);
    projPool.push(m);
  }
}
let projPoolCursor = 0;
function getProjMesh(type) {
  // simple scan
  for (const m of projPool) {
    if (m.visible) continue;
    if (type === 1 && m.geometry.type === 'SphereGeometry') return m;
    if (type === 0 && m.geometry.type === 'BoxGeometry') return m;
  }
  return null;
}
function fireProjectile(origin, dir, type) {
  const mesh = getProjMesh(type);
  if (!mesh) return;
  mesh.visible = true;
  if (type === 0) mesh.material.color.setHex(0x9ff6ff); else mesh.material.color.setHex(0xffb050);
  const speed = type === 0 ? 190 : 88;
  const p = { mesh, type, pos: origin.clone(), vel: dir.clone().multiplyScalar(speed), life: type === 0 ? 2.2 : 6, radius: type === 0 ? 0.6 : 1.2 };
  projectiles.push(p);
  if (type === 0) { mesh.scale.set(0.7, 0.7, 2.4); } else { mesh.scale.setScalar(1.4); }
  mesh.position.copy(origin);
  mesh.lookAt(origin.clone().add(dir));
  if (type === 1) sfx('rocket'); else sfx('laser');
}

function removeProjectile(i) {
  const p = projectiles[i];
  p.mesh.visible = false;
  projectiles.splice(i, 1);
}

function updateProjectiles(dt) {
  for (let i = projectiles.length - 1; i >= 0; i--) {
    const p = projectiles[i];
    p.life -= dt;
    if (p.life <= 0) {
      if (p.type === 1) explode(p.pos.x, p.pos.y, p.pos.z, 15, 420);
      removeProjectile(i); continue;
    }
    const prev = p.pos.clone();
    p.pos.addScaledVector(p.vel, dt);
    p.mesh.position.copy(p.pos);
    // collision: monsters
    let hit = false;
    for (const m of monsters) {
      if (!m.alive) continue;
      const sy = groundH(m.x, m.z) + 1.7 * m.scale;
      if ((p.pos.x - m.x) ** 2 + (p.pos.z - m.z) ** 2 < (1.5 * m.scale + p.radius) ** 2 && Math.abs(p.pos.y - sy) < 2.6 * m.scale + 1) {
        if (p.type === 1) explode(p.pos.x, p.pos.y, p.pos.z, 15, 420);
        else { damageMonster(m, 38, p.pos); spawnDebrisBurst(p.pos.x, p.pos.y, p.pos.z, 4, [150, 235, 255], 5); }
        hit = true; break;
      }
    }
    if (hit) { removeProjectile(i); continue; }
    // collision: buildings
    const b = buildingAt(p.pos.x, p.pos.z);
    if (b && p.pos.y < effH(b) + 1.5) {
      if (p.type === 1) explode(p.pos.x, p.pos.y, p.pos.z, 15, 420);
      else {
        damageBuilding(b, 46, p.pos);
        hitMarker();
        spawnDebrisBurst(p.pos.x, p.pos.y, p.pos.z, 3, b.color, 5);
      }
      removeProjectile(i); continue;
    }
    // ground
    const pgy = groundH(p.pos.x, p.pos.z);
    if (p.pos.y <= pgy + 0.45) {
      if (p.type === 1) explode(p.pos.x, pgy + 1, p.pos.z, 15, 420);
      else { spawnDebrisBurst(p.pos.x, pgy + 0.4, p.pos.z, 2, [150, 150, 150], 3); }
      removeProjectile(i); continue;
    }
  }
}

function explode(x, y, z, radius, dmg) {
  const g0 = groundH(x, z);
  spawnFx('flash', x, y, z, radius * 0.55, 0.35);
  spawnFx('ring', x, g0 + 0.5, z, radius * 1.15, 0.55);
  spawnExplosionFx(x, Math.max(1.5, y), z, Math.max(8, radius * 0.62));
  spawnDebrisBurst(x, Math.max(1, y), z, 16, [110, 104, 96], 12);
  sfx('boom');
  const dCam = Math.hypot(x - camera.position.x, z - camera.position.z);
  camShake = Math.max(camShake, clamp(1 - dCam / 140, 0, 1) * 1.1);
  // buildings
  const gx0 = Math.floor((x - radius - 30) / CELL), gx1 = Math.floor((x + radius + 30) / CELL);
  const gz0 = Math.floor((z - radius - 30) / CELL), gz1 = Math.floor((z + radius + 30) / CELL);
  const seen = new Set();
  for (let gx = gx0; gx <= gx1; gx++) for (let gz = gz0; gz <= gz1; gz++) {
    const arr = bGrid.get(gx * 100003 + gz);
    if (!arr) continue;
    for (const bi of arr) {
      if (seen.has(bi)) continue; seen.add(bi);
      const b = buildings[bi];
      if (!b.alive) continue;
      const d = Math.hypot(b.cx - x, b.cz - z);
      const reach = radius + b.radius * 0.6;
      if (d > reach) continue;
      const fall = clamp(1 - (d - radius * 0.3) / (reach - radius * 0.3 + 1), 0.22, 1);
      damageBuilding(b, dmg * fall, new THREE.Vector3(b.cx, Math.min(y + 2 + Math.random() * 4, effH(b)), b.cz));
    }
  }
  // monsters
  for (const m of monsters) {
    if (!m.alive) continue;
    const d = Math.hypot(m.x - x, m.z - z);
    if (d < radius + m.scale * 1.5) {
      damageMonster(m, dmg * 0.5, new THREE.Vector3(m.x, 2, m.z));
      const k = 8 / (d + 4);
      m.x += (m.x - x) * k * 0.4; m.z += (m.z - z) * k * 0.4;
    }
  }
  // pedestrians scatter
  panicPeds(x, z, radius);
  // player self knock
  if (state.mode === 'play' && !player.inCar) {
    const dp = Math.hypot(player.pos.x - x, player.pos.z - z);
    if (dp < radius * 0.7) { hurtPlayer(6); }
  }
}

// =====================================================================
//  MONSTERS
// =====================================================================
const monsters = [];
const MONSTER_MAX = 16;

function makeMonsterModel(boss) {
  const g = new THREE.Group();
  const col = boss ? 0xff8a5c : 0x7fe9ff;
  const em = boss ? 0xff4a2a : 0x2bb8e0;
  const bodyMat = new THREE.MeshLambertMaterial({ color: col, emissive: em, emissiveIntensity: 0.75 });
  const spikeMat = new THREE.MeshLambertMaterial({ color: boss ? 0xffd166 : 0x3b6f99, emissive: boss ? 0xff8a2a : 0x1d4a72, emissiveIntensity: 0.5 });
  const eyeMat = new THREE.MeshBasicMaterial({ color: boss ? 0xff2a2a : 0xff5a7a });
  const core = new THREE.Mesh(new THREE.OctahedronGeometry(1.25, 0), bodyMat); core.position.y = 1.9; core.scale.y = 1.3; g.add(core);
  const inner = new THREE.Mesh(new THREE.OctahedronGeometry(0.65, 0), new THREE.MeshBasicMaterial({ color: boss ? 0xffe36a : 0xd9ffff })); inner.position.y = 2.1; g.add(inner);
  // spikes
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * TAU + 0.5;
    const sp = new THREE.Mesh(new THREE.ConeGeometry(0.34, 1.3, 5), spikeMat);
    sp.position.set(Math.cos(a) * 1.05, 2.0 + (i % 2) * 0.55, Math.sin(a) * 1.05);
    sp.rotation.z = -Math.cos(a) * 0.9; sp.rotation.x = Math.sin(a) * 0.9;
    g.add(sp);
  }
  for (const s of [-1, 1]) { const e = new THREE.Mesh(new THREE.SphereGeometry(0.17, 8, 8), eyeMat); e.position.set(s * 0.42, 2.35, 1.05); g.add(e); }
  g.userData = { core, inner };
  return g;
}

function spawnMonster(boss) {
  // find ground position around player
  let x = 0, z = 0, ok = false;
  for (let t = 0; t < 20; t++) {
    const a = Math.random() * TAU, r = rand(boss ? 80 : 65, boss ? 110 : 130);
    x = player.pos.x + Math.cos(a) * r; z = player.pos.z + Math.sin(a) * r;
    if (Math.abs(x) > 9000 || Math.abs(z) > 10000) continue;
    if (!buildingAt(x, z)) { ok = true; break; }
  }
  if (!ok) return null;
  const scale = boss ? 3.1 : rand(1.15, 1.55);
  const model = makeMonsterModel(boss);
  model.scale.setScalar(scale);
  model.position.set(x, groundH(x, z), z);
  scene.add(model);
  const hp = boss ? 1300 + state.wave * 180 : 85 + state.wave * 22;
  const m = { model, x, z, hp, hpMax: hp, boss, scale, alive: true, speed: boss ? 3.1 : rand(3.4, 4.6), cd: 0.6, bob: Math.random() * TAU, flash: 0 };
  monsters.push(m);
  spawnFx('dust', x, 1, z, 4, 0.8);
  return m;
}

function damageMonster(m, dmg, hitPos) {
  if (!m.alive) return;
  m.hp -= dmg; m.flash = 0.12;
  hitMarker();
  if (m.hp <= 0) {
    m.alive = false;
    scene.remove(m.model);
    spawnDebrisBurst(m.x, 2 * m.scale, m.z, m.boss ? 26 : 10, m.boss ? [255, 150, 90] : [130, 232, 255], m.boss ? 12 : 7);
    addScore(m.boss ? 1200 : 160, hitPos || new THREE.Vector3(m.x, 2, m.z));
    state.kills++;
    sfx('pop');
    if (m.boss) { toast('首领 · 沉钟盐龙 已被击败！', 'gold'); }
  }
}

function updateMonsters(dt) {
  for (let i = monsters.length - 1; i >= 0; i--) {
    const m = monsters[i];
    if (!m.alive) { monsters.splice(i, 1); continue; }
    m.bob += dt * 2.4;
    m.cd -= dt;
    if (m.flash > 0) m.flash -= dt;
    const dx = player.pos.x - m.x, dz = player.pos.z - m.z;
    const dist = Math.hypot(dx, dz);
    if (dist > 2.9 * (m.boss ? 1.5 : 1)) {
      const sp = m.speed * dt;
      const nx = m.x + (dx / dist) * sp, nz = m.z + (dz / dist) * sp;
      // slide around buildings lightly
      if (!buildingAt(nx, m.z)) m.x = nx;
      if (!buildingAt(m.x, nz)) m.z = nz;
    } else if (m.cd <= 0 && !player.inCar) {
      m.cd = 1.15;
      hurtPlayer(m.boss ? 20 : 8);
    } else if (m.cd <= 0 && player.inCar) {
      m.cd = 1.0;
      const car = player.inCar;
      car.speed *= 0.6;
      spawnDebrisBurst(car.x, 1.2, car.z, 4, [150, 220, 255], 5);
      toast('盐晶怪在攻击你的车！', 'gold');
    }
    const hover = Math.sin(m.bob) * 0.35 * m.scale;
    m.model.position.set(m.x, groundH(m.x, m.z) + hover, m.z);
    m.model.rotation.y = Math.atan2(dx, dz);
    m.model.userData.core.rotation.y += dt * 1.3;
    m.model.userData.inner.rotation.y -= dt * 2.1;
    m.model.userData.inner.rotation.x += dt * 0.8;
    if (m.flash > 0) m.model.userData.core.material.emissiveIntensity = 1.6; else m.model.userData.core.material.emissiveIntensity = 0.75;
  }
}

// =====================================================================
//  LANTERN PICKUPS
// =====================================================================
const LANTERN_COLORS = [0xffcf5a, 0xff5a4a, 0x6bf0c8, 0x7aa8ff, 0xff86c8];
function spawnPickups() {
  const spots = [];
  // around landmarks
  for (const lm of LM) {
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * TAU + lm.x * 0.01;
      spots.push([lm.x + Math.cos(a) * 38, lm.z + Math.sin(a) * 38]);
    }
  }
  // random parks/pois
  const parkPois = DATA.pois.filter((p) => ['park', 'zoo', 'attraction', 'stadium', 'sports_centre'].includes(p.k));
  for (let i = 0; i < 9 && i < parkPois.length; i++) {
    const p = parkPois[(i * 5) % parkPois.length];
    spots.push([p.x + (i % 2 ? 18 : -18), p.z + (i % 3 - 1) * 16]);
  }
  let count = 0;
  for (const [sx, sz] of spots) {
    if (count >= state.lanternTotal) break;
    const gpos = groundNear(sx, sz, 22);
    const g = new THREE.Group();
    g.add(cyl(0.1, 0.12, 3.2, 6, new THREE.MeshLambertMaterial({ color: 0x3a2d22 }), 0, 1.6, 0));
    const col = LANTERN_COLORS[count % LANTERN_COLORS.length];
    const lmMat = lambert(col, col, 1.5);
    const lan = new THREE.Mesh(new THREE.SphereGeometry(0.72, 12, 10), lmMat); lan.scale.y = 0.85; lan.position.y = 3.9; g.add(lan);
    g.add(cyl(0.3, 0.3, 0.16, 8, new THREE.MeshLambertMaterial({ color: 0xffc94d }), 0, 4.55, 0));
    g.add(cyl(0.3, 0.3, 0.16, 8, new THREE.MeshLambertMaterial({ color: 0xffc94d }), 0, 3.3, 0));
    // beam
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.7, 10, 8, 1, true), new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.16, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
    beam.position.y = 8.5; g.add(beam);
    g.position.set(gpos[0], groundH(gpos[0], gpos[1]), gpos[1]);
    scene.add(g);
    pickups.push({ group: g, x: gpos[0], z: gpos[1], taken: false, phase: Math.random() * TAU });
    count++;
  }
}

// =====================================================================
//  INPUT
// =====================================================================
function initInput() {
  window.addEventListener('keydown', (e) => {
    if (e.target && /INPUT|TEXTAREA/.test(e.target.tagName)) return;
    const k = e.key.toLowerCase();
    if ([' ', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(k)) e.preventDefault();
    if (state.mode !== 'play') {
      if (k === 'escape') {
        if (!$('mapScreen').hidden) closeMap();
        else if (!helpScreen.hidden) helpScreen.hidden = true;
        else if (state.mode === 'pause') resumeGame();
      }
      if (k === 'm' && state.mode === 'map') closeMap();
      if (state.mode === 'map') {
        if (k === '+' || k === '=') zoomMapAt(1.5);
        else if (k === '-' || k === '_') zoomMapAt(1 / 1.5);
        else if (k === '0') resetMapView();
      }
      return;
    }
    if (e.repeat) { keys[k] = true; return; }
    keys[k] = true;
    // 跳跃缓冲：低帧率时一次短按可能在两帧之间按下又松开，必须在 keydown 直接记账
    if (k === ' ' && !player.inCar && !player.onDino) player.jumpBuf = 0.18;
    switch (k) {
      case '1': setWeapon(0); break;
      case '2': setWeapon(1); break;
      case 'q': if (state.cooldownQ <= 0) shockwave(); break;
      case 'v': toggleView(); break;
      case 't': cycleTime(); break;
      case 'm': openMap(); break;
      case 'j': toggleWave(); break;
      case 'f': interact(); break;
      case 'h': if (player.inCar) sfx('honk'); break;
      case 'r': toggleLookMode(); break;
      case 'l': if (state.freeLook) toggleLookMode(); else if (document.pointerLockElement) { state.ignoreUnlock = true; document.exitPointerLock(); toast('鼠标已释放 · 点击画面继续', ''); } break;
      case 'escape': if (document.pointerLockElement) { document.exitPointerLock(); } else pauseGame(); break;
    }
  });
  window.addEventListener('keyup', (e) => { keys[e.key.toLowerCase()] = false; });

  // 鼠标视角：
  //   1) 指针锁定成功 → 用 movementX/Y（最佳体验）
  //   2) 指针锁定不可用/被内嵌浏览器拦截 → 自由鼠标视角 lookFree：直接移动鼠标转视角（光标隐藏）
  //   3) 任意模式下按住右键拖拽也能转视角（兜底）
  let lastMX = null, lastMY = null;
  document.addEventListener('mousemove', (e) => {
    const dxc = lastMX === null ? 0 : e.clientX - lastMX, dyc = lastMY === null ? 0 : e.clientY - lastMY;
    lastMX = e.clientX; lastMY = e.clientY;
    if (state.mode !== 'play') return;
    let mx = 0, my = 0;
    if (state.locked && document.pointerLockElement === canvas) { mx = e.movementX || 0; my = e.movementY || 0; }
    else if (state.freeLook || keys.lookDrag) {
      if (Math.abs(dxc) > 220 || Math.abs(dyc) > 220) return;  // 光标重新进入窗口造成的跳变
      mx = dxc; my = dyc;
    } else return;
    if (!mx && !my) return;
    camYaw -= mx * 0.0022;
    camPitch += my * 0.0022;
    camPitch = clamp(camPitch, state.view === 'fps' ? -0.9 : 0.06, state.view === 'fps' ? 1.0 : 1.25);
  });
  document.addEventListener('mousedown', (e) => {
    if (state.mode !== 'play') return;
    if (e.target.closest && e.target.closest('button')) return;
    if (e.button === 2) { keys.lookDrag = true; return; }
    if (e.button !== 0) return;
    if (!state.locked && !state.freeLook && !state.isTouch) { requestLock(); return; }
    keys.fire = true;
  });
  document.addEventListener('mouseup', (e) => {
    if (e.button === 0) keys.fire = false;
    if (e.button === 2) keys.lookDrag = false;
  });
  document.addEventListener('mouseleave', () => { keys.lookDrag = false; });
  window.addEventListener('contextmenu', (e) => { if (state.mode === 'play') e.preventDefault(); });
  document.addEventListener('pointerlockchange', () => {
    const wasLocked = state.locked;
    state.locked = document.pointerLockElement === canvas;
    lastMX = null; lastMY = null;
    if (state.locked) { state.lockFails = 0; if (state.freeLook) { state.freeLook = false; } syncLookClass(); return; }
    // 从自由视角主动退出锁定时不处理
    if (!wasLocked && state.freeLook) return;
    keys.fire = false;
    if (state.ignoreUnlock) { state.ignoreUnlock = false; return; }
    if (state.mode === 'play' && !state.isTouch) pauseGame();
  });
  document.addEventListener('pointerlockerror', () => {
    if (state.mode !== 'play' || state.isTouch || state.freeLook) return;
    state.lockFails++;
    if (state.lockFails >= 2) enableFreeLook(false);
    else toast('鼠标锁定未成功 · 点击画面重试，或按 R 切换自由鼠标视角', '');
  });
  window.addEventListener('blur', () => { for (const k in keys) keys[k] = false; });

  // minimize button
  $('btnMap').addEventListener('click', (e) => { e.stopPropagation(); openMap(); });
  $('btnView').addEventListener('click', (e) => { e.stopPropagation(); toggleView(); });
  $('btnTime').addEventListener('click', (e) => { e.stopPropagation(); cycleTime(); });
  $('btnMute').addEventListener('click', (e) => { e.stopPropagation(); state.muted = !state.muted; $('btnMute').textContent = state.muted ? '✕' : '♪'; if (masterGain) masterGain.gain.value = state.muted ? 0 : 0.2; });
  $('btnMenu').addEventListener('click', (e) => { e.stopPropagation(); pauseGame(); });

  // touch
  state.isTouch = matchMedia('(pointer:coarse)').matches || new URLSearchParams(location.search).has('touch');
  if (state.isTouch) setupTouch();
  else if (typeof canvas.requestPointerLock !== 'function') enableFreeLook(true);
}

function setupTouch() {
  const joy = $('joyBase'), knob = $('joyKnob');
  let joyId = null, joyCX = 0, joyCY = 0, lookId = null, lookX = 0, lookY = 0;
  const startJoy = (e) => {
    for (const t of e.changedTouches) {
      if (joyId === null && t.clientX < window.innerWidth * 0.45) {
        joyId = t.identifier;
        const r = joy.getBoundingClientRect(); joyCX = r.left + r.width / 2; joyCY = r.top + r.height / 2;
      } else if (lookId === null) { lookId = t.identifier; lookX = t.clientX; lookY = t.clientY; }
    }
  };
  const moveJoy = (e) => {
    for (const t of e.changedTouches) {
      if (t.identifier === joyId) {
        const dx = t.clientX - joyCX, dy = t.clientY - joyCY, m = Math.min(1, Math.hypot(dx, dy) / 48);
        const a = Math.atan2(dy, dx);
        touch.moveX = Math.cos(a) * m; touch.moveY = -Math.sin(a) * m;
        knob.style.transform = `translate(${Math.cos(a) * m * 36}px,${Math.sin(a) * m * 36}px)`;
      } else if (t.identifier === lookId) {
        camYaw -= (t.clientX - lookX) * 0.006; camPitch += (t.clientY - lookY) * 0.005;
        camPitch = clamp(camPitch, 0.08, 1.1);
        lookX = t.clientX; lookY = t.clientY;
      }
    }
  };
  const endTouch = (e) => {
    for (const t of e.changedTouches) {
      if (t.identifier === joyId) { joyId = null; touch.moveX = 0; touch.moveY = 0; knob.style.transform = ''; }
      if (t.identifier === lookId) lookId = null;
    }
  };
  document.addEventListener('touchstart', startJoy, { passive: true });
  document.addEventListener('touchmove', moveJoy, { passive: true });
  document.addEventListener('touchend', endTouch, { passive: true });
  document.addEventListener('touchcancel', endTouch, { passive: true });
  const bind = (id, on, off) => {
    const el = $(id);
    el.addEventListener('touchstart', (e) => { e.preventDefault(); e.stopPropagation(); on(); }, { passive: false });
    el.addEventListener('touchend', (e) => { e.preventDefault(); e.stopPropagation(); if (off) off(); }, { passive: false });
  };
  bind('tFire', () => { keys.fire = true; }, () => { keys.fire = false; });
  bind('tJump', () => { keys[' '] = true; if (player && !player.inCar && !player.onDino) player.jumpBuf = 0.18; setTimeout(() => { keys[' '] = false; }, 120); });
  bind('tAct', () => interact());
  bind('tWeapon', () => setWeapon(state.weapon === 0 ? 1 : 0));
}

// =====================================================================
//  ACTIONS
// =====================================================================
function setWeapon(i) {
  state.weapon = i;
  document.querySelectorAll('#weaponSlots .slot').forEach((el, k) => el.classList.toggle('active', k === i));
  sfx('tick');
}
function toggleView() {
  state.view = state.view === 'tps' ? 'fps' : 'tps';
  toast(state.view === 'fps' ? '第一人称视角' : '第三人称视角', '');
}
function cycleTime() {
  state.timeIdx = (state.timeIdx + 1) % TIME_MODES.length;
  applyTime();
  toast(`时间切换 · ${TIME_MODES[state.timeIdx].name}`, '');
}
function shockwave() {
  state.cooldownQ = 5;
  const p = player.inCar ? new THREE.Vector3(player.inCar.x, 1.2, player.inCar.z) : player.pos;
  explode(p.x, 1.2, p.z, 26, 320);
  toast('盐晶震退！', 'mint');
}
function interact() {
  if (player.inCar) { exitCar(); return; }
  if (player.onDino) { dismountDino(); return; }
  const car = nearestCar(6.5);
  if (car) { enterCar(car); return; }
  // nearest dino
  let best = null, bd = 11 * 11;
  for (const d of rideableDinos) {
    const dd = (d.x - player.pos.x) ** 2 + (d.z - player.pos.z) ** 2;
    if (dd < bd) { bd = dd; best = d; }
  }
  if (best) { mountDino(best); return; }
}
function makeRiderFigure() {
  const g = new THREE.Group();
  const jacket = new THREE.MeshLambertMaterial({ color: 0xf2c531 });
  const skin = new THREE.MeshLambertMaterial({ color: 0xf0c8a0 });
  const pants = new THREE.MeshLambertMaterial({ color: 0x1e2733 });
  g.add(box(0.66, 0.72, 0.4, jacket, 0, 5.42, 0.08));
  g.add(box(0.42, 0.4, 0.4, skin, 0, 6.0, 0.1));
  g.add(box(0.46, 0.14, 0.44, jacket, 0, 6.24, 0.08));
  for (const s of [-1, 1]) {
    const arm = box(0.2, 0.62, 0.22, jacket, s * 0.46, 5.5, 0.38); arm.rotation.x = -1.0; g.add(arm);
    g.add(box(0.22, 0.62, 0.28, pants, s * 0.42, 4.95, 0.34));
  }
  g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  return g;
}
function mountDino(d) {
  if (player.inCar) exitCar();
  if (!d.rider) { d.rider = makeRiderFigure(); d.model.add(d.rider); }
  d.rider.visible = true;
  player.onDino = d; d.mounted = true;
  player.model.visible = false;
  camDist = 16; camPos = null; camClipT = 1;
  sfx('roar');
  toast(`已骑乘 · ${d.name} · 左键喷吐龙息`, 'gold');
  setTimeout(() => sfx('roar'), 40);
}
function dismountDino() {
  const d = player.onDino; if (!d) return;
  if (d.rider) d.rider.visible = false;
  d.mounted = false; player.onDino = null;
  player.model.visible = true;
  player.pos.set(d.x - Math.sin(d.heading) * 3.5, 0, d.z - Math.cos(d.heading) * 3.5);
  if (buildingAt(player.pos.x, player.pos.z)) { player.pos.set(d.x + Math.cos(d.heading) * 4, 0, d.z - Math.sin(d.heading) * 4); }
  player.pos.y = groundH(player.pos.x, player.pos.z);
  camDist = 8.5; camPos = null; camClipT = 1;
  toast(`已离开 ${d.name}`, '');
}

function addScore(pts, pos) {
  const gained = Math.max(1, Math.round(pts * state.combo));
  state.score += gained;
  state.comboTimer = 3;
  state.hitStreak++;
  state.combo = clamp(1 + Math.floor(state.hitStreak / 10), 1, 8);
}
function resetCombo() { state.combo = 1; state.hitStreak = 0; }

function damageBuilding(b, dmg, hitPos) {
  if (!b.alive) return;
  dmg = Math.round(dmg);
  b.hp -= dmg;
  addScore(dmg * 0.5, hitPos);
  const frac = b.hp / b.hpMax;
  if (frac <= 0) {
    destroyBuilding(b, hitPos);
  } else {
    const stage = frac < 0.25 ? 3 : frac < 0.5 ? 2 : frac < 0.78 ? 1 : 0;
    if (stage > b.stage) {
      b.stage = stage;
      markClusterDirty(b);
      spawnBuildingCollapseStage(b);
    }
  }
}
function spawnBuildingCollapseStage(b) {
  const h = effH(b), p = b.pts, n = p.length / 2;
  let minX2 = 1e9, maxX2 = -1e9, minZ2 = 1e9, maxZ2 = -1e9;
  for (let i = 0; i < p.length; i += 2) { minX2 = Math.min(minX2, p[i]); maxX2 = Math.max(maxX2, p[i]); minZ2 = Math.min(minZ2, p[i + 1]); maxZ2 = Math.max(maxZ2, p[i + 1]); }
  for (let i = 0; i < 12; i++) {
    const x = rand(minX2, maxX2), z = rand(minZ2, maxZ2);
    const sz = rand(0.8, 1.9);
    spawnDebris(x, h + rand(0, 4), z, rand(-3, 3), rand(1, 4), rand(-3, 3), sz * rand(0.8, 1.5), sz, sz, b.color, rand(2.5, 4.5));
  }
  spawnDust(b.cx, h + 2, b.cz, Math.max(4, b.radius * 0.8));
  // 楼底四周翻涌的尘土环
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * TAU + Math.random() * 0.5, rr = b.radius * rand(0.7, 1.05);
    spawnPuff('dust', b.cx + Math.cos(a) * rr, rand(1.2, 3.2), b.cz + Math.sin(a) * rr, Math.max(7, b.radius * rand(1.0, 1.5)), rand(1.6, 2.8), { vx: Math.cos(a) * rand(5, 10), vy: rand(0.8, 2.2), vz: Math.sin(a) * rand(5, 10), op: 0.5, s1: Math.max(14, b.radius * 2.6), drag: 0.92 });
  }
}
function destroyBuilding(b) {
  if (!b.alive) return;
  b.alive = false; b.stage = 4; b.hp = 0;
  state.destroyed++;
  markClusterDirty(b);
  spawnBuildingCollapse(b);
  spawnDust(b.cx, 4, b.cz, Math.max(6, b.radius));
  spawnFx('ring', b.cx, 0.6, b.cz, Math.max(10, b.radius * 1.6), 0.5);
  addScore(320 + b.h * 8);
  sfx('collapse');
  const dCam = Math.hypot(b.cx - camera.position.x, b.cz - camera.position.z);
  camShake = Math.max(camShake, clamp(1 - dCam / 200, 0, 1) * 0.8);
  if (b.name && b.h > 14) toast(`「${b.name}」被拆除了！`, 'gold');
}

function rebuildNearby(radius) {
  let touched = 0;
  const seen = new Set();
  const gx0 = Math.floor((player.pos.x - radius) / CELL), gx1 = Math.floor((player.pos.x + radius) / CELL);
  const gz0 = Math.floor((player.pos.z - radius) / CELL), gz1 = Math.floor((player.pos.z + radius) / CELL);
  for (let gx = gx0; gx <= gx1; gx++) for (let gz = gz0; gz <= gz1; gz++) {
    const arr = bGrid.get(gx * 100003 + gz);
    if (!arr) continue;
    for (const bi of arr) {
      if (seen.has(bi)) continue; seen.add(bi);
      const b = buildings[bi];
      if (Math.hypot(b.cx - player.pos.x, b.cz - player.pos.z) > radius) continue;
      if (!b.alive || b.stage > 0 || b.hp < b.hpMax) {
        b.alive = true; b.hp = b.hpMax; b.stage = 0;
        markClusterDirty(b); touched++;
      }
    }
  }
  // flush all dirty clusters
  let n = 0;
  for (const cl of Array.from(dirtyClusters)) { buildClusterMesh(cl); dirtyClusters.delete(cl); if (++n > 60) break; }
  if (touched) {
    toast(`街区已重建 · 修复 ${touched} 栋建筑`, 'mint');
    for (let i = 0; i < 6; i++) spawnDust(player.pos.x + rand(-radius * 0.5, radius * 0.5), 2, player.pos.z + rand(-radius * 0.5, radius * 0.5), 6);
    sfx('rebuild');
  }
}

function hurtPlayer(dmg) {
  if (player.dead || state.mode !== 'play') return;
  if (player.inCar) {
    player.hp -= dmg * 0.6;
  } else player.hp -= dmg;
  player.lastHurt = clock.elapsed;
  camShake = Math.max(camShake, 0.35);
  sfx('hurt');
  if (player.hp <= 0) {
    player.hp = 0;
    player.dead = true; player.deadTimer = 2.2;
    resetCombo();
    if (player.inCar) exitCar();
    if (player.onDino) dismountDino();
    bigBannerShow('倒下了', '盐都医院正在赶来…', 2.0);
    sfx('hurt');
  }
}
function respawnPlayer() {
  // nearest landmark
  let best = LM[0], bd = Infinity;
  for (const lm of LM) { const d = (lm.x - player.pos.x) ** 2 + (lm.z - player.pos.z) ** 2; if (d < bd) { bd = d; best = lm; } }
  teleportTo(best.x, best.z, true);
  player.hp = player.hpMax; player.dead = false; player.deadTimer = 0;
  toast(`在「${best.name}」附近醒来 · 继续守护盐都`, 'mint');
}

// wave challenge
function toggleWave() {
  if (state.waveActive) {
    state.waveActive = false; state.wave = 0; state.waveTimer = 0;
    for (const m of monsters) { m.alive = false; scene.remove(m.model); }
    monsters.length = 0; state.waveAlive = 0;
    toast('守城挑战已中止', '');
    $('challengeBar').hidden = true; $('challengeTag').hidden = true;
    return;
  }
  state.waveActive = true; state.wave = 1; state.waveTimer = 0;
  $('challengeTag').hidden = false;
  toast('守城挑战开始！盐晶怪正在逼近', 'gold');
  spawnWave();
  sfx('horn');
}
function spawnWave() {
  const w = state.wave;
  const isBoss = w % 5 === 0;
  let count = Math.min(5 + w * 2, 16);
  if (isBoss) count = Math.max(4, count - 4);
  state.waveTotal = count + (isBoss ? 1 : 0);
  state.waveAlive = state.waveTotal;
  for (let i = 0; i < count; i++) { if (!spawnMonster(false)) state.waveAlive--; }
  if (isBoss) {
    if (spawnMonster(true)) { bigBannerShow('首领来袭', `第 ${w} 波 · 沉钟盐龙`, 2.4); sfx('roar'); }
    else state.waveAlive--;
  } else {
    bigBannerShow(`第 ${w} 波`, `盐晶怪 × ${count}`, 1.6);
  }
  $('challengeBar').hidden = false;
}
function updateWave(dt) {
  if (!state.waveActive) return;
  state.waveAlive = monsters.reduce((n, m) => n + (m.alive ? 1 : 0), 0);
  if (state.waveAlive === 0) {
    if (state.waveTimer <= 0) {
      state.waveTimer = 3.2;
      addScore(260 + state.wave * 120);
      toast(`第 ${state.wave} 波清除！奖励 +${260 + state.wave * 120}`, 'gold');
      if (state.wave % 5 === 0) bigBannerShow('首领已倒下', '盐都暂时安全了', 1.8);
      state.wave++;
    } else {
      state.waveTimer -= dt;
      if (state.waveTimer <= 0) { state.waveTimer = 0; spawnWave(); }
    }
  }
}

// score / toast / banner
function toast(text, cls) {
  const el = document.createElement('div');
  el.className = 'toast ' + (cls || '');
  el.textContent = text;
  toastWrap.appendChild(el);
  while (toastWrap.children.length > 4) toastWrap.removeChild(toastWrap.firstChild);
  setTimeout(() => { el.classList.add('fade'); setTimeout(() => el.remove(), 520); }, 2200);
}
let bannerTimer = null;
function bigBannerShow(title, sub, dur) {
  $('bigBannerTitle').textContent = title;
  $('bigBannerSub').textContent = sub || '';
  bigBanner.hidden = false;
  bigBanner.style.animation = 'none'; void bigBanner.offsetWidth; bigBanner.style.animation = '';
  clearTimeout(bannerTimer);
  bannerTimer = setTimeout(() => { bigBanner.hidden = true; }, (dur || 2) * 1000);
}
let hitMarkerTimer = null;
function hitMarker() {
  const el = $('hitMarker');
  el.classList.remove('show'); void el.offsetWidth; el.classList.add('show');
}

// =====================================================================
//  AUDIO (procedural)
// =====================================================================
let actx = null, masterGain = null, noiseBuf = null;
function initAudio() {
  if (actx) return;
  try {
    const AC = window.AudioContext || window.webkitAudioContext;
    actx = new AC();
    if (actx.state === 'suspended' && actx.resume) actx.resume().catch(() => {});
    masterGain = actx.createGain();
    masterGain.gain.value = state.muted ? 0 : 0.2;
    masterGain.connect(actx.destination);
    const len = actx.sampleRate * 1.2;
    noiseBuf = actx.createBuffer(1, len, actx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  } catch (e) { actx = null; }
}
function tone(f0, f1, dur, type, vol, delay) {
  if (!actx) return;
  const t = actx.currentTime + (delay || 0);
  const o = actx.createOscillator(), g = actx.createGain();
  o.type = type || 'square'; o.frequency.setValueAtTime(f0, t);
  o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  o.connect(g); g.connect(masterGain); o.start(t); o.stop(t + dur + 0.02);
}
function noise(dur, vol, freq, delay) {
  if (!actx || !noiseBuf) return;
  const t = actx.currentTime + (delay || 0);
  const src = actx.createBufferSource(); src.buffer = noiseBuf;
  const f = actx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.setValueAtTime(freq, t); f.frequency.exponentialRampToValueAtTime(Math.max(60, freq * 0.25), t + dur);
  const g = actx.createGain(); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  src.connect(f); f.connect(g); g.connect(masterGain); src.start(t); src.stop(t + dur + 0.02);
}
function sfx(name) {
  if (!actx || state.muted) return;
  if (actx.state === 'suspended' && actx.resume) actx.resume().catch(() => {});
  switch (name) {
    case 'laser': tone(980, 240, 0.1, 'square', 0.16); break;
    case 'rocket': noise(0.35, 0.35, 900); tone(220, 520, 0.3, 'sawtooth', 0.12); break;
    case 'boom': noise(0.75, 0.8, 380); tone(110, 34, 0.55, 'sine', 0.7); break;
    case 'collapse': noise(1.1, 0.7, 260); tone(80, 28, 0.9, 'sine', 0.55); break;
    case 'pop': tone(720, 1320, 0.12, 'triangle', 0.25); noise(0.1, 0.2, 2200); break;
    case 'hurt': tone(220, 80, 0.22, 'sawtooth', 0.32); break;
    case 'honk': tone(440, 440, 0.16, 'square', 0.2); tone(554, 554, 0.2, 'square', 0.2, 0.02); break;
    case 'roar': tone(170, 62, 0.7, 'sawtooth', 0.5); noise(0.6, 0.35, 500); break;
    case 'horn': tone(160, 320, 0.6, 'sawtooth', 0.35); break;
    case 'rebuild': tone(330, 660, 0.25, 'triangle', 0.28); tone(495, 990, 0.3, 'triangle', 0.22, 0.1); break;
    case 'tick': tone(600, 480, 0.05, 'square', 0.1); break;
    case 'thud': noise(0.22, 0.5, 240); tone(96, 50, 0.2, 'sine', 0.3); break;
    case 'pickup': tone(660, 990, 0.12, 'triangle', 0.3); tone(990, 1320, 0.16, 'triangle', 0.25, 0.09); break;
  }
}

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
  skyDome.frustumCulled = false; skyDome.renderOrder = -10;
  scene.add(skyDome);
  sunMesh = null; stars = null;
}

function initPostFX(params) {
  const ok = !!THREE.EffectComposer && !!THREE.RenderPass && !!THREE.UnrealBloomPass && !!THREE.ShaderPass && !!THREE.FXAAShader;
  const qp = qProfile(QUALITY);
  postEnabled = ok && params.get('post') !== '0' && qp.post;
  if (!ok) { if (params.get('post') !== '0') console.warn('后处理模块缺失，已回退到直接渲染'); return; }
  const w = window.innerWidth, h = window.innerHeight;
  composer = new THREE.EffectComposer(renderer);
  composer.addPass(new THREE.RenderPass(scene, camera));
  bloomPass = new THREE.UnrealBloomPass(new THREE.Vector2(w, h), qp.bloom, POSTFX_DEFAULT.radius, POSTFX_DEFAULT.threshold);
  composer.addPass(bloomPass);
  gradePass = new THREE.ShaderPass(FILMIC_GRADE_SHADER);
  gradePass.uniforms.exposure.value = POSTFX_DEFAULT.exposure;
  gradePass.uniforms.saturation.value = POSTFX_DEFAULT.sat;
  gradePass.uniforms.contrast.value = POSTFX_DEFAULT.con;
  gradePass.uniforms.vignette.value = POSTFX_DEFAULT.vig;
  composer.addPass(gradePass);
  fxaaPass = new THREE.ShaderPass(THREE.FXAAShader);
  const pr = renderer.getPixelRatio();
  fxaaPass.material.uniforms.resolution.value.set(1 / (w * pr), 1 / (h * pr));
  fxaaPass.enabled = qp.fxaa;
  composer.addPass(fxaaPass);
}
function resizePostFX() {
  if (!composer) return;
  composer.setSize(window.innerWidth, window.innerHeight);
  const pr = renderer.getPixelRatio();
  fxaaPass.material.uniforms.resolution.value.set(1 / (window.innerWidth * pr), 1 / (window.innerHeight * pr));
}
function togglePostFX() {
  if (!composer) return;
  postEnabled = !postEnabled;
  const b = $('btnPausePost');
  if (b) b.textContent = '后处理：' + (postEnabled ? '开' : '关');
  toast('后处理（Bloom / ACES / FXAA）：' + (postEnabled ? '已开启' : '已关闭'), '');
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
  sunLight.color.setHex(T.sun); sunLight.intensity = T.sunI;
  hemi.color.setHex(T.skyH); hemi.groundColor.setHex(T.groundH); hemi.intensity = T.hemiI;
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
  if (typeof lampGlowMat !== 'undefined' && lampGlowMat) lampGlowMat.opacity = clamp((T.night - 0.15) * 1.25, 0, 0.95);
  // 夜间照明强度：白天 0，黄昏 0.5，夜晚 1（路灯光斑 + 车辆前照灯）
  const nightLamp = T.night >= 0.5 ? 1 : (T.night > 0.15 ? 0.5 : 0);
  if (lampPoolMat) lampPoolMat.opacity = 0.3 * nightLamp;
  if (lampPoolMesh) lampPoolMesh.visible = nightLamp > 0;
  updateCarLights();
  document.body.style.background = '#' + T.fog.toString(16).padStart(6, '0');
}

// =====================================================================
//  HUD / MINIMAP / MAP
// =====================================================================
const MAP_SIZE = 3000;
// 地图投影中心 / 比例由数据实际包围盒推导（V3.1 西扩到贡井区后自动适配；当前约 x -13100..7600, z -11100..8200）
const _MB = DATA.meta.bounds;
const MAP_CX = (_MB[0] + _MB[2]) / 2, MAP_CZ = (_MB[1] + _MB[3]) / 2;
const MAP_SCALE = Math.min(0.15, (MAP_SIZE - 130) / Math.max(_MB[2] - _MB[0], _MB[3] - _MB[1], 1));
function w2m(x, z) { return [(x - MAP_CX) * MAP_SCALE + MAP_SIZE / 2, (z - MAP_CZ) * MAP_SCALE + MAP_SIZE / 2]; }

function renderBigMap() {
  bigMapCanvas = makeCanvas(MAP_SIZE, MAP_SIZE);
  const x = bigMapCanvas.getContext('2d');
  x.fillStyle = '#0f1a26'; x.fillRect(0, 0, MAP_SIZE, MAP_SIZE);
  const path = (p) => { x.beginPath(); for (let i = 0; i < p.length; i += 2) { const [mx, mz] = w2m(p[i], p[i + 1]); if (i === 0) x.moveTo(mx, mz); else x.lineTo(mx, mz); } };
  // water
  x.fillStyle = '#1c4d6b';
  for (const poly of DATA.water) { path(poly.p); x.closePath(); x.fill(); }
  x.strokeStyle = '#2a6c93'; x.lineCap = 'round'; x.lineJoin = 'round';
  for (const w of DATA.waters) { path(w.p); x.lineWidth = w.w * MAP_SCALE * 0.8; x.stroke(); }
  // green
  for (const [arr, col] of [[DATA.parks, '#2c5a3c'], [DATA.greens, '#305c40'], [DATA.forests, '#244c34']]) {
    x.fillStyle = col;
    for (const poly of arr) { path(poly.p); x.closePath(); x.fill(); }
  }
  // rails
  x.strokeStyle = '#2b313a'; x.lineWidth = 0.9;
  for (const r of DATA.rails) { path(r.p); x.stroke(); }
  // roads by class (minor first)
  const cols = ['#ffbc34', '#b8c8d8', '#7d8b99', '#5f6c79'];
  for (let c = 3; c >= 0; c--) {
    x.strokeStyle = cols[c];
    for (const r of DATA.roads) {
      if (r.c !== c) continue;
      path(r.p);
      x.lineWidth = Math.max(c === 3 ? 0.4 : 0.55, r.w * MAP_SCALE * (c === 0 ? 0.95 : c === 1 ? 0.82 : c === 2 ? 0.55 : 0.35));
      x.stroke();
    }
  }
  // border frame glow
  x.strokeStyle = 'rgba(255,188,52,.25)'; x.lineWidth = 6; x.strokeRect(3, 3, MAP_SIZE - 6, MAP_SIZE - 6);
}

const clickablePOIs = [];
// 大地图视口：zoom=1 为全图，zoom 越大越近；cx/cy 是视口中心在 bigMapCanvas（3000×3000）里的像素坐标
const mapView = { zoom: 1, cx: MAP_SIZE / 2, cy: MAP_SIZE / 2, drag: null };
let mapCtlReady = false;
const MAP_ZOOM_MIN = 1, MAP_ZOOM_MAX = 12;
function mapSpan() { return MAP_SIZE / mapView.zoom; }
function clampMapView() {
  mapView.zoom = clamp(mapView.zoom, MAP_ZOOM_MIN, MAP_ZOOM_MAX);
  const half = mapSpan() / 2;
  mapView.cx = clamp(mapView.cx, half, MAP_SIZE - half);
  mapView.cy = clamp(mapView.cy, half, MAP_SIZE - half);
}
function drawBigMapView() {
  const c = $('bigMap'); if (!c) return;
  const ctx = c.getContext('2d');
  const W = c.width, H = c.height;
  clampMapView();
  const span = mapSpan(), k = W / span;
  const sx = mapView.cx - span / 2, sy = mapView.cy - span / 2;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, W, H);
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(bigMapCanvas, sx, sy, span, span, 0, 0, W, H);
  // 放大后叠一层细网格做空间参照（原生 3000px: 25px≈167m, 12.5px≈83m）
  if (mapView.zoom >= 2.2) {
    const step = mapView.zoom >= 5 ? 12.5 : 25;
    ctx.strokeStyle = 'rgba(190,220,255,.08)'; ctx.lineWidth = 1;
    ctx.beginPath();
    for (let gx = Math.floor(sx / step) * step; gx <= sx + span; gx += step) { const px = (gx - sx) * k; ctx.moveTo(px, 0); ctx.lineTo(px, H); }
    for (let gy = Math.floor(sy / step) * step; gy <= sy + span; gy += step) { const py = (gy - sy) * k; ctx.moveTo(0, py); ctx.lineTo(W, py); }
    ctx.stroke();
  }
  // POI 标记（屏幕坐标每次重算，点击命中直接用 p.px / p.pz）
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  for (const p of clickablePOIs) {
    const [mx, mz] = w2m(p.x, p.z);
    p.px = (mx - sx) * k; p.pz = (mz - sy) * k;
    if (p.px < -30 || p.px > W + 30 || p.pz < -30 || p.pz > H + 30) continue;
    const zf = 1 + Math.min(0.75, (mapView.zoom - 1) * 0.16);
    const rr = (p.major ? 8 : 5) * (p.major ? zf : Math.min(1.4, zf));
    ctx.beginPath(); ctx.arc(p.px, p.pz, rr, 0, TAU);
    ctx.fillStyle = p.major ? '#ffbc34' : '#93f5d6'; ctx.fill();
    ctx.lineWidth = 2; ctx.strokeStyle = '#0d1822'; ctx.stroke();
    if (p.major) {
      ctx.font = '800 15px "Microsoft YaHei UI",sans-serif';
      ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(6,12,20,.9)'; ctx.strokeText(p.name, p.px, p.pz - 17);
      ctx.fillStyle = '#fff2c8'; ctx.fillText(p.name, p.px, p.pz - 17);
    }
  }
  // 玩家位置标记
  const plx = player.inCar ? player.inCar.x : player.pos.x, plz = player.inCar ? player.inCar.z : player.pos.z;
  const [pmx, pmz] = w2m(plx, plz);
  const ppx = (pmx - sx) * k, ppy = (pmz - sy) * k;
  if (ppx > -24 && ppx < W + 24 && ppy > -24 && ppy < H + 24) {
    ctx.beginPath(); ctx.arc(ppx, ppy, 7, 0, TAU); ctx.fillStyle = '#ff5a4a'; ctx.fill(); ctx.strokeStyle = '#fff'; ctx.lineWidth = 2.5; ctx.stroke();
    ctx.font = '700 12px "Microsoft YaHei UI",sans-serif';
    ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(6,12,20,.85)'; ctx.strokeText('你在这里', ppx, ppy + 20);
    ctx.fillStyle = '#ffd9d3'; ctx.fillText('你在这里', ppx, ppy + 20);
  }
  const zl = $('mapZoomLabel'); if (zl) zl.textContent = mapView.zoom < 1.05 ? '全图' : mapView.zoom.toFixed(1) + '×';
}
// 以画布坐标 (cx, cy) 为焦点缩放；不传则用画布中心
function zoomMapAt(factor, cx, cy) {
  const c = $('bigMap');
  const W = c.width, H = c.height;
  const fx = clamp((cx === undefined ? W / 2 : cx) / W, 0, 1), fy = clamp((cy === undefined ? H / 2 : cy) / H, 0, 1);
  const span0 = mapSpan();
  const mx = mapView.cx - span0 / 2 + fx * span0, my = mapView.cy - span0 / 2 + fy * span0;
  const nz = clamp(mapView.zoom * factor, MAP_ZOOM_MIN, MAP_ZOOM_MAX);
  if (Math.abs(nz - mapView.zoom) < 1e-6) return;
  mapView.zoom = nz;
  const span1 = mapSpan();
  mapView.cx = mx + (0.5 - fx) * span1;
  mapView.cy = my + (0.5 - fy) * span1;
  drawBigMapView();
}
function resetMapView() {
  mapView.zoom = 1; mapView.cx = MAP_SIZE / 2; mapView.cy = MAP_SIZE / 2;
  drawBigMapView();
}
function initMapCtl() {
  if (mapCtlReady) return;
  mapCtlReady = true;
  const c = $('bigMap');
  const ptrs = new Map();
  let pinchD = 0;
  const toCanvas = (ev) => {
    const r = c.getBoundingClientRect();
    return [(ev.clientX - r.left) * (c.width / r.width), (ev.clientY - r.top) * (c.height / r.height)];
  };
  c.addEventListener('wheel', (ev) => {
    if (state.mode !== 'map') return;
    ev.preventDefault();
    const [cx, cy] = toCanvas(ev);
    const d = ev.deltaY * (ev.deltaMode === 1 ? 0.05 : ev.deltaMode === 2 ? 0.5 : 0.0015);
    zoomMapAt(Math.exp(-clamp(d, -0.6, 0.6)), cx, cy);
  }, { passive: false });
  c.addEventListener('dblclick', (ev) => {
    if (state.mode !== 'map') return;
    ev.preventDefault();
    if (mapView.zoom >= MAP_ZOOM_MAX - 0.1) { resetMapView(); return; }
    const [cx, cy] = toCanvas(ev);
    zoomMapAt(1.9, cx, cy);
  });
  c.addEventListener('pointerdown', (ev) => {
    if (state.mode !== 'map') return;
    if (ev.button === 2) return;
    try { c.setPointerCapture(ev.pointerId); } catch (e) {}
    ptrs.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
    if (ptrs.size === 1) {
      mapView.drag = { x: ev.clientX, y: ev.clientY, cx: mapView.cx, cy: mapView.cy, moved: 0 };
    } else if (ptrs.size === 2) {
      const a = [...ptrs.values()];
      pinchD = Math.hypot(a[0].x - a[1].x, a[0].y - a[1].y);
      mapView.drag = null;
    }
  });
  c.addEventListener('pointermove', (ev) => {
    if (state.mode !== 'map' || !ptrs.has(ev.pointerId)) return;
    ptrs.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
    if (ptrs.size === 2) {   // 双指捏合缩放
      const a = [...ptrs.values()];
      const d = Math.hypot(a[0].x - a[1].x, a[0].y - a[1].y);
      if (pinchD > 0 && d > 0 && Math.abs(d - pinchD) > 0.5) {
        const r = c.getBoundingClientRect();
        const mxp = (a[0].x + a[1].x) / 2, myp = (a[0].y + a[1].y) / 2;
        zoomMapAt(d / pinchD, (mxp - r.left) * c.width / r.width, (myp - r.top) * c.height / r.height);
      }
      pinchD = d;
      return;
    }
    const d = mapView.drag; if (!d) return;
    const r = c.getBoundingClientRect();
    const dx = ev.clientX - d.x, dy = ev.clientY - d.y;
    d.moved = Math.max(d.moved, Math.hypot(dx, dy));
    if (d.moved > 4) {
      if (mapView.zoom <= 1) return;   // 全图时无需平移
      mapView.cx = d.cx - dx * mapSpan() / r.width;
      mapView.cy = d.cy - dy * mapSpan() / r.height;
      clampMapView(); drawBigMapView();
    }
  });
  const endPtr = (ev) => {
    if (!ptrs.has(ev.pointerId)) return;
    ptrs.delete(ev.pointerId);
    if (ptrs.size === 1) {   // 捏合结束剩一指：重置拖拽基准
      const p = [...ptrs.values()][0];
      mapView.drag = { x: p.x, y: p.y, cx: mapView.cx, cy: mapView.cy, moved: 99 };
      return;
    }
    if (ptrs.size > 0) return;
    const d = mapView.drag; mapView.drag = null;
    if (d && d.moved <= 4 && ev.type === 'pointerup') {
      const [cx, cy] = toCanvas(ev);
      let best = null, bd = 24 * 24;
      for (const p of clickablePOIs) { const dd = (p.px - cx) ** 2 + (p.pz - cy) ** 2; if (dd < bd) { bd = dd; best = p; } }
      if (best) { closeMap(); teleportTo(best.x, best.z); }
    }
  };
  c.addEventListener('pointerup', endPtr);
  c.addEventListener('pointercancel', endPtr);
  $('mapZoomIn').addEventListener('click', (e) => { e.stopPropagation(); zoomMapAt(1.6); });
  $('mapZoomOut').addEventListener('click', (e) => { e.stopPropagation(); zoomMapAt(1 / 1.6); });
  $('mapZoomReset').addEventListener('click', (e) => { e.stopPropagation(); resetMapView(); });
  $('mapClose').addEventListener('click', (e) => { e.stopPropagation(); closeMap(); });
}
function buildBigMapScreen() {
  initMapCtl();
  clickablePOIs.length = 0;
  // extra pois from data
  const extras = DATA.pois.filter((p) => ['park', 'museum', 'attraction', 'theme_park', 'stadium', 'sports_centre', 'townhall', 'suburb'].includes(p.k) && !LM.some((l) => Math.abs(l.x - p.x) + Math.abs(l.z - p.z) < 220) && !/碑|匾|楹联|题诗|墓|铭/.test(p.n));
  const list = [...LM.map((l) => ({ name: l.name, x: l.x, z: l.z, desc: l.desc, major: true })),
    ...extras.filter((p) => p.k !== 'suburb').slice(0, 22).map((p) => ({ name: p.n, x: p.x, z: p.z, desc: kindLabel(p.k), major: false })),
    ...extras.filter((p) => p.k === 'suburb').slice(0, 10).map((p) => ({ name: p.n, x: p.x, z: p.z, desc: '街道', major: false }))];
  for (const p of list) clickablePOIs.push(p);
  // side list
  const listEl = $('poiList'); listEl.innerHTML = '';
  for (const p of list) {
    const el = document.createElement('div');
    el.className = 'poiItem';
    el.innerHTML = `<span>${p.name}</span><small>${p.desc || ''}</small>`;
    el.addEventListener('click', () => { closeMap(); teleportTo(p.x, p.z); });
    listEl.appendChild(el);
  }
  resetMapView();
}
function kindLabel(k) {
  return ({ park: '公园', museum: '博物馆', attraction: '景点', theme_park: '主题乐园', stadium: '体育场', sports_centre: '体育中心', townhall: '政府', suburb: '街道' })[k] || '地点';
}

let mmCanvas, mmCtx2;
function initMinimap() {
  mmCanvas = $('minimap');
  mmCtx2 = mmCanvas.getContext('2d');
}
function drawMinimap() {
  const ctx = mmCtx2, S = 180;
  ctx.fillStyle = '#0e1824'; ctx.fillRect(0, 0, S, S);
  const px = player.inCar ? player.inCar.x : player.pos.x;
  const pz = player.inCar ? player.inCar.z : player.pos.z;
  const [mx, mz] = w2m(px, pz);
  // 180px at map scale 0.15 => 1200m across (native 1:1 crop from big canvas)
  const sx = mx - S / 2, sy = mz - S / 2;
  ctx.drawImage(bigMapCanvas, sx, sy, S, S, 0, 0, S, S);
  // cars
  ctx.fillStyle = 'rgba(140,210,255,.85)';
  for (const c of cars) {
    if (c.occupied) continue;
    const [cx, cz] = w2m(c.x, c.z);
    if (Math.abs(cx - mx) > 95 || Math.abs(cz - mz) > 95) continue;
    ctx.fillRect(cx - sx - 1.5, cz - sy - 1.5, 3, 3);
  }
  // monsters
  for (const m of monsters) {
    if (!m.alive) continue;
    const [cx, cz] = w2m(m.x, m.z);
    ctx.beginPath(); ctx.arc(clamp(cx - sx, 4, S - 4), clamp(cz - sy, 4, S - 4), m.boss ? 5 : 3.5, 0, TAU);
    ctx.fillStyle = m.boss ? '#ff5a2a' : '#ff4a5a'; ctx.fill();
    ctx.lineWidth = 1.5; ctx.strokeStyle = '#fff'; ctx.stroke();
  }
  // pickups
  ctx.fillStyle = '#ffe36a';
  for (const p of pickups) {
    if (p.taken) continue;
    const [cx, cz] = w2m(p.x, p.z);
    if (Math.abs(cx - mx) > 95 || Math.abs(cz - mz) > 95) continue;
    ctx.beginPath(); ctx.arc(cx - sx, cz - sy, 2.6, 0, TAU); ctx.fill();
  }
  // landmarks
  for (const lm of LM) {
    const [cx, cz] = w2m(lm.x, lm.z);
    if (Math.abs(cx - mx) > 95 || Math.abs(cz - mz) > 95) continue;
    ctx.beginPath(); ctx.arc(cx - sx, cz - sy, 4.5, 0, TAU); ctx.fillStyle = '#ffbc34'; ctx.fill(); ctx.lineWidth = 1.5; ctx.strokeStyle = '#1b2430'; ctx.stroke();
  }
  // player arrow (center)
  ctx.save();
  ctx.translate(S / 2, S / 2);
  ctx.rotate(-camYaw);
  ctx.beginPath(); ctx.moveTo(0, -9); ctx.lineTo(6.5, 7); ctx.lineTo(0, 3.5); ctx.lineTo(-6.5, 7); ctx.closePath();
  ctx.fillStyle = '#ffffff'; ctx.fill(); ctx.strokeStyle = '#122033'; ctx.lineWidth = 2; ctx.stroke();
  ctx.restore();
}

let areaNameTimer = 0;
function refreshAreaName() {
  const px = player.pos.x, pz = player.pos.z;
  let best = null, bd = 620 * 620;
  for (const lm of LM) { const d = (lm.x - px) ** 2 + (lm.z - pz) ** 2; if (d < bd) { bd = d; best = lm.name; } }
  if (!best) {
    let bp = null, bpd = 1800 * 1800;
    for (const p of DATA.pois) {
      if (p.k !== 'suburb' && p.k !== 'city' && p.k !== 'town') continue;
      const d = (p.x - px) ** 2 + (p.z - pz) ** 2;
      if (d < bpd) { bpd = d; bp = p.n; }
    }
    best = bp || '自贡 · 盐都';
  }
  $('areaName').textContent = best;
  const T = TIME_MODES[state.timeIdx];
  $('areaSub').textContent = `${T.name} · ${T.clock} · 自贡`;
}

function updateHUD(dt) {
  // score
  $('scoreNum').textContent = String(state.score).padStart(6, '0');
  const comboTag = $('comboTag');
  if (state.combo > 1) { comboTag.hidden = false; comboTag.textContent = `连击 ×${state.combo}`; } else comboTag.hidden = true;
  // hp
  const hp = Math.max(0, Math.round(player.hp));
  $('hpFill').style.width = (hp / player.hpMax * 100) + '%';
  $('hpText').textContent = hp;
  // dino bar
  if (player.onDino) { $('dinoFill').style.width = '100%'; $('dinoText').textContent = '骑乘中'; }
  else if (player.inCar) { $('dinoFill').style.width = '100%'; $('dinoText').textContent = '驾驶中'; }
  else { const car = nearestCar(6.5); const dinoNear = rideableDinos.some((d) => Math.hypot(d.x - player.pos.x, d.z - player.pos.z) < 11); $('dinoFill').style.width = dinoNear ? '100%' : '0%'; $('dinoText').textContent = dinoNear ? '可骑乘' : (car ? '可上车' : '步行'); }
  // clock
  const T = TIME_MODES[state.timeIdx];
  $('clockText').textContent = `${T.name} ${T.clock}`;
  $('fpsText').textContent = Math.round(state.fps);
  // stats
  $('lanternCount').textContent = `${state.lanterns} / ${state.lanternTotal}`;
  $('destroyedCount').textContent = state.destroyed;
  $('killsCount').textContent = state.kills;
  // vehicle / foot panel
  if (player.inCar) {
    $('vehiclePanel').hidden = false; $('footPanel').hidden = true;
    $('speedNum').textContent = Math.round(Math.abs(player.inCar.speed) * 3.6);
    $('carName').textContent = player.inCar.type.name;
  } else {
    $('vehiclePanel').hidden = true; $('footPanel').hidden = false;
  }
  // cooldown Q
  $('cdQ').style.width = (state.cooldownQ > 0 ? (state.cooldownQ / 5 * 100) : 0) + '%';
  // challenge
  if (state.waveActive) {
    $('challengeBar').hidden = false;
    $('challengeText').textContent = state.waveTimer > 0 ? `第 ${state.wave} 波已清除 · 下一波 ${state.waveTimer.toFixed(1)}s` : `守城挑战 · 第 ${state.wave} 波 · 剩余 ${state.waveAlive}`;
    $('challengeFill').style.width = (state.waveTotal ? clamp(state.waveAlive / state.waveTotal, 0, 1) * 100 : 0) + '%';
  } else $('challengeBar').hidden = true;
  // rebuild
  $('rebuildProgress').hidden = state.rebuildHold <= 0.01;
  $('rebuildFill').style.width = clamp(state.rebuildHold / 0.8, 0, 1) * 100 + '%';
  // minimap
  drawMinimap();
  // area name every 0.35s
  areaNameTimer -= dt;
  if (areaNameTimer <= 0) { areaNameTimer = 0.35; refreshAreaName(); }
  // hint
  updateHint();
}

let lastHint = '';
function updateHint() {
  let h;
  if (player.inCar) h = 'W 油门 · S 刹车/倒车 · A/D 转向 · 空格 手刹 · F 下车 · H 鸣笛';
  else if (player.onDino) h = 'WASD 驰骋 · Shift 疾奔 · 左键 喷吐龙息 · 空格 跳跃 · F 下坐骑';
  else if (rideableDinos.some((d) => Math.hypot(d.x - player.pos.x, d.z - player.pos.z) < 11)) h = 'F 骑乘盐都霸王龙 · 左键 开火 · 1/2 切换武器 · J 开启挑战';
  else if (nearestCar(6.5)) h = 'F 上车 · 左键 开火 · 1/2 切换武器 · E 按住重建 · J 开启挑战';
  else h = 'WASD 移动 · Shift 奔跑 · 左键 开火 · F 互动 · E 按住重建 · J 开启挑战';
  if (h !== lastHint) { lastHint = h; $('hintBar').textContent = h; }
}

// =====================================================================
//  GAME UPDATE
// =====================================================================
function getMoveInput() {
  let ix = 0, iy = 0;
  if (keys['w'] || keys['arrowup']) iy += 1;
  if (keys['s'] || keys['arrowdown']) iy -= 1;
  if (keys['d'] || keys['arrowright']) ix += 1;
  if (keys['a'] || keys['arrowleft']) ix -= 1;
  if (state.isTouch) { ix += touch.moveX; iy += touch.moveY; }
  const m = Math.hypot(ix, iy);
  if (m > 1) { ix /= m; iy /= m; }
  return [ix, iy];
}

function updatePlayer(dt) {
  if (player.dead) {
    player.deadTimer -= dt;
    if (player.deadTimer <= 0) respawnPlayer();
    return;
  }
  const fx = -Math.sin(camYaw), fz = -Math.cos(camYaw);
  const rx = -fz, rz = fx;
  const [ix, iy] = getMoveInput();
  const mvx = fx * iy + rx * ix, mvz = fz * iy + rz * ix;
  const moving = Math.hypot(mvx, mvz) > 0.05;
  player.moving = moving ? 1 : 0;

  if (player.inCar) {
    updateCar(dt);
    return;
  }
  if (player.onDino) {
    const d = player.onDino;
    const sprint = keys['shift'] ? 1.35 : 1;
    const sp = 19 * sprint;
    if (moving) {
      const len = Math.hypot(mvx, mvz);
      const dx = (mvx / len) * sp, dz = (mvz / len) * sp;
      const nx = d.x + dx * dt, nz = d.z + dz * dt;
      let ax = d.x, az = d.z;
      if (!buildingAt(nx, d.z)) ax = nx;
      if (!buildingAt(ax, nz)) az = nz;
      d.x = ax; d.z = az;
      d.heading = Math.atan2(mvx, mvz);
      d.walkT += dt * sp * 0.55;
    }
    const dgy = groundH(d.x, d.z);
    d.model.position.set(d.x, dgy + Math.abs(Math.sin(d.walkT)) * 0.22, d.z);
    d.model.rotation.y = d.heading;
    animateDino(d, moving, dt);
    player.pos.set(d.x, dgy, d.z);
    // fireball
    state.fireCd -= dt;
    if (keys.fire && state.fireCd <= 0) {
      state.fireCd = 0.4;
      fireRocket(8);
    }
    return;
  }

  // on foot
  const sprint = keys['shift'] ? 1 : 0;
  const inWater = isInWater(player.pos.x, player.pos.z);
  const speed = (sprint ? 12.5 : 6.8) * (inWater ? 0.5 : 1);
  if (moving) {
    const nx = player.pos.x + mvx * speed * dt, nz = player.pos.z + mvz * speed * dt;
    let ax = player.pos.x, az = player.pos.z;
    if (!buildingAt(nx, player.pos.z)) ax = nx;
    if (!buildingAt(ax, nz)) az = nz;
    player.pos.x = ax; player.pos.z = az;
    player.heading = Math.atan2(mvx, mvz);
    player.walkT += dt * speed * 1.15;
  }
  // jump / gravity（贴地：跟随地形高度，走上坡自动抬升，走下坡自然落回）
  const px0 = player.pos.x, pz0 = player.pos.z;
  const gh0 = groundH(px0, pz0);
  if (player.grounded) player.coyote = 0.12; else player.coyote = Math.max(0, (player.coyote || 0) - dt);
  if (player.jumpBuf > 0) player.jumpBuf = Math.max(0, player.jumpBuf - dt);
  const wantJump = player.jumpBuf > 0 || keys[' '];
  if (wantJump && (player.grounded || player.coyote > 0) && player.vy <= 0.01) {
    player.vy = inWater ? 7.6 : 10.5;
    player.grounded = false; player.coyote = 0; player.jumpBuf = 0;
    sfx('tick');
  }
  if (!player.grounded) {
    player.vy -= 30 * dt;
    player.pos.y += player.vy * dt;
    if (player.pos.y <= gh0 && player.vy <= 0) { player.pos.y = gh0; player.vy = 0; player.grounded = true; }
  } else player.pos.y = gh0;
  player.model.position.copy(player.pos);
  player.model.rotation.y = player.heading;
  // animation
  const ud = player.model.userData;
  if (moving) {
    const sw = Math.sin(player.walkT) * 0.75;
    ud.legL.rotation.x = sw; ud.legR.rotation.x = -sw;
    ud.armL.rotation.x = -sw * 0.8; ud.armR.rotation.x = 0.25; // gun hand forward-ish
  } else {
    ud.legL.rotation.x = lerp(ud.legL.rotation.x, 0, dt * 10); ud.legR.rotation.x = lerp(ud.legR.rotation.x, 0, dt * 10);
    ud.armL.rotation.x = lerp(ud.armL.rotation.x, 0, dt * 10); ud.armR.rotation.x = lerp(ud.armR.rotation.x, 0.25, dt * 10);
  }
  // health regen
  if (clock.elapsed - player.lastHurt > 5 && player.hp < player.hpMax) player.hp = Math.min(player.hpMax, player.hp + dt * 6);

  // shooting
  state.fireCd -= dt;
  if (keys.fire && state.fireCd <= 0) {
    if (state.weapon === 0) { state.fireCd = 0.11; firePulse(); }
    else { state.fireCd = 0.85; fireRocket(0); }
  }
  // rebuild hold
  if (keys['e']) {
    state.rebuildHold += dt;
    if (state.rebuildHold >= 0.8) { state.rebuildHold = 0; rebuildNearby(260); }
  } else state.rebuildHold = 0;
}

function animateDino(d, moving, dt) {
  const ud = d.model.userData;
  if (!ud || !ud.tailSegs) return;
  const t = d.walkT || 0;
  ud.tailSegs.forEach((seg, i) => { seg.position.x = Math.sin(t * 1.6 - i * 0.7) * 0.55; });
  if (moving) { ud.legs.forEach((l, i) => { l.position.z = -0.5 + Math.sin(t * 2.1 + i * Math.PI) * 0.9; }); }
  else { ud.legs.forEach((l) => { l.position.z = lerp(l.position.z, -0.5, dt * 5); }); }
}

function firePulse() {
  const dir = getShotDir();
  const origin = getShotOrigin(dir);
  fireProjectile(origin, dir, 0);
}
function fireRocket(type) {
  const dir = getShotDir();
  const origin = getShotOrigin(dir);
  fireProjectile(origin, dir, 1);
}
function getAimDir() {
  const d = new THREE.Vector3();
  camera.getWorldDirection(d);
  return d;
}
function getShotDir() {
  const d = getAimDir();
  // converge slightly toward a point ahead
  const aim = camera.position.clone().addScaledVector(d, 55);
  const origin = getShotOrigin(d);
  return aim.sub(origin).normalize();
}
function getShotOrigin(dir) {
  if (state.view === 'fps' && !player.inCar && !player.onDino) {
    return new THREE.Vector3(camera.position.x, camera.position.y - 0.15, camera.position.z).addScaledVector(dir, 0.8);
  }
  if (player.onDino) {
    const d = player.onDino;
    return new THREE.Vector3(d.x + Math.sin(d.heading) * 5.2, groundH(d.x, d.z) + 6.6, d.z + Math.cos(d.heading) * 5.2);
  }
  return new THREE.Vector3(player.pos.x, player.pos.y + 1.9, player.pos.z).addScaledVector(dir, 1.1).add(new THREE.Vector3(0, 0, 0));
}

function updateCar(dt) {
  const car = player.inCar;
  const type = car.type, maxF = type.max;
  const thr = keys['w'] || keys['arrowup'] ? 1 : 0;
  const brk = keys['s'] || keys['arrowdown'] ? 1 : 0;
  const hand = keys[' '] ? 1 : 0;
  const steerIn = (keys['a'] || keys['arrowleft'] ? 1 : 0) - (keys['d'] || keys['arrowright'] ? 1 : 0);
  // 车身坐标系：forward = (sin h, cos h)，right = (-cos h, sin h)
  let fx = Math.sin(car.heading), fz = Math.cos(car.heading);
  let rx = -fz, rz = fx;
  let vF = car.vx * fx + car.vz * fz;      // 纵向前进速度
  let vL = car.vx * rx + car.vz * rz;      // 横向侧滑速度
  // 转向角（速度越快转向幅度越小）
  const steerMax = 0.62 * (1 - 0.58 * clamp(Math.abs(vF) / maxF, 0, 1));
  car.steer = lerp(car.steer, steerIn * steerMax, Math.min(1, dt * 8));
  // 油门 / 刹车 / 阻力
  const accelF = type.sports ? 23 : type.bus ? 11 : 18;
  if (thr) vF += accelF * dt * (vF < 0 ? 1.7 : (0.35 + 0.65 * (1 - clamp(vF / maxF, 0, 1))));
  if (brk) {
    if (vF > 0.8) vF -= (type.sports ? 34 : 28) * dt;
    else vF -= 11 * dt;
  }
  if (!thr && !brk) {
    const drag = (2.4 + Math.abs(vF) * 0.17) * dt;
    vF -= Math.sign(vF) * Math.min(Math.abs(vF), drag);
  }
  if (hand) { vF -= Math.sign(vF) * Math.min(Math.abs(vF), (type.bus ? 12 : 9) * dt); sfx('tick'); }
  vF = clamp(vF, -12, maxF);
  // 偏航：速度太低转不动；高速转向变钝；手刹提高甩尾角速度
  const speedK = clamp(Math.abs(vF) / 6, 0, 1) * (1 - 0.4 * clamp(Math.abs(vF) / maxF, 0, 1));
  let yawRate = car.steer * 3.0 * speedK * Math.sign(vF || 1);
  if (hand && Math.abs(vF) > 5) yawRate *= 1.8;
  car.heading += yawRate * dt;
  // 侧向抓地：普通状态很快吃掉侧滑，手刹时保留侧滑形成漂移
  const gripKeep = Math.pow(hand ? 0.90 : (type.bus ? 0.78 : 0.87), dt * 60);
  vL = vL * gripKeep + yawRate * vF * dt * (hand ? 0.85 : 0.42);
  vL = clamp(vL, -maxF * 0.9, maxF * 0.9);
  // 重新合成世界速度
  fx = Math.sin(car.heading); fz = Math.cos(car.heading);
  rx = -fz; rz = fx;
  car.vx = fx * vF + rx * vL;
  car.vz = fz * vF + rz * vL;
  const nx = car.x + car.vx * dt, nz = car.z + car.vz * dt;
  const b = buildingAt(nx, nz);
  if (b) {
    const spd = Math.hypot(car.vx, car.vz);
    if (spd > 7) {
      damageBuilding(b, 30 + spd * 9, new THREE.Vector3(nx, 1.2, nz));
      spawnDebrisBurst(nx, 1.4, nz, 8, b.color, 3 + spd * 0.25);
      if (spd > 14) { spawnPuff('dust', nx, 1.6, nz, 5, 1.1, { op: 0.45 }); spawnPuff('dust', nx + rand(-2, 2), 1.2, nz + rand(-2, 2), 4, 0.9, { op: 0.4 }); }
      sfx('boom');
      camShake = Math.max(camShake, 0.55);
    } else if (spd > 3.5) { sfx('thud'); }
    car.vx *= -0.24; car.vz *= -0.24;
  } else {
    car.x = nx; car.z = nz;
  }
  if (isInWater(car.x, car.z)) { car.vx *= (1 - dt * 1.8); car.vz *= (1 - dt * 1.8); }
  collidePlayerCar(car);
  car.speed = car.vx * fx + car.vz * fz;
  // ---- 车身姿态：侧倾、俯仰、转向轮、轮胎烟 ----
  const spdN = clamp(Math.abs(car.speed) / maxF, 0, 1);
  const wantRoll = clamp(-car.steer * spdN * 0.55 - vL * 0.012, -0.16, 0.16);
  car.roll = lerp(car.roll || 0, wantRoll, Math.min(1, dt * 6));
  const accel = (car.speed - (car.prevVF || 0)) / Math.max(dt, 0.0001);
  car.prevVF = car.speed;
  const wantPitch = clamp(accel * 0.004, -0.06, 0.06);
  car.pitch = lerp(car.pitch || 0, wantPitch, Math.min(1, dt * 5));
  const cy = groundH(car.x, car.z);
  // 纵向坡度自适应：上坡抬头、下坡低头
  const slopePitch = -Math.atan2(groundH(car.x + fx * 2.2, car.z + fz * 2.2) - groundH(car.x - fx * 2.2, car.z - fz * 2.2), 4.4);
  car.model.position.set(car.x, cy, car.z);
  car.model.rotation.set((car.pitch || 0) + slopePitch, car.heading, car.roll);
  const ud = car.model.userData;
  const wheels = ud.wheels || [];
  for (const w of wheels) w.rotation.x += (car.speed / 0.44) * dt;
  for (const pv of (ud.frontPivots || [])) pv.rotation.y = car.steer * 0.85;
  // 刹车灯
  if (ud.tailMat) ud.tailMat.color.setHex(brk || hand ? 0xff3a2c : 0x8a1d16);
  // 漂移 / 手刹 轮胎烟
  car.smokeT = (car.smokeT || 0) - dt;
  if ((Math.abs(vL) > 4.5 || (hand && Math.abs(car.speed) > 6)) && car.smokeT <= 0) {
    car.smokeT = 0.045;
    for (const sx of [-1, 1]) {
      const px = car.x - fx * type.len * 0.31 + rx * sx * (type.w / 2 - 0.15);
      const pz = car.z - fz * type.len * 0.31 + rz * sx * (type.w / 2 - 0.15);
      spawnPuff('smoke', px, groundH(px, pz) + 0.45, pz, 2.2, 0.75, { vx: -fx * 1.5 + rand(-0.8, 0.8), vy: 1.1, vz: -fz * 1.5 + rand(-0.8, 0.8), color: 0xe6e6e8, op: 0.36, s1: 4.4, drag: 0.93 });
    }
  }
  player.pos.set(car.x, cy, car.z);
  player.heading = car.heading;
  // 驾驶中仍可开脉冲炮
  state.fireCd -= dt;
  if (keys.fire && state.fireCd <= 0 && state.weapon === 0) { state.fireCd = 0.15; firePulse(); }
  if (window.__probe) {
    state.probeT = (state.probeT || 0) - dt;
    if (state.probeT <= 0) {
      state.probeT = 0.4;
      console.log('[probe] car', car.x.toFixed(1), car.z.toFixed(1), 'pitch', (car.pitch || 0).toFixed(3), 'roll', (car.roll || 0).toFixed(3), 'head', car.heading.toFixed(2), 'spd', car.speed.toFixed(1), 'model', car.model.position.x.toFixed(1), car.model.position.z.toFixed(1), 'vis', car.model.visible, 'cam', camera.position.x.toFixed(1), camera.position.y.toFixed(1), camera.position.z.toFixed(1), 't', clock.elapsed.toFixed(1));
    }
  }
}

function updateDinos(dt) {
  for (const d of rideableDinos) {
    if (d.mounted) continue;
    d.model.position.set(d.x, groundH(d.x, d.z), d.z);
    d.model.rotation.y = d.heading;
    const ud = d.model.userData;
    if (ud.tailSegs) ud.tailSegs.forEach((seg, i) => { seg.position.x = Math.sin(clock.elapsed * 1.4 + i * 0.6) * 0.35; });
  }
}

function isInWater(x, z) {
  for (const poly of DATA.water) {
    const p = poly.p;
    if (!poly._bb) {
      let a = 1e9, b = -1e9, c = 1e9, d = -1e9;
      for (let i = 0; i < p.length; i += 2) { a = Math.min(a, p[i]); b = Math.max(b, p[i]); c = Math.min(c, p[i + 1]); d = Math.max(d, p[i + 1]); }
      poly._bb = [a, c, b, d];
    }
    const bb = poly._bb;
    if (x < bb[0] || x > bb[2] || z < bb[1] || z > bb[3]) continue;
    if (pointInPoly(x, z, p)) return true;
  }
  return false;
}

function updatePickups(dt) {
  const px = player.inCar ? player.inCar.x : player.pos.x;
  const pz = player.inCar ? player.inCar.z : player.pos.z;
  for (const p of pickups) {
    if (p.taken) continue;
    if ((p.x - px) ** 2 + (p.z - pz) ** 2 < 4.2 * 4.2) {
      p.taken = true; p.group.visible = false;
      state.lanterns++;
      addScore(200);
      sfx('pickup');
      toast(`拾得彩灯 ${state.lanterns} / ${state.lanternTotal}`, 'gold');
      spawnDebrisBurst(p.x, 4, p.z, 6, [255, 220, 130], 4);
    }
  }
}

function updateAmbient(dt) {
  if (ferrisWheel) ferrisWheel.rotation.z += dt * 0.11;
  if (waterMat && waterMat.userData.shader) waterMat.userData.shader.uniforms.uTime.value = clock.elapsed;
  if (traffic.length) updateTraffic(dt);
  updateLamps(dt);
  updateCarLights();
  updatePeds(dt);
  for (const p of pickups) {
    if (p.taken) continue;
    p.phase += dt * 0.8;
    p.group.rotation.y += dt * 0.8;
    p.group.children[1].position.y = 3.9 + Math.sin(p.phase * 2) * 0.25;
  }
  updateFx(dt);
}

function updateGame(dt) {
  // timers
  state.cooldownQ = Math.max(0, state.cooldownQ - dt);
  if (state.comboTimer > 0) { state.comboTimer -= dt; if (state.comboTimer <= 0) resetCombo(); }
  updatePlayer(dt);
  updateLooseCars(dt);
  updateProjectiles(dt);
  updateMonsters(dt);
  updatePickups(dt);
  updateWave(dt);
  updateDinos(dt);
  flushDirtyClusters(4);
}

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
  $('pauseInfo').innerHTML = `破坏积分 <b>${state.score}</b> · 已拆建筑 <b>${state.destroyed}</b> · 彩灯 <b>${state.lanterns}/${state.lanternTotal}</b><br>地图数据 © OpenStreetMap contributors`;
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
  if (state.debugJitter) {   // V3.8.2 S1 调试：相机微抖动（亚像素级），用于复现真实使用中的深度冲突闪烁
    camera.position.x += state.debugJitter[0]; camera.position.y += state.debugJitter[1]; camera.position.z += state.debugJitter[2];
    camera.updateMatrixWorld(true);
  }
  if (state.debugTop && player) {
    const tp = groundH(player.pos.x, player.pos.z);
    camera.position.set(player.pos.x + 150, tp + 330, player.pos.z + 300);
    camera.lookAt(player.pos.x, tp, player.pos.z - 80);
  }
  if (!FROZEN) updateAmbient(dt);
  if (player) player.model.visible = !player.inCar && !player.onDino && !(state.view === 'fps' && !player.inCar && !player.onDino) && state.mode !== 'start';
  if (state.mode === 'play' || state.mode === 'pause' || state.mode === 'map') updateHUD(dt);
  renderer.info.reset();
  if (postEnabled && composer) composer.render(); else renderer.render(scene, camera);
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

  hemi = new THREE.HemisphereLight(0x9aa6de, 0x5c5046, 0.7);
  scene.add(hemi);
  sunLight = new THREE.DirectionalLight(0xffb25c, 0.95);
  sunLight.position.set(-200, 600, 300);
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.set(qp0.shadow, qp0.shadow);
  sunLight.shadow.camera.left = -170; sunLight.shadow.camera.right = 170;
  sunLight.shadow.camera.top = 170; sunLight.shadow.camera.bottom = -170;
  sunLight.shadow.camera.near = 20; sunLight.shadow.camera.far = 1000;
  sunLight.shadow.bias = -0.0007;
  scene.add(sunLight);
  scene.add(sunLight.target);

  window.addEventListener('resize', () => {
    renderer.setSize(window.innerWidth, window.innerHeight);
    resizePostFX();
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
  });

  // textures & materials
  facadeMat = makeFacadeMaterial();
  roofMat = new THREE.MeshLambertMaterial({ vertexColors: true });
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
  buildTunnels();
  setLoad(28, '正在注入釜溪河与公园绿地');
  await tick();
  buildNature();
  setLoad(38, '正在计算 {n} 栋建筑'.replace('{n}', DATA.buildings.length));
  await tick();
  prepareBuildings();
  setLoad(42, '正在种植行道树与架设路灯');
  await tick();
  buildScenery();
  setLoad(46, '正在堆叠盐都楼群 0%');
  await tick();
  // build clusters in batches
  const clList = Array.from(clusters.values());
  let done = 0;
  for (const cl of clList) {
    buildClusterMesh(cl);
    done++;
    if (done % 12 === 0) {
      setLoad(46 + (done / clList.length) * 34, `正在堆叠盐都楼群 ${Math.round((done / clList.length) * 100)}%`);
      await tick();
    }
  }
  setLoad(82, '正在点亮彩灯与地标');
  await tick();
  buildLandmarkCaideng(LM[0]);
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
  setLoad(100, '盐都已就绪');
  $('btnStart').disabled = false;
  const qb = document.createElement('button'); qb.id = 'btnPauseQuality'; qb.className = 'btn ghost'; qb.textContent = '画质：' + ({ low: '低', mid: '中', high: '高' }[QUALITY]);
  qb.style.cssText = 'margin-top:8px';
  const pb = $('btnPausePost');
  if (pb && pb.parentNode) pb.parentNode.insertBefore(qb, pb.nextSibling);
  qb.addEventListener('click', () => { const ord = ['low', 'mid', 'high']; applyQuality(ord[(ord.indexOf(QUALITY) + 1) % 3], true); toast('画质档：' + ({ low: '低', mid: '中', high: '高' }[QUALITY]) + '（分辨率/阴影/后处理已切换；模型细节档位重启后生效）', ''); });
  window.__zgCtl = {
    state, keys,
    setQuality: (q) => { if (/^(low|mid|high)$/.test(q)) applyQuality(q, true); return QUALITY; },
    gpu: () => window.__zgGPU || '',
    perf: () => {
      let mc = 0, inst = 0, caster = 0, cm = 0, grpM = 0, directM = 0;
      scene.traverse((o) => { if (o.isMesh || o.isSprite) mc++; if (o.isInstancedMesh) inst++; if (o.isMesh && o.castShadow) caster++; });
      for (const ch of scene.children) {
        if (ch.isMesh || ch.isSprite) { directM++; continue; }
        let k = 0; ch.traverse((o) => { if (o.isMesh || o.isSprite) k++; });
        if (ch.userData && ch.userData.wheels) cm += k; else grpM += k;
      }
      return { fps: state.fps, calls: renderer.info.render.calls, shadow: !!(sunLight && sunLight.castShadow && renderer.shadowMap.enabled), directMeshes: directM, childGroups: scene.children.filter((o) => o.isGroup).length, inst, caster, carMeshes: cm, grpMeshes: grpM, tris: renderer.info.render.triangles, meshes: mc, geo: renderer.info.memory.geometries, tex: renderer.info.memory.textures, pr: renderer.getPixelRatio(), post: postEnabled, quality: QUALITY, mergeRemoved: window.__zgMergeStat || 0 };
    },
    jitter: (x, y, z) => { state.debugJitter = (x === undefined || x === null) ? null : [x, y, z]; return state.debugJitter; },
    layers: (on) => {
      for (const L of LAYERED) {
        const mats = Array.isArray(L.mesh.material) ? L.mesh.material : [L.mesh.material];
        const off = layerOffset(L.level);
        for (const m of mats) { m.polygonOffset = !!on; m.polygonOffsetFactor = on ? off.factor : 0; m.polygonOffsetUnits = on ? off.units : 0; m.needsUpdate = true; }
        L.mesh.renderOrder = on ? L.level : 0;
      }
      return LAYERED.length;
    },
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
  $('btnPauseRestart').addEventListener('click', () => { pauseScreen.hidden = true; state.mode = 'play'; state.score = 0; state.destroyed = 0; state.kills = 0; state.lanterns = 0; state.waveActive = false; state.wave = 0; for (const m of monsters) scene.remove(m.model); monsters.length = 0; for (const p of pickups) { p.taken = false; p.group.visible = true; } for (const b of buildings) { b.alive = true; b.hp = b.hpMax; b.stage = 0; } for (const cl of clusters.values()) buildClusterMesh(cl); teleportTo(LM[0].x, LM[0].z, true); resumeGame(); toast('街区已重置', 'mint'); });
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
      }
    }, 1400);
  }
}

boot().catch((err) => {
  console.error(err);
  const box = $('errorBox'); box.hidden = false; box.textContent += '[启动失败] ' + (err && err.stack ? err.stack : err) + '\n';
});

})();