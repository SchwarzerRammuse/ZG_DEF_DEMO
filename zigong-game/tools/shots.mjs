// 预览截图工具：用本机 Chrome（puppeteer-core，无头）按机位批量出图，供人工核对画面。
// 用法：node tools/shots.mjs [--prefix preview_v382] [--only a,b] [--time 1] [--q high] [--wait 2500]
// 机位表见下方 VIEWS；输出到 zigong-game/ 目录（<prefix>_<name>.png）。
// 注意：URL 一律带 &nolock=1（无头环境不锁系统鼠标，见 skills/zigong-build-verify/SKILL.md）。
import puppeteer from 'puppeteer-core';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const argv = process.argv.slice(2);
const arg = (k, d) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; };
const PREFIX = arg('--prefix', 'preview');
const ONLY = arg('--only', '').split(',').filter(Boolean);
const TIME = arg('--time', '1');
const QUAL = arg('--q', '');
const WAIT = +arg('--wait', 2500);
const BASE = 'autostart=1&clean=1&nolock=1';

const VIEWS = [
  { name: 'overview', q: 'cam=-3000,260,1500,-3200,0,2600' },       // 红圈片区俯视
  { name: 'river', q: 'orbit=wangyemiao,70,32,90,8' },              // 王爷庙河湾
  { name: 'oldstreet', q: 'cam=-3560,30,1080,-3500,3,1235' },       // 自流井老街街角
  { name: 'caideng', q: 'orbit=caideng,90,40,120,8' },              // 彩灯公园
  { name: 'gongjing', q: 'orbit=gongjing,70,32,90,8' },             // 贡井老街
  { name: 'trench', q: 'cam=-3700,45,2500,-3300,0,2500' },          // 红圈剖面夹槽（坡地）
  { name: 'far', q: 'cam=-3000,220,1500,-1500,0,3000' },            // 远景
].filter((v) => !ONLY.length || ONLY.includes(v.name));

const browser = await puppeteer.launch({
  executablePath: process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  headless: 'new',
  args: ['--enable-gpu', '--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader',
    '--window-size=1280,720', '--hide-scrollbars', '--allow-file-access-from-files'],
});
const page = await browser.newPage();
await page.setViewport({ width: 1280, height: 720 });
const url = pathToFileURL(path.join(root, 'dist/index.html')).href;
for (const v of VIEWS) {
  await page.goto(`${url}?${BASE}&time=${TIME}${QUAL ? '&q=' + QUAL : ''}&${v.q}`, { waitUntil: 'load', timeout: 60000 });
  await page.waitForFunction('window.__zgBooted === true', { timeout: 90000 });
  await new Promise((r) => setTimeout(r, WAIT));
  const out = path.join(root, `${PREFIX}_${v.name}.png`);
  await page.screenshot({ path: out });
  console.log(`shot ${path.relative(root, out)}`);
}
await browser.close();
