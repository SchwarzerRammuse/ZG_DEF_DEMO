// V3.8.2 S1：贴地贴图闪烁（深度冲突 / 层间穿插）量化探针 v2
//
// v1 的问题：固定机位 + 动态场景，相邻帧差分里绝大部分是车流/行人/水面/云的动画噪声，
//            无法区分「深度冲突闪烁」和「正常动画」，改前/改后对比失去意义。
// v2 做法：
//   1) URL 加 &freeze=1 —— 游戏内冻结全部动态内容（车流/行人/水面/云/时间/环境光）；
//   2) 相邻帧之间给相机施加亚像素级微抖动（1~1.5 cm），复现真实使用中「转视角时贴图闪」的情形；
//   3) 只统计「平坦区」内的变化像素：某像素在上一帧 3×3 邻域内亮度极差 ≤ --sth 才计入，
//      这样正常几何边缘因视差产生的亚像素位移不会被算作闪烁；
//   4) 同一页面会话内做 A/B：layers=ON + near/far=1/12000（S1 生效）对比
//      layers=OFF + near/far=0.25/26000（S1 关闭），直接量化 S1 深度包的收益。
//
// 用法：node tools/check-flicker.mjs [--frames 5] [--q low|mid|high] [--th 16] [--sth 20]
//                                    [--out tools/flicker-result.json] [--only name1,name2] [--noab]
import puppeteer from 'puppeteer-core';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const argv = process.argv.slice(2);
const arg = (k, d) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; };
const has = (k) => argv.includes(k);
const FRAMES = +arg('--frames', 5);
const QUAL = arg('--q', '');
const OUT = path.resolve(root, arg('--out', 'tools/flicker-result.json'));
const TH = +arg('--th', 16);          // 相邻帧单通道差值阈值
const STH = +arg('--sth', 20);        // 平坦区判定：上一帧 3×3 亮度极差上限
const ONLY = arg('--only', '').split(',').filter(Boolean);
const AB = !has('--noab');
// 探针组合：on=S1全开；off=S1全关；layers=仅分层；clip=仅 near/far；用于拆分归因
const PASS_DEF = { on: { layers: true, near: 1.0, far: 12000 }, off: { layers: false, near: 0.25, far: 26000 }, layers: { layers: true, near: 0.25, far: 26000 }, clip: { layers: false, near: 1.0, far: 12000 } };
const PASSES = arg('--passes', AB ? 'on,off' : 'on').split(',').filter((p) => PASS_DEF[p]);
const BASE = 'autostart=1&clean=1&time=1&nolock=1&freeze=1';
const EXTRA = arg('--extra', '');   // 追加的调试参数，用于归因（如 --extra pad=0 / --extra conform=0）

// 相机微抖动序列（米）。亚像素级：30 m 处约 0.3~0.5 px 视差。
const JIT = [[0, 0, 0], [0.015, 0.008, 0.010], [-0.015, 0.008, -0.010], [0.010, -0.008, 0.015], [-0.010, -0.008, -0.015]];

const SHOTS = [
  { name: 'trench_redzone', q: 'cam=-3700,45,2500,-3300,0,2500' },      // 红圈 (-3500,2500) 剖面夹槽
  { name: 'gongjing', q: 'orbit=gongjing,70,32,90,8' },                 // 贡井老街
  { name: 'aiye', q: 'orbit=aiye,60,35,70,8' },                          // 艾叶古镇
  { name: 'oldstreet', q: 'cam=-3560,30,1080,-3500,3,1235' },            // 自流井老街街角
  { name: 'caideng', q: 'orbit=caideng,90,40,120,8' },                   // 彩灯公园
  { name: 'wangyemiao', q: 'orbit=wangyemiao,70,32,90,8' },              // 王爷庙河岸
  { name: 'far_city', q: 'cam=-3000,220,1500,-1500,0,3000' },            // 远景（远处深度冲突最明显）
].filter((s) => !ONLY.length || ONLY.includes(s.name));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const browser = await puppeteer.launch({
  executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  headless: 'new',
  args: ['--enable-gpu', '--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader',
    '--window-size=1280,720', '--allow-file-access-from-files', '--autoplay-policy=no-user-gesture-required'],
});
const page = await browser.newPage();
await page.setViewport({ width: 1280, height: 720 });
const url = pathToFileURL(path.join(root, 'dist/index.html')).href;

// 相邻帧差分：只统计平坦区（上一帧 3×3 亮度极差 ≤ sth）内的变化像素
const diffInPage = async (a, b) => page.evaluate(async (A, B, th, sth) => {
  const load = (b64) => new Promise((res, rej) => { const im = new Image(); im.onload = () => res(im); im.onerror = rej; im.src = 'data:image/png;base64,' + b64; });
  const [ia, ib] = await Promise.all([load(A), load(B)]);
  const W = ia.width, H = ia.height;
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const cx = cv.getContext('2d', { willReadFrequently: true });
  cx.drawImage(ia, 0, 0); const da = cx.getImageData(0, 0, W, H).data;
  cx.clearRect(0, 0, W, H); cx.drawImage(ib, 0, 0); const db = cx.getImageData(0, 0, W, H).data;
  const lum = (d, i) => d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114;
  const g0 = Math.floor(H * 0.35);
  let flat = 0, flatG = 0, chg = 0, chgG = 0, rawChg = 0;
  for (let y = 1; y < H - 1; y++) {
    for (let x = 1; x < W - 1; x++) {
      const i = (y * W + x) * 4;
      const d = Math.max(Math.abs(da[i] - db[i]), Math.abs(da[i + 1] - db[i + 1]), Math.abs(da[i + 2] - db[i + 2]));
      if (d > th) rawChg++;
      let mn = 1e9, mx = -1e9;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const v = lum(da, ((y + dy) * W + (x + dx)) * 4);
        if (v < mn) mn = v; if (v > mx) mx = v;
      }
      if (mx - mn > sth) continue;
      flat++; if (y >= g0) flatG++;
      if (d > th) { chg++; if (y >= g0) chgG++; }
    }
  }
  return { flat: chg / Math.max(1, flat), flatG: chgG / Math.max(1, flatG), raw: rawChg / (W * H), flatPct: flat / (W * H) };
}, a, b, TH, STH);

const results = [];
for (const sh of SHOTS) {
  const t0 = Date.now();
  await page.goto(`${url}?${BASE}${QUAL ? '&q=' + QUAL : ''}${EXTRA ? '&' + EXTRA : ''}&${sh.q}`, { waitUntil: 'load', timeout: 60000 });
  await page.waitForFunction('window.__zgBooted === true', { timeout: 90000 });
  await sleep(1500);
  const passes = PASSES;
  const row = { name: sh.name, q: sh.q, frames: FRAMES, ms: 0 };
  for (const pass of passes) {
    await page.evaluate((cfg) => {
      window.__zgCtl.layers(cfg.layers);
      window.__zgCtl.clip(cfg.near, cfg.far);
    }, PASS_DEF[pass]);
    await sleep(700);
    const frames = [];
    for (let i = 0; i < FRAMES; i++) {
      const j = JIT[i % JIT.length];
      await page.evaluate((jx, jy, jz) => window.__zgCtl.jitter(jx, jy, jz), j[0], j[1], j[2]);
      await sleep(160);
      frames.push(await page.screenshot({ encoding: 'base64' }));
    }
    const pairs = [];
    for (let i = 1; i < frames.length; i++) pairs.push(await diffInPage(frames[i - 1], frames[i]));
    const mean = (k) => pairs.reduce((s, p) => s + p[k], 0) / pairs.length;
    const max = (k) => Math.max(...pairs.map((p) => p[k]));
    row[pass] = {
      flatMean: +(mean('flat') * 100).toFixed(4), flatMax: +(max('flat') * 100).toFixed(4),
      flatGroundMean: +(mean('flatG') * 100).toFixed(4), flatGroundMax: +(max('flatG') * 100).toFixed(4),
      rawMean: +(mean('raw') * 100).toFixed(4), flatAreaPct: +(mean('flatPct') * 100).toFixed(1),
    };
    await page.evaluate(() => window.__zgCtl.jitter(null));
  }
  if (row.on && row.off) {
    const a = row.on.flatGroundMean, b = row.off.flatGroundMean;
    row.gainGround = b > 0 ? +(((b - a) / b) * 100).toFixed(1) : null;
  }
  row.ms = Date.now() - t0;
  results.push(row);
  console.log(`${row.name.padEnd(16)} ` + passes.map((p) => `${p}: 地面 ${row[p].flatGroundMean}%/全帧 ${row[p].flatMean}%`).join('  ') +
    `  | 平坦区 ${row[passes[0]].flatAreaPct}%`);
}
const gpu = await page.evaluate(() => window.__zgGPU || '');
const info = await page.evaluate(() => (window.__zgCtl && window.__zgCtl.perf ? window.__zgCtl.perf() : null));
await browser.close();
const out = {
  date: new Date().toISOString(), version: 'v2', threshold: TH, smoothThreshold: STH, frames: FRAMES,
  method: 'freeze=1 + 相机亚像素微抖动 + 仅统计平坦区(上一帧3x3亮度极差<=sth)内的相邻帧变化像素；on=S1生效(layers+near1/far12000) off=S1关闭',
  gpu, perf: info && { calls: info.calls, tris: info.tris, meshes: info.meshes, quality: info.quality }, results,
};
fs.writeFileSync(OUT, JSON.stringify(out, null, 2));
console.log(`GPU: ${gpu}`);
console.log(`写入 ${path.relative(root, OUT)}`);
