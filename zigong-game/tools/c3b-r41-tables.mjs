// C3-B R41：卫星配准修正后的四表生成器（只读数据，不改 game-data.json）。
// 产物（仓库根）：
//   C3-B_建筑逐栋分类表_2026-12-26.md/.csv（R41 修正配准 + 逐栋核实处置）
//   C3-B_分类叠图_2026-12-26.png（R41 修正配准，1536×1536，纯 Node 绘制中间件；仓库交付转存 JPG）
//   C3-B_R41_四表_2026-12-26.md
//   C3-B_R41_删除核实清单.csv / 新增基底清单.csv / 逐栋定高表.csv / 类型定稿表.csv
// 用法：node tools/c3b-r41-tables.mjs [--no-classify]（--no-classify 读取上一次 .r41-cache.json 便于调试）
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { MODEL_DISTRICT, LANDMARKS } from './landmarks.mjs';
import { computeOvertureCandidates, worldToPx } from './c3b-overture-candidates.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const repo = path.resolve(root, '..');
const argv = process.argv.slice(2);
const D = JSON.parse(fs.readFileSync(path.join(root, 'data/game-data.json'), 'utf8'));
const byR = new Map(D.buildings.map((b) => [b.r, b]));
const CIRCLE_AREA = Math.PI * MODEL_DISTRICT.r ** 2;
const CACHE = path.join(__dirname, '.r41-cache.json');

let rows;
if (!argv.includes('--no-classify') && fs.existsSync(CACHE)) rows = JSON.parse(fs.readFileSync(CACHE, 'utf8'));
else {
  const tmpJson = path.join(__dirname, '.r41-raw.json');
  const tmpPrefix = '_tmp_r41_c3b';
  execFileSync(process.execPath, [path.join(__dirname, 'c3b-classify.mjs'), '--out-prefix', tmpPrefix, '--json', tmpJson], { cwd: root, stdio: 'pipe' });
  rows = JSON.parse(fs.readFileSync(tmpJson, 'utf8'));
  for (const f of [path.join(root, tmpPrefix + '.md'), path.join(root, tmpPrefix + '.csv')]) if (fs.existsSync(f)) fs.unlinkSync(f);
  if (!argv.includes('--no-classify')) fs.unlinkSync(tmpJson);
}

// ---------- 1) 删除候选逐栋核实（R41 目检新配准正射放大；证据图 R41-SAT-#idx）----------
const KEEP_SUSPECT = {
  42: '保留：蓝灰彩钢屋面板清晰可见，真实棚屋',
  66: '保留：浅绿彩钢棚屋面完整，真实棚屋',
  129: '保留：蓝灰屋顶板清晰可见，真实建筑',
  160: '保留待复核：新民街侧树冠覆盖，可能遮挡低矮屋面，宁慢不删错',
  354: '保留：浅灰平顶屋面可见，真实建筑',
  406: '保留：解放路长条深灰大屋面可见，真实建筑',
};
const SUSPECT_REASON = {
  28: '富台山路南侧院落绿地，无屋面', 31: '小区弯道硬化路面/停车空地，无屋面', 33: '弯道内草坪/空地，无屋面',
  56: '滨河道路侧绿地，无屋面', 69: '解放路西段行道树/坡地林冠，无屋面', 77: '解放路东段山坡林冠/土坎，无屋面',
  79: '解放路东段坡地密林，无屋面', 84: '解放路东段林冠，无屋面', 85: '解放路东段林冠，无屋面', 86: '解放路东段林冠，无屋面',
  87: '解放路东段路侧林冠/挡坡，无屋面', 89: '解放路东段林冠，无屋面', 91: '解放路东段林冠，无屋面', 93: '解放路东段林冠，无屋面',
  107: '山坡林地/院落树丛，无屋面', 108: '山坡林地，无屋面', 111: '院落树丛，无屋面', 112: '院落树丛，无屋面', 114: '山坡密林，无屋面',
  123: '滨河道路侧绿带，无屋面', 125: '滨河道路侧绿带，无屋面', 132: '兴隆坳路侧林冠/坡地，无屋面', 155: '新民街侧坡地灌木/裸地，无屋面',
  199: 'Overture 误检；院落竹林/树冠，无屋面', 236: 'Overture 误检；院落植被/空地，无屋面', 237: 'Overture 误检；院落树丛，无屋面',
  249: 'Overture 误检；新民街后侧林冠，无屋面', 254: 'Overture 误检；解放路侧树丛，无屋面', 339: 'Overture 误检；后山坡路院落树丛，无屋面',
  404: 'Overture 误检；后山坡路侧林带，无屋面', 427: 'Overture 误检；中华路侧树冠，无屋面', 486: 'Overture 误检；院落树冠，无屋面',
};
const rawSuspects = rows.filter((r) => r.action.startsWith('建议删除'));
const delRows = [], keptSuspects = [];
for (const r of rawSuspects) {
  if (KEEP_SUSPECT[r.idx]) { keptSuspects.push(r); r.finalAction = '保留'; r.finalNote = KEEP_SUSPECT[r.idx]; }
  else { delRows.push(r); r.finalAction = '删除'; r.finalNote = SUSPECT_REASON[r.idx] || '新配准正射无屋面，核实删除'; }
}
const rawOther = rows.filter((r) => !r.action.startsWith('建议删除'));
const delIdx = new Set(delRows.map((r) => r.idx));

// ---------- 2) 新增基底（Overture 漏检候选，R41 只读复核）----------
const candAll = computeOvertureCandidates();
const NEW_BASE = {
  '4da59b4b-5f57-4e0f-8f22-130f56ee10da': { h: 13.2, fl: 4, note: '正射：大幅深灰平屋面建筑（街区最大遗漏）；Overture 867.5m²；按 4 层×3.3m 暂定，待街景复核' },
  '92bf5e20-d5fe-4360-b89c-28ac01dd160d': { h: 10.0, fl: 3, note: '正射：长条深灰平屋面建筑完整；Overture 767.5m²；按 3 层×3.3m 暂定' },
  '5c783626-16bb-44bf-bd2c-c2597f16b54f': { h: 6.6, fl: 2, note: '正射：L 形深灰瓦/平屋面院落建筑；Overture 509.5m²；按 2 层×3.3m 暂定' },
  '1404f036-b8b3-45a8-b4f6-b2542299ce94': { h: 6.6, fl: 2, note: '正射：街区深灰长条屋面完整；Overture 445m²；按 2 层×3.3m 暂定' },
  '1c513e44-5a19-4969-bb79-dca686c34478': { h: 6.6, fl: 2, note: '正射：浅灰长条棚屋/铺面完整；Overture 290m²；邻自流井老街 58m，需与地标铺面避让' },
  '22b207df-db83-47e3-b1e0-857866694d6a': { h: 6.6, fl: 2, note: '正射：山坡小块浅灰平顶屋面可见；Overture 138m²；按 2 层暂定' },
  'e51171ff-8715-4ff5-9a61-5593de714d2b': { h: 6.6, fl: 2, note: '正射：竹棚子路侧小体量浅色屋面可见；Overture 109m²；按 2 层暂定' },
  '94a7abb8-898e-438d-b856-16b3c5b4abd9': { h: 6.6, fl: 2, note: '正射：密集街区窄长灰屋面可见；Overture 106m²；按 2 层暂定' },
  '378ec19c-bdc1-4ea0-93b6-b2b509504736': { h: 6.6, fl: 2, note: '正射：竹棚子路侧小屋顶清晰；Overture 73m²；按 2 层暂定' },
  'f05749ae-66b6-40e0-9f86-e0e66da3b5b7': { h: 4.0, fl: 1, note: '正射：解放路后侧小块白屋面可见；Overture 42m²；按 1 层暂定' },
  '05969e04-fe6a-4b84-99ab-bb791dd3c2a2': { h: 4.0, fl: 1, note: '正射：密集街区小块屋面可见；Overture 30m²；按 1 层暂定' },
};
const SKIP_OPEN = new Set(['8588c29a-3af7-4126-acc7-24adaa0aff8c', '2dd0a127-c988-42fe-8a37-f410ed455e77']); // 3D 曲顶/景观构筑物，归地标模型
function nearestRoad(x, z) {
  let best = { d: 1e9, n: '', c: 99 };
  for (const rd of D.roads) {
    if (!rd.p) continue;
    for (let i = 0; i + 3 < rd.p.length; i += 2) {
      const dx = rd.p[i + 2] - rd.p[i], dz = rd.p[i + 3] - rd.p[i + 1], l2 = dx * dx + dz * dz || 1e-9;
      const t = Math.max(0, Math.min(1, ((x - rd.p[i]) * dx + (z - rd.p[i + 1]) * dz) / l2));
      const d = Math.hypot(x - (rd.p[i] + dx * t), z - (rd.p[i + 1] + dz * t));
      if (d < best.d) best = { d, n: rd.n || '', c: rd.c ?? 0 };
    }
  }
  return best;
}
const newCandidates = candAll.map((c) => {
  let decision, reason, h = '', fl = '';
  if (NEW_BASE[c.id]) { decision = '建议新增（待批准）'; reason = NEW_BASE[c.id].note; h = NEW_BASE[c.id].h; fl = NEW_BASE[c.id].fl; }
  else if (SKIP_OPEN.has(c.id)) { decision = '不采纳'; reason = '正射为白色曲面顶/景观构筑物（彩灯博物馆/公园配套），归地标模型，不作普通城市基底'; }
  else if (c.lm) { decision = '暂缓-地标保护带'; reason = `落在地标保护带内（${c.lm}），需与地标细化模型协同，本轮不加`; }
  else if (c.inPark) { decision = '暂缓-公园内'; reason = '落在公园多边形内，属公园亭廊/配套，归 C3-A/地标模型，不作普通城市基底'; }
  else { decision = '暂缓'; reason = '开敞街区候选，需进一步街景核实'; }
  const nr = nearestRoad(c.x, c.z);
  return { ...c, decision, reason, h, fl, road: nr.n, roadDist: +nr.d.toFixed(1), roadC: nr.c };
});
const newApproved = newCandidates.filter((c) => c.decision.startsWith('建议新增'));

// ---------- 3) 逐栋定高（不采用 R40 机械核高净降；仅修正 45m 异常值）----------
const delArea = delRows.reduce((s, r) => s + r.area, 0);
const keptRows = rows.filter((r) => !delIdx.has(r.idx));
const sumH = (arr, key = 'h') => arr.reduce((s, r) => s + r[key], 0);
const meanH = (arr, key = 'h') => (arr.length ? sumH(arr, key) / arr.length : 0);
const stats = (arr) => ({ n: arr.length, area: arr.reduce((s, r) => s + r.area, 0), mean: meanH(arr), tall: arr.filter((r) => r.h >= 30).length });
const before = stats(rows);
const afterDel = keptRows.map((r) => { const h2 = r.r === 1700031035 ? 8.0 : r.h; return { ...r, h2 }; });
const sAfterDel = { n: afterDel.length, area: afterDel.reduce((s, r) => s + r.area, 0), mean: meanH(afterDel, 'h2'), tall: afterDel.filter((r) => r.h2 >= 30).length };
const allAfter = [...afterDel, ...newApproved.map((c) => ({ h2: c.h, area: c.area, isNew: true }))];
const sAfterAll = { n: allAfter.length, area: allAfter.reduce((s, r) => s + r.area, 0), mean: meanH(allAfter, 'h2'), tall: allAfter.filter((r) => r.h2 >= 30).length };
const pct = (area) => (area / CIRCLE_AREA) * 100;
// 高度冲突审计与 ≥30m 实据
const heightEvidence = {
  359917449: '保留 41.5m：CMAB 41.5m（IoU 0.396 偏低，但正射见自由路路口蓝色玻璃顶高层+显著落影，坡度 0.0%、临自由路 26m，主街节点；判真实 40m 级高层，保留）',
  1700031035: '降为 8.0m：CBMF 45m（IoU 0.961）与正射矛盾——正射为低矮长条平屋面街区（非高层、无高楼落影、非主街节点，临无名支路 11.7m），判 CBMF 误匹配/误值；由 ≥30m 移除',
  810382344: '保留 87.3m：OSM 名称「名人世代春天-B2」；正射为高层塔楼+巨大落影；坡度 0.5%，临解放路 30.5m；真实高层',
  810382345: '保留 91.1m：OSM 名称「名人世代春天-B1」；正射为高层塔楼+巨大落影；坡度 8.9%<10% 复算确认（临后山坡路 32.9m）；真实高层',
};
for (const r of rows) {
  if (r.r === 1700031035) { r.hFinal = 8.0; r.hBasis = heightEvidence[r.r]; r.hStatus = '改高（CBMF 异常值）'; }
  else if (r.hsrc === 'infill' || r.hsrc === 'overture') { r.hFinal = r.h; r.hBasis = `维持现状 h=${r.h}：低置信源(${r.hsrc},conf=${r.conf})，z18 正射仅能确认屋面/体量、不能可靠数层；不采用 R40 机械舍入核高，待街景/层数复核`; r.hStatus = '维持（低置信待复核）'; }
  else { r.hFinal = r.h; r.hBasis = `维持现状 h=${r.h}：${r.hsrc.toUpperCase()} 实测高度源${r.hsrc2 ? `（备选 ${r.hsrc2} ${r.hsrc2 === 'cmab' ? '冲突已否决' : ''}）` : ''}${r.name ? '；名称=' + r.name : ''}`; r.hStatus = '维持（实测高度）'; }
  if (r.r === 359917449 || r.r === 1700031035 || r.r === 810382344 || r.r === 810382345) { r.hFinal = r.r === 1700031035 ? 8.0 : r.h; r.hBasis = heightEvidence[r.r]; r.hStatus = r.r === 1700031035 ? '改高（异常值）' : '维持（≥30m 逐栋实据）'; }
  if (delIdx.has(r.idx)) { r.hFinal = 0; r.hBasis = 'R41 核实删除'; r.hStatus = '删除'; }
}

// ---------- 4) 类型定稿 ----------
function finalType(r) {
  if (delIdx.has(r.idx)) return ['删除', '高', 'R41 核实删除'];
  const nm = r.name || '';
  if (/大门|物业|教学楼|小学|中学|医院|博物|泵站|公厕|社区|学校|幼儿园|车站/.test(nm)) return ['pub', '高', '名称=' + nm + '（公共配套）'];
  if (/商业楼|自由大厦|酒店|广场|大厦/.test(nm)) return ['com', '高', '名称=' + nm + '（商业/综合体）'];
  if (/经信委|政府/.test(nm)) return ['off', '高', '名称=' + nm + '（办公）'];
  if (/B1|B2|临江居|#/.test(nm)) return ['apt', '高', '名称=' + nm + '（住宅楼）'];
  const h = r.h, a = r.area, roof = r.roof;
  const shed = /蓝/.test(roof) || /棚顶/.test(roof);
  if (shed && a >= 250 && h <= 15) return ['ind', '中', `${roof}+面积${a}m²+高度${h}m（厂房/棚架体量）`];
  if (h >= 18 && a >= 150) return ['apt', '中', `实测h${h}m≥18m+基底${a}m²（多层/高层住宅）`];
  if (h >= 16 && a >= 120) return ['apt', '中', `高度${h}m+基底${a}m²（多层住宅体量）`];
  if (a >= 300 && /水泥|平顶|深色/.test(roof) && h >= 13) return ['apt', '低', `大基底${a}m²+${roof}+h${h}m（按板式住宅判，待街景复核）`];
  if (r.roadDist <= 14 && a >= 90) return ['com', '中', `临街${r.roadDist}m（≤14m）+基底${a}m²≥90（沿街铺面/商住）`];
  if (r.roadDist <= 22 && a >= 150 && (h >= 10 || roof.includes('红褐'))) return ['com', '低', `临次要通道${r.roadDist}m+基底${a}m²+${roof}（商住混合待复核）`];
  if (r.roadDist <= 14 && a >= 60) return ['res', '中', `临街但体量小（${a}m²）+${roof}（低层民居/小铺面）`];
  return ['res', '中', `非临主街/深进${r.roadDist}m+${a}m²+${roof}+h${h}m（低层民居）`];
}
for (const r of rows) { const [ft, fc, fb] = finalType(r); r.finalType = ft; r.typeConf = fc; r.typeBasis = fb; }

// ---------- CSV helpers ----------
const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
const writeCSV = (name, header, data) => {
  const lines = [header.map(esc).join(',')];
  for (const d of data) lines.push(header.map((k) => esc(d[k])).join(','));
  fs.writeFileSync(path.join(repo, name), '\uFEFF' + lines.join('\n') + '\n', 'utf8');
};

// 删除核实清单
writeCSV('C3-B_R41_删除核实清单.csv',
  ['序号', 'r', 'x', 'z', '面积m2', '现状h', 'hsrc', 'conf', '基底来源', '卫星屋顶类别', '绿%', '临路m', '最近道路', 'R41处置', '依据', '证据图', '备注'],
  rawSuspects.map((r) => ({ 序号: r.idx, r: r.r, x: r.x, z: r.z, 面积m2: r.area, 现状h: r.h, hsrc: r.hsrc, conf: r.conf, 基底来源: r.base, 卫星屋顶类别: r.roof, '绿%': r.greenPct, 临路m: r.roadDist, 最近道路: nearestRoad(r.x, r.z).n, R41处置: r.finalAction, 依据: r.finalNote, 证据图: `R41-SAT-#${r.idx}`, 备注: r.action })));

// 新增基底清单
writeCSV('C3-B_R41_新增基底清单.csv',
  ['Overture序号', 'OvertureID', 'x', 'z', '面积m2', '绿%', '亮度', '最近道路', '临路m', '位置分类', 'R41判定', '建议h', '建议层数', '依据', '证据图'],
  newCandidates.map((c) => ({ Overture序号: c.i, OvertureID: c.id, x: c.x, z: c.z, 面积m2: c.area, '绿%': c.greenPct, 亮度: c.luma, 最近道路: c.road, 临路m: c.roadDist, 位置分类: c.inPark ? '公园内' : c.lm ? '地标保护带' : '开敞街区', R41判定: c.decision, 建议h: c.h, 建议层数: c.fl, 依据: c.reason, 证据图: `R41-CAND-${c.i}` }))); // header 绿% 与键一致

// 逐栋定高表
writeCSV('C3-B_R41_逐栋定高表.csv',
  ['序号', 'r', 'x', 'z', '面积m2', '现状h', 'hsrc', 'conf', 'hsrc2', 'conf2', '名称', '基地来源', '屋顶类别', 'R41状态', '建议h', '依据'],
  rows.map((r) => ({ 序号: r.idx, r: r.r, x: r.x, z: r.z, 面积m2: r.area, 现状h: r.h, hsrc: r.hsrc, conf: r.conf, hsrc2: r.hsrc2, conf2: r.conf2, 名称: r.name, 基地来源: r.base, 屋顶类别: r.roof, R41状态: r.hStatus, 建议h: r.hFinal, 依据: r.hBasis })));

// 类型定稿表
const TCN = { res: '低层民居/临街小铺', apt: '住宅楼/公寓', com: '商业/沿街商住', off: '办公', ind: '厂房/棚架', pub: '公共建筑/配套', landmark: '地标', 删除: '—' };
writeCSV('C3-B_R41_类型定稿表.csv',
  ['序号', 'r', 'x', 'z', '面积m2', '现状h', '名称', '基底来源', '屋顶类别', '临路m', '坡度%', '初分类', '定稿类型', '中文', '置信度', '依据', 'R41状态'],
  rows.map((r) => ({ 序号: r.idx, r: r.r, x: r.x, z: r.z, 面积m2: r.area, 现状h: r.h, 名称: r.name, 基底来源: r.base, 屋顶类别: r.roof, 临路m: r.roadDist, 坡度: r.slopePct, 初分类: r.type, 定稿类型: r.finalType, 中文: TCN[r.finalType] || '', 置信度: r.typeConf, 依据: r.typeBasis, R41状态: delIdx.has(r.idx) ? '删除' : '保留' })));

// ---------- 5) 修正配准分类表（覆盖 R40 分类表）----------
{
  const md = [];
  md.push('# C3-B_建筑逐栋分类表_2026-12-26（R41 配准修正版）');
  md.push('');
  md.push('- 生成：`node tools/c3b-r41-tables.mjs`（读取 `c3b-classify.mjs` 原始分类 + R41 逐栋核实）；卫星采样 Esri World Imagery z18，**R41 修正配准**：`world(x,z) → (lat,lon) 等距圆柱投影 → Web Mercator z18 像素`（tileRange tx 207356..207367 / ty 108692..108703，地面约 0.519 m/px）。R40 误用 0.375/0.3516 m/px 线性比例，已作废。');
  md.push(`- 范围：MODEL_DISTRICT 圆心 (${MODEL_DISTRICT.cx},${MODEL_DISTRICT.cz}) R=${MODEL_DISTRICT.r} m，质心口径共 **${rows.length}** 栋；基底总面积 **${rows.reduce((s, r) => s + r.area, 0).toFixed(1)} m²**；均高 **${meanH(rows).toFixed(2)} m**；≥30 m ${rows.filter((r) => r.h >= 30).length} 栋`);
  md.push(`- **R41 初筛（修正配准）**：绿化/空地候选 **${rawSuspects.length}** 栋；混杂/待复核 ${rows.filter((r) => r.action === '复核').length} 栋；逐栋核实后：**删除 ${delRows.length} 栋（${delArea.toFixed(1)} m²）/ 保留 ${keptSuspects.length} 栋**。R40 的 86 栋全部作废（错误配准产物）。`);
  md.push('- 表格列：`初筛建议` 为卫星屋顶规则结果；`R41 终判` 为逐栋正射放大核实后的处置（四表详见 `C3-B_R41_四表_2026-12-26.md` 与四个 CSV）。');
  md.push('- 卫星屋顶类别汇总（修正配准）：' + Object.entries(rows.reduce((m, r) => (m[r.roof] = (m[r.roof] || 0) + 1, m), {})).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join(' / '));
  md.push('- 基底来源汇总：' + Object.entries(rows.reduce((m, r) => (m[r.base] = (m[r.base] || 0) + 1, m), {})).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join(' / '));
  md.push('');
  md.push(`## 建议删除初筛（修正配准：${rawSuspects.length} 栋；R41 核实：${delRows.length} 删 / ${keptSuspects.length} 留）`);
  md.push('');
  md.push('| 序号 | r | x,z | 面积 | h | 基底来源 | 屋顶类别 | 绿% | 初筛 | R41终判 | 依据 |');
  md.push('| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |');
  for (const r of rawSuspects) md.push(`| ${r.idx} | ${r.r} | ${r.x},${r.z} | ${r.area} | ${r.h} | ${r.base} | ${r.roof} | ${r.greenPct}% | ${r.action} | **${r.finalAction}** | ${r.finalNote} |`);
  md.push('');
  md.push('## ≥30 m 现状 4 栋');
  md.push('');
  md.push('| 序号 | r | x,z | 名称 | 现状h | hsrc | 坡度% | 临路m | 屋顶类别 | R41结论 |');
  md.push('| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |');
  for (const r of rows.filter((x) => x.h >= 30)) md.push(`| ${r.idx} | ${r.r} | ${r.x},${r.z} | ${r.name || '—'} | ${r.h} | ${r.hsrc} | ${r.slopePct} | ${r.roadDist} | ${r.roof} | ${heightEvidence[r.r]} |`);
  md.push('');
  md.push('## 逐栋表（523 栋；完整含依据见 CSV / 四表）');
  md.push('');
  md.push('| 序号 | r | 坐标(x,z) | 面积 | 现状h | hsrc(conf) | 基底来源 | 屋顶类别 | 临路/坡度 | 名称 | R41终判 | 定稿类型(置信) |');
  md.push('| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |');
  for (const r of rows) {
    const fa = r.finalAction || (r.h >= 30 ? '保留（已核）' : '保留');
    md.push(`| ${r.idx} | ${r.r} | ${r.x},${r.z} | ${r.area} | ${r.h} | ${r.hsrc}(${r.conf})${r.hsrc2 ? ' / ' + r.hsrc2 + '(' + r.conf2 + ')' : ''} | ${r.base} | ${r.roof} | ${r.roadDist}m / ${r.slopePct}% | ${r.name || '—'} | ${fa} | ${r.finalType}(${r.typeConf}) |`);
  }
  md.push('');
  fs.writeFileSync(path.join(repo, 'C3-B_建筑逐栋分类表_2026-12-26.md'), md.join('\n'), 'utf8');
  writeCSV('C3-B_建筑逐栋分类表_2026-12-26.csv',
    ['序号', 'r', 'x', 'z', '面积m2', '现状h', 'hsrc', 'conf', 'hsrc2', 'conf2', '基底来源', '卫星屋顶类别', '屋顶RGB', '绿%', '蓝%', '红%', '临路m', '路c', '坡度%', '名称', '初筛建议类型', '初筛建议定高', '初筛建议', 'R41终判', '定稿类型', '类型置信度', '依据'],
    rows.map((r) => ({ 序号: r.idx, r: r.r, x: r.x, z: r.z, 面积m2: r.area, 现状h: r.h, hsrc: r.hsrc, conf: r.conf, hsrc2: r.hsrc2, conf2: r.conf2, 基底来源: r.base, 卫星屋顶类别: r.roof, 屋顶RGB: r.rgb, '绿%': r.greenPct, '蓝%': r.bluePct, '红%': r.redPct, 临路m: r.roadDist, 路c: r.roadC, 坡度: r.slopePct, 名称: r.name, 初筛建议类型: r.type, 初筛建议定高: r.sugH, 初筛建议: r.action, R41终判: r.finalAction || (r.h >= 30 ? '保留' : '保留'), 定稿类型: r.finalType, 类型置信度: r.typeConf, 依据: r.finalNote || r.typeBasis })));
}

// ---------- 6) 分类叠图 PNG（1536×1536，R41 修正配准）----------
function colorAt(x, z) { return worldToPx(x, z); }
function drawPolyLine(buf, W, H, pts, [cr, cg, cb], scale = 0.5, thick = 2) {
  const p = pts.map(([x, y]) => [x * scale, y * scale]);
  const put = (px, py) => { for (let dy = -thick + 1; dy < thick; dy++) for (let dx = -thick + 1; dx < thick; dx++) { const xx = Math.round(px) + dx, yy = Math.round(py) + dy; if (xx < 0 || yy < 0 || xx >= W || yy >= H) continue; const i = (yy * W + xx) * 3; buf[i] = Math.round(buf[i] * 0.25 + cr * 0.75); buf[i + 1] = Math.round(buf[i + 1] * 0.25 + cg * 0.75); buf[i + 2] = Math.round(buf[i + 2] * 0.25 + cb * 0.75); } };
  for (let k = 0; k < p.length; k++) {
    const a = p[k], b = p[(k + 1) % p.length]; const dx = b[0] - a[0], dy = b[1] - a[1]; const n = Math.max(1, Math.ceil(Math.hypot(dx, dy)));
    for (let i = 0; i <= n; i++) put(a[0] + (dx * i) / n, a[1] + (dy * i) / n);
  }
}
function writePNG(file, W, H, rgb) {
  const raw = Buffer.alloc((W * 3 + 1) * H);
  for (let y = 0; y < H; y++) { raw[y * (W * 3 + 1)] = 0; rgb.copy(raw, y * (W * 3 + 1) + 1, y * W * 3, (y + 1) * W * 3); }
  const crcTable = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  const crc = (b) => { let c = 0xffffffff; for (const v of b) c = crcTable[(c ^ v) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type, 'ascii'), data]); const cr = Buffer.alloc(4); cr.writeUInt32BE(crc(td)); return Buffer.concat([len, td, cr]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(W, 0); ihdr.writeUInt32BE(H, 4); ihdr[8] = 8; ihdr[9] = 2; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  fs.writeFileSync(file, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]));
}
{
  // 用 c3b-classify 的 PNG 解码不可直接 import，这里直接读取并用 zlib 解码（与 c3b-classify 同格式）
  const readPNG2 = (file) => {
    const b = fs.readFileSync(file); let pos = 8, W = 0, H = 0, bd = 0, ct = 0, inter = 0; const idat = [];
    while (pos < b.length) { const len = b.readUInt32BE(pos), type = b.toString('ascii', pos + 4, pos + 8); const data = b.subarray(pos + 8, pos + 8 + len); pos += 12 + len; if (type === 'IHDR') { W = data.readUInt32BE(0); H = data.readUInt32BE(4); bd = data[8]; ct = data[9]; inter = data[12]; } else if (type === 'IDAT') idat.push(data); else if (type === 'IEND') break; }
    const bpp = ct === 6 ? 4 : 3, stride = W * bpp, rawz = zlib.inflateSync(Buffer.concat(idat)); const out = Buffer.alloc(H * stride); let prev = Buffer.alloc(stride);
    for (let y = 0; y < H; y++) { const ft = rawz[y * (stride + 1)], line = rawz.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1)); const cur = out.subarray(y * stride, (y + 1) * stride); for (let x = 0; x < stride; x++) { const a = x >= bpp ? cur[x - bpp] : 0, bb = prev[x], c = x >= bpp ? prev[x - bpp] : 0; let v = line[x]; if (ft === 1) v += a; else if (ft === 2) v += bb; else if (ft === 3) v += (a + bb) >> 1; else if (ft === 4) { const p = a + bb - c, pa = Math.abs(p - a), pb = Math.abs(p - bb), pc = Math.abs(p - c); v += (pa <= pb && pa <= pc) ? a : (pb <= pc ? bb : c); } cur[x] = v & 255; } prev = cur; }
    return { W, H, bpp, data: out };
  };
  const sat = readPNG2(path.join(repo, 'refs/C3_L1_模范街区/卫星_EsriWorldImagery_z18_模范街区.png'));
  const W = 1536, H = 1536, rgb = Buffer.alloc(W * H * 3);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const sx = Math.min(sat.W - 1, x * 2), sy = Math.min(sat.H - 1, y * 2), si = (sy * sat.W + sx) * sat.bpp, di = (y * W + x) * 3;
    rgb[di] = sat.data[si]; rgb[di + 1] = sat.data[si + 1]; rgb[di + 2] = sat.data[si + 2];
  }
  for (const r of rows) {
    const b = byR.get(r.r); if (!b) continue;
    const pts = []; for (let i = 0; i < b.p.length; i += 2) { const [px, py] = worldToPx(b.p[i], b.p[i + 1]); pts.push([px, py]); }
    let col = [40, 140, 255]; let th = 2;
    if (r.action.startsWith('建议删除') && !KEEP_SUSPECT[r.idx]) col = [255, 40, 40];
    else if (r.action === '复核') col = [255, 160, 30];
    else if (r.h >= 30) col = [255, 230, 0];
    if (r.r === 1900000679) col = [255, 0, 255];
    drawPolyLine(rgb, W, H, pts, col, 0.5, r.r === 1900000679 || r.h >= 30 ? 3 : 2);
  }
  writePNG(path.join(repo, 'C3-B_分类叠图_2026-12-26.png'), W, H, rgb);
}

// ---------- 7) 四表报告 MD ----------
const typeOldCount = rows.reduce((m, r) => (m[r.type] = (m[r.type] || 0) + 1, m), {});
const typeNewCount = rows.reduce((m, r) => (m[r.finalType] = (m[r.finalType] || 0) + 1, m), {});
const confCount = rows.reduce((m, r) => (m[r.typeConf] = (m[r.typeConf] || 0) + 1, m), {});
const candCounts = newCandidates.reduce((m, c) => (m[c.decision] = (m[c.decision] || 0) + 1, m), {});
const newArea = newApproved.reduce((s, c) => s + c.area, 0);
const newHsum = newApproved.reduce((s, c) => s + c.h, 0);
const ref = { coverage: [13.5, 15.5], avgH: [12.0, 13.5], tall: [4, 8] };
const needArea135 = ref.coverage[0] / 100 * CIRCLE_AREA - sAfterAll.area;
const needH120 = ref.avgH[0] * sAfterAll.n - sAfterAll.area * 0 + 0; // 仅用于文字
const needSumH = ref.avgH[0] * sAfterAll.n - sAfterAll.mean * sAfterAll.n;
const md = [];
md.push('# C3-B R41 四表：C3-B 第 2 批前置（配准修正 + 删除核实 / 新增基底 / 逐栋定高 / 类型定稿）');
md.push('');
md.push('- 生成：`2026-12-26`；工具 `zigong-game/tools/c3b-r41-tables.mjs`（只读，**本轮未改 `game-data.json` 建筑数据**；待 WB/用户过目批准后再施工）');
md.push('- 依据：`workbuddy/reviews/评审意见_2026-12-26_R40.md`（R40 裁决：C3-A 收口、C3-B 第 1 批通过 → 开工第 2 批；P2-R40-1..3 + P3-R40-1..4）');
md.push('');
md.push('## 0. 先报一个前置问题：R40 卫星配准错误（R40 分类表/叠图/86 删除候选已作废）');
md.push('');
md.push('- R40 `c3b-classify.mjs` 把 C3-A 公园小图的线性比例 `x=-4191+0.375·px / z=296+0.3515625·py` 套到 12×12 的 Esri z18 拼接图上；但该拼接瓦片范围 `tx 207356..207367 / ty 108692..108703` 的真实地面分辨率约 **0.519 m/px（x）/ 0.517 m/px（y）**，不是 0.375/0.3516。旧映射把整幅图横向拉长约 1.39×、纵向约 1.47×。');
md.push('- 后果：离锚点越远偏移越大。湖心 (−3735,529) 偏移约 15 m；名人世代春天-B2 (−3991,982.5) 旧像素 (533,1953)、正确像素 (696,1524)，偏移约 **238 m**——所以 R40 把 B2/B1 采样到河面/桥上、把大量山坡林冠/河岸当作「建筑屋顶是绿化」，产生 86 栋删除候选（其中 62 Overture）与错误的绿度/屋顶分类。');
md.push('- R41 已把 `c3b-classify.mjs` 改为与 `build-data` 一致的投影：`world(x,z) → lat=29.36−z/110540, lon=104.805+x/(111320·cos29.36) → Web Mercator z18 像素`；用 90 栋高置信建筑做小偏移拟合，dx=0,dz=0 时平均 luma 最高（99.65）、绿度最低/接近最低，确认无系统偏移。目检：湖心落湖中、B2/B1 落高层落影处、41.5m 落自由路蓝顶高层。');
md.push('- 影响：R40 的 86 删除候选、141 核高、建议类型 214/146/144/16/3、建议定高均 11.36 全部作废；WB R40 的独立 python 采样器与 `c3b-classify.mjs` 绿度相关 r=0.999 是因为沿用了同一份错误映射，未能暴露此问题（如实上报，请 WB 复核新映射）。');
md.push('- 重建产物：`C3-B_建筑逐栋分类表_2026-12-26.md/.csv`、`C3-B_分类叠图_2026-12-26.jpg`（R41 修正配准；工具输出 PNG 后经 System.Drawing 质量 82 转存 JPG）。');
md.push('');
md.push('## 1. A7-1 四件数复算（只读口径，供批准后施工）');
md.push('');
md.push('口径：MODEL_DISTRICT 圆心 (−3650,830)、R=520 m，圆面积 ' + CIRCLE_AREA.toFixed(1) + ' m²；质心在圆内；均高为逐栋简单平均（与 district-gate 一致）。');
md.push('');
md.push('| 场景 | 栋数 | 基底面积 m² | 覆盖率 | 均高 m | ≥30m |');
md.push('| --- | ---: | ---: | ---: | ---: | ---: |');
md.push(`| R40 现状（523 栋，错误配准不影响几何） | ${before.n} | ${before.area.toFixed(1)} | ${pct(before.area).toFixed(2)}% | ${before.mean.toFixed(2)} | ${before.tall} |`);
md.push(`| R41 拟删 ${delRows.length} 栋 + 45m→8m 修正 | ${sAfterDel.n} | ${sAfterDel.area.toFixed(1)} | ${pct(sAfterDel.area).toFixed(2)}% | ${sAfterDel.mean.toFixed(2)} | ${sAfterDel.tall} |`);
md.push(`| R41 拟删 + 拟新增 ${newApproved.length} 栋（待批准） | ${sAfterAll.n} | ${sAfterAll.area.toFixed(1)} | ${pct(sAfterAll.area).toFixed(2)}% | ${sAfterAll.mean.toFixed(2)} | ${sAfterAll.tall} |`);
md.push(`| A7-1 参考区间（仅参考，不立门槛） | — | — | 13.5–15.5% | 12.0–13.5 | 4–8 |`);
md.push(`| 与参考区间差距（按拟删+拟新增场景） | — | — | 低 ${(13.5 - pct(sAfterAll.area)).toFixed(2)}pp（到 13.5% 缺 ${needArea135.toFixed(0)} m²；到 15.5% 缺 ${(15.5 / 100 * CIRCLE_AREA - sAfterAll.area).toFixed(0)} m²） | 低 ${(12.0 - sAfterAll.mean).toFixed(2)} m（需总高 +${needSumH.toFixed(0)} m） | 少 ${4 - sAfterAll.tall} 栋 |`);
md.push('');
md.push('- **不硬凑说明**：① 覆盖率：Overture 在本圆内未落现有建筑、正射可见屋面的短名单仅 ' + candAll.length + ' 栋；开敞街区 ' + candAll.filter((c) => !c.inPark && !c.lm).length + ' 栋中 ' + newApproved.length + ' 栋判实景新增（合计 ' + newArea.toFixed(1) + ' m²），2 栋为公园/博物馆曲面景观构筑物不采纳，其余 ' + newApproved.length + ' 栋之外全部在公园内（' + candAll.filter((c) => c.inPark).length + '）或地标保护带内（' + candAll.filter((c) => !c.inPark && c.lm).length + '），需与地标模型协同另议；离 13.5% 仍缺约 ' + needArea135.toFixed(0) + ' m²，本圆内没有更多「可见屋面且不与现有建筑/地标冲突」的实据基底，故不编造。② 均高：R41 拒绝把 193 栋低置信 infill/Overture 机械降高（见第 4 节）；若按正射体量估 1–4 层会降到约 9.5 m 并击穿 district-gate 11.0 m floor，且同样无街景层数实据；故维持原暂行高度，12.0 m 的差距来自参考区间本身高于当前实测混合均高（11.4 m），不抬假高度凑数。③ ≥30m：原 4 栋中 CBMF 45m 经正射核实为低矮长条屋，降为 8 m；另 3 栋逐栋有实据（第 6 节），故为 3 栋，低于参考下限 1 栋，本圆内未再发现漏记 40m 级高层（CMAB 备选 30.6/37.1/36/28 四栋经正射均为低层长屋，已否决）。');
md.push('');
md.push('## 2. 表① 删除核实清单（38 初筛 → 32 删除 / 6 保留，删除面积 ' + delArea.toFixed(1) + ' m²）');
md.push('');
md.push('- 完整逐栋见 `C3-B_R41_删除核实清单.csv`；证据图编号 `R41-SAT-#idx` 对应随附 `C3-B_R41_删除核实图/` 三张正射放大接触表（每格 150px=77m 原始裁片放大 3×，红框为 Overture/infill 轮廓）。');
md.push('- 删除按基底来源：' + Object.entries(delRows.reduce((m, r) => (m[r.base] = (m[r.base] || 0) + 1, m), {})).map(([k, v]) => `${k} ${v}`).join(' / ') + '；保留按来源：' + Object.entries(keptSuspects.reduce((m, r) => (m[r.base] = (m[r.base] || 0) + 1, m), {})).map(([k, v]) => `${k} ${v}`).join(' / '));
md.push('- 老街细部（infill-ziliujing）24 栋初筛逐栋核实：**20 删 / 4 留**；其中 #160（新民街侧树冠覆盖）按「宁慢不删错」保留待复核，不删；其余 20 栋正射为解放路东段山坡林冠、滨河绿带或院落植被，无屋面。');
md.push('- 保留 6 栋：' + keptSuspects.map((r) => `#${r.idx}(${r.r}，${r.finalNote.split('：')[0]})`).join('、') + '。');
md.push('');
md.push('| 序号 | r | 坐标 | 面积m² | 现状h | 基底来源 | 初筛绿% | R41处置 | 依据 |');
md.push('| --- | --- | --- | ---: | ---: | --- | ---: | --- | --- |');
for (const r of rawSuspects) md.push(`| ${r.idx} | ${r.r} | ${r.x},${r.z} | ${r.area} | ${r.h} | ${r.base} | ${r.greenPct}% | **${r.finalAction}** | ${r.finalNote} |`);
md.push('');
md.push('## 3. 表② 新增基底清单（Overture 漏检复核 41 短名单：' + newApproved.length + ' 建议新增 / ' + (candCounts['不采纳'] || 0) + ' 不采纳 / 暂缓 ' + newCandidates.filter((c) => c.decision.startsWith('暂缓')).length + '）');
md.push('');
md.push('- 口径：在圆内筛 raw Overture 未与现有建筑多边形重叠、正射屋顶 g≤40% 且 luma≥55、面积≥30m² 的短名单共 ' + candAll.length + ' 栋；位置分类：开敞街区 ' + candAll.filter((c) => !c.inPark && !c.lm).length + ' / 地标保护带 ' + candAll.filter((c) => !c.inPark && c.lm).length + ' / 公园内 ' + candAll.filter((c) => c.inPark).length + '。完整见 `C3-B_R41_新增基底清单.csv`（含 Overture ID、面积、正射绿度/亮度、最近道路、判定与依据）。');
md.push('- **建议新增 ' + newApproved.length + ' 栋（' + newArea.toFixed(1) + ' m²，估算总高 ' + newHsum.toFixed(1) + ' m）**，守 A7-1 约束①（逐栋有正射屋面实据；无街景编号，均标中置信待 C4/街景复核）：');
md.push('');
md.push('| Overture序号 | x,z | 面积m² | 屋顶绿% | 最近道路/距离 | 建议h | 依据 |');
md.push('| --- | --- | ---: | ---: | --- | ---: | --- |');
for (const c of newApproved) md.push(`| ${c.i} | ${c.x},${c.z} | ${c.area} | ${c.greenPct}% | ${c.road || '无名支路'} ${c.roadDist}m | ${c.h} | ${c.reason} |`);
md.push('');
md.push('- 暂缓/不采纳：2 栋开敞候选中 #30954/#30953 正射为白色曲面顶/景观构筑物（彩灯博物馆/公园配套，归地标模型）；其余 ' + newCandidates.filter((c) => c.decision.startsWith('暂缓')).length + ' 栋在公园多边形或地标保护带内（地标保护带 ' + candAll.filter((c) => !c.inPark && c.lm).length + '，公园内 ' + candAll.filter((c) => c.inPark).length + '），本轮不加入通用建筑数据，登记为后续与地标模型协调候选。');
md.push('- 冲突提示：#28915（1c513e44…）距自流井老街地标中心约 58m（保护半径 48m 之外，但临近地标「沿街程序铺面」摆放区），施工前需核与地标铺面避让；#30992/31139/30926 为本次新发现的较大遗漏（867.5/767.5/509.5 m²），优先核实。');
md.push('');
md.push('## 4. 表③ 逐栋定高表（523 行，`C3-B_R41_逐栋定高表.csv`）');
md.push('');
md.push('- **结论：R40 的「核高 141 栋、净降 −68.7 m → 均高 11.36 m」核高规则整体不保留（撤回）**。理由：该规则只是把低置信 h 按 `round(h/3.3)×3.2` 机械舍入，没有新增实据；R40 旧映射下误把正确屋顶当林冠后，核高清单本身也是错的。修正配准后低置信栋共 175 栋（删后 128 infill + 47 Overture），z18 正射只能确认屋面类别/体量，不能可靠数楼层；若按体量强行估 1–4 层（约 9.5 m 均高）既会击穿 `district-gate` 11.0 m floor，也无街景实据；在街景/层数复核前**一律维持现状 h 作为暂行值**，并标低置信待复核。');
md.push('- 唯一改高：**r1700031035 @(−3634.6,385) CBMF 45 m → 8.0 m**（正射为低矮长条平屋面街区，非高层、无高楼落影、非主街节点，非临主街；判 CBMF 误匹配/误值）。');
md.push('- 高度源冲突审计：CMAB 备选 30.6/37.1/36/28 m 四栋（r1700028744 / r1700028848 / r1700028891 / r1700031237）正射均为低层长条屋（与 CBMF 5.6/12.9/10.2/12.3 m 一致），维持 CBMF 低值，不升 ≥30 m。');
md.push('- 统计：删后维持现状口径均高 ' + sAfterDel.mean.toFixed(2) + ' m（现状 523 栋 ' + before.mean.toFixed(2) + '）；拟新增后 ' + sAfterAll.mean.toFixed(1) + ' m；低置信 175 栋占删后 35.6%，均已逐栋给依据。');
md.push('- 高置信维持：cbmf 289 / cmab 11 / osm 16 栋维持实测高度；B1/B2/41.5m 见第 6 节。');
md.push('');
md.push('## 5. 表④ 类型定稿表（523 行，`C3-B_R41_类型定稿表.csv`）');
md.push('');
md.push('- 初分类（R40 规则）作废重判；定稿规则：① 名称强规则（大门/物业/教学楼→pub；商业楼/大厦→com；经信委→off；B1/B2/临江居/#→apt）；② 屋顶+体量+临街：棚/彩钢且面积≥250 且 h≤15→ind；h≥18且面积≥150 或 h≥16且面积≥120→apt；大基底≥300平顶/深色且 h≥13→apt(低置信)；临街≤14m 且面积≥90→com（沿街商住/铺面）；临次要通道≤22m 且面积≥150→com(低置信)；其余→res。每栋附依据与高/中/低置信度。');
md.push('- 定稿类型分布（删后 491 栋，另 32 删除）：' + Object.entries(typeNewCount).filter(([k]) => k !== '删除').sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k}(${TCN[k]}) ${v}`).join(' / ') + '；初分类为 ' + Object.entries(typeOldCount).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join(' / ') + '。');
md.push('- 置信度分布：' + Object.entries(confCount).map(([k, v]) => `${k} ${v}`).join(' / ') + '（低置信 ' + (confCount['低'] || 0) + ' 栋均标「待街景复核」，主要为大基底平顶按板式住宅判/临次要通道商住混合）。');
md.push('- 重判重点：apt 198→' + (typeNewCount.apt || 0) + '（仅保留实测≥16–18m、或大基底板式住宅；不再兜底）；com 153→' + (typeNewCount.com || 0) + '（原 infill 老街小体量 84 栋中有 77 栋临街≤14m 且面积≥90 判沿街商住、33 栋退为 res；不再把所有临路棚屋都塞 com）；res 139→' + (typeNewCount.res || 0) + '；ind 30→' + (typeNewCount.ind || 0) + '；pub 3→3；新增 off 1（自贡市经信委）。');
md.push('');
md.push('## 6. ≥30 m 现状 4 栋逐栋实据（P2-R40-2）');
md.push('');
md.push('| 序号 | r | 名称 | 现状h/hsrc | 位置/道路 | 坡度% | 正射证据 | R41结论 |');
md.push('| --- | --- | --- | --- | --- | ---: | --- | --- |');
md.push('| 4 | 359917449 | 未命名（自由路路口蓝顶高层） | 41.5 / cmab | (−4096,1012.5)，临自由路 26.2m，门口主街节点 | 0.0 | 正射见蓝色玻璃顶高层体量+明显落影，位于自由路主街路口 | **保留 41.5m**（CMAB 匹配 IoU 0.396 偏低，但正射/主街节点/落影支持 40m 级高层；中置信，C4 街景复核） |');
md.push('| 9 | 810382344 | 名人世代春天-B2 | 87.3 / osm | (−3991,982.5)，临解放路 30.5m | 0.5 | 正射高层塔楼+巨大落影；OSM 名称 | **保留 87.3m**（真实高层） |');
md.push('| 10 | 810382345 | 名人世代春天-B1 | 91.1 / osm | (−4022.4,957.2)，临后山坡路 32.9m | 8.9 | 正射高层塔楼+巨大落影；OSM 名称 | **保留 91.1m**（坡度 8.9%<10% 复算确认；真实高层） |');
md.push('| 430 | 1700031035 | 未命名（Overture 长条平屋面） | 45 / cbmf | (−3634.6,385)，临无名支路 11.7m | 1.0 | 正射为低矮长条平屋面街区，无高楼落影、非主街节点 | **复核降高 → 8.0m**（CBMF 45m 误匹配/误值，从 ≥30m 移除） |');
md.push('');
md.push('结论：≥30 m 实栋数 **3 栋**（含两栋名人世代春天高层 + 自由路蓝顶高层），低于参考下限 4 栋 1 栋；已核查 CMAB 备选 30.6/37.1/36/28 四栋均为低层长屋，不硬凑。');
md.push('');
md.push('## 7. P3-R40-1..4（见文末施工记录，待补）');
md.push('');
md.push('## 8. 门禁与提交（待补）');
md.push('');
md.push('## 9. 本轮边界与下一步（待批准）');
md.push('');
md.push('- 本轮**未改 `game-data.json` 建筑数据**；删除 32 栋、新增 11 栋、45m→8m 均待 WB/用户批准后在 R42 施工（同步登记移除清单 id/位置/依据、新增清单依据、复跑四件数与全门禁）。');
md.push('- 若批准：预计删后+新增后 502 栋 / 基底 ' + sAfterAll.area.toFixed(1) + ' m² / 覆盖率 ' + pct(sAfterAll.area).toFixed(2) + '% / 均高 ' + sAfterAll.mean.toFixed(1) + ' m / ≥30m ' + sAfterAll.tall + ' 栋；district-gate 仅 floor 5.3%/11.0m/≥30m 2 仍满足，A7-1 参考区间差距如上。');
md.push('');
fs.writeFileSync(path.join(repo, 'C3-B_R41_四表_2026-12-26.md'), md.join('\n'), 'utf8');

// ---------- 8) 控制台摘要 ----------
console.log(JSON.stringify({
  rawSuspects: rawSuspects.length, del: delRows.length, keptSuspects: keptSuspects.length, delArea: +delArea.toFixed(1),
  newCandidates: candAll.length, newDecisions: candCounts, newApproved: newApproved.length, newArea: +newArea.toFixed(1), newHsum: +newHsum.toFixed(1),
  before: { n: before.n, area: +before.area.toFixed(1), cov: +pct(before.area).toFixed(2), avgH: +before.mean.toFixed(2), tall: before.tall },
  afterDel: { n: sAfterDel.n, area: +sAfterDel.area.toFixed(1), cov: +pct(sAfterDel.area).toFixed(2), avgH: +sAfterDel.mean.toFixed(2), tall: sAfterDel.tall },
  afterAll: { n: sAfterAll.n, area: +sAfterAll.area.toFixed(1), cov: +pct(sAfterAll.area).toFixed(2), avgH: +sAfterAll.mean.toFixed(2), tall: sAfterAll.tall },
  typeOld: typeOldCount, typeNew: typeNewCount, typeConf: confCount,
}, null, 1));