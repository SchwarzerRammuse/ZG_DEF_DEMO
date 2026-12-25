// V4.0 C1：模范街区（MODEL_DISTRICT，勿与 ZILIUJING_ZONE 红圈片区混称）+ 街区级门禁探针
// 用法：node tools/district-gate.mjs [--gate] [--runtime] [--out tools/district-gate.json]
// 口径：圆心 (-3650, 830) / R=520 m（tools/landmarks.mjs MODEL_DISTRICT 冻结）；建筑按「质心在圆内」统计覆盖率（与 check-stats 的质心口径一致）。
// R19 P2-1：--gate 无显式 --out 时不写盘（只打印），避免门禁把入库 JSON 的 date/runtime 冲掉；只有默认离线运行或显式 --out 才落盘。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { MODEL_DISTRICT, LANDMARKS } from './landmarks.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const argv = process.argv.slice(2);
const arg = (k, d) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; };
const GATE = argv.includes('--gate');
const RUNTIME = argv.includes('--runtime');
const HAS_OUT = argv.includes('--out');
const OUT = path.resolve(root, arg('--out', 'tools/district-gate.json'));
// R19 P2-2 街区基线下限（C2 上调目标时同步抬阈值，不暗改）
// 2026-12-26 A7-2：CMAB/CBMF 实测高度接入后，模范街区均高由默认高度口径 13.4 m 变为实测约 11.4 m（旧 13.0 门槛来自默认 13.3 m，非真实高度）。
// R27 P2-1：11.0 m 是「实测高度口径下的临时下限」，不是 C2 长期目标；恢复条件：C2 完成轮廓/高度补齐后按 A7-1 目标
// （覆盖率≥20%、均高 15–18 m、≥30 m 5–8 栋）复评并上调，届时 avgHeight 至少恢复至 13.0 m（旧默认高度门槛）再按实测重定。
const AVG_HEIGHT_BASELINE = {
  min: 11.0,
  kind: '实测高度口径下的临时下限（非 C2 长期目标）',
  recoveryCondition: 'C2 轮廓/高度补齐后按 A7-1 目标（覆盖率≥20%、均高 15–18 m、≥30 m 5–8 栋）复评上调；avgHeight 至少恢复至 13.0 m（旧默认高度门槛），再按实测结果重定',
};
const MIN = { buildings: 233, coveragePct: 5.30, avgHeight: AVG_HEIGHT_BASELINE.min, tall30: 2, roadsWays: 95, roadsKm: 15.0, terrainNodes: 270, coreInside: 5, hsrcOrConf: 233 };
const D = JSON.parse(fs.readFileSync(path.join(root, 'data/game-data.json'), 'utf8'));
const { cx, cz, r } = MODEL_DISTRICT;
const inCircle = (x, z, margin = 0) => Math.hypot(x - cx, z - cz) <= r + margin;
const area = (p) => { let a = 0; for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) a += p[j] * p[i + 1] - p[i] * p[j + 1]; return Math.abs(a) / 2; };
const centroid = (p) => { let sx = 0, sz = 0; const n = p.length / 2; for (let i = 0; i < p.length; i += 2) { sx += p[i]; sz += p[i + 1]; } return [sx / n, sz / n]; };

const circleArea = Math.PI * r * r;
// 建筑
let bIn = 0, bArea = 0, hSum = 0, hKnown = 0, tall30 = 0, hsrcCount = 0;
const bList = [];
for (const b of D.buildings) {
  const [bx, bz] = centroid(b.p);
  if (!inCircle(bx, bz)) continue;
  const a = area(b.p);
  bIn++; bArea += a;
  const h = Number(b.h) || 0;
  if (h > 0) { hSum += h; hKnown++; }
  if (h >= 30) tall30++;
  if (b.hsrc && typeof b.conf === 'number') hsrcCount++;
  bList.push({ x: +bx.toFixed(1), z: +bz.toFixed(1), area: +a.toFixed(1), h });
}
bList.sort((a, b) => b.h - a.h);
// 地标
const landmarks = LANDMARKS.map((l) => ({ id: l.id, name: l.name, x: l.x, z: l.z, r: l.r, dist: +Math.hypot(l.x - cx, l.z - cz).toFixed(1), inside: inCircle(l.x, l.z) }))
  .sort((a, b) => a.dist - b.dist);
const coreIds = ['caideng', 'cldmuseum', 'zilaostreet', 'salt', 'wangyemiao'];
const missingCore = coreIds.filter((id) => !landmarks.some((l) => l.id === id && l.inside));
// 道路：沿折线每 4 m 采样，点在圆内计入长度
let roadWays = 0, roadMeters = 0;
for (const rd of D.roads) {
  const p = rd.p || [];
  let hit = false;
  for (let i = 0; i + 3 < p.length; i += 2) {
    const x1 = p[i], z1 = p[i + 1], x2 = p[i + 2], z2 = p[i + 3];
    const L = Math.hypot(x2 - x1, z2 - z1);
    const n = Math.max(1, Math.ceil(L / 4));
    let segIn = 0;
    for (let k = 0; k < n; k++) {
      const t = (k + 0.5) / n;
      if (inCircle(x1 + (x2 - x1) * t, z1 + (z2 - z1) * t)) segIn++;
    }
    if (segIn) { hit = true; roadMeters += L * (segIn / n); }
  }
  if (hit) roadWays++;
}
// 水面 / 绿地：质心在圆内的多边形面积
const polyStats = (arr) => {
  let n = 0, a = 0;
  for (const f of arr || []) { const [px, pz] = centroid(f.p); if (inCircle(px, pz)) { n++; a += area(f.p); } }
  return { n, km2: +(a / 1e6).toFixed(4), pctOfDistrict: +((a / circleArea) * 100).toFixed(2) };
};
const water = polyStats(D.water);
const greens = polyStats(D.greens);
const parks = polyStats(D.parks);
const forests = polyStats(D.forests);
// 地形：圆内网格节点
const T = D.terrain;
const buf = Buffer.from(T.hb, 'base64');
const q16 = new Int16Array(buf.buffer, buf.byteOffset, buf.length / 2);
let tN = 0, tMin = 1e9, tMax = -1e9, tSum = 0, flatUnder1 = 0, steep20 = 0;
for (let iz = 0; iz < T.nz; iz++) for (let ix = 0; ix < T.nx; ix++) {
  const x = T.x0 + ix * T.dx, z = T.z0 + iz * T.dz;
  if (!inCircle(x, z)) continue;
  const h = q16[iz * T.nx + ix] / 10;
  tN++; tSum += h; if (h < tMin) tMin = h; if (h > tMax) tMax = h;
  if (h < 1.0) flatUnder1++;
  if (ix + 1 < T.nx && iz + 1 < T.nz) {
    const dhx = Math.abs(q16[iz * T.nx + ix + 1] / 10 - h), dhz = Math.abs(q16[(iz + 1) * T.nx + ix] / 10 - h);
    if (Math.hypot(dhx / T.dx, dhz / T.dz) >= 0.2) steep20++;
  }
}
const offline = {
  district: MODEL_DISTRICT,
  areaKm2: +(circleArea / 1e6).toFixed(4),
  buildings: {
    insideByCentroid: bIn,
    footprintKm2: +(bArea / 1e6).toFixed(4),
    coveragePct: +((bArea / circleArea) * 100).toFixed(2),
    heightKnown: hKnown,
    avgHeight: hKnown ? +(hSum / hKnown).toFixed(1) : 0,
    tall30,
    hsrcOrConf: hsrcCount,
    top10: bList.slice(0, 10),
  },
  landmarks: { inside: landmarks.filter((l) => l.inside), outside: landmarks.filter((l) => !l.inside), coreInside: coreIds.length - missingCore.length, missingCore },
  roads: { ways: roadWays, kmInside: +(roadMeters / 1000).toFixed(2) },
  water, greens, parks, forests,
  terrain: { nodes: tN, min: +tMin.toFixed(1), max: +tMax.toFixed(1), mean: +(tSum / Math.max(1, tN)).toFixed(1), flatUnder1Pct: +((flatUnder1 / Math.max(1, tN)) * 100).toFixed(1), steepGE20Pct: +((steep20 / Math.max(1, tN)) * 100).toFixed(1) },
};

let runtime = null;
if (RUNTIME) {
  const puppeteer = (await import('puppeteer-core')).default;
  const browser = await puppeteer.launch({
    executablePath: process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    headless: 'new',
    args: ['--enable-gpu', '--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader', '--window-size=1280,720', '--allow-file-access-from-files'],
  });
  const page = await browser.newPage();
  const errs = [];
  page.on('pageerror', (e) => errs.push(String(e)));
  await page.setViewport({ width: 1280, height: 720 });
  const camQ = `cam=${cx},300,${cz + 620},${cx},0,${cz}`;
  await page.goto(pathToFileURL(path.join(root, 'dist/index.html')).href + `?autostart=1&clean=1&time=1&nolock=1&freeze=1&${camQ}`, { waitUntil: 'load', timeout: 60000 });
  await page.waitForFunction('window.__zgBooted === true', { timeout: 60000 });
  await page.waitForFunction('window.__zgCtl && window.__zgCtl.state.mode === "play"', { timeout: 20000 }).catch(() => {});
  await new Promise((r) => setTimeout(r, 1500));
  const info = await page.evaluate(() => {
    const p = window.__zgCtl.perf ? window.__zgCtl.perf() : null;
    const u = window.__zgUrban || null;
    return { perf: p && { fps: p.fps, calls: p.calls, callsAvg: p.callsAvg, tris: p.tris, trisAvg: p.trisAvg, meshes: p.meshes, geo: p.geo, quality: p.quality }, urban: u && { redZoneTiles: u.redZoneTiles, redZoneKm2: u.redZoneKm2, redZoneAreaKm2: u.redZoneAreaKm2 } };
  });
  await browser.close();
  runtime = { camera: camQ, machine: process.env.COMPUTERNAME || '', perf: info.perf, urban: info.urban, errs };
}

const out = { date: new Date().toISOString(), schema: 'district-gate-v1', note: '建筑覆盖率按质心在圆内口径；与 check-stats 的 box 口径不同；离线统计与 runtime 混存仅作证据，runtime 非门禁基线', avgHeightBaseline: AVG_HEIGHT_BASELINE, offline, runtime };
const WRITE = !GATE || HAS_OUT;
if (WRITE) fs.writeFileSync(OUT, JSON.stringify(out, null, 2) + '\n');

const b = offline.buildings;
console.log(`模范街区 (${cx}, ${cz}) R=${r} m = ${offline.areaKm2} km²`);
console.log(`建筑 ${b.insideByCentroid} 栋 / 基底 ${b.footprintKm2} km² / 覆盖率 ${b.coveragePct}%（质心口径）；高度已知 ${b.heightKnown}，均高 ${b.avgHeight} m，≥30 m ${b.tall30}，hsrc/conf ${b.hsrcOrConf}`);
console.log(`地标圈内 ${offline.landmarks.inside.length} / 核心 ${offline.landmarks.coreInside}/${coreIds.length}${missingCore.length ? ' 缺 ' + missingCore.join(',') : ''}`);
console.log(`道路 ${offline.roads.ways} 条 / ${offline.roads.kmInside} km；水面 ${water.n} 片 ${water.km2} km²；公园 ${parks.n} 片 ${parks.km2} km²；绿地 ${greens.n} 片 ${greens.km2} km²`);
console.log(`均高基线 ${MIN.avgHeight} m 为${AVG_HEIGHT_BASELINE.kind}；恢复条件：${AVG_HEIGHT_BASELINE.recoveryCondition}`);
console.log(`地形节点 ${offline.terrain.nodes}：${offline.terrain.min}..${offline.terrain.max} m（均 ${offline.terrain.mean}）；h<1.0 ${offline.terrain.flatUnder1Pct}%；坡度≥20% ${offline.terrain.steepGE20Pct}%`);
if (runtime) console.log(`运行期：${JSON.stringify(runtime.perf)} errs=${runtime.errs.length}`);
console.log(WRITE ? `写入 ${path.relative(root, OUT)}` : '未写盘（--gate 无 --out；入库 JSON 保持不变）');

if (GATE) {
  const fail = [];
  if (MODEL_DISTRICT.cx !== -3650 || MODEL_DISTRICT.cz !== 830 || MODEL_DISTRICT.r !== 520) fail.push('MODEL_DISTRICT 冻结参数漂移');
  if (missingCore.length) fail.push(`核心地标不在圈内: ${missingCore.join(',')}`);
  if (offline.landmarks.coreInside < MIN.coreInside) fail.push(`核心地标圈内 ${offline.landmarks.coreInside}/${MIN.coreInside}`);
  if (bIn < MIN.buildings) fail.push(`街区建筑 ${bIn} < 基线 ${MIN.buildings}`);
  if (!(offline.areaKm2 > 0.8 && offline.areaKm2 < 0.9)) fail.push(`面积异常 ${offline.areaKm2}`);
  if (!(b.coveragePct >= MIN.coveragePct)) fail.push(`覆盖率 ${b.coveragePct}% < 基线 ${MIN.coveragePct}%`);
  if (!(b.avgHeight >= MIN.avgHeight)) fail.push(`均高 ${b.avgHeight} m < 基线 ${MIN.avgHeight} m`);
  if (b.tall30 < MIN.tall30) fail.push(`≥30 m ${b.tall30} 栋 < 基线 ${MIN.tall30}`);
  if (b.hsrcOrConf < MIN.hsrcOrConf) fail.push(`hsrc/conf ${b.hsrcOrConf} < 基线 ${MIN.hsrcOrConf}`);
  if (offline.roads.ways < MIN.roadsWays) fail.push(`道路 ${offline.roads.ways} 条 < 基线 ${MIN.roadsWays}`);
  if (!(offline.roads.kmInside >= MIN.roadsKm)) fail.push(`道路长度 ${offline.roads.kmInside} km < 基线 ${MIN.roadsKm} km`);
  if (offline.terrain.nodes < MIN.terrainNodes) fail.push(`地形节点 ${offline.terrain.nodes} < 基线 ${MIN.terrainNodes}`);
  if (RUNTIME) {
    if (!runtime || !runtime.perf) fail.push('--runtime 未采到 perf');
    else {
      if (runtime.errs.length) fail.push(`runtime pageerror ${runtime.errs.length}`);
      if (!(runtime.perf.fps > 0)) fail.push(`runtime fps 异常 ${runtime.perf.fps}`);
    }
  }
  if (fail.length) { console.log('DISTRICT GATE FAIL: ' + fail.join('；')); process.exit(1); }
  console.log(`DISTRICT GATE OK（基线：建筑≥${MIN.buildings} / 覆盖≥${MIN.coveragePct}% / 均高≥${MIN.avgHeight} m / ≥30 m≥${MIN.tall30} / 道路≥${MIN.roadsWays} 条 ≥${MIN.roadsKm} km / 地形节点≥${MIN.terrainNodes} / 核心 5/5）`);
}
