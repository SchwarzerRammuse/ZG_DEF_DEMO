// C3-B R42：按 WB R41 批准清单施工（可重入、幂等）。
// 做四件事：
//  1) 删除 R41 删除核实清单中 R41处置=删除 的 32 栋（校验 r 存在）；
//  2) r1700031035 高度 45 -> 8.0 m；
//  3) 街区内存活建筑按 R41 类型定稿表写 t（res0/apt1/com2/off3/ind4/pub5）；
//  4) 新增基底：对 R41 新增基底清单「建议新增」逐栋审计后写入：
//     - 已存在于 game-data（同 r 同轮廓）的候选跳过，不重复添加（R41 候选脚本 polyOverlap 对同形轮廓漏判）；
//     - 公园多边形覆盖率 >10% 的候选跳过（30954/30953 已不采纳；31029 覆盖彩灯公园 37.3%，转地标模型）；
//     - 其余按 Overture 原始多边形写入，r=1700000000+rawIndex，hsrc=overture，conf=0.30，
//       h 按 R41 建议值并夹到 schema 下限 4.5 m（4.0 -> 4.5）；
//       t 按表④规则：30992（867.5 m²、h13.2、平顶、大基底≥300、h≥13）→ apt(1)；其余低层 → res(0)。
// 用法：node tools/c3b-r42-apply.mjs [--write]（默认只读打印计划）
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MODEL_DISTRICT } from './landmarks.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const repo = path.resolve(root, '..');
const WRITE = process.argv.includes('--write');
const DATA_PATH = path.join(root, 'data/game-data.json');
const RAW_OV = path.join(root, 'data/raw_overture_zigong.json');
const DEL_CSV = path.join(repo, 'C3-B_R41_删除核实清单.csv');
const ADD_CSV = path.join(repo, 'C3-B_R41_新增基底清单.csv');
const TYPE_CSV = path.join(repo, 'C3-B_R41_类型定稿表.csv');

function csvRows(f) {
  const txt = fs.readFileSync(f, 'utf8').replace(/^\uFEFF/, '');
  const lines = txt.split(/\r?\n/).filter(Boolean);
  const parse = (line) => { const out = []; let cur = '', q = false; for (let i = 0; i < line.length; i++) { const c = line[i]; if (c === '"') { if (q && line[i + 1] === '"') { cur += '"'; i++; } else q = !q; } else if (c === ',' && !q) { out.push(cur); cur = ''; } else cur += c; } out.push(cur); return out; };
  const h = parse(lines[0]);
  return lines.slice(1).map((l) => { const a = parse(l); const o = {}; h.forEach((k, i) => o[k] = a[i]); return o; });
}
const area = (p) => { let a = 0; for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) a += p[j] * p[i + 1] - p[i] * p[j + 1]; return Math.abs(a) / 2; };
const centroid = (p) => { let sx = 0, sz = 0, n = p.length / 2; for (let i = 0; i < p.length; i += 2) { sx += p[i]; sz += p[i + 1]; } return [sx / n, sz / n]; };
const inPoly = (x, z, p) => { let ins = false; for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) { const xi = p[i], zi = p[i + 1], xj = p[j], zj = p[j + 1]; if (((zi > z) !== (zj > z)) && (x < (xj - xi) * (z - zi) / (zj - zi) + xi)) ins = !ins; } return ins; };
const parkOverlapPct = (poly, parks) => {
  let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
  for (let i = 0; i < poly.length; i += 2) { x0 = Math.min(x0, poly[i]); x1 = Math.max(x1, poly[i]); z0 = Math.min(z0, poly[i + 1]); z1 = Math.max(z1, poly[i + 1]); }
  let inn = 0, tot = 0;
  for (let z = z0; z <= z1; z += 0.5) for (let x = x0; x <= x1; x += 0.5) {
    if (!inPoly(x, z, poly)) continue; tot++;
    if (parks.some((pk) => inPoly(x, z, pk.p))) inn++;
  }
  return tot ? 100 * inn / tot : 0;
};
const TYPE_MAP = { res: 0, apt: 1, com: 2, off: 3, ind: 4, pub: 5 };
const CIRCLE = MODEL_DISTRICT;

const D = JSON.parse(fs.readFileSync(DATA_PATH, 'utf8'));
const rawOv = JSON.parse(fs.readFileSync(RAW_OV, 'utf8')).buildings;
const delRows = csvRows(DEL_CSV).filter((r) => r['R41处置'] === '删除');
const addRows = csvRows(ADD_CSV).filter((r) => (r['R41判定'] || '').startsWith('建议新增'));
const typeRows = csvRows(TYPE_CSV);
const typeByR = new Map(typeRows.map((r) => [Number(r.r), r]));

const plan = { del: [], delMissing: [], add: [], addSkip: [], hUpdate: null, typeChanged: 0 };
const beforeCount = D.buildings.length;
const beforeStats = (() => {
  let n = 0, ar = 0, hs = 0, t30 = 0;
  for (const b of D.buildings) { const c = centroid(b.p); if (Math.hypot(c[0] - CIRCLE.cx, c[1] - CIRCLE.cz) > CIRCLE.r) continue; n++; ar += area(b.p); if (Number.isFinite(b.h)) { hs += b.h; if (b.h >= 30) t30++; } }
  return { n, area: +ar.toFixed(1), cov: +(ar / (Math.PI * CIRCLE.r ** 2) * 100).toFixed(2), avg: +(hs / n).toFixed(2), t30 };
})();

// 1) deletes
const delSet = new Set();
for (const r of delRows) { const id = Number(r.r); if (D.buildings.some((b) => b.r === id)) { delSet.add(id); plan.del.push({ r: id, x: r.x, z: r.z, area: r['面积m2'], h: r['现状h'], src: r['基底来源'], reason: r['依据'], ev: r['证据图'] }); } else plan.delMissing.push(id); }
if (WRITE && plan.del.length) D.buildings = D.buildings.filter((b) => !delSet.has(b.r));

// 2) height 45 -> 8.0
const hb = D.buildings.find((b) => b.r === 1700031035);
if (hb) { plan.hUpdate = { r: hb.r, old: hb.h, new: 8 }; if (WRITE) hb.h = 8; }

// 3) type finalization for surviving buildings in district
for (const b of D.buildings) {
  const c = centroid(b.p); if (Math.hypot(c[0] - CIRCLE.cx, c[1] - CIRCLE.cz) > CIRCLE.r) continue;
  const tr = typeByR.get(b.r); if (!tr) continue;
  const nt = TYPE_MAP[tr['定稿类型']]; if (nt === undefined) continue;
  if (b.t !== nt) { plan.typeChanged++; if (WRITE) b.t = nt; }
}

// 4) additions
for (const row of addRows) {
  const oi = Number(row['Overture序号']);
  const o = rawOv[oi];
  if (!o) { plan.addSkip.push({ oi, why: 'raw Overture 缺该索引' }); continue; }
  const rid = 1700000000 + oi;
  const isDup = plan.del.length && nextBuildingsHas(rid);
  if (isDup) { plan.addSkip.push({ oi, r: rid, why: '已存在同 r/同轮廓（R41 候选 polyOverlap 同形漏判）', x: row.x, z: row.z }); continue; }
  const ov = parkOverlapPct(o.p, D.parks || []);
  if (ov > 10) { plan.addSkip.push({ oi, r: rid, why: `公园多边形覆盖 ${ov.toFixed(1)}% >10%，转地标模型`, x: row.x, z: row.z }); continue; }
  const h = Math.max(4.5, Number(row['建议h']) || 4.5);
  const t = oi === 30992 ? 1 : 0;
  const rec = { p: o.p.slice(), h: +h.toFixed(1), t, n: '', r: rid, hsrc: 'overture', conf: 0.30 };
  plan.add.push({ oi, r: rid, x: row.x, z: row.z, area: row['面积m2'], h: rec.h, t, hsrc: rec.hsrc, conf: rec.conf, parkOverlapPct: +ov.toFixed(1), cent: centroid(o.p).map((v) => +v.toFixed(1)) });
  if (WRITE) D.buildings.push(rec);
}
function nextBuildingsHas(rid) {
  // 在 WRITE 模式下 D.buildings 已删除 32 栋；四栋重复项不在删除名单，仍在其中
  return D.buildings.some((b) => b.r === rid);
}
if (WRITE) D.meta.counts.buildings = D.buildings.length;

const afterStats = (() => {
  let n = 0, ar = 0, hs = 0, t30 = 0;
  for (const b of D.buildings) { const c = centroid(b.p); if (Math.hypot(c[0] - CIRCLE.cx, c[1] - CIRCLE.cz) > CIRCLE.r) continue; n++; ar += area(b.p); if (Number.isFinite(b.h)) { hs += b.h; if (b.h >= 30) t30++; } }
  return { n, area: +ar.toFixed(1), cov: +(ar / (Math.PI * CIRCLE.r ** 2) * 100).toFixed(2), avg: +(hs / n).toFixed(2), t30 };
})();
if (WRITE) {
  // 保持 game-data.json 既有紧凑单行格式
  fs.writeFileSync(DATA_PATH, JSON.stringify(D));
  fs.writeFileSync(path.join(repo, 'C3-B_R42_新增剔除清单.json'), JSON.stringify(plan.addSkip, null, 1), 'utf8');
}
console.log(JSON.stringify({ write: WRITE, beforeCount, afterCount: D.buildings.length, beforeStats, afterStats, deleted: plan.del.length, delMissing: plan.delMissing, hUpdate: plan.hUpdate, typeChanged: plan.typeChanged, added: plan.add.length, addedList: plan.add, skipped: plan.addSkip }, null, 1));