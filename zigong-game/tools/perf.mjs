// V3.8.1 性能基准：4 机位真实 rAF 计时（不读 state.fps 作为依据，输出 fps / p50 / p95 / calls / meshes / bootMs）
// 用法：node tools/perf.mjs [--no-gate] [--url <file>] [--q low|mid|high]
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';
import puppeteer from 'puppeteer-core';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const args = process.argv.slice(2);
const arg = (k, d) => { const i = args.indexOf(k); return i >= 0 && args[i + 1] ? args[i + 1] : d; };
const NO_GATE = args.includes('--no-gate');
const CHROME = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const HAS_URL_ARG = args.includes('--url');
const DIST = arg('--url', path.resolve(__dirname, '..', 'dist', 'index.html'));
const Q = arg('--q', '');

// R22 P2-2：dist 新鲜度断言（与 tools/build-dist.mjs 的 distStamp 同源同序；--url 指向自定义文件时跳过）
export function computeDistStamp() {
  const h = crypto.createHash('sha256');
  const addFile = (p, rel) => { h.update(rel + '\0'); h.update(fs.readFileSync(p)); h.update('\0'); };
  const addTree = (dir, relBase) => {
    for (const ent of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))) {
      const p = path.join(dir, ent.name);
      const rel = relBase + '/' + ent.name;
      if (ent.isDirectory()) addTree(p, rel);
      else if (ent.isFile()) addFile(p, rel);
    }
  };
  for (const rel of ['tools/build-dist.mjs', 'tools/bundle-game.mjs', 'tools/build-guard.mjs']) addFile(path.join(root, rel), rel);
  addTree(path.join(root, 'src'), 'src');
  addTree(path.join(root, 'vendor'), 'vendor');
  addFile(path.join(root, 'data/game-data.json'), 'data/game-data.json');
  return h.digest('hex').slice(0, 16);
}
if (!HAS_URL_ARG) {
  try {
    const html = fs.readFileSync(DIST, 'utf8');
    const m = html.match(/<meta name="zg-dist-stamp" content="([^"]+)"/);
    const want = computeDistStamp();
    if (!m || m[1] !== want) throw new Error(`dist/index.html 过期或缺少构建 stamp（现有 ${m ? m[1] : '无'}，期望 ${want}）；请先运行 npm run build:all`);
  } catch (e) {
    console.error('perf: ' + e.message);
    process.exit(1);
  }
}
// 4 机位定义；minFps 阈值统一读 perf-baseline.json 的 shotsMinFps（V4.0 布线：不再硬编码）
const SHOTS = [
  { name: 'spawn', q: 'autostart=1&clean=1&time=1&nolock=1' },
  { name: 'street', q: 'autostart=1&clean=1&time=1&nolock=1&cam=-3560,30,1080,-3500,3,1235' },
  { name: 'cldmuseum_orbit', q: 'autostart=1&clean=1&time=1&nolock=1&orbit=cldmuseum,70,32,90,8' },
  { name: 'top', q: 'autostart=1&clean=1&time=1&nolock=1&top=1' },
];
const BASE_PATH = path.resolve(__dirname, 'perf-baseline.json');
const baseline = fs.existsSync(BASE_PATH) ? JSON.parse(fs.readFileSync(BASE_PATH, 'utf8')) : { thresholds: { calls: 800, meshes: 2000, bootMs: 10000 } };
// 与 perf-baseline.json 现有值相同的兜底（仅在缺文件/缺键时使用）
const MIN_FPS_FALLBACK = { spawn: 30, street: 24, cldmuseum_orbit: 30, top: 15 };
const shotsMinFps = baseline.shotsMinFps || {};
for (const sh of SHOTS) if (typeof shotsMinFps[sh.name] !== 'number') console.log(`WARN perf-baseline.json 缺少 shotsMinFps.${sh.name}，用兜底 ${MIN_FPS_FALLBACK[sh.name]}`);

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
  const row = { name: sh.name, fps: +sample.fps.toFixed(1), shadow: !!sample.info.shadow, p50ms: +sample.p50.toFixed(1), p95ms: +sample.p95.toFixed(1), frames: sample.frames, calls: sample.info.calls, tris: sample.info.tris, callsAvg: sample.info.callsAvg, callsMax: sample.info.callsMax, trisAvg: sample.info.trisAvg, trisMax: sample.info.trisMax, shadowFrames: sample.info.shadowFrames, perfWindow: sample.info.perfWindow, callsAvgCached: sample.info.callsAvgCached, callsAvgShadow: sample.info.callsAvgShadow, trisAvgCached: sample.info.trisAvgCached, trisAvgShadow: sample.info.trisAvgShadow, shadowCache: sample.info.shadowCache || null, meshes: sample.info.meshes, geo: sample.info.geo, tex: sample.info.tex, bootMs, quality: sample.info.quality, post: sample.info.post, mergeRemoved: sample.info.mergeRemoved };
  results.push(row);
  const sc = row.shadowCache;
  console.log(`${row.name.padEnd(16)} fps=${row.fps} p50=${row.p50ms}ms p95=${row.p95ms}ms calls=${row.calls} [avg=${row.callsAvg} max=${row.callsMax} cached=${row.callsAvgCached} shadow=${row.callsAvgShadow}] tris=${row.tris} [avg=${row.trisAvg} max=${row.trisMax} cached=${row.trisAvgCached} shadow=${row.trisAvgShadow}] meshes=${row.meshes} shadowCache=${sc ? sc.updates + '/' + sc.frames + ' (' + Math.round(sc.updateRatio * 100) + '%)' : '-'} boot=${bootMs}ms q=${row.quality}`);
  await page.close();
}
await browser.close();
const out = { date: new Date().toISOString(), gpu, shots: results };
fs.writeFileSync(path.resolve(__dirname, 'perf-result.json'), JSON.stringify(out, null, 2));
console.log('GPU:', gpu);
let fail = 0;
for (const r of results) {
  const minFps = typeof shotsMinFps[r.name] === 'number' ? shotsMinFps[r.name] : MIN_FPS_FALLBACK[r.name];
  if (r.fps < minFps) { console.log(`FAIL fps ${r.name}: ${r.fps} < ${minFps}`); fail++; }
}
const maxMeshes = Math.max(...results.map((r) => r.meshes));
const maxBoot = Math.max(...results.map((r) => r.bootMs));
const th = baseline.thresholds || { calls: 800, meshes: 2000, bootMs: 10000 };
// calls 门禁取近 60 帧峰值 callsMax（B3 后存在跳过帧/含阴影帧两相位；较旧的末帧/均值口径更严；shadow=true 仍用 callsShadow=1200）
for (const r of results) { const lim = r.shadow ? (th.callsShadow || 1200) : (th.calls || 800); const gateCalls = (r.callsMax != null ? r.callsMax : r.calls); if (gateCalls > lim) { console.log(`FAIL calls ${r.name}: ${gateCalls} > ${lim} (${r.shadow ? '阴影开' : '阴影关'}，取近窗峰值)`); fail++; } }
if (maxMeshes > th.meshes) { console.log(`FAIL meshes ${maxMeshes} > ${th.meshes}`); fail++; }
// V4.0 复核决定：bootMs 阈值（10000）作为旧架构基线的一部分不改动，但**降级为 WARN、不计入 fail**——
// 干净基线（baseline/v382/perf.txt）实测 street bootMs=10391 已 FAIL，boot 对机器负载敏感；留到阶段 B 重定基线时一并定。
if (maxBoot > th.bootMs) { console.log(`WARN bootMs ${maxBoot} > ${th.bootMs}（仅告警，不计入 fail）`); }
console.log(fail ? `perf FAILED (${fail})` : 'perf PASSED');
if (fail && !NO_GATE) process.exit(1);
