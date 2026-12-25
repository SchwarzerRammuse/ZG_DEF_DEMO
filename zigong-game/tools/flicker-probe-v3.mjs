// V4.0 A6-1：贴地贴图/近景闪烁探针 v3（B2 / B4 / B7 共用口径）
// 用法：node tools/flicker-probe-v3.mjs [--only name1,name2] [--out 临时json] [--baseline tools/flicker-v3-baseline.json]
//        [--runs 3] [--th 16] [--sth 20] [--hf 30] [--compare 旧json] [--margin 0.10] [--no-gate]
//        [--extra "bias=clip"]   （B7 A/B：追加任意 URL 查询参数，默认空不改变原口径）
// 门禁：默认读取基线 JSON，逐机位 maxPct <= 基线 maxPct + marginAbsPct（百分点），errs 必须 0；重出基线用 --out tools/flicker-v3-baseline.json --no-gate
// 口径（R17 拍板）：
//   - 10 个冻结机位（含 2 对别名，唯一视角 8 个）：perf 4 + shadow-ab 4 + caideng/far
//   - freeze=1 + nolock=1 + 固定 Math.random 种子 + 同会话 A/B（基帧 vs 屏幕空间固定像素纯旋转抖动帧；R19 P2-3）
//   - 抖动为纯相机旋转，等效整屏位移固定 `--px`（默认 0.25 px），各机位可直接横向比较；无平移无视差
//   - 排除画面边缘 2 px 与高频纹理区（3×3 亮度极差 > sth 或中心梯度 > hf）
//   - 每机位 3 次取中位并记录 min/max/离散度，同时报 maxPct（最坏方向，门禁口径）；默认 --q high，与基线同档位比较
// 默认行为：输出到临时 JSON，并按 high 基线做 maxPct 门禁；重出基线用 --out tools/flicker-v3-baseline.json --no-gate
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import puppeteer from 'puppeteer-core';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const argv = process.argv.slice(2);
const arg = (k, d) => { const i = argv.indexOf(k); return i >= 0 && argv[i + 1] ? argv[i + 1] : d; };
const has = (k) => argv.includes(k);
const RUNS = Math.max(1, +arg('--runs', 3));
const TH = +arg('--th', 16);
const STH = +arg('--sth', 20);
const HF = +arg('--hf', 30);
const OUT = path.resolve(root, arg('--out', path.join(os.tmpdir(), 'zigong-flicker-v3-result.json')));
const BASE = path.resolve(root, arg('--baseline', 'tools/flicker-v3-baseline.json'));
const NO_GATE = has('--no-gate');
const MARGIN = +arg('--margin', 0.10);   // maxPct 绝对容差（百分点）：实测噪声 <=0.03pp，留约 3 倍余量
const COMPARE = arg('--compare', '');
const ONLY = arg('--only', '').split(',').filter(Boolean);
const EXTRA = arg('--extra', '').replace(/^[?&]+/, '');   // B7 A/B：额外 URL 查询参数（默认空）
const QUAL = arg('--q', 'high');   // R25 P3-3：基线为 high 档，默认同档位避免 auto 跨 GPU 档位误报
const PX = +arg('--px', 0.25); // 屏幕空间抖动当量（px，纯旋转）
const EDGE = 2;

const CAMERAS = [
  { name: 'spawn', group: 'perf', qs: 'time=1' },
  { name: 'street', group: 'perf', qs: 'time=1&cam=-3560,30,1080,-3500,3,1235' },
  { name: 'cldmuseum_orbit', group: 'perf', qs: 'time=1&orbit=cldmuseum,70,32,90,8' },
  { name: 'top', group: 'perf', qs: 'time=1&top=1' },
  { name: 'oldstreet_day', group: 'shadow-ab', aliasOf: 'street', qs: 'time=1&cam=-3560,30,1080,-3500,3,1235' },
  { name: 'spawn_day', group: 'shadow-ab', aliasOf: 'spawn', qs: 'time=1' },
  { name: 'spawn_dusk', group: 'shadow-ab', qs: 'time=0' },
  { name: 'spawn_night', group: 'shadow-ab', qs: 'time=2' },
  { name: 'caideng', group: 'district', qs: 'time=1&orbit=caideng,90,40,120,8' },
  { name: 'far', group: 'district', qs: 'time=1&cam=-3000,220,1500,-1500,0,3000' },
].filter((c) => !ONLY.length || ONLY.includes(c.name));

// 3 组固定像素微抖动（px，右/上为正）：纯相机旋转，组内固定、跨 run 方向不同
const JIT_PX = [[PX, PX * 0.55], [-PX, PX * 0.55], [PX * 0.55, -PX]];
const BASE_PARAMS = 'autostart=1&clean=1&nolock=1&freeze=1';
const CHROME = process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const indexFile = path.join(root, 'dist/index.html');
if (!fs.existsSync(indexFile)) { console.error('缺少 dist/index.html，请先 npm run build:all'); process.exit(1); }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const browser = await puppeteer.launch({
  executablePath: CHROME, headless: 'new',
  args: ['--enable-gpu', '--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader', '--window-size=1280,720', '--allow-file-access-from-files', '--autoplay-policy=no-user-gesture-required'],
});
const cmp = await browser.newPage();
const diffInPage = async (a64, b64) => cmp.evaluate(async (A, B, th, sth, hf, edge) => {
  const load = (s) => new Promise((res, rej) => { const im = new Image(); im.onload = () => res(im); im.onerror = rej; im.src = 'data:image/png;base64,' + s; });
  const [ia, ib] = await Promise.all([load(A), load(B)]);
  const W = ia.width, H = ia.height;
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const cx = cv.getContext('2d', { willReadFrequently: true });
  cx.drawImage(ia, 0, 0); const da = cx.getImageData(0, 0, W, H).data;
  cx.clearRect(0, 0, W, H); cx.drawImage(ib, 0, 0); const db = cx.getImageData(0, 0, W, H).data;
  const lum = (d, i) => d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114;
  let valid = 0, changed = 0, rawChanged = 0, hfSkip = 0, borderSkip = 0;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 4;
      const d = Math.max(Math.abs(da[i] - db[i]), Math.abs(da[i + 1] - db[i + 1]), Math.abs(da[i + 2] - db[i + 2]));
      if (d > th) rawChanged++;
      if (x < edge || y < edge || x >= W - edge || y >= H - edge) { borderSkip++; continue; }
      // 3×3 亮度极差（高频纹理/边缘直接跳过）
      let mn = 1e9, mx = -1e9;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const v = lum(da, ((y + dy) * W + (x + dx)) * 4);
        if (v < mn) mn = v; if (v > mx) mx = v;
      }
      const gx = Math.abs(lum(da, i + 4) - lum(da, i - 4));
      const gy = Math.abs(lum(da, i + W * 4) - lum(da, i - W * 4));
      if (mx - mn > sth || gx + gy > hf) { hfSkip++; continue; }
      valid++;
      if (d > th) changed++;
    }
  }
  const total = W * H;
  return {
    changed, valid, rawChanged, total,
    changedPct: +(changed / Math.max(1, valid) * 100).toFixed(4),
    rawPct: +(rawChanged / total * 100).toFixed(4),
    validPct: +(valid / total * 100).toFixed(1),
    hfSkipPct: +(hfSkip / total * 100).toFixed(1),
  };
}, a64, b64, TH, STH, HF, EDGE);

const median = (arr) => { const s = [...arr].sort((a, b) => a - b); const n = s.length; return n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2; };
const round4 = (v) => +v.toFixed(4);
const results = [];
let gpu = '', perfInfo = null;

for (const cam of CAMERAS) {
  const t0 = Date.now();
  const page = await browser.newPage();
  const errs = [];
  page.on('pageerror', (e) => errs.push(String(e)));
  await page.setViewport({ width: 1280, height: 720 });
  await page.evaluateOnNewDocument(() => {
    let a = 0x9e3779b9;
    Math.random = function () { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  });
  await page.bringToFront();
  const qs = `${BASE_PARAMS}&q=${QUAL}${EXTRA ? '&' + EXTRA : ''}&${cam.qs}`;
  await page.goto(pathToFileURL(indexFile).href + '?' + qs, { waitUntil: 'load', timeout: 60000 });
  await page.waitForFunction('window.__zgBooted === true', { timeout: 90000 });
  await page.waitForFunction('window.__zgCtl && window.__zgCtl.state.mode === "play"', { timeout: 20000 }).catch(() => {});
  const f0 = await page.evaluate(() => { const c = window.__zgCtl.perf().shadowCache; return c ? c.frames : 0; });
  await page.waitForFunction((n) => { const c = window.__zgCtl.perf().shadowCache; return !c || c.frames > n; }, { timeout: 8000 }, f0).catch(() => {});
  await sleep(900);
  const runs = [];
  for (let k = 0; k < RUNS; k++) {
    await page.evaluate(() => window.__zgCtl.jitterPx(null));
    await sleep(180);
    const a = await page.screenshot({ encoding: 'base64' });
    const j = JIT_PX[k % JIT_PX.length];
    await page.evaluate((jx, jy) => window.__zgCtl.jitterPx(jx, jy), j[0], j[1]);
    await sleep(180);
    const b = await page.screenshot({ encoding: 'base64' });
    const d = await diffInPage(a, b);
    runs.push({ run: k + 1, jitterPx: j.map((v) => +v.toFixed(3)), ...d });
  }
  await page.evaluate(() => window.__zgCtl.jitterPx(null));
  if (cam.name === CAMERAS[0].name) {
    gpu = await page.evaluate(() => window.__zgGPU || '');
    perfInfo = await page.evaluate(() => { const p = window.__zgCtl.perf(); return p ? { calls: p.calls, callsAvg: p.callsAvg, callsMax: p.callsMax, tris: p.tris, trisAvg: p.trisAvg, meshes: p.meshes, quality: p.quality, mode: 'freeze=1 单帧/窗口口径，勿与 perf-result 混引' } : null; });
  }
  await page.close();
  const pcts = runs.map((r) => r.changedPct);
  const med = median(pcts);
  const mean = pcts.reduce((s, v) => s + v, 0) / pcts.length;
  const stdev = Math.sqrt(pcts.reduce((s, v) => s + (v - mean) ** 2, 0) / pcts.length);
  const row = {
    name: cam.name, group: cam.group, ...(cam.aliasOf ? { aliasOf: cam.aliasOf } : {}), qs, runs: RUNS, errs: errs.length,
    medianPct: round4(med), minPct: round4(Math.min(...pcts)), maxPct: round4(Math.max(...pcts)), meanPct: round4(mean), stdevPct: round4(stdev),
    rawPctMedian: round4(median(runs.map((r) => r.rawPct))), validPct: round4(median(runs.map((r) => r.validPct))), hfSkipPct: round4(median(runs.map((r) => r.hfSkipPct))),
    runsDetail: runs, ms: Date.now() - t0,
  };
  results.push(row);
  console.log(`${cam.name.padEnd(18)} median=${row.medianPct}% max=${row.maxPct}% [${row.minPct}..${row.maxPct}] raw=${row.rawPctMedian}% valid=${row.validPct}% errs=${row.errs} (${row.ms} ms)`);
}

await browser.close();
const out = {
  date: new Date().toISOString(), schema: 'flicker-probe-v3', version: 'v3.1-px',
  method: 'freeze=1 + 固定随机种子 + 同会话同相机基帧 vs 屏幕空间固定像素纯旋转抖动帧（R19 P2-3）；排除边缘 2 px 与高频纹理区（3×3 亮度极差<=sth 且梯度<=hf）；每机位 3 次取中位并报 maxPct（最坏方向）',
  params: { runs: RUNS, th: TH, sth: STH, hf: HF, edgePx: EDGE, quality: QUAL || 'auto', jitterMode: 'screen-px-pure-rotation', px: PX, width: 1280, height: 720, extra: EXTRA || '' },
  cameras: CAMERAS.map((c) => ({ name: c.name, group: c.group, ...(c.aliasOf ? { aliasOf: c.aliasOf } : {}), qs: c.qs })),
  uniqueViewpoints: Array.from(new Set(CAMERAS.map((c) => c.aliasOf || c.name))),
  gpu, perf: perfInfo,
  gate: { metric: 'maxPct', marginAbsPct: MARGIN, quality: QUAL, baseline: path.relative(root, BASE).replace(/\\/g, '/'), note: '默认门禁（--q 默认 high，与基线同档位）；重出基线用 --out tools/flicker-v3-baseline.json --no-gate' },
  results,
};
fs.writeFileSync(OUT, JSON.stringify(out, null, 2) + '\n');
console.log(`GPU: ${gpu}`);
console.log(`写入 ${path.relative(root, OUT)}`);
if (COMPARE) {
  const basePath = path.resolve(root, COMPARE);
  if (!fs.existsSync(basePath)) { console.error('找不到对比基线: ' + basePath); process.exitCode = 1; }
  else {
    const base = JSON.parse(fs.readFileSync(basePath, 'utf8'));
    const bm = Object.fromEntries((base.results || []).map((r) => [r.name, r]));
    console.log('对比基线 ' + path.relative(root, basePath) + '（新口径用 maxPct 与中位并列）：');
    for (const r of results) {
      const b = bm[r.name];
      if (!b || typeof b.maxPct !== 'number') { console.log(`  ${r.name}: 基线无此机位或无 maxPct（旧米口径基线已作废，需重出）`); continue; }
      const dm = r.maxPct - b.maxPct, dmed = r.medianPct - b.medianPct;
      console.log(`  ${r.name.padEnd(18)} max ${b.maxPct}% -> ${r.maxPct}% (${dm >= 0 ? '+' : ''}${dm.toFixed(4)} pp) | median ${b.medianPct}% -> ${r.medianPct}% (${dmed >= 0 ? '+' : ''}${dmed.toFixed(4)} pp)`);
    }
  }
}
if (results.some((r) => r.errs)) process.exitCode = 1;
const sameAsBaseline = path.resolve(OUT) === BASE;
if (NO_GATE || sameAsBaseline) {
  console.log(sameAsBaseline ? '写出基线模式：跳过门禁（基线文件不与自己比较）' : '--no-gate：跳过闪烁门禁');
} else if (!fs.existsSync(BASE)) {
  console.error('找不到闪烁基线: ' + path.relative(root, BASE)); process.exitCode = 1;
} else {
  const base = JSON.parse(fs.readFileSync(BASE, 'utf8'));
  const baseQ = base.params && base.params.quality;
  if (baseQ && baseQ !== 'auto' && baseQ !== QUAL) {
    console.error(`flicker 门禁档位不一致：基线 quality=${baseQ}，本次 quality=${QUAL}；请用 --q ${baseQ} 或重出基线`);
    process.exitCode = 1;
  } else {
  const bm = Object.fromEntries((base.results || []).map((r) => [r.name, r]));
  const margin = MARGIN;
  let fail = 0;
  console.log('flicker 门禁（maxPct <= 基线 maxPct + ' + margin + 'pp）:');
  for (const r of results) {
    const b = bm[r.name];
    if (!b || typeof b.maxPct !== 'number') { console.log('  FAIL ' + r.name + ': 基线无此机位'); fail++; continue; }
    const lim = +(b.maxPct + margin).toFixed(4);
    const ok = r.maxPct <= lim;
    console.log('  ' + (ok ? 'PASS' : 'FAIL') + ' ' + r.name.padEnd(18) + ' max ' + r.maxPct + '% (基线 ' + b.maxPct + '% + ' + margin + 'pp = ' + lim + '%)');
    if (!ok) fail++;
  }
  if (fail) { console.log('flicker gate FAILED (' + fail + ')'); process.exitCode = 1; }
  else console.log('flicker gate PASSED');
  }
}
