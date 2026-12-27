// R50 停用：用户 2026-12-27 明确「建筑要为实景一一对上，不是为了填充而填充」。
// 本工具 R47/R48 生成的 99 栋临街块属无实景依据的程序填充，已由 tools/truth-buildings-r50.mjs 清除，禁止再运行；
// 后续新增基底只允许带卫星/百度全景逐栋依据（Overture 真实足迹或人工量测）。
console.error('[停用] district-infill-apply 已停用（R50）：模范街区不再生成程序填充建筑；新增请走卫星/全景核实清单。');
process.exit(0);
// R47：扩圈后临街加密（确定性、幂等；r=910000000 段，重跑先清除旧批次）
// 对象：MODEL_DISTRICT R=760 内 中华路/解放路/自由路/滨江路/五星街/同兴路 临街空档；
// 约束：距任意车行道边 ≥ 3.8 m（人行道/退界）、不压医院/施工场地/前庭/环岛、不压公园/绿地/林地/水面/地标、
//       不叠既有建筑与新楼、基底 5 点高差 ≤ 3.5 m（避免陡坡悬空）；R48 起层数 5–9 层（16.2–28.2 m）临街商住/住宅楼，拉齐街区均高目标。
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { MODEL_DISTRICT, LANDMARKS } from './landmarks.mjs';
import { HOSPITAL_BLOCKS, HOSPITAL_SITE_POLY, HOSPITAL_ROADS, SHIZIKOU, pointInRing, pointInBlock } from './hospital-model.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DATA_PATH = path.join(ROOT, 'data', 'game-data.json');
const D = JSON.parse(fs.readFileSync(DATA_PATH, 'utf8'));
const RID_BASE = 910000000;
const before = D.buildings.length;
D.buildings = D.buildings.filter((b) => !(b.r >= RID_BASE && b.r < RID_BASE + 100000));
console.log('cleared old frontage infill:', before - D.buildings.length);

const CX = MODEL_DISTRICT.cx, CZ = MODEL_DISTRICT.cz, RAD = MODEL_DISTRICT.r;
const TARGET_ROADS = ['中华路', '解放路', '自由路', '滨江路', '五星街', '同兴路'];
const TARGET_MAX = 130;

const hash01 = (n) => { const s = Math.sin(n * 127.1 + 311.7) * 43758.5453123; return s - Math.floor(s); };
const polyCtr = (p) => { let x = 0, z = 0; const n = p.length / 2; for (let i = 0; i < p.length; i += 2) { x += p[i]; z += p[i + 1]; } return [x / n, z / n]; };
const inPoly = (x, z, p) => { let ins = false; for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) { const xi = p[i], zi = p[i + 1], xj = p[j], zj = p[j + 1]; if (((zi > z) !== (zj > z)) && (x < ((xj - xi) * (z - zi)) / (zj - zi) + xi)) ins = !ins; } return ins; };
const flatOf = (pts) => { const a = []; for (const q of pts) a.push(q[0], q[1]); return a; };
const distSeg = (x, z, ax, az, bx, bz) => { const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz; let t = l2 > 0 ? ((x - ax) * dx + (z - az) * dz) / l2 : 0; t = Math.max(0, Math.min(1, t)); return Math.hypot(x - (ax + dx * t), z - (az + dz * t)); };

// 地形采样（terrainHi 三角面，与运行时一致）
const hi = D.terrainHi; const hb = Buffer.from(hi.hb, 'base64');
const hAt = (i, j) => hb.readInt16LE((j * hi.nx + i) * 2) / 10;
function terrY(x, z) {
  const fx = Math.max(0, Math.min(hi.nx - 1.001, (x - hi.x0) / hi.dx)), fz = Math.max(0, Math.min(hi.nz - 1.001, (z - hi.z0) / hi.dz));
  const i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j;
  const ha = hAt(i, j), hb2 = hAt(i, j + 1), hc = hAt(i + 1, j), hd = hAt(i + 1, j + 1);
  return u + v < 1 ? ha + v * (hb2 - ha) + u * (hc - ha) : hd + (1 - u) * (hb2 - hd) + (1 - v) * (hc - hd);
}

// 既有道路线段
const roadSegs = [];
for (const r of D.roads) for (let i = 0; i + 3 < r.p.length; i += 2) roadSegs.push({ x1: r.p[i], z1: r.p[i + 1], x2: r.p[i + 2], z2: r.p[i + 3], hw: r.w / 2, c: r.c, n: r.n || '' });
const clearOfRoads = (x, z, minExtra = 3.8) => {
  for (const s of roadSegs) {
    if (Math.abs(x - (s.x1 + s.x2) / 2) > 80 || Math.abs(z - (s.z1 + s.z2) / 2) > 80) continue;
    if (distSeg(x, z, s.x1, s.z1, s.x2, s.z2) < s.hw + minExtra) return false;
  }
  return true;
};
// 禁建多边形/区域
const parks = [...(D.parks || []), ...(D.greens || []), ...(D.forests || []), ...(D.water || [])].map((g) => g.p);
const padFlat = flatOf(HOSPITAL_ROADS.pad);
const hRoadPts = [...HOSPITAL_ROADS.access, ...HOSPITAL_ROADS.south];
const nearHRoad = (x, z) => { for (let i = 0; i < hRoadPts.length - 1; i++) if (distSeg(x, z, hRoadPts[i][0], hRoadPts[i][1], hRoadPts[i + 1][0], hRoadPts[i + 1][1]) < 7.5) return true; return false; };
const inForbidden = (x, z) => {
  if (pointInRing(x, z, HOSPITAL_SITE_POLY) || inPoly(x, z, padFlat)) return true;
  if (HOSPITAL_BLOCKS.some((b) => pointInBlock(x, z, b, 5))) return true;
  if (nearHRoad(x, z)) return true;
  if (Math.hypot(x - SHIZIKOU.x, z - SHIZIKOU.z) < 27) return true;
  if (Math.hypot(x - HOSPITAL_ROADS.ring.x, z - HOSPITAL_ROADS.ring.z) < 22) return true;
  for (const p of parks) if (inPoly(x, z, p)) return true;
  for (const lm of LANDMARKS) {
    const rr = Math.max(18, Math.min(lm.r * 0.55, 65));
    if (Math.hypot(x - lm.x, z - lm.z) < rr) return true;
  }
  return false;
};
// 建筑占位桶
const CELL = 36, bg = new Map();
const ck = (i, j) => i * 100003 + j;
const bboxOf = (p) => { let a = 1e9, b = -1e9, c = 1e9, d = -1e9; for (let i = 0; i < p.length; i += 2) { a = Math.min(a, p[i]); b = Math.max(b, p[i]); c = Math.min(c, p[i + 1]); d = Math.max(d, p[i + 1]); } return [a, b, c, d]; };
const putB = (bb) => {
  for (let i = Math.floor((bb[0] - 1) / CELL); i <= Math.floor((bb[1] + 1) / CELL); i++)
    for (let j = Math.floor((bb[2] - 1) / CELL); j <= Math.floor((bb[3] + 1) / CELL); j++) {
      const k = ck(i, j); let a = bg.get(k); if (!a) { a = []; bg.set(k, a); } a.push(bb);
    }
};
const hitsB = (bb) => {
  for (let i = Math.floor((bb[0] - 1) / CELL); i <= Math.floor((bb[1] + 1) / CELL); i++)
    for (let j = Math.floor((bb[2] - 1) / CELL); j <= Math.floor((bb[3] + 1) / CELL); j++) {
      const a = bg.get(ck(i, j)); if (!a) continue;
      for (const o of a) if (!(bb[1] + 0.7 < o[0] || bb[0] - 0.7 > o[1] || bb[3] + 0.7 < o[2] || bb[2] - 0.7 > o[3])) return true;
    }
  return false;
};
for (const b of D.buildings) putB(bboxOf(b.p));

// 沿目标道路两侧布点
const added = {};
let totalAdded = 0;
let rid = RID_BASE + 1;
for (const roadName of TARGET_ROADS) {
  for (const r of D.roads) {
    if (r.n !== roadName) continue;
    const pts = []; for (let i = 0; i + 1 < r.p.length; i += 2) pts.push([r.p[i], r.p[i + 1]]);
    for (let i = 0; i < pts.length - 1; i++) {
      const [x1, z1] = pts[i], [x2, z2] = pts[i + 1];
      const dx = x2 - x1, dz = z2 - z1, L = Math.hypot(dx, dz); if (L < 4) continue;
      const ux = dx / L, uz = dz / L, nx = -uz, nz = ux, ang = Math.atan2(uz, ux);
      for (let s = 6; s < L; s += 13) {
        if (totalAdded >= TARGET_MAX) break;
        const mx = x1 + ux * s, mz = z1 + uz * s;
        if (Math.hypot(mx - CX, mz - CZ) > RAD - 6) continue;
        for (const sd of [-1, 1]) {
          if (totalAdded >= TARGET_MAX) break;
          const hsh = hash01(mx * 0.37 + mz * 1.13 + sd * 7.7);
          if (hsh < 0.30) continue;   // 保留 30% 空档/院门/巷口
          const bw = 7.5 + hash01(mx * 0.11 + mz * 0.53 + sd) * 4.5;     // 沿街面宽
          const bd = 6.5 + hash01(mx * 0.19 + mz * 0.29 + sd * 2) * 2.8; // 进深
          const off = r.w / 2 + 3.9 + bd / 2;
          const cx = mx + nx * sd * off, cz = mz + nz * sd * off;
          // 四角（与研究过的局部轴对齐）
          const ca = Math.cos(ang), sa = Math.sin(ang);
          const corners = [[-bw / 2, -bd / 2], [bw / 2, -bd / 2], [bw / 2, bd / 2], [-bw / 2, bd / 2]].map(([lx, lz]) => [cx + lx * ca - lz * sa, cz + lx * sa + lz * ca]);
          const flat = flatOf(corners);
          const bb = bboxOf(flat);
          if (hitsB(bb)) continue;
          if (corners.some(([x, z]) => inForbidden(x, z)) || inForbidden(cx, cz)) continue;
          if (corners.some(([x, z]) => !clearOfRoads(x, z, 3.2)) || !clearOfRoads(cx, cz, 3.8)) continue;
          const ys = [terrY(cx, cz), ...corners.map(([x, z]) => terrY(x, z))];
          if (Math.max(...ys) - Math.min(...ys) > 3.5) continue;
          const floors = 5 + Math.floor(hash01(mx * 0.31 + mz * 0.71 + sd * 3.1) * 4.999);
          const h = 13.2 + (floors - 4) * 3.0;
          const t = (roadName === '自由路' || roadName === '中华路' || roadName === '解放路') && hash01(mx + mz * 0.7) > 0.45 ? 2 : 0;
          const b = { p: flat, h, t, n: '', r: rid++, hsrc: 'infill', conf: 0.25 };
          D.buildings.push(b); putB(bb); totalAdded++;
          added[roadName] = (added[roadName] || 0) + 1;
        }
      }
    }
  }
}
D.meta.counts.buildings = D.buildings.length;
fs.writeFileSync(DATA_PATH, JSON.stringify(D));
console.log('added frontage infill:', JSON.stringify(added), 'total', Object.values(added).reduce((a, b) => a + b, 0), 'buildings →', D.buildings.length);
