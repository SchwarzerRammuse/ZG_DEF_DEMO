// V3.8.1 性能基准：4 机位真实 rAF 计时（不读 state.fps 作为依据，输出 fps / p50 / p95 / calls / meshes / bootMs）
// 用法：node tools/perf.mjs [--no-gate] [--url <file>] [--q low|mid|high]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import puppeteer from 'puppeteer-core';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const arg = (k, d) => { const i = args.indexOf(k); return i >= 0 && args[i + 1] ? args[i + 1] : d; };
const NO_GATE = args.includes('--no-gate');
const CHROME = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const DIST = arg('--url', path.resolve(__dirname, '..', 'dist', 'index.html'));
const Q = arg('--q', '');
const SHOTS = [
  { name: 'spawn', q: 'autostart=1&clean=1&time=1&nolock=1', minFps: 30 },
  { name: 'street', q: 'autostart=1&clean=1&time=1&nolock=1&cam=-3560,30,1080,-3500,3,1235', minFps: 24 },
  { name: 'cldmuseum_orbit', q: 'autostart=1&clean=1&time=1&nolock=1&orbit=cldmuseum,70,32,90,8', minFps: 30 },
  { name: 'top', q: 'autostart=1&clean=1&time=1&nolock=1&top=1', minFps: 15 },
];
const BASE_PATH = path.resolve(__dirname, 'perf-baseline.json');
const baseline = fs.existsSync(BASE_PATH) ? JSON.parse(fs.readFileSync(BASE_PATH, 'utf8')) : { thresholds: { calls: 800, meshes: 2000, bootMs: 10000 } };

const browser = await puppeteer.launch({
  executablePath: CHROME, headless: 'new',
  args: ['--enable-gpu', '--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader', '--window-size=1280,720', '--allow-file-access-from-files', '--autoplay-policy=no-user-gesture-required'],
});
const results = [];
let gpu = '';
for (const sh of SHOTS) {
  const page = await browser.newPage();
  await page.setViewport({ width: 1280, height: 720 });
  const qs = sh.q + (Q ? '&q=' + Q : '');
  const t0 = Date.now();
  await page.goto(pathToFileURL(DIST).href + '?' + qs, { waitUntil: 'load', timeout: 60000 });
  await page.waitForFunction('window.__zgBooted === true', { timeout: 60000 });
  const bootMs = Date.now() - t0;
  if (!gpu) gpu = await page.evaluate(() => (window.__zgCtl && window.__zgCtl.gpu ? window.__zgCtl.gpu() : '') + ' | tier=' + (window.__zgCtl ? window.__zgCtl.perf().quality : '?'));
  const sample = await page.evaluate(async () => {
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    await sleep(2500);   // 预热：让首帧着色器编译 / 首次绘制抖动落出采样窗
    const arr = [];
    const start = performance.now();
    await new Promise((res) => { const f = (t) => { arr.push(t); if (t - start >= 4000) res(); else requestAnimationFrame(f); }; requestAnimationFrame(f); });
    const iv = []; for (let i = 1; i < arr.length; i++) iv.push(arr[i] - arr[i - 1]);
    iv.sort((a, b) => a - b);
    const pct = (p) => iv.length ? iv[Math.min(iv.length - 1, Math.floor(iv.length * p))] : 0;
    const dur = (arr[arr.length - 1] - arr[0]) / 1000;
    const fps = (arr.length - 1) / Math.max(0.001, dur);
    const info = window.__zgCtl.perf();
    return { fps, p50: pct(0.5), p95: pct(0.95), frames: arr.length, dur, info };
  });
  const row = { name: sh.name, fps: +sample.fps.toFixed(1), shadow: !!sample.info.shadow, p50ms: +sample.p50.toFixed(1), p95ms: +sample.p95.toFixed(1), frames: sample.frames, calls: sample.info.calls, tris: sample.info.tris, meshes: sample.info.meshes, geo: sample.info.geo, tex: sample.info.tex, bootMs, quality: sample.info.quality, post: sample.info.post, mergeRemoved: sample.info.mergeRemoved };
  results.push(row);
  console.log(`${row.name.padEnd(16)} fps=${row.fps} p50=${row.p50ms}ms p95=${row.p95ms}ms calls=${row.calls} meshes=${row.meshes} tris=${row.tris} boot=${bootMs}ms q=${row.quality}`);
  await page.close();
}
await browser.close();
const out = { date: new Date().toISOString(), gpu, shots: results };
fs.writeFileSync(path.resolve(__dirname, 'perf-result.json'), JSON.stringify(out, null, 2));
console.log('GPU:', gpu);
let fail = 0;
for (const r of results) {
  const sh = SHOTS.find((s) => s.name === r.name);
  if (r.fps < sh.minFps) { console.log(`FAIL fps ${r.name}: ${r.fps} < ${sh.minFps}`); fail++; }
}
const maxCalls = Math.max(...results.map((r) => r.calls));
const maxMeshes = Math.max(...results.map((r) => r.meshes));
const maxBoot = Math.max(...results.map((r) => r.bootMs));
const th = baseline.thresholds || { calls: 800, meshes: 2000, bootMs: 10000 };
for (const r of results) { const lim = r.shadow ? (th.callsShadow || 1200) : (th.calls || 800); if (r.calls > lim) { console.log(`FAIL calls ${r.name}: ${r.calls} > ${lim} (${r.shadow ? '阴影开' : '阴影关'})`); fail++; } }
if (maxMeshes > th.meshes) { console.log(`FAIL meshes ${maxMeshes} > ${th.meshes}`); fail++; }
if (maxBoot > th.bootMs) { console.log(`FAIL bootMs ${maxBoot} > ${th.bootMs}`); fail++; }
console.log(fail ? `perf FAILED (${fail})` : 'perf PASSED');
if (fail && !NO_GATE) process.exit(1);
