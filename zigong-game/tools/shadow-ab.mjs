// V4.0 B1：跨构建 A/B 画面回归工具（R14 P2-3 / R15 首检挂账）
// 用法：node tools/shadow-ab.mjs --a <distDirA> --b <distDirB> [--out <pngDir>] [--views spawn_day,oldstreet_day,spawn_dusk,spawn_night]
// 口径：4 个固定机位 + freeze=1 + 固定 Math.random 种子 + 1280×720；输出每机位 max/mean/over8 像素差与 pageerror 数。
// 可选 --gate：按 A6-2 容差判定（errs=0 且 meanAbs<=2.0 / max<=130 / pctOver8<=7.0% / pctOver32<=0.3%）。
// R27 P3-1：容差 gate 只适用于「同内容」A/B（A/B 的 data.js 签名一致）；数据内容不同的跨版本 A/B（如 r128→r180、A7 建筑数据变更）
// 会因画面内容不同必然 FAIL，本工具自动判 gate N/A 并提示改用同内容自比基线或人工目检，不再误报失败。
// r180 同内容自比基线：A=B=dist 时四机位 meanAbs=0、over8=0、over32=0（max 允许单像素 1 LSB 浮动）。
// 典型：node tools/shadow-ab.mjs --a ../.workbuddy/tmp/pre_b1 --b dist   （或自建 A=旧提交 dist、B=当前 dist）
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';
import puppeteer from 'puppeteer-core';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const args = process.argv.slice(2);
const arg = (k, d) => { const i = args.indexOf(k); return i >= 0 && args[i + 1] ? args[i + 1] : d; };
const A = arg('--a', '');
const B = arg('--b', '');
if (!A || !B) {
  console.log('用法: node tools/shadow-ab.mjs --a <旧 dist 目录/ index.html> --b <新 dist 目录/ index.html> [--out <png 目录>] [--views name1,name2]');
  process.exit(1);
}
const outDir = path.resolve(arg('--out', path.join(os.tmpdir(), 'zigong-shadow-ab')));
fs.mkdirSync(outDir, { recursive: true });
const CHROME = process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const VIEWS = {
  spawn_day: 'autostart=1&clean=1&time=1&nolock=1&freeze=1',
  oldstreet_day: 'autostart=1&clean=1&time=1&nolock=1&freeze=1&cam=-3560,30,1080,-3500,3,1235',
  cldmuseum_orbit_day: 'autostart=1&clean=1&time=1&nolock=1&freeze=1&orbit=cldmuseum,70,32,90,8',
  spawn_dusk: 'autostart=1&clean=1&time=0&nolock=1&freeze=1',
  spawn_night: 'autostart=1&clean=1&time=2&nolock=1&freeze=1',
};
// R17 冻结：默认 4 机位 = spawn_day / oldstreet_day / spawn_dusk / spawn_night（cldmuseum_orbit_day 可选）
const viewNames = arg('--views', 'spawn_day,oldstreet_day,spawn_dusk,spawn_night').split(',').filter(Boolean);
const resolveIndex = (p) => { const abs = path.resolve(p); return fs.existsSync(abs) && fs.statSync(abs).isDirectory() ? path.join(abs, 'index.html') : abs; };
const indexA = resolveIndex(A), indexB = resolveIndex(B);
for (const f of [indexA, indexB]) if (!fs.existsSync(f)) { console.error('找不到 A/B 入口: ' + f); process.exit(1); }
// 内容签名：dist 取 data.js（同内容不同代码仍用同一容差 gate）；单文件无 data.js 时退回整文件哈希
const contentSig = (indexFile) => {
  const dataFile = path.join(path.dirname(indexFile), 'data.js');
  const buf = fs.existsSync(dataFile) ? fs.readFileSync(dataFile) : fs.readFileSync(indexFile);
  return crypto.createHash('sha256').update(buf).digest('hex').slice(0, 16);
};
const sigA = contentSig(indexA), sigB = contentSig(indexB), sameContent = sigA === sigB;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const browser = await puppeteer.launch({
  executablePath: CHROME, headless: 'new',
  args: ['--enable-gpu', '--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader', '--window-size=1280,720', '--allow-file-access-from-files'],
});
const cmp = await browser.newPage();
async function shot(indexFile, qs, out) {
  const page = await browser.newPage();
  const errs = [];
  page.on('pageerror', (e) => errs.push(String(e)));
  await page.setViewport({ width: 1280, height: 720 });
  await page.evaluateOnNewDocument(() => {
    let a = 0x9e3779b9;
    Math.random = function () { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  });
  await page.bringToFront();
  await page.goto(pathToFileURL(indexFile).href + '?' + qs, { waitUntil: 'load', timeout: 60000 });
  await page.waitForFunction('window.__zgBooted === true', { timeout: 60000 });
  await page.waitForFunction('window.__zgCtl && window.__zgCtl.state.mode === "play"', { timeout: 20000 });
  // R16 P3-1：等首帧阴影缓存至少推进一帧再截图，避免截到 start 首帧造成假差异
  const frames0 = await page.evaluate(() => { const c = window.__zgCtl.perf().shadowCache; return c ? c.frames : 0; });
  await page.waitForFunction((n) => { const c = window.__zgCtl.perf().shadowCache; return !c || c.frames > n; }, { timeout: 8000 }, frames0).catch(() => {});
  await sleep(600);
  await page.screenshot({ path: out });
  await page.close();
  return errs;
}
let maxAll = 0;
const rows = [];
for (const name of viewNames) {
  const qs = VIEWS[name];
  if (!qs) { console.error('未知机位: ' + name); continue; }
  const pa = path.join(outDir, `a_${name}.png`), pb = path.join(outDir, `b_${name}.png`);
  const ea = await shot(indexA, qs, pa);
  const eb = await shot(indexB, qs, pb);
  const A64 = fs.readFileSync(pa).toString('base64'), B64 = fs.readFileSync(pb).toString('base64');
  const diff = await cmp.evaluate(async (a64, b64) => {
    const load = (s) => new Promise((res, rej) => { const im = new Image(); im.onload = () => res(im); im.onerror = rej; im.src = 'data:image/png;base64,' + s; });
    const [ia, ib] = await Promise.all([load(a64), load(b64)]);
    const cv = document.createElement('canvas'); cv.width = ia.width; cv.height = ia.height; const ctx = cv.getContext('2d');
    ctx.drawImage(ia, 0, 0); const da = ctx.getImageData(0, 0, cv.width, cv.height).data;
    ctx.clearRect(0, 0, cv.width, cv.height); ctx.drawImage(ib, 0, 0); const db = ctx.getImageData(0, 0, cv.width, cv.height).data;
    let sum = 0, max = 0, over8 = 0, over32 = 0; const n = cv.width * cv.height;
    for (let i = 0; i < da.length; i += 4) {
      const d = Math.max(Math.abs(da[i] - db[i]), Math.abs(da[i + 1] - db[i + 1]), Math.abs(da[i + 2] - db[i + 2]));
      sum += d; if (d > max) max = d; if (d > 8) over8++; if (d > 32) over32++;
    }
    return { meanAbs: +(sum / n).toFixed(4), max, over8, over32, px: n, pctOver8: +(over8 / n * 100).toFixed(3) };
  }, A64, B64);
  maxAll = Math.max(maxAll, diff.max);
  rows.push({ view: name, ...diff, errsA: ea.length, errsB: eb.length });
  console.log(`${name.padEnd(20)} max=${diff.max} mean=${diff.meanAbs} over8=${diff.over8} (${diff.pctOver8}%) over32=${diff.over32} errs=${ea.length}/${eb.length}`);
}
await browser.close();
console.log(JSON.stringify({ a: indexA, b: indexB, outDir, maxDiff: maxAll, views: rows }, null, 1));
let fail = 0;
if (rows.some((r) => r.errsA || r.errsB)) fail++;
if (args.includes('--gate')) {
  if (!sameContent) {
    console.log(`shadow-ab gate N/A：A/B 数据内容签名不同（A=${sigA} / B=${sigB}），跨内容容差 gate 不适用；请改用同内容自比基线或人工目检。`);
  } else {
  const TOL = { meanAbs: 2.0, max: 130, pctOver8: 7.0, pctOver32: 0.3 };
  for (const r of rows) {
    const pctOver32 = +(r.over32 / r.px * 100).toFixed(3);
    const ok = r.meanAbs <= TOL.meanAbs && r.max <= TOL.max && r.pctOver8 <= TOL.pctOver8 && pctOver32 <= TOL.pctOver32;
    console.log(`  ${ok ? 'PASS' : 'FAIL'} ${r.view.padEnd(20)} mean=${r.meanAbs} max=${r.max} over8=${r.pctOver8}% over32=${pctOver32}%`);
    if (!ok) fail++;
  }
  console.log(fail ? 'shadow-ab gate FAILED' : `shadow-ab gate PASSED（同内容签名 ${sigA}；容差 gate）`);
  }
}
if (fail) process.exit(1);
