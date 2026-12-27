// R47：医院—十字口片区道路数据清洗（幂等）
// 1) 自由路两条平行重复 OSM 路（w=11，x 差 4–15 m）合并为单条中心线 w=14，消除双 ribbon 重叠 z-fight/标线打架；
// 2) 删除穿过医院院区 / 施工场地的 6 条未命名 w=4 幽灵便道（由自建院区入口路/环岛替代）；
// 3) 十字口：同兴路/五星街/自由路终点按环岛外缘裁切，删除两条与主路重叠的未命名 w=7 匝道（由自建环岛 + 3 条接入段替代）。
// 用法：node tools/hospital-roads-apply.mjs
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { HOSPITAL_BLOCKS, HOSPITAL_SITE_POLY, pointInRing, pointInBlock } from './hospital-model.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DATA_PATH = path.join(ROOT, 'data', 'game-data.json');
const D = JSON.parse(fs.readFileSync(DATA_PATH, 'utf8'));

const dec = (p) => { const a = []; for (let i = 0; i + 1 < p.length; i += 2) a.push([p[i], p[i + 1]]); return a; };
const enc = (pts) => { const a = []; for (const [x, z] of pts) a.push(+x.toFixed(1), +z.toFixed(1)); return a; };
const polyLen = (pts) => { let L = 0; for (let i = 0; i < pts.length - 1; i++) L += Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]); return L; };
const pointAt = (pts, s) => {
  let acc = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    const L = Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]);
    if (acc + L >= s || i === pts.length - 2) {
      const t = L > 0 ? Math.max(0, Math.min(1, (s - acc) / L)) : 0;
      return [pts[i][0] + (pts[i + 1][0] - pts[i][0]) * t, pts[i][1] + (pts[i + 1][1] - pts[i][1]) * t];
    }
    acc += L;
  }
  return pts[pts.length - 1];
};

const log = [];
// ---- 1) 自由路双线合并 ----
const zyWays = D.roads.filter((r) => r.n === '自由路' && r.c === 1);
if (zyWays.length === 2) {
  const a = dec(zyWays[0].p), b = dec(zyWays[1].p);
  // 两条路方向相反（一条南→北、一条北→南）：按端点就近把 a 定向到与 b 同向
  const dSame = Math.hypot(a[0][0] - b[0][0], a[0][1] - b[0][1]) + Math.hypot(a[a.length - 1][0] - b[b.length - 1][0], a[a.length - 1][1] - b[b.length - 1][1]);
  const dRev = Math.hypot(a[a.length - 1][0] - b[0][0], a[a.length - 1][1] - b[0][1]) + Math.hypot(a[0][0] - b[b.length - 1][0], a[0][1] - b[b.length - 1][1]);
  if (dRev < dSame) a.reverse();
  const La = polyLen(a), Lb = polyLen(b), L = Math.max(La, Lb), N = Math.ceil(L / 18);
  const merged = [];
  for (let k = 0; k <= N; k++) {
    const s = L * k / N;
    const pa = pointAt(a, Math.min(La, s)), pb = pointAt(b, Math.min(Lb, s));
    merged.push([(pa[0] + pb[0]) / 2, (pa[1] + pb[1]) / 2]);
  }
  // 环岛南缘外裁切：去掉 z<311 的起点段（由十字口环岛接入段衔接）
  let cut = 0;
  while (cut < merged.length - 2 && merged[cut][1] < 311) cut++;
  const kept = merged.slice(cut);
  const base = zyWays[1];
  D.roads = D.roads.filter((r) => r !== zyWays[0] && r !== zyWays[1]);
  D.roads.push({ p: enc(kept), c: 1, w: 14, n: '自由路', ...(base.b ? { b: base.b } : {}) });
  log.push(`自由路 双线合并：2 条 w=11 → 1 条 w=14，${kept.length} 点（z ${kept[0][1].toFixed(0)}..${kept[kept.length - 1][1].toFixed(0)}）`);
} else {
  log.push(`自由路 已合并（当前 ${zyWays.length} 条，w=${zyWays[0] ? zyWays[0].w : '-'}）`);
}

// ---- 2) 删除医院/施工场地幽灵便道 ----
const inRegion = (x, z) => pointInRing(x, z, HOSPITAL_SITE_POLY) || HOSPITAL_BLOCKS.some((b) => pointInBlock(x, z, b, 3))
  || (x >= -4215 && x <= -4040 && z >= 398 && z <= 496) || (x >= -4300 && x <= -4198 && z >= 350 && z <= 486);
let removedGhost = 0;
D.roads = D.roads.filter((r) => {
  if (r.n) return true;
  const pts = dec(r.p);
  let tot = 0, inside = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    const [x1, z1] = pts[i], [x2, z2] = pts[i + 1];
    const seg = Math.hypot(x2 - x1, z2 - z1), n = Math.max(1, Math.ceil(seg / 3));
    for (let k = 0; k < n; k++) {
      const t = (k + 0.5) / n, x = x1 + (x2 - x1) * t, z = z1 + (z2 - z1) * t;
      tot++; if (inRegion(x, z)) inside++;
    }
  }
  if (tot > 0 && inside / tot > 0.15) { removedGhost++; return false; }
  return true;
});
log.push(`医院/施工场地幽灵便道移除：${removedGhost} 条未命名路`);

// ---- 3) 十字口：裁切三条主路端头 + 删除重叠匝道 + 清理同兴路重复/误标长桥 ----
let trimTong = 0, trimWu = 0, trimZy = 0, removedRamp = 0, fixedTong = 0;
// 3a) 误标 b:1 的 996 m「同兴路」长桥（(-5001,411)→(-4846,407)→(-4018,262) 直线穿山到十字口）：
//     与主路重复且建出巨型高架桥面；把其西段并入主路（同兴路主路线自 -5001 起），删除该桥。
const tongWays = D.roads.filter((r) => r.n === '同兴路' && r.c === 1 && r.w >= 6);
const badBridge = tongWays.find((r) => r.b && dec(r.p).length <= 4);
if (badBridge) {
  const bp = dec(badBridge.p).filter((q) => q[0] < -4660);   // 仅保留主路起点以西的引道（-5001,-4846）
  const main = tongWays.find((r) => r !== badBridge && !r.b && dec(r.p)[0][0] <= -4650 && dec(r.p).length >= 8);
  if (main && bp.length >= 2) {
    const mp = dec(main.p);
    main.p = enc([...bp, ...mp]);
    D.roads = D.roads.filter((r) => r !== badBridge);
    fixedTong++;
  }
}
// 3b) 其余同兴路支线：若末端是一段 >250 m 的直线捷径（与主路在 (-4560,389) 汇合后又直插 (-4018,262)），删掉末端重复点
for (const r of D.roads.filter((x) => x.n === '同兴路' && !x.b)) {
  const pts = dec(r.p);
  if (pts.length >= 4) {
    const a = pts[pts.length - 2], b = pts[pts.length - 1];
    if (Math.hypot(b[0] - a[0], b[1] - a[1]) > 250) {
      pts.pop(); r.p = enc(pts); fixedTong++;
    }
  }
}
D.roads = D.roads.filter((r) => {
  const pts = dec(r.p);
  if (r.n === '同兴路') {
    // 东端止于 x=-4018（原至 -3970,299 穿入环岛）
    const out = pts.filter((q) => q[0] <= -4030);
    out.push([-4018, 262]);
    r.p = enc(out); trimTong++;
    return true;
  }
  if (r.n === '五星街') {
    // 西南端从 (-3923,277) 起（原首点 -3970,299 深入环岛）
    const i0 = pts.findIndex((q) => q[0] >= -3923);
    r.p = enc(pts.slice(i0 < 0 ? 0 : i0)); trimWu++;
    return true;
  }
  if (!r.n && r.c === 1) {
    const xs = pts.map((q) => q[0]), zs = pts.map((q) => q[1]);
    const inJunction = Math.max(...xs) > -4015 && Math.max(...xs) < -3920 && Math.min(...zs) > 260 && Math.max(...zs) < 345;
    if (inJunction) { removedRamp++; return false; }
  }
  return true;
});
log.push(`十字口：同兴路/五星街端头裁切 ${trimTong}/${trimWu} 条，重叠未命名 w=7 匝道移除 ${removedRamp} 条；同兴路重复/误标桥修正 ${fixedTong} 处（环岛+接入段由 terrain-build 自建）`);

// ---- 4) 清除侵占院区前庭/环岛/牌坊的 3 栋旧 CBMF/CMAB 残影楼 ----
const PAD_KILL = new Set(['1700031198', '1700031200', '1700031411']);
const beforeB = D.buildings.length;
D.buildings = D.buildings.filter((b) => !PAD_KILL.has(String(b.r)));
const removedPadB = beforeB - D.buildings.length;
if (removedPadB) log.push(`院区前庭/环岛残影楼移除：${removedPadB} 栋（${[...PAD_KILL].join(',')}）`);
D.meta.counts.buildings = D.buildings.length;
D.meta.counts.roads = D.roads.length;

// ---- 5) 清除医院/施工场地周边 18 块未命名 OSM 假绿地（旧 landuse=grass 碎片，实为院区/工地/道路用地）----
if (Array.isArray(D.greens)) {
  const beforeG = D.greens.length;
  D.greens = D.greens.filter((g) => {
    if (g.n || g.name) return true;
    const p = g.p; let sx = 0, sz = 0; const n = p.length / 2;
    for (let i = 0; i < p.length; i += 2) { sx += p[i]; sz += p[i + 1]; }
    const cx = sx / n, cz = sz / n;
    return !(cx >= -4290 && cx <= -4000 && cz >= 300 && cz <= 830);
  });
  const removedG = beforeG - D.greens.length;
  if (removedG) log.push(`医院/施工场地假绿地移除：${removedG} 块（转城市铺装/院区硬化）`);
  if (D.meta.counts && typeof D.meta.counts.greens === 'number') D.meta.counts.greens = D.greens.length;
}
fs.writeFileSync(DATA_PATH, JSON.stringify(D));
log.push(`roads 总数 → ${D.roads.length}`);
console.log(log.join('\n'));
