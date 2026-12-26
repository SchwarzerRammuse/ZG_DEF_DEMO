// V4.0 A3 负向验证探针：运行时地形 vs 数据侧地形网格差分（无头启动，读 __zgCtl.terr 逐节点采样）
//
// 用途：
//   · `?pad=runtime`（旧的运行时台地，负向基线）——必须复现 R5 记录的削山数字（~444 节点、最大降幅 ~-62.8 m、7 处 0 m 圆盘）；
//   · 缺省 `?pad=data`（V4.0 A3 数据侧台地，当前无 landmarkPads）——必须为 0 节点被改（地形单一数据源）。
// 用法：node tools/pad-diff-probe.mjs [--mode data|runtime|off] [--out tools/pad-diff-<mode>.json] [--json] [--url dist/index.html]
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import puppeteer from 'puppeteer-core';
import { LANDMARKS, ZILIUJING_ZONE } from './landmarks.mjs';
import { decodeTerrain, sampleTerrain } from '../src/core/terrain.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const argv = process.argv.slice(2);
const arg = (k, d) => { const i = argv.indexOf(k); return i >= 0 && argv[i + 1] ? argv[i + 1] : d; };
const MODE = arg('--mode', 'data');                  // data | runtime | off
const OUT = path.resolve(root, arg('--out', `tools/pad-diff-${MODE}.json`));
const AS_JSON = argv.includes('--json');
const DIST = arg('--url', path.join(root, 'dist', 'index.html'));
const CHROME = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';

const D = JSON.parse(fs.readFileSync(path.join(root, 'data/game-data.json'), 'utf8'));
// C5a：数据侧基准 = 底图 terrain + terrainHi 高密覆盖层（与运行时同一数据采样），不再只读 terrain.hb
const T = decodeTerrain(D.terrain, D.terrainHi);
const nx = T.nx, nz = T.nz, cellKm2 = (T.dx * T.dz) / 1e6, N = nx * nz;
const Hd = new Float64Array(N);
for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) Hd[j * nx + i] = sampleTerrain(T, T.x0 + i * T.dx, T.z0 + j * T.dz);

const browser = await puppeteer.launch({
  executablePath: CHROME, headless: 'new',
  args: ['--enable-gpu', '--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader', '--window-size=1280,720', '--allow-file-access-from-files'],
});
const page = await browser.newPage();
await page.setViewport({ width: 1280, height: 720 });
const extra = MODE === 'off' ? '&pad=0' : MODE === 'runtime' ? '&pad=runtime' : '';
await page.goto(pathToFileURL(DIST).href + '?autostart=1&clean=1&time=1&nolock=1&freeze=1' + extra, { waitUntil: 'load', timeout: 120000 });
await page.waitForFunction('window.__zgBooted === true', { timeout: 120000 });
const run = await page.evaluate(({ nx, nz, x0, z0, dx, dz }) => {
  const terr = window.__zgCtl.terr, out = new Float64Array(nx * nz);
  for (let j = 0; j < nz; j++) {
    const z = z0 + j * dz;
    for (let i = 0; i < nx; i++) out[j * nx + i] = terr(x0 + i * dx, z);
  }
  return {
    padMode: window.__zgPadMode, pads: window.__zgPads ?? null,
    clusters: (window.__zgPadClusters || []).map((c) => ({ x: c.x, z: c.z, r: c.r, base: c.base })),
    plinth: window.__zgPlinthStat || null,
    h: Array.from(out),
  };
}, { nx, nz, x0: T.x0, z0: T.z0, dx: T.dx, dz: T.dz });
await browser.close();

const Hr = Float64Array.from(run.h);
// ---- 运行时 vs 数据侧差分 ----
let changed = 0, over01 = 0, over03 = 0, over1 = 0, over3 = 0, cut10 = 0, cut20 = 0, fill10 = 0, maxCut = 0, maxCutAt = null, maxCutFrom = 0, maxCutTo = 0;
let maxFill = 0, maxFillAt = null, sumAbs = 0;
let zeroRun = 0, zeroData = 0, zeroRunRed = 0, zeroRunGJ = 0, zeroDataGJ = 0;
const inRed = (x, z) => x >= ZILIUJING_ZONE.minX && x <= ZILIUJING_ZONE.maxX && z >= ZILIUJING_ZONE.minZ && z <= ZILIUJING_ZONE.maxZ;
const GJ = LANDMARKS.filter((l) => l.zone === '贡井');
const nearGJ = (x, z) => GJ.some((l) => Math.hypot(x - l.x, z - l.z) <= 600);
for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
  const k = j * nx + i, d = Hr[k] - Hd[k], x = T.x0 + i * T.dx, z = T.z0 + j * T.dz;
  if (Math.abs(d) > 0.01) over01++;
  if (Math.abs(d) > 0.03) over03++;
  if (Math.abs(d) >= 0.05) over1++;
  if (Math.abs(d) > 0.05) { changed++; sumAbs += Math.abs(d); }
  if (Math.abs(d) > 3) over3++;
  if (d < -10) cut10++; if (d < -20) cut20++; if (d > 10) fill10++;
  if (d < maxCut) { maxCut = d; maxCutAt = [Math.round(x), Math.round(z)]; maxCutFrom = Hd[k]; maxCutTo = Hr[k]; }
  if (d > maxFill) { maxFill = d; maxFillAt = [Math.round(x), Math.round(z)]; }
  if (Hr[k] < 0.05) zeroRun++; if (Hd[k] < 0.05) zeroData++;
  if (Hr[k] < 0.05 && inRed(x, z)) zeroRunRed++;
  if (nearGJ(x, z)) { if (Hr[k] < 0.05) zeroRunGJ++; if (Hd[k] < 0.05) zeroDataGJ++; }
}

// ---- 地标：中心高程 / r40 起伏 / 0 m 圆盘 ----
// C2（P3-R34-1）：r40 改按 10 m terrainHi 节点枚举（完整落入 hi 窗口的地标），与 check-stats [地标 r40·10m] 同口径；
// 窗口外仍按 55 m 底图节点并显式标注 55m，不再用 55m 格点冒充 r40 验收值。
const hiG = T.hi || null;
const hiX1 = hiG ? hiG.x0 + (hiG.nx - 1) * hiG.dx : 0;
const hiZ1 = hiG ? hiG.z0 + (hiG.nz - 1) * hiG.dz : 0;
const lms = [];
for (const l of LANDMARKS) {
  let mn = 1e9, mx = -1e9, lowR = 0, nR = 0;
  const R = l.r;
  const useHi = !!hiG && l.x - 40 >= hiG.x0 && l.x + 40 <= hiX1 && l.z - 40 >= hiG.z0 && l.z + 40 <= hiZ1;
  if (useHi) {
    const i0 = Math.max(0, Math.floor((l.x - 40 - hiG.x0) / hiG.dx)), i1 = Math.min(hiG.nx - 1, Math.ceil((l.x + 40 - hiG.x0) / hiG.dx));
    const j0 = Math.max(0, Math.floor((l.z - 40 - hiG.z0) / hiG.dz)), j1 = Math.min(hiG.nz - 1, Math.ceil((l.z + 40 - hiG.z0) / hiG.dz));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const x = hiG.x0 + i * hiG.dx, z = hiG.z0 + j * hiG.dz, dd = Math.hypot(x - l.x, z - l.z);
      if (dd > R) continue;
      const h = sampleTerrain(T, x, z);
      if (dd <= 40) { if (h < mn) mn = h; if (h > mx) mx = h; }
      nR++; if (h < 0.05) lowR++;
    }
  } else {
    const i0 = Math.max(0, Math.floor((l.x - R - T.x0) / T.dx)), i1 = Math.min(nx - 1, Math.ceil((l.x + R - T.x0) / T.dx));
    const j0 = Math.max(0, Math.floor((l.z - R - T.z0) / T.dz)), j1 = Math.min(nz - 1, Math.ceil((l.z + R - T.z0) / T.dz));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const x = T.x0 + i * T.dx, z = T.z0 + j * T.dz, dd = Math.hypot(x - l.x, z - l.z);
      if (dd > R) continue;
      const h = sampleTerrain(T, x, z);
      if (dd <= 40) { if (h < mn) mn = h; if (h > mx) mx = h; }
      nR++; if (h < 0.05) lowR++;
    }
  }
  if (mn > mx) { mn = 0; mx = 0; }
  const cH = sampleTerrain(T, l.x, l.z);
  lms.push({ id: l.id, centerH: +cH.toFixed(2), r40Min: +mn.toFixed(2), r40Max: +mx.toFixed(2), r40Range: +(mx - mn).toFixed(2), r40Source: useHi ? '10m-hi' : '55m-base', rLowFracPct: +(100 * lowR / Math.max(1, nR)).toFixed(0), zeroDisc: mx < 0.05 });
}
const zeroDiscs = lms.filter((l) => l.zeroDisc).map((l) => l.id);

let waterAreaKm2 = 0;
for (const w of D.water || []) { let a = 0; const p = w.p; for (let i = 0; i < p.length; i += 2) { const j = (i + 2) % p.length; a += p[i] * p[j + 1] - p[j] * p[i + 1]; } waterAreaKm2 += Math.abs(a) / 2 / 1e6; }

const out = {
  date: new Date().toISOString(),
  requestedMode: MODE, padMode: run.padMode, zgPads: run.pads, clusters: run.clusters,
  grid: { nx, nz, cellKm2: +cellKm2.toFixed(5), nodes: N },
  diff: {
    changed, changedOver3: over3, areaOver3Km2: +(over3 * cellKm2).toFixed(3), meanAbsM: changed ? +(sumAbs / changed).toFixed(2) : 0,
    thresholds: { over001: over01, over003: over03, over005: changed, ge005: over1 },
    cutOver10: cut10, cutOver20: cut20, fillOver10: fill10,
    maxCutM: +maxCut.toFixed(2), maxCutAt, maxCutFrom: +maxCutFrom.toFixed(1), maxCutTo: +maxCutTo.toFixed(1),
    maxFillM: +maxFill.toFixed(2), maxFillAt,
  },
  zeroDry: {
    runNodes: zeroRun, dataNodes: zeroData, runKm2: +(zeroRun * cellKm2).toFixed(2), dataKm2: +(zeroData * cellKm2).toFixed(2),
    waterKm2: +waterAreaKm2.toFixed(2), ratio: +(zeroRun * cellKm2 / waterAreaKm2).toFixed(2),
    redCircleNodes: zeroRunRed, gongjingAiyeNodes: zeroRunGJ, gongjingAiyeDataNodes: zeroDataGJ,
  },
  zeroDiscs, zeroDiscCount: zeroDiscs.length,
  landmarks: lms,
  plinth: run.plinth,
};
fs.writeFileSync(OUT, JSON.stringify(out, null, 2));
if (AS_JSON) console.log(JSON.stringify(out, null, 2));
else {
  console.log(`== 运行时地形 vs 数据侧差分（pad 模式 ${out.padMode}；__zgPads=${JSON.stringify(out.zgPads)}）==`);
  console.log(`节点被改(|Δ|>0.05 m) ${changed} / ${N}（|Δ|>3 m ${over3} 节点 = ${out.diff.areaOver3Km2} km²）；降幅 >10 m ${cut10}、≥20 m ${cut20}、抬升 >10 m ${fill10}`);
  console.log(`最大削低 ${out.diff.maxCutM} m @ (${maxCutAt})：${out.diff.maxCutFrom} → ${out.diff.maxCutTo} m；最大抬升 ${out.diff.maxFillM} m @ (${maxFillAt})`);
  console.log(`0 m 干地：运行时 ${zeroRun} 节点 ${out.zeroDry.runKm2} km²（数据侧 ${zeroData} 节点 ${out.zeroDry.dataKm2} km²；水域 ${out.zeroDry.waterKm2} km² → ${out.zeroDry.ratio}×）；红圈 ${zeroRunRed} 节点；贡井/艾叶 600 m 内 ${zeroRunGJ}（数据 ${zeroDataGJ}）`);
  console.log(`0 m 圆盘地标 ${out.zeroDiscCount} 处：${zeroDiscs.join(', ') || '无'}`);
  const hiL = lms.filter((l) => l.r40Source === '10m-hi'), loL = lms.filter((l) => l.r40Source !== '10m-hi');
  console.log('地标 r40 起伏·10m hi：' + (hiL.length ? hiL.map((l) => `${l.id} ${l.r40Min}..${l.r40Max}`).join(' | ') : '无'));
  console.log('地标 r40 起伏·55m 底图（仅参考，不作验收）：' + (loL.map((l) => `${l.id} ${l.r40Min}..${l.r40Max}`).join(' | ') || '无'));
  console.log(`写入 ${path.relative(root, OUT)}`);
}