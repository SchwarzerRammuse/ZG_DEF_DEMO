// V4.0 A3 诊断探针：启动无头游戏，打印地标台基统计 window.__zgPlinthStat
// （含包围盒异常地标的「合并前原始构件」清单 offenders，用于排查 group 里的世界坐标构件）
// 用法：node tools/landmark-probe.mjs [--url <file>] [--only id1,id2] [--json]
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import puppeteer from 'puppeteer-core';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const arg = (k, d) => { const i = args.indexOf(k); return i >= 0 && args[i + 1] ? args[i + 1] : d; };
const DIST = arg('--url', path.resolve(__dirname, '..', 'dist', 'index.html'));
const ONLY = arg('--only', '').split(',').filter(Boolean);
const EXTRA = arg('--q', '');   // 追加查询串，例如 --q pad=runtime 做旧口径 A/B
const AS_JSON = args.includes('--json');
const CHROME = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';

const browser = await puppeteer.launch({
  executablePath: CHROME, headless: 'new',
  args: ['--enable-gpu', '--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader', '--window-size=1280,720', '--allow-file-access-from-files'],
});
const page = await browser.newPage();
await page.setViewport({ width: 1280, height: 720 });
await page.goto(pathToFileURL(DIST).href + '?autostart=1&clean=1&time=1&nolock=1' + (EXTRA ? '&' + EXTRA : ''), { waitUntil: 'load', timeout: 120000 });
await page.waitForFunction('window.__zgBooted === true', { timeout: 120000 });
const stat = await page.evaluate(() => ({ pads: window.__zgPads, mode: window.__zgPadMode, plinth: window.__zgPlinthStat || [] }));
await browser.close();

const rows = stat.plinth.filter((r) => !ONLY.length || ONLY.includes(r.id));
if (AS_JSON) {
  console.log(JSON.stringify({ mode: stat.mode, pads: stat.pads, rows }, null, 2));
} else {
  console.log(`padMode=${stat.mode}  __zgPads=${JSON.stringify(stat.pads)}`);
  for (const r of rows) {
    console.log(`${r.id.padEnd(13)} raw ${r.rawW}×${r.rawD}  cap ${r.cap}  used ${r.w}×${r.d}  terr ${r.terrMin}..${r.terrMax}  top ${r.top} bottom ${r.bottom} hgt ${r.hgt}  placeY ${r.placeY}  plinth=${r.plinth} manual=${r.manual} outlier=${r.bboxOutlier}`);
    if (r.fullRange) console.log(`    全范围地形 ${r.fullRange.terrMin}..${r.fullRange.terrMax}（落位 ${r.fullRange.placeY}）→ 最大悬空 ${r.fullRange.floatMaxM} m / 最大被埋 ${r.fullRange.buryMaxM} m；台地与门禁口径之外的模型面积约 ${r.fullRange.outsideCapPct}%`);
    if (r.offenders && r.offenders.length) {
      for (const o of r.offenders) console.log(`    offender: ext=${o.ext} center=(${o.cx},${o.cz}) pos=(${o.pos.join(',')}) type=${o.type}${o.instanced ? '(instanced)' : ''} mat=${o.mat} parent=${o.parent} name="${o.name}"`);
    }
  }
}
if (process.env.ZG_PROBE_OUT) fs.writeFileSync(process.env.ZG_PROBE_OUT, JSON.stringify({ mode: stat.mode, pads: stat.pads, rows }, null, 2));
