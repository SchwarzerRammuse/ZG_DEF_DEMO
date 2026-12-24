/* =====================================================================
   守护盐都 · ZIGONG GUARDIANS
   以 OpenStreetMap 自贡真实路网 / 建筑 / 水系为底图的 3D 开放世界沙盒
   地图数据 © OpenStreetMap contributors (ODbL 1.0)
   ===================================================================== */
(() => {
'use strict';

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
// ---- 真实高程地形（SRTM → 山城台地高度场，见 tools/process-terrain.mjs）----
// V3.7 起高程序列以 Int16(0.1 m) 小端 base64 存于 terrain.hb（省体积）；兼容旧版 terrain.h 数组
const TERR = (() => {
  const t = DATA.terrain;
  if (!t || !(t.h || t.hb)) return null;
  if (!t.h && t.hb) {
    const bin = atob(t.hb), n = t.nx * t.nz, buf = new ArrayBuffer(n * 2), dv = new DataView(buf);
    for (let i = 0; i < n; i++) dv.setInt16(i * 2, bin.charCodeAt(i * 2) | (bin.charCodeAt(i * 2 + 1) << 8), true);
    const q = new Int16Array(buf), h = new Float32Array(n);
    for (let i = 0; i < n; i++) h[i] = q[i] / 10;
    t.h = h;
  }
  return t;
})();
function terrSample(x, z) {
  if (!TERR) return 0;
  let fx = (x - TERR.x0) / TERR.dx, fz = (z - TERR.z0) / TERR.dz;
  if (fx < 0) fx = 0; else if (fx > TERR.nx - 1.001) fx = TERR.nx - 1.001;
  if (fz < 0) fz = 0; else if (fz > TERR.nz - 1.001) fz = TERR.nz - 1.001;
  const ix = Math.floor(fx), iz = Math.floor(fz), u = fx - ix, v = fz - iz;
  const nx = TERR.nx, h = TERR.h, i0 = iz * nx + ix;
  const ha = h[i0], hb = h[i0 + nx], hc = h[i0 + 1], hd = h[i0 + nx + 1];
  // 与地形网格三角剖分保持一致（对角线 b–c）：u+v<=1 用 (a,b,c)，否则用 (b,d,c)
  if (u + v <= 1) return ha + (hc - ha) * u + (hb - ha) * v;
  return hd + (hb - hd) * (1 - u) + (hc - hd) * (1 - v);
}
// ---- 桥梁：桥面段登记表 + 行走/行驶用地面高度（地形与桥面取较高者）----
// 桥面段按 64 m 网格分桶，查询时只看 3×3 格，避免每帧全量扫描
const BR_SEGS = []; // { x1, z1, y1, x2, z2, y2, hw }  y 为桥面顶标高（不含 +0.1 铺装）
const BR_GRID = new Map();
const BR_CELL = 64;
let BR_COUNT = 0;
function brGridAdd(seg) {
  const pad = seg.hw + 0.6;
  const x0 = Math.floor((Math.min(seg.x1, seg.x2) - pad) / BR_CELL), x1 = Math.floor((Math.max(seg.x1, seg.x2) + pad) / BR_CELL);
  const z0 = Math.floor((Math.min(seg.z1, seg.z2) - pad) / BR_CELL), z1 = Math.floor((Math.max(seg.z1, seg.z2) + pad) / BR_CELL);
  for (let cx = x0; cx <= x1; cx++) for (let cz = z0; cz <= z1; cz++) {
    const k = cx * 100003 + cz;
    let a = BR_GRID.get(k); if (!a) { a = []; BR_GRID.set(k, a); }
    a.push(seg);
  }
}
function bridgeDeckAt(x, z) {
  if (!BR_COUNT) return -1e9;
  let best = -1e9;
  const cx = Math.floor(x / BR_CELL), cz = Math.floor(z / BR_CELL);
  for (let ox = -1; ox <= 1; ox++) for (let oz = -1; oz <= 1; oz++) {
    const arr = BR_GRID.get((cx + ox) * 100003 + cz + oz);
    if (!arr) continue;
    for (let i = 0; i < arr.length; i++) {
      const s = arr[i];
      const dx = s.x2 - s.x1, dz = s.z2 - s.z1, L2 = dx * dx + dz * dz;
      let t = L2 > 0 ? ((x - s.x1) * dx + (z - s.z1) * dz) / L2 : 0;
      if (t < 0 || t > 1) continue;
      const px = s.x1 + dx * t, pz = s.z1 + dz * t;
      if ((x - px) * (x - px) + (z - pz) * (z - pz) <= s.hw * s.hw) { const y = s.y1 + (s.y2 - s.y1) * t + 0.1; if (y > best) best = y; }
    }
  }
  return best;
}
function groundH(x, z) {
  const ty = terrSample(x, z);
  const by = bridgeDeckAt(x, z);
  return by > ty ? by : ty;
}
// 绿地/林地贴地顶点高度：落在桥面投影下方、且桥面离地不足 1.5 m（桥头引道 / 低桥）的顶点下沉 2.5 m，
// 让三角形斜穿地形被遮挡，避免贴地绿化与桥面/引道穿插；高架桥下（净空 >1.5 m）与其余地方保持原样
function drapeCut(x, z, base) {
  const ty = terrSample(x, z) + base;
  if (BR_COUNT) {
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
  const p = poly.p; let a = 1e9, b = -1e9, c = 1e9, d = -1e9, ar = 0;
  for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) {
    a = Math.min(a, p[i]); b = Math.max(b, p[i]); c = Math.min(c, p[i + 1]); d = Math.max(d, p[i + 1]);
    ar += p[j] * p[i + 1] - p[i] * p[j + 1];
  }
  const n = p.length / 2;
  if (!n) return WATER_Y;
  const area = Math.abs(ar) / 2, small = area < 80000;   // 小水面（湖泊/池塘），大河不动
  const inPoly = (x, z) => {
    let ins = false;
    for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) {
      const xi = p[i], zi = p[i + 1], xj = p[j], zj = p[j + 1];
      if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) ins = !ins;
    }
    return ins;
  };
  // 采样：边界点 + 多边形内部网格点（步长 ≥20 m），避免只看边界漏掉内部高地
  const pts = [];
  for (let i = 0; i < p.length; i += 2) pts.push(p[i], p[i + 1]);
  const step = Math.max(20, Math.sqrt(area) / 8);
  for (let x = a + step / 2; x < b; x += step) for (let z = c + step / 2; z < d; z += step) if (inPoly(x, z)) pts.push(x, z);
  const ts = [];
  for (let i = 0; i < pts.length; i += 2) ts.push(terrSample(pts[i], pts[i + 1]));
  const m = ts.length;
  if (!m) return WATER_Y;
  const sorted = [...ts].sort((x, y) => x - y);
  const tMin = sorted[0], tMax = sorted[m - 1], med = sorted[m >> 1];
  // ① 落在地标台地内（≥50% 采样点在某个簇的平区内）：水面与台地齐平（+0.15 m）。
  //    台地把湖床一起压平后，水面若停在河道水位会被整片埋掉（实测 caideng 100% / cldmuseum 100%）。
  let best = null;
  for (const cl of PAD_CLUSTERS) {
    let inside = 0;
    for (let i = 0; i < pts.length; i += 2) if (Math.hypot(pts[i] - cl.x, pts[i + 1] - cl.z) <= cl.r) inside++;
    const frac = inside / (pts.length / 2);
    if (frac > 0 && (!best || frac > best.frac)) best = { c: cl, frac };
  }
  if (best && best.frac >= 0.5) return best.c.base + 0.15;
  // ①-b 只有一部分落在台地内的小水面：同样抬到台地高程，但要求「悬空」可控
  //      （水面高于地面 0.5 m 以上的采样点 ≤25%），否则宁可不抬，避免出现悬空水片。
  if (best && small) {
    const y = best.c.base + 0.15;
    if (ts.filter((t) => t < y - 0.5).length / m <= 0.25) return y;
  }
  // ② 整片基本同高（极差 ≤2.0 m，与 process-terrain noMask 同口径）且明显高于河道水位：水面贴到最高地面之上 0.12 m，
  //    既不被埋也不会悬空（实测 elevated 小塘；lanternworld 湖 55.8% 被埋属此类）。
  if (tMax - tMin <= 2.0 && tMax > WATER_Y + 0.3) return tMax + 0.12;
  // ③ 其余水域：只有 ≥85% 采样点与中位数相差 ≤1 m 才抬到中位数 + 0.12 m；
  //    否则保持河道水位，避免把跨河岸的水面抬成悬空水片。
  if (med <= WATER_Y + 0.3) return WATER_Y;
  const near = ts.filter((t) => Math.abs(t - med) <= 1.0).length / m;
  return near >= 0.85 ? med + 0.12 : WATER_Y;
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
//  BUILDING RECORDS
// =====================================================================
const TYPE_PALETTE = [
  [[214, 205, 190], [204, 198, 188], [194, 198, 203], [224, 216, 200], [184, 176, 164], [212, 208, 196], [186, 174, 158]], // res
  [[216, 208, 192], [198, 203, 209], [188, 196, 205], [226, 216, 198], [202, 188, 168], [172, 180, 190]], // apt
  [[160, 178, 198], [138, 162, 188], [180, 194, 208], [120, 144, 172], [192, 176, 154], [150, 168, 180]], // com
  [[112, 144, 174], [94, 126, 156], [140, 166, 190], [84, 112, 138], [158, 182, 200], [100, 130, 150]], // off
  [[182, 182, 176], [162, 164, 162], [196, 190, 176], [152, 154, 152]], // ind
  [[216, 200, 168], [202, 178, 142], [224, 212, 188], [186, 158, 126], [224, 196, 120]], // pub
  [[226, 174, 106], [238, 158, 130], [150, 196, 206], [236, 210, 130]], // landmark
];
const hash01 = (n) => { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };
// 立面样式：[层高, 开间宽]，对应 res/apt/com/off/ind/pub/land
const STYLE_METRICS = [[3.0, 3.2], [3.1, 3.6], [4.4, 4.6], [3.9, 3.0], [5.5, 6.5], [4.4, 4.2], [4.6, 4.4]];

const buildings = [];
const bGrid = new Map();          // 90m grid: cell -> [indices]
const clusters = new Map();       // 320m grid: key -> {ids, mesh}
const dirtyClusters = new Set();
const CELL = 90, CLUSTER = 640;   // V3.8.1: 320→640m 减少 sparse cluster Mesh / draw calls
let minX = -8500, maxX = 7800, minZ = -11000, maxZ = 8200;

function prepareBuildings() {
  const seen = new Set();
  DATA.buildings.forEach((raw, i) => {
    const p = raw.p;
    let cx = 0, cz = 0, n = p.length / 2;
    let sx = 0, sz = 0;
    for (let k = 0; k < p.length; k += 2) { sx += p[k]; sz += p[k + 1]; }
    cx = sx / n; cz = sz / n;
    let area = 0;
    for (let k = 0; k < p.length; k += 2) { const j = (k + 2) % p.length; area += p[k] * p[j + 1] - p[j] * p[k + 1]; }
    area = Math.abs(area) / 2;
    let radius = 0;
    for (let k = 0; k < p.length; k += 2) { const d = Math.hypot(p[k] - cx, p[k + 1] - cz); if (d > radius) radius = d; }
    if (area < 16) return;
    const h = raw.h;
    const hpMax = Math.round(clamp(220 + Math.sqrt(area) * h * 1.15 + area * 0.12, 260, 5200));
    // color
    let col;
    const nm = raw.n || '';
    if (/恐龙|恐龍|方特|王国/.test(nm)) col = [118, 164, 208];
    else if (/盐业|历史博物|桓侯|会馆/.test(nm)) col = [186, 92, 66];
    else if (/彩灯|灯会/.test(nm)) col = [235, 180, 74];
    else if (/博物/.test(nm)) col = [150, 190, 214];
    else {
      const pal = TYPE_PALETTE[raw.t] || TYPE_PALETTE[0];
      col = pal[Math.floor(hash01(raw.r) * pal.length) % pal.length];
    }
    // slight brightness variation
    const v = 0.9 + hash01(raw.r * 3.7) * 0.2;
    const color = [Math.min(255, Math.round(col[0] * v)), Math.min(255, Math.round(col[1] * v)), Math.min(255, Math.round(col[2] * v))];
    const sm = STYLE_METRICS[raw.t] || STYLE_METRICS[0];
    // 定向包围盒（沿最长边）→ 用于屋顶女儿墙 / 坡屋顶 / 屋顶设备 / 高楼收分
    let ux = 1, uz = 0, bestLen = -1;
    for (let k = 0; k < p.length; k += 2) {
      const j = (k + 2) % p.length;
      const dx = p[j] - p[k], dz = p[j + 1] - p[k + 1];
      const L = dx * dx + dz * dz;
      if (L > bestLen) { bestLen = L; ux = dx; uz = dz; }
    }
    const el = Math.hypot(ux, uz) || 1; ux /= el; uz /= el;
    const vx = -uz, vz = ux;
    let uMin = 1e9, uMax = -1e9, vMin = 1e9, vMax = -1e9;
    for (let k = 0; k < p.length; k += 2) {
      const rx = p[k] - cx, rz = p[k + 1] - cz;
      const pu = rx * ux + rz * uz, pv = rx * vx + rz * vz;
      if (pu < uMin) uMin = pu; if (pu > uMax) uMax = pu; if (pv < vMin) vMin = pv; if (pv > vMax) vMax = pv;
    }
    const hx0 = (uMax - uMin) / 2, hz0 = (vMax - vMin) / 2;
    const uc = (uMax + uMin) / 2, vc = (vMax + vMin) / 2;
    const rectFrac = area / Math.max(1, 4 * hx0 * hz0);
    const b = {
      idx: buildings.length, pts: p, cx, cz, area, radius, h, hpMax, hp: hpMax, stage: 0, alive: true,
      t: raw.t, name: nm, rid: raw.r, color, xs: cx, zs: cz, baseY: raw.y,
      style: raw.t | 0, floorH: sm[0], bayW: sm[1], seed: 0.17 + hash01(raw.r * 2.31 + 1.7) * 97.0,
      ux, uz, rcx: cx + uc * ux + vc * vx, rcz: cz + uc * uz + vc * vz, hx0, hz0,
      isRect: rectFrac > 0.72 && hx0 > 2 && hz0 > 2,
    };
    buildings.push(b);
    // 90m grid (insert into all cells overlapped by bbox)
    const x0 = Math.floor((cx - radius) / CELL), x1 = Math.floor((cx + radius) / CELL);
    const z0 = Math.floor((cz - radius) / CELL), z1 = Math.floor((cz + radius) / CELL);
    for (let gx = x0; gx <= x1; gx++) for (let gz = z0; gz <= z1; gz++) {
      const k = gx * 100003 + gz;
      let arr = bGrid.get(k); if (!arr) { arr = []; bGrid.set(k, arr); }
      arr.push(b.idx);
    }
    // cluster by centroid
    const ck = `${Math.floor(cx / CLUSTER)},${Math.floor(cz / CLUSTER)}`;
    let cl = clusters.get(ck); if (!cl) { cl = { key: ck, ids: [], mesh: null }; clusters.set(ck, cl); }
    cl.ids.push(b.idx);
  });
}
function buildingsNear(x, z) {
  const gx = Math.floor(x / CELL), gz = Math.floor(z / CELL);
  const arr = bGrid.get(gx * 100003 + gz);
  return arr || null;
}
function pointInPoly(x, z, p) {
  let inside = false;
  for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) {
    const xi = p[i], zi = p[i + 1], xj = p[j], zj = p[j + 1];
    if (((zi > z) !== (zj > z)) && (x < (xj - xi) * (z - zi) / (zj - zi) + xi)) inside = !inside;
  }
  return inside;
}
function buildingAt(x, z) {
  const arr = buildingsNear(x, z);
  if (!arr) return null;
  for (let i = 0; i < arr.length; i++) {
    const b = buildings[arr[i]];
    if (b.alive && Math.abs(x - b.cx) < b.radius + 1 && Math.abs(z - b.cz) < b.radius + 1 && pointInPoly(x, z, b.pts)) return b;
  }
  return null;
}
const effH = (b) => (b.alive ? b.h * (1 - 0.24 * b.stage) : 0);

// =====================================================================
//  TEXTURES
// =====================================================================
function makeCanvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }

function makeFacadeTextures() {
  const W = 256, H = 256;
  const a = makeCanvas(W, H), ae = a.getContext('2d');
  const e = makeCanvas(W, H), ee = e.getContext('2d');
  // wall base (multiplied by vertex color)
  ae.fillStyle = '#f2f2f2'; ae.fillRect(0, 0, W, H);
  // subtle floor seams
  ae.fillStyle = 'rgba(0,0,0,.07)';
  for (let f = 0; f < 2; f++) ae.fillRect(0, f * 128, W, 5);
  ee.fillStyle = '#000'; ee.fillRect(0, 0, W, H);
  const lit = [1, 0, 1, 1, 0, 1];
  for (let f = 0; f < 2; f++) {
    for (let c = 0; c < 3; c++) {
      const x = c * 85 + 22, y = f * 128 + 36, w = 44, h = 68;
      // frame
      ae.fillStyle = '#c9ced4'; ae.fillRect(x - 3, y - 3, w + 6, h + 6);
      // glass
      const g = ae.createLinearGradient(x, y, x + w, y + h);
      g.addColorStop(0, '#2c3e52'); g.addColorStop(0.55, '#22303f'); g.addColorStop(1, '#41586e');
      ae.fillStyle = g; ae.fillRect(x, y, w, h);
      ae.fillStyle = 'rgba(190,220,245,.28)'; ae.beginPath(); ae.moveTo(x, y + h * 0.55); ae.lineTo(x + w, y + 6); ae.lineTo(x + w, y + 22); ae.lineTo(x, y + h * 0.78); ae.fill();
      ae.fillStyle = '#c9ced4'; ae.fillRect(x + w / 2 - 1.5, y, 3, h); ae.fillRect(x, y + h * 0.45 - 1.5, w, 3);
      // emissive
      const on = lit[(f * 3 + c) % lit.length];
      ee.fillStyle = on ? (c === 1 && f === 0 ? '#ffe9b0' : '#ffcf7d') : '#14110a';
      ee.fillRect(x, y, w, h);
      ee.fillStyle = 'rgba(0,0,0,.45)';
      ee.fillRect(x + w / 2 - 1.5, y, 3, h); ee.fillRect(x, y + h * 0.45 - 1.5, w, 3);
      if (on) { ee.fillStyle = 'rgba(0,0,0,.28)'; ee.fillRect(x, y + h * 0.62, w, h * 0.38); }
    }
  }
  const map = new THREE.CanvasTexture(a);
  map.wrapS = map.wrapT = THREE.RepeatWrapping; map.anisotropy = 4;
  const em = new THREE.CanvasTexture(e);
  em.wrapS = em.wrapT = THREE.RepeatWrapping;
  return [map, em];
}

function makeGroundTexture() {
  const c = makeCanvas(256, 256), x = c.getContext('2d');
  x.fillStyle = '#34413a'; x.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 900; i++) {
    const g = 34 + Math.random() * 46 | 0;
    x.fillStyle = `rgba(${g},${g + 14},${g + 5},${0.18 + Math.random() * 0.28})`;
    const s = 2 + Math.random() * 7;
    x.fillRect(Math.random() * 256, Math.random() * 256, s, s);
  }
  for (let i = 0; i < 40; i++) {
    x.strokeStyle = `rgba(20,28,24,${0.12 + Math.random() * 0.12})`; x.lineWidth = 1;
    x.beginPath(); x.moveTo(Math.random() * 256, Math.random() * 256); x.lineTo(Math.random() * 256, Math.random() * 256); x.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(520, 520); t.anisotropy = 4;
  return t;
}

// ---------------------------------------------------------------------
//  程序化建筑立面：用 onBeforeCompile 注入 MeshLambertMaterial，
//  保留引擎自带的光照 / 阴影 / 雾，同时按每栋楼的 seed/style 画出
//  商铺橱窗、雨棚、招牌、楼层分隔带、窗格、窗帘，以及夜间随机亮灯。
//  （思路参考《守护软件园》render/windows-and-materials.js 的逐窗随机灯光）
// ---------------------------------------------------------------------
const FACADE_GLSL_HEAD = `
float bHash(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
`;
const FACADE_GLSL_BODY = `
vec3 winGlow = vec3(0.0);
{
  float u = vFUv.x, v = vFUv.y;
  float seed = vFB.x;
  float style = floor(vFB.y + 0.5);
  float fH = max(vFB.z, 2.4);
  float bW = max(vFB.w, 2.4);
  float groundH = 4.6;
  float topH = max(vFTop, 6.0);
  vec3 wall = diffuseColor.rgb;
  // 墙面风化：大尺度色斑、竖向雨痕与近檐口压暗
  float wn = bHash(vec2(floor(u * 0.24 + seed), floor(v * 0.12)));
  float stk = bHash(vec2(floor(u * 0.42 + seed * 1.7), 5.1));
  wall *= 0.95 + 0.07 * wn;
  wall *= 1.0 - 0.09 * stk * smoothstep(topH * 0.5, topH, v);
  wall *= 1.0 - 0.08 * smoothstep(topH - 5.0, topH, v);
  bool office = style > 2.5 && style < 3.5;
  bool industrial = style > 3.5 && style < 4.5;
  if (v < groundH) {
    // ---------------- 底层商铺 ----------------
    float bay = 4.4;
    float ci = floor(u / bay), fx = fract(u / bay);
    float r1 = bHash(vec2(ci * 1.31 + seed * 3.7, seed * 1.9 + style));
    float r2 = bHash(vec2(ci * 2.7 + seed, 17.3));
    if (fx < 0.07 || fx > 0.93 || v > 4.26 || industrial) {
      diffuseColor.rgb = wall * 0.86;
    } else if (v > 3.42 && v < 3.9) {
      // 雨棚
      vec3 awn = r1 > 0.66 ? vec3(0.70, 0.19, 0.15) : (r1 > 0.33 ? vec3(0.13, 0.40, 0.60) : vec3(0.88, 0.66, 0.20));
      float stripe = 0.86 + 0.14 * step(0.5, fract(u * 0.55));
      diffuseColor.rgb = awn * stripe;
    } else if (v > 3.98 && v < 4.24) {
      // 招牌（夜间发光）
      vec3 sc = r1 > 0.7 ? vec3(1.0, 0.52, 0.18) : (r1 > 0.4 ? vec3(0.2, 0.78, 0.92) : (r1 > 0.2 ? vec3(0.98, 0.82, 0.32) : vec3(0.95, 0.3, 0.42)));
      diffuseColor.rgb = mix(vec3(0.13, 0.14, 0.16), sc, 0.55);
      if (r1 > 0.2) {
        float seg = step(0.35, fract(u * 0.9 + r2)) * step(0.18, fx) * step(fx, 0.82);
        winGlow += sc * seg * 0.95;
      }
    } else {
      // 橱窗玻璃
      float gy = clamp((v - 0.35) / 3.05, 0.0, 1.0);
      vec3 glass = mix(vec3(0.055, 0.075, 0.10), vec3(0.15, 0.21, 0.28), gy);
      glass += vec3(0.10, 0.13, 0.17) * smoothstep(0.3, 0.0, abs(fx - 0.3 - r2 * 0.3)) * 0.5;
      float mull = smoothstep(0.035, 0.0, abs(fx - 0.5));
      diffuseColor.rgb = mix(glass, vec3(0.12, 0.13, 0.15), mull);
      float litShop = step(0.42, r1);
      float shelves = 0.72 + 0.28 * step(0.5, fract(v * 1.6 + r1 * 7.0));
      vec3 shopCol = r2 > 0.72 ? vec3(0.62, 0.88, 1.0) : (r2 > 0.38 ? vec3(1.0, 0.84, 0.56) : vec3(1.0, 0.62, 0.34));
      winGlow += shopCol * litShop * shelves * (0.55 + 0.45 * r2) * smoothstep(0.42, 0.62, v) * (1.0 - smoothstep(3.18, 3.42, v));
    }
  } else {
    // ---------------- 标准层 ----------------
    float yv = v - groundH;
    float row = floor(yv / fH);
    float ry = fract(yv / fH);
    wall *= 1.0 - 0.14 * (1.0 - smoothstep(0.0, 0.075, ry));
    if (style > 5.5) { wall *= 1.0 - 0.10 * (1.0 - smoothstep(0.0, 0.08, fract(v / 1.15))); }
    float gx0 = 0.2, gx1 = 0.8, gy0 = 0.26, gy1 = 0.80;
    if (style < 0.5) { gx0 = 0.26; gx1 = 0.74; gy0 = 0.30; gy1 = 0.78; }
    else if (style < 1.5) { gx0 = 0.24; gx1 = 0.76; gy0 = 0.24; gy1 = 0.78; }
    else if (office) { gx0 = 0.06; gx1 = 0.94; gy0 = 0.12; gy1 = 0.88; }
    else if (industrial) { gx0 = 0.32; gx1 = 0.68; gy0 = 0.44; gy1 = 0.76; }
    float fx = fract(u / bW);
    vec2 cell = vec2(floor(u / bW + 0.0001), row + seed);
    float rnd = bHash(cell * 1.13 + 0.71);
    float rnd2 = bHash(cell * 2.31 + 3.1);
    if (industrial) { wall *= 0.88 + 0.12 * sin(u * 2.8); }
    if (fx > gx0 && fx < gx1 && ry > gy0 && ry < gy1) {
      float fy = (ry - gy0) / (gy1 - gy0);
      float fxn = (fx - gx0) / (gx1 - gx0);
      vec3 gcol = mix(vec3(0.05, 0.07, 0.10), vec3(0.12, 0.18, 0.26), fy);
      gcol = mix(gcol, vec3(0.24, 0.33, 0.44), 0.42 * smoothstep(0.45, 0.95, fy) * (0.5 + 0.5 * rnd));
      gcol += vec3(0.12, 0.15, 0.2) * smoothstep(0.28, 0.0, abs(fxn - 0.32)) * 0.4;
      float curtain = step(0.52, rnd2) * (1.0 - smoothstep(0.3, 0.62, fy + (rnd2 - 0.5) * 0.3));
      vec3 curtainCol = mix(vec3(0.80, 0.74, 0.64), vec3(0.62, 0.68, 0.76), step(0.72, rnd));
      vec3 glassOut = mix(gcol, curtainCol * 0.62, curtain * 0.8);
      float mull = smoothstep(0.028, 0.0, abs(fx - 0.5));
      glassOut = mix(glassOut, vec3(0.17, 0.18, 0.2), mull * 0.85);
      if (style < 1.5) {
        // 阳台栏板：窗下 24% 高度做浅色栏板 + 顶部扶手线（住宅/公寓）
        float bTop = gy0 + (gy1 - gy0) * 0.24;
        float inBal = step(ry, bTop) * step(gx0 - 0.02, fx) * step(fx, gx1 + 0.02);
        vec3 panel = vec3(0.74, 0.755, 0.765) * (0.84 + 0.10 * step(0.5, fract(fx * 24.0 + rnd)));
        float hand = smoothstep(0.018, 0.005, abs(ry - bTop));
        glassOut = mix(glassOut, panel, inBal * 0.92);
        glassOut = mix(glassOut, vec3(0.22, 0.24, 0.26), hand * 0.75);
      }
      diffuseColor.rgb = glassOut;
      float litP = office ? 0.34 : (style < 1.5 ? 0.42 : (industrial ? 0.2 : 0.36));
      if (rnd < litP) {
        float tone = bHash(cell * 0.77 + 5.7);
        vec3 lc = tone > 0.64 ? vec3(1.0, 0.82, 0.55) : (tone > 0.32 ? vec3(1.0, 0.68, 0.34) : vec3(0.70, 0.85, 1.0));
        float blind = mix(0.55, 1.0, 1.0 - smoothstep(0.45, 0.95, fy));
        float power = 0.6 + 0.6 * rnd2;
        float fyGlow = style < 1.5 ? smoothstep(0.26, 0.36, fy) : smoothstep(0.0, 0.08, fy);
        winGlow += lc * power * blind * fyGlow * (1.0 - smoothstep(0.92, 1.0, fy));
      } else if (rnd2 > 0.88) {
        winGlow += vec3(0.22, 0.32, 0.58) * 0.28;
      }
    } else {
      diffuseColor.rgb = wall;
      float sill = smoothstep(gy0 - 0.045, gy0 - 0.015, ry) * (1.0 - smoothstep(gy0 - 0.005, gy0 + 0.01, ry)) * step(gx0 - 0.03, fx) * step(fx, gx1 + 0.03);
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.80, 0.80, 0.77), sill * 0.5);
      // 窗侧空调外机（随机 44% 窗位）+ 下方滴水污痕
      if (!industrial && style < 5.5 && rnd2 > 0.56) {
        float acX0 = gx1 + 0.03, acX1 = gx1 + 0.105;
        if (fx > acX0 && fx < acX1 && ry > gy0 + 0.03 && ry < gy0 + 0.17) {
          float grille = 0.82 + 0.18 * step(0.5, fract(ry * 110.0));
          diffuseColor.rgb = vec3(0.70, 0.72, 0.74) * grille;
        } else if (fx > acX0 + 0.012 && fx < acX1 - 0.028 && ry > gy0 - 0.16 && ry < gy0 + 0.02) {
          diffuseColor.rgb *= 0.78;
        }
      }
    }
  }
  // 檐口线
  if (v > topH - 1.05 && v < topH - 0.3 && style < 5.5) {
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.84, 0.83, 0.80), 0.5) * 0.9;
  }
}
`;
function makeFacadeMaterial() {
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide, emissive: 0x000000 });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uNight = { value: facadeNight };
    shader.vertexShader = 'attribute vec2 aUv;\nattribute vec4 aB;\nattribute float aTop;\nvarying vec2 vFUv;\nvarying vec4 vFB;\nvarying float vFTop;\n' + shader.vertexShader;
    shader.vertexShader = shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n  vFUv = aUv; vFB = aB; vFTop = aTop;');
    shader.fragmentShader = 'uniform float uNight;\nvarying vec2 vFUv;\nvarying vec4 vFB;\nvarying float vFTop;\n' + FACADE_GLSL_HEAD + shader.fragmentShader;
    shader.fragmentShader = shader.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\n' + FACADE_GLSL_BODY);
    shader.fragmentShader = shader.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n  totalEmissiveRadiance += winGlow * uNight * 1.55;');
    mat.userData.shader = shader;
  };
  return mat;
}

function makeSignTexture(text, sub, bg, fg) {
  const W = 1024, H = 256;
  const c = makeCanvas(W, H), x = c.getContext('2d');
  x.fillStyle = bg || 'rgba(14,26,40,.92)';
  const r = 40;
  x.beginPath();
  x.moveTo(r, 0); x.lineTo(W - r, 0); x.quadraticCurveTo(W, 0, W, r); x.lineTo(W, H - r); x.quadraticCurveTo(W, H, W - r, H);
  x.lineTo(r, H); x.quadraticCurveTo(0, H, 0, H - r); x.lineTo(0, r); x.quadraticCurveTo(0, 0, r, 0); x.fill();
  x.strokeStyle = fg || '#ffbc34'; x.lineWidth = 8; x.stroke();
  x.fillStyle = '#ffffff'; x.textAlign = 'center'; x.textBaseline = 'middle';
  x.font = '900 108px "Microsoft YaHei UI","PingFang SC",sans-serif';
  x.shadowColor = fg || '#ffbc34'; x.shadowBlur = 22;
  x.fillText(text, W / 2, sub ? 106 : H / 2 + 4);
  x.shadowBlur = 0;
  if (sub) { x.fillStyle = fg || '#ffbc34'; x.font = '700 40px "Microsoft YaHei UI",sans-serif'; x.fillText(sub, W / 2, 196); }
  const t = new THREE.CanvasTexture(c);
  return t;
}
function makeSign(text, sub, w, h, bg, fg) {
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: makeSignTexture(text, sub, bg, fg), transparent: true, depthWrite: false }));
  sp.scale.set(w, h, 1);
  return sp;
}

// =====================================================================
//  WORLD GEOMETRY HELPERS
// =====================================================================
function pushQuad(pos, nor, col, uv, idx, ax, ay, az, bx, by, bz, cx, cy, cz, dx, dy, dz, nx, ny, nz, r, g, b, u0, v0, u1, v1) {
  const base = pos.length / 3;
  pos.push(ax, ay, az, bx, by, bz, cx, cy, cz, dx, dy, dz);
  nor.push(nx, ny, nz, nx, ny, nz, nx, ny, nz, nx, ny, nz);
  col.push(r, g, b, r, g, b, r, g, b, r, g, b);
  if (uv) uv.push(u0, v0, u1, v0, u1, v1, u0, v1);
  idx.push(base, base + 2, base + 1, base, base + 3, base + 2);
}

function simplifyPolyline(p, tol) {
  // V3.8.1: 去掉近似共线节点（容差 tol 米），减少路面/人行道三角面
  const n = p.length / 2; if (n < 4) return p;
  const out = [p[0], p[1]]; let lx = p[0], lz = p[1];
  for (let i = 1; i < n - 1; i++) {
    const cx = p[i * 2], cz = p[i * 2 + 1], nx = p[i * 2 + 2], nz = p[i * 2 + 3];
    const dx = nx - lx, dz = nz - lz; const L = Math.hypot(dx, dz) || 1;
    const dist = Math.abs((cx - lx) * dz - (cz - lz) * dx) / L;
    if (dist < tol) continue;
    out.push(cx, cz); lx = cx; lz = cz;
  }
  out.push(p[p.length - 2], p[p.length - 1]); return out;
}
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

// V3.8.2 S1：贴地 ribbon 边线在地形格线与格内对角线（b–c）处切开，使每个子四边形落在单个地形三角形内，
// 避免"只在折线顶点采样"造成的坡地穿插（道路一段浮空、一段埋入）。
// V3.8.2 S2：凸多边形裁剪工具（Sutherland–Hodgman）。ribbon 与绿地/林地/公园共用，
// 用来把几何按「地形格矩形 + 格内对角线（b–c）」切开，使每块都落在单个地形三角形内 → 与地形严格共形。
function clipAxis(poly, axis, val, keepGreater) {
  const out = [];
  for (let i = 0; i < poly.length; i++) {
    const A = poly[i], B = poly[(i + 1) % poly.length];
    const fa = (A[axis] - val) * (keepGreater ? 1 : -1), fb = (B[axis] - val) * (keepGreater ? 1 : -1);
    if (fa >= 0) out.push(A);
    if ((fa < 0 && fb > 0) || (fa > 0 && fb < 0)) { const t = fa / (fa - fb); out.push([A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t]); }
  }
  return out;
}
function clipDiag(poly, sign) {   // 归一化格坐标下保留 sign*(u+v-1) <= 0 的一侧（-1 = 对角线左下，+1 = 右上）
  const out = [];
  for (let i = 0; i < poly.length; i++) {
    const A = poly[i], B = poly[(i + 1) % poly.length];
    const fa = (A[0] + A[1] - 1) * sign, fb = (B[0] + B[1] - 1) * sign;
    if (fa <= 0) out.push(A);
    if ((fa < 0 && fb > 0) || (fa > 0 && fb < 0)) { const t = fa / (fa - fb); out.push([A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t]); }
  }
  return out;
}
// 贴地 ribbon 共形开关：默认开；?conform=0 关闭（调试 / 三角面归因用）
const CONFORM_ON = new URLSearchParams(location.search).get('conform') !== '0';

function buildRibbonGeometry(items, yBase, useUv, drape) {
  // items: [{p:[x,z,...], w, col:[r,g,b], y?}]；drape=true 时逐顶点贴合地形高度
  const pos = [], nor = [], col = [], uv = [], idx = [];
  for (const it of items) {
    const p = simplifyPolyline(it.p, 0.12), w = it.w, y = it.y !== undefined ? it.y : yBase;
    const c = it.col;
    let acc = 0;
    for (let i = 0; i < p.length - 2; i += 2) {
      const x1 = p[i], z1 = p[i + 1], x2 = p[i + 2], z2 = p[i + 3];
      let dx = x2 - x1, dz = z2 - z1;
      const len = Math.hypot(dx, dz);
      if (len < 0.01) continue;
      dx /= len; dz /= len;
      const hw = w / 2;
      const nx = -dz, nz = dx; // right normal
      const Ax = x1 + nx * hw, Az = z1 + nz * hw, Bx = x1 - nx * hw, Bz = z1 - nz * hw;
      const Cx = x2 - nx * hw, Cz = z2 - nz * hw, Ex = x2 + nx * hw, Ez = z2 + nz * hw;
      // V3.8.2 S2：贴地 ribbon 按地形格矩形 + 格内对角线裁剪，逐块取地形三角面精确高程（严格共形）
      if (drape && TERR && CONFORM_ON) {
        const quad = [[Ax, Az], [Bx, Bz], [Cx, Cz], [Ex, Ez]];
        const minX = Math.min(Ax, Bx, Cx, Ex), maxX = Math.max(Ax, Bx, Cx, Ex), minZ = Math.min(Az, Bz, Cz, Ez), maxZ = Math.max(Az, Bz, Cz, Ez);
        const ci0 = Math.max(0, Math.floor((minX - TERR.x0) / TERR.dx)), ci1 = Math.min(TERR.nx - 2, Math.floor((maxX - TERR.x0) / TERR.dx));
        const cj0 = Math.max(0, Math.floor((minZ - TERR.z0) / TERR.dz)), cj1 = Math.min(TERR.nz - 2, Math.floor((maxZ - TERR.z0) / TERR.dz));
        const cr = c[0] / 255, cg = c[1] / 255, cb = c[2] / 255;
        for (let cj = cj0; cj <= cj1; cj++) for (let ci = ci0; ci <= ci1; ci++) {
          const X0 = TERR.x0 + ci * TERR.dx, Z0 = TERR.z0 + cj * TERR.dz;
          let piece = clipAxis(quad, 0, X0, true); if (piece.length < 3) continue;
          piece = clipAxis(piece, 0, X0 + TERR.dx, false); if (piece.length < 3) continue;
          piece = clipAxis(piece, 1, Z0, true); if (piece.length < 3) continue;
          piece = clipAxis(piece, 1, Z0 + TERR.dz, false); if (piece.length < 3) continue;
          const norm = piece.map(([x, z]) => [(x - X0) / TERR.dx, (z - Z0) / TERR.dz]);
          for (const side of [-1, 1]) {
            const pts = clipDiag(norm, side);
            if (pts.length < 3) continue;
            let area = 0;
            for (let q = 1; q + 1 < pts.length; q++) area += Math.abs((pts[q][0] - pts[0][0]) * (pts[q + 1][1] - pts[0][1]) - (pts[q][1] - pts[0][1]) * (pts[q + 1][0] - pts[0][0])) / 2;
            if (area < 1e-7) continue;
            const b0 = pos.length / 3;
            for (const [u, v] of pts) {
              const x = X0 + u * TERR.dx, z = Z0 + v * TERR.dz;
              const t = ((x - x1) * dx + (z - z1) * dz) / len;                       // 沿路方向 0..1
              const wv = ((x - x1) * nx + (z - z1) * nz) / hw;                       // 横向 -1..1（+n 侧为 +1）
              pos.push(x, terrSample(x, z) + y, z); nor.push(0, 1, 0); col.push(cr, cg, cb);
              if (useUv) uv.push((acc + len * t) / 8, 0.5 - wv * 0.5);
            }
            for (let q = 1; q + 1 < pts.length; q++) {
              const a = b0, b2 = b0 + q, c2 = b0 + q + 1;
              const ny = (pos[b2 * 3 + 2] - pos[a * 3 + 2]) * (pos[c2 * 3] - pos[a * 3]) - (pos[b2 * 3] - pos[a * 3]) * (pos[c2 * 3 + 2] - pos[a * 3 + 2]);
              if (ny >= 0) idx.push(a, b2, c2); else idx.push(a, c2, b2);
            }
          }
        }
      } else {
        const ay = drape ? terrSample(Ax, Az) + y : y, by = drape ? terrSample(Bx, Bz) + y : y;
        const cy = drape ? terrSample(Cx, Cz) + y : y, ey = drape ? terrSample(Ex, Ez) + y : y;
        if (useUv) {
          const base = pos.length / 3;
          pos.push(Ax, ay, Az, Bx, by, Bz, Cx, cy, Cz, Ex, ey, Ez);
          nor.push(0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0);
          col.push(c[0] / 255, c[1] / 255, c[2] / 255, c[0] / 255, c[1] / 255, c[2] / 255, c[0] / 255, c[1] / 255, c[2] / 255, c[0] / 255, c[1] / 255, c[2] / 255);
          uv.push(acc / 8, 0, acc / 8, 1, (acc + len) / 8, 1, (acc + len) / 8, 0);
          idx.push(base, base + 2, base + 1, base, base + 3, base + 2);
        } else {
          pushQuad(pos, nor, col, uv, idx, Ax, ay, Az, Bx, by, Bz, Cx, cy, Cz, Ex, ey, Ez, 0, 1, 0, c[0] / 255, c[1] / 255, c[2] / 255, acc / 8, 0, (acc + len) / 8, 1);
        }
      }
      acc += len;
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  if (uv.length) g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}

function polygonGeometry(flat, y, r, g, b, opacity) {
  const contour = [];
  for (let i = 0; i < flat.length; i += 2) contour.push(new THREE.Vector2(flat[i], flat[i + 1]));
  let faces;
  try { faces = THREE.ShapeUtils.triangulateShape(contour, []); } catch (e) { faces = []; }
  const pos = [], nor = [], col = [], idx = [];
  if (faces && faces.length) {
    for (let i = 0; i < flat.length; i += 2) {
      pos.push(flat[i], y, flat[i + 1]); nor.push(0, 1, 0); col.push(r, g, b);
    }
    for (const f of faces) {
      // decide winding: ensure upward facing
      const a = f[0], bb = f[1], c = f[2];
      const ax = flat[a * 2], az = flat[a * 2 + 1], bx = flat[bb * 2], bz = flat[bb * 2 + 1], cx = flat[c * 2], cz = flat[c * 2 + 1];
      const cross = (bx - ax) * (cz - az) - (bz - az) * (cx - ax);
      if (cross > 0) idx.push(a, bb, c); else idx.push(a, c, bb);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.setIndex(idx);
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide, transparent: opacity !== undefined && opacity < 1, opacity: opacity !== undefined ? opacity : 1 });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  return mesh;
}

// V3.8.2 S2：多边形按地形格裁剪 → 与地形三角网严格共形贴地（绿地/林地/公园）。
// 原实现是「递归细分 + 顶点采样」，三角形仍会横跨地形格与格内对角线 → 坡地互相吞没（实测穿插面积 56%~59%）。
// 新实现：先把多边形三角化，再把每个三角形按地形格矩形裁剪、再按格内对角线（b–c）裁成两块，
// 每块都落在单个地形三角形内，顶点取该三角面上的精确高程 → 与地形严格平行，且三角面数反而更少。
function buildConformalPolygons(list, y, colorFn, material) {
  const pos = [], nor = [], col = [], idx = [];
  const clipAxis = (poly, axis, val, keepGreater) => {
    const out = [];
    for (let i = 0; i < poly.length; i++) {
      const A = poly[i], B = poly[(i + 1) % poly.length];
      const fa = (A[axis] - val) * (keepGreater ? 1 : -1), fb = (B[axis] - val) * (keepGreater ? 1 : -1);
      if (fa >= 0) out.push(A);
      if ((fa < 0 && fb > 0) || (fa > 0 && fb < 0)) { const t = fa / (fa - fb); out.push([A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t]); }
    }
    return out;
  };
  const clipDiag = (poly, sign) => {   // 保留 sign*(u+v-1) <= 0
    const out = [];
    for (let i = 0; i < poly.length; i++) {
      const A = poly[i], B = poly[(i + 1) % poly.length];
      const fa = (A[0] + A[1] - 1) * sign, fb = (B[0] + B[1] - 1) * sign;
      if (fa <= 0) out.push(A);
      if ((fa < 0 && fb > 0) || (fa > 0 && fb < 0)) { const t = fa / (fa - fb); out.push([A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t]); }
    }
    return out;
  };
  const tri = (a, b, c) => {
    const ny = (pos[b * 3 + 2] - pos[a * 3 + 2]) * (pos[c * 3] - pos[a * 3]) - (pos[b * 3] - pos[a * 3]) * (pos[c * 3 + 2] - pos[a * 3 + 2]);
    if (ny >= 0) idx.push(a, b, c); else idx.push(a, c, b);
  };
  const emit = (pts, X0, Z0, cr, cg, cb) => {
    if (pts.length < 3) return;
    let area = 0;
    for (let i = 1; i + 1 < pts.length; i++) area += Math.abs((pts[i][0] - pts[0][0]) * (pts[i + 1][1] - pts[0][1]) - (pts[i][1] - pts[0][1]) * (pts[i + 1][0] - pts[0][0])) / 2;
    if (area < 1e-4) return;
    const b0 = pos.length / 3;
    for (const [u, v] of pts) {
      const x = X0 + u * TERR.dx, z = Z0 + v * TERR.dz;
      pos.push(x, drapeCut(x, z, y), z); nor.push(0, 1, 0); col.push(cr, cg, cb);
    }
    for (let q = 1; q + 1 < pts.length; q++) tri(b0, b0 + q, b0 + q + 1);
  };
  for (const poly of list) {
    const flat = poly.p;
    if (!flat || flat.length < 6) continue;
    const contour = [];
    for (let i = 0; i < flat.length; i += 2) contour.push(new THREE.Vector2(flat[i], flat[i + 1]));
    let faces = null;
    try { faces = THREE.ShapeUtils.triangulateShape(contour, []); } catch (e) { faces = null; }
    if (!faces || !faces.length) continue;
    const c = colorFn(poly), cr = c[0] / 255, cg = c[1] / 255, cb = c[2] / 255;
    for (const f of faces) {
      const A = [flat[f[0] * 2], flat[f[0] * 2 + 1]], B = [flat[f[1] * 2], flat[f[1] * 2 + 1]], C = [flat[f[2] * 2], flat[f[2] * 2 + 1]];
      const minX = Math.min(A[0], B[0], C[0]), maxX = Math.max(A[0], B[0], C[0]), minZ = Math.min(A[1], B[1], C[1]), maxZ = Math.max(A[1], B[1], C[1]);
      const i0 = Math.max(0, Math.floor((minX - TERR.x0) / TERR.dx)), i1 = Math.min(TERR.nx - 2, Math.floor((maxX - TERR.x0) / TERR.dx));
      const j0 = Math.max(0, Math.floor((minZ - TERR.z0) / TERR.dz)), j1 = Math.min(TERR.nz - 2, Math.floor((maxZ - TERR.z0) / TERR.dz));
      for (let cj = j0; cj <= j1; cj++) for (let ci = i0; ci <= i1; ci++) {
        const X0 = TERR.x0 + ci * TERR.dx, Z0 = TERR.z0 + cj * TERR.dz, X1 = X0 + TERR.dx, Z1 = Z0 + TERR.dz;
        let piece = clipAxis([A, B, C], 0, X0, true); if (piece.length < 3) continue;
        piece = clipAxis(piece, 0, X1, false); if (piece.length < 3) continue;
        piece = clipAxis(piece, 1, Z0, true); if (piece.length < 3) continue;
        piece = clipAxis(piece, 1, Z1, false); if (piece.length < 3) continue;
        const norm = piece.map(([x, z]) => [(x - X0) / TERR.dx, (z - Z0) / TERR.dz]);
        emit(clipDiag(norm, -1), X0, Z0, cr, cg, cb);
        emit(clipDiag(norm, 1), X0, Z0, cr, cg, cb);
      }
    }
  }
  if (!pos.length) return null;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.setIndex(idx);
  const mesh = new THREE.Mesh(geo, material || new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }));
  mesh.frustumCulled = false;
  return mesh;
}

function buildPolygons(list, y, colorFn, opacity, material, drape) {
  // V3.8.2 S1：细分改由「高差」驱动（DRAPE_TOL），边长阈值恢复按画质分档。
  // V3.8.1 曾把 mid/low 放宽到 85/120 且无高差判定 → 坡地穿插；现保留分档但加高差门控，坡地照样细分。
  const DRAPE_MIN = QUALITY === 'high' ? 55 : (QUALITY === 'mid' ? 85 : 120);
  const DRAPE_TOL = 0.12;  // V3.8.2 S1：三角形内高差 ≤ 12 cm（角点+重心采样）视为平地，不再细分（省三角面）
  const DRAPE_MAX = 140;   // 兜底：边长 > 140 m 仍强制细分，避免超大三角形
  // merge all polygons into one geometry to keep draw calls low
  const pos = [], nor = [], col = [], idx = [];
  for (const poly of list) {
    const flat = poly.p;
    const contour = [];
    for (let i = 0; i < flat.length; i += 2) contour.push(new THREE.Vector2(flat[i], flat[i + 1]));
    let faces;
    try { faces = THREE.ShapeUtils.triangulateShape(contour, []); } catch (e) { faces = null; }
    const c = colorFn(poly);
    const yy = typeof y === 'function' ? y(poly) : y;   // V3.8.2 S2：允许逐多边形高程（水域随台地抬升）
    const base = pos.length / 3;
    for (let i = 0; i < flat.length; i += 2) { if (!drape) { pos.push(flat[i], yy, flat[i + 1]); nor.push(0, 1, 0); col.push(c[0] / 255, c[1] / 255, c[2] / 255); } }
    if (faces && faces.length) {
      if (drape) {
        // 贴地细分：对边长 > 55 m 的三角形递归细分（最多 5 层），让大片林地在山坡上贴合地形而不被山体“吞掉”
        const cr = c[0] / 255, cg = c[1] / 255, cb = c[2] / 255;
        const emit = (ax, az, bx, bz, cx, cz) => {
          const b0 = pos.length / 3;
          pos.push(ax, drapeCut(ax, az, y), az, bx, drapeCut(bx, bz, y), bz, cx, drapeCut(cx, cz, y), cz);
          nor.push(0, 1, 0, 0, 1, 0, 0, 1, 0);
          col.push(cr, cg, cb, cr, cg, cb, cr, cg, cb);
          idx.push(b0, b0 + 1, b0 + 2);
        };
        const sub = (ax, az, bx, bz, cx, cz, depth) => {
          const mx = Math.max(Math.hypot(ax - bx, az - bz), Math.hypot(bx - cx, bz - cz), Math.hypot(cx - ax, cz - az));
          if (depth >= 5 || mx <= DRAPE_MIN) { emit(ax, az, bx, bz, cx, cz); return; }
          if (mx <= DRAPE_MAX) {
            const ha = drapeCut(ax, az, 0), hb = drapeCut(bx, bz, 0), hc = drapeCut(cx, cz, 0), hm = drapeCut((ax + bx + cx) / 3, (az + bz + cz) / 3, 0);
            if (Math.max(ha, hb, hc, hm) - Math.min(ha, hb, hc, hm) <= DRAPE_TOL) { emit(ax, az, bx, bz, cx, cz); return; }
          }
          const abx = (ax + bx) / 2, abz = (az + bz) / 2, bcx = (bx + cx) / 2, bcz = (bz + cz) / 2, cax = (cx + ax) / 2, caz = (cz + az) / 2;
          sub(ax, az, abx, abz, cax, caz, depth + 1);
          sub(abx, abz, bx, bz, bcx, bcz, depth + 1);
          sub(cax, caz, bcx, bcz, cx, cz, depth + 1);
          sub(abx, abz, bcx, bcz, cax, caz, depth + 1);
        };
        for (const f of faces) {
          const a = f[0], b = f[1], d = f[2];
          sub(flat[a * 2], flat[a * 2 + 1], flat[b * 2], flat[b * 2 + 1], flat[d * 2], flat[d * 2 + 1], 0);
        }
      } else {
        for (const f of faces) {
          const a = f[0], b = f[1], d = f[2];
          const ax = flat[a * 2], az = flat[a * 2 + 1], bx = flat[b * 2], bz = flat[b * 2 + 1], cx = flat[d * 2], cz = flat[d * 2 + 1];
          const cross = (bx - ax) * (cz - az) - (bz - az) * (cx - ax);
          if (cross > 0) idx.push(base + a, base + b, base + d); else idx.push(base + a, base + d, base + b);
        }
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.setIndex(idx);
  const mat = material || new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide, transparent: opacity !== undefined, opacity: opacity !== undefined ? opacity : 1, depthWrite: opacity === undefined });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  return mesh;
}

// 道路贴图：x 沿路长（8 米一循环），y 横跨路面（0..1）
function makeRoadTexture(cls) {
  const W = 256, H = 128;
  const c = makeCanvas(W, H), x = c.getContext('2d');
  if (cls === 3) {
    // 人行道 / 步道：灰色地砖
    x.fillStyle = '#8c8a82'; x.fillRect(0, 0, W, H);
    x.strokeStyle = 'rgba(54,52,46,.42)'; x.lineWidth = 2;
    for (let i = 0; i <= 4; i++) { x.beginPath(); x.moveTo(i * 64, 0); x.lineTo(i * 64, H); x.stroke(); }
    for (let j = 0; j <= 2; j++) { x.beginPath(); x.moveTo(0, j * 64); x.lineTo(W, j * 64); x.stroke(); }
    for (let i = 0; i < 700; i++) { const g = 104 + Math.random() * 46 | 0; x.fillStyle = `rgba(${g},${g - 4},${g - 12},${0.10 + Math.random() * 0.18})`; x.fillRect(Math.random() * W, Math.random() * H, 3 + Math.random() * 8, 2 + Math.random() * 5); }
    const t = new THREE.CanvasTexture(c);
    t.wrapS = THREE.RepeatWrapping; t.wrapT = THREE.ClampToEdgeWrapping; t.anisotropy = 8;
    return t;
  }
  // 沥青底
  x.fillStyle = cls === 0 ? '#33383f' : cls === 1 ? '#3a3f46' : '#43484e';
  x.fillRect(0, 0, W, H);
  for (let i = 0; i < 1600; i++) {
    const g = 40 + Math.random() * 46 | 0;
    x.fillStyle = `rgba(${g},${g + 3},${g + 8},${0.10 + Math.random() * 0.2})`;
    x.fillRect(Math.random() * W, Math.random() * H, 1 + Math.random() * 2.5, 1 + Math.random() * 2.5);
  }
  // 轻微大块色差（修补痕迹）
  for (let i = 0; i < 6; i++) {
    x.fillStyle = `rgba(${Math.random() < 0.5 ? '16,18,22' : '84,88,94'},${0.06 + Math.random() * 0.06})`;
    x.fillRect(Math.random() * W, Math.random() * H, 30 + Math.random() * 70, 18 + Math.random() * 40);
  }
  if (cls <= 1) {
    x.fillStyle = 'rgba(14,16,20,.18)';
    x.fillRect(0, H * 0.24, W, H * 0.1); x.fillRect(0, H * 0.66, W, H * 0.1);
    x.fillStyle = 'rgba(14,16,20,.10)';
    x.fillRect(0, H * 0.44, W, H * 0.12);
  }
  const line = (yv, h, col) => { x.fillStyle = col; x.fillRect(0, Math.round(yv * H - h / 2), W, h); };
  if (cls === 0) {
    line(0.05, 3, 'rgba(214,220,226,.62)'); line(0.95, 3, 'rgba(214,220,226,.62)');
    line(0.487, 2, 'rgba(228,176,52,.88)'); line(0.513, 2, 'rgba(228,176,52,.88)');
    x.fillStyle = 'rgba(214,220,226,.62)';
    x.fillRect(12, Math.round(0.25 * H - 1.5), 118, 3); x.fillRect(12, Math.round(0.75 * H - 1.5), 118, 3);
  } else if (cls === 1) {
    line(0.05, 3, 'rgba(210,216,222,.55)'); line(0.95, 3, 'rgba(210,216,222,.55)');
    x.fillStyle = 'rgba(214,220,226,.60)';
    x.fillRect(12, Math.round(0.5 * H - 1.5), 92, 3);
  } else {
    line(0.04, 2, 'rgba(200,204,210,.28)'); line(0.96, 2, 'rgba(200,204,210,.28)');
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = THREE.RepeatWrapping; t.wrapT = THREE.ClampToEdgeWrapping; t.anisotropy = 8;
  return t;
}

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

// V3.7 建成区地表：沿道路 / 建筑周边铺设混凝土·沥青罩面（18 m 细单元；公园与水域不铺）
// 只生成"有道路或建筑"的单元（稀疏集合），整块空地 / 山坡保留原有草地
function makeUrbanTexture() {
  const c = makeCanvas(256, 256), x = c.getContext('2d');
  x.fillStyle = '#9d9992'; x.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 1500; i++) {
    const g = 120 + Math.random() * 70 | 0;
    x.fillStyle = `rgba(${g},${g - 3},${g - 7},${0.10 + Math.random() * 0.22})`;
    const s = 1 + Math.random() * 5;
    x.fillRect(Math.random() * 256, Math.random() * 256, s, s);
  }
  x.strokeStyle = 'rgba(70,66,60,.20)'; x.lineWidth = 1.2;
  for (let k = 0; k <= 4; k++) { const p = k * 64 + 0.5; x.beginPath(); x.moveTo(p, 0); x.lineTo(p, 256); x.moveTo(0, p); x.lineTo(256, p); x.stroke(); }
  for (let i = 0; i < 30; i++) {
    x.fillStyle = `rgba(60,58,56,${0.06 + Math.random() * 0.12})`;
    x.fillRect(Math.random() * 256, Math.random() * 256, 14 + Math.random() * 46, 10 + Math.random() * 30);
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4;
  return t;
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
//  两侧连续护墙（外/内/顶三面）、主跨下方薄壁桥墩；桥面登记进 BR_SEGS 供角色贴地。
// =====================================================================
function buildBridges() {
  BR_SEGS.length = 0; BR_GRID.clear(); BR_COUNT = 0;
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
      BR_SEGS.push(seg); brGridAdd(seg);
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
  BR_COUNT = nBridge;
  brStat.minClearM = +brStat.minClearM.toFixed(2); brStat.maxBuryM = +brStat.maxBuryM.toFixed(2);
  brStat.spanMinClearM = +brStat.spanMinClearM.toFixed(2); brStat.spanMaxBuryM = +brStat.spanMaxBuryM.toFixed(2);
  brStat.maxLiftM = +brStat.maxLiftM.toFixed(2);
  if (brStat.spanMinClearNonHumpM > 1e8) brStat.spanMinClearNonHumpM = null; else brStat.spanMinClearNonHumpM = +brStat.spanMinClearNonHumpM.toFixed(2);
  brStat.humpSuspects.sort((a, b) => b.needLift - a.needLift);
  brStat.midBuriedList.sort((a, b) => a.midCl - b.midCl);
  window.__zgBridges = { ways: nBridge, segs: BR_SEGS.length, stat: brStat };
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

function makeWaterMaterial() {
  const m = new THREE.MeshLambertMaterial({ vertexColors: true, transparent: true, opacity: 0.93, side: THREE.DoubleSide });
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = { value: 0 };
    shader.vertexShader = 'varying vec3 vWPos;\n' + shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vWPos = (modelMatrix * vec4(position, 1.0)).xyz;');
    shader.fragmentShader = 'uniform float uTime;\nvarying vec3 vWPos;\n' + shader.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
      {
        float t = uTime;
        float w1 = sin(vWPos.x * 0.21 + t * 1.1) + sin(vWPos.z * 0.17 - t * 0.8);
        float w2 = sin((vWPos.x + vWPos.z) * 0.085 + t * 0.55) + sin((vWPos.x - vWPos.z) * 0.31 - t * 1.6);
        float spark = smoothstep(1.15, 2.55, w1 + w2 * 0.55);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.58, 0.80, 0.90), 0.16 + 0.52 * spark);
      }`);
    m.userData.shader = shader;
  };
  return m;
}

// V4.0 A3 水面单层化：河道 ribbon 只在水域多边形之外生成，多边形内由多边形水面独占（消除两层水面重叠）
function buildWaterRibbon(waters, y, polys) {
  const P = (polys || []).map((w) => {
    const p = w.p; let a = 1e9, b = -1e9, c = 1e9, d = -1e9;
    for (let i = 0; i < p.length; i += 2) { a = Math.min(a, p[i]); b = Math.max(b, p[i]); c = Math.min(c, p[i + 1]); d = Math.max(d, p[i + 1]); }
    return { p, a, b, c, d };
  });
  const inPolyAny = (x, z) => {
    for (let k = 0; k < P.length; k++) {
      const q = P[k]; if (x < q.a || x > q.b || z < q.c || z > q.d) continue;
      if (pointInPoly(x, z, q.p)) return true;
    }
    return false;
  };
  const pos = [], nor = [], col = [], uv = [], idx = [];
  const c = [46, 122, 164], cr = c[0] / 255, cg = c[1] / 255, cb = c[2] / 255;
  const STEP = 8;
  let acc = 0;
  for (const it of waters) {
    const p = simplifyPolyline(it.p, 0.12), hw = it.w / 2;
    for (let i = 0; i < p.length - 2; i += 2) {
      const x1 = p[i], z1 = p[i + 1], x2 = p[i + 2], z2 = p[i + 3];
      let dx = x2 - x1, dz = z2 - z1; const len = Math.hypot(dx, dz);
      if (len < 0.01) continue;
      dx /= len; dz /= len;
      const nx = -dz, nz = dx;
      const nSub = Math.max(1, Math.ceil(len / STEP)), subL = len / nSub;
      for (let k = 0; k < nSub; k++) {
        const t0 = k / nSub, t1 = (k + 1) / nSub;
        const xa = x1 + (x2 - x1) * t0, za = z1 + (z2 - z1) * t0, xb = x1 + (x2 - x1) * t1, zb = z1 + (z2 - z1) * t1;
        if (inPolyAny((xa + xb) / 2, (za + zb) / 2)) { acc += subL; continue; }
        const Ax = xa + nx * hw, Az = za + nz * hw, Bx = xa - nx * hw, Bz = za - nz * hw;
        const Cx = xb - nx * hw, Cz = zb - nz * hw, Ex = xb + nx * hw, Ez = zb + nz * hw;
        pushQuad(pos, nor, col, uv, idx, Ax, y, Az, Bx, y, Bz, Cx, y, Cz, Ex, y, Ez, 0, 1, 0, cr, cg, cb, acc / 8, 0, (acc + subL) / 8, 1);
        acc += subL;
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  if (uv.length) g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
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
function makeGlowTexture() {
  const c = makeCanvas(64, 64), x = c.getContext('2d');
  const g = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.25, 'rgba(255,240,210,.75)');
  g.addColorStop(0.6, 'rgba(255,210,150,.22)');
  g.addColorStop(1, 'rgba(255,180,100,0)');
  x.fillStyle = g; x.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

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
        if (BR_COUNT && bridgeDeckAt(x, z) > terrSample(x, z) + 0.22) continue; // 桥面投影内不种树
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
function makeBeamTexture() {
  const c = makeCanvas(32, 128), x = c.getContext('2d');
  const g = x.createLinearGradient(0, 0, 0, 128);
  g.addColorStop(0, 'rgba(255,246,224,0.95)');
  g.addColorStop(0.25, 'rgba(255,240,210,0.5)');
  g.addColorStop(1, 'rgba(255,236,200,0)');
  x.fillStyle = g; x.fillRect(0, 0, 32, 128);
  const t = new THREE.CanvasTexture(c);
  return t;
}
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

// ---------- 屋顶几何辅助（roofMat 顶点色，全部并入 cluster 的第二组材质）----------
function roofQuad(A, p0, p1, p2, p3, nx, ny, nz, r, g, b) {
  const base = A.pos.length / 3;
  A.pos.push(p0[0], p0[1], p0[2], p1[0], p1[1], p1[2], p2[0], p2[1], p2[2], p3[0], p3[1], p3[2]);
  for (let k = 0; k < 4; k++) { A.nor.push(nx, ny, nz); A.col.push(r, g, b); }
  A.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
}
function roofTri(A, p0, p1, p2, nx, ny, nz, r, g, b) {
  const base = A.pos.length / 3;
  A.pos.push(p0[0], p0[1], p0[2], p1[0], p1[1], p1[2], p2[0], p2[1], p2[2]);
  for (let k = 0; k < 3; k++) { A.nor.push(nx, ny, nz); A.col.push(r, g, b); }
  A.idx.push(base, base + 1, base + 2);
}
// 定向长方体（ux,uz 为长度方向单位向量；宽 hx 沿 U，高 hy，深 hz 沿 V），不含底面
function roofBox(A, cx, cy, cz, ux, uz, hx, hy, hz, r, g, b) {
  const vx = -uz, vz = ux;
  const P = (sx, sy, sz) => [cx + sx * hx * ux + sz * hz * vx, cy + sy * hy, cz + sx * hx * uz + sz * hz * vz];
  roofQuad(A, P(1, -1, 1), P(1, -1, -1), P(1, 1, -1), P(1, 1, 1), ux, 0, uz, r, g, b);          // +U
  roofQuad(A, P(-1, -1, -1), P(-1, -1, 1), P(-1, 1, 1), P(-1, 1, -1), -ux, 0, -uz, r * 0.94, g * 0.94, b * 0.94); // -U
  roofQuad(A, P(-1, 1, 1), P(1, 1, 1), P(1, 1, -1), P(-1, 1, -1), 0, 1, 0, r * 1.04, g * 1.04, b * 1.04); // +Y
  roofQuad(A, P(-1, -1, 1), P(1, -1, 1), P(1, 1, 1), P(-1, 1, 1), vx, 0, vz, r * 0.97, g * 0.97, b * 0.97); // +V
  roofQuad(A, P(1, -1, -1), P(-1, -1, -1), P(-1, 1, -1), P(1, 1, -1), -vx, 0, -vz, r * 0.88, g * 0.88, b * 0.88); // -V
}

function buildClusterGeometry(cl) {
  const FULL_DETAIL = qProfile(QUALITY).roofDetail === 'full';   // V3.8.1: mid/low 省屋顶小构件（空调/通风器/脊兽），降三角面
  const pos = [], nor = [], uv = [], col = [], idx = [];
  const fUv = [], fB = [], fTop = [];
  const R = { pos: [], nor: [], col: [], idx: [] };
  let sideCount = 0;
  for (const bi of cl.ids) {
    const b = buildings[bi];
    if (!b.alive) continue;
    const pStart = pos.length, rStart = R.pos.length;
    const h = effH(b);
    if (h < 0.5) continue;
    // 地形适配：取建筑轮廓 + 中心的地面高程极值，楼体落在最高角上，低侧用基座（挡土裙脚）补到最低角以下
    let tmin = 1e9, tmax = -1e9;
    for (let i = 0; i < b.pts.length; i += 2) { const tv = terrSample(b.pts[i], b.pts[i + 1]); if (tv < tmin) tmin = tv; if (tv > tmax) tmax = tv; }
    const tc = terrSample(b.cx, b.cz);
    if (tc < tmin) tmin = tc; if (tc > tmax) tmax = tc;
    let by = tmax, skirt = tmax - tmin;
    if (b.baseY !== undefined && b.baseY > by) { skirt = b.baseY - tmin; by = b.baseY; }   // V3.8.1 滨河堡坎：水掩膜削低处保持建筑基底高程 b.y
    const p = b.pts;
    const n = p.length / 2;
    const c = b.color;
    const cr = c[0] / 255, cg = c[1] / 255, cb = c[2] / 255;
    // 屋顶基础色
    const rr = cr * 0.62 + 0.22, rg = cg * 0.62 + 0.22, rb = cb * 0.62 + 0.22;
    // sides
    let acc = 0;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const x1 = p[i * 2], z1 = p[i * 2 + 1], x2 = p[j * 2], z2 = p[j * 2 + 1];
      const dx = x2 - x1, dz = z2 - z1;
      const len = Math.hypot(dx, dz);
      if (len < 0.05) continue;
      let nx = dz / len, nz = -dx / len;
      const mx = (x1 + x2) / 2 - b.cx, mz = (z1 + z2) / 2 - b.cz;
      if (nx * mx + nz * mz < 0) { nx = -nx; nz = -nz; }
      const base = pos.length / 3;
      pos.push(x1, 0, z1, x2, 0, z2, x2, h, z2, x1, h, z1);
      nor.push(nx, 0, nz, nx, 0, nz, nx, 0, nz, nx, 0, nz);
      const u0 = acc / 8, u1 = (acc + len) / 8;
      uv.push(u0, 0, u1, 0, u1, h / 6.4, u0, h / 6.4);
      // 程序化立面参数：aUv = 沿墙米数 / 高度米数；aB = seed, style, floorH, bayW
      fUv.push(acc, 0, acc + len, 0, acc + len, h, acc, h);
      for (let k = 0; k < 4; k++) {
        fB.push(b.seed, b.style, b.floorH, b.bayW);
        fTop.push(h);
      }
      col.push(cr, cg, cb, cr, cg, cb, cr, cg, cb, cr, cg, cb);
      idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
      sideCount += 6;
      acc += len;
    }
    // ---- 屋顶：矩形足印的低层住宅/公建做坡屋顶（川南灰瓦/红瓦），其余平屋顶 ----
    const hsh = (k) => hash01(b.rid * 0.713 + k * 3.17);
    const pitchOK = b.isRect && b.alive && b.stage === 0 && h <= 19 && (b.style === 0 || b.style === 5) && b.hx0 > 4.2 && b.hz0 > 3.0;
    if (pitchOK) {
      const ux = b.ux, uz = b.uz, vx = -uz, vz = ux;
      const cx = b.rcx, cz = b.rcz;
      const ex = b.hx0 + 0.45, ez = b.hz0 + 0.55;
      const rh = clamp(b.hz0 * 0.26, 1.3, 3.4);
      const tt = hash01(b.rid * 4.13 + 0.9);
      let tr, tg, tb;
      if (tt < 0.6) { tr = 0.34; tg = 0.38; tb = 0.44; } else { tr = 0.58; tg = 0.33; tb = 0.25; } // 青灰瓦 / 红瓦
      const wv = 0.9 + hsh(11) * 0.2;
      tr *= wv; tg *= wv; tb *= wv;
      const Pw = (u, y, v) => [cx + u * ux + v * vx, y, cz + u * uz + v * vz];
      // 两片坡面（含出檐）
      let nl = Math.hypot(ez, rh) || 1;
      roofQuad(R, Pw(-ex, h - 0.05, ez), Pw(ex, h - 0.05, ez), Pw(ex, h + rh, 0), Pw(-ex, h + rh, 0), vx * ez / nl, rh / nl, vz * ez / nl, tr, tg, tb);
      roofQuad(R, Pw(ex, h - 0.05, -ez), Pw(-ex, h - 0.05, -ez), Pw(-ex, h + rh, 0), Pw(ex, h + rh, 0), -vx * ez / nl, rh / nl, -vz * ez / nl, tr * 0.93, tg * 0.93, tb * 0.93);
      // 两端山墙
      roofTri(R, Pw(b.hx0, h, b.hz0), Pw(b.hx0, h, -b.hz0), Pw(b.hx0, h + rh * 0.98, 0), ux, 0, uz, cr * 0.9, cg * 0.9, cb * 0.9);
      roofTri(R, Pw(-b.hx0, h, -b.hz0), Pw(-b.hx0, h, b.hz0), Pw(-b.hx0, h + rh * 0.98, 0), -ux, 0, -uz, cr * 0.9, cg * 0.9, cb * 0.9);
      // 屋脊
      roofBox(R, cx, h + rh + 0.12, cz, ux, uz, ex, 0.15, 0.2, tr * 1.18, tg * 1.18, tb * 1.18);
      // 阳台式老虎窗/烟囱：屋脊两端小脊兽
      if (FULL_DETAIL) for (const s of [-1, 1]) {
        const e = Pw(s * (ex - 0.35), h + rh + 0.35, 0);
        roofBox(R, e[0], e[1], e[2], ux, uz, 0.22, 0.35, 0.22, tr * 1.25, tg * 1.25, tb * 1.25);
      }
    } else {
      // 平屋顶（原地形三角化）
      const contour = [];
      for (let i = 0; i < p.length; i += 2) contour.push(new THREE.Vector2(p[i], p[i + 1]));
      let faces = null;
      try { faces = THREE.ShapeUtils.triangulateShape(contour, []); } catch (e) { faces = null; }
      const rb0 = R.pos.length / 3;
      for (let i = 0; i < p.length; i += 2) { R.pos.push(p[i], h, p[i + 1]); R.nor.push(0, 1, 0); R.col.push(rr, rg, rb); }
      if (faces && faces.length) {
        for (const f of faces) {
          const a = f[0], bb = f[1], d = f[2];
          const ax = p[a * 2], az = p[a * 2 + 1], bx = p[bb * 2], bz = p[bb * 2 + 1], cx2 = p[d * 2], cz2 = p[d * 2 + 1];
          const cross = (bx - ax) * (cz2 - az) - (bz - az) * (cx2 - ax);
          if (cross > 0) R.idx.push(rb0 + a, rb0 + bb, rb0 + d); else R.idx.push(rb0 + a, rb0 + d, rb0 + bb);
        }
      } else {
        R.pos.push(b.cx, h, b.cz); R.nor.push(0, 1, 0); R.col.push(rr, rg, rb);
        const cc = rb0 + n;
        for (let i = 0; i < n; i++) { const j = (i + 1) % n; R.idx.push(rb0 + j, rb0 + i, cc); }
      }
    }
    // ---- 屋顶附属物（女儿墙 / 楼梯间 / 水箱 / 空调 / 广告牌 / 排风 / 高楼收分塔冠）----
    if (b.isRect && !pitchOK) {
      const ux = b.ux, uz = b.uz, vx = -uz, vz = ux;
      const cx = b.rcx, cz = b.rcz, hx0 = b.hx0, hz0 = b.hz0;
      const Pc = (du, dv) => [cx + du * ux + dv * vx, cz + du * uz + dv * vz];
      const wallR = cr * 0.86 + 0.03, wallG = cg * 0.86 + 0.03, wallB = cb * 0.86 + 0.03;
      const st = b.style;
      const tall = h >= 36;
      // 女儿墙
      if (b.stage === 0 && h >= 5 && !tall) {
        const ph = 0.5 + hsh(1) * 0.5, pc = 0.82 + hsh(8) * 0.12;
        const pr = wallR * pc, pg = wallG * pc, pb = wallB * pc;
        const hxw = hx0 - 0.16, hzw = hz0 - 0.16;
        if (hxw > 1 && hzw > 1) {
          let cc = Pc(0, hzw); roofBox(R, cc[0], h + ph / 2, cc[1], ux, uz, hx0, ph / 2, 0.15, pr, pg, pb);
          cc = Pc(0, -hzw); roofBox(R, cc[0], h + ph / 2, cc[1], ux, uz, hx0, ph / 2, 0.15, pr, pg, pb);
          cc = Pc(hxw, 0); roofBox(R, cc[0], h + ph / 2, cc[1], ux, uz, 0.15, ph / 2, hz0 - 0.3, pr, pg, pb);
          cc = Pc(-hxw, 0); roofBox(R, cc[0], h + ph / 2, cc[1], ux, uz, 0.15, ph / 2, hz0 - 0.3, pr, pg, pb);
        }
      }
      // 高楼收分塔冠 + 桅杆
      if (tall && b.stage === 0) {
        const tH = 2.2 + hsh(2) * 3.2;
        const kx = 0.56 + hsh(3) * 0.12, kz = 0.56 + hsh(4) * 0.12;
        const tw = 0.86, tg = 0.88, tb = 0.9;
        roofBox(R, cx, h + tH / 2, cz, ux, uz, hx0 * kx, tH / 2, hz0 * kz, cr * tw, cg * tg, cb * tb);
        // 塔冠顶部亮边（玻璃幕墙感）
        roofBox(R, cx, h + tH + 0.25, cz, ux, uz, hx0 * kx * 1.04, 0.3, hz0 * kz * 1.04, 0.55, 0.68, 0.8);
        if (h >= 52) {
          const mh = 4 + hsh(5) * 5;
          roofBox(R, cx, h + tH + mh / 2, cz, ux, uz, 0.28, mh / 2, 0.28, 0.86, 0.88, 0.9);
          roofBox(R, cx, h + tH + mh, cz, ux, uz, 0.5, 0.35, 0.5, 0.86, 0.26, 0.2);
        }
        // 设备层小体块
        const sp = Pc((hsh(6) - 0.5) * hx0 * 0.5, (hsh(7) - 0.5) * hz0 * 0.5);
        roofBox(R, sp[0], h + 1.3, sp[1], ux, uz, 2.2, 1.3, 1.6, wallR * 0.9, wallG * 0.9, wallB * 0.9);
      } else if (b.stage === 0) {
        if (st === 0 || st === 1 || st === 5) {
          // 楼梯间出屋面
          if (h >= 8 && hx0 > 5 && hz0 > 4.2) {
            const du = (hsh(2) - 0.5) * hx0 * 0.8, dv = (hsh(3) - 0.5) * hz0 * 0.6;
            const sw = Math.min(1.9 + hsh(4) * 1.2, hx0 * 0.5), sd = Math.min(1.7 + hsh(5) * 0.8, hz0 * 0.5), sh = 1.9 + hsh(6) * 0.9;
            const cc = Pc(du, dv);
            roofBox(R, cc[0], h + sh / 2, cc[1], ux, uz, sw, sh / 2, sd, wallR, wallG, wallB);
            roofBox(R, cc[0], h + sh + 0.12, cc[1], ux, uz, sw + 0.3, 0.14, sd + 0.3, rr * 0.92, rg * 0.92, rb * 0.92);
          }
          // 屋顶水箱（不锈钢/蓝桶）
          if (h >= 9 && hsh(7) > 0.42 && hz0 > 4) {
            const du = (hsh(9) - 0.5) * hx0 * 1.1, dv = (hsh(10) - 0.5) * hz0 * 0.6;
            const cc = Pc(du, dv);
            const blue = hsh(12) > 0.55;
            const tR = blue ? 0.36 : 0.68, tG = blue ? 0.52 : 0.71, tB = blue ? 0.70 : 0.74;
            roofBox(R, cc[0], h + 0.5, cc[1], ux, uz, 1.25, 0.22, 1.25, 0.3, 0.32, 0.34);
            roofBox(R, cc[0], h + 1.55, cc[1], ux, uz, 1.05, 0.85, 1.05, tR, tG, tB);
          }
          // 空调外机 / 太阳能热水器
          const nAc = FULL_DETAIL ? 1 + Math.floor(hsh(13) * 2.4) : 0;
          for (let k = 0; k < nAc; k++) {
            const du = (hsh(20 + k * 5) - 0.5) * (hx0 * 1.6), dv = (hsh(21 + k * 5) - 0.5) * (hz0 * 1.4);
            if (Math.abs(du) > hx0 - 0.8 || Math.abs(dv) > hz0 - 0.8) continue;
            const cc = Pc(du, dv);
            roofBox(R, cc[0], h + 0.42, cc[1], ux, uz, 0.62, 0.36, 0.45, 0.72, 0.74, 0.76);
          }
        } else if (st === 2 || st === 3) {
          // 商业/办公：屋顶广告牌
          if (!tall && hsh(2) > 0.35 && hx0 > 6.5 && b.stage === 0) {
            const colPick = hsh(3);
            let bR = 0.85, bG = 0.25, bB = 0.2;
            if (colPick > 0.75) { bR = 0.16; bG = 0.45; bB = 0.82; } else if (colPick > 0.5) { bR = 0.93; bG = 0.74; bB = 0.22; } else if (colPick > 0.25) { bR = 0.16; bG = 0.62; bB = 0.48; }
            const bw = Math.min(5.2, hx0 * 0.8), bh = 1.5 + hsh(4) * 1.1;
            const dv = (hsh(5) > 0.5 ? 1 : -1) * (hz0 - 1.6);
            const cc = Pc(0, dv);
            roofBox(R, cc[0], h + 1.1 + bh / 2, cc[1], ux, uz, bw, bh / 2, 0.14, bR, bG, bB);
            roofBox(R, cc[0], h + 1.1 + bh / 2, cc[1], ux, uz, bw * 0.78, bh * 0.3, 0.18, 0.95, 0.93, 0.86);
            for (const s of [-1, 1]) {
              const pc = Pc(s * bw * 0.62, dv);
              roofBox(R, pc[0], h + 0.62, pc[1], ux, uz, 0.14, 0.62, 0.14, 0.3, 0.32, 0.35);
            }
          }
          // 空调机组
          const nAc = 2 + Math.floor(hsh(6) * 2);
          for (let k = 0; k < nAc; k++) {
            const du = (hsh(30 + k * 5) - 0.5) * (hx0 * 1.55), dv = (hsh(31 + k * 5) - 0.5) * (hz0 * 1.3);
            if (Math.abs(du) > hx0 - 1.2 || Math.abs(dv) > hz0 - 1.0) continue;
            const cc = Pc(du, dv);
            roofBox(R, cc[0], h + 0.55, cc[1], ux, uz, 1.0, 0.5, 0.8, 0.63, 0.66, 0.69);
          }
        } else if (st === 4) {
          // 工业厂房：屋顶通风器 + 风管
          const nV = FULL_DETAIL ? 2 + Math.floor(hsh(2) * 2.5) : 0;
          for (let k = 0; k < nV; k++) {
            const du = ((k + 0.5) / nV - 0.5) * hx0 * 1.5, dv = (hsh(40 + k) - 0.5) * hz0 * 0.8;
            const cc = Pc(du, dv);
            roofBox(R, cc[0], h + 0.55, cc[1], ux, uz, 0.75, 0.55, 0.75, 0.58, 0.62, 0.66);
            roofBox(R, cc[0], h + 1.22, cc[1], ux, uz, 0.95, 0.12, 0.95, 0.42, 0.45, 0.48);
          }
          const cc = Pc((hsh(3) - 0.5) * hx0 * 0.7, (hsh(4) - 0.5) * hz0 * 0.5);
          roofBox(R, cc[0], h + 1.0, cc[1], ux, uz, 2.2, 1.0, 1.5, 0.55, 0.58, 0.6);
        }
      }
    }
    // 基座裙脚：坡地建筑（by>0.25 或轮廓高差>0.4）加一圈混凝土基座，避免悬空/露缝
    if (b.isRect && (by > 0.25 || skirt > 0.4)) {
      const ux0 = b.ux, uz0 = b.uz, vx0 = -uz0, vz0 = ux0;
      const sk = skirt + 2.2, top0 = 0.45;
      // 砖石基座（比外墙略深），从 by-sk 一直到 by+top0，坐标相对 by
      roofBox(R, b.rcx, (top0 - sk) / 2, b.rcz, ux0, uz0, b.hx0 + 0.28, (sk + top0) / 2, b.hz0 + 0.28, 0.36, 0.34, 0.31);
    }
    // 把本栋建筑的所有顶点（立面 + 屋顶）抬到所在地面高程
    if (by !== 0) {
      for (let k = pStart + 1; k < pos.length; k += 3) pos[k] += by;
      for (let k = rStart + 1; k < R.pos.length; k += 3) R.pos[k] += by;
    }
  }
  const geo = new THREE.BufferGeometry();
  const rpos = R.pos, rnor = R.nor, rcol = R.col, ridx = R.idx;
  const allPos = rpos.length ? pos.concat(rpos) : pos;
  const allNor = rnor.length ? nor.concat(rnor) : nor;
  const allCol = rcol.length ? col.concat(rcol) : col;
  geo.setAttribute('position', new THREE.Float32BufferAttribute(allPos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(allNor, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(allCol, 3));
  // 程序化立面属性：aUv = 沿墙米数 / 高度米数；aB = seed, style, floorH, bayW；aTop = 该楼总高
  const roofVerts = rpos.length / 3;
  geo.setAttribute('aUv', new THREE.Float32BufferAttribute(fUv.concat(new Float32Array(roofVerts * 2)), 2));
  geo.setAttribute('aB', new THREE.Float32BufferAttribute(fB.concat(new Float32Array(roofVerts * 4)), 4));
  geo.setAttribute('aTop', new THREE.Float32BufferAttribute(fTop.concat(new Float32Array(roofVerts)), 1));
  if (rpos.length) {
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv.concat(new Float32Array(roofVerts * 2)), 2));
    const totalIdx = [];
    for (const i of idx) totalIdx.push(i);
    const offset = pos.length / 3;
    for (const i of ridx) totalIdx.push(i + offset);
    geo.setIndex(totalIdx);
    geo.addGroup(0, idx.length, 0);
    geo.addGroup(idx.length, ridx.length, 1);
  } else {
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.setIndex(idx);
    geo.addGroup(0, idx.length, 0);
  }
  geo.computeBoundingSphere();
  return geo;
}

function buildClusterMesh(cl) {
  if (cl.mesh) { scene.remove(cl.mesh); cl.mesh.geometry.dispose(); cl.mesh = null; }
  const geo = buildClusterGeometry(cl);
  if (!geo.attributes.position.count) { geo.dispose(); return; }
  const mesh = new THREE.Mesh(geo, [facadeMat, roofMat]);
  mesh.frustumCulled = true;
  mesh.castShadow = true; mesh.receiveShadow = true;
  cl.mesh = mesh;
  scene.add(mesh);
}

function markClusterDirty(b) {
  const ck = `${Math.floor(b.cx / CLUSTER)},${Math.floor(b.cz / CLUSTER)}`;
  const cl = clusters.get(ck);
  if (cl) dirtyClusters.add(cl);
}
function flushDirtyClusters(maxN) {
  let n = 0;
  for (const cl of dirtyClusters) {
    buildClusterMesh(cl);
    dirtyClusters.delete(cl);
    if (++n >= maxN) break;
  }
}

// =====================================================================
//  LANDMARKS
// =====================================================================
const glowRefs = []; // emissive-ish materials adjusted at night
function basicGlow(hex, opacity) {
  const m = new THREE.MeshBasicMaterial({ color: hex, transparent: opacity !== undefined, opacity: opacity !== undefined ? opacity : 1 });
  glowRefs.push({ mat: m, base: new THREE.Color(hex), kind: 'glow' });
  return m;
}
const _lambertCache = new Map();
function lambert(color, emissive, intensity) {
  const key = color + '|' + (emissive || 0) + '|' + (intensity || 0);
  let m = _lambertCache.get(key);
  if (m) return m;
  m = new THREE.MeshLambertMaterial({ color, emissive: emissive || 0x000000, emissiveIntensity: intensity || 0 });
  if (emissive) glowRefs.push({ mat: m, base: new THREE.Color(emissive), kind: 'lamp', baseI: intensity || 0 });
  _lambertCache.set(key, m);
  return m;
}
const _boxGeoCache = new Map(), _cylGeoCache = new Map();
function box(w, h, d, mat, x, y, z) { const k = w + '|' + h + '|' + d; let g = _boxGeoCache.get(k); if (!g) { g = new THREE.BoxGeometry(w, h, d); _boxGeoCache.set(k, g); } const m = new THREE.Mesh(g, mat); m.position.set(x || 0, y || 0, z || 0); return m; }
function cyl(rt, rb, h, seg, mat, x, y, z) { const k = rt + '|' + rb + '|' + h + '|' + seg; let g = _cylGeoCache.get(k); if (!g) { g = new THREE.CylinderGeometry(rt, rb, h, seg); _cylGeoCache.set(k, g); } const m = new THREE.Mesh(g, mat); m.position.set(x || 0, y || 0, z || 0); return m; }

let ferrisWheel = null, bigLanterns = [], landmarkGroups = [], pickups = [], rideableDinos = [];

function groundNear(x, z, offR) {
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * TAU, r = offR * (0.5 + 0.5 * (i % 3) / 2);
    const px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r;
    if (!buildingAt(px, pz)) return [px, pz];
  }
  return [x, z];
}


// V3.8.1 静态地标合批：按材质把所有静态 Mesh 合并成一个 BufferGeometry（自流井老街 11,666 Mesh → 每材质 1 个）
function mergeStaticGroup(root) {
  root.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(root.matrixWorld).invert();
  const buckets = new Map(); const remove = [];
  root.traverse((o) => {
    if (!o.isMesh || o.isInstancedMesh || o.isSkinnedMesh) return;
    if (Array.isArray(o.material) || !o.geometry || !o.geometry.attributes || !o.geometry.attributes.position) return;
    for (let p = o; p && p !== root.parent; p = p.parent) if (p.userData && p.userData.dynamic) return;
    const mat = o.material, key = mat.uuid;
    let bk = buckets.get(key);
    if (!bk) { bk = { mat, pos: [], nor: [], uv: [], col: [], needUv: !!mat.map, needCol: !!mat.vertexColors, cast: false }; buckets.set(key, bk); }
    if (o.castShadow) bk.cast = true;   // V3.8.2 C：继承源 Mesh 的投影标记
    const gm = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
    const rel = new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld);
    gm.applyMatrix4(rel);
    const pa = gm.attributes.position.array, na = gm.attributes.normal ? gm.attributes.normal.array : null;
    const ua = gm.attributes.uv ? gm.attributes.uv.array : null, ca = gm.attributes.color ? gm.attributes.color.array : null;
    const vc = pa.length / 3;
    for (let i = 0; i < pa.length; i++) { bk.pos.push(pa[i]); bk.nor.push(na ? na[i] : (i % 3 === 1 ? 1 : 0)); }
    for (let v = 0; v < vc; v++) {
      if (bk.needUv) bk.uv.push(ua ? ua[v * 2] : 0, ua ? ua[v * 2 + 1] : 0);
      if (bk.needCol) bk.col.push(ca ? ca[v * 3] : 1, ca ? ca[v * 3 + 1] : 1, ca ? ca[v * 3 + 2] : 1);
    }
    gm.dispose();
    remove.push(o);
  });
  for (const o of remove) if (o.parent) o.parent.remove(o);
  let merged = 0;
  for (const bk of buckets.values()) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(bk.pos, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(bk.nor, 3));
    if (bk.needUv) geo.setAttribute('uv', new THREE.Float32BufferAttribute(bk.uv, 2));
    if (bk.needCol) geo.setAttribute('color', new THREE.Float32BufferAttribute(bk.col, 3));
    geo.computeBoundingSphere();
    const m = new THREE.Mesh(geo, bk.mat);
    // V3.8.2 C：投影与否继承源 Mesh（此前按「≥150 三角」覆盖，会把显式 castShadow=false 的发光件/小构件改成投影）
    m.castShadow = !!bk.cast; m.receiveShadow = true;
    m.userData.merged = true;
    root.add(m); merged++;
  }
  return { removed: remove.length, merged };
}

// V4.0 A3：地标落位 + 台基（堡坎）。
// 数据侧 landmarkPads 负责「可以便宜压平」的地标（地形在数据里就平了）；
// 其余地标（河畔 / 水中 / 山坡）**不再削山填谷**，改由按模型落地范围生成的台基承担高差：
//   · 台基顶面 = max(落位高程, 落地范围内地形最高点 + 0.05) → 模型不被埋；
//   · 台基底面 = 落地范围内地形最低点 − 0.8 → 模型不悬空；
//   · 台基平面 = 模型包围盒（XZ）+ 3 m 边，但**受 LM_R×1.2 约束**——group 里若有按世界坐标摆放的构件
//     （实测 zilaostreet 包围盒 1374×722 m、gongjing 430×822 m、aiye 616×352 m），裸包围盒会把台基拉到上千米；
//   · 台基高度硬上限 PLINTH_MAX_H：超过就**在生成时拒绝**（不做台基、不进产物），标记 manual 需人工处理；
//   · 落位高程显式判断 pad 标志（`pad && pad.pad`），不依赖 `base === 0` 的 falsy 语义（R5 3.2 语义陷阱）。
// 运行时因此完全不改地形（地形单一数据源）。
const PLINTH_MAT = new THREE.MeshLambertMaterial({ color: 0x8b8882 });
const PLINTH_MAX_H = 12;
function addLandmarkBase(lm, group) {
  const cap = (LM_R[lm.id] || 60) * 1.2;   // 落地范围半径上限
  // 诊断：包围盒异常时，在**合并前**找出把包围盒拉大的原始构件（合并后就只剩按材质归并的网格，查不出来了）
  group.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(group);
  const rawW = Math.max(0, box.max.x - box.min.x), rawD = Math.max(0, box.max.z - box.min.z);
  const outlier = rawW > cap * 2 || rawD > cap * 2;
  let offenders = [];
  if (outlier) {
    group.traverse((o) => {
      if (!o.isMesh) return;
      const b = new THREE.Box3().setFromObject(o);
      const ext = Math.max(b.max.x - b.min.x, b.max.z - b.min.z);
      const mx = (b.min.x + b.max.x) / 2, mz = (b.min.z + b.max.z) / 2;
      if (ext > cap * 2 || Math.hypot(mx, mz) > cap) {
        offenders.push({
          name: o.name || '', type: o.type, instanced: !!o.isInstancedMesh,
          mat: o.material && o.material.type, ext: +ext.toFixed(1),
          cx: +mx.toFixed(1), cz: +mz.toFixed(1),
          pos: [+o.position.x.toFixed(1), +o.position.y.toFixed(1), +o.position.z.toFixed(1)],
          parent: o.parent ? (o.parent.name || o.parent.type) : '',
        });
      }
    });
    offenders.sort((a, b) => b.ext - a.ext);
    offenders = offenders.slice(0, 10);
  }
  const ms = mergeStaticGroup(group);
  if (ms.removed) window.__zgMergeStat = (window.__zgMergeStat || 0) + ms.removed;
  const pad = PAD_INFO[lm.id] || null;
  const baseY = (pad && pad.pad) ? pad.base : terrSample(lm.x, lm.z);
  const clampC = (v) => Math.max(-cap, Math.min(cap, v));
  const cx = clampC((box.min.x + box.max.x) / 2), cz = clampC((box.min.z + box.max.z) / 2);
  const w = Math.min(Math.max(4, rawW), cap * 2), d = Math.min(Math.max(4, rawD), cap * 2);
  const fr = Math.max(w, d) / 2;
  let tMin = 1e9, tMax = -1e9;
  for (let k = 0; k < 24; k++) {
    const a = (k / 24) * Math.PI * 2;
    for (const rr of [0, 0.35, 0.7, 1.0]) {
      const t = terrSample(lm.x + cx + Math.cos(a) * fr * rr, lm.z + cz + Math.sin(a) * fr * rr);
      if (t < tMin) tMin = t; if (t > tMax) tMax = t;
    }
  }
  const top = Math.max(baseY, tMax + 0.05);
  const bottom = tMin - 0.8, hgt = top - bottom;
  const need = (top - baseY > 0.6) || (baseY - tMin > 0.6);
  let plinth = null, manual = false;
  if (need) {
    if (hgt > PLINTH_MAX_H) {
      manual = true;   // 生成时拒绝：超过上限的台基在街景里就是一面悬崖，不进产物
    } else {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w + 6, hgt, d + 6), PLINTH_MAT);
      m.position.set(lm.x + cx, (top + bottom) / 2, lm.z + cz);
      m.castShadow = true; m.receiveShadow = true; m.userData.zgPlinth = true;
      scene.add(m);
      plinth = { top: +top.toFixed(2), bottom: +bottom.toFixed(2), w: +(w + 6).toFixed(1), d: +(d + 6).toFixed(1), terrMin: +tMin.toFixed(2), terrMax: +tMax.toFixed(2) };
    }
  }
  group.position.set(lm.x, plinth ? top : baseY, lm.z);
  const placeY = plinth ? top : baseY;
  // 线性地标（沿街 / 沿河，模型范围远超台地与门禁半径）：量化「模型全范围」相对地形的悬空 / 被埋幅度。
  // 这类地标在 V3.8.2 就已存在同样错配（当时台地同样只覆盖中心一带），A3 不引入新问题，但必须量化出来。
  let fullRange = null;
  if (outlier) {
    let fMin = 1e9, fMax = -1e9;
    const NS = 12;
    for (let i = 0; i <= NS; i++) for (let j = 0; j <= NS; j++) {
      const t = terrSample(lm.x + box.min.x + rawW * i / NS, lm.z + box.min.z + rawD * j / NS);
      if (t < fMin) fMin = t; if (t > fMax) fMax = t;
    }
    fullRange = {
      terrMin: +fMin.toFixed(2), terrMax: +fMax.toFixed(2), placeY: +placeY.toFixed(2),
      floatMaxM: +Math.max(0, placeY - fMin).toFixed(2),   // 模型底面高于地形的最大幅度（悬空）
      buryMaxM: +Math.max(0, fMax - placeY).toFixed(2),    // 地形高于模型底面的最大幅度（被埋）
      outsideCapPct: +(100 * (1 - Math.min(1, (cap * 2) * (cap * 2) / Math.max(1, rawW * rawD)))).toFixed(1),
    };
  }
  window.__zgPlinthStat = (window.__zgPlinthStat || []).concat([{
    id: lm.id, rawW: +rawW.toFixed(1), rawD: +rawD.toFixed(1), cap: +cap.toFixed(1), w: +w.toFixed(1), d: +d.toFixed(1),
    bboxOutlier: outlier, terrMin: +tMin.toFixed(2), terrMax: +tMax.toFixed(2), top: +top.toFixed(2), bottom: +bottom.toFixed(2),
    hgt: +hgt.toFixed(2), plinth: !!plinth, manual, placeY: +placeY.toFixed(2), fullRange, offenders,
  }]);
  group.traverse((o) => {
    if (o.isMesh && !o.userData.merged) { o.castShadow = false; o.receiveShadow = true; }
  });
  scene.add(group);
  group.userData.zgLandmark = { id: lm.id, name: lm.name, x: lm.x, z: lm.z, r: LM_R[lm.id] || 60, padBase: baseY, plinth, manual, bboxOutlier: outlier, fullRange };
  landmarkGroups.push({ lm, group });
}

function buildLandmarkCaideng(lm) {
  const g = new THREE.Group();
  // plaza
  const pc = makeCanvas(256, 256), px = pc.getContext('2d');
  px.fillStyle = '#74777c'; px.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 2200; i++) {
    const g = 96 + Math.floor(Math.random() * 44);
    px.fillStyle = `rgba(${g},${g + 2},${g + 6},${0.18 + Math.random() * 0.2})`;
    const sz = 2 + Math.random() * 5;
    px.fillRect(Math.random() * 256, Math.random() * 256, sz, sz);
  }
  for (let r = 46; r < 128; r += 40) { px.strokeStyle = 'rgba(40,42,46,.28)'; px.lineWidth = 2; px.beginPath(); px.arc(128, 128, r, 0, Math.PI * 2); px.stroke(); }
  const ptex = new THREE.CanvasTexture(pc);
  const plazaMat = new THREE.MeshLambertMaterial({ map: ptex });
  const plaza = new THREE.Mesh(new THREE.CylinderGeometry(52, 52, 0.3, 40), plazaMat);
  plaza.position.y = 0.25; plaza.receiveShadow = true; g.add(plaza);
  // Ferris wheel
  const wheel = new THREE.Group();
  wheel.position.y = 36;
  const ringMat = lambert(0xffd166, 0xffb020, 1.2);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(30, 0.9, 8, 48), ringMat); wheel.add(ring);
  const ring2 = new THREE.Mesh(new THREE.TorusGeometry(22, 0.5, 6, 40), basicGlow(0x7ff0ff)); wheel.add(ring2);
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * TAU;
    const spoke = box(0.35, 30, 0.35, new THREE.MeshLambertMaterial({ color: 0xf0f3f6 }), 0, 0, 0);
    spoke.position.set(Math.cos(a) * 15, Math.sin(a) * 15, 0);
    spoke.rotation.z = a - Math.PI / 2;
    wheel.add(spoke);
    const cols = [0xff6b6b, 0xffd166, 0x6bf0c8, 0x7aa8ff, 0xff8ad6];
    const cab = box(3.4, 3, 3.4, lambert(cols[i % cols.length], cols[i % cols.length], 0.9), Math.cos(a) * 31, Math.sin(a) * 31, 0);
    wheel.add(cab);
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(1.1, 8, 8), basicGlow(cols[(i + 2) % cols.length]));
    bulb.position.set(Math.cos(a) * 22, Math.sin(a) * 22, 0.5); wheel.add(bulb);
  }
  wheel.rotation.y = 0.35;
  wheel.userData.dynamic = true;
  ferrisWheel = wheel;
  g.add(wheel);
  // support A-frame：从轮毂 (0,36,0) 斜落到地面 (±19, 0, ±2.2)
  const steel = new THREE.MeshLambertMaterial({ color: 0xd9dee4 });
  for (const s of [-1, 1]) {
    for (const zs of [-1.6, 1.6]) {
      const foot = new THREE.Vector3(s * 18, 0, zs);
      const hub = new THREE.Vector3(0, 36, 0);
      const mid = foot.clone().add(hub).multiplyScalar(0.5);
      const dir = hub.clone().sub(foot);
      const len = dir.length();
      const leg = new THREE.Mesh(new THREE.BoxGeometry(1.3, len, 1.3), steel);
      leg.position.copy(mid);
      leg.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
      g.add(leg);
    }
  }
  // gate arch
  const red = lambert(0xd8352c, 0xff3b2a, 0.8), gold = lambert(0xffc94d, 0xffb020, 1.1);
  for (const s of [-1, 1]) {
    g.add(cyl(2.2, 2.6, 19, 10, red, s * 17, 9.5, 34));
    g.add(cyl(3.1, 3.1, 1.4, 12, gold, s * 17, 19.5, 34));
    const lantern = new THREE.Mesh(new THREE.SphereGeometry(3, 14, 12), lambert(0xff4b3a, 0xff3a22, 1.6));
    lantern.scale.y = 0.82; lantern.position.set(s * 17, 23.5, 34); g.add(lantern);
    g.add(cyl(1, 1, 1.4, 8, gold, s * 17, 27.2, 34)); g.add(cyl(1, 1, 1.4, 8, gold, s * 17, 20.2, 34));
  }
  g.add(box(40, 3.2, 3.2, red, 0, 20.5, 34));
  const sign = makeSign('彩灯公园', '自贡灯会 · ZIGONG LANTERN PARK', 44, 11);
  sign.position.set(0, 29.5, 34); g.add(sign);
  // colourful lantern trees around
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * TAU, r = 44;
    const px = Math.cos(a) * r, pz = Math.sin(a) * r * 0.6 + 14;
    const cols = [0xff5a4a, 0xffd166, 0x66e6c2, 0xff86c8];
    g.add(cyl(0.4, 0.5, 7, 6, lambert(0x6b4a34), px, 3.5, pz));
    const lan = new THREE.Mesh(new THREE.SphereGeometry(2.1, 12, 10), lambert(cols[i % 4], cols[i % 4], 1.5));
    lan.scale.y = 0.85; lan.position.set(px, 8.2, pz); g.add(lan);
  }
  // 八角蓝瓦彩灯塔（对应彩灯公园/彩灯博物馆的塔式建筑）
  const pagoda = new THREE.Group(); pagoda.position.set(36, 0, -22);
  const pgWall = lambert(0xe6ddc8), pgRed = lambert(0xa63a2c), pgBlue = lambert(0x2c62a8, 0x143c74, 0.55), pgGold = lambert(0xe0aa3e, 0x7a5310, 0.55);
  pagoda.add(new THREE.Mesh(new THREE.CylinderGeometry(5.6, 6.2, 2.4, 8), lambert(0x9d9a92))); pagoda.children[0].position.y = 1.2;
  let py = 2.4, pr = 4.6;
  for (let t = 0; t < 6; t++) {
    const bh = 4.4 - t * 0.28;
    const body = cyl(pr * 0.82, pr * 0.86, bh, 8, pgWall, 0, py + bh / 2, 0); body.rotation.y = Math.PI / 8; pagoda.add(body);
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * TAU + Math.PI / 8 + 0.08;
      pagoda.add(box(0.42, bh * 0.96, 0.42, pgRed, Math.cos(a) * pr * 0.82, py + bh / 2, Math.sin(a) * pr * 0.82));
    }
    const eave = new THREE.Mesh(new THREE.ConeGeometry(pr * 1.5, 1.35, 8), pgBlue);
    eave.rotation.y = Math.PI / 8; eave.position.y = py + bh + 0.5; pagoda.add(eave);
    py += bh + 0.75; pr *= 0.86;
  }
  pagoda.add(cyl(0.22, 0.7, 4.6, 8, pgGold, 0, py + 2.0, 0));
  g.add(pagoda);
  addLandmarkBase(lm, g);
}

// ---------- 地标建模辅助 ----------
function beamBetween(parent, x1, y1, z1, x2, y2, z2, thick, mat) {
  const dx = x2 - x1, dy = y2 - y1, dz = z2 - z1;
  const len = Math.hypot(dx, dy, dz);
  if (len < 0.01) return null;
  const m = new THREE.Mesh(new THREE.BoxGeometry(thick, len, thick), mat);
  m.position.set((x1 + x2) / 2, (y1 + y2) / 2, (z1 + z2) / 2);
  m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(dx / len, dy / len, dz / len));
  parent.add(m);
  return m;
}
function cylBetween(parent, x1, y1, z1, x2, y2, z2, r1, r2, mat, seg) {
  const dx = x2 - x1, dy = y2 - y1, dz = z2 - z1;
  const len = Math.hypot(dx, dy, dz);
  if (len < 0.01) return null;
  const m = new THREE.Mesh(new THREE.CylinderGeometry(r2, r1, len, seg || 8), mat);
  m.position.set((x1 + x2) / 2, (y1 + y2) / 2, (z1 + z2) / 2);
  m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(dx / len, dy / len, dz / len));
  parent.add(m);
  return m;
}
function signPlane(text, sub, w, h, bg, fg) {
  const tex = makeSignTexture(text, sub, bg, fg);
  return new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: tex, transparent: true }));
}
// 中式歇山/攒尖屋顶：檐口板 + 凹曲坡面（下缓上陡的双段四坡）+ 翘角 + 正脊吻兽。原点在檐口底部中心
function makeChineseRoof(w, d, h, tileMat, trimMat, opt) {
  const grp = new THREE.Group();
  const tm = trimMat || tileMat;
  const kw = opt && opt.corner !== undefined ? opt.corner : 1;
  const kz = d / w;
  grp.add(box(w + 2.4, 0.5, d + 2.4, tm, 0, 0.25, 0));            // 檐口飞边
  grp.add(box(w + 1.0, 0.55, d + 1.0, tileMat, 0, 0.78, 0));       // 檐口板
  const rB = w / Math.SQRT2, rM = rB * 0.56;
  // 下段：宽而缓的檐坡（四棱台）
  const lower = new THREE.Mesh(new THREE.CylinderGeometry(rM, rB, h * 0.52, 4), tileMat);
  lower.rotation.y = Math.PI / 4; lower.scale.z = kz; lower.position.y = 1.05 + h * 0.26; grp.add(lower);
  // 上段：陡而收的顶坡
  const upper = new THREE.Mesh(new THREE.CylinderGeometry(0.03, rM * 1.01, h * 0.62, 4), tileMat);
  upper.rotation.y = Math.PI / 4; upper.scale.z = kz; upper.position.y = 1.05 + h * 0.52 + h * 0.31; grp.add(upper);
  // 四角翘檐：三段渐次上扬的弧形起翘（V3.6 由直木条升级为曲线翘角），沿对角线向外上方挑起
  const hornSegs = [[1.45, 0.26, 0.5, 0.46], [1.25, 0.62, 0.4, 0.4], [1.05, 1.06, 0.32, 0.34]];
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const pivot = new THREE.Group();
    pivot.position.set(sx * (w / 2 + 0.9), 0.7, sz * (d / 2 + 0.9));
    pivot.rotation.y = -Math.atan2(sz, sx);
    let hx = 0, hy = 0;
    for (const [sl, ang, sth, stw] of hornSegs) {
      const len = sl * kw, ex = hx + Math.cos(ang) * len, ey = hy + Math.sin(ang) * len;
      const seg = box(len, sth * Math.sqrt(kw), stw, tm, (hx + ex) / 2, (hy + ey) / 2, 0);
      seg.rotation.z = ang;
      pivot.add(seg);
      hx = ex - Math.cos(ang) * len * 0.08; hy = ey - Math.sin(ang) * len * 0.08;
    }
    grp.add(pivot);
  }
  // 正脊与两端吻兽
  const rl = w * ((opt && opt.ridge) || 0.42);
  grp.add(box(rl, 0.5, 0.62, tm, 0, 1.05 + h + 0.1, 0));
  for (const sx of [-1, 1]) {
    const end = box(0.55, 1.5, 0.6, tm, sx * rl * 0.5, 1.05 + h + 0.7, 0);
    end.rotation.z = -sx * 0.32;
    grp.add(end);
  }
  return grp;
}
function archShellGeo(width, height, depth, thick, skew) {
  const hw = width / 2;
  const s = new THREE.Shape();
  if (!skew) {
    s.moveTo(-hw, 0);
    s.quadraticCurveTo(-hw * 0.55, height * 1.06, 0, height);
    s.quadraticCurveTo(hw * 0.62, height * 0.94, hw, 0);
    s.lineTo(hw - 0.3, 0);
    s.quadraticCurveTo(hw * 0.6, height * 0.94 - thick * 1.7, 0, height - thick);
    s.quadraticCurveTo(-hw * 0.55, height * 1.06 - thick * 1.7, -hw + 0.3, 0);
  } else {
    // 非对称波浪壳（恐龙博物馆老馆：左高右低）
    s.moveTo(-hw, 0);
    s.bezierCurveTo(-hw * 0.85, height * 0.72, -hw * 0.25, height * 1.08, hw * 0.1, height * 0.86);
    s.quadraticCurveTo(hw * 0.5, height * 0.62, hw, 0.4);
    s.lineTo(hw - 0.5, 0.4);
    s.quadraticCurveTo(hw * 0.48, height * 0.62 - thick * 1.7, hw * 0.1, height * 0.86 - thick);
    s.bezierCurveTo(-hw * 0.25, height * 1.08 - thick * 1.7, -hw * 0.85, height * 0.72 - thick * 1.2, -hw + 0.4, 0);
  }
  s.closePath();
  const geo = new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: false, curveSegments: 12 });
  geo.translate(0, 0, -depth / 2);
  return geo;
}
function doubleLambert(color, emissive, intensity) {
  const m = new THREE.MeshLambertMaterial({ color, emissive: emissive || 0x000000, emissiveIntensity: intensity || 1, side: THREE.DoubleSide });
  if (emissive) glowRefs.push({ mat: m, base: new THREE.Color(emissive), kind: 'lamp', baseI: intensity || 0 });
  return m;
}

// ---------------------------------------------------------------------
//  盐业历史博物馆（西秦会馆）：重檐门楼 + 石狮红栏 + 院落两厢与正殿
// ---------------------------------------------------------------------
function buildLandmarkSalt(lm) {
  const g = new THREE.Group();
  const stone = lambert(0x9d9a92), stoneL = lambert(0xc7c1b3), red = lambert(0xa83a2c);
  const tile = lambert(0x23262c), trim = lambert(0x8a6c34), wood = lambert(0x4a3227);
  const gold = lambert(0xe0aa3e, 0x7a5310, 0.55), wallW = lambert(0xe2dccf);
  const black = lambert(0x1b1a1c);
  // 台基与台阶
  g.add(box(86, 1.6, 50, stone, 0, 0.8, 0));
  g.add(box(30, 0.8, 6, stoneL, 0, 1.0, 27));
  g.add(box(26, 0.8, 4, stoneL, 0, 1.6, 25));
  // ----- 门楼（山门）-----
  const gz = 18; // 门楼中心 z
  // 前后两排红柱
  for (const zz of [gz - 4, gz + 4]) {
    for (const xx of [-17, -10, -4, 4, 10, 17]) g.add(cyl(0.62, 0.7, 15, 10, red, xx, 1.6 + 7.5, zz));
  }
  // 门墙与门窗
  g.add(box(32, 11.5, 1.6, wood, 0, 1.6 + 5.75, gz));
  // 三个门洞：中门大、两侧小（白石门框 + 深色门扇）
  g.add(box(7.2, 8.2, 1.9, stoneL, 0, 1.6 + 4.1, gz + 0.1));
  g.add(box(5.2, 7.0, 2.0, black, 0, 1.6 + 3.5, gz + 0.15));
  for (const s of [-1, 1]) {
    g.add(box(4.6, 6.4, 1.9, stoneL, s * 11, 1.6 + 3.2, gz + 0.1));
    g.add(box(3.1, 5.4, 2.0, black, s * 11, 1.6 + 2.7, gz + 0.15));
    // 侧间白粉墙 + 木格窗
    g.add(box(5.2, 8.8, 2.0, wallW, s * 18.6, 1.6 + 4.4, gz + 0.1));
    g.add(box(3.2, 3.0, 2.1, wood, s * 18.6, 1.6 + 5.6, gz + 0.16));
  }
  // 金色匾额与雕花金饰
  g.add(box(15.5, 3.4, 0.5, gold, 0, 1.6 + 10.6, gz + 1.15));
  g.add(box(14.2, 2.5, 0.55, black, 0, 1.6 + 10.6, gz + 1.2));
  const plaque = signPlane('自贡市盐业历史博物馆', null, 13.5, 2.4, '#141416', '#f4cf6a');
  plaque.position.set(0, 1.6 + 10.6, gz + 1.55); g.add(plaque);
  for (const s of [-1, 1]) {
    for (const xx of [10, 17]) {
      const med = cyl(1.05, 1.05, 0.3, 16, gold, s * xx, 1.6 + 8.3, gz + 1.0);
      med.rotation.x = Math.PI / 2; g.add(med);
    }
  }
  // 三重檐屋顶：门楼正中最高，两侧逐级跌落（V3.6：金褐色脊饰 + 增大的弧形翘角 + 檐下金色雕花额枋）
  const r1 = makeChineseRoof(36, 15, 4.2, tile, trim, { corner: 1.25 }); r1.position.set(0, 1.6 + 13.0, gz); g.add(r1);
  g.add(box(33, 0.7, 0.5, gold, 0, 1.6 + 12.7, gz + 7.4));
  g.add(box(20, 3.4, 9, wood, 0, 1.6 + 16.6, gz));
  g.add(box(24, 0.6, 0.45, gold, 0, 1.6 + 17.9, gz + 4.6));
  const r2 = makeChineseRoof(24, 12, 4.4, tile, trim, { corner: 1.35 }); r2.position.set(0, 1.6 + 18.2, gz); g.add(r2);
  g.add(box(11, 3.0, 6, wood, 0, 1.6 + 21.8, gz));
  g.add(box(11.4, 0.55, 0.4, gold, 0, 1.6 + 23.05, gz + 3.0));
  const r3 = makeChineseRoof(14, 9, 4.6, tile, trim, { corner: 1.4 }); r3.position.set(0, 1.6 + 23.2, gz); g.add(r3);
  // 两侧跌落的翼檐
  for (const s of [-1, 1]) {
    g.add(box(9, 3.0, 7, wood, s * 20.5, 1.6 + 13.0, gz));
    const rs = makeChineseRoof(11, 10, 3.2, tile, trim, { corner: 1.1 }); rs.position.set(s * 20.5, 1.6 + 14.2, gz); g.add(rs);
    g.add(box(5, 2.6, 6, wood, s * 26.5, 1.6 + 11.2, gz));
    const ro = makeChineseRoof(7, 9, 2.6, tile, trim, { corner: 1.0 }); ro.position.set(s * 26.5, 1.6 + 12.2, gz); g.add(ro);
  }
  // 檐下红灯笼
  for (const xx of [-13, -6.5, 6.5, 13]) {
    const lan = new THREE.Mesh(new THREE.SphereGeometry(1.15, 12, 10), lambert(0xe23a2a, 0xd42a1c, 1.4));
    lan.scale.y = 0.85; lan.position.set(xx, 1.6 + 12.6, gz + 6.4); g.add(lan);
    g.add(cyl(0.08, 0.08, 1.0, 5, gold, xx, 1.6 + 13.8, gz + 6.4));
  }
  // 门前石狮一对
  const lz = gz + 10.2;
  for (const s of [-1, 1]) {
    const lx = s * 11.5;
    g.add(box(3.0, 1.8, 4.2, stone, lx, 1.6 + 0.9, lz));
    const lion = lambert(0xbcb29c);
    g.add(box(1.9, 2.4, 2.9, lion, lx, 1.6 + 3.0, lz - 0.2));
    const head = new THREE.Mesh(new THREE.SphereGeometry(1.25, 12, 10), lion); head.position.set(lx, 1.6 + 4.7, lz + 1.1); g.add(head);
    const mane = new THREE.Mesh(new THREE.SphereGeometry(1.42, 10, 8), lion); mane.position.set(lx, 1.6 + 4.5, lz + 0.55); mane.scale.set(1.05, 1.1, 0.8); g.add(mane);
    for (const p of [-1, 1]) g.add(box(0.62, 1.3, 1.1, lion, lx + p * 0.62, 1.6 + 2.6, lz + 1.25));
    const pearl = new THREE.Mesh(new THREE.SphereGeometry(0.45, 8, 8), gold); pearl.position.set(lx, 1.6 + 5.1, lz + 2.25); g.add(pearl);
  }
  // 红色栅栏
  for (const s of [-1, 1]) {
    for (let i = 0; i < 4; i++) {
      const px = s * (7.2 + i * 3.6);
      g.add(box(0.34, 1.9, 0.34, red, px, 1.6 + 0.95, lz + 3.2));
    }
    g.add(box(12.2, 0.22, 0.22, red, s * 12.6, 1.6 + 1.7, lz + 3.2));
    g.add(box(12.2, 0.22, 0.22, red, s * 12.6, 1.6 + 0.8, lz + 3.2));
  }
  // ----- 院落两厢与正殿 -----
  for (const s of [-1, 1]) {
    g.add(box(11, 8.2, 30, wallW, s * 33, 1.6 + 4.1, 2));
    const wr = makeChineseRoof(15, 32, 3.8, tile, trim, { corner: 0.7, ridge: 0.75 }); wr.position.set(s * 33, 1.6 + 8.2, 2); g.add(wr);
    for (let i = 0; i < 5; i++) g.add(cyl(0.45, 0.5, 8.0, 8, red, s * 26.5, 1.6 + 4.0, -10 + i * 6));
  }
  g.add(box(44, 11, 16, wallW, 0, 1.6 + 5.5, -20));
  g.add(box(36, 8, 1.6, wood, 0, 1.6 + 5.2, -12.2));
  const rr1 = makeChineseRoof(50, 22, 5.2, tile, trim, { corner: 1.05 }); rr1.position.set(0, 1.6 + 11.0, -20); g.add(rr1);
  g.add(box(26, 3.6, 10, wood, 0, 1.6 + 16.4, -20));
  const rr2 = makeChineseRoof(30, 14, 4.6, tile, trim, { corner: 1.1 }); rr2.position.set(0, 1.6 + 18.2, -20); g.add(rr2);
  for (const s of [-1, 1]) {
    const lan = new THREE.Mesh(new THREE.SphereGeometry(1.1, 10, 8), lambert(0xe23a2a, 0xd42a1c, 1.4));
    lan.scale.y = 0.85; lan.position.set(s * 8, 1.6 + 10.4, -11.0); g.add(lan);
  }
  const sign = makeSign('盐业历史博物馆', '西秦会馆 · 清乾隆元年', 38, 9.5, 'rgba(20,14,10,.94)', '#f4c552');
  sign.position.set(0, 36, 18); g.add(sign);
  addLandmarkBase(lm, g);
}

// ---------------------------------------------------------------------
//  燊海井：木制天车（A 字井架）+ 井棚 + 大车 + 盐锅灶房
// ---------------------------------------------------------------------
function buildLandmarkShenhai(lm) {
  const g = new THREE.Group();
  const woodD = lambert(0x54361f), woodM = lambert(0x7a5330), woodL = lambert(0x99714a);
  const roofT = lambert(0x38352f), stone = lambert(0x9a9488), iron = lambert(0x2f3135);
  const red = lambert(0xc23a28, 0xb02f1e, 0.9);
  // 石砌台基
  g.add(cyl(26, 27.5, 1.4, 24, stone, 0, 0.7, 0));
  g.add(box(14, 0.9, 10, lambert(0xa8a296), 0, 0.65, 26));
  const Y0 = 1.4;
  // ----- 井棚（木构敞厅，双坡瓦顶）-----
  const shedH = 7.6, sx = 17, sz = 6.2, rows = 7;
  for (let i = 0; i < rows; i++) {
    const px = -sx + (i / (rows - 1)) * sx * 2;
    for (const zz of [-sz, sz]) {
      g.add(cyl(0.3, 0.36, shedH, 7, woodD, px, Y0 + shedH / 2, zz));
      g.add(box(0.9, 0.5, 0.9, stone, px, Y0 + 0.25, zz));
    }
  }
  // 前后檐枋与横向梁
  for (const zz of [-sz, sz]) g.add(box(sx * 2 + 2.4, 0.42, 0.42, woodM, 0, Y0 + shedH, zz));
  for (let i = 0; i < rows; i++) {
    const px = -sx + (i / (rows - 1)) * sx * 2;
    g.add(box(0.34, 0.34, sz * 2 + 1.0, woodD, px, Y0 + shedH + 0.25, 0));
  }
  // 双坡屋面（两片斜板）
  const slopeLen = Math.hypot(sz + 1.6, 4.2), slopeAng = Math.atan2(4.2, sz + 1.6);
  for (const s of [-1, 1]) {
    const slab = box(sx * 2 + 4.6, 0.4, slopeLen, roofT, 0, 0, 0);
    slab.position.set(0, Y0 + shedH + 0.4 + 2.1, s * (sz + 1.6) / 2);
    slab.rotation.x = s * (Math.PI / 2 - slopeAng);
    g.add(slab);
  }
  g.add(box(sx * 2 + 4.8, 0.48, 0.48, woodD, 0, Y0 + shedH + 4.52, 0));
  for (const s of [-1, 1]) {
    // 山墙斜撑
    beamBetween(g, -sx - 0.4, Y0 + shedH, s * sz, -sx - 0.4, Y0 + shedH + 4.1, 0, 0.3, woodD);
    beamBetween(g, sx + 0.4, Y0 + shedH, s * sz, sx + 0.4, Y0 + shedH + 4.1, 0, 0.3, woodD);
  }
  // 井棚内：大车（卷扬木轮）+ 井口
  const drum = cyl(1.7, 1.7, 7.5, 14, woodM, 0, Y0 + 5.6, -3.2); drum.rotation.z = Math.PI / 2; g.add(drum);
  for (const s of [-1, 1]) {
    g.add(cyl(0.28, 0.28, 5.4, 8, woodD, s * 4.4, Y0 + 2.7, -3.2));
    for (let k = 0; k < 4; k++) { const sp = box(0.2, 4.0, 0.2, woodD, s * 4.9, Y0 + 5.6, -3.2); sp.rotation.x = k * Math.PI / 4; g.add(sp); }
  }
  g.add(cyl(1.0, 1.0, 0.5, 12, iron, 0, Y0 + 0.2, 0));
  // 横幅标语与红灯笼
  g.add(box(9, 0.9, 0.16, red, 0, Y0 + shedH - 1.1, sz + 0.35));
  for (const xx of [-10, 10]) {
    const lan = new THREE.Mesh(new THREE.SphereGeometry(1.15, 12, 10), lambert(0xe23a2a, 0xd42a1c, 1.4));
    lan.scale.y = 0.85; lan.position.set(xx, Y0 + shedH - 1.6, sz + 0.7); g.add(lan);
  }
  // ----- 天车：四组向内收分的圆木束 + 多层横箍 + 顶部天轮 -----
  const TH = 34, topY = Y0 + TH + 1.0;
  const rb = 5.6, rt = 0.85;
  const legs = [1, 2, 3, 4].map((i) => (i * Math.PI / 2) + Math.PI / 4);
  const radAt = (t) => lerp(rb, rt, Math.pow(t, 0.82));
  for (const a of legs) {
    const ca = Math.cos(a), sa = Math.sin(a);
    let prev = null;
    for (let k = 0; k <= 8; k++) {
      const t = k / 8;
      const rr = radAt(t);
      const p = [ca * rr, Y0 + TH * t, sa * rr];
      if (prev) cylBetween(g, prev[0], prev[1], prev[2], p[0], p[1], p[2], 0.56, 0.42, woodD, 7);
      // 绑扎绳箍
      if (k > 0 && k % 2 === 0) {
        const band = cyl(0.62, 0.62, 0.55, 8, woodL, p[0], p[1], p[2]);
        g.add(band);
      }
      prev = p;
    }
  }
  // 横撑（每层把相邻两根主腿连成方框）
  for (const t of [0.16, 0.27, 0.38, 0.49, 0.60, 0.71, 0.82, 0.92]) {
    const rr = radAt(t), y = Y0 + TH * t;
    const pts = legs.map((a) => [Math.cos(a) * rr, y, Math.sin(a) * rr]);
    for (let i = 0; i < 4; i++) {
      const p1 = pts[i], p2 = pts[(i + 1) % 4];
      beamBetween(g, p1[0], p1[1], p1[2], p2[0], p2[1], p2[2], 0.36, woodM);
    }
  }
  // 斜撑（X 形）
  for (const [t1, t2] of [[0.16, 0.27], [0.38, 0.49], [0.60, 0.71], [0.82, 0.92]]) {
    const r1 = radAt(t1), r2 = radAt(t2), y1 = Y0 + TH * t1, y2 = Y0 + TH * t2;
    for (let i = 0; i < 4; i++) {
      const a1 = legs[i], a2 = legs[(i + 1) % 4];
      beamBetween(g, Math.cos(a1) * r1, y1, Math.sin(a1) * r1, Math.cos(a2) * r2, y2, Math.sin(a2) * r2, 0.22, woodD);
    }
  }
  // 顶部平台 + 天轮
  g.add(box(2.6, 0.4, 2.6, woodM, 0, topY + 0.2, 0));
  const wheel1 = new THREE.Mesh(new THREE.TorusGeometry(0.95, 0.16, 6, 16), iron); wheel1.position.set(0, topY + 1.2, 0); wheel1.rotation.y = 0; g.add(wheel1);
  const wheel2 = new THREE.Mesh(new THREE.TorusGeometry(0.62, 0.13, 6, 14), iron); wheel2.position.set(0, topY + 1.85, 0.1); g.add(wheel2);
  g.add(cyl(0.12, 0.12, 2.6, 6, iron, 0, topY + 1.6, 0));
  // 顶部拉向四方的缆绳（地锚）
  const anchorR = 34;
  for (const a of legs) {
    const ca = Math.cos(a), sa = Math.sin(a);
    beamBetween(g, ca * rt, topY + 0.5, sa * rt, ca * anchorR, Y0, sa * anchorR * 0.85, 0.11, iron);
  }
  beamBetween(g, 0, topY, 0, 0, Y0 + 2.4, 0, 0.16, iron);
  // ----- 灶房：一排盐锅 + 砖灶 -----
  const stove = lambert(0x8a6a52), panM = lambert(0x33363a);
  g.add(box(18, 2.4, 6.2, stove, -24, Y0 + 1.2, 2));
  for (let i = 0; i < 4; i++) {
    const px = -30 + i * 4;
    g.add(cyl(2.0, 1.7, 1.1, 14, panM, px, Y0 + 2.95, 2));
    const rim = new THREE.Mesh(new THREE.TorusGeometry(2.0, 0.16, 6, 16), panM); rim.rotation.x = Math.PI / 2; rim.position.set(px, Y0 + 3.5, 2); g.add(rim);
  }
  for (let i = 0; i < 3; i++) g.add(cyl(0.35, 0.35, 5.5, 8, stove, -30 + i * 6, Y0 + 5.2, -0.4));
  // 高烟囱
  g.add(cyl(0.75, 1.0, 16, 10, lambert(0x6b6259), 13, Y0 + 8, -9));
  const sign = makeSign('燊海井', '盐井深钻汲制技艺 · 1835', 28, 7.4, 'rgba(30,18,10,.94)', '#ffc552');
  sign.position.set(0, Y0 + TH + 9, 0); g.add(sign);
  addLandmarkBase(lm, g);
}

// ---------------------------------------------------------------------
//  自贡恐龙博物馆：老馆波浪石壳 + 新馆白色“恐龙蛋”双穹顶
// ---------------------------------------------------------------------
function buildLandmarkDinoMuseum(lm) {
  const g = new THREE.Group();
  const stone = lambert(0xc9bfa8), stoneL = lambert(0xded6c2), shellM = doubleLambert(0xbcae92);
  const concrete = lambert(0x8e8a80), glassM = lambert(0x3c5f7c, 0x16334c, 0.55), white = doubleLambert(0xf0ede4);
  // 广场与水池
  g.add(box(128, 0.6, 76, concrete, 0, 0.3, 6));
  g.add(box(60, 0.34, 12, lambert(0x3e6c8e, 0x12324c, 0.4), 0, 0.62, 38));
  g.add(box(60.6, 0.5, 12.6, lambert(0xb5afa2), 0, 0.4, 38));
  // ----- 老馆：长条基座 + 石质拱廊 + 非对称波浪壳体 -----
  g.add(box(82, 8.6, 26, stoneL, -2, 4.3, -8));
  for (let i = 0; i < 7; i++) {
    const ax = -34 + i * 10.5;
    g.add(box(6.2, 6.0, 1.2, lambert(0x4a463f), ax, 3.2, 5.3));
    const archTop = new THREE.Mesh(new THREE.CylinderGeometry(3.1, 3.1, 1.2, 14, 1, false, 0, Math.PI), lambert(0x4a463f));
    archTop.rotation.set(Math.PI / 2, 0, Math.PI / 2); archTop.position.set(ax, 6.2, 5.3); g.add(archTop);
  }
  // 屋顶横向采光带
  g.add(box(70, 0.5, 2.6, glassM, -2, 9.4, -2));
  // 壳体（左高右低波峰）
  const shell = new THREE.Mesh(archShellGeo(34, 17, 86, 1.6, true), shellM);
  shell.rotation.y = Math.PI / 2; shell.position.set(-2, 8.4, -8);
  g.add(shell);
  // 壳体上的圆形“窗眼”与脊线
  for (let i = 0; i < 4; i++) {
    const eye = new THREE.Mesh(new THREE.TorusGeometry(2.1, 0.34, 6, 18), lambert(0xf2ead8));
    eye.position.set(-28 + i * 17, 19.2, -8 + 3.5); eye.rotation.x = -0.2; eye.rotation.y = 0.3; g.add(eye);
  }
  // 檐下廊柱：一排粗石柱托住出挑的壳体檐口
  for (let i = 0; i <= 6; i++) g.add(cyl(0.85, 0.95, 8.6, 10, stone, -36 + i * 12, 4.6, 6.2));
  for (let i = 0; i <= 6; i++) g.add(box(2.4, 0.7, 2.4, stoneL, -36 + i * 12, 9.3, 6.2));
  // 老馆左侧高耸的弧墙
  g.add(box(12, 15, 20, stone, -46, 5.2, -8));
  const crest = new THREE.Mesh(archShellGeo(22, 12, 22, 1.4, true), shellM);
  crest.position.set(-48, 12.6, -8); crest.rotation.y = Math.PI / 2; g.add(crest);
  // ----- 新馆：两枚白色“蛋壳”穹顶（偏右前方）-----
  const domeGrp = new THREE.Group(); domeGrp.position.set(44, 0, 14);
  for (const [dx, dz, sc, scz] of [[0, 0, 1.0, 0.86], [1.05, 0.62, 0.86, 0.8]]) {
    const base = new THREE.Mesh(new THREE.CylinderGeometry(15.5 * sc, 16.4 * sc, 2.2, 28), lambert(0xc9c4b8));
    base.position.set(dx * 12, 1.5, dz * 10); base.scale.z = scz; domeGrp.add(base);
    const dome = new THREE.Mesh(new THREE.SphereGeometry(15.2 * sc, 30, 16, 0, TAU, 0, Math.PI / 2), white);
    dome.scale.set(1.02, 1.05, scz); dome.position.set(dx * 12, 2.6, dz * 10); domeGrp.add(dome);
    // 蛋壳裂缝：斜向玻璃带
    const slit = box(30 * sc, 1.2, 1.1, glassM, dx * 12, 8.5 * sc, dz * 10 + 14.6 * sc * scz);
    slit.rotation.z = 0.42; domeGrp.add(slit);
    const crown = new THREE.Mesh(new THREE.TorusGeometry(2.6 * sc, 0.4, 6, 18), lambert(0xe2ded2));
    crown.rotation.x = Math.PI / 2; crown.position.set(dx * 12, 2.6 + 15.2 * 1.05 * sc, dz * 10); domeGrp.add(crown);
  }
  const atrium = box(9, 6.5, 4, glassM, 6.2, 5.4, 8.2); domeGrp.add(atrium);
  domeGrp.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  g.add(domeGrp);
  // ----- 门前：恐龙蛋化石雕塑 + 霸王龙铜像 -----
  const eggPed = box(9, 1.6, 9, concrete, -30, 0.8, 30); g.add(eggPed);
  const egg = new THREE.Mesh(new THREE.SphereGeometry(3.6, 20, 16), lambert(0x5c4a3a)); egg.scale.set(1.05, 0.98, 1.05); egg.position.set(-30, 5.6, 30); g.add(egg);
  const crack1 = box(3.4, 0.5, 0.5, lambert(0xcaa25e, 0x7a5a20, 0.3), -30, 5.9, 33.4); crack1.rotation.z = 0.5; g.add(crack1);
  const crack2 = box(2.8, 0.45, 0.45, lambert(0xcaa25e, 0x7a5a20, 0.3), -28.6, 4.8, 33.2); crack2.rotation.z = -0.7; g.add(crack2);
  const statue = makeDinoModel(0x8a5a34, 0xb98a5c, true);
  statue.scale.set(2.0, 2.0, 2.0); statue.position.set(-4, 0.5, 30); statue.rotation.y = Math.PI; g.add(statue);
  const sign = makeSign('自贡恐龙博物馆', '大山铺恐龙化石群 · ZIGONG DINOSAUR MUSEUM', 48, 12, 'rgba(18,32,52,.92)', '#ffbc34');
  sign.position.set(-6, 32, 0); g.add(sign);
  addLandmarkBase(lm, g);
}

// ---------------------------------------------------------------------
//  方特恐龙王国：流线塔群 + 双长颈龙 + 入口长廊
// ---------------------------------------------------------------------
function buildLandmarkFangte(lm) {
  const g = new THREE.Group();
  const white = lambert(0xf1f2ef), teal = lambert(0x2fb7b0, 0x0e5e5a, 0.4), blue = lambert(0x3f6fd8, 0x16357a, 0.4);
  const purple = lambert(0x8a5fd0, 0x3e2670, 0.4), yellow = lambert(0xf2c23c, 0x8a650e, 0.4), grey = lambert(0xb9bdbf);
  const dinoM = lambert(0xa8763d), dinoB = lambert(0xd6b078);
  // 广场
  g.add(box(132, 0.8, 70, lambert(0xd6cfc3), 0, 0.4, 6));
  // 叠环塔：白色底盘 + 蓝/紫/黄环带 + 穹顶 + 尖顶
  const ringTower = (x, z, r, levels, capCol, spire) => {
    let y = 0.8;
    g.add(cyl(r * 1.15, r * 1.25, 3.2, 18, grey, x, y + 1.6, z)); y += 3.2;
    for (let i = 0; i < levels; i++) {
      const rr = r * (1.0 - i * 0.07);
      const hBody = 3.0;
      g.add(cyl(rr * 0.94, rr * 0.94, hBody, 18, white, x, y + hBody / 2, z)); y += hBody;
      const bandMat = i % 3 === 0 ? teal : (i % 3 === 1 ? blue : purple);
      g.add(cyl(rr * 1.22, rr * 1.25, 0.85, 18, i === levels - 1 ? yellow : bandMat, x, y + 0.42, z)); y += 0.9;
    }
    const cap = new THREE.Mesh(new THREE.SphereGeometry(r * 0.86, 16, 10, 0, TAU, 0, Math.PI / 2), capCol || purple);
    cap.position.set(x, y, z); g.add(cap);
    if (spire) { g.add(cyl(0.12, 0.3, spire, 6, grey, x, y + r * 0.86 + spire / 2, z)); }
    return y;
  };
  ringTower(-30, 2, 8.2, 4, purple, 6);
  ringTower(30, 2, 8.2, 4, blue, 6);
  ringTower(-14, 6, 5.6, 3, teal, 4);
  ringTower(14, 6, 5.6, 3, purple, 4);
  ringTower(-46, -8, 6.4, 3, blue, 5);
  ringTower(46, -8, 6.4, 3, teal, 5);
  // 中央门楼与红色标志牌
  g.add(box(24, 12.5, 9, white, 0, 0.8 + 6.25, 6));
  g.add(box(26, 1.2, 10, teal, 0, 0.8 + 12.9, 6));
  g.add(box(12, 8.5, 1.0, blue, 0, 0.8 + 5.0, 11));
  g.add(box(12, 8.5, 1.0, blue, 0, 0.8 + 5.0, 1));
  const portal = signPlane('方特恐龙王国', 'FANGTE DINO KINGDOM', 20, 4.4, '#e23b2a', '#ffffff');
  portal.position.set(0, 0.8 + 15.2, 9.2); g.add(portal);
  // 前方白色柱廊雨棚
  g.add(box(64, 1.0, 11, white, 0, 0.8 + 8.2, 20));
  g.add(box(64.4, 0.5, 1.4, teal, 0, 0.8 + 8.9, 25.4));
  for (let i = 0; i < 9; i++) {
    const cx = -32 + i * 8;
    g.add(cyl(0.55, 0.7, 8.2, 10, white, cx, 0.8 + 4.1, 25.0));
  }
  // 两只长颈龙（腕龙）分立门楼两侧
  const longNeck = (x, z, rotY, rotZ) => {
    const d = new THREE.Group();
    const body = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 12), dinoM); body.scale.set(4.6, 4.0, 7.4); body.position.set(0, 10, 0); d.add(body);
    const belly = new THREE.Mesh(new THREE.SphereGeometry(1, 14, 10), dinoB); belly.scale.set(3.6, 2.8, 5.6); belly.position.set(0, 8.6, 0.4); d.add(belly);
    for (const [lx, lz] of [[-2.8, 4.0], [2.8, 4.0], [-2.8, -4.0], [2.8, -4.0]]) d.add(cyl(1.7, 2.2, 9.5, 10, dinoM, lx, 4.75, lz));
    for (let i = 0; i < 5; i++) { const seg = cyl(1.7 - i * 0.28, 2.0 - i * 0.28, 5.2, 9, dinoM, 0, 9.6 - i * 0.55, -8 - i * 4.4); seg.rotation.x = -0.2 - i * 0.09; d.add(seg); }
    // 颈：沿曲线逐节变细
    let px = 0, py = 13.5, pz = 5.2;
    for (let i = 0; i < 9; i++) {
      const t = (i + 1) / 9;
      const nx = 0, ny = 13.5 + t * 27 + Math.sin(t * 2.2) * 2.5, nz = 5.2 + t * 9.5 - Math.sin(t * 2.6) * 3.0;
      const r1 = 2.5 - i * 0.17, r2 = 2.5 - (i + 1) * 0.17;
      cylBetween(d, px, py, pz, nx, ny, nz, r1, r2, dinoM, 10);
      px = nx; py = ny; pz = nz;
    }
    const head = new THREE.Mesh(new THREE.SphereGeometry(1, 12, 10), dinoM); head.scale.set(1.5, 1.4, 3.0); head.position.set(px, py + 0.4, pz + 1.6); d.add(head);
    d.position.set(x, 0.8, z); d.rotation.y = rotY; d.rotation.z = rotZ;
    g.add(d);
  };
  longNeck(-42, 22, 0.42, 0.34);
  longNeck(42, 22, -0.42, -0.34);
  const statue = makeDinoModel(0xff8a3c, 0xffd166, true);
  statue.scale.set(2.0, 2.0, 2.0); statue.position.set(0, 0.8, 38); statue.rotation.y = Math.PI; g.add(statue);
  const sign = makeSign('方特恐龙王国', '自贡方特 · 恐龙主题乐园', 44, 11, 'rgba(36,20,60,.92)', '#ffd166');
  sign.position.set(0, 44, 4); g.add(sign);
  addLandmarkBase(lm, g);
}

// ---------------------------------------------------------------------
//  中华彩灯大世界：鎏金三重檐门楼 + 走马大灯鼓 + 万灯环绕
// ---------------------------------------------------------------------
function buildLandmarkLanternWorld(lm) {
  const g = new THREE.Group();
  const red = lambert(0xc0271c, 0x9a1c12, 0.9), gold = lambert(0xe0a92e, 0xb47a14, 1.25), goldT = lambert(0xd9a02a, 0x8a5c0c, 0.55);
  const dark = lambert(0x2c1712), cream = lambert(0xf1e3c2);
  g.add(box(122, 1.2, 46, lambert(0x5a2a22), 0, 0.6, 2));
  g.add(box(30, 1.6, 8, goldT, 0, 1.4, 25));
  // 中央主门楼
  g.add(box(30, 17, 13, red, 0, 1.2 + 8.5, 0));
  g.add(box(11, 12, 13.4, dark, 0, 1.2 + 6, 0));
  for (const s of [-1, 1]) g.add(box(5.5, 12, 13.4, gold, s * 9.5, 1.2 + 6, 0));
  // 鎏金多重檐
  const t1 = makeChineseRoof(36, 18, 5.0, goldT, gold, { corner: 1.2 }); t1.position.set(0, 1.2 + 17.4, 0); g.add(t1);
  g.add(box(22, 8.6, 10, red, 0, 1.2 + 24.6, 0));
  for (const s of [-1, 1]) g.add(box(2.2, 8.6, 10.2, gold, s * 7.5, 1.2 + 24.6, 0));
  const t2 = makeChineseRoof(27, 14, 4.8, goldT, gold, { corner: 1.2 }); t2.position.set(0, 1.2 + 28.6, 0); g.add(t2);
  g.add(box(12, 6.4, 7.5, red, 0, 1.2 + 35.0, 0));
  for (const s of [-1, 1]) g.add(box(1.6, 6.4, 7.6, gold, s * 4.4, 1.2 + 35.0, 0));
  const t3 = makeChineseRoof(16, 10, 4.6, goldT, gold, { corner: 1.15 }); t3.position.set(0, 1.2 + 38.0, 0); g.add(t3);
  g.add(cyl(0.3, 0.9, 4.0, 8, gold, 0, 1.2 + 47.6, 0));
  const orb = new THREE.Mesh(new THREE.SphereGeometry(1.3, 14, 12), lambert(0xffe27a, 0xffc23a, 1.6)); orb.position.set(0, 1.2 + 50.2, 0); g.add(orb);
  // 鎏光门匾
  const plaque = signPlane('中国·自贡 中华彩灯大世界', 'CHINESE LANTERN WORLD', 26, 5.6, 'rgba(120,18,12,.95)', '#ffd76a');
  plaque.position.set(0, 1.2 + 14.2, 8.2); g.add(plaque);
  // 两侧递降楼阁
  for (const s of [-1, 1]) {
    const levels = [[27, 17.5, 10, 4.6], [42, 13.5, 8.5, 4.0], [54.5, 10.5, 7, 3.4]];
    for (const [dx, bh, bw, bd] of levels) {
      g.add(box(bw, bh, bd, red, s * dx, 1.2 + bh / 2, 0));
      for (const k of [-1, 1]) g.add(box(1.5, bh, bd + 0.2, gold, s * dx + k * bw * 0.36, 1.2 + bh / 2, 0));
      const rf = makeChineseRoof(bw + 4.5, bd + 4.0, 3.6, goldT, gold, { corner: 1.0 });
      rf.position.set(s * dx, 1.2 + bh, 0); g.add(rf);
    }
  }
  // 门前“走马大灯”：两座巨型红灯笼鼓
  for (const s of [-1, 1]) {
    const lx = s * 15, lz = 17;
    g.add(cyl(0.9, 1.1, 4.5, 10, gold, lx, 1.2 + 2.25, lz));
    g.add(cyl(4.6, 4.6, 8.2, 20, lambert(0xe23424, 0xd42216, 1.5), lx, 1.2 + 8.6, lz));
    for (const yy of [4.5, 8.6, 12.7]) g.add(cyl(4.75, 4.75, 0.5, 20, gold, lx, 1.2 + yy - 0.0, lz));
    g.add(cyl(2.4, 4.1, 1.4, 18, gold, lx, 1.2 + 13.5, lz));
    g.add(cyl(2.4, 4.1, 1.4, 18, gold, lx, 1.2 + 3.7, lz));
    const tassel = cyl(0.25, 0.25, 2.2, 6, red, lx, 1.2 + 2.0 - 1.6, lz);
    g.add(tassel);
  }
  // 万灯环绕：彩色发光灯球
  const cols = [0xff6b5a, 0xffd166, 0x6bf0c8, 0x7aa8ff, 0xff86c8, 0xffffff];
  for (let i = 0; i < 22; i++) {
    const a = (i / 22) * TAU + 0.15, rr = 52 + (i % 3) * 5;
    const px = Math.cos(a) * rr, pz = Math.sin(a) * rr * 0.55 + 2;
    const c = cols[i % cols.length];
    const hgt = 6 + (i % 4) * 2.6;
    g.add(cyl(0.18, 0.24, hgt, 6, gold, px, 1.2 + hgt / 2, pz));
    const lan = new THREE.Mesh(new THREE.SphereGeometry(2.0 + (i % 3) * 0.4, 12, 10), lambert(c, c, 1.5));
    lan.scale.y = 0.85; lan.position.set(px, 1.2 + hgt + 1.6, pz); g.add(lan);
  }
  const sign = makeSign('中华彩灯大世界', '天下第一灯 · 自贡国际恐龙灯会', 46, 11.5, 'rgba(70,12,18,.92)', '#ffbc34');
  sign.position.set(0, 61, 0); g.add(sign);
  addLandmarkBase(lm, g);
}

// ---------------------------------------------------------------------
//  南湖体育中心：椭圆体育场 + 红跑道绿茵场 + 白色膜结构屋盖
// ---------------------------------------------------------------------
function buildLandmarkNanhu(lm) {
  const g = new THREE.Group();
  // ---- 场地贴图（中央球场 + 塑胶跑道）----
  const c = makeCanvas(512, 512), x = c.getContext('2d');
  x.fillStyle = '#b33a2c'; x.fillRect(0, 0, 512, 512);
  x.strokeStyle = 'rgba(255,255,255,.55)'; x.lineWidth = 2;
  for (let r = 150; r <= 244; r += 16) { x.beginPath(); x.ellipse(256, 256, r * 1.32, r, 0, 0, Math.PI * 2); x.stroke(); }
  // 内场草坪（椭圆）
  x.save(); x.beginPath(); x.ellipse(256, 256, 190, 144, 0, 0, Math.PI * 2); x.clip();
  for (let i = 0; i < 12; i++) { x.fillStyle = i % 2 ? '#4f9c4c' : '#58a854'; x.fillRect(i * 44, 60, 44, 400); }
  x.strokeStyle = '#f2f4ee'; x.lineWidth = 3; x.strokeRect(110, 168, 292, 176);
  x.beginPath(); x.moveTo(256, 168); x.lineTo(256, 344); x.stroke();
  x.beginPath(); x.ellipse(256, 256, 36, 36, 0, 0, Math.PI * 2); x.stroke();
  x.strokeRect(110, 206, 38, 100); x.strokeRect(364, 206, 38, 100);
  x.restore();
  const fieldTex = new THREE.CanvasTexture(c);
  const field = new THREE.Mesh(new THREE.CircleGeometry(46, 48), new THREE.MeshLambertMaterial({ map: fieldTex }));
  field.rotation.x = -Math.PI / 2; field.scale.set(1.32, 1.0, 1.0); field.position.y = 0.55; field.receiveShadow = true; g.add(field);
  // ---- 外立面与看台（椭圆筒）----
  const outer = new THREE.Mesh(new THREE.CylinderGeometry(50, 53, 13, 44, 1, true), doubleLambert(0xd2cdc2));
  outer.scale.set(1.32, 1, 1.0); outer.position.y = 6.5; g.add(outer);
  const stand = new THREE.Mesh(new THREE.CylinderGeometry(41, 47.5, 9.5, 44, 1, true), doubleLambert(0xb03a2f));
  stand.scale.set(1.32, 1, 1.0); stand.position.y = 10.2; g.add(stand);
  const seatRing = new THREE.Mesh(new THREE.TorusGeometry(46.2, 1.0, 8, 52), lambert(0xe9e6de));
  seatRing.rotation.x = Math.PI / 2; seatRing.scale.set(1.32, 1.0, 1); seatRing.position.y = 15.2; g.add(seatRing);
  // 红色座椅区块点缀
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * TAU;
    if (Math.abs(Math.cos(a)) < 0.42) continue; // 东西两侧留给白色屋盖下的看台
    const bx = Math.cos(a) * 44.6 * 1.32, bz = Math.sin(a) * 44.6;
    const seat = box(6.5, 0.5, 2.6, lambert(0xd14a38), bx, 15.9, bz);
    seat.rotation.y = -a + Math.PI / 2; g.add(seat);
  }
  // ---- 两片白色膜结构屋盖（东西看台上空）----
  const canopyMat = doubleLambert(0xf3f2ee);
  for (const s of [-1, 1]) {
    const can = new THREE.Mesh(archShellGeo(26, 9.5, 62, 0.9, false), canopyMat);
    can.position.set(s * 54, 15.4, 0);
    g.add(can);
    // 屋盖下的桁架立柱
    for (let i = -2; i <= 2; i++) {
      g.add(cyl(0.4, 0.45, 11, 8, lambert(0xc7cbcd), s * 60, 7.5, i * 13));
    }
  }
  // ---- 广场与四角灯塔 ----
  const plaza = new THREE.Mesh(new THREE.CircleGeometry(72, 48), new THREE.MeshLambertMaterial({ color: 0x9c978a }));
  plaza.rotation.x = -Math.PI / 2; plaza.scale.set(1.24, 1, 0.9); plaza.position.y = 0.25; plaza.receiveShadow = true; g.add(plaza);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const mx = sx * 58, mz = sz * 37;
    g.add(cyl(0.5, 0.9, 34, 8, lambert(0xb9bec2), mx, 17, mz));
    g.add(box(5.2, 1.6, 2.6, lambert(0xf6f4ea, 0xfff2c2, 0.8), mx, 35, mz));
  }
  const sign = makeSign('南湖体育中心', '自贡 · 川南主场 24963 座', 36, 9, 'rgba(16,30,48,.92)', '#7fd4ff');
  sign.position.set(0, 42, 0); g.add(sign);
  addLandmarkBase(lm, g);
}

// ---------------------------------------------------------------------
//  老盐场1957：红砖厂房 + 黄色管廊 + 大烟囱 + 锥顶圆仓 + 钢架
// ---------------------------------------------------------------------
function buildLandmarkLaoyan(lm) {
  const g = new THREE.Group();
  const ochre = lambert(0xc2923c), ochreD = lambert(0xa1772c), brick = lambert(0x984a36), brickD = lambert(0x7c4030);
  const tile = lambert(0x4b4f52), concrete = lambert(0x8e8a80), steel = lambert(0x555b60), pipeY = lambert(0xdab04e, 0x6e5014, 0.35);
  const red = lambert(0xb93a2a), dark = lambert(0x2b2f33);
  g.add(box(116, 0.7, 60, lambert(0x7f7b72), 0, 0.35, 4));
  // ----- 主制盐车间（土黄水泥外墙，锯齿厂房 + 外廊红柱）-----
  g.add(box(50, 15, 22, ochre, -12, 0.7 + 7.5, -8));
  g.add(box(50.4, 1.2, 22.4, ochreD, -12, 0.7 + 15.2, -8));
  // 锯齿形屋顶（4 组单坡）
  for (let i = 0; i < 4; i++) {
    const zx = -12 - 18 + i * 12;
    const slope = box(9.6, 0.4, 23, tile, zx, 0, 0);
    slope.position.set(zx, 0.7 + 17.2, -8); slope.rotation.z = 0.42; g.add(slope);
    g.add(box(9.0, 2.4, 22.6, ochreD, zx + 4.2, 0.7 + 16.6, -8));
  }
  // 外墙窗带（三排深色长窗）
  for (let r = 0; r < 3; r++) {
    for (let i = 0; i < 5; i++) {
      g.add(box(6.4, 1.5, 0.4, lambert(0x2f3b42, 0x4a6a7a, 0.35), -32 + i * 10, 0.7 + 4.2 + r * 3.9, 3.2));
    }
  }
  // 前廊红柱与雨棚
  g.add(box(48, 0.5, 6.5, ochreD, -12, 0.7 + 6.6, 6.6));
  for (let i = 0; i < 9; i++) g.add(cyl(0.34, 0.38, 6.6, 8, red, -34 + i * 5.5, 0.7 + 3.3, 9.2));
  // 黄色大管道：水平 + 弯头 + 竖向
  const pipeH = cyl(1.55, 1.55, 22, 14, pipeY, 14, 0.7 + 12.6, 6); pipeH.rotation.z = Math.PI / 2; g.add(pipeH);
  g.add(cyl(1.55, 1.55, 12.6, 14, pipeY, 25, 0.7 + 6.3, 6));
  const elbow = new THREE.Mesh(new THREE.SphereGeometry(1.55, 12, 10), pipeY); elbow.position.set(14, 0.7 + 12.6, 6); g.add(elbow);
  const elbow2 = new THREE.Mesh(new THREE.SphereGeometry(1.6, 12, 10), pipeY); elbow2.position.set(25, 0.7 + 12.6, 6); g.add(elbow2);
  const pipeH2 = cyl(1.2, 1.2, 16, 12, pipeY, -2, 0.7 + 9.6, 4.4); pipeH2.rotation.z = Math.PI / 2; g.add(pipeH2);
  // 右侧黄色附楼与横向管道
  g.add(box(18, 19, 18, ochre, 22, 0.7 + 9.5, -6));
  g.add(box(18.4, 1.0, 18.4, ochreD, 22, 0.7 + 19.2, -6));
  for (let r = 0; r < 4; r++) g.add(box(1.8, 2.2, 0.4, dark, 26, 0.7 + 4.5 + r * 4.2, 3.2));
  const pipeV = cyl(1.3, 1.3, 17, 12, pipeY, 30.5, 0.7 + 12.5, 5); g.add(pipeV);
  const pipeTop = cyl(1.3, 1.3, 9, 12, pipeY, 26.5, 0.7 + 20.5, 5); pipeTop.rotation.z = Math.PI / 2; g.add(pipeTop);
  // ----- 大烟囱 -----
  g.add(cyl(1.6, 2.9, 50, 16, brick, 44, 0.7 + 25, -14));
  for (const yy of [14, 26, 38]) g.add(cyl(2.9 - yy * 0.026 + 0.15, 2.9 - yy * 0.026 + 0.15, 0.9, 16, brickD, 44, 0.7 + yy, -14));
  g.add(cyl(1.9, 1.9, 1.4, 16, dark, 44, 0.7 + 50.4, -14));
  // ----- 四座锥顶圆仓（砖砌筒仓，排在前院左侧）-----
  for (let i = 0; i < 4; i++) {
    const kx = -46 + i * 7.8, kz = 20 - (i % 2) * 3.2, kh = 10 + (i % 2) * 1.6;
    g.add(cyl(2.9, 3.1, kh, 14, i % 2 ? brick : brickD, kx, 0.7 + kh / 2, kz));
    g.add(cyl(3.0, 3.0, 0.5, 14, dark, kx, 0.7 + kh + 0.2, kz));
    const cone = new THREE.Mesh(new THREE.ConeGeometry(3.4, 4.6, 14), lambert(0x5e3a2b)); cone.position.set(kx, 0.7 + kh + 2.8, kz); g.add(cone);
    g.add(cyl(0.22, 0.3, 1.4, 6, dark, kx, 0.7 + kh + 5.6, kz));
  }
  // ----- 钢结构塔架（换热塔）-----
  const tx = 34, tz = 14, tH = 24;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) beamBetween(g, tx + sx * 3.2, 0.7, tz + sz * 3.2, tx + sx * 1.6, 0.7 + tH, tz + sz * 1.6, 0.42, steel);
  for (let lv = 1; lv <= 4; lv++) {
    const y = 0.7 + (lv / 4.5) * tH, r = 3.2 - (lv / 4.5) * 1.6;
    const pts = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => [tx + a * r, y, tz + b * r]);
    for (let i = 0; i < 4; i++) beamBetween(g, pts[i][0], pts[i][1], pts[i][2], pts[(i + 1) % 4][0], pts[(i + 1) % 4][1], pts[(i + 1) % 4][2], 0.26, steel);
  }
  g.add(box(6, 0.5, 6, steel, tx, 0.7 + tH + 0.25, tz));
  const sign = makeSign('老盐场1957', '大安盐厂 · 国家工业遗产', 34, 8.6, 'rgba(38,24,14,.92)', '#ffcf6a');
  sign.position.set(-10, 42, 2); g.add(sign);
  addLandmarkBase(lm, g);
}

// ---------------------------------------------------------------------
//  自流井区政府：柱廊式办公楼 + 广场
// ---------------------------------------------------------------------
function buildLandmarkGov(lm) {
  const g = new THREE.Group();
  const wallC = lambert(0xd9d3c6), white = lambert(0xefece4), glass = lambert(0x35566e, 0x1d3f58, 0.45);
  const redC = lambert(0xb8302a, 0x8a1c16, 0.5), stone = lambert(0xbdb8ab);
  // 广场与台阶
  g.add(box(88, 0.5, 58, stone, 0, 0.25, 4));
  g.add(box(38, 0.6, 6, lambert(0xcfcabf), 0, 0.55, 21));
  g.add(box(36, 0.6, 4, lambert(0xd9d4c9), 0, 1.05, 19));
  // 主楼
  g.add(box(52, 26, 18, wallC, 0, 0.5 + 13, 0));
  g.add(box(53.5, 1.5, 19.5, lambert(0xc4beae), 0, 0.5 + 26.8, 0));
  // 立面窗带（每层两条深色带）
  for (let r = 0; r < 6; r++) {
    g.add(box(44, 1.9, 0.5, glass, 0, 0.5 + 5.4 + r * 3.6, 9.1));
  }
  // 竖向壁柱
  for (let i = 0; i <= 8; i++) g.add(box(1.3, 25, 1.2, white, -22 + i * 5.5, 0.5 + 13, 9.4));
  // 门廊：四根白柱 + 雨棚 + 红色横幅
  g.add(box(22, 4.2, 5.6, white, 0, 0.5 + 8.4, 11.5));
  for (const xx of [-8.5, -3, 3, 8.5]) g.add(cyl(0.7, 0.75, 8.6, 12, white, xx, 0.5 + 4.3, 13.6));
  g.add(box(18, 1.5, 0.35, redC, 0, 0.5 + 6.6, 14.2));
  const banner = signPlane('依法行政 · 服务人民', null, 17, 1.6, '#b8302a', '#ffe08a');
  banner.position.set(0, 0.5 + 6.6, 14.45); g.add(banner);
  const plaque = signPlane('自流井区人民政府', null, 19, 2.6, 'rgba(250,248,240,.96)', '#b8302a');
  plaque.position.set(0, 0.5 + 23.6, 9.5); g.add(plaque);
  // 顶部小塔楼与桅杆
  g.add(box(14, 3.6, 8, white, 0, 0.5 + 29, 0));
  g.add(cyl(0.15, 0.22, 8, 6, lambert(0xc9cdd0), 0, 0.5 + 34.6, 0));
  // 两翼
  for (const s of [-1, 1]) {
    g.add(box(16, 19, 15, wallC, s * 36, 0.5 + 9.5, -2));
    g.add(box(16.8, 1.2, 15.8, lambert(0xc4beae), s * 36, 0.5 + 19.4, -2));
    for (let r = 0; r < 5; r++) g.add(box(12, 1.6, 0.4, glass, s * 36, 0.5 + 4.4 + r * 3.2, 5.6));
  }
  // 院前升旗台
  g.add(box(4, 1.2, 4, stone, 0, 0.5 + 0.6, 28));
  g.add(cyl(0.14, 0.2, 16, 8, lambert(0xd7dadc), 0, 0.5 + 8.6, 28));
  const sign = makeSign('自流井区', '自贡市 · 老城核心', 22, 6, 'rgba(18,30,44,.92)', '#ffbc34');
  sign.position.set(0, 48, 6); g.add(sign);
  addLandmarkBase(lm, g);
}

// ---------------------------------------------------------------------
//  V3.6 自流井区精修 A：王爷庙 —— 釜溪河石矶上的重檐楼阁（川盐运道「镇江王爷庙」）
//  局部坐标：正面朝 -x（面向釜溪河，河中心线约在 local x=-34），原点在台前街面地面
// ---------------------------------------------------------------------
function buildLandmarkWangyemiao(lm) {
  const g = new THREE.Group();
  const stoneTex = lmTexMat('stone', 4, 2), stoneTop = lmTexMat('stone', 6, 2);
  const stoneD = lambert(0x8f897c), stoneL = lambert(0xb9b2a2);
  const red = lambert(0xa8362a), redD = lambert(0x7c2a20), woodD = lambert(0x3a2a1c), wood = lambert(0x5a3e2a);
  const white = lambert(0xe4ddcd), tileM = lmTexMat('roof', 3, 2), trim = lambert(0x4f4a40);
  const gold = lambert(0xd8a840, 0x7a5310, 0.5), dark = lambert(0x1c1a18);
  const lattice = lmTexMat('lattice', 1, 1), woodrail = lmTexMat('woodrail', 2, 1), woodwall = lmTexMat('woodwall', 2, 1);
  // ---- 石砌高台（条石台基，临水侧直立入河，东侧石阶下到街面）----
  const TX = -24;
  g.add(box(18, 8.2, 26, stoneTex, TX, 2.9, 0));          // y -1.2 .. 7.0
  g.add(box(18.8, 0.45, 26.8, stoneTop, TX, 7.05, 0));   // 台顶压面石
  const TOP = 7.25;
  for (const zz of [-8, -2.5, 3, 8.5]) g.add(box(0.4, 0.9, 1.5, dark, TX - 9.05, 1.3, zz));   // 临水方洞
  // 台顶临水石栏（望柱 + 栏板）
  for (let i = 0; i <= 6; i++) g.add(box(0.42, 1.15, 0.42, stoneL, TX - 8.7, TOP + 0.57, -12.5 + i * 4.17));
  g.add(box(0.28, 0.62, 25.2, stoneL, TX - 8.7, TOP + 0.4, 0));
  // 东侧下行石阶（台顶 → 街面）
  for (let k = 0; k < 7; k++) g.add(box(1.45, 0.4, 9, stoneD, TX + 9.6 + k * 1.35, TOP - 0.55 - k * 0.98, 0));
  // ---- 一层殿身：白墙 + 红柱 + 铺板大门 + 木格窗 ----
  const bx = -24.5;
  g.add(box(10, 4.8, 17, white, bx, TOP + 2.4, 0));
  for (const zz of [-8.2, -4.9, -1.65, 1.65, 4.9, 8.2]) g.add(cyl(0.36, 0.42, 4.8, 10, red, -29.6, TOP + 2.4, zz));
  g.add(box(0.5, 0.7, 17.6, redD, -29.6, TOP + 4.55, 0));         // 红色额枋
  g.add(box(0.3, 0.26, 17.6, gold, -29.86, TOP + 4.62, 0));       // 金色饰带
  g.add(box(0.36, 3.5, 3.0, dark, -29.42, TOP + 1.75, 0));       // 大门洞
  g.add(box(0.5, 0.5, 3.6, woodD, -29.5, TOP + 3.62, 0));         // 门楣
  for (const zz of [-6.5, -3.3, 3.3, 6.5]) g.add(box(0.22, 2.3, 2.5, lattice, -29.47, TOP + 2.7, zz));
  // 匾额「王爷庙」
  const plaque = signPlane('王爷庙', null, 5.6, 1.6, '#1a140e', '#f2c85a');
  plaque.rotation.y = -Math.PI / 2; plaque.position.set(-29.98, TOP + 4.52, 0); g.add(plaque);
  // ---- 腰檐（楼层托檐，绕楼一周）----
  const skirt = makeChineseRoof(20.6, 14.4, 2.3, tileM, trim, { corner: 1.05, ridge: 0.001 });
  skirt.position.set(bx, TOP + 4.8, 0); skirt.rotation.y = Math.PI / 2; g.add(skirt);
  // ---- 二层楼阁：木构楼身 + 临河挑廊（挑 2.8 m）+ 木栏杆 + 木格窗 ----
  const y2 = TOP + 5.1;
  g.add(box(9.6, 4.0, 16.2, woodwall, bx, y2 + 2.0, 0));
  g.add(box(2.8, 0.32, 17.4, woodD, -30.7, y2 + 0.16, 0));        // 挑廊楼板
  for (const zz of [-7.5, -5, -2.5, 0, 2.5, 5, 7.5]) beamBetween(g, -29.4, y2 - 1.25, zz, -31.9, y2 - 0.05, zz, 0.22, woodD);   // 木斜撑
  g.add(box(0.16, 1.05, 17.4, woodrail, -31.95, y2 + 0.72, 0));   // 木栏杆
  for (const zz of [-8.5, -4.25, 0, 4.25, 8.5]) g.add(cyl(0.16, 0.18, 3.6, 8, redD, -31.9, y2 + 0.3 + 1.8, zz));   // 廊柱
  for (const zz of [-6.4, -3.2, 0, 3.2, 6.4]) g.add(box(0.2, 1.9, 2.3, lattice, -29.42, y2 + 2.2, zz));   // 木格窗
  // ---- 主屋顶（歇山翘角，瓦垄纹理）----
  const roof = makeChineseRoof(18.6, 13.2, 3.4, tileM, trim, { corner: 1.35 });
  roof.position.set(bx, y2 + 4.0, 0); roof.rotation.y = Math.PI / 2; g.add(roof);
  // 檐下红灯笼
  for (const zz of [-7.6, -2.6, 2.6, 7.6]) {
    const lan = new THREE.Mesh(new THREE.SphereGeometry(0.58, 10, 8), lambert(0xe23a2a, 0xd42a1c, 1.4));
    lan.scale.y = 0.85; lan.position.set(-30.8, y2 - 0.55, zz); g.add(lan);
    g.add(cyl(0.05, 0.05, 0.6, 5, gold, -30.8, y2 - 0.05, zz));
  }
  // ---- 黄桷树（大冠幅，台顶 + 岸边）----
  const treeAt = (x, y, z, s) => {
    g.add(cyl(0.32 * s, 0.55 * s, 4.4 * s, 7, lambert(0x5b4936), x, y + 2.2 * s, z));
    const leafA = lambert(0x3d6a38), leafB = lambert(0x4a7a42);
    [[0, 6.4, 0, 3.4, leafA], [1.9, 5.6, 0.8, 2.5, leafB], [-1.8, 5.7, -0.7, 2.4, leafB], [0.3, 5.4, -1.9, 2.2, leafA], [-0.4, 5.8, 1.9, 2.3, leafB]].forEach(([dx, dy, dz, r, m]) => {
      const sp = new THREE.Mesh(new THREE.SphereGeometry(r * s, 9, 7), m); sp.position.set(x + dx * s, y + dy * s, z + dz * s); g.add(sp);
    });
  };
  treeAt(TX - 5, TOP, -11.2, 0.95); treeAt(TX + 5.5, TOP, 11.4, 1.0); treeAt(TX + 4.5, TOP, -11.6, 0.85);
  treeAt(TX + 14.5, 0, -12.5, 1.15); treeAt(TX + 15.0, 0, 12.0, 1.1); treeAt(TX + 13.0, 0, 11.8, 0.9);
  const sign = makeSign('王爷庙', '釜溪河 · 盐运古道镇江王爷庙', 32, 8, 'rgba(22,14,10,.94)', '#ffcf6a');
  sign.position.set(bx - 2, 27, 0); g.add(sign);
  addLandmarkBase(lm, g);
}

// ---------------------------------------------------------------------
//  V3.6 自流井区精修 B：中国彩灯博物馆 —— 彩灯公园南山的「宫灯造型」建筑群
//  米黄色阶梯式方体块 + 红褐色挑檐框 + 圆形花窗 / 圆盘 + 大台阶。局部坐标：正面朝 -z
// ---------------------------------------------------------------------
function buildLandmarkCldMuseum(lm) {
  const g = new THREE.Group();
  const cream = lambert(0xe6dcc2), creamD = lambert(0xd8cdb2), maroon = lambert(0x7a3026), maroonD = lambert(0x5a221c);
  const darkGlass = lambert(0x243a4a, 0x3a6a88, 0.3), stoneL = lambert(0xc9c3b4), stone = lambert(0xb0aa9a);
  const discD = lambert(0x2f4a52), gold = lambert(0xd8a840, 0x7a5310, 0.5);
  // 圆盘花窗（深色圆盘 + 金环）：垂直贴墙，dz 为墙面 z 坐标，朝 -z
  const disc = (x, y, z, r) => {
    const ring = cyl(r * 1.18, r * 1.18, 0.16, 18, gold, x, y, z - 0.04); ring.rotation.x = Math.PI / 2; g.add(ring);
    const d = cyl(r, r, 0.24, 18, discD, x, y, z + 0.06); d.rotation.x = Math.PI / 2; g.add(d);
  };
  // 红褐色挑檐框（宫灯顶部方框）：挑檐板 + 上框 + 四角立柱
  const cap = (w, d, x, yTop, z, fh) => {
    g.add(box(w + 2.0, 0.55, d + 2.0, maroon, x, yTop + 0.27, z));
    g.add(box(w + 1.6, 0.3, d + 1.6, maroonD, x, yTop + fh, z));
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) g.add(box(0.34, fh, 0.34, maroon, x + sx * (w + 1.6) / 2, yTop + fh / 2, z + sz * (d + 1.6) / 2));
  };
  // ---- 前广场铺地（覆盖草地、托住台阶侧面） ----
  g.add(box(66, 0.2, 46, stoneL, 0, 0.0, -4));
  // ---- 台基与大台阶 ----
  g.add(box(48, 1.2, 30, stone, 0, 0.6, 0));
  for (let k = 0; k < 8; k++) g.add(box(22 - k * 0.7, 0.16, 1.15, stoneL, 0, 1.12 - k * 0.15, -15.4 - k * 1.15));
  for (const s of [-1, 1]) g.add(box(0.9, 0.9, 9.6, stone, s * 11.6, 0.75, -19.4));
  // ---- 下层基座体块：一排圆窗 + 入口 ----
  g.add(box(40, 5.4, 16, cream, 0, 1.2 + 2.7, 0));
  for (let i = -4; i <= 4; i++) disc(i * 4.0, 4.2, -8.18, 1.06);
  g.add(box(5.2, 3.6, 0.6, darkGlass, 0, 1.2 + 1.8, -8.22));
  g.add(box(5.8, 0.45, 0.8, maroon, 0, 1.2 + 3.8, -8.25));
  cap(40, 16, 0, 6.6, 0, 1.0);
  // ---- 中层退台体块：3 个圆盘 ----
  g.add(box(30, 4.8, 13, cream, 0, 6.6 + 2.4, 1.5));
  for (const xx of [-9, 0, 9]) disc(xx, 9.0, -5.12, 1.7);
  for (const xx of [-4.5, 4.5]) g.add(box(2.6, 1.5, 0.3, darkGlass, xx, 8.1, -5.08));
  cap(30, 13, 0, 11.4, 1.5, 1.0);
  // ---- 顶层中央体块 + 两侧阶梯翼楼 + 角楼 ----
  g.add(box(14, 4.4, 11, cream, 0, 11.4 + 2.2, 0.5));
  disc(0, 13.5, -5.12, 2.1);
  for (const xx of [-4.6, 4.6]) g.add(box(2.4, 1.8, 0.3, darkGlass, xx, 13.4, -5.08));
  cap(14, 11, 0, 15.8, 0.5, 1.1);
  for (const s of [-1, 1]) {
    g.add(box(9, 3.8, 11, cream, s * 19, 6.6 + 1.9, 0));
    disc(s * 19, 8.7, -5.62, 1.4);
    cap(9, 11, s * 19, 10.4, 0, 0.9);
    g.add(box(6, 3.4, 6, cream, s * 20.5, 10.4 + 1.7, -2.5));
    disc(s * 20.5, 12.2, -5.62, 1.05);
    cap(6, 6, s * 20.5, 13.8, -2.5, 0.9);
  }
  // 檐下红灯笼
  for (const xx of [-17, -8.5, 8.5, 17]) {
    const lan = new THREE.Mesh(new THREE.SphereGeometry(0.6, 10, 8), lambert(0xe23a2a, 0xd42a1c, 1.4));
    lan.scale.y = 0.85; lan.position.set(xx, 6.0, -8.6); g.add(lan);
  }
  const sign = makeSign('中国彩灯博物馆', '彩灯公园 · 宫灯造型建筑群', 38, 9.5, 'rgba(30,16,12,.94)', '#ffcf6a');
  sign.position.set(0, 27.5, 0); g.add(sign);
  addLandmarkBase(lm, g);
}

// ---------------------------------------------------------------------
//  V3.6 自流井老街：沿解放路 / 中华路 两侧的川南穿斗二层铺面（只在沿街空档摆放，避开已有建筑 / 公园 / 水域 / 地标）
//  复用 V3.4 gongjingHouse；局部坐标 = 世界坐标 - lm
// ---------------------------------------------------------------------
function buildLandmarkZiliujingOldStreet(lm) {
  const g = new THREE.Group();
  const wallM = lambert(0xe3dccb), timberM = lambert(0x4c3323), tileM = lambert(0x3a3f45), winM = lambert(0x2c1d12), lanternM = lambert(0xe23a2a, 0xd42a1c, 1.4);
  const bl = [];
  for (const b of DATA.buildings) { let sx = 0, sz = 0; const n = b.p.length / 2; for (let i = 0; i < b.p.length; i += 2) { sx += b.p[i]; sz += b.p[i + 1]; } bl.push([sx / n, sz / n]); }
  const inPoly = (x, z, flat) => { let inside = false; for (let i = 0, j = flat.length - 2; i < flat.length; j = i, i += 2) { const xi = flat[i], zi = flat[i + 1], xj = flat[j], zj = flat[j + 1]; if (((zi > z) !== (zj > z)) && (x < ((xj - xi) * (z - zi)) / (zj - zi) + xi)) inside = !inside; } return inside; };
  const blocked = (x, z) => {
    for (const b of bl) if (Math.hypot(b[0] - x, b[1] - z) < 6.2) return true;
    for (const l of LM) if (Math.hypot(x - l.x, z - l.z) < 56) return true;
    for (const p of DATA.parks) if (inPoly(x, z, p.p)) return true;
    for (const w of DATA.water) if (inPoly(x, z, w.p)) return true;
    return false;
  };
  const by = terrSample(lm.x, lm.z);
  let placed = 0;
  for (const r of DATA.roads) {
    if (!r.n || !/^(解放路|中华路)/.test(r.n) || r.b || r.tn || r.w < 6) continue;
    const p = r.p, hw = r.w / 2;
    for (let i = 0; i + 3 < p.length; i += 2) {
      const x1 = p[i], z1 = p[i + 1], x2 = p[i + 2], z2 = p[i + 3];
      const L = Math.hypot(x2 - x1, z2 - z1); if (L < 14) continue;
      const tx = (x2 - x1) / L, tz = (z2 - z1) / L, nx = -tz, nz = tx;
      const n = Math.floor(L / 10.7);
      for (let k = 0; k < n; k++) {
        const d = (k + 0.5) * (L / n);
        const px = x1 + tx * d, pz = z1 + tz * d;
        for (const side of [-1, 1]) {
          const off = hw + 1.6 + 3.8;
          const cx = px + nx * side * off, cz = pz + nz * side * off;
          if (blocked(cx, cz)) continue;
          const ry = Math.atan2(-nz * side, nx * side);     // 正面（局部 -x）朝向街道
          const y0 = Math.max(0, terrSample(cx, cz) - by);
          gongjingHouse(g, cx - lm.x, cz - lm.z, 1, wallM, timberM, tileM, winM, lanternM, ry, y0);
          bl.push([cx, cz]);
          placed++;
        }
      }
    }
  }
  window.__zgOldStreet = placed;
  const sign = makeSign('自流井老街', '解放路 · 川南穿斗铺面', 30, 7.5, 'rgba(24,16,10,.94)', '#ffcf6a');
  sign.position.set(0, 26, 0); g.add(sign);
  addLandmarkBase(lm, g);
}

// ---------------------------------------------------------------------
//  V3.1 贡井区地标 A：贡井老街（河街历史文化街区）—— 石牌坊 + 川南民居 + 盐码头
// ---------------------------------------------------------------------
// 找最近的一条宽河段（宽 ≥ 20 m 的水道线），返回最近点 / 方向，用于把古桥对齐到旭水河上
function nearestRiverAt(x, z) {
  let best = 1e9, res = null;
  for (const w of DATA.waters) {
    if (w.w < 20) continue;
    const p = w.p;
    for (let i = 0; i + 3 < p.length; i += 2) {
      const dx = p[i + 2] - p[i], dz = p[i + 3] - p[i + 1], L2 = dx * dx + dz * dz || 1;
      let t = ((x - p[i]) * dx + (z - p[i + 1]) * dz) / L2; t = t < 0 ? 0 : t > 1 ? 1 : t;
      const px = p[i] + dx * t, pz = p[i + 1] + dz * t, d = Math.hypot(x - px, z - pz);
      if (d < best) { best = d; res = { x: px, z: pz, dx, dz, d, n: w.n }; }
    }
  }
  return res;
}
// 河岸线：取参考点 (wx,wz) 附近 maxD 内宽河段（宽≥20）的「城镇一侧」岸线，返回局部坐标线段（堡坎 / 吊脚楼 / 码头用）
function riverBankSegs(wx, wz, maxD, inset) {
  const out = [];
  for (const w of DATA.waters) {
    if (w.w < 20) continue;
    const p = w.p;
    for (let i = 0; i + 3 < p.length; i += 2) {
      const ax = p[i], az = p[i + 1], bx = p[i + 2], bz = p[i + 3];
      const dx = bx - ax, dz = bz - az, L = Math.hypot(dx, dz);
      if (L < 4) continue;
      const mx = (ax + bx) / 2, mz = (az + bz) / 2;
      if (Math.hypot(mx - wx, mz - wz) > maxD) continue;
      const tx = dx / L, tz = dz / L;
      let nx = -tz, nz = tx;
      if ((wx - mx) * nx + (wz - mz) * nz < 0) { nx = -nx; nz = -nz; }
      const off = (w.w || 26) / 2 + inset;
      out.push({ ax: ax + nx * off - wx, az: az + nz * off - wz, bx: bx + nx * off - wx, bz: bz + nz * off - wz, nx, nz, tx, tz, L });
    }
  }
  return out;
}
// =====================================================================
//  V3.4 对照实景照片/街景的程序化材质（canvas texture，按需创建并缓存）
//  来源参考：贡井老街-河街（二层穿斗木构铺面、青瓦大挑檐）、张家花园（红白彩带+螺旋纹柱+拱券外廊）、
//  艾叶古镇（临河吊脚楼 + 大石滩石阶码头 + 条石堡坎）
// =====================================================================
const _lmTexCache = {};
const LM_TEX_DRAW = {
  plank(x, w, h) { // 铺板门 / 木板壁（竖板 + 横档）
    x.fillStyle = '#4b3626'; x.fillRect(0, 0, w, h);
    for (let i = 0; i < 8; i++) { const px = i * w / 8; x.fillStyle = i % 2 ? '#5c4331' : '#523a29'; x.fillRect(px + 1, 0, w / 8 - 2, h); x.fillStyle = 'rgba(18,10,5,.6)'; x.fillRect(px, 0, 1.6, h); }
    x.fillStyle = 'rgba(28,18,10,.55)'; for (let i = 1; i < 4; i++) x.fillRect(0, i * h / 4 - 2, w, 4);
  },
  lattice(x, w, h) { // 木格窗（深色木框 + 暖色窗纸 + 格栅）
    x.fillStyle = '#2c1d12'; x.fillRect(0, 0, w, h);
    x.fillStyle = '#c59a5f'; x.fillRect(7, 7, w - 14, h - 14);
    x.fillStyle = 'rgba(255,236,196,.45)'; x.fillRect(10, 10, w - 20, 12);
    x.fillStyle = '#3a2717';
    for (let i = 1; i < 3; i++) x.fillRect(7 + i * (w - 14) / 3 - 2, 7, 4, h - 14);
    for (let j = 1; j < 4; j++) x.fillRect(7, 7 + j * (h - 14) / 4 - 2, w - 14, 4);
  },
  woodwall(x, w, h) { // 横板木壁（吊脚楼 / 二层楼身）
    x.fillStyle = '#5b4330'; x.fillRect(0, 0, w, h);
    for (let j = 0; j < 6; j++) { x.fillStyle = 'rgba(22,13,7,.55)'; x.fillRect(0, j * h / 6, w, 3); x.fillStyle = 'rgba(255,215,160,.10)'; x.fillRect(0, j * h / 6 + 3, w, 7); }
  },
  woodrail(x, w, h) { // 木栏杆（吊脚楼挑廊：深色扶手 + 密排木棂）
    x.fillStyle = '#3a2a1c'; x.fillRect(0, 0, w, h);
    x.fillStyle = '#7a5a3a';
    for (let i = 0; i < 8; i++) x.fillRect(i * w / 8 + 3, 6, w / 8 - 6, h - 12);
    x.fillStyle = '#4a3524'; x.fillRect(0, 0, w, 8); x.fillRect(0, h - 8, w, 8);
  },
  tripe(x, w, h) { // 红白螺旋纹柱（张家花园券廊柱）
    x.fillStyle = '#f2ede1'; x.fillRect(0, 0, w, h);
    x.strokeStyle = '#b2332a'; x.lineWidth = w / 7;
    for (let i = -h - w; i < w + h; i += w / 3.5) { x.beginPath(); x.moveTo(i, 0); x.lineTo(i + h, h); x.stroke(); }
  },
  rail(x, w, h) { // 绿色陶瓷花格栏杆（张家花园）
    x.fillStyle = '#1d4635'; x.fillRect(0, 0, w, h);
    x.strokeStyle = '#66cba0'; x.lineWidth = 6;
    for (let i = 0; i <= 4; i++) { x.beginPath(); x.moveTo(i * w / 4, 0); x.lineTo(i * w / 4, h); x.stroke(); }
    x.beginPath(); x.moveTo(0, h / 2); x.lineTo(w, h / 2); x.stroke();
    for (let i = 0; i < 4; i++) { x.beginPath(); x.arc(i * w / 4 + w / 8, h / 2, w / 11, 0, 6.3); x.stroke(); }
  },
  chev(x, w, h) { // 红白锯齿彩带（张家花园檐口/腰线灰塑）
    x.fillStyle = '#f2ede1'; x.fillRect(0, 0, w, h);
    x.fillStyle = '#b2332a';
    for (let i = 0; i < w / 16; i++) { x.beginPath(); x.moveTo(i * 16, h); x.lineTo(i * 16 + 8, 0); x.lineTo(i * 16 + 16, h); x.closePath(); x.fill(); }
  },
  stone(x, w, h) { // 条石砌墙 / 堡坎 / 石阶
    x.fillStyle = '#8e897e'; x.fillRect(0, 0, w, h);
    for (let i = 0; i < 60; i++) { const px = (i * 53) % w, py = (i * 31) % h; x.fillStyle = i % 2 ? 'rgba(255,255,255,.07)' : 'rgba(0,0,0,.10)'; x.fillRect(px, py, 10, 4); }
    x.strokeStyle = 'rgba(36,34,28,.6)'; x.lineWidth = 3;
    for (let j = 0; j <= 4; j++) {
      const y = j * h / 4; x.beginPath(); x.moveTo(0, y); x.lineTo(w, y); x.stroke();
      for (let i = 0; i < 4; i++) { const px = ((i + (j % 2) * 0.5) * w / 4) % w; x.beginPath(); x.moveTo(px, y); x.lineTo(px, y + h / 4); x.stroke(); }
    }
  },
roof(x, w, h) { // 小青瓦瓦垄（横向瓦垄带 + 搭接缝；用于坡屋顶）
    x.fillStyle = '#474c50'; x.fillRect(0, 0, w, h);
    for (let j = 0; j < 16; j++) {
      const y = j * h / 16;
      x.fillStyle = 'rgba(18,20,22,.55)'; x.fillRect(0, y, w, 2.5);
      x.fillStyle = 'rgba(190,200,208,.14)'; x.fillRect(0, y + 2.5, w, 4);
    }
    for (let i = 0; i < 8; i++) { const px = i * w / 8 + ((i % 2) * w / 16); x.fillStyle = 'rgba(20,22,24,.35)'; x.fillRect(px, 0, 1.6, h); }
  },
};
function lmTexMat(key, repX, repY) {
  const k = key + '|' + (repX || 1) + 'x' + (repY || 1);
  if (_lmTexCache[k]) return _lmTexCache[k];
  const c = makeCanvas(128, 128), x = c.getContext('2d');
  LM_TEX_DRAW[key](x, 128, 128);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repX || 1, repY || 1);
  const m = new THREE.MeshLambertMaterial({ map: t });
  _lmTexCache[k] = m; return m;
}
const PLANK_M = () => lmTexMat('plank', 1, 1);
const LATTICE_M = () => lmTexMat('lattice', 1, 1);
const WOODWALL_M = () => lmTexMat('woodwall', 2, 1);
const STONE_TEX_M = () => lmTexMat('stone', 1, 1);
// 川南穿斗铺面民居（V3.4 对照老街/河街实景照片重做）：
// 二层木构：前檐木柱 + 一层铺板门 + 二层木格窗 + 大挑檐（挑枋）+ 小青瓦双坡顶 + 屋脊 + 檐下红灯笼
// face=±1 门窗朝 ±x；ry 整体旋转；y0 底座高度（广场上 0.6，平地上 0）
function gongjingHouse(g, cx, cz, face, wallM, timberM, tileM, winM, lanternM, ry, y0) {
  if (y0 === undefined) y0 = 0.6;
  const W = 7.6, H = 7.0, D = 10.4;
  const h = new THREE.Group();
  const plankM = PLANK_M(), latticeM = LATTICE_M();
  const roofM = lmTexMat('roof', 2, 2);   // V3.5 瓦垄纹理坡顶
  // 墙体（米黄抹灰/竹编夹泥墙）+ 石砌墙脚
  h.add(box(W - 0.4, H, D - 0.1, wallM, 0, y0 + H / 2, 0));
  h.add(box(W + 0.1, 0.6, D + 0.1, STONE_TEX_M(), 0, y0 + 0.3, 0));
  // 前立面木构架：立柱 4 根 + 楼层枋 + 檐枋 + 后墙木柱
  const fxx = -face * (W / 2 + 0.02);
  for (const sz of [-D / 2 + 0.3, -1.8, 1.8, D / 2 - 0.3]) h.add(box(0.36, H, 0.36, timberM, fxx, y0 + H / 2, sz));
  for (const sz of [-D / 2 + 0.3, D / 2 - 0.3]) h.add(box(0.34, H, 0.34, timberM, -fxx, y0 + H / 2, sz));
  h.add(box(W + 0.3, 0.36, D + 0.2, timberM, 0, y0 + 3.25, 0));      // 楼层枋
  h.add(box(W + 0.3, 0.3, D + 0.2, timberM, 0, y0 + H - 0.14, 0));   // 檐枋
  // 一层铺板门（3 开间）+ 门楣
  for (const sz of [-3.4, 0, 3.4]) {
    h.add(box(0.16, 2.55, 2.7, plankM, fxx - face * 0.06, y0 + 0.6 + 1.28, sz));
    h.add(box(0.2, 0.22, 2.9, timberM, fxx - face * 0.06, y0 + 3.28, sz)); // 门楣
  }
  // 二层木格窗（3 樘）
  for (const sz of [-3.4, 0, 3.4]) {
    h.add(box(0.16, 1.7, 2.1, latticeM, fxx - face * 0.05, y0 + 4.75, sz));
    h.add(box(0.22, 0.16, 2.5, timberM, fxx - face * 0.05, y0 + 3.82, sz)); // 窗台
  }
  // 大挑檐双坡顶：前坡长（出挑到街上 1.5 m+），后坡短；屋脊小青瓦
  const rh = 1.75, runF = 5.4, runB = 4.4;
  const sF = -face;  // 前坡朝向街
  const lenF = Math.hypot(runF, rh), lenB = Math.hypot(runB, rh);
  const slF = box(lenF, 0.32, D + 1.5, roofM, sF * runF / 2, y0 + H + rh / 2, 0); slF.rotation.z = -sF * Math.atan2(rh, runF); h.add(slF);
  const slB = box(lenB, 0.32, D + 1.3, roofM, -sF * runB / 2, y0 + H + rh / 2, 0); slB.rotation.z = -(-sF) * Math.atan2(rh, runB); h.add(slB);
  h.add(box(0.62, 0.44, D + 1.56, lambert(0x3a3f43), 0, y0 + H + rh + 0.1, 0));   // 屋脊
  // 挑枋（檐下斜挑木）+ 檐口封檐板
  for (const sz of [-3.6, 0, 3.6]) {
    const br = box(1.9, 0.2, 0.2, timberM, fxx + sF * 0.85, y0 + H - 0.5, sz); h.add(br);
    const br2 = box(1.6, 0.18, 0.18, timberM, fxx + sF * 0.72, y0 + H - 1.0, sz + 0.9); br2.rotation.z = sF * 0.55; h.add(br2);
  }
  h.add(box(0.16, 0.26, D + 1.5, timberM, fxx + sF * 1.62, y0 + H - 0.1, 0)); // 封檐板
  // 檐下红灯笼（3 盏）
  const lx = fxx + sF * 1.05;
  for (const sz of [-3.4, 0, 3.4]) {
    h.add(cyl(0.03, 0.03, 0.5, 4, timberM, lx, y0 + H - 0.45, sz));
    const lan = new THREE.Mesh(new THREE.SphereGeometry(0.34, 10, 8), lanternM); lan.position.set(lx, y0 + H - 1.0, sz); h.add(lan);
  }
  if (ry) h.rotation.y = ry;
  h.position.set(cx, 0, cz);
  g.add(h);
}
// 临河吊脚楼（V3.4 新增，对照贡井河街 / 艾叶古镇照片）：局部 +x 朝河
// 底层架空木柱 + 二层木板壁屋身 + 临河挑廊/花格栏杆/木格窗 + 悬山青瓦顶 + 红灯笼
function diaojiaolou(g, cx, cz, ry, opts) {
  const o = opts || {};
  const wallM = o.wallM || lambert(0xdcd6c8), timberM = o.timberM || lambert(0x5d4632), tileM = o.tileM || lambert(0x474c50);
  const lanternM = o.lanternM || lambert(0xd8352a, 0xff3a20, 1.25);
  const yb = o.yb !== undefined ? o.yb : 0;     // 地面/岸顶基准高度
  const W = 7.2, D = 9.2, floorY = yb + 1.55;   // 屋身楼板标高（架空 1.55 m）
  const h = new THREE.Group();
  const woodM = WOODWALL_M(), latticeM = LATTICE_M(), railM = lmTexMat('woodrail', 2, 1);
  // 底部架空木柱（前排落入河滩/岸脚，后排落在岸上）+ 横枋 + 斜撑
  for (const sz of [-D / 2 + 0.5, -1.55, 1.55, D / 2 - 0.5]) {
    h.add(box(0.3, 1.75, 0.3, timberM, W / 2 - 0.35, yb + 0.85, sz));     // 前柱
    h.add(box(0.3, 1.75, 0.3, timberM, -W / 2 + 0.35, yb + 0.85, sz));    // 后柱
    h.add(box(0.22, 0.22, W - 0.5, timberM, 0, floorY - 0.35, sz));       // 横枋
    const br = box(0.2, 0.2, 1.9, timberM, W / 2 - 0.3, floorY - 0.85, sz); br.rotation.x = 0.72; h.add(br); // 斜撑
  }
  // 楼板 + 临河挑廊
  h.add(box(W + 2.0, 0.26, D + 0.4, timberM, 0.55, floorY, 0));
  // 屋身木板壁（3.55 m 高）
  h.add(box(W, 3.55, D, woodM, 0, floorY + 1.9, 0));
  // 前立面：木格窗 3 樘 + 门
  for (const sz of [-3.0, 0, 3.0]) {
    h.add(box(0.16, 1.55, 2.2, latticeM, W / 2 + 0.03, floorY + 2.35, sz));
  }
  // 挑廊立柱 + 绿色花格栏杆 + 扶手
  const pxEdge = W / 2 + 1.5;
  for (const sz of [-D / 2, -1.55, 1.55, D / 2]) h.add(box(0.26, 3.6, 0.26, timberM, pxEdge, floorY + 1.85, sz));
  h.add(box(0.12, 0.9, D + 0.2, railM, pxEdge, floorY + 0.62, 0));
  h.add(box(0.16, 0.14, D + 0.3, timberM, pxEdge, floorY + 1.12, 0));
  for (const sz of [-D / 2, D / 2]) { h.add(box(1.6, 0.12, 0.9, railM, W / 2 + 0.75, floorY + 0.62, sz)); h.add(box(1.7, 0.14, 0.16, timberM, W / 2 + 0.75, floorY + 1.12, sz)); }
  // 悬山青瓦顶（屋脊沿 z 向，前檐出挑覆盖挑廊）
  const rh = 1.65, runF = 5.4, runB = 4.6;
  const lenF = Math.hypot(runF, rh), lenB = Math.hypot(runB, rh);
  const slF = box(lenF, 0.3, D + 1.5, lmTexMat('roof', 2, 2), runF / 2 - 0.25, floorY + 3.7 + rh / 2, 0); slF.rotation.z = -Math.atan2(rh, runF); h.add(slF);
  const slB = box(lenB, 0.3, D + 1.3, lmTexMat('roof', 2, 2), -runB / 2 + 0.25, floorY + 3.7 + rh / 2, 0); slB.rotation.z = Math.atan2(rh, runB); h.add(slB);
  h.add(box(0.6, 0.42, D + 1.56, lambert(0x3a3f43), 0, floorY + 3.7 + rh + 0.08, 0));
  // 挑廊檐下灯笼 2 盏
  for (const sz of [-2.8, 2.8]) {
    const lan = new THREE.Mesh(new THREE.SphereGeometry(0.32, 10, 8), lanternM); lan.position.set(pxEdge - 0.5, floorY + 2.5, sz); h.add(lan);
  }
  if (ry) h.rotation.y = ry;
  h.position.set(cx, 0, cz);
  g.add(h);
}
function gongjingBoat(g, x, y, z, ry, wood, woodL) {
  const b = new THREE.Group();
  b.add(box(3.4, 1.1, 12, wood, 0, 0.55, 0));
  b.add(box(2.8, 0.25, 11, woodL, 0, 1.12, 0));
  b.add(box(2.2, 1.7, 3.4, wood, 0, 1.9, -2.6));
  b.add(cyl(0.11, 0.14, 7, 6, lambert(0x4f3622), 0, 3.4, 2.2));
  b.position.set(x, y, z); b.rotation.y = ry;
  g.add(b);
}
// =====================================================================
//  V3.5 贡井老街历史文化街区：具体建筑单体（对照实景照片）
//  南华宫（广东会馆）· 陈家祠堂 · 大公井遗址 · 顺岩井独脚天车 · 千佛寺山门
//  均以局部坐标建模（正面朝 +z，原点在建筑中心地面），由 buildLandmarkGongjing 摆放
// =====================================================================
// 南华宫：临街白墙门楼（石框中门 + 两座翘檐小门罩 + 灰塑腰线）+ 院落 + 两层木构戏楼（翘角歇山顶、红柱、花格栏杆）+ 两侧厢廊
function buildNanhuaGong(g, cx, cz, ry) {
  const p = new THREE.Group();
  const white = lambert(0xe6e1d4), stone = lambert(0xb3ad9f), stoneD = lambert(0x948e82);
  const tile = lambert(0x4a4f54), ridge = lambert(0x3a3f44), wood = lambert(0x4a3324), redC = lambert(0x8b3226);
  const gold = lambert(0xd8ad4e, 0xb08018, 0.5), latticeM = LATTICE_M(), railM = lmTexMat('rail', 1, 1);
  const roofTex = lmTexMat('roof', 3, 2), stoneTex = lmTexMat('stone', 2, 2);
  // 院落青石板
  p.add(box(27, 0.28, 30, stoneTex, 0, 0.14, -9));
  // ① 临街门楼（白墙 + 灰塑腰线 + 石框中门 + 两侧翘檐小门）
  p.add(box(27, 7.6, 3.2, white, 0, 3.8, 6.2));
  p.add(box(27.4, 0.5, 3.8, tile, 0, 7.75, 6.2));
  p.add(box(27.2, 1.0, 3.5, stoneTex, 0, 0.5, 6.2));
  p.add(box(27.5, 0.5, 3.6, lambert(0x8d8880), 0, 7.0, 6.2));
  p.add(box(4.8, 5.6, 0.7, stoneTex, 0, 2.9, 7.85));
  p.add(box(2.9, 4.3, 0.4, lambert(0x241c14), 0, 2.35, 8.15));
  p.add(box(3.9, 0.7, 0.8, stoneD, 0, 5.9, 7.9));
  for (const sx of [-1, 1]) {
    p.add(box(1.0, 3.2, 0.95, stoneD, sx * 8.3, 1.9, 7.7));
    p.add(box(1.7, 2.4, 0.3, lambert(0x5a3a24), sx * 8.3, 1.8, 7.92));
    p.add(box(4.6, 0.42, 1.7, tile, sx * 8.3, 4.65, 7.95));
    p.add(box(3.4, 0.32, 1.3, ridge, sx * 8.3, 5.1, 7.95));
    for (const s2 of [-1, 1]) { const h = box(1.2, 0.32, 0.42, ridge, sx * 8.3 + s2 * 2.1, 5.0, 8.2); h.rotation.z = s2 * 0.5; p.add(h); }
  }
  const gateSign = signPlane('南华宫', null, 4.8, 1.5, 'rgba(22,16,10,.94)', '#f1d38a');
  gateSign.position.set(0, 6.55, 8.08); p.add(gateSign);
  // ② 正殿 / 戏楼（两层木构，翘角歇山顶）
  const bz = -14;
  p.add(box(21, 1.0, 11, stoneTex, 0, 0.5, bz));
  p.add(box(19, 6.2, 9, wood, 0, 1.0 + 3.1, bz));
  p.add(box(19.8, 0.5, 9.8, redC, 0, 7.35, bz));
  p.add(box(17, 4.2, 7.6, wood, 0, 7.6 + 2.1, bz - 0.5));
  for (const sx of [-8.6, -3.2, 3.2, 8.6]) p.add(box(0.55, 6.4, 0.55, redC, sx, 1.0 + 3.2, bz + 4.6));
  for (let i = 0; i < 5; i++) p.add(box(3.2, 2.5, 0.2, latticeM, (i - 2) * 3.5, 8.85, bz + 3.35));
  p.add(box(18.4, 0.9, 0.24, railM, 0, 7.95, bz + 4.6));
  p.add(box(18.6, 0.16, 0.34, gold, 0, 8.45, bz + 4.6));
  for (const sx of [-8.2, -4.1, 0, 4.1, 8.2]) p.add(box(2.5, 3.3, 0.25, lambert(0x2c2118), sx, 2.85, bz + 4.5));
  const roof = makeChineseRoof(21, 11.5, 4.4, roofTex, ridge); roof.position.set(0, 12.0, bz); p.add(roof);
  // ③ 两侧厢廊（两层木构：一层门洞 + 二层木格窗 + 青瓦坡顶）
  for (const sx of [-1, 1]) {
    const rx = sx * 11.6;
    p.add(box(4.2, 6.4, 20, wood, rx, 3.2, -6));
    p.add(box(4.7, 0.42, 20.6, redC, rx, 3.3, -6));
    for (let i = 0; i < 6; i++) {
      p.add(box(0.22, 2.0, 2.2, latticeM, rx - sx * 2.16, 4.7, -14 + i * 3.2));
      p.add(box(0.22, 2.4, 2.4, lambert(0x2c2118), rx - sx * 2.16, 1.6, -14 + i * 3.2));
    }
    const sr = box(5.8, 0.34, 21.4, roofTex, rx + sx * 1.0, 6.95, -6); sr.rotation.z = -sx * 0.42; p.add(sr);
    const sr2 = box(3.2, 0.34, 21.4, roofTex, rx - sx * 1.7, 7.0, -6); sr2.rotation.z = sx * 0.5; p.add(sr2);
  }
  const lanM = lambert(0xd8352a, 0xff3a20, 1.25);
  for (const sx of [-3.6, 3.6]) { const l = new THREE.Mesh(new THREE.SphereGeometry(0.44, 10, 8), lanM); l.position.set(sx, 6.15, 8.4); p.add(l); }
  p.position.set(cx, 0, cz); if (ry) p.rotation.y = ry; g.add(p);
}
// 陈家祠堂：灰砖门楼（石框大门 + 翘角小屋顶 + 匾额）+ 院落 + 两层木构戏楼（雕花栏杆 + 翘角歇山顶）+ 两侧厢房
function buildChenjiaci(g, cx, cz, ry) {
  const p = new THREE.Group();
  const brick = lambert(0x938e84), stone = lambert(0xb0aa9c), stoneD = lambert(0x8d877c), wood = lambert(0x46311f);
  const ridge = lambert(0x393e43), redC = lambert(0x7e2c22), dark = lambert(0x241c14), gold = lambert(0xd8ad4e, 0xb08018, 0.5);
  const roofTex = lmTexMat('roof', 3, 2), stoneTex = lmTexMat('stone', 2, 2), latticeM = LATTICE_M(), railM = lmTexMat('rail', 1, 1), wrail = lmTexMat('woodrail', 2, 1);
  p.add(box(22, 0.26, 26, stoneTex, 0, 0.13, -7));
  // ① 门楼（灰砖 + 翘角小屋顶 + 石框门）
  p.add(box(15, 7.4, 2.6, brick, 0, 3.7, 6.6));
  p.add(box(15.4, 0.7, 3.0, stoneD, 0, 0.35, 6.6));
  p.add(box(4.4, 5.0, 0.6, stoneTex, 0, 2.6, 7.95));
  p.add(box(2.9, 3.9, 0.3, dark, 0, 2.1, 8.12));
  p.add(box(3.8, 0.6, 0.75, stone, 0, 5.3, 7.95));
  const gr = makeChineseRoof(14.4, 4.4, 2.3, roofTex, ridge); gr.position.set(0, 7.5, 6.6); p.add(gr);
  const gs = signPlane('陈家祠堂', null, 4.4, 1.3, 'rgba(18,14,10,.95)', '#f1d38a'); gs.position.set(0, 5.95, 8.15); p.add(gs);
  const lanM = lambert(0xd8352a, 0xff3a20, 1.25);
  for (const sx of [-4.4, 4.4]) { const l = new THREE.Mesh(new THREE.SphereGeometry(0.4, 10, 8), lanM); l.position.set(sx, 5.7, 8.3); p.add(l); }
  // ② 戏楼（两层木构：一层柱廊戏台 + 二层花格栏杆 + 木格窗）
  const bz = -13;
  p.add(box(17, 0.9, 9, stoneTex, 0, 0.45, bz));
  p.add(box(15.6, 3.2, 7.4, wood, 0, 2.5, bz));
  p.add(box(16.2, 0.45, 8.0, redC, 0, 4.25, bz));
  p.add(box(14.6, 3.4, 6.0, wood, 0, 4.5 + 1.7, bz - 0.6));
  for (const sx of [-6.6, -2.2, 2.2, 6.6]) p.add(box(0.5, 3.2, 0.5, redC, sx, 2.5, bz + 3.9));
  p.add(box(15.8, 0.9, 0.22, wrail, 0, 4.85, bz + 3.9));
  p.add(box(16.0, 0.16, 0.32, gold, 0, 5.35, bz + 3.9));
  for (let i = 0; i < 4; i++) p.add(box(2.6, 2.2, 0.2, latticeM, (i - 1.5) * 3.4, 6.5, bz + 2.45));
  for (const sx of [-4.6, -1.5, 1.5, 4.6]) p.add(box(2.4, 2.6, 0.25, dark, sx, 2.4, bz + 3.72));
  const roof = makeChineseRoof(17, 9.6, 3.9, roofTex, ridge); roof.position.set(0, 7.9, bz - 0.3); p.add(roof);
  // ③ 两侧厢房（一层：木格窗 + 青瓦单坡）
  for (const sx of [-1, 1]) {
    const rx = sx * 9.6;
    p.add(box(3.6, 4.6, 16, lambert(0x8a8478), rx, 2.3, -5));
    for (let i = 0; i < 4; i++) p.add(box(0.2, 1.8, 2.4, latticeM, rx - sx * 1.86, 2.6, -11 + i * 4));
    const sr = box(5.2, 0.34, 17.2, roofTex, rx + sx * 0.9, 5.0, -5); sr.rotation.z = -sx * 0.4; p.add(sr);
  }
  p.position.set(cx, 0, cz); if (ry) p.rotation.y = ry; g.add(p);
}
// 大公井遗址：三块巨石垒成的「石棚」纪念碑（两侧巨岩 + 横卧巨石额枋，石面刻云纹带）+ 木框匾「大公井」+ 井口石台 + 石碑
function buildDagongjing(g, cx, cz, ry) {
  const p = new THREE.Group();
  const rock = lmTexMat('stone', 2, 2), rockL = lambert(0xaeaa9c), rockD = lambert(0x807c70), moss = lambert(0x5d7a45);
  // 石棚：左墩 / 右墩 / 横梁
  const l1 = box(3.4, 4.4, 2.6, rock, -3.2, 2.2, 0); l1.rotation.z = 0.04; p.add(l1);
  const r1 = box(3.6, 4.8, 2.8, rock, 3.3, 2.4, 0); r1.rotation.z = -0.05; p.add(r1);
  const beam = box(9.6, 2.7, 2.4, rock, 0.1, 6.3, 0); beam.rotation.z = 0.035; p.add(beam);
  p.add(box(8.2, 0.5, 2.5, rockL, 0.1, 6.35, 0.05));          // 石面云纹带（浅色刻线）
  p.add(box(8.2, 0.28, 2.52, rockD, 0.1, 5.6, 0.05));
  for (const [bx, bz, br] of [[-4.6, 1.2, 1.3], [4.9, -0.9, 1.5], [-1.2, 1.6, 1.0]]) {
    const b = new THREE.Mesh(new THREE.SphereGeometry(br, 7, 5), rock); b.position.set(bx, br * 0.5, bz); b.scale.y = 0.75; p.add(b);
  }
  // 井口石台（圆台 + 深色井口）
  p.add(cyl(2.4, 2.7, 0.8, 12, rockL, 0, 0.4, 2.6));
  p.add(cyl(0.95, 0.95, 0.12, 12, lambert(0x1e1a15), 0, 0.84, 2.6));
  // 木框匾额「大公井」（立于石棚前）
  for (const sx of [-2.2, 2.2]) p.add(box(0.34, 3.2, 0.34, lambert(0x5d4632), sx, 1.6, 4.6));
  p.add(box(5.4, 0.4, 0.42, lambert(0x6b4a2c), 0, 3.3, 4.6));
  p.add(box(4.8, 1.5, 0.3, lambert(0x1c2a3c), 0, 2.5, 4.62));
  const bs = signPlane('大公井', null, 4.2, 1.3, 'rgba(18,30,48,.96)', '#f3efe2'); bs.position.set(0, 2.5, 4.8); p.add(bs);
  // 石碑（遗址说明碑）
  p.add(box(2.2, 0.5, 1.1, rockD, 5.6, 0.25, 3.4));
  const stele = box(1.5, 2.6, 0.42, rockL, 5.6, 1.8, 3.4); stele.rotation.x = -0.06; p.add(stele);
  p.add(box(0.9, 0.5, 0.44, rockD, 5.6, 2.5, 3.44));
  // 草丛
  for (const [sx, sz, sr] of [[-5.8, -1.8, 0.9], [6.4, 1.6, 1.0], [-3.8, 2.9, 0.7], [3.2, -2.2, 0.8]]) {
    const gr = new THREE.Mesh(new THREE.SphereGeometry(sr, 7, 5), moss); gr.position.set(sx, sr * 0.6, sz); gr.scale.y = 0.65; p.add(gr);
  }
  p.position.set(cx, 0, cz); if (ry) p.rotation.y = ry; g.add(p);
}
// 顺岩井独脚天车：30 m 斜立主柱（80°，带木箍 + 横档）+ 天箍头 + 井口木屋 + 茅草棚 + 推卤大车 + 石碑
function buildShunyanjing(g, cx, cz, ry) {
  const p = new THREE.Group();
  const wood = lambert(0x6a4c2e), woodD = lambert(0x4c3620), thatch = lambert(0xb2965c), thatchD = lambert(0x94794a), rockL = lambert(0xaeaa9c);
  // 主柱（斜靠岩壁，局部 +x 倾）
  const H = 30;
  const piv = new THREE.Group(); piv.rotation.z = -0.16;
  piv.add(cyl(0.36, 0.62, H, 8, wood, 0, H / 2, 0));
  for (let i = 0; i < 13; i++) { const r = 0.68 - i * 0.015; piv.add(cyl(r, r, 0.26, 8, woodD, 0, 1.6 + i * 2.15, 0)); }
  for (let i = 0; i < 12; i++) { piv.add(box(1.6, 0.14, 0.14, woodD, 0.7, 2.3 + i * 2.15, 0)); piv.add(box(1.6, 0.14, 0.14, woodD, -0.7, 2.3 + i * 2.15, 0)); }
  piv.add(box(1.1, 0.9, 0.55, woodD, 0, H + 0.1, 0));           // 天箍头
  piv.add(box(2.4, 0.16, 0.16, wood, 0.5, H - 0.6, 0));          // 天辊横担
  p.add(piv);
  // 井口木屋 + 四坡茅草顶
  p.add(box(3.0, 2.5, 2.8, wood, 0, 1.25, 0));
  p.add(box(2.2, 2.1, 0.2, lambert(0x241c14), 0, 1.1, 1.42));
  const th = new THREE.Mesh(new THREE.ConeGeometry(3.0, 1.5, 4), thatch); th.rotation.y = Math.PI / 4; th.position.set(0, 3.25, 0); p.add(th);
  // 茅草棚（四柱 + 茅草双坡顶）
  const sx0 = 6.6, sz0 = 2.2;
  for (const [ax, az] of [[-3.4, -2], [3.4, -2], [-3.4, 2], [3.4, 2]]) p.add(box(0.26, 3.0, 0.26, wood, sx0 + ax, 1.5, sz0 + az));
  const tr1 = box(8.0, 0.42, 2.6, thatch, sx0, 3.3, sz0 + 1.1); tr1.rotation.x = 0.5; p.add(tr1);
  const tr2 = box(8.0, 0.42, 2.6, thatchD, sx0, 3.3, sz0 - 1.1); tr2.rotation.x = -0.5; p.add(tr2);
  p.add(box(8.2, 0.34, 0.5, thatchD, sx0, 3.95, sz0));
  // 推卤大车（木轮 + 轮轴 + 摇柄）
  const wheel = new THREE.Mesh(new THREE.CylinderGeometry(1.8, 1.8, 0.34, 16), woodD); wheel.rotation.z = Math.PI / 2; wheel.position.set(2.8, 1.85, 2.4); p.add(wheel);
  for (let i = 0; i < 4; i++) { const sp = box(0.2, 3.4, 0.2, wood, 2.8, 1.85, 2.4); sp.rotation.x = i * Math.PI / 4; p.add(sp); }
  p.add(cyl(0.2, 0.2, 1.6, 6, wood, 3.4, 1.85, 2.4));
  p.add(box(0.24, 0.24, 2.4, wood, 2.8, 1.85, 1.4));
  // 石碑「顺岩井」
  p.add(box(1.8, 0.5, 0.9, rockL, -4.6, 0.25, 3.0));
  p.add(box(1.1, 2.2, 0.4, rockL, -4.6, 1.6, 3.0));
  p.position.set(cx, 0, cz); if (ry) p.rotation.y = ry; g.add(p);
}
// 千佛寺山门：3 级石阶 + 白墙（石墙脚）+ 木门 + 匾「千佛寺」+ 翘角歇山顶 + 一对石狮 + 红灯笼
function buildQianfusi(g, cx, cz, ry) {
  const p = new THREE.Group();
  const white = lambert(0xe4dfd2), stone = lmTexMat('stone', 2, 2), stoneD = lambert(0x8d877c), wood = lambert(0x5a3c24);
  const ridge = lambert(0x393e43), roofTex = lmTexMat('roof', 3, 2), redC = lambert(0x8b3226);
  for (let k = 0; k < 3; k++) p.add(box(11 - k * 1.2, 0.3, 1.3, stoneD, 0, 0.75 - k * 0.3, 3.2 + k * 1.1));
  p.add(box(11, 5.8, 1.8, white, 0, 2.9, 0));
  p.add(box(11.2, 0.9, 2.0, stone, 0, 0.45, 0));
  p.add(box(4.2, 4.2, 0.5, stoneD, 0, 2.2, 0.95));
  p.add(box(2.8, 3.5, 0.3, lambert(0x2c1f15), 0, 1.9, 1.12));
  for (const sx of [-1, 1]) p.add(box(0.5, 4.0, 0.6, redC, sx * 2.5, 2.0, 1.0));
  const r = makeChineseRoof(11.4, 4.6, 2.6, roofTex, ridge); r.position.set(0, 5.8, 0); p.add(r);
  const qs = signPlane('千佛寺', null, 3.6, 1.2, 'rgba(20,14,10,.95)', '#f1d38a'); qs.position.set(0, 4.55, 1.3); p.add(qs);
  const lanM = lambert(0xd8352a, 0xff3a20, 1.25);
  for (const sx of [-3.2, 3.2]) { const l = new THREE.Mesh(new THREE.SphereGeometry(0.38, 10, 8), lanM); l.position.set(sx, 4.4, 1.5); p.add(l); }
  for (const sx of [-3.6, 3.6]) { // 石狮（简化为石座 + 蹲狮体块）
    p.add(box(1.1, 0.9, 1.3, stoneD, sx, 0.45, 2.5));
    p.add(box(0.8, 1.0, 1.0, lambert(0xb8b2a4), sx, 1.4, 2.5));
    const hd = new THREE.Mesh(new THREE.SphereGeometry(0.46, 8, 6), lambert(0xb8b2a4)); hd.position.set(sx, 2.15, 2.7); p.add(hd);
  }
  p.position.set(cx, 0, cz); if (ry) p.rotation.y = ry; g.add(p);
}
function buildLandmarkGongjing(lm) {
  const g = new THREE.Group();
  const stone = lambert(0xb9b3a5), stoneD = lambert(0x9d978b), tile = lambert(0x474c50), timber = lambert(0x5d4632);
  const wallM = lambert(0xdcd6c8), winM = lambert(0x3a2f26, 0xffc25a, 0.3), lanternM = lambert(0xd8352a, 0xff3a20, 1.25);
  g.add(box(104, 0.6, 76, lambert(0x8a867c), 0, 0.3, 0));              // V3.3 收小广场为街面（104×76）
  g.add(box(10, 0.66, 66, lambert(0x9c968c), 0, 0.33, -4));           // 青石板老街
  // ----- 三间四柱石牌坊（入口朝 +z）-----
  const gz = 30;
  for (const px of [-7.6, -2.7, 2.7, 7.6]) {
    g.add(box(1.6, 1.1, 1.6, stoneD, px, 0.6 + 0.55, gz));
    g.add(box(0.95, 8.4, 0.95, stone, px, 0.6 + 4.2, gz));
    g.add(box(1.25, 0.35, 1.25, stoneD, px, 0.6 + 8.6, gz));
  }
  g.add(box(17.6, 0.95, 1.1, stone, 0, 0.6 + 7.4, gz));
  g.add(box(17.0, 0.7, 0.8, stoneD, 0, 0.6 + 6.1, gz));
  for (const [bw, bx, by] of [[8.8, 0, 10.6], [4.8, -5.2, 9.15], [4.8, 5.2, 9.15]]) {
    g.add(box(bw, 0.36, 2.2, tile, bx, 0.6 + by, gz));
    g.add(box(bw * 0.86, 0.5, 1.2, lambert(0x3c4044), bx, 0.6 + by + 0.4, gz));
  }
  const plaque = makeSign('贡井老街', '河街历史文化街区 · 贡井盐场', 9.4, 2.5, 'rgba(30,22,14,.95)', '#ffcf6a');
  plaque.position.set(0, 0.6 + 9.9, gz + 0.3); g.add(plaque);
  // ----- 街两侧川南民居 / 铺面（各 5 栋，沿街直线排布，门窗朝街）-----
  for (const s of [-1, 1]) for (let i = 0; i < 5; i++) gongjingHouse(g, s * 10.8, 18 - i * 11.3, s, wallM, timber, tile, winM, lanternM);
  // ----- 老街南口盐码头：下行石阶 + 系船桩 + 盐船 -----
  for (let k = 0; k < 4; k++) g.add(box(16 - k * 2.2, 0.42, 1.9, stoneD, 0, 0.6 - k * 0.15, -35 - k * 1.9));
  for (const bx of [-8.6, 8.6]) g.add(cyl(0.24, 0.3, 1.3, 8, timber, bx, 0.6 + 0.65, -35.5));
  gongjingBoat(g, -7.2, 0.05, -43.6, 0.16, lambert(0x6a4a30), lambert(0x9a7a52));
  gongjingBoat(g, 6.8, 0.05, -44.6, -0.1, lambert(0x5f4229), lambert(0x8f6f4a));
  // ----- V3.3 河街：沿旭水河岸（镇侧）的条石堡坎 + 临河吊脚楼 + 石阶码头「河街码头」+ 泊船 + 接驳石板路 -----
  const banks = riverBankSegs(lm.x, lm.z, 440, 2.2);
  if (banks.length) {
    const bankM = lambert(0x8f897d), bankM2 = lambert(0x7d776c);
    // ① 先找「石阶码头」位置：距广场最近的岸线采样点
    let nearestBank = null, nbD = 1e9;
    for (const s of banks) for (let d = 2; d < s.L; d += 5) {
      const px = s.ax + s.tx * d, pz = s.az + s.tz * d, dd = Math.hypot(px, pz);
      if (dd < nbD) { nbD = dd; nearestBank = { x: px, z: pz, nx: s.nx, nz: s.nz, tx: s.tx, tz: s.tz }; }
    }
    // ② 堡坎 + 临河吊脚楼（码头两侧各留 9 m 空档，只在河街段 z −40..200 内布置）
    let hc = 0;
    for (const s of banks) {
      const ang = Math.atan2(s.bx - s.ax, s.bz - s.az);
      const mx = (s.ax + s.bx) / 2, mz = (s.az + s.bz) / 2;
      // 堡坎墙身（顶 1.32，底 -1.5）+ 压顶条石
      const wall = box(3.2, 2.8, s.L + 2.6, bankM, mx, -0.22, mz); wall.rotation.y = ang; g.add(wall);
      const cap = box(3.9, 0.34, s.L + 2.6, bankM2, mx, 1.32, mz); cap.rotation.y = ang; g.add(cap);
      // 临河吊脚楼：距岸线（镇侧）5.8 m 一排，门窗朝河
      const ryH = Math.atan2(s.nz, -s.nx);
      for (let d = 7; d < s.L - 5; d += 13.4) {
        const px = s.ax + s.tx * d, pz = s.az + s.tz * d;
        if (px * px + pz * pz < 95 * 95) continue;                 // 不压广场
        if (pz < -45 || pz > 205 || px < 120 || px > 330) continue; // 只布置河街段
        if (nearestBank && Math.hypot(px - nearestBank.x, pz - nearestBank.z) < 9.5) continue; // 码头口留空
        diaojiaolou(g, px + s.nx * 5.8, pz + s.nz * 5.8, ryH, { wallM, timberM: timber, tileM: tile, lanternM, yb: 0 });
        hc++;
      }
      // 河街石板路：吊脚楼后街（距岸线 15.8 m，宽 6.2 m 的青石板街）
      if (mz > -45 && mz < 215 && mx > 118 && mx < 335) {
        const pd = box(6.2, 0.26, s.L + 1.4, lmTexMat('stone', 2, 1), mx + s.nx * 15.8, 0.13, mz + s.nz * 15.8);
        pd.rotation.y = ang; g.add(pd);
        for (const s2 of [-1, 1]) { const kb = box(0.5, 0.36, s.L + 1.4, stoneD, mx + s.nx * (15.8 + s2 * 3.35), 0.18, mz + s.nz * (15.8 + s2 * 3.35)); kb.rotation.y = ang; g.add(kb); }
      }
    }
    if (nearestBank) {
      const { x, z, nx, nz, tx, tz } = nearestBank;
      const ryT = Math.atan2(-tz, tx);   // 局部 x 轴沿河岸切线（石阶 / 牌坊横跨码头方向）
      // 石阶码头：从岸顶向河面下行 4 级
      for (let k = 0; k < 4; k++) {
        const st = box(4.8, 0.55, 2.1, bankM2, x - nx * (1.0 + k * 1.95), 1.04 - k * 0.44, z - nz * (1.0 + k * 1.95));
        st.rotation.y = ryT; g.add(st);
      }
      // 码头牌坊「河街码头」（立在岸上，横跨石阶）
      const gate = new THREE.Group();
      for (const sx of [-1, 1]) { gate.add(box(1.1, 0.7, 1.1, stoneD, sx * 3.6, 0.35, 0)); gate.add(box(0.62, 4.6, 0.62, stone, sx * 3.6, 3.0, 0)); }
      gate.add(box(8.6, 0.62, 0.9, stone, 0, 5.2, 0));
      gate.add(box(9.4, 0.32, 1.7, tile, 0, 5.72, 0));
      const gs = signPlane('河街码头', null, 4.8, 1.35, 'rgba(30,22,14,.95)', '#ffcf6a'); gs.position.set(0, 4.35, -0.5); gate.add(gs);
      gate.position.set(x + nx * 3.2, 0.06, z + nz * 3.2); gate.rotation.y = ryT; g.add(gate);
      // 系船桩 + 泊船（水面 y≈0.16）
      for (const s of [-1, 1]) g.add(cyl(0.22, 0.28, 1.4, 8, timber, x + tx * s * 5.4 + nx * 1.4, 1.1, z + tz * s * 5.4 + nz * 1.4));
      const bAng = Math.atan2(tx, tz);
      gongjingBoat(g, x - nx * 17 - tx * 6, 0.16, z - nz * 17 - tz * 6, bAng, lambert(0x6a4a30), lambert(0x9a7a52));
      gongjingBoat(g, x - nx * 19 + tx * 7, 0.16, z - nz * 19 + tz * 7, bAng + 0.08, lambert(0x5f4229), lambert(0x8f6f4a));
      // 接驳石板路：老街广场东口 → 河街吊脚楼后街
      const p0 = [49, 30], p1 = [x + nx * 15.6, z + nz * 15.6];
      const pdx = p1[0] - p0[0], pdz = p1[1] - p0[1], plen = Math.hypot(pdx, pdz), pAng = Math.atan2(pdx, pdz);
      g.add((() => { const m = box(5.2, 0.24, plen, lambert(0x9c968c), (p0[0] + p1[0]) / 2, 0.12, (p0[1] + p1[1]) / 2); m.rotation.y = pAng; return m; })());
      for (const s of [-1, 1]) g.add((() => { const c = box(0.42, 0.34, plen, stoneD, (p0[0] + p1[0]) / 2 - pdz / plen * s * 2.75, 0.17, (p0[1] + p1[1]) / 2 + pdx / plen * s * 2.75); c.rotation.y = pAng; return c; })());
      // 路灯柱 2 对（石板路中段）
      for (const tt of [0.35, 0.7]) {
        const lx0 = p0[0] + pdx * tt, lz0 = p0[1] + pdz * tt;
        for (const s of [-1, 1]) {
          const lx = lx0 - pdz / plen * s * 3.5, lz = lz0 + pdx / plen * s * 3.5;
          g.add(cyl(0.16, 0.24, 2.5, 6, stoneD, lx, 1.25, lz));
          const cap2 = new THREE.Mesh(new THREE.SphereGeometry(0.36, 10, 8), lanternM); cap2.position.set(lx, 2.85, lz); g.add(cap2);
          g.add(box(0.85, 0.16, 0.85, tile, lx, 3.25, lz));
        }
      }
    }
  }
  // ----- V3.5 两级台地之间的「陡岩」+ 崖壁大石梯（老街台地 → 河街）+ 五处具体建筑单体 -----
  const rockM = lmTexMat('stone', 1, 1);
  for (let z = -54; z <= 208; z += 6.0) {
    if (z > 52 && z < 84) continue;       // 留出接驳石板路的石阶缺口
    const j = Math.floor(z * 13.7);
    const w = 6.0 + ((j & 3) * 1.0);
    let h = 2.6 + ((j % 5) * 0.5);
    if (z > 156 && z < 186) h *= 0.4;     // 千佛寺山门前崖壁放低，露出山门
    const rkx = 152 + ((j % 7) - 3) * 0.45;
    const rk = box(w, h + 1.0, 9.6, rockM, rkx, (h + 1.0) / 2 - 0.5, z); rk.rotation.y = ((j % 5) - 2) * 0.03; g.add(rk);
    if ((j & 1) === 0) { const b = new THREE.Mesh(new THREE.SphereGeometry(1.4 + (j % 3) * 0.35, 7, 5), rockM); b.position.set(rkx - 1.6, h + 0.1, z + 1.2); b.scale.y = 0.7; g.add(b); }
    if ((j % 3) === 0) { const bs = new THREE.Mesh(new THREE.SphereGeometry(1.6 + (j % 4) * 0.3, 8, 6), lambert(0x4c6a3a)); bs.position.set(rkx + 0.8, h + 1.0, z - 1.4); g.add(bs); }
  }
  for (let k = 0; k < 6; k++) g.add(box(8.4, 0.3, 1.7, stoneD, 148.2 + k * 1.3, 0.6 - k * 0.1 - 0.15, 68));
  for (const sz of [-1, 1]) g.add(box(8.6, 0.75, 0.9, stoneD, 152.2, 0.42, 68 + sz * 4.75));
  buildNanhuaGong(g, 34, 6, -Math.PI / 2);
  buildChenjiaci(g, 30, -58, 0);
  buildDagongjing(g, 76, 50, Math.PI);
  buildShunyanjing(g, 142, 128, 0);
  buildQianfusi(g, 143, 168, Math.PI / 2);
  const nameSign = (t, x, y, z) => { const s = makeSign(t, null, 8, 2.2, 'rgba(26,20,12,.92)', '#ffcf6a'); s.position.set(x, y, z); g.add(s); };
  nameSign('南华宫', 34, 17, 6); nameSign('陈家祠堂', 30, 17, -58); nameSign('大公井', 76, 11.5, 50);
  nameSign('顺岩井 · 独脚天车', 142, 33, 128); nameSign('千佛寺', 143, 14, 168);
  addLandmarkBase(lm, g);
}

// ---------------------------------------------------------------------
//  V3.1 贡井区地标 B：张家花园（张伯卿公馆）—— 民国中西合璧公馆 + 园林
// ---------------------------------------------------------------------
function buildLandmarkZhangGarden(lm) {
  const g = new THREE.Group();
  const brick = lambert(0xa8a398), brickD = lambert(0x8e897e), stone = lambert(0xbdb7a8), white = lambert(0xece7db);
  const tile = lambert(0x494d51), dark = lambert(0x32363a), glass = lambert(0x33526a, 0xffcf7a, 0.22);
  const green = lambert(0x30573c), water = lambert(0x2c6a88, 0x0d3a55, 0.3), red = lambert(0xb2372c, 0x8a1e16, 0.4);
  const y0 = 0.5;
  g.add(box(112, 0.5, 84, lambert(0x777a70), 0, 0.25, 2));
  // ----- 围墙 + 门楼 -----
  g.add(box(104, 1.9, 0.7, white, 0, y0 + 0.95, 36));
  g.add(box(104, 1.9, 0.7, white, 0, y0 + 0.95, -34));
  for (const sx of [-1, 1]) g.add(box(0.7, 1.9, 70, white, sx * 52, y0 + 0.95, 1));
  g.add(box(12, 5.2, 2.4, brick, 0, y0 + 2.6, 36));
  g.add(box(13.8, 0.5, 3.2, tile, 0, y0 + 5.45, 36));
  g.add(box(6.4, 3.2, 0.3, dark, 0, y0 + 1.6, 37.25));
  const gateSign = signPlane('张家花园', null, 7.2, 1.9, 'rgba(28,22,14,.94)', '#ffd27a');
  gateSign.position.set(0, y0 + 4.5, 37.3); g.add(gateSign);
  // ----- V3.4 主楼：对照实景照片重做的二层券廊洋楼 -----
  // 实景特征：米白墙身 + 双层拱券外廊；一层白色方墩拱券、二层红白螺旋纹圆柱；
  // 绿色陶瓷花格栏杆；楼层腰线与檐口为红白锯齿彩带灰塑；红框拱窗；灰瓦四坡顶 + 老虎窗；正面大石阶
  const plinth = lambert(0xb9b3a6), redF = lambert(0xa5342a), greenCap = lambert(0x2f6b4e), cream = lambert(0xe9e2d2);
  const tripeM = lmTexMat('tripe', 1, 2), railM = lmTexMat('rail', 1, 1), chevM = lmTexMat('chev', 10, 1), chevS = lmTexMat('chev', 3, 1);
  const yb = y0 + 1.1;                         // 台基顶（外廊地面）
  const zCol = 2.8;                            // 券廊立柱所在 z
  const nBay = 7, bayW = 4.2, halfW = nBay * bayW / 2;   // 29.4 m 面宽
  // 台基 + 正面大石阶（5 级，下到地面）
  g.add(box(46, 1.1, 27, stone, 0, y0 + 0.55, -8));
  for (let k = 0; k < 5; k++) g.add(box(17, 0.24, 1.15, plinth, 0, y0 + 1.1 - 0.22 * (k + 1) - 0.12, 5.5 + 0.55 + k * 1.05));
  for (const sx of [-1, 1]) g.add(box(0.7, 0.75, 5.6, plinth, sx * 8.85, y0 + 0.75, 8.0));
  // 主体墙身（米白抹灰）
  g.add(box(30.8, 10.2, 14, cream, 0, yb + 5.1, -7.5));
  // 楼层腰线 & 檐口：红白锯齿彩带（灰塑）+ 白色线脚
  g.add(box(31.9, 0.5, 15.2, chevM, 0, yb + 5.2, -7.2));
  g.add(box(32.1, 0.26, 15.4, cream, 0, yb + 5.62, -7.2));
  g.add(box(31.9, 0.45, 15.2, chevM, 0, yb + 9.92, -7.2));
  g.add(box(32.4, 0.34, 15.7, cream, 0, yb + 10.22, -7.2));
  // 一层券廊：白色方墩 + 红漆柱脚 + 绿柱头 + 半圆拱券
  for (let i = 0; i <= nBay; i++) {
    const x = -halfW + i * bayW;
    g.add(box(1.08, 0.55, 1.08, redF, x, yb + 0.27, zCol));           // 红漆柱脚
    g.add(box(0.92, 2.75, 0.92, plinth, x, yb + 0.55 + 1.38, zCol));  // 白色方墩
    g.add(box(1.02, 0.32, 1.02, greenCap, x, yb + 3.35, zCol));       // 绿色柱头
    g.add(box(1.1, 0.3, 1.7, cream, x, yb + 5.45, zCol));             // 托梁
  }
  for (let i = 0; i < nBay; i++) {
    const ax = -halfW + bayW * (i + 0.5);
    const arch = new THREE.Mesh(new THREE.CylinderGeometry(1.62, 1.62, 0.7, 12, 1, false, 0, Math.PI), cream);
    arch.rotation.order = 'ZYX'; arch.rotation.set(Math.PI / 2, 0, Math.PI / 2); arch.position.set(ax, yb + 3.45, zCol); g.add(arch);
    g.add(box(0.4, 0.56, 0.78, redF, ax, yb + 4.86, zCol));           // 拱顶红色拱心石
  }
  // 二层券廊：红白螺旋纹圆柱 + 拱券 + 绿色陶瓷花格栏杆
  for (let i = 0; i <= nBay; i++) {
    const x = -halfW + i * bayW;
    g.add(box(0.78, 0.28, 0.78, plinth, x, yb + 5.6, zCol));
    g.add(cyl(0.4, 0.44, 2.4, 12, tripeM, x, yb + 5.74 + 1.2, zCol));
    g.add(box(0.82, 0.3, 0.82, greenCap, x, yb + 8.24, zCol));        // 柱头
    g.add(box(0.95, 0.3, 1.5, cream, x, yb + 9.95, zCol));            // 檐下托梁
  }
  for (let i = 0; i < nBay; i++) {
    const ax = -halfW + bayW * (i + 0.5);
    const arch = new THREE.Mesh(new THREE.CylinderGeometry(1.62, 1.62, 0.66, 12, 1, false, 0, Math.PI), cream);
    arch.rotation.order = 'ZYX'; arch.rotation.set(Math.PI / 2, 0, Math.PI / 2); arch.position.set(ax, yb + 8.4, zCol); g.add(arch);
    g.add(box(0.4, 0.56, 0.74, redF, ax, yb + 9.78, zCol));            // 拱顶红色拱心石
    // 绿色花格栏杆 + 白色扶手
    g.add(box(bayW - 0.88, 0.86, 0.14, railM, ax, yb + 5.78, zCol));
    g.add(box(bayW - 0.8, 0.14, 0.22, cream, ax, yb + 6.28, zCol));
  }
  // 外廊顶板 / 二层楼板 / 外廊地面
  g.add(box(31.2, 0.3, 4.4, plinth, 0, yb + 0.15, 1.0));
  g.add(box(31.2, 0.36, 4.4, plinth, 0, yb + 5.36, 1.0));
  // 廊后墙面的门窗（红框拱窗 / 红框门）
  for (let i = 0; i < nBay; i++) {
    const bx = -halfW + bayW * (i + 0.5);
    // 一层：红框门/窗
    g.add(box(2.0, 3.1, 0.16, redF, bx, yb + 1.85, -0.42));
    g.add(box(1.6, 2.7, 0.18, dark, bx, yb + 1.75, -0.41));
    // 二层：红框拱窗
    g.add(box(1.8, 2.2, 0.16, redF, bx, yb + 7.0, -0.42));
    g.add(box(1.4, 1.85, 0.18, glass, bx, yb + 6.92, -0.41));
    const wa = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 0.9, 0.16, 10, 1, false, 0, Math.PI), redF);
    wa.rotation.order = 'ZYX'; wa.rotation.set(Math.PI / 2, 0, Math.PI / 2); wa.position.set(bx, yb + 8.1, -0.42); g.add(wa);
    const wa2 = new THREE.Mesh(new THREE.CylinderGeometry(0.72, 0.72, 0.18, 10, 1, false, 0, Math.PI), glass);
    wa2.rotation.order = 'ZYX'; wa2.rotation.set(Math.PI / 2, 0, Math.PI / 2); wa2.position.set(bx, yb + 8.1, -0.41); g.add(wa2);
  }
  // 灰瓦四坡顶 + 檐口 + 老虎窗 ×2
  const roof = new THREE.Mesh(new THREE.ConeGeometry(24.8, 5.2, 4), tile);
  roof.rotation.y = Math.PI / 4; roof.scale.z = 0.56; roof.position.set(0, yb + 10.3 + 2.6, -5.4); g.add(roof);
  for (const dx of [-7.6, 7.6]) {
    g.add(box(2.6, 1.9, 2.2, cream, dx, yb + 12.1, -1.3));
    g.add(box(1.5, 1.15, 0.2, glass, dx, yb + 12.25, -0.22));
    g.add(box(2.9, 0.34, 2.3, chevS, dx, yb + 13.16, -1.3));
    const dr = new THREE.Mesh(new THREE.ConeGeometry(2.05, 1.15, 4), tile); dr.rotation.y = Math.PI / 4; dr.scale.z = 0.72; dr.position.set(dx, yb + 13.9, -1.3); g.add(dr);
  }
  // 两侧翼楼（灰砖 + 红白彩带腰线 + 红框拱窗）
  for (const s of [-1, 1]) {
    const wx = s * 20.6, wz = -7.5;
    g.add(box(8.6, 8.8, 13.2, brickD, wx, yb + 4.4, wz));
    g.add(box(8.8, 0.45, 13.4, chevS, wx, yb + 5.15, wz));
    g.add(box(8.9, 0.3, 13.5, cream, wx, yb + 8.85, wz));
    const wr = new THREE.Mesh(new THREE.ConeGeometry(9.2, 3.0, 4), tile); wr.rotation.y = Math.PI / 4; wr.scale.z = 0.78; wr.position.set(wx, yb + 8.8 + 1.5, wz); g.add(wr);
    for (const wx2 of [-2.4, 0, 2.4]) {
      g.add(box(1.5, 2.2, 0.2, redF, wx + wx2, yb + 6.9, wz + 6.6));
      g.add(box(1.15, 1.85, 0.22, glass, wx + wx2, yb + 6.85, wz + 6.62));
    }
    g.add(box(1.6, 2.5, 0.2, redF, wx, yb + 2.05, wz + 6.6));
    g.add(box(1.2, 2.2, 0.22, glass, wx, yb + 1.95, wz + 6.62));
  }
  // ----- 园林：池塘 + 亭 + 假山 + 树 + 甬道 -----
  g.add(box(24, 0.26, 15, water, 26, y0 + 0.16, 16));
  for (const [bx, bz, bw, bd] of [[26, 8.2, 25, 0.7], [26, 23.8, 25, 0.7], [13.8, 16, 0.7, 15.6], [38.2, 16, 0.7, 15.6]]) g.add(box(bw, 0.5, bd, stone, bx, y0 + 0.25, bz));
  const px = -26, pz = 14;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) g.add(cyl(0.24, 0.28, 4.4, 8, red, px + sx * 2.5, y0 + 2.4, pz + sz * 2.5));
  g.add(box(6.6, 0.35, 6.6, red, px, y0 + 4.7, pz));
  const pr = new THREE.Mesh(new THREE.ConeGeometry(5.4, 2.6, 4), tile); pr.rotation.y = Math.PI / 4; pr.position.set(px, y0 + 6.2, pz); g.add(pr);
  g.add(cyl(0.12, 0.2, 1.6, 6, dark, px, y0 + 8.3, pz));
  for (const [rx, rz, rr] of [[-12, 22, 2.6], [-15.5, 24, 1.9], [-9, 24.5, 1.6]]) { const rock = new THREE.Mesh(new THREE.SphereGeometry(rr, 8, 6), lambert(0x8c8a84)); rock.position.set(rx, y0 + rr * 0.7, rz); rock.scale.y = 0.8; g.add(rock); }
  for (const [tx, tz, th] of [[12, 28, 5.5], [-36, 27, 6], [-42, -22, 5], [42, -24, 5.5], [13.5, 13, 5.4], [-14.5, 17, 6.4], [30, 30, 5.2], [-26, 30, 5.6]]) {
    g.add(cyl(0.28, 0.38, th, 6, lambert(0x5a4330), tx, y0 + th / 2, tz));
    const cn = new THREE.Mesh(new THREE.SphereGeometry(th * 0.42, 10, 8), green); cn.position.set(tx, y0 + th + th * 0.2, tz); g.add(cn);
  }
  g.add(box(3.2, 0.2, 30, lambert(0xbcb6a8), 0, y0 + 0.1, 20));
  const sign = makeSign('张家花园', '张伯卿公馆 · 民国九年', 18, 5, 'rgba(24,30,22,.92)', '#ffcf6a');
  sign.position.set(0, 22, -10); g.add(sign);
  addLandmarkBase(lm, g);
}

// ---------------------------------------------------------------------
//  V3.1 贡井区地标 C：艾叶古镇（艾叶滩）—— 门楼 + 古镇街屋 + 旭水河古石桥
// ---------------------------------------------------------------------
function buildLandmarkAiye(lm) {
  const g = new THREE.Group();
  const stone = lambert(0xb3ada0), stoneD = lambert(0x938d82), tile = lambert(0x474c50), timber = lambert(0x5d4632);
  const wallM = lambert(0xd7d1c2), winM = lambert(0x3a2f26, 0xffc25a, 0.3), lanternM = lambert(0xd8352a, 0xff3a20, 1.25);
  g.add(box(110, 0.6, 60, lambert(0x8a867c), 0, 0.3, 4));
  g.add(box(8, 0.66, 52, lambert(0x9c968c), 0, 0.33, 2));
  // ----- 古镇门楼（朝 +z）-----
  for (const px of [-5.4, 5.4]) { g.add(box(1.4, 1.0, 1.4, stoneD, px, 0.6 + 0.5, 22)); g.add(box(0.9, 8.0, 0.9, stone, px, 0.6 + 4.0, 22)); }
  g.add(box(13.2, 0.95, 1.05, stone, 0, 0.6 + 7.3, 22));
  g.add(box(13.8, 0.4, 2.0, tile, 0, 0.6 + 8.5, 22));
  g.add(box(11.6, 0.55, 1.1, lambert(0x3c4044), 0, 0.6 + 8.95, 22));
  const plaque = signPlane('艾叶滩', null, 6.8, 1.9, 'rgba(30,22,14,.95)', '#ffcf6a');
  plaque.position.set(0, 0.6 + 6.3, 22.56); g.add(plaque);
  // ----- 街两侧古镇街屋（各 3 栋）-----
  for (const s of [-1, 1]) for (let i = 0; i < 3; i++) gongjingHouse(g, s * (11 + i * 7.95), 10 - i * 11.5, s, wallM, timber, tile, winM, lanternM);
  // ----- 码头木船 -----
  for (const bx of [-8.5, 8.5]) g.add(cyl(0.24, 0.3, 1.3, 8, timber, bx, 0.6 + 0.65, -21));
  gongjingBoat(g, -7.5, 0.6, -27, 0.14, lambert(0x6a4a30), lambert(0x9a7a52));
  gongjingBoat(g, 6.6, 0.6, -27.8, -0.12, lambert(0x5f4229), lambert(0x8f6f4a));
  // ----- 旭水河古石桥（自动对齐最近的宽河段，桥面沿水流垂直方向跨河）-----
  const rv = nearestRiverAt(lm.x, lm.z);
  if (rv && rv.d < 1500 && rv.d > 30) {
    const bg = new THREE.Group();
    const deckY = 2.7;   // 河面 y≈0，平坦石梁桥抬高
    bg.add(box(36, 0.85, 7.4, stone, 0, deckY, 0));
    for (const sz of [-1, 1]) {
      bg.add(box(36, 0.42, 0.42, stoneD, 0, deckY + 0.78, sz * 3.5));
      for (let i = 0; i <= 8; i++) bg.add(box(0.42, 1.05, 0.42, stoneD, -17 + i * 4.25, deckY + 0.62, sz * 3.5));
    }
    for (const px of [-9, 0, 9]) bg.add(box(2.6, deckY, 7.9, stoneD, px, deckY / 2, 0));
    for (const px of [-4.5, 4.5]) {
      const a = new THREE.Mesh(new THREE.CylinderGeometry(3.0, 3.0, 7.05, 12, 1, false, 0, Math.PI), lambert(0x252c33));
      a.rotation.set(Math.PI / 2, 0, Math.PI / 2); a.position.set(px, 1.9, 0); bg.add(a);
    }
    // ---- V3.2：桥头下行石阶（与步道衔接）----
    for (let k = 0; k < 4; k++) {
      const top = deckY + 0.4 - (k + 1) * 0.62;
      bg.add(box(1.55, top, 6.9, stone, 18.75 + k * 1.45, top / 2, 0));
    }
    bg.position.set(rv.x - lm.x, 0, rv.z - lm.z);
    bg.rotation.y = Math.atan2(rv.dx, rv.dz);
    g.add(bg);
    // ---- V3.2：古镇 → 古桥 青石板步道（沿地形采样分段贴合，地形已压平）----
    const th = Math.atan2(rv.dx, rv.dz);
    const ax = Math.cos(th), az = -Math.sin(th);         // 桥局部 +x 轴（桥长方向）在世界系的方向
    const rlx = rv.x - lm.x, rlz = rv.z - lm.z;
    const endA = [rlx + 18 * ax, rlz + 18 * az], endB = [rlx - 18 * ax, rlz - 18 * az];
    const end = Math.hypot(endA[0], endA[1]) < Math.hypot(endB[0], endB[1]) ? endA : endB;
    const p0 = [0, 34], pdx = end[0] - p0[0], pdz = end[1] - p0[1], plen = Math.hypot(pdx, pdz);
    const pu = pdx / plen, pv = pdz / plen, ppu = -pv, ppv = pu;   // 路径方向 / 左侧法向
    const pAng = Math.atan2(pdx, pdz);
    const stoneL = lambert(0x9c968c), stoneD2 = lambert(0x847e74);
    // 石板路面 + 两侧路缘石（每 24 m 一段，按地形微调高度）
    const SEGS = Math.ceil(plen / 24);
    for (let k = 0; k < SEGS; k++) {
      const t0 = k / SEGS, t1 = (k + 1) / SEGS, tm = (t0 + t1) / 2, sl = plen / SEGS;
      const mx = p0[0] + pdx * tm, mz = p0[1] + pdz * tm;
      const gy = terrSample(lm.x + mx, lm.z + mz) - terrSample(lm.x, lm.z);
      const slab = box(9.8, 0.24, sl + 0.25, stoneL, mx, gy + 0.12, mz); slab.rotation.y = pAng; g.add(slab);
      for (const s of [-1, 1]) { const cb = box(0.42, 0.34, sl + 0.25, stoneD2, mx + ppu * s * 4.95, gy + 0.17, mz + ppv * s * 4.95); cb.rotation.y = pAng; g.add(cb); }
    }
    // 沿路石灯柱（每 40 m 一对，顶灯夜间发光）
    for (let d = 22; d < plen - 10; d += 40) {
      const t = d / plen, bx = p0[0] + pdx * t, bz = p0[1] + pdz * t;
      for (const s of [-1, 1]) {
        const lx = bx + ppu * s * 4.1, lz = bz + ppv * s * 4.1;
        const gy = terrSample(lm.x + lx, lm.z + lz) - terrSample(lm.x, lm.z);
        g.add(cyl(0.16, 0.24, 2.5, 6, stoneD, lx, gy + 1.25, lz));
        const cap = new THREE.Mesh(new THREE.SphereGeometry(0.36, 10, 8), lanternM); cap.position.set(lx, gy + 2.85, lz); g.add(cap);
        g.add(box(0.85, 0.16, 0.85, tile, lx, gy + 3.25, lz));
      }
    }
    // 桥头石牌坊「艾叶滩古桥」（跨在步道末端）
    { const d = plen - 16, t = d / plen, gx = p0[0] + pdx * t, gz = p0[1] + pdz * t;
      const gate = new THREE.Group();
      gate.add(box(1.0, 0.9, 1.0, stoneD, -4.0, 0.45, 0)); gate.add(box(1.0, 0.9, 1.0, stoneD, 4.0, 0.45, 0));
      gate.add(box(0.72, 5.2, 0.72, stone, -4.0, 3.4, 0)); gate.add(box(0.72, 5.2, 0.72, stone, 4.0, 3.4, 0));
      gate.add(box(9.6, 0.8, 1.05, stone, 0, 5.8, 0));
      gate.add(box(10.4, 0.36, 1.9, tile, 0, 6.45, 0)); gate.add(box(8.8, 0.5, 1.1, lambert(0x3c4044), 0, 6.9, 0));
      const gs = signPlane('艾叶滩古桥', null, 5.2, 1.5, 'rgba(30,22,14,.95)', '#ffcf6a'); gs.position.set(0, 4.6, 0.56); gate.add(gs);
      gate.position.set(gx, 0.2, gz); gate.rotation.y = pAng; g.add(gate);
    }
    // 步道两侧川南穿斗铺面民居（古镇 → 桥头街巷，两侧各 5 栋连续排布）
    for (let i = 0; i < 5; i++) {
      gongjingHouse(g, 8.6, 46 + i * 30, 1, wallM, timber, tile, winM, lanternM, 0, 0);
      gongjingHouse(g, -8.6, 60 + i * 30, -1, wallM, timber, tile, winM, lanternM, 0, 0);
    }
    // ---- V3.4 艾叶滩临河段（对照实景照片）：条石堡坎 + 临河吊脚楼群 + 大石滩石阶码头 ----
    const banks = riverBankSegs(lm.x, lm.z, 640, 2.2);
    for (const s of banks) {
      const ang = Math.atan2(s.bx - s.ax, s.bz - s.az);
      const mx = (s.ax + s.bx) / 2, mz = (s.az + s.bz) / 2;
      if (mz < 40 || mz > 430 || Math.abs(mx) > 300) continue;       // 只做艾叶滩河段
      // 条石堡坎（顶 1.32）+ 压顶条石
      const wall = box(3.4, 2.8, s.L + 2.4, lambert(0x8f897d), mx, -0.2, mz); wall.rotation.y = ang; g.add(wall);
      const cap = box(4.1, 0.34, s.L + 2.4, stoneD, mx, 1.32, mz); cap.rotation.y = ang; g.add(cap);
      // 临河吊脚楼群（距岸线镇侧 5.6 m 一排，+x 朝河；避让古镇广场与古桥桥头）
      const ryH = Math.atan2(s.nz, -s.nx);
      for (let d = 6; d < s.L - 4; d += 13.4) {
        const px = s.ax + s.tx * d, pz = s.az + s.tz * d;
        if (Math.hypot(px, pz) < 64) continue;
        if (Math.hypot(px - rlx, pz - rlz) < 32) continue;
        diaojiaolou(g, px + s.nx * 5.6, pz + s.nz * 5.6, ryH, { wallM, timberM: timber, tileM: tile, lanternM, yb: 0 });
      }
    }
    // 大石滩码头：距古桥 ~52 m 的岸点，石滩 + 三段扇形大石阶 + 系船石桩 + 泊船
    let mb = null, mbScore = 1e9;
    for (const s of banks) for (let d = 4; d < s.L; d += 4) {
      const px = s.ax + s.tx * d, pz = s.az + s.tz * d;
      if (pz < 110 || pz > 350) continue;
      const db = Math.hypot(px - rlx, pz - rlz);
      if (db < 30 || db > 110) continue;
      const sc = Math.abs(db - 52);
      if (sc < mbScore) { mbScore = sc; mb = { x: px, z: pz, nx: s.nx, nz: s.nz, tx: s.tx, tz: s.tz }; }
    }
    if (mb) {
      const ryT = Math.atan2(-mb.tz, mb.tx);
      const stTex = lmTexMat('stone', 2, 1);
      for (const [o, w, dp] of [[14, 40, 18], [25, 28, 13]]) {
        const slab = box(w, 0.34, dp, stTex, mb.x - mb.nx * o, 0.1, mb.z - mb.nz * o); slab.rotation.y = ryT; g.add(slab);
      }
      for (const seg of [-9.2, 0, 9.2]) {
        const ox = mb.x + mb.tx * seg, oz = mb.z + mb.tz * seg;
        for (let k = 0; k < 6; k++) {
          const top = 1.32 - k * 0.185;
          const stp = box(7.8, top + 1.4, 1.55, stTex, ox - mb.nx * (0.75 + k * 1.42), top - (top + 1.4) / 2, oz - mb.nz * (0.75 + k * 1.42));
          stp.rotation.y = ryT; g.add(stp);
        }
      }
      for (const seg of [-14, 14]) g.add(cyl(0.26, 0.32, 1.5, 8, stoneD, mb.x + mb.tx * seg - mb.nx * 2.0, 0.9, mb.z + mb.tz * seg - mb.nz * 2.0));
      gongjingBoat(g, mb.x - mb.nx * 27 + mb.tx * 4, 0.16, mb.z - mb.nz * 27 + mb.tz * 4, Math.atan2(mb.tx, mb.tz), lambert(0x6a4a30), lambert(0x9a7a52));
    }
  }
  const sign = makeSign('艾叶古镇', '旭水河古码头 · 盐运古道', 16, 4.6, 'rgba(26,20,12,.92)', '#ffcf6a');
  sign.position.set(0, 18, 0); g.add(sign);
  addLandmarkBase(lm, g);
}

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