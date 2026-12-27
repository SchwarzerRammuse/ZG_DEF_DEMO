// 冒烟测试：用本机 Chrome（puppeteer-core 驱动，不额外下载浏览器）打开两种构建产物，
// 校验启动完成、无控制台报错/未捕获异常，并跑一次爆炸测试用例。
// 用法：node tools/smoke.mjs   （环境变量 CHROME_PATH 可指定 Chrome 可执行文件）
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import puppeteer from 'puppeteer-core';
import { computeDistStamp } from './dist-stamp.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const repoRoot = path.resolve(root, '..');
// R22 P2-2 / R24 P3-R24-3：dist 新鲜度断言（单一实现 tools/dist-stamp.mjs）

function findChrome() {
  const cands = [
    process.env.CHROME_PATH,
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
    path.join(process.env.LOCALAPPDATA || '', 'Google/Chrome/Application/chrome.exe'),
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
    '/usr/bin/google-chrome',
    '/usr/bin/google-chrome-stable',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  ].filter(Boolean);
  for (const c of cands) if (fs.existsSync(c)) return c;
  throw new Error('未找到 Chrome/Edge，可用环境变量 CHROME_PATH 指定');
}

const chromePath = findChrome();
const isLinuxCI = process.platform === 'linux';
const args = [
  '--headless=new',
  '--window-size=1280,720',
  '--hide-scrollbars',
  '--mute-audio',
  '--no-first-run',
  '--disable-extensions',
  '--disable-background-networking',
  '--no-sandbox',
  '--disable-dev-shm-usage',
];
if (isLinuxCI) args.push('--enable-unsafe-swiftshader', '--use-angle=swiftshader');

const cases = [
  {
    name: '单文件离线版 · 启动',
    url: pathToFileURL(path.join(repoRoot, '守护盐都.html')).href + '?x=1&nolock=1',
    waitFor: () => window.__zgBooted === true,
  },
  {
    name: '静态站点版 · 启动 + 爆炸',
    url: pathToFileURL(path.join(root, 'dist/index.html')).href + '?autostart=1&time=1&test=boom&nolock=1',
    waitFor: () => window.__zgBooted === true && window.__zgTestOk === 'boom',
  },
  {
    // R10 返工：交互回归（静音 / 长按 E 重建 / 层序探针）
    name: '静态站点版 · 交互回归',
    url: pathToFileURL(path.join(root, 'dist/index.html')).href + '?autostart=1&nolock=1',
    waitFor: () => window.__zgBooted === true && window.__zgCtl && window.__zgCtl.state.mode === 'play',
    run: async (page) => {
      await page.click('#btnMute');
      await page.click('#btnMute');
      await page.keyboard.down('KeyE');
      await new Promise((r) => setTimeout(r, 1200));
      await page.keyboard.up('KeyE');
      const layers = await page.evaluate(() => window.__zgCtl.layers(true));
      const layersOff = await page.evaluate(() => window.__zgCtl.layers(false));
      if (!(layers > 0) || layers !== layersOff) throw new Error(`layers() 异常: ${layers}/${layersOff}`);
      const sc = await page.evaluate(() => window.__zgCtl.perf().shadowCache);
      if (!sc || !sc.enabled || sc.autoUpdate) throw new Error(`B3 阴影缓存未启用: ${JSON.stringify(sc)}`);
      if (!(sc.frames > 0) || !(sc.updates > 0) || !(sc.updates < sc.frames)) throw new Error(`B3 阴影缓存刷新计数异常: ${JSON.stringify(sc)}`);
      // V4.0 B1：车辆批次化 + updateRange 局部上传断言
      const b1 = await page.evaluate(() => {
        const p = window.__zgCtl.perf();
        const cb = window.__zgCtl.carBatches();
        const wb = cb.batches.find((b) => b.name === 'car:wheels');
        const bb = window.__zgCtl.buildingBatches();
        const si = window.__zgCtl.spatialIndex();
        const fa = window.__zgCtl.frustumAudit();
        return { meshes: p.meshes, carMeshes: p.carMeshes, inst: p.inst, total: cb.totalBatches, wheel: wb, bb, si, fa };
      });
      if (!(b1.total >= 22) || b1.total > 26 || !b1.wheel || b1.wheel.count !== b1.wheel.allocated || !(b1.wheel.capacity >= b1.wheel.count)) throw new Error(`B1 车辆批次异常: ${JSON.stringify(b1.wheel || b1.total)}`);
      // 阈值按公司机实测留 15–20% 余量（meshes 1183 / carMeshes 0 / inst 33）；意图是防止车辆或车灯退回逐车 Mesh
      if (!(b1.meshes < 1400) || !(b1.carMeshes < 40) || !(b1.inst >= 30)) throw new Error(`B1 车辆 Mesh 未收敛: ${JSON.stringify({ meshes: b1.meshes, carMeshes: b1.carMeshes, inst: b1.inst })}`);
      if (!b1.wheel.lastRange || !(b1.wheel.lastRange.count > 0) || !(b1.wheel.lastRange.count < b1.wheel.count)) throw new Error(`B1 车轮批次未做局部上传: ${JSON.stringify(b1.wheel)}`);
      // V4.0 B1：建筑基础 tile（72 m cell 分桶，1440 m tile 合并）+ A4 空间索引/frustumCulled 审计
      if (!b1.bb || b1.bb.cellSize !== 72 || !(b1.bb.baseTiles > 0) || !(b1.bb.baseTiles <= 100) || !(b1.bb.baseMeshes <= 200) || !(b1.bb.baseTris > 600000)) throw new Error(`B1 建筑批次异常: ${JSON.stringify(b1.bb)}`);
      if (b1.bb.hiddenBuildings !== 0 || b1.bb.overlayMeshes !== 0) throw new Error(`B1 初始隐藏/overlay 非零: ${JSON.stringify(b1.bb)}`);
      if (!b1.si || b1.si.cellSize !== 72 || !(b1.si.cells > 3000) || b1.si.buildings < 9000 || b1.si.tris !== b1.bb.baseTris) throw new Error(`A4 空间索引异常: ${JSON.stringify(b1.si)}`);
      if (!b1.fa || !(b1.fa.culled > 0) || !(b1.fa.unculled > 0) || !(b1.fa.unculledGroups.length > 0)) throw new Error(`A4 frustumCulled 审计异常: ${JSON.stringify(b1.fa)}`);
      const beforeUpd = sc.updates, timeBefore = (sc.byReason && sc.byReason.time) || 0;
      await page.evaluate(() => document.getElementById('btnPauseTime').click());
      try {
        await page.waitForFunction((bu, tb) => { const c = window.__zgCtl.perf().shadowCache; return c.updates > bu && ((c.byReason && c.byReason.time) || 0) > tb; }, { timeout: 1500 }, beforeUpd, timeBefore);
      } catch (e) {
        const after = await page.evaluate(() => window.__zgCtl.perf().shadowCache);
        throw new Error(`B3 时间脏标记未触发刷新: before=${beforeUpd}/${timeBefore} after=${JSON.stringify(after)}`);
      }
    },
  },
  {
    // V4.0 B1：车辆批次化后进车驾驶回归（车身/车轮/尾灯走代理 → InstancedMesh 同步）
    name: '静态站点版 · 车辆批次',
    url: pathToFileURL(path.join(root, 'dist/index.html')).href + '?autostart=1&time=1&test=car&nolock=1',
    waitFor: () => window.__zgBooted === true && window.__zgCtl && window.__zgCtl.state.mode === 'play' && window.__zgCtl.player.inCar && Math.abs(window.__zgCtl.player.inCar.speed) > 1,
    run: async (page) => {
      const a = await page.evaluate(() => {
        const c = window.__zgCtl.player.inCar;
        const e = c.model.userData.carBatch;
        return { x: c.x, z: c.z, spin: e ? e.wheels[0].proxy.rotation.x : 0, perf: window.__zgCtl.perf(), cb: window.__zgCtl.carBatches() };
      });
      await new Promise((r) => setTimeout(r, 800));
      const b = await page.evaluate(() => {
        const c = window.__zgCtl.player.inCar;
        const e = c.model.userData.carBatch;
        return { x: c.x, z: c.z, spin: e ? e.wheels[0].proxy.rotation.x : 0 };
      });
      const dist = Math.hypot(b.x - a.x, b.z - a.z);
      if (!a.cb || a.cb.totalBatches < 22) throw new Error(`B1 车辆批次未建立: ${JSON.stringify(a.cb)}`);
      if (!(dist > 2)) throw new Error(`B1 车辆驾驶位移异常: ${dist.toFixed(2)} m`);
      if (!(Math.abs(b.spin - a.spin) > 0.5)) throw new Error(`B1 车轮旋转未同步: ${a.spin} → ${b.spin}`);
      if (!(a.perf.meshes < 1400) || !(a.perf.carMeshes < 40)) throw new Error(`B1 车辆 Mesh 未收敛: meshes=${a.perf.meshes} carMeshes=${a.perf.carMeshes}`);
    },
  },
  {
    // R16 P1 回归：夜间连续换乘 58 辆不同停放车（玩家车共享 1 个车灯槽，不再耗尽容量）
    name: '静态站点版 · 车灯换乘 58 辆',
    url: pathToFileURL(path.join(root, 'dist/index.html')).href + '?autostart=1&time=2&test=hop&nolock=1',
    waitFor: () => window.__zgBooted === true && window.__zgCtl && window.__zgCtl.state.mode === 'play' && window.__zgTestOk === 'hop',
    run: async (page) => {
      const hop = await page.evaluate(() => window.__zgHop);
      if (!hop || hop.total < 50 || hop.entered !== hop.total) throw new Error(`换乘回归失败: ${JSON.stringify(hop)}`);
      await new Promise((r) => setTimeout(r, 350));
      const read = () => page.evaluate(() => {
        const cone = window.__zgSceneRef.getObjectByName('car:headCone');
        const arr = cone.instanceMatrix.array;
        let on = 0;
        for (let i = 0; i < cone.count; i++) {
          const o = i * 16;
          if (Math.abs(arr[o]) + Math.abs(arr[o + 5]) + Math.abs(arr[o + 10]) > 0) on++;
        }
        return { count: cone.count, capacity: cone.instanceMatrix.count, on, inCar: !!window.__zgCtl.player.inCar };
      });
      const inside = await read();
      if (!inside.inCar || inside.count !== 19 || inside.on !== 19 || inside.capacity < 23) throw new Error(`车灯共享槽（车内）异常: ${JSON.stringify(inside)}`);
      await page.keyboard.press('f');
      await page.waitForFunction(() => !window.__zgCtl.player.inCar, { timeout: 3000 });
      await new Promise((r) => setTimeout(r, 350));
      const outside = await read();
      if (outside.inCar || outside.on !== 18) throw new Error(`车灯共享槽（下车后）异常: ${JSON.stringify(outside)}`);
    },
  },
  {
    // R10 返工：触屏跳跃（?touch=1 点 #tJump）
    name: '静态站点版 · 触屏跳跃',
    url: pathToFileURL(path.join(root, 'dist/index.html')).href + '?autostart=1&nolock=1&touch=1',
    waitFor: () => window.__zgBooted === true && window.__zgCtl && window.__zgCtl.state.mode === 'play',
    run: async (page) => {
      const touch = await page.evaluate(() => {
        const el = document.getElementById('tJump');
        el.dispatchEvent(new Event('touchstart', { bubbles: true, cancelable: true }));
        return window.__zgCtl.state.isTouch;
      });
      if (!touch) throw new Error('touch=1 未启用触屏模式');
      await new Promise((r) => setTimeout(r, 250));
      const held = await page.evaluate(() => window.__zgCtl.keys[' ']);
      if (held !== false) throw new Error('触屏跳跃后空格键位卡死');
    },
  },
  {
    // R11 返工：受击（真实 hurtPlayer 路径，验证 lastHurt 写入与掉血）
    name: '静态站点版 · 受击',
    url: pathToFileURL(path.join(root, 'dist/index.html')).href + '?autostart=1&nolock=1',
    waitFor: () => window.__zgBooted === true && window.__zgCtl && window.__zgCtl.state.mode === 'play',
    run: async (page) => {
      const r = await page.evaluate(() => {
        window.__zgCtl.hurt(8);
        return { hp: window.__zgCtl.player.hp, lastHurt: window.__zgCtl.player.lastHurt };
      });
      if (!(r.lastHurt > 0) || !(r.hp < 100)) throw new Error(`受击状态异常: hp=${r.hp} lastHurt=${r.lastHurt}`);
    },
  },
  {
    // R11 返工：拆楼（真实输入 keys.fire + 火箭路径，验证 destroyBuilding 读取 camera 不再抛错）
    name: '静态站点版 · 拆楼',
    url: pathToFileURL(path.join(root, 'dist/index.html')).href + '?autostart=1&nolock=1&at=-3896,1919.5',
    waitFor: () => window.__zgBooted === true && window.__zgCtl && window.__zgCtl.state.mode === 'play',
    run: async (page) => {
      await page.evaluate(() => { window.__zgCtl.state.weapon = 1; window.__zgCtl.keys.fire = true; });
      try {
        await page.waitForFunction(() => window.__zgCtl.state.destroyed >= 1, { timeout: 15000, polling: 200 });
      } finally {
        await page.evaluate(() => { window.__zgCtl.keys.fire = false; });
      }
      // V4.0 B1：拆楼 → 基础 tile index 隐藏该栋（全毁时无几何无需 overlay；受损存活才生成 72 m cell overlay）；长按 E 重建后恢复
      const dmg = await page.evaluate(() => window.__zgCtl.buildingBatches());
      if (!(dmg.hiddenBuildings >= 1) || dmg.overlayMeshes > dmg.hiddenBuildings) throw new Error(`B1 拆楼隐藏/overlay 异常: ${JSON.stringify(dmg)}`);
      await page.keyboard.down('KeyE');
      try {
        await page.waitForFunction((n) => window.__zgCtl.buildingBatches().hiddenBuildings < n, { timeout: 10000, polling: 200 }, dmg.hiddenBuildings);
      } finally {
        await page.keyboard.up('KeyE');
      }
      const rep = await page.evaluate(() => window.__zgCtl.buildingBatches());
      if (!(rep.hiddenBuildings < dmg.hiddenBuildings)) throw new Error(`B1 重建后未恢复基础几何: ${JSON.stringify({ dmg, rep })}`);
      if (!(rep.overlayMeshes <= dmg.overlayMeshes)) throw new Error(`B1 重建后 overlay 未减少: ${JSON.stringify({ dmg, rep })}`);
    },
  },
  {
    // V4.5 C8：件级破坏（MODEL_DISTRICT 内真实 6 层 OSM 楼 r1382511867，指定层坍塌 → 件清零 → 重建恢复；R50 清 infill 后切点）
    name: '静态站点版 · 件级拆楼',
    url: pathToFileURL(path.join(root, 'dist/index.html')).href + '?autostart=1&nolock=1&at=-4208.9,767.8',
    waitFor: () => window.__zgBooted === true && window.__zgCtl && window.__zgCtl.state.mode === 'play',
    run: async (page) => {
      const r = await page.evaluate(() => {
        const ctl = window.__zgCtl;
        const before = ctl.pieces(-4208.9, 767.8, 1)[0];
        if (!before || !(before.pieces > 0)) return { err: '不是件级建筑: ' + JSON.stringify(before) };
        const res = ctl.collapseTest(-4208.9, 767.8, { level: Math.max(0, before.floors - 2) });
        const rep = ctl.restorePieces(-4208.9, 767.8);
        const after = ctl.pieces(-4208.9, 767.8, 1)[0];
        return { before, res, rep, after, st: ctl.pieceStats() };
      });
      if (r.err) throw new Error(r.err);
      if (!(r.before.pieces > 0) || !(r.res.piecesRemoved > 0) || !(r.res.levelsLost >= 1)) throw new Error(`C8 件级拆楼未生效: ${JSON.stringify({ b: r.before.pieces, res: r.res })}`);
      if (!(r.after.live === r.before.live) || r.st.damagedBuildings !== 0) throw new Error(`C8 重建未恢复件表: ${JSON.stringify({ live: [r.before.live, r.after.live], damaged: r.st.damagedBuildings })}`);
      if (!(r.st.buildings >= 400) || !(r.st.pieces >= 20000)) throw new Error(`C8 件表规模异常: ${JSON.stringify({ b: r.st.buildings, p: r.st.pieces })}`);
    },
  },
];

try {
  const distHtml = fs.readFileSync(path.join(root, 'dist', 'index.html'), 'utf8');
  const m = distHtml.match(/<meta name="zg-dist-stamp" content="([^"]+)"/);
  const want = computeDistStamp(root);
  if (!m || m[1] !== want) throw new Error(`dist/index.html 过期或缺少构建 stamp（现有 ${m ? m[1] : '无'}，期望 ${want}）；请先运行 npm run build:all`);
} catch (e) {
  console.error('smoke: ' + e.message);
  process.exit(1);
}

const browser = await puppeteer.launch({ executablePath: chromePath, headless: true, args });
let failed = 0;
const shotDir = path.join(os.tmpdir(), 'zigong-smoke');
fs.mkdirSync(shotDir, { recursive: true });
for (const c of cases) {
  const page = await browser.newPage();
  await page.setViewport({ width: 1280, height: 720 });
  const errors = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => {
    if (m.type() !== 'error') return;
    const t = m.text();
    if (/AudioContext|ReadPixels|GL Driver|Failed to load resource/i.test(t)) return;
    errors.push('console: ' + t);
  });
  const started = Date.now();
  try {
    await page.goto(c.url, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await page.waitForFunction(c.waitFor, { timeout: 180000, polling: 500 });
    await new Promise((r) => setTimeout(r, 1500));
    if (c.run) {
      await c.run(page);
      await new Promise((r) => setTimeout(r, 300));
    }
    const shot = path.join(shotDir, c.name.replace(/[^\w\u4e00-\u9fa5]+/g, '_') + '.png');
    await page.screenshot({ path: shot });
    if (errors.length) throw new Error(errors.slice(0, 5).join(' | '));
    console.log(`PASS  ${c.name}  (${((Date.now() - started) / 1000).toFixed(1)}s)  shot=${shot}`);
  } catch (e) {
    failed++;
    console.log(`FAIL  ${c.name}  (${((Date.now() - started) / 1000).toFixed(1)}s)\n      ${String(e.message).slice(0, 500)}`);
  }
  await page.close();
}
await browser.close();
console.log(failed ? `smoke failed: ${failed}/${cases.length}` : `smoke passed: ${cases.length}/${cases.length}`);
process.exit(failed ? 1 : 0);