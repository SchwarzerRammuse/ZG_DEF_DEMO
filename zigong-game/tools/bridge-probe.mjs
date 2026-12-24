// V4.0 P0-1 诊断探针：无头启动游戏，打印桥面净空 / 被埋统计 window.__zgBridges.stat
// 用法：node tools/bridge-probe.mjs [--url <file>] [--json] [--q extra]
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import puppeteer from 'puppeteer-core';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const arg = (k, d) => { const i = args.indexOf(k); return i >= 0 && args[i + 1] ? args[i + 1] : d; };
const DIST = arg('--url', path.resolve(__dirname, '..', 'dist', 'index.html'));
const EXTRA = arg('--q', '');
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
const stat = await page.evaluate(() => window.__zgBridges || null);
await browser.close();

if (AS_JSON) { console.log(JSON.stringify(stat, null, 2)); process.exit(0); }
const S = stat && stat.stat;
if (!S) { console.log('window.__zgBridges.stat 不存在（dist 未重建？）'); process.exit(2); }
console.log(`可建桥 ${S.ways} 条（跳过过短 ${S.skippedShort} 条，采样 ${S.samples} 点）mode=${S.mode || 'absolute'}`);
console.log(`  相对地形抬升：抬升 ${S.liftedWays} 条，最大抬升 ${S.maxLiftM} m；跨山脊疑似误标（needLift>5 m，未抬升、单独判定）${S.humpSuspect} 条`);
console.log(`  主跨段：被埋 ${S.spanBuried} 条 / 净空 <0.5 m ${S.spanLow} 条；主跨最小净空 ${S.spanMinClearM} m（${S.spanMinClearName}）；主跨最大被埋 ${S.spanMaxBuryM} m（${S.spanMaxBuryName}）`);
console.log(`  中跨点：被埋 ${S.midBuried} 条 / 净空 <0.5 m ${S.midLow} 条`);
console.log(`  全线（含贴地引道）：有点被埋 ${S.buriedWays} 条 / 有点净空 <0.5 m ${S.zeroWays} 条；最小净空 ${S.minClearM} m（${S.minClearName}）；最大被埋 ${S.maxBuryM} m（${S.maxBuryName}）`);
for (const h of (S.humpSuspects || [])) console.log(`  跨山脊疑似  ${h.n}（${h.x},${h.z}）L=${h.L} m c=${h.c} w=${h.w}：两端地形 ${h.eA}/${h.eB} m，需抬升 ${h.needLift} m（>5 m 阈值），主跨最小净空 ${h.spanMinCl} m`);
for (const b of (S.midBuriedList || []).slice(0, 15)) console.log(`  中跨被埋  ${b.n}（${b.x},${b.z}）L=${b.L} m c=${b.c} w=${b.w}：中跨桥面 ${b.midDy} m / 中跨地形 ${b.midTy} m → 净空 ${b.midCl} m，全线最大被埋 ${b.maxBury} m`);
if ((S.midBuriedList || []).length > 15) console.log(`  …… 另 ${S.midBuriedList.length - 15} 条用 --json 查看`);
if (process.env.ZG_PROBE_OUT) fs.writeFileSync(process.env.ZG_PROBE_OUT, JSON.stringify(stat, null, 2));