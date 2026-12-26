// V4.6 C8 回归（P3-R43-1 + P3-R43-3）：
//  ① 屋顶绕序 / 俯视 A/B：固定 Math.random 种子 + 固定机位 + freeze，?pieces=1 vs ?pieces=0
//     - WB 机位 (-3900,130,1172)→(-3900,40,1170) 像素 (540,300) 必须为屋顶本色 [220,220,220]（c×0.62+0.22）
//     - on/off 全图 over8 阈值；同时用导出的 roofTriFacingUp() 覆盖三角化主分支与扇形兜底分支朝向
//  ② 真机链路：真实火箭（keys.fire）→ 楼体件减少 + 落件生成 → 件级落件全部落地静止 → restorePieces 后 live 复位且落件清零
//     + Q 冲击波波及路灯倒伏（lampsDown 增加）
// 用法：node tools/c8-regress.mjs   （环境变量 CHROME_PATH 可指定 Chrome；需先 npm run build:all）
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import puppeteer from 'puppeteer-core';
import { computeDistStamp } from './dist-stamp.mjs';
import { roofTriFacingUp } from '../src/city/cluster-geometry.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const indexHtml = path.join(root, 'dist', 'index.html');
const outDir = path.join(os.tmpdir(), 'zigong-c8-regress');
fs.mkdirSync(outDir, { recursive: true });
const CHROME = process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
function check(name, ok, detail) {
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' · ' + detail : ''}`);
  if (!ok) failed++;
}

// dist 新鲜度断言（与 smoke 同一实现）
{
  const html = fs.readFileSync(indexHtml, 'utf8');
  const m = html.match(/<meta name="zg-dist-stamp" content="([^"]+)"/);
  const want = computeDistStamp(root);
  if (!m || m[1] !== want) { console.error(`dist/index.html 过期（现有 ${m ? m[1] : '无'}，期望 ${want}）；请先运行 npm run build:all`); process.exit(2); }
}

// ---- ① 绕序纯函数 + 源码口径（主分支 + 扇形兜底分支） ----
{
  // 2D 叉积 >0 的三角法线朝 -Y，不应朝上；反序应朝上
  check('绕序函数 A=(0,0) B=(1,0) C=(0,1) 法线朝下返回 false', roofTriFacingUp(0, 0, 1, 0, 0, 1) === false);
  check('绕序函数交换两点后返回 true（法线 +Y）', roofTriFacingUp(0, 0, 0, 1, 1, 0) === true);
  // 扇形兜底：对顺/逆时针两种凸多边形轮廓，兜底按同一规则生成的三角法线都应为 +Y
  const fansUp = (contour) => {
    const cx = 0.5, cz = 0.5, n = contour.length / 2;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const ax = contour[i * 2], az = contour[i * 2 + 1], bx = contour[j * 2], bz = contour[j * 2 + 1];
      const up = roofTriFacingUp(ax, az, bx, bz, cx, cz);
      // 与 cluster-geometry.js 兜底分支同口径：up 时取 (p[i], p[j], center)，否则交换
      const A = up ? [ax, az] : [bx, bz], B = up ? [bx, bz] : [ax, az];
      const ny = -((B[0] - A[0]) * (cz - A[1]) - (B[1] - A[1]) * (cx - A[0]));
      if (ny <= 0) return false;
    }
    return true;
  };
  check('扇形兜底：顺时针轮廓全部朝上', fansUp([0, 0, 0, 1, 1, 1, 1, 0]));
  check('扇形兜底：逆时针轮廓全部朝上', fansUp([0, 0, 1, 0, 1, 1, 0, 1]));
  const src = fs.readFileSync(path.join(root, 'src', 'city', 'cluster-geometry.js'), 'utf8');
  check('源码：三角化主分支与兜底分支均使用 roofTriFacingUp', (src.match(/roofTriFacingUp\(/g) || []).length >= 3 && /if \(roofTriFacingUp\(ax, az, bx, bz, b\.cx, b\.cz\)\)/.test(src));
}

const launchArgs = ['--enable-gpu', '--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader', '--window-size=1280,720', '--hide-scrollbars', '--mute-audio', '--allow-file-access-from-files'];
const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', args: launchArgs });
const seed = () => {
  let a = 0x9e3779b9;
  Math.random = function () { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
};

// ---- ① 俯视屋顶 A/B（固定种子 + 固定机位） ----
let roofPx = null;
{
  const shot = async (pieces) => {
    const page = await browser.newPage();
    const errs = [];
    page.on('pageerror', (e) => errs.push(String(e)));
    await page.setViewport({ width: 1280, height: 720 });
    await page.evaluateOnNewDocument(seed);
    await page.goto(pathToFileURL(indexHtml).href + `?autostart=1&clean=1&time=1&nolock=1&freeze=1&cam=-3900,130,1172,-3900,40,1170&pieces=${pieces}`, { waitUntil: 'load', timeout: 60000 });
    await page.waitForFunction('window.__zgBooted === true', { timeout: 60000 });
    await page.waitForFunction('window.__zgCtl && window.__zgCtl.state.mode === "play"', { timeout: 20000 });
    const f0 = await page.evaluate(() => { const c = window.__zgCtl.perf().shadowCache; return c ? c.frames : 0; });
    await page.waitForFunction((n) => { const c = window.__zgCtl.perf().shadowCache; return !c || c.frames > n; }, { timeout: 8000 }, f0).catch(() => {});
    await sleep(700);
    const file = path.join(outDir, `roof_${pieces ? 'on' : 'off'}.png`);
    await page.screenshot({ path: file });
    await page.close();
    return { file, errs, info: await Promise.resolve(null) };
  };
  const on = await shot(1), off = await shot(0);
  const cmp = await browser.newPage();
  const A64 = fs.readFileSync(off.file).toString('base64'), B64 = fs.readFileSync(on.file).toString('base64');
  const diff = await cmp.evaluate(async (a64, b64) => {
    const load = (s) => new Promise((res) => { const im = new Image(); im.onload = () => res(im); im.src = 'data:image/png;base64,' + s; });
    const [ia, ib] = await Promise.all([load(a64), load(b64)]);
    const cv = document.createElement('canvas'); cv.width = ia.width; cv.height = ia.height; const ctx = cv.getContext('2d');
    ctx.drawImage(ia, 0, 0); const da = ctx.getImageData(0, 0, cv.width, cv.height).data;
    ctx.clearRect(0, 0, cv.width, cv.height); ctx.drawImage(ib, 0, 0); const db = ctx.getImageData(0, 0, cv.width, cv.height).data;
    let over8 = 0, over32 = 0, max = 0; const n = cv.width * cv.height;
    for (let i = 0; i < da.length; i += 4) { const d = Math.max(Math.abs(da[i] - db[i]), Math.abs(da[i + 1] - db[i + 1]), Math.abs(da[i + 2] - db[i + 2])); if (d > max) max = d; if (d > 8) over8++; if (d > 32) over32++; }
    const patch = (data, x, y) => { let r = 0, g = 0, b = 0, k = 0; for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) { const o = ((y + dy) * cv.width + (x + dx)) * 4; r += data[o]; g += data[o + 1]; b += data[o + 2]; k++; } return [Math.round(r / k), Math.round(g / k), Math.round(b / k)]; };
    return { pxOff: patch(da, 540, 300), pxOn: patch(db, 540, 300), over8, over32, max, pctOver8: +(over8 / n * 100).toFixed(3) };
  }, A64, B64);
  roofPx = diff;
  const near = (p, t, tol = 5) => p.every((v, i) => Math.abs(v - t[i]) <= tol);
  check('俯视 A/B：pieces=1 屋顶像素为屋顶本色 [220,220,220]', near(diff.pxOn, [220, 220, 220]), JSON.stringify(diff.pxOn));
  check('俯视 A/B：pieces=0 屋顶像素为屋顶本色 [220,220,220]', near(diff.pxOff, [220, 220, 220]), JSON.stringify(diff.pxOff));
  check('俯视 A/B：on/off 全图 over8 ≤ 0.5% 且 over32 ≤ 0.1%', diff.pctOver8 <= 0.5 && diff.over32 / (1280 * 720) * 100 <= 0.1, `over8=${diff.pctOver8}% over32=${diff.over32} max=${diff.max}`);
  check('俯视 A/B：无 pageerror', on.errs.length === 0 && off.errs.length === 0);
  await cmp.close();
}

// ---- ② 真机链路：火箭 → 落件静止 → 重建清件（按栋 rid）；Q → 路灯倒伏 ----
{
  const TX = -3557.8, TZ = 461;
  const page = await browser.newPage();
  const errs = [];
  page.on('pageerror', (e) => errs.push(String(e)));
  await page.setViewport({ width: 1280, height: 720 });
  await page.evaluateOnNewDocument(seed);
  await page.goto(pathToFileURL(indexHtml).href + `?autostart=1&clean=1&nolock=1&time=1&at=${TX},${TZ}`, { waitUntil: 'load', timeout: 60000 });
  await page.waitForFunction('window.__zgBooted === true', { timeout: 60000 });
  await page.waitForFunction('window.__zgCtl && window.__zgCtl.state.mode === "play"', { timeout: 30000 });
  await sleep(800);
  // 第一人称机位：楼外 20 m、0.45 楼高，正对楼心（getShotOrigin 走 camera.position）
  const setup = await page.evaluate((tx, tz) => {
    const c = window.__zgCtl;
    const info = c.pieces(tx, tz, 2)[0];
    const p = c.player.pos;
    let ox = p.x - info.cx, oz = p.z - info.cz;
    const ol = Math.hypot(ox, oz) || 1; ox /= ol; oz /= ol;
    c.state.view = 'fps';
    c.state.debugOrbit = { x: info.cx + ox * 20, y: info.baseY + info.h * 0.45, z: info.cz + oz * 20, tx: info.cx, ty: info.baseY + info.h * 0.45, tz: info.cz };
    const near = c.pieces(tx, tz, 30).filter((b) => b.rid !== info.rid).map((b) => ({ rid: b.rid, cx: b.cx, cz: b.cz, pieces: b.pieces, live: b.live, dist: b.dist }));
    return { live: info.live, rid: info.rid, alive: info.alive, near, stats: c.pieceStats() };
  }, TX, TZ);
  await sleep(800);
  await page.evaluate(() => { const c = window.__zgCtl; c.state.weapon = 1; c.state.fireCd = 0; c.keys.fire = true; });
  await sleep(90);
  await page.evaluate(() => { window.__zgCtl.keys.fire = false; });
  await sleep(650);
  const hit = await page.evaluate((tx, tz, rid) => {
    const c = window.__zgCtl;
    const near = c.pieces(tx, tz, 30).filter((b) => b.rid !== rid).map((b) => {
      const fx = c.pieceFx(b.rid);
      return { rid: b.rid, cx: b.cx, cz: b.cz, pieces: b.pieces, live: b.live, damaged: b.damaged, dist: b.dist, fx };
    });
    return { piece: c.pieces(tx, tz, 2)[0], fx: c.pieceFx(), stats: c.pieceStats(), near };
  }, TX, TZ, setup.rid);
  check('真机火箭：楼体件减少', hit.piece.live < setup.live || !hit.piece.alive, `live ${setup.live}→${hit.piece.live} alive=${hit.piece.alive}`);
  check('真机火箭：生成件级落件', hit.fx.pieces > 0, `pieces=${hit.fx.pieces}`);
  // P1-R44-1 / P3-R44-1：爆点波及同簇邻楼 → 簇重建不得复活其件级损坏
  const nbHit = hit.near.find((b) => b.damaged && b.live < b.pieces);
  const nbInit = nbHit ? setup.near.find((b) => b.rid === nbHit.rid) : null;
  check('多楼爆点：同簇邻楼被波及（件数减少且 damaged=true）', !!nbHit && !!nbInit && nbHit.fx.pieces > 0,
    nbHit ? `rid=${nbHit.rid} live ${nbInit ? nbInit.live : '?'}→${nbHit.live}/${nbHit.pieces} piecesFx=${nbHit.fx.pieces} dist=${nbHit.dist}` : 'no damaged neighbor');
  check('多楼爆点：damagedBuildings 同时计入目标楼与邻楼', hit.stats.damagedBuildings >= 2, `damagedBuildings=${hit.stats.damagedBuildings}`);
  await sleep(2100);
  const nbPersist = await page.evaluate((tx, tz, rid, nrid) => {
    const c = window.__zgCtl;
    const nb = c.pieces(tx, tz, 30).find((b) => b.rid === nrid) || null;
    return { nb, stats: c.pieceStats() };
  }, TX, TZ, setup.rid, nbHit ? nbHit.rid : -1);
  check('多楼爆点：≥2 s 后邻楼损坏保持（live 不回升、damaged 仍 true）', !!nbPersist.nb && nbPersist.nb.damaged === true && !!nbHit && nbPersist.nb.live === nbHit.live,
    nbPersist.nb ? `live=${nbPersist.nb.live}/${nbPersist.nb.pieces} damaged=${nbPersist.nb.damaged}` : 'missing');
  check('多楼爆点：≥2 s 后 pieceStats.live 不回落且 damagedBuildings 仍 ≥2', nbPersist.stats.live === hit.stats.live && nbPersist.stats.live < setup.stats.live && nbPersist.stats.damagedBuildings >= 2,
    `live ${setup.stats.live}→${hit.stats.live}→${nbPersist.stats.live} damagedBuildings ${hit.stats.damagedBuildings}→${nbPersist.stats.damagedBuildings}`);
  // 等落件全部静止（≤8 s）
  await page.waitForFunction(() => { const f = window.__zgCtl.pieceFx(); return f.pieces > 0 && f.restingPieces === f.pieces; }, { timeout: 10000 }).catch(() => {});
  const rest = await page.evaluate((tx, tz) => ({ piece: window.__zgCtl.pieces(tx, tz, 2)[0], fx: window.__zgCtl.pieceFx() }), TX, TZ);
  check('真机火箭：落件最终全部静止堆积', rest.fx.pieces > 0 && rest.fx.restingPieces === rest.fx.pieces, `restingPieces=${rest.fx.restingPieces}/${rest.fx.pieces}`);
  // 重建恢复：live 复位 + 件级落件/碎屑按 rid 清零
  const restored = await page.evaluate((tx, tz, rid, nrid) => {
    const c = window.__zgCtl;
    const r = c.restorePieces(tx, tz);
    const info = c.pieces(tx, tz, 2)[0];
    const nb = nrid >= 0 ? c.pieces(tx, tz, 30).find((b) => b.rid === nrid) || null : null;
    return { r, live: info.live, alive: info.alive, fx: c.pieceFx(rid), nb, stats: c.pieceStats() };
  }, TX, TZ, setup.rid, nbHit ? nbHit.rid : -1);
  check('重建恢复：live 复位且 alive=true', restored.r.ok && restored.live === setup.live && restored.alive === true, JSON.stringify(restored.r));
  check('重建恢复：本栋件级落件清零（按栋 rid，不受滑落距离影响）', restored.fx.pieces === 0 && restored.fx.restingPieces === 0, JSON.stringify(restored.fx));
  check('重建目标楼不误修邻楼：邻楼仍 damaged=true 且 live 不变', !!nbHit && !!restored.nb && restored.nb.damaged === true && restored.nb.live === nbHit.live && restored.stats.damagedBuildings >= 1,
    restored.nb ? `live=${restored.nb.live}/${restored.nb.pieces} damaged=${restored.nb.damaged} damagedBuildings=${restored.stats.damagedBuildings}` : 'missing');
  // 重建邻楼：其件数复位、按该栋 rid 的孤儿落件清零、damagedBuildings 归零
  const restoredNb = nbHit ? await page.evaluate((cx, cz, nrid) => {
    const c = window.__zgCtl;
    const r = c.restorePieces(cx, cz);
    const nb = c.pieces(cx, cz, 1).find((b) => b.rid === nrid) || c.pieces(cx, cz, 30).find((b) => b.rid === nrid) || null;
    return { r, nb, fx: c.pieceFx(nrid), stats: c.pieceStats() };
  }, nbHit.cx, nbHit.cz, nbHit.rid) : null;
  check('重建邻楼：rid 落件清零且 live 复位 / damaged=false', !!restoredNb && restoredNb.r.ok && restoredNb.r.rid === nbHit.rid && restoredNb.fx.pieces === 0 && restoredNb.fx.restingPieces === 0 && !!restoredNb.nb && restoredNb.nb.live === restoredNb.nb.pieces && restoredNb.nb.damaged === false && restoredNb.stats.damagedBuildings === 0,
    restoredNb ? JSON.stringify({ r: restoredNb.r, fx: restoredNb.fx, live: restoredNb.nb && restoredNb.nb.live, pieces: restoredNb.nb && restoredNb.nb.pieces, damaged: restoredNb.nb && restoredNb.nb.damaged, damagedBuildings: restoredNb.stats.damagedBuildings }) : 'n/a');
  // 街具倒伏：站到模范街区内最近路灯旁 6 m 按 Q
  const lamp = await page.evaluate(() => {
    const list = (window.__zgLamps && window.__zgLamps.list) || [];
    let best = null, bd = 1e9;
    for (const L of list) { const d = Math.hypot(L.x + 3650, L.z - 830); if (d < bd) { bd = d; best = L; } }
    if (!best) return null;
    const c = window.__zgCtl;
    c.state.debugOrbit = null;
    c.player.pos.set(best.x + 6, best.y !== undefined ? best.y + 1 : 45, best.z);
    c.player.grounded = true;
    return { x: +best.x.toFixed(1), z: +best.z.toFixed(1) };
  });
  await sleep(400);
  const before = await page.evaluate(() => ((window.__zgLamps.list || []).filter((L) => L.down).length));
  await page.evaluate(() => { window.__zgCtl.state.cooldownQ = 0; });
  await page.keyboard.press('q');
  await sleep(700);
  const after = await page.evaluate(() => ((window.__zgLamps.list || []).filter((L) => L.down).length));
  check('真机 Q：冲击波波及路灯倒伏', !!lamp && after > before, `lamp=${lamp ? lamp.x + ',' + lamp.z : 'null'} down ${before}→${after}`);
  check('真机链路无 pageerror', errs.length === 0, errs.slice(0, 2).join(' | '));
  await page.close();
}

await browser.close();
console.log(`c8-regress: ${failed ? 'FAILED' : 'PASSED'} (${failed} failures) · out=${outDir}`);
if (roofPx) console.log('roofAB=' + JSON.stringify(roofPx));
process.exit(failed ? 1 : 0);
