// V4.5 B4：material-id 分派骨架回归探针（离线表自检 + 无头真实场景 ID pass 精确回读/直方图断言）
// 用法：node tools/material-id-probe.mjs [--url <index.html>] [--q high]
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import puppeteer from 'puppeteer-core';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const args = process.argv.slice(2);
const arg = (k, d) => { const i = args.indexOf(k); return i >= 0 && args[i + 1] ? args[i + 1] : d; };
const DIST = arg('--url', path.resolve(root, 'dist', 'index.html'));
const Q = arg('--q', 'high');
const CHROME = process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe';

const EXPECT = { URBAN_PAVE: 2, WALK: 4, FACADE: 21, ROOF: 22, LANDMARK: 23, SCENERY: 24 };
function fail(msg) { console.error('MATERIAL ID FAIL: ' + msg); process.exit(1); }
if (!fs.existsSync(DIST)) fail('找不到入口 ' + DIST);

// 2) 真实场景：渲染 ID pass → 直方图必须含核心表面 ID；readAt 必须与直方图一致；无 pageerror/console error
const browser = await puppeteer.launch({
  executablePath: CHROME, headless: 'new',
  args: ['--enable-gpu', '--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader', '--window-size=1280,720', '--allow-file-access-from-files'],
});
try {
  const page = await browser.newPage();
  await page.setViewport({ width: 1280, height: 720 });
  const errs = [];
  page.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errs.push('console.error: ' + m.text()); });
  await page.goto(pathToFileURL(DIST).href + `?autostart=1&clean=1&time=1&q=${Q}&nolock=1`, { waitUntil: 'load', timeout: 60000 });
  await page.waitForFunction('window.__zgBooted === true', { timeout: 90000 });
  await new Promise((r) => setTimeout(r, 1200));
  const res = await page.evaluate(() => {
    const m = window.__zgCtl.materialId;
    const round = [[11, 0], [42, 0], [77, 0], [m.ids.FACADE, 65535], [254, 1234]].map(([id, part]) => { const e = m.encode(id, part); const d = m.decode(e[0], e[1], e[2]); return d.id === id && d.partId === part; });
    const info = m.render();
    const hist = m.histogram();
    const samples = [[640, 100], [640, 360], [320, 600]].map(([x, y]) => m.readAt(x, y));
    return { info, hist, samples, ids: m.ids, round };
  });
  if (errs.length) fail('页面错误：' + errs.slice(0, 5).join(' | '));
  if (!res.round.every(Boolean)) fail('ID 编解码往返失败：' + JSON.stringify(res.round));
  for (const [k, v] of Object.entries(EXPECT)) if (res.ids[k] !== v) fail(`ID 表漂移：${k}=${res.ids[k]}，期望 ${v}`);
  if (!res.info || !res.info.rendered || !(res.hist.total > 0)) fail('ID pass 未产生像素：' + JSON.stringify(res.info));
  const need = [EXPECT.FACADE, EXPECT.ROOF, EXPECT.URBAN_PAVE, EXPECT.WALK, EXPECT.LANDMARK, EXPECT.SCENERY];
  for (const id of need) if (!(res.hist.ids[id] > 0)) fail(`直方图缺少核心 ID ${id}（现有 ${JSON.stringify(res.hist.ids)}）`);
  const hasRoad = Object.keys(res.hist.ids).some((k) => Number(k) >= 11 && Number(k) <= 15);
  if (!hasRoad) fail('直方图缺少道路 ID（11..15）：' + JSON.stringify(res.hist.ids));
  for (const s of res.samples) {
    if (s.id > 0 && !(res.hist.ids[s.id] > 0)) fail(`readAt(${s.x},${s.y}) 回读 ID ${s.id} 不在直方图中`);
  }
  console.log(`MATERIAL ID OK: ${res.info.w}x${res.info.h}, swapped=${res.info.swapped}/${res.info.objects}, ms=${res.info.ms}, pixels=${res.hist.total}`);
  console.log('  histogram:', JSON.stringify(res.hist.ids));
  console.log('  samples:', res.samples.map((s) => `${s.x},${s.y}=${s.id}`).join(' '));
} finally {
  await browser.close();
}
