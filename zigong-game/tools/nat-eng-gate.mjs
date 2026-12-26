// V4.0 A3：NAT/ENG 地形节点分类 + 双向高程闸门（R5 口径，只读诊断，不改数据）
//
// 口径（workbuddy/reviews/评审意见_2026-12-24_R5.md 第四节）：
//   · 每个网格节点先分类：水域 / ENG（设计格，记录 zone 与原因）/ NAT（自然格）
//   · 闸门 A（自然层）：NAT 节点对隔离基线（tools/terrain_v37iso.baseline.b64）双向 |h − hIso| > 1 m = 0（抬升/下降分开统计）
//   · 闸门 B（设计层）：地标 = r 内 hNat 中位数 hRef，|hFinal − hRef| ≤ 2 m 且 base > 0.5 m（王爷庙豁免）；
//                       建筑 = footprint hNat 均值，|hFinal − hRef| ≤ 2 m；
//                       路廊 = 纵坡 ≤ 8%，且与相邻 NAT 节点高差 ≤ 2 m
//   · 闸门 C：LAND_FLOOR 全图生效；0 m 干地 ≤ 0.05 km² 且仅王爷庙（贡井/艾叶/红圈 = 0）
// 用法：node tools/nat-eng-gate.mjs [--json] [--out tools/nat-eng-gate.json]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { LANDMARKS, ZILIUJING_ZONE, MODEL_DISTRICT } from './landmarks.mjs';
import { makeTerrainSampler } from './terrain-hi.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const argv = process.argv.slice(2);
const arg = (k, d) => { const i = argv.indexOf(k); return i >= 0 && argv[i + 1] ? argv[i + 1] : d; };
const AS_JSON = argv.includes('--json');
const GATE = argv.includes('--gate');
// 方案 B2：--gate 无显式 --out 时只读，避免门禁把入库 JSON 的 date/结果冲掉
const WRITE = !(GATE && !argv.includes('--out'));
const OUT = path.resolve(root, arg('--out', 'tools/nat-eng-gate.json'));

const DATA_FILE = arg('--data', 'data/game-data.json');
const D = JSON.parse(fs.readFileSync(path.resolve(root, DATA_FILE), 'utf8'));
const T = D.terrain;
const { nx, nz, x0, z0, dx, dz } = T;
const N = nx * nz;
const cellKm2 = (dx * dz) / 1e6;
const decB64 = (file) => { const b = Buffer.from(fs.readFileSync(path.resolve(__dirname, file), 'utf8').trim(), 'base64'); return new Int16Array(b.buffer, b.byteOffset, b.length / 2); };
const qBuf = Buffer.from(T.hb, 'base64');
const Q = new Int16Array(qBuf.buffer, qBuf.byteOffset, N);
const QIso = decB64('terrain_v37iso.baseline.b64');
const Q37 = decB64('terrain_v37.baseline.b64');
if (QIso.length !== N || Q37.length !== N) { console.error('baseline 长度与 terrain 不一致'); process.exit(1); }
const H = new Float64Array(N), HI = new Float64Array(N), H37 = new Float64Array(N);
for (let i = 0; i < N; i++) { H[i] = Q[i] / 10; HI[i] = QIso[i] / 10; H37[i] = Q37[i] / 10; }
// C2：街区 10 m terrainHi 覆盖层。节点闸门改用 HN（窗口内节点取高密实际高度）；道路纵坡/建筑落位等点采样统一走 terrHi。
const terrSampler = makeTerrainSampler(T, D.terrainHi);
const terrHi = terrSampler.sample;
const HN = new Float64Array(N);
for (let iz = 0; iz < nz; iz++) for (let ix = 0; ix < nx; ix++) HN[iz * nx + ix] = terrHi(x0 + ix * dx, z0 + iz * dz);
// 路廊病灶归因（R8）：陡坎边 = 单条 55 m 格边落差 ≥15 m（同 cliff-diagnose.mjs）；算到最近陡坎边的欧氏距离
const cliffEdges = [];
for (let iz = 0; iz < nz; iz++) for (let ix = 0; ix < nx; ix++) {
  const k = iz * nx + ix, h0 = HN[k];
  if (ix + 1 < nx && Math.abs(HN[k + 1] - h0) >= 15) cliffEdges.push([x0 + ix * dx, z0 + iz * dz, x0 + (ix + 1) * dx, z0 + iz * dz]);
  if (iz + 1 < nz && Math.abs(HN[k + nx] - h0) >= 15) cliffEdges.push([x0 + ix * dx, z0 + iz * dz, x0 + ix * dx, z0 + (iz + 1) * dz]);
}
const distToCliff = (x, z) => {
  let best = 1e9;
  for (let e = 0; e < cliffEdges.length; e++) {
    const [ax, az, bx, bz] = cliffEdges[e];
    if (Math.abs(x - ax) > best + 60 && Math.abs(x - bx) > best + 60) continue;
    const dxs = bx - ax, dzs = bz - az, L2 = dxs * dxs + dzs * dzs || 1;
    let t = ((x - ax) * dxs + (z - az) * dzs) / L2; t = t < 0 ? 0 : (t > 1 ? 1 : t);
    const d = Math.hypot(x - (ax + dxs * t), z - (az + dzs * t));
    if (d < best) best = d;
  }
  return best;
};

// ---------- 自然层参考（与 process-terrain 同口径：平滑后的原始 DEM − 河面基准 BASE，不撤 BASE_DROP 时 BASE=河面均值）----------
const raw = JSON.parse(fs.readFileSync(path.join(root, 'data/raw_terrain_hires.json'), 'utf8'));
let eRaw = Float32Array.from(raw.elev);
{
  const out = new Float32Array(raw.nx * raw.nz);
  for (let iz = 0; iz < raw.nz; iz++) for (let ix = 0; ix < raw.nx; ix++) {
    let s = 0, w = 0;
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
      const jx = ix + b, jz = iz + a; if (jx < 0 || jx >= raw.nx || jz < 0 || jz >= raw.nz) continue;
      const wt = (a === 0 ? 2 : 1) * (b === 0 ? 2 : 1); s += eRaw[jz * raw.nx + jx] * wt; w += wt;
    }
    out[iz * raw.nx + ix] = s / w;
  }
  eRaw = out;
}
const sampleRaw = (x, z) => {
  let fx = (x - raw.x0) / raw.dx, fz = (z - raw.z0) / raw.dz;
  fx = Math.max(0, Math.min(raw.nx - 1.001, fx)); fz = Math.max(0, Math.min(raw.nz - 1.001, fz));
  const ix = Math.floor(fx), iz = Math.floor(fz), tx = fx - ix, tz = fz - iz, i0 = iz * raw.nx + ix, i1 = i0 + raw.nx;
  const a = eRaw[i0] + (eRaw[i0 + 1] - eRaw[i0]) * tx, b = eRaw[i1] + (eRaw[i1 + 1] - eRaw[i1]) * tx;
  return a + (b - a) * tz;
};
let riverSum = 0, riverN = 0;
for (const w of D.waters || []) { if (w.w < 20) continue; for (let i = 0; i < w.p.length; i += 2) { riverSum += sampleRaw(w.p[i], w.p[i + 1]); riverN++; } }
const BASE_NAT = riverN ? riverSum / riverN : 292;
// C2 接入 terrainHi 后，街区窗口内的「自然层参考」改用 C5a 同一份 10 m 参考 DEM（district-dem-ref.json，基准 Y0），
// 不再拿旧 55 m 平滑 raw 与新高密地形对比（否则南坡等旧底图丢失的梁脊会被误报成几十米抬升）。
let refHi = null;
try {
  const rj = JSON.parse(fs.readFileSync(path.resolve(__dirname, 'district-dem-ref.json'), 'utf8'));
  const rw = rj.window, rn = rw.nx * rw.nz, rb = Buffer.from(rj.grid.hb, 'base64'), ra = new Float32Array(rn);
  for (let i = 0; i < rn; i++) ra[i] = rb.readInt16LE(i * 2) / 10;
  refHi = { x0: rw.x0, z0: rw.z0, dx: rw.dx, dz: rw.dz, nx: rw.nx, nz: rw.nz, h: ra, y0: rj.y0 };
} catch { refHi = null; }
const sampleRefHi = (x, z) => {
  let fx = (x - refHi.x0) / refHi.dx, fz = (z - refHi.z0) / refHi.dz;
  fx = Math.max(0, Math.min(refHi.nx - 1.001, fx)); fz = Math.max(0, Math.min(refHi.nz - 1.001, fz));
  const ix = Math.floor(fx), iz = Math.floor(fz), u = fx - ix, v = fz - iz, i0 = iz * refHi.nx + ix;
  const ha = refHi.h[i0], hb2 = refHi.h[i0 + refHi.nx], hc = refHi.h[i0 + 1], hd = refHi.h[i0 + refHi.nx + 1];
  return u + v <= 1 ? ha + (hc - ha) * u + (hb2 - ha) * v : hd + (hb2 - hd) * (1 - u) + (hc - hd) * (1 - v);
};
// R35 P2-2：把 terrainHi 窗口边缘 60 m 混合带单独标成 zone，避免把「改读 hi 后新显现」误写成既有挂账。
const BLEND_HI = D.terrainHi && D.terrainHi.blendM ? D.terrainHi.blendM : 60;
const HI_ZONE_KEYS = ['hi-core', 'hi-edge-60m', 'outside-hi-window'];
const hiW = D.terrainHi ? { x0: D.terrainHi.x0, z0: D.terrainHi.z0, x1: D.terrainHi.x0 + (D.terrainHi.nx - 1) * D.terrainHi.dx, z1: D.terrainHi.z0 + (D.terrainHi.nz - 1) * D.terrainHi.dz, blendM: BLEND_HI } : null;
const inHiW = (x, z) => !!hiW && x >= hiW.x0 && x <= hiW.x1 && z >= hiW.z0 && z <= hiW.z1;
const edgeDistHi = (x, z) => hiW ? Math.min(x - hiW.x0, hiW.x1 - x, z - hiW.z0, hiW.z1 - z) : NaN; // 窗内为正（距最近窗口边），窗外为负
const hiZoneOf = (x, z) => !inHiW(x, z) ? 'outside-hi-window' : (edgeDistHi(x, z) < BLEND_HI ? 'hi-edge-60m' : 'hi-core');
const inModelDistrict = (x, z) => Math.hypot(x - MODEL_DISTRICT.cx, z - MODEL_DISTRICT.cz) <= MODEL_DISTRICT.r;
const natAt = (x, z) => (inHiW(x, z) && refHi) ? Math.max(0, sampleRefHi(x, z) - refHi.y0) : Math.max(0, sampleRaw(x, z) - BASE_NAT);
console.log(`自然层参考：BASE=${BASE_NAT.toFixed(1)} m（窗外）；街区窗口内使用 district-dem-ref 10 m 参考 DEM（Y0=${refHi ? refHi.y0 : '-'}）`);
// R9：与 src/game.js terrSample 同口径的地形采样——与网格三角剖分一致（对角线 b–c），
// 不再用双线性（两者在陡坎/桥面可差数米，导致门禁数字与玩家看到的地形不一致）。
const bil = (A, x, z) => {
  let fx = (x - x0) / dx, fz = (z - z0) / dz;
  fx = Math.max(0, Math.min(nx - 1.001, fx)); fz = Math.max(0, Math.min(nz - 1.001, fz));
  const ix = Math.floor(fx), iz = Math.floor(fz), u = fx - ix, v = fz - iz, i0 = iz * nx + ix;
  const ha = A[i0], hb = A[i0 + nx], hc = A[i0 + 1], hd = A[i0 + nx + 1];
  if (u + v <= 1) return ha + (hc - ha) * u + (hb - ha) * v;
  return hd + (hb - hd) * (1 - u) + (hc - hd) * (1 - v);
};

// ---------- 空间桶（与 process-terrain.mjs 同参数）----------
const P = { ROAD_FLAT: 14, ROAD_BLEND: 52, BLD_FLAT: 9, BLD_BLEND: 40, LM_BLEND: 70, VALLEY_H: 11, VALLEY_IN: 10, VALLEY_PEAK: 55, VALLEY_OUT: 180, VALLEY_END: 300, BRIDGE_CLEAR: 130 };
const CELL = 220;
const segB = new Map(), bldB = new Map(), watB = new Map(), brB = new Map();
const keyOf = (cx, cz) => cx + ',' + cz;
function bucketAdd(map, cx, cz, item) { const k = keyOf(cx, cz); let a = map.get(k); if (!a) { a = []; map.set(k, a); } a.push(item); }
function addSeg(map, x1, z1, x2, z2) {
  const c0x = Math.floor(Math.min(x1, x2) / CELL), c1x = Math.floor(Math.max(x1, x2) / CELL);
  const c0z = Math.floor(Math.min(z1, z2) / CELL), c1z = Math.floor(Math.max(z1, z2) / CELL);
  const it = { x1, z1, x2, z2 };
  for (let cx = c0x; cx <= c1x; cx++) for (let cz = c0z; cz <= c1z; cz++) bucketAdd(map, cx, cz, it);
}
function distSeg(px, pz, s) {
  const ddx = s.x2 - s.x1, ddz = s.z2 - s.z1, L2 = ddx * ddx + ddz * ddz;
  let t = L2 > 0 ? ((px - s.x1) * ddx + (pz - s.z1) * ddz) / L2 : 0;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  return Math.hypot(px - (s.x1 + ddx * t), pz - (s.z1 + ddz * t));
}
function minDist(map, x, z, span, limit) {
  const cx = Math.floor(x / CELL), cz = Math.floor(z / CELL);
  let best = limit + 1;
  for (let ox = -span; ox <= span; ox++) for (let oz = -span; oz <= span; oz++) {
    const arr = map.get(keyOf(cx + ox, cz + oz)); if (!arr) continue;
    for (const s of arr) { const d = distSeg(x, z, s); if (d < best) best = d; }
  }
  return best;
}
for (const r of D.roads || []) {
  if (r.w < 3.5) continue;
  const p = r.p;
  for (let i = 0; i + 3 < p.length; i += 2) {
    if (r.w >= 5) addSeg(segB, p[i], p[i + 1], p[i + 2], p[i + 3]);
    if (r.b && r.c <= 2 && r.w >= 6 && !r.tn) addSeg(brB, p[i], p[i + 1], p[i + 2], p[i + 3]);
  }
}
for (const b of D.buildings || []) {
  const p = b.p; let sx = 0, sz = 0; const n = p.length / 2;
  for (let i = 0; i < p.length; i += 2) { sx += p[i]; sz += p[i + 1]; }
  const cx = sx / n, cz = sz / n;
  bucketAdd(bldB, Math.floor(cx / CELL), Math.floor(cz / CELL), { cx, cz });
}
const waterPolys = (D.water || []).map((w) => {
  const p = w.p; let a = 1e9, b = -1e9, c = 1e9, d = -1e9;
  for (let i = 0; i < p.length; i += 2) { a = Math.min(a, p[i]); b = Math.max(b, p[i]); c = Math.min(c, p[i + 1]); d = Math.max(d, p[i + 1]); }
  for (let i = 0; i + 3 < p.length; i += 2) addSeg(watB, p[i], p[i + 1], p[i + 2], p[i + 3]);
  return { p, bb: [a, c, b, d] };
});
for (const w of D.waters || []) { const p = w.p; for (let i = 0; i + 3 < p.length; i += 2) addSeg(watB, p[i], p[i + 1], p[i + 2], p[i + 3]); }
function pointInPoly(x, z, p) {
  let inside = false;
  for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) {
    const xi = p[i], zi = p[i + 1], xj = p[j], zj = p[j + 1];
    if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}
const smoothstep = (a, b, v) => { const t = Math.max(0, Math.min(1, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
// 水面节点：与 process-terrain 同口径（water 多边形相交网格单元 4 角 + 严格在多边形内）
const wCell = new Uint8Array(N), wCore = new Uint8Array(N);
{
  const mark = (a, b) => { if (a >= 0 && a < nx && b >= 0 && b < nz) wCell[b * nx + a] = 1; };
  for (const wp of waterPolys) {
    const [bx0, bz0, bx1, bz1] = wp.bb;
    for (let k = 0; k < wp.p.length; k += 2) {
      const vx = Math.floor((wp.p[k] - x0) / dx), vz = Math.floor((wp.p[k + 1] - z0) / dz);
      mark(vx, vz); mark(vx + 1, vz); mark(vx, vz + 1); mark(vx + 1, vz + 1);
    }
    const i0 = Math.max(0, Math.floor((bx0 - x0) / dx) - 1), i1 = Math.min(nx - 2, Math.floor((bx1 - x0) / dx) + 1);
    const j0 = Math.max(0, Math.floor((bz0 - z0) / dz) - 1), j1 = Math.min(nz - 2, Math.floor((bz1 - z0) / dz) + 1);
    for (let iz = j0; iz <= j1; iz++) for (let ix = i0; ix <= i1; ix++) {
      const cx0 = x0 + ix * dx, cz0 = z0 + iz * dz;
      let hit = false;
      for (let a = 0; a < 3 && !hit; a++) for (let b = 0; b < 3 && !hit; b++) {
        const X = a === 0 ? cx0 : a === 1 ? cx0 + dx / 2 : cx0 + dx, Z = b === 0 ? cz0 : b === 1 ? cz0 + dz / 2 : cz0 + dz;
        if (X < bx0 || X > bx1 || Z < bz0 || Z > bz1) continue;
        if (pointInPoly(X, Z, wp.p)) hit = true;
      }
      if (hit) { mark(ix, iz); mark(ix + 1, iz); mark(ix, iz + 1); mark(ix + 1, iz + 1); }
    }
    const i2 = Math.max(0, Math.floor((bx0 - x0) / dx)), i3 = Math.min(nx - 1, Math.ceil((bx1 - x0) / dx));
    const j2 = Math.max(0, Math.floor((bz0 - z0) / dz)), j3 = Math.min(nz - 1, Math.ceil((bz1 - z0) / dz));
    for (let iz = j2; iz <= j3; iz++) for (let ix = i2; ix <= i3; ix++) {
      const X = x0 + ix * dx, Z = z0 + iz * dz;
      if (X < bx0 || X > bx1 || Z < bz0 || Z > bz1) continue;
      if (pointInPoly(X, Z, wp.p)) wCore[iz * nx + ix] = 1;
    }
  }
}
const SPAN_ROAD = Math.ceil(P.ROAD_BLEND / CELL) + 1, SPAN_WAT = Math.ceil(P.VALLEY_END / CELL) + 1, SPAN_BR = Math.ceil(P.BRIDGE_CLEAR / CELL) + 2;
function terraceAt(x, z) {
  const dW = Math.min(minDist(watB, x, z, SPAN_WAT, P.VALLEY_END), P.VALLEY_END + 1);
  if (dW <= P.VALLEY_IN) return 0;
  const prof = smoothstep(P.VALLEY_IN, P.VALLEY_PEAK, dW) * (1 - smoothstep(P.VALLEY_OUT, P.VALLEY_END, dW));
  if (prof <= 0) return 0;
  const zf = smoothstep(-6000, -5600, x);
  if (zf <= 0) return 0;
  const dB = minDist(brB, x, z, SPAN_BR, P.BRIDGE_CLEAR);
  const bf = dB >= P.BRIDGE_CLEAR ? 1 : smoothstep(40, P.BRIDGE_CLEAR, dB);
  if (bf <= 0) return 0;
  return P.VALLEY_H * prof * zf * bf;
}

// 局部自然参考（与 process-terrain 同口径）：自然层 + 河岸台地叠加。
// C2 R36（R35 复核的连带修正）：process-terrain 的 hi 覆盖层明确「街区内停用 VALLEY_H 台地剖面」（见该文件 C5a 块），
// 因此 hi 窗口内的自然参考只能是 natAt（10 m 参考 DEM − Y0），不能再叠旧 11 m 河谷台地；否则会把
// 「C5a 故意停用 VALLEY_H」误报成 132 栋建筑 / salt 地标失败。窗外 55 m 逻辑保持 natAt+terraceAt 不变。
const natT = (x, z) => (inHiW(x, z) ? natAt(x, z) : Math.max(natAt(x, z), terraceAt(x, z)));

// ---------- 分类 ----------
// zone: 0 NAT, 1 water, 10 lm, 11 road, 12 bld, 13 terrace, 20 lm-blend, 21 road-blend, 22 bld-blend
const ZONE_NAMES = { 0: 'NAT', 1: 'water', 10: 'lm', 11: 'road', 12: 'bld', 13: 'terrace', 20: 'lm-blend', 21: 'road-blend', 22: 'bld-blend' };
const zone = new Uint8Array(N);
const zoneCount = {};
for (const n of Object.values(ZONE_NAMES)) zoneCount[n] = 0;
let tClass = Date.now();
for (let iz = 0; iz < nz; iz++) {
  for (let ix = 0; ix < nx; ix++) {
    const k = iz * nx + ix, x = x0 + ix * dx, z = z0 + iz * dz;
    let zn = 0;
    if (wCell[k] === 1 || wCore[k] === 1) zn = 1;
    else {
      let lMargin = 1e9;   // 节点到最近地标边界的余量（负 = 在 r 内）
      for (const l of LANDMARKS) { const mg = Math.hypot(x - l.x, z - l.z) - l.r; if (mg < lMargin) lMargin = mg; }
      const dR = minDist(segB, x, z, SPAN_ROAD, P.ROAD_BLEND);
      let dBld = 1e9;
      { const cx = Math.floor(x / CELL), cz = Math.floor(z / CELL); for (let ox = -1; ox <= 1; ox++) for (let oz = -1; oz <= 1; oz++) { const arr = bldB.get(keyOf(cx + ox, cz + oz)); if (!arr) continue; for (const b of arr) { const d = Math.hypot(x - b.cx, z - b.cz); if (d < dBld) dBld = d; } } }
      const ter = terraceAt(x, z);
      if (lMargin <= 0) zn = 10;
      else if (dR < P.ROAD_FLAT) zn = 11;
      else if (dBld < P.BLD_FLAT) zn = 12;
      else if (ter > 0.05) zn = 13;
      else if (lMargin <= P.LM_BLEND) zn = 20;
      else if (dR < P.ROAD_BLEND) zn = 21;
      else if (dBld < P.BLD_BLEND) zn = 22;
    }
    zone[k] = zn; zoneCount[ZONE_NAMES[zn]]++;
  }
}
console.log(`分类完成 ${Date.now() - tClass} ms：` + Object.entries(zoneCount).map(([k, v]) => `${k} ${v}`).join(' / '));

// ---------- 闸门 A：NAT 双向高程 ----------
// 主口径：NAT 节点 vs 局部自然层 natAt（平滑 DEM − BASE）；另附 vs 隔离基线 terrain_v37iso 对照
let aUp = 0, aDn = 0, aUpMax = 0, aDnMax = 0, aUpAt = null, aDnAt = null, aN = 0, aSum = 0;
let isoUp = 0, isoDn = 0;
const aZoneN = Object.fromEntries(HI_ZONE_KEYS.map((k) => [k, 0]));
const aZoneFail = Object.fromEntries(HI_ZONE_KEYS.map((k) => [k, { up: 0, down: 0 }]));
const aFailList = [];
for (let k = 0; k < N; k++) {
  if (zone[k] !== 0) continue;
  aN++;
  const x = x0 + (k % nx) * dx, z = z0 + Math.floor(k / nx) * dz;
  const hz = hiZoneOf(x, z); aZoneN[hz]++;
  const d = HN[k] - natAt(x, z); aSum += d;
  if (d > 1) { aUp++; aZoneFail[hz].up++; if (d > aUpMax) { aUpMax = d; aUpAt = [Math.round(x), Math.round(z)]; } }
  if (d < -1) { aDn++; aZoneFail[hz].down++; if (d < aDnMax) { aDnMax = d; aDnAt = [Math.round(x), Math.round(z)]; } }
  if (Math.abs(d) > 1) aFailList.push({ x: Math.round(x), z: Math.round(z), d: +d.toFixed(2), zone: hz, edgeDistM: +edgeDistHi(x, z).toFixed(1), inDistrict: inModelDistrict(x, z) });
  if (HN[k] - HI[k] > 1) isoUp++;
  if (HN[k] - HI[k] < -1) isoDn++;
}
aFailList.sort((a, b) => Math.abs(b.d) - Math.abs(a.d));
const gateA = {
  natNodes: aN, upOver1: aUp, downOver1: aDn, upKm2: +(aUp * cellKm2).toFixed(2), downKm2: +(aDn * cellKm2).toFixed(2),
  maxUpM: +aUpMax.toFixed(2), maxUpAt: aUpAt, maxDownM: +aDnMax.toFixed(2), maxDownAt: aDnAt, meanDeltaM: +(aSum / Math.max(1, aN)).toFixed(2),
  vsIsoUp: isoUp, vsIsoDown: isoDn,
  hiWindow: hiW ? { x0: +hiW.x0.toFixed(1), z0: +hiW.z0.toFixed(1), x1: +hiW.x1.toFixed(1), z1: +hiW.z1.toFixed(1), blendM: BLEND_HI } : null,
  edgeBand: { zones: Object.fromEntries(HI_ZONE_KEYS.map((k) => [k, { natNodes: aZoneN[k], upOver1: aZoneFail[k].up, downOver1: aZoneFail[k].down }])) },
  failNodes: aFailList.slice(0, 100), failNodesTotal: aFailList.length,
  pass: aUp === 0 && aDn === 0,
};

// ---------- 闸门 B：设计层 ----------
// 地标：hRef = r 内（非水域）隔离基线 hIso 中位数
const lmRows = [];
for (const l of LANDMARKS) {
  const vals = [], fim = [], allNat = [], allFin = [];
  const i0 = Math.max(0, Math.floor((l.x - l.r - x0) / dx)), i1 = Math.min(nx - 1, Math.ceil((l.x + l.r - x0) / dx));
  const j0 = Math.max(0, Math.floor((l.z - l.r - z0) / dz)), j1 = Math.min(nz - 1, Math.ceil((l.z + l.r - z0) / dz));
  for (let iz = j0; iz <= j1; iz++) for (let ix = i0; ix <= i1; ix++) {
    const x = x0 + ix * dx, z = z0 + iz * dz;
    if (Math.hypot(x - l.x, z - l.z) > l.r) continue;
    const k = iz * nx + ix, nn = natT(x, z);
    allNat.push(nn); allFin.push(HN[k]);
    if (wCore[k] === 1) continue;   // 仅严格在多边形内算水域；格单元相交的岸角节点仍是陆地参考
    vals.push(nn); fim.push(HN[k]);
  }
  // r 内全是水（湖心/河心公园）时退回 r 内全部节点作参考
  const useNat = vals.length ? vals : allNat, useFin = vals.length ? fim : allFin;
  useNat.sort((a, b) => a - b); useFin.sort((a, b) => a - b);
  const med = (a) => (a.length ? a[a.length >> 1] : NaN);
  const hRef = med(useNat), hFin = med(useFin);
  const ci = Math.max(0, Math.min(nx - 1, Math.round((l.x - x0) / dx))), cj = Math.max(0, Math.min(nz - 1, Math.round((l.z - z0) / dz)));
  const centerH = terrHi(l.x, l.z);
  const centerIsWater = wCell[cj * nx + ci] === 1 || wCore[cj * nx + ci] === 1;
  const pad = (D.landmarkPads || []).find((p) => p.id === l.id) || null;
  const base = pad ? pad.base : centerH;
  const dRef = hFin - hRef;
  const exemptZero = l.id === 'wangyemiao';
  const failRange = Math.abs(dRef) > 2 || (pad && Math.abs(pad.base - hRef) > 2);
  const failZero = !exemptZero && !(base > 0.5);
  const lHz = hiZoneOf(l.x, l.z), lEdgeD = edgeDistHi(l.x, l.z);
  lmRows.push({ id: l.id, r: l.r, nodes: vals.length, hRef: +hRef.toFixed(1), medianFinal: +hFin.toFixed(1), centerH: +centerH.toFixed(1), centerIsWater, padBase: pad ? +pad.base.toFixed(1) : null, dRef: +dRef.toFixed(1), failRange, failZero, zone: lHz, edgeDistM: +lEdgeD.toFixed(1), inDistrict: inModelDistrict(l.x, l.z) });
}
const lmsFailRange = lmRows.filter((r) => r.failRange), lmsFailZero = lmRows.filter((r) => r.failZero);

// 建筑：hRef = footprint（全部轮廓顶点 + 中心）hNat 均值（R5 口径）；hFinalEff = b.y ?? hFinal(中心)
// R6：按 hasBY 分桶（b.y 补偿 vs 无 b.y），避免把 b.y 问题与坡地/设计抬升混为一谈
let bN = 0, bFail = 0, bMax = 0, bMaxId = null, bNoBase = 0, bUp2 = 0, bDn2 = 0;
let bFailBy = 0, bFailNoBy = 0, bMaxBy = 0, bMaxNoBy = 0, bUpBy = 0, bDnBy = 0, bUpNoBy = 0, bDnNoBy = 0;
const bFailTop = [];
const bZoneStats = Object.fromEntries(HI_ZONE_KEYS.map((k) => [k, { buildings: 0, failOver2: 0, upOver2: 0, downOver2: 0, inDistrict: 0, failInDistrict: 0, maxAbsM: 0 }]));
let bDistrictN = 0, bDistrictFail = 0, bDistrictFailNoBy = 0;
for (const b of D.buildings || []) {
  const p = b.p; const n = p.length / 2; let sx = 0, sz = 0;
  for (let i = 0; i < p.length; i += 2) { sx += p[i]; sz += p[i + 1]; }
  const cx = sx / n, cz = sz / n;
  let hs = natT(cx, cz); let cnt = 1;
  for (let i = 0; i < p.length; i += 2) { hs += natT(p[i], p[i + 1]); cnt++; }
  const hRef = hs / cnt;
  if (b.y === undefined) bNoBase++;
  const hasBY = b.y !== undefined;
  const eff = hasBY ? b.y : terrHi(cx, cz);
  const d = eff - hRef;
  const bz = hiZoneOf(cx, cz), bEdge = edgeDistHi(cx, cz), bInD = inModelDistrict(cx, cz);
  const zs = bZoneStats[bz];
  zs.buildings++; if (bInD) { zs.inDistrict++; bDistrictN++; }
  bN++;
  if (Math.abs(d) > 2) {
    bFail++;
    zs.failOver2++; if (d > 0) zs.upOver2++; else zs.downOver2++;
    if (Math.abs(d) > zs.maxAbsM) zs.maxAbsM = Math.abs(d);
    if (bInD) { zs.failInDistrict++; bDistrictFail++; if (!hasBY) bDistrictFailNoBy++; }
    if (hasBY) { bFailBy++; if (d > 0) bUpBy++; else bDnBy++; if (Math.abs(d) > Math.abs(bMaxBy)) bMaxBy = d; }
    else { bFailNoBy++; if (d > 0) bUpNoBy++; else bDnNoBy++; if (Math.abs(d) > Math.abs(bMaxNoBy)) bMaxNoBy = d; }
    if (Math.abs(d) > Math.abs(bMax)) { bMax = d; bMaxId = b.r; } if (d > 0) bUp2++; else bDn2++;
    bFailTop.push({ r: b.r, hsrc: b.hsrc || null, h: b.h || null, cx: Math.round(cx), cz: Math.round(cz), eff: +eff.toFixed(1), hRef: +hRef.toFixed(1), d: +d.toFixed(1), hasBY,
      zone: bz, edgeDistM: +bEdge.toFixed(1), inDistrict: bInD });
  }
}
for (const k of HI_ZONE_KEYS) bZoneStats[k].maxAbsM = +bZoneStats[k].maxAbsM.toFixed(2);
bFailTop.sort((a, b2) => Math.abs(b2.d) - Math.abs(a.d));
const gateBld = { n: bN, failOver2: bFail, upOver2: bUp2, downOver2: bDn2, maxAbsM: +bMax.toFixed(2), maxAtWay: bMaxId, withBaseY: bN - bNoBase,
  buckets: { hasBY: { n: bN - bNoBase, fail: bFailBy, up: bUpBy, down: bDnBy, maxAbsM: +Math.abs(bMaxBy).toFixed(2) }, noBY: { n: bNoBase, fail: bFailNoBy, up: bUpNoBy, down: bDnNoBy, maxAbsM: +Math.abs(bMaxNoBy).toFixed(2) } },
  // R35 P2-2：按 terrainHi 窗口分 zone —— hi-core（窗内距边 ≥60 m）/ hi-edge-60m（窗内 0..60 m 混合带）/
  // outside-hi-window（窗外 55 m 底图）；另同时给出「模范街区内」计数，用于区分本轮范围与非本轮口径。
  edgeBand: {
    blendM: BLEND_HI,
    definition: 'hi-edge-60m = 窗内距 terrainHi 窗口任一边 <60 m 的 smoothstep 混合带（向内混回 55 m 底图）；outside-hi-window = 窗外；hi-core = 窗内距边 ≥60 m',
    hiWindow: hiW ? { x0: +hiW.x0.toFixed(1), z0: +hiW.z0.toFixed(1), x1: +hiW.x1.toFixed(1), z1: +hiW.z1.toFixed(1) } : null,
    zones: bZoneStats,
    modelDistrict: { cx: MODEL_DISTRICT.cx, cz: MODEL_DISTRICT.cz, r: MODEL_DISTRICT.r, buildings: bDistrictN, failOver2: bDistrictFail, failNoBY: bDistrictFailNoBy },
  },
  topFail: bFailTop.slice(0, 200), topFailTotal: bFail, pass: bFail === 0 };

// 路廊：纵坡 ≤ 8%（沿 w≥5 道路每 ≤10 m 采样）；路廊核心节点 vs 相邻 NAT 节点高差 ≤ 2 m
let rSamp = 0, rSteepSteps = 0, rSteepSegs = 0, rSteepMax = 0, rMaxAt = null;
let rStepNear = 0, rStepFar = 0, rWayNear = 0, rWayFar = 0;
let rStepInLm = 0, rStepOutLm = 0, rNearWayBridgeTag = 0, rNearWayTunnel = 0;
const rInLmBy = {};
const inLmRange = (x, z) => { for (const l of LANDMARKS) if (Math.hypot(x - l.x, z - l.z) <= l.r + 150) return l; return null; };
for (const r of D.roads || []) {
  if (r.w < 5) continue;
  let segBad = false, segMinCliff = 1e9;
  for (let i = 0; i + 3 < r.p.length; i += 2) {
    const x1 = r.p[i], z1 = r.p[i + 1], x2 = r.p[i + 2], z2 = r.p[i + 3];
    const L = Math.hypot(x2 - x1, z2 - z1); if (L < 0.5) continue;
    const n = Math.max(1, Math.ceil(L / 10));
    let prev = terrHi(x1, z1);
    for (let s = 1; s <= n; s++) {
      const t = s / n, X = x1 + (x2 - x1) * t, Z = z1 + (z2 - z1) * t, cur = terrHi(X, Z);
      const sl = Math.abs(cur - prev) / (L / n); rSamp++;
      if (sl > 0.08) {
        rSteepSteps++; segBad = true;
        if (sl > rSteepMax) { rSteepMax = sl; rMaxAt = [Math.round(X), Math.round(Z)]; }
        const cd = distToCliff(X, Z); if (cd < segMinCliff) segMinCliff = cd;
        if (cd <= 120) {
          rStepNear++;
          const l = inLmRange(X, Z);
          if (l) { rStepInLm++; rInLmBy[l.id] = (rInLmBy[l.id] || 0) + 1; } else rStepOutLm++;
        } else rStepFar++;
      }
      prev = cur;
    }
  }
  if (segBad) { rSteepSegs++; if (segMinCliff <= 120) { rWayNear++; if (r.b) rNearWayBridgeTag++; if (r.tn || /隧道/.test(r.n || '')) rNearWayTunnel++; } else rWayFar++; }
}
let roadN = 0, roadNbFail = 0, roadNbMax = 0, roadNbAt = null, roadNoNb = 0, roadNbNear = 0, roadNbFar = 0;
for (let iz = 1; iz < nz - 1; iz++) for (let ix = 1; ix < nx - 1; ix++) {
  const k = iz * nx + ix; if (zone[k] !== 11) continue;
  roadN++;
  const nbs = [];
  for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) { const kk = (iz + a) * nx + (ix + b); if (zone[kk] === 0) nbs.push(HN[kk]); }
  if (!nbs.length) { roadNoNb++; continue; }
  nbs.sort((a, b) => a - b); const medN = nbs[nbs.length >> 1];
  const d = Math.abs(HN[k] - medN);
  if (d > 2) {
    roadNbFail++;
    const X = x0 + ix * dx, Z = z0 + iz * dz;
    if (d > roadNbMax) { roadNbMax = d; roadNbAt = [Math.round(X), Math.round(Z)]; }
    if (distToCliff(X, Z) <= 120) roadNbNear++; else roadNbFar++;
  }
}
const gateRoad = {
  samples: rSamp, steepStepsOver8pct: rSteepSteps, steepSegments: rSteepSegs, steepMaxPct: +(rSteepMax * 100).toFixed(1), steepMaxAt: rMaxAt,
  coreNodes: roadN, natAdjFailOver2m: roadNbFail, natAdjMaxM: +roadNbMax.toFixed(1), natAdjMaxAt: roadNbAt, noNatNeighbor: roadNoNb,
  cliffAttr: {
    cliffMinM: 15, distThresholdM: 120,
    steepSteps: { nearCliff: rStepNear, farFromCliff: rStepFar, nearCliffInLandmarkRange: rStepInLm, nearCliffOutsideLandmarkRange: rStepOutLm, nearCliffInLandmarkByLm: rInLmBy },
    steepWays: { nearCliff: rWayNear, farFromCliff: rWayFar, nearCliffBridgeTag: rNearWayBridgeTag, nearCliffTunnel: rNearWayTunnel },
    coreFailNodes: { nearCliff: roadNbNear, farFromCliff: roadNbFar },
    landmarkRangeNote: '地标影响圈 = 距地标中心 ≤ r+150 m；近陡坎陡坡大部分在圈外（普通山路），需 C5 道路工程（高架/隧道/挡墙/路堑）承接',
    handoffNote: 'R9 裁决：圈内 38 条跨断崖道路与圈外陡坡采样一并移交 C5（清单 tools/cliff-handoff-c5.json，323 段 / 103 way），移交非销账；本闸门保持 FAIL，不因移交改门槛或加白名单',
  },
  pass: rSteepSteps === 0 && roadNbFail === 0,
};

// ---------- 闸门 C：0 m 干地 / LAND_FLOOR / 压平率 ----------
const inRed = (x, z) => x >= ZILIUJING_ZONE.minX && x <= ZILIUJING_ZONE.maxX && z >= ZILIUJING_ZONE.minZ && z <= ZILIUJING_ZONE.maxZ;
const GJ = LANDMARKS.filter((l) => l.id === 'gongjing' || l.id === 'zhangboqing' || l.id === 'aiye');
const nearGJ = (x, z) => GJ.some((l) => Math.hypot(x - l.x, z - l.z) <= 600);
const WYM = LANDMARKS.find((l) => l.id === 'wangyemiao');
const dry = { total: 0, red: 0, gjAiye: 0, wangyemiao: 0, other: 0 };
let floorHit = 0, floorHitRight = 0, floorHitLeft = 0, rzLandN = 0, rzLandFlat = 0;
for (let k = 0; k < N; k++) {
  if (wCell[k] === 1 || wCore[k] === 1) continue;
  const x = x0 + (k % nx) * dx, z = z0 + Math.floor(k / nx) * dz, h = HN[k];
  if (h < 0.05) { dry.total++; if (Math.hypot(x - WYM.x, z - WYM.z) <= 300) dry.wangyemiao++; else if (inRed(x, z)) dry.red++; else if (nearGJ(x, z)) dry.gjAiye++; else dry.other++; }
  if (h >= 0.05 && h <= 0.85) { floorHit++; if (x > -6000) floorHitRight++; else floorHitLeft++; }
  if (inRed(x, z)) { rzLandN++; if (h < 1.0) rzLandFlat++; }
}
let waterKm2 = 0; for (const w of D.water || []) { const p = w.p; let a = 0; for (let i = 0; i < p.length; i += 2) { const j = (i + 2) % p.length; a += p[i] * p[j + 1] - p[j] * p[i + 1]; } waterKm2 += Math.abs(a) / 2 / 1e6; }
const gateC = {
  zeroDryNodes: dry.total, zeroDryKm2: +(dry.total * cellKm2).toFixed(2), waterKm2: +waterKm2.toFixed(2),
  byZone: { red: dry.red, gjAiye: dry.gjAiye, wangyemiao: dry.wangyemiao, other: dry.other },
  floorPlateauNodes: floorHit, floorPlateauXgt6000: floorHitRight, floorPlateauXlt6000: floorHitLeft,
  redLandNodes: rzLandN, redFlatTh1Pct: +(rzLandFlat / Math.max(1, rzLandN) * 100).toFixed(1),
  pass: dry.total * cellKm2 <= 0.05 && dry.gjAiye === 0 && dry.red === 0 && dry.other === 0,
};

const out = {
  date: new Date().toISOString(),
  scope: { modelDistrict: MODEL_DISTRICT, hiBlendM: BLEND_HI, referenceNote: 'hi窗口内 natT=natAt（与 process-terrain C5a 停用 VALLEY_H 一致）；窗外 natT=max(natAt,terraceAt)；建筑无 b.y 时 eff=terrHi(中心)（与运行时 footprint tMax 落位略有差异）' },
  grid: { nx, nz, dx: +dx.toFixed(2), dz: +dz.toFixed(2), x0, z0, nodes: N, cellKm2: +cellKm2.toFixed(5), hiOverlay: terrSampler.hasHi, hiWindow: terrSampler.hi ? { x0: terrSampler.hi.x0, z0: terrSampler.hi.z0, nx: terrSampler.hi.nx, nz: terrSampler.hi.nz, dx: +terrSampler.hi.dx.toFixed(2), dz: +terrSampler.hi.dz.toFixed(2) } : null },
  zones: Object.entries(zoneCount).map(([k, v]) => [k, v]),
  gateA, gateB: { landmark: { pass: lmsFailRange.length === 0 && lmsFailZero.length === 0, failRange: lmsFailRange.map((r) => r.id), failZero: lmsFailZero.map((r) => r.id), rows: lmRows }, building: gateBld, road: gateRoad }, gateC,
  pass: gateA.pass && lmsFailRange.length === 0 && lmsFailZero.length === 0 && gateBld.pass && gateRoad.pass && gateC.pass,
};
if (WRITE) fs.writeFileSync(OUT, JSON.stringify(out, null, 2));
if (AS_JSON) console.log(JSON.stringify(out, null, 2));
else {
  console.log(`== NAT/ENG 分类 + 双向高程闸门（只读）==`);
  console.log(`[闸门A 自然层] NAT 节点 ${aN}（${(aN * cellKm2).toFixed(1)} km²）：对自然层抬升 >1 m ${aUp} 节点（${gateA.upKm2} km²，最大 +${aUpMax.toFixed(2)} m @ ${JSON.stringify(aUpAt)}）/ 下降 >1 m ${aDn} 节点（${gateA.downKm2} km²，最大 ${aDnMax.toFixed(2)} m @ ${JSON.stringify(aDnAt)}）；均值 ${gateA.meanDeltaM} m（对照 iso 基线 抬升 ${isoUp} / 下降 ${isoDn}）→ ${gateA.pass ? 'PASS' : 'FAIL'}`);
  console.log(`[闸门A 分区] ${HI_ZONE_KEYS.map((k) => `${k} NAT ${gateA.edgeBand.zones[k].natNodes} 超限 ${gateA.edgeBand.zones[k].upOver1 + gateA.edgeBand.zones[k].downOver1}`).join(' | ')}`);
  for (const f of aFailList.slice(0, 10)) console.log(`   闸门A 超限节点 (${f.x},${f.z}) Δ ${f.d} m zone=${f.zone} 距窗边 ${f.edgeDistM} m 模范街区内=${f.inDistrict}`);
  console.log(`[闸门B 地标] hRef = r 内自然层中位数（hi窗内 natAt 10m 参考；窗外平滑 DEM−河面均值 ${BASE_NAT.toFixed(1)} m + 河岸台地）；范围超 2 m：${lmsFailRange.map((r) => r.id).join(',') || '无'}；base ≤0.5 m（王爷庙豁免）：${lmsFailZero.map((r) => r.id).join(',') || '无'} → ${out.gateB.landmark.pass ? 'PASS' : 'FAIL'}`);
  for (const r of lmRows) console.log(`   ${r.id.padEnd(12)} hRef ${String(r.hRef).padStart(5)} | 末态中位 ${String(r.medianFinal).padStart(5)} 中心 ${String(r.centerH).padStart(5)} 台地base ${r.padBase == null ? '—' : r.padBase} | Δ ${r.dRef} ${r.failRange ? 'FAIL' : ''}${r.failZero ? ' ZERO' : ''}`);
  console.log(`[闸门B 建筑] ${bN} 栋：|hFinal−hRef|>2 m ${bFail} 栋（上偏 ${bUp2} / 下偏 ${bDn2}，最大 ${gateBld.maxAbsM} m）；按 hasBY 分桶：有 b.y ${gateBld.buckets.hasBY.n} 栋中 ${bFailBy} 超限（上偏 ${bUpBy}/下偏 ${bDnBy}，最大 ${Math.abs(bMaxBy).toFixed(1)} m）；无 b.y ${bNoBase} 栋中 ${bFailNoBy} 超限（上偏 ${bUpNoBy}/下偏 ${bDnNoBy}，最大 ${Math.abs(bMaxNoBy).toFixed(1)} m）→ ${gateBld.pass ? 'PASS' : 'FAIL'}`);
  console.log(`[闸门B 边缘带] ${HI_ZONE_KEYS.map((k) => `${k} ${bZoneStats[k].buildings} 栋超限 ${bZoneStats[k].failOver2}`).join(' | ')}；模范街区(${MODEL_DISTRICT.r} m 圆) ${bDistrictN} 栋中超限 ${bDistrictFail}（无 b.y ${bDistrictFailNoBy}）`);
  if (bFailTop.length) console.log('   建筑超限 Top: ' + bFailTop.slice(0, 8).map((t) => `(${t.cx},${t.cz}) eff ${t.eff} ref ${t.hRef} d ${t.d}${t.hasBY ? ' [by]' : ''} ${t.zone}/边距${t.edgeDistM}m/街区内${t.inDistrict ? 'Y' : 'N'}`).join(' | '));
  console.log(`[闸门B 路廊] 采样 ${rSamp}：纵坡 >8% 步 ${rSteepSteps}（${rSteepSegs} 段，最大 ${gateRoad.steepMaxPct}% @ ${JSON.stringify(rMaxAt)}）；路廊核心节点 ${roadN}：与相邻 NAT 高差 >2 m ${roadNbFail}（最大 ${gateRoad.natAdjMaxM} m @ ${JSON.stringify(roadNbAt)}，无 NAT 邻 ${roadNoNb}）→ ${gateRoad.pass ? 'PASS' : 'FAIL'}`);
  console.log(`[闸门C 零干地] 干地 h<0.05：${dry.total} 节点 = ${gateC.zeroDryKm2} km²（水域 ${gateC.waterKm2} km²）；分区 红圈 ${dry.red} / 贡井艾叶 ${dry.gjAiye} / 王爷庙300m ${dry.wangyemiao} / 其它 ${dry.other}；0.05–0.85 m 平台节点 ${floorHit}（x>−6000 ${floorHitRight} / x<−6000 ${floorHitLeft}）；红圈压平率(h<1.0) ${gateC.redFlatTh1Pct}% → ${gateC.pass ? 'PASS' : 'FAIL'}`);
  console.log(`总判定：${out.pass ? 'PASS' : 'FAIL'}；${WRITE ? '写入 ' + path.relative(root, OUT) : '未写盘（--gate 无 --out；入库 JSON 保持不变）'}`);
}
if (GATE) process.exit(out.pass ? 0 : 1);