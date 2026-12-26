// V3.8.2 S2：地表层与地形 / 模型与地面的高程一致性体检
//
// 背景：用户反馈问题 2「贴图和实际建模在有坡度的地方不在一个高度」。S1（深度分层）只解决深度冲突，
//       真正的穿插来自「各层各自采样地形、网格与地形三角网不一致」。本工具把这件事量化：
//
// A. 地表层共形度：对每个贴地层（userData.zgLayer 1..6）逐三角形取 7 个采样点（3 顶点 + 3 边中点 + 重心），
//    比较「三角形平面高度」与「terrSample 地形高度」的差值 gap：
//      - 穿插面积：三角形内出现 gap < 0（层被地形吞掉）的三角形面积占比；
//      - 起伏幅度：单个三角形内 gap 的极差（max-min）——共形层应≈0（只差一个常数抬升）。
// B. 模型落地：地标组（landmarkGroups）底面与地形的高差；行道树 / 路灯实例底面与地形的高差。
//
// 用法：node tools/check-ground.mjs [--out tools/ground-result.json] [--gate]
//   --gate  穿插面积（铺装层）> 0.5%、地标/树最大高差 > 1.5 m、非 hump 桥主跨被埋（spanMinCl < 0）、
//           跨山脊疑似误标未登记 tools/bridge-whitelist.json 时退出 1
import puppeteer from 'puppeteer-core';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const argv = process.argv.slice(2);
const arg = (k, d) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; };
const OUT = path.resolve(root, arg('--out', 'tools/ground-result.json'));
const GATE = argv.includes('--gate');
// 方案 B2：--gate 无显式 --out 时只读，避免门禁把入库 JSON 的 date/结果冲掉（与 district-gate 一致）
const WRITE = !(GATE && !argv.includes('--out'));
// V4.0 P0-1③ 桥面净空白名单：仅『跨山脊疑似误标』(needLift>5 m) 可登记；按 (x,z) ±5 m 匹配
const WL_PATH = path.resolve(root, 'tools/bridge-whitelist.json');
let bridgeWL = [];
try { bridgeWL = (JSON.parse(fs.readFileSync(WL_PATH, 'utf8')).allow) || []; }
catch (e) { bridgeWL = []; console.log('WARN: 未读到 tools/bridge-whitelist.json：' + e.message); }
const WL_TOL = 5;
const LAYER_NAME = { 1: 'pave 铺装', 2: 'green 绿地/林地/公园', 3: 'walk 人行道', 4: 'road 道路', 5: 'rail 铁轨', 6: 'water 水域' };

const browser = await puppeteer.launch({
  executablePath: process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  headless: 'new',
  args: ['--enable-gpu', '--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader',
    '--window-size=1280,720', '--allow-file-access-from-files'],
});
const page = await browser.newPage();
await page.setViewport({ width: 1280, height: 720 });
const url = pathToFileURL(path.join(root, 'dist/index.html')).href;
await page.goto(`${url}?autostart=1&clean=1&time=1&nolock=1&freeze=1`, { waitUntil: 'load', timeout: 60000 });
await page.waitForFunction('window.__zgBooted === true', { timeout: 120000 });
await new Promise((r) => setTimeout(r, 1500));

const res = await page.evaluate(() => {
  const terr = window.__zgCtl.terr, drape = window.__zgCtl.drape;
  const out = { layers: [], models: {} };
  // ---------- A. 地表层共形度 ----------
  const meshes = [];
  const scene = window.__zgSceneRef;
  if (!scene) return { error: 'no scene handle' };
  scene.traverse((o) => { if (o.isMesh && o.userData && o.userData.zgLayer) meshes.push(o); });
  for (const m of meshes) {
    const g = m.geometry, pa = g.attributes.position.array, idx = g.index ? g.index.array : null;
    const nTri = idx ? idx.length / 3 : pa.length / 9;
    // 绿地层用 drapeCut（桥下让位 2.5 m 属设计），其余层用纯地形
    const ref = m.userData.zgLayer === 2 ? (x, z) => drape(x, z, 0) : (x, z) => terr(x, z);
    let area = 0, penArea = 0, penTris = 0, deepArea = 0, deepTris = 0, rangeSum = 0, rangeMax = 0, gapMin = 1e9, gapMax = -1e9, sampled = 0;
    for (let t = 0; t < nTri; t++) {
      const i0 = idx ? idx[t * 3] : t * 3, i1 = idx ? idx[t * 3 + 1] : t * 3 + 1, i2 = idx ? idx[t * 3 + 2] : t * 3 + 2;
      const ax = pa[i0 * 3], ay = pa[i0 * 3 + 1], az = pa[i0 * 3 + 2];
      const bx = pa[i1 * 3], by = pa[i1 * 3 + 1], bz = pa[i1 * 3 + 2];
      const cx = pa[i2 * 3], cy = pa[i2 * 3 + 1], cz = pa[i2 * 3 + 2];
      const ar = Math.abs((bx - ax) * (cz - az) - (bz - az) * (cx - ax)) / 2;
      if (!(ar > 0)) continue;
      // 平面方程：y = ay + gx*(x-ax) + gz*(z-az)
      const det = (bx - ax) * (cz - az) - (bz - az) * (cx - ax);
      if (Math.abs(det) < 1e-9) continue;
      const gx = ((by - ay) * (cz - az) - (bz - az) * (cy - ay)) / det;
      const gz = ((bx - ax) * (cy - ay) - (by - ay) * (cx - ax)) / det;
      let mn = 1e9, mx = -1e9;
      const S = [[1, 0, 0], [0, 1, 0], [0, 0, 1], [0.5, 0.5, 0], [0, 0.5, 0.5], [0.5, 0, 0.5], [1 / 3, 1 / 3, 1 / 3]];
      for (const [wa, wb, wc] of S) {
        const x = ax * wa + bx * wb + cx * wc, z = az * wa + bz * wb + cz * wc;
        const py = ay + gx * (x - ax) + gz * (z - az);
        const gap = py - ref(x, z);
        if (gap < mn) mn = gap; if (gap > mx) mx = gap;
      }
      sampled++;
      area += ar;
      if (mn < -3) { deepTris++; deepArea += ar; continue; }   // 隧道 / 水面 / 桥下让位等非贴地要素，单列不计入穿插
      if (mn < 0) { penTris++; penArea += ar; }
      const rg = mx - mn;
      rangeSum += rg; if (rg > rangeMax) rangeMax = rg;
      if (mn < gapMin) gapMin = mn; if (mx > gapMax) gapMax = mx;
    }
    out.layers.push({
      layer: m.userData.zgLayer, tris: sampled, areaKm2: +(area / 1e6).toFixed(3),
      penTris, penAreaPct: area > 0 ? +(penArea / area * 100).toFixed(3) : 0,
      deepTris, deepAreaPct: area > 0 ? +(deepArea / area * 100).toFixed(3) : 0,
      rangeMean: sampled ? +(rangeSum / Math.max(1, sampled - deepTris)).toFixed(4) : 0, rangeMax: +rangeMax.toFixed(3),
      gapMin: +gapMin.toFixed(3), gapMax: +gapMax.toFixed(3),
    });
  }
  // ---------- B. 模型落地 ----------
  const lm = [];
  scene.traverse((o) => { if (o.isGroup && o.userData && o.userData.zgLandmark) lm.push(o); });
  // ---------- A2. 水域被埋（V3.8.2 S2：地标台地会把湖面埋掉，需量化） ----------
  // 水域分两类：水域多边形（湖/塘，userData.zgWater='poly'）与河道 ribbon（固定水位、非贴地要素，='river'）。
  // 只有多边形计入「湖面被埋」；河道按设计保持固定水位，单列仅供参考。
  {
    const W = { poly: { area: 0, buried: 0 }, river: { area: 0, buried: 0 } };
    const per = {};
    for (const g of lm) per[g.userData.zgLandmark.id] = { area: 0, buried: 0, r: g.userData.zgLandmark.r || 60, x: g.position.x, z: g.position.z };
    scene.traverse((o) => {
      if (!(o.isMesh && o.userData && o.userData.zgLayer === 6)) return;
      const kind = o.userData.zgWater === 'river' ? 'river' : 'poly';
      const pa = o.geometry.attributes.position.array, idx = o.geometry.index ? o.geometry.index.array : null;
      const n = idx ? idx.length / 3 : pa.length / 9;
      for (let t = 0; t < n; t++) {
        const i0 = idx ? idx[t * 3] : t * 3, i1 = idx ? idx[t * 3 + 1] : t * 3 + 1, i2 = idx ? idx[t * 3 + 2] : t * 3 + 2;
        const ax = pa[i0 * 3], ay = pa[i0 * 3 + 1], az = pa[i0 * 3 + 2];
        const bx = pa[i1 * 3], by = pa[i1 * 3 + 1], bz = pa[i1 * 3 + 2];
        const cx = pa[i2 * 3], cy = pa[i2 * 3 + 1], cz = pa[i2 * 3 + 2];
        const ar = Math.abs((bx - ax) * (cz - az) - (bz - az) * (cx - ax)) / 2;
        if (!(ar > 0)) continue;
        const x = (ax + bx + cx) / 3, z = (az + bz + cz) / 3, y = (ay + by + cy) / 3;
        const buried = terr(x, z) - y > 0.3;
        W[kind].area += ar; if (buried) W[kind].buried += ar;
        if (kind !== 'poly') continue;
        for (const id of Object.keys(per)) {
          const p = per[id];
          if (Math.hypot(x - p.x, z - p.z) <= p.r + 60) { p.area += ar; if (buried) p.buried += ar; }
        }
      }
    });
    const f = (o) => ({ areaM2: Math.round(o.area), buriedPct: o.area ? +(o.buried / o.area * 100).toFixed(1) : 0 });
    out.water = {
      total: f(W.poly), river: f(W.river),
      perLandmark: Object.fromEntries(Object.entries(per).filter(([, v]) => v.area > 0).map(([k, v]) => [k, f(v)])),
    };
  }
  let lmWorst = 0, lmWorstId = '', lmWorstAll = 0, lmWorstAllId = '';
  const lmRows = [];
  for (const g of lm) {
    const p = g.position, r = g.userData.zgLandmark.r || 60;
    const pl = g.userData.zgLandmark.plinth || null;   // V4.0 A3：台基（堡坎）承担高差的地标
    const manual = !!g.userData.zgLandmark.manual;      // V4.0 A3：台基超上限被生成时拒绝 → 需人工处理
    const bboxOutlier = !!g.userData.zgLandmark.bboxOutlier;   // group 包围盒异常（疑似世界坐标构件）
    const fullRange = g.userData.zgLandmark.fullRange || null; // 线性地标：模型全范围 vs 地形（悬空/被埋量化）
    const selfBase = g.userData.zgLandmark.selfBase || null; // C2：逐栋台基/吊脚自落位（zilaostreet）
    let worst = 0, mn = 1e9, mx = -1e9, indAudit = null;
    for (let k = 0; k < 16; k++) {
      const a = (k / 16) * Math.PI * 2;
      for (const rr of [0.4, 0.7, 1.0]) {
        const x = p.x + Math.cos(a) * r * rr, z = p.z + Math.sin(a) * r * rr, t = terr(x, z);
        if (t < mn) mn = t; if (t > mx) mx = t;
      }
      if (!selfBase) {
        const d = Math.abs(p.y - terr(p.x + Math.cos(a) * r * 0.6, p.z + Math.sin(a) * r * 0.6));
        if (d > worst) worst = d;
      }
    }
    if (selfBase) {
      // C2 R36（P2-R35-1）：独立审计——不信 selfBase 的自报数字，直接拿运行时 terrainHi 对每栋
      // 轮廓按 0.4 m 网格重新采样（与 WB 复算同分辨率），真实统计「地形穿刺楼面」与「基脚悬空」。
      // 口径说明（P3-R36-1）：「穿刺 0」是 0.4 m 网格口径；builder 楼面余量已调至 +0.05 m，WB 0.1 m 超密抽检 ≤0.03 m。
      const houses = g.userData.zgOldStreetHouses || [];
      const HOUSES = houses.length;
      let indPenMax = 0, indFloatMax = 0, indGapMax = 0, indPenBad = 0, indFloatBad = 0, indBad = 0, indSamples = 0;
      let indSx = 0, indSz = 0, indNx = 0, indNz = 0;
      for (const h of houses) {
        const hw = h.hw || 7.6, hd = h.hd || 10.4;
        const nx = Math.ceil(hw / 0.4) + 1, nz = Math.ceil(hd / 0.4) + 1;
        indNx = nx; indNz = nz; indSx = hw / (nx - 1); indSz = hd / (nz - 1);
        const cs = Math.cos(h.ry), sn = Math.sin(h.ry);
        const hcx = p.x + h.x, hcz = p.z + h.z, floorY = p.y + h.y, botY = p.y + h.yb;
        let hPen = 0, hFlt = 0;
        for (let iz = 0; iz < nz; iz++) for (let ix = 0; ix < nx; ix++) {
          const lx = -hw / 2 + hw * ix / (nx - 1), lz = -hd / 2 + hd * iz / (nz - 1);
          const tv = terr(hcx + lx * cs + lz * sn, hcz - lx * sn + lz * cs);
          indSamples++;
          if (tv - floorY > hPen) hPen = tv - floorY;
          if (botY - tv > hFlt) hFlt = botY - tv;
        }
        if (hPen < 0) hPen = 0; if (hFlt < 0) hFlt = 0;
        const gap = Math.max(hPen, hFlt);
        if (hPen > 0.02) indPenBad++;
        if (hFlt > 0.05) indFloatBad++;
        if (gap > 0.02) indBad++;
        if (hPen > indPenMax) indPenMax = hPen;
        if (hFlt > indFloatMax) indFloatMax = hFlt;
        if (gap > indGapMax) indGapMax = gap;
      }
      indAudit = {
        houses: HOUSES, sampleGrid: [indNx, indNz], sampleStepM: [+indSx.toFixed(3), +indSz.toFixed(3)], samples: indSamples,
        maxPenetrationM: +indPenMax.toFixed(3), maxFloatM: +indFloatMax.toFixed(3), worstGapM: +indGapMax.toFixed(3),
        housesPenetrated: indPenBad, housesFloating: indFloatBad, housesGapOver0_02m: indBad,
        coveredPct: HOUSES ? +(100 * (HOUSES - indBad) / HOUSES).toFixed(1) : 100,
        source: 'check-ground 独立加密重采样（0.4 m 网格直读 terrainHi；不信任 selfBase 自报数字）',
      };
      worst = indAudit.worstGapM;
    }
    if (worst > lmWorstAll) { lmWorstAll = worst; lmWorstAllId = g.userData.zgLandmark.id; }
    if (!pl && !manual && !selfBase && worst > lmWorst) { lmWorst = worst; lmWorstId = g.userData.zgLandmark.id; }
    lmRows.push({ id: g.userData.zgLandmark.id, baseY: +p.y.toFixed(2), terrMin: +mn.toFixed(2), terrMax: +mx.toFixed(2), worstGapM: +worst.toFixed(2), plinth: pl, manual, bboxOutlier, fullRange, selfBase: selfBase ? { ...selfBase, independent: indAudit } : null });
  }
  out.models.landmarks = { count: lm.length, worstGapM: +lmWorst.toFixed(2), worstId: lmWorstId, worstGapAllM: +lmWorstAll.toFixed(2), worstAllId: lmWorstAllId, list: lmRows };
  // 行道树 / 路灯：实例矩阵底面与「地面」高差。地面取 groundH = max(地形, 桥面)：
  // 桥上的路灯/树本来就站在桥面上，用纯地形比较会把它们误判成悬空（实测 3.08 m 的最大高差即此类）。
  const gh = window.__zgCtl.gh || terr;
  const inst = [];
  scene.traverse((o) => { if (o.isInstancedMesh && o.userData && o.userData.zgGround) inst.push(o); });
  let tWorst = 0, tSum = 0, tN = 0, tOver = 0, tTerrWorst = 0, tOnBridge = 0;
  for (const im of inst) {
    const e = im.instanceMatrix.array;
    for (let i = 0; i < im.count; i++) {
      const x = e[i * 16 + 12], y = e[i * 16 + 13], z = e[i * 16 + 14];
      const d = Math.abs(y - gh(x, z)), dT = Math.abs(y - terr(x, z));
      tSum += d; tN++; if (d > tWorst) tWorst = d; if (d > 0.5) tOver++;
      if (dT > tTerrWorst) tTerrWorst = dT;
      if (dT > 0.5 && d <= 0.5) tOnBridge++;
    }
  }
  out.models.props = {
    instancedMeshes: inst.length, instances: tN, meanGapM: tN ? +(tSum / tN).toFixed(3) : 0,
    worstGapM: +tWorst.toFixed(2), over0_5m: tOver,
    worstGapVsTerrainM: +tTerrWorst.toFixed(2), onBridgeDeck: tOnBridge,
  };
  // ---------- C. 桥面净空 / 被埋（V4.0 P0-1 指标：deckY 目前是绝对高程，仅量化 + WARN，不入硬门禁） ----------
  out.bridges = (window.__zgBridges && window.__zgBridges.stat) ? window.__zgBridges.stat : null;
  return out;
});

await browser.close();
if (res.error) { console.error('check-ground 失败：' + res.error); process.exit(2); }

console.log('== 地表层共形度（gap = 层平面高度 − 地形高度；穿插 = 三角形内出现 gap<0）==');
for (const L of res.layers.sort((a, b) => a.layer - b.layer)) {
  console.log(`${(LAYER_NAME[L.layer] || L.layer).padEnd(22)} 三角 ${String(L.tris).padStart(8)}  面积 ${String(L.areaKm2).padStart(7)} km²  穿插面积 ${String(L.penAreaPct).padStart(6)}%（${L.penTris}）  非贴地 ${String(L.deepAreaPct).padStart(6)}%（${L.deepTris}）  起伏均值 ${L.rangeMean} m / 最大 ${L.rangeMax} m  gap ${L.gapMin}..${L.gapMax}`);
}
console.log('== 模型落地 ==');
console.log(`地标 ${res.models.landmarks.count} 组：门禁口径最大高差 ${res.models.landmarks.worstGapM} m（${res.models.landmarks.worstId || '-'}）；含台基地标的全量最大高差 ${res.models.landmarks.worstGapAllM} m（${res.models.landmarks.worstAllId || '-'}）`);
for (const r of (res.models.landmarks.list || [])) {
  const pl = r.plinth ? `  台基 ${r.plinth.bottom}..${r.plinth.top}（${r.plinth.w}×${r.plinth.d} m，覆盖地形 ${r.plinth.terrMin}..${r.plinth.terrMax}）` : '';
  const sb = r.selfBase;
  let ia = null;
  try { ia = r.selfBase && r.selfBase.independent ? r.selfBase.independent : null; } catch { ia = null; }
  const sbTag = sb ? `  【线性地标·逐栋台基/吊脚：自报 ${sb.houses} 栋/吊脚 ${sb.stiltHouses} 栋/起伏 ${sb.reliefMinM}..${sb.reliefMaxM} m；独立 0.4 m 重采样残差 ${ia ? ia.worstGapM : '缺失'} m（穿刺 ${ia ? ia.maxPenetrationM : '-'} / 悬空 ${ia ? ia.maxFloatM : '-'}，${ia ? ia.samples : 0} 点，覆盖 ${ia ? ia.coveredPct : '-'}%）】` : '';
  const tag = r.manual ? '  【需人工处理：台基超上限已在生成时拒绝】' : sbTag || (r.bboxOutlier ? '  【线性地标：模型范围远超台地/门禁口径】' : '');
  const fr = r.fullRange ? `  全范围地形 ${r.fullRange.terrMin}..${r.fullRange.terrMax}（落位 ${r.fullRange.placeY}）→ 悬空 ${r.fullRange.floatMaxM} m / 被埋 ${r.fullRange.buryMaxM} m，口径外面积 ${r.fullRange.outsideCapPct}%` : '';
  console.log(`  ${r.id.padEnd(13)} 基底 ${String(r.baseY).padStart(7)}  地形 ${String(r.terrMin).padStart(7)}..${String(r.terrMax).padStart(7)}  0.6r 处最大高差 ${r.worstGapM} m${pl}${tag}${fr}`);
}
console.log(`行道树/路灯等实例 ${res.models.props.instances} 个（${res.models.props.instancedMeshes} 个 InstancedMesh）：平均 ${res.models.props.meanGapM} m，最大 ${res.models.props.worstGapM} m（对 groundH=地形/桥面取大），>0.5 m 的 ${res.models.props.over0_5m} 个；其中站在桥面上、对纯地形高差 >0.5 m 的 ${res.models.props.onBridgeDeck} 个（对纯地形最大 ${res.models.props.worstGapVsTerrainM} m）`);
if (res.water) {
  console.log('== 水域被埋（地形高于水面 0.3 m 的面积占比）==');
  console.log(`水域多边形（湖/塘）${res.water.total.areaM2} m²：被埋 ${res.water.total.buriedPct}%`);
  console.log(`河道 ribbon（固定水位，非贴地要素，仅参考）${res.water.river.areaM2} m²：被埋 ${res.water.river.buriedPct}%`);
  for (const [id, v] of Object.entries(res.water.perLandmark)) console.log(`  ${id.padEnd(13)} 湖面 ${String(v.areaM2).padStart(7)} m²  被埋 ${v.buriedPct}%`);
}
// P0-1③ 门禁判定（打印与 --gate 共用）：非 hump 主跨被埋 = FAIL；humpSuspect 须在白名单，未登记 = FAIL；whitelist 失效 = WARN
let brGate = null;
if (res.bridges) {
  const B = res.bridges;
  const humps = B.humpSuspects || [];
  const used = new Set();
  const unlisted = [];
  for (const h of humps) {
    let hit = -1;
    for (let i = 0; i < bridgeWL.length; i++) {
      if (used.has(i)) continue;
      if (Math.abs(bridgeWL[i].x - h.x) <= WL_TOL && Math.abs(bridgeWL[i].z - h.z) <= WL_TOL) { hit = i; break; }
    }
    if (hit >= 0) used.add(hit); else unlisted.push(h);
  }
  const stale = bridgeWL.map((w, i) => ({ i, w })).filter(({ i }) => !used.has(i));
  const hard = B.spanBuriedList || [];
  const soft = B.spanLowList || [];
  brGate = { humps, unlisted, stale, hard, soft, whitelisted: used.size, wlTotal: bridgeWL.length };
  console.log('== 桥面净空 / 被埋（P0-1③：桥面相对地形；净空 = 桥面 − 地形，负 = 被埋；主跨段 = s∈[ramp, L−ramp]）==');
  console.log(`可建桥 ${B.ways} 条（跳过过短 ${B.skippedShort} 条，采样 ${B.samples} 点，mode=${B.mode || 'absolute'}）：相对地形抬升 ${B.liftedWays} 条（最大 ${B.maxLiftM} m）；跨山脊疑似误标（needLift>5 m，未抬升）${B.humpSuspect} 条（白名单登记 ${used.size}/${bridgeWL.length}）；主跨段被埋 ${B.spanBuried} 条（其中非 hump ${brGate.hard.length} 条 = 硬门禁）/ 主跨净空 <0.5 m ${B.spanLow} 条（其中非 hump ${brGate.soft.length} 条 = WARN）；主跨最小净空 ${B.spanMinClearM} m @ ${B.spanMinClearName}；主跨最大被埋 ${B.spanMaxBuryM} m @ ${B.spanMaxBuryName}；中跨点被埋 ${B.midBuried} 条 / 中跨净空 <0.5 m ${B.midLow} 条`);
  console.log(`桥面局部纵坡（R6 P0-1，相邻 ≤4 m 采样）：>30% ${B.gradeOver30 || 0} 条（其中非 hump ${B.gradeOver30NonHump || 0} 条 = 硬门禁）；非 hump 最大纵坡 ${B.maxGradeNonHumpPct ?? '-'}% @ ${B.maxGradeNonHumpName || '-'}`);
  for (const b of (B.gradeList || [])) console.log(`  硬门禁·纵坡>30%  ${b.n}（${b.x},${b.z}）L=${b.L} m：最大 ${b.maxGradePct}% @ s=${b.atS} m`);
  for (const b of (B.gradeWarnList || [])) console.log(`  WARN·hump 桥纵坡>30%  ${b.n}（${b.x},${b.z}）L=${b.L} m：最大 ${b.maxGradePct}% @ s=${b.atS} m（白名单挂账）`);
  for (const b of hard) console.log(`  硬门禁·主跨被埋  ${b.n}（${b.x},${b.z}）L=${b.L} m c=${b.c} w=${b.w}：主跨最小净空 ${b.spanMinCl} m，needLift ${b.needLift} m，抬升 ${b.lift} m`);
  for (const b of soft) console.log(`  WARN·主跨净空<0.5  ${b.n}（${b.x},${b.z}）L=${b.L} m c=${b.c} w=${b.w}：主跨最小净空 ${b.spanMinCl} m`);
  for (const h of humps) console.log(`  跨山脊疑似  ${h.n}（${h.x},${h.z}）L=${h.L} m c=${h.c} w=${h.w}：两端地形 ${h.eA}/${h.eB} m，需抬升 ${h.needLift} m，主跨最小净空 ${h.spanMinCl} m`);
  for (const b of (B.midBuriedList || []).slice(0, 10)) console.log(`  中跨被埋  ${b.n}（${b.x},${b.z}）L=${b.L} m c=${b.c} w=${b.w}：中跨桥面 ${b.midDy} m / 中跨地形 ${b.midTy} m → 净空 ${b.midCl} m（主跨最小净空 ${b.spanMinCl} m），全线最大被埋 ${b.maxBury} m`);
  if ((B.midBuriedList || []).length > 10) console.log(`  …… 另 ${B.midBuriedList.length - 10} 条见 tools/ground-result.json`);
}
if (WRITE) {
  fs.writeFileSync(OUT, JSON.stringify({ date: new Date().toISOString(), ...res }, null, 2));
  console.log(`写入 ${path.relative(root, OUT)}`);
} else {
  console.log('未写盘（--gate 无 --out；入库 JSON 保持不变）');
}

if (GATE) {
  const pave = res.layers.find((l) => l.layer === 1);
  const fail = [];
  if (pave && pave.penAreaPct > 0.5) fail.push(`铺装层穿插面积 ${pave.penAreaPct}% > 0.5%`);
  if (res.models.landmarks.worstGapM > 1.5) fail.push(`地标最大高差 ${res.models.landmarks.worstGapM} m > 1.5 m`);
  // V4.0 A3：带台基（堡坎）的地标不参与 1.5 m 口径，改为校验台基是否完整覆盖模型落地范围内的地形
  const warn = [];
  for (const r of (res.models.landmarks.list || [])) {
    const pl = r.plinth;
    if (r.manual) {
      warn.push(`地标 ${r.id} 需人工处理（台基超 12 m 上限，已在生成时拒绝；当前按中心高程落位）`);
      // R6 P0-2：manual 地标 0.6r 最大高差 >10 m 升 FAIL（2026-12-24 起生效）
      if (r.worstGapM > 10) fail.push(`地标 ${r.id} 为 manual 且 0.6r 最大高差 ${r.worstGapM} m > 10 m（R6 P0-2）`);
      continue;
    }
    if (r.selfBase) {
      const sb = r.selfBase, ia = sb.independent || null;
      // C2 R36（P2-R35-1）：不再信 selfBase 自报残差/覆盖率；必须由 check-ground 独立 0.4 m 重采样复核。
      if (sb.mode !== 'per-house-plinth-stilt' || !(sb.houses > 0)) fail.push(`地标 ${r.id} 逐栋台基审计缺失（mode=${sb.mode} houses=${sb.houses}）`);
      if (!ia) fail.push(`地标 ${r.id} 缺少 check-ground 独立重采样审计`);
      else {
        if (ia.houses !== sb.houses) fail.push(`地标 ${r.id} 独立审计栋数 ${ia.houses} ≠ 模型栋数 ${sb.houses}`);
        if (ia.maxPenetrationM > 0.02) fail.push(`地标 ${r.id} 独立审计地形穿刺楼面 ${ia.maxPenetrationM} m > 0.02 m（${ia.housesPenetrated} 栋）`);
        if (ia.maxFloatM > 0.05) fail.push(`地标 ${r.id} 独立审计基脚悬空 ${ia.maxFloatM} m > 0.05 m（${ia.housesFloating} 栋）`);
        if (ia.coveredPct < 100) fail.push(`地标 ${r.id} 独立审计逐栋台基覆盖率 ${ia.coveredPct}% < 100%（${ia.housesGapOver0_02m} 栋残差 >0.02 m）`);
      }
      continue;
    }
    if (r.bboxOutlier) {
      const f = r.fullRange;
      warn.push(`地标 ${r.id} 为线性地标（模型范围远超台地/门禁口径）` + (f ? `：全范围地形 ${f.terrMin}..${f.terrMax}、落位 ${f.placeY} → 悬空 ${f.floatMaxM} m / 被埋 ${f.buryMaxM} m，口径外面积 ${f.outsideCapPct}%` : ''));
    }
    if (!pl) continue;
    if (pl.top < pl.terrMax - 0.05) fail.push(`地标 ${r.id} 台基顶 ${pl.top} 低于地形最高 ${pl.terrMax}（模型被埋）`);
    if (pl.bottom > pl.terrMin + 0.05) fail.push(`地标 ${r.id} 台基底 ${pl.bottom} 高于地形最低 ${pl.terrMin}（模型悬空）`);
    if (pl.top - pl.bottom > 20) fail.push(`地标 ${r.id} 台基高 ${(pl.top - pl.bottom).toFixed(1)} m > 20 m（需人工复核）`);
  }
  if (warn.length) console.log('GATE WARN: ' + warn.join('；'));
  if (brGate) {
    const B = res.bridges;   // P0-1 R6：桥面纵坡统计（game.js brStat）
    // P0-1③ 硬门禁：非 hump 桥主跨被埋 = FAIL；humpSuspect 未登记白名单 = FAIL；其余为 WARN
    if (brGate.hard.length) fail.push(`桥面被埋（非 hump，主跨最小净空 <0）${brGate.hard.length} 条：` + brGate.hard.map((b) => `${b.n}（${b.x},${b.z}）${b.spanMinCl} m`).join('、'));
    if (brGate.unlisted.length) fail.push(`跨山脊疑似误标未登记白名单 ${brGate.unlisted.length} 条：` + brGate.unlisted.map((h) => `${h.n}（${h.x},${h.z}）needLift ${h.needLift} m`).join('、') + '（请在 tools/bridge-whitelist.json 登记并注明销账路径，或改桥）');
    const bw = [];
    if (B.gradeOver30NonHump) fail.push(`桥面局部纵坡 >30%（非 hump）${B.gradeOver30NonHump} 条：` + (B.gradeList || []).map((b) => `${b.n}（${b.x},${b.z}）${b.maxGradePct}%`).join('、'));
    if ((B.gradeWarnList || []).length) bw.push(`hump 桥纵坡 >30% ${B.gradeWarnList.length} 条（白名单挂账）：` + B.gradeWarnList.map((b) => `${b.n} ${b.maxGradePct}%`).join('、'));
    if (brGate.soft.length) bw.push(`非 hump 桥主跨净空 <0.5 m ${brGate.soft.length} 条（最小 ${res.bridges.spanMinClearNonHumpM} m @ ${res.bridges.spanMinClearNonHumpName}）`);
    if (res.bridges.midBuried > 0) bw.push(`中跨点被埋 ${res.bridges.midBuried} 条（含 hump）`);
    if (brGate.stale.length) bw.push(`白名单失效 ${brGate.stale.length} 条（已不再是跨山脊疑似，请销账）：` + brGate.stale.map(({ w }) => `（${w.x},${w.z}）`).join(''));
    if (bw.length) console.log('GATE WARN: 桥面净空（P0-1③，硬门禁已生效：非 hump 主跨被埋=FAIL、hump 须在白名单）——' + bw.join('；'));
  }
  if (res.models.props.worstGapM > 1.5) fail.push(`实例最大高差 ${res.models.props.worstGapM} m > 1.5 m`);
  if (res.water && res.water.total.buriedPct > 1) fail.push(`水域多边形被埋 ${res.water.total.buriedPct}% > 1%`);
  if (fail.length) { console.log('GATE FAIL: ' + fail.join('；')); process.exit(1); }
  console.log('GATE OK');
}
