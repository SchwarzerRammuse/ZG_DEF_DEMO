// V4.0 C1：模范街区（MODEL_DISTRICT，勿与 ZILIUJING_ZONE 红圈片区混称）+ 街区级门禁探针
// 用法：node tools/district-gate.mjs [--gate] [--runtime] [--out tools/district-gate.json]
// 口径：圆心 (-3650, 830) / R=760 m（R47 用户批准扩圈，纳入自贡市第一人民医院；原 C1 R=520，tools/landmarks.mjs 单源）；建筑按「质心在圆内」统计覆盖率（与 check-stats 的质心口径一致）。
// R19 P2-1：--gate 无显式 --out 时不写盘（只打印），避免门禁把入库 JSON 的 date/runtime 冲掉；只有默认离线运行或显式 --out 才落盘。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { MODEL_DISTRICT, LANDMARKS } from './landmarks.mjs';
import { decodeTerrain, sampleTerrain } from '../src/core/terrain.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const argv = process.argv.slice(2);
const arg = (k, d) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; };
const GATE = argv.includes('--gate');
const RUNTIME = argv.includes('--runtime');
const HAS_OUT = argv.includes('--out');
const OUT = path.resolve(root, arg('--out', 'tools/district-gate.json'));
// R19 P2-2 街区基线下限（C2 上调目标时同步抬阈值，不暗改）
// 2026-12-26 A7-2：CMAB/CBMF 实测高度接入后，模范街区均高由默认高度口径 13.4 m 变为实测约 11.4 m（旧 13.0 门槛来自默认 13.3 m，非真实高度）。
// R27 P2-1：11.0 m 是「实测高度口径下的临时下限」，不是 C2 长期目标。
// R36（2026-12-26）真山城口径复评：旧「区块覆盖≥20%、均高 15–18 m」目标不成立（可建用地仅占圆 56.9%，20% 区块覆盖=
// 可建用地 35.1%/缓坡 48.5%；均高 15–18 m 需抬高 70% 低层）。新目标建议见仓库根 A7-1_建筑数据复评_2026-12-26.md：
// 区块覆盖 13.5–15.5%、均高 12.0–13.5 m、≥30 m 4–8 栋；floor 暂保持 11.0 m，待 R36 评审/用户确认后按实测重定。
// R50（2026-12-27）用户明确「建筑要和卫星/全景一一对上，不为了填充而填充」：清除圆内 440 栋 hsrc='infill' 程序填充后，
// 真实基底口径实测均高约 10.8 m；按 A7-1「C3-B 区间不立门槛、floor 待用户确认按实测重定」将 temporary floor 重定为 10.5 m。
const AVG_HEIGHT_BASELINE = {
  min: 10.5,
  kind: 'R50 真实基底口径临时下限（清除程序填充后实测重定，非 C2 长期目标）',
  recoveryCondition: '用户 2026-12-27 要求建筑与卫星/全景一一对应、禁止填充；清除 R760 内全部 hsrc=infill 后按真实数据重定 floor=10.5 m；C3-B 覆盖 13.5–15.5% / 均高 12.0–13.5 m / ≥30 m 4–8 栋仍为参考目标（不立门槛），需逐栋实景补录后再评估',
};
const MIN = { buildings: 233, coveragePct: 5.30, avgHeight: AVG_HEIGHT_BASELINE.min, tall30: 2, roadsWays: 95, roadsKm: 15.0, terrainNodes: 270, coreInside: 5, hsrcOrConf: 233 };
const D = JSON.parse(fs.readFileSync(path.join(root, 'data/game-data.json'), 'utf8'));
const { cx, cz, r } = MODEL_DISTRICT;
const inCircle = (x, z, margin = 0) => Math.hypot(x - cx, z - cz) <= r + margin;
const area = (p) => { let a = 0; for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) a += p[j] * p[i + 1] - p[i] * p[j + 1]; return Math.abs(a) / 2; };
const centroid = (p) => { let sx = 0, sz = 0; const n = p.length / 2; for (let i = 0; i < p.length; i += 2) { sx += p[i]; sz += p[i + 1]; } return [sx / n, sz / n]; };

const circleArea = Math.PI * r * r;
// 建筑
let bIn = 0, bArea = 0, hSum = 0, hKnown = 0, tall30 = 0, hsrcCount = 0;
const bList = [];
for (const b of D.buildings) {
  const [bx, bz] = centroid(b.p);
  if (!inCircle(bx, bz)) continue;
  const a = area(b.p);
  bIn++; bArea += a;
  const h = Number(b.h) || 0;
  if (h > 0) { hSum += h; hKnown++; }
  if (h >= 30) tall30++;
  if (b.hsrc && typeof b.conf === 'number') hsrcCount++;
  bList.push({ x: +bx.toFixed(1), z: +bz.toFixed(1), area: +a.toFixed(1), h });
}
bList.sort((a, b) => b.h - a.h);
// 地标
const landmarks = LANDMARKS.map((l) => ({ id: l.id, name: l.name, x: l.x, z: l.z, r: l.r, dist: +Math.hypot(l.x - cx, l.z - cz).toFixed(1), inside: inCircle(l.x, l.z) }))
  .sort((a, b) => a.dist - b.dist);
const coreIds = ['caideng', 'cldmuseum', 'zilaostreet', 'salt', 'wangyemiao'];
const missingCore = coreIds.filter((id) => !landmarks.some((l) => l.id === id && l.inside));
// 道路：沿折线每 4 m 采样，点在圆内计入长度
let roadWays = 0, roadMeters = 0;
for (const rd of D.roads) {
  const p = rd.p || [];
  let hit = false;
  for (let i = 0; i + 3 < p.length; i += 2) {
    const x1 = p[i], z1 = p[i + 1], x2 = p[i + 2], z2 = p[i + 3];
    const L = Math.hypot(x2 - x1, z2 - z1);
    const n = Math.max(1, Math.ceil(L / 4));
    let segIn = 0;
    for (let k = 0; k < n; k++) {
      const t = (k + 0.5) / n;
      if (inCircle(x1 + (x2 - x1) * t, z1 + (z2 - z1) * t)) segIn++;
    }
    if (segIn) { hit = true; roadMeters += L * (segIn / n); }
  }
  if (hit) roadWays++;
}
// 水面 / 绿地：质心在圆内的多边形面积
const polyStats = (arr) => {
  let n = 0, a = 0;
  for (const f of arr || []) { const [px, pz] = centroid(f.p); if (inCircle(px, pz)) { n++; a += area(f.p); } }
  return { n, km2: +(a / 1e6).toFixed(4), pctOfDistrict: +((a / circleArea) * 100).toFixed(2) };
};
const water = polyStats(D.water);
const greens = polyStats(D.greens);
const parks = polyStats(D.parks);
const forests = polyStats(D.forests);
// 地形：C5a 起以高密 terrainHi 为主口径（R32 P1/P2：Y0 基准 + 形态门禁，不再用压平率当目标）
const T = decodeTerrain(D.terrain, D.terrainHi);
const HI = T.hi || null;
const REF_PATH = path.join(root, 'tools/district-dem-ref.json');
const ref = fs.existsSync(REF_PATH) ? JSON.parse(fs.readFileSync(REF_PATH, 'utf8')) : null;
let refGrid = null;
if (ref) {
  const rb = Buffer.from(ref.grid.hb, 'base64'), rw = ref.window, rq = new Int16Array(rw.nx * rw.nz);
  for (let i = 0; i < rq.length; i++) rq[i] = rb.readInt16LE(i * 2);
  refGrid = { x0: rw.x0, z0: rw.z0, dx: rw.dx, dz: rw.dz, nx: rw.nx, nz: rw.nz, h: Float64Array.from(rq, (v) => v / 10) };
}
const refAt = (x, z) => {
  const g = refGrid; let fx = (x - g.x0) / g.dx, fz = (z - g.z0) / g.dz;
  fx = Math.max(0, Math.min(g.nx - 1.001, fx)); fz = Math.max(0, Math.min(g.nz - 1.001, fz));
  const ix = Math.floor(fx), iz = Math.floor(fz), u = fx - ix, v = fz - iz, i0 = iz * g.nx + ix;
  const ha = g.h[i0], hb = g.h[i0 + g.nx], hc = g.h[i0 + 1], hd = g.h[i0 + g.nx + 1];
  return u + v <= 1 ? ha + (hc - ha) * u + (hb - ha) * v : hd + (hb - hd) * (1 - u) + (hc - hd) * (1 - v);
};
const pointInPolyG = (x, z, p) => { let ins = false; for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) { const xi = p[i], zi = p[i + 1], xj = p[j], zj = p[j + 1]; if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) ins = !ins; } return ins; };
const waterPolys = (D.water || []).map((w) => { let a = 1e9, b = 1e9, c = -1e9, d = -1e9; for (let i = 0; i < w.p.length; i += 2) { a = Math.min(a, w.p[i]); c = Math.max(c, w.p[i]); b = Math.min(b, w.p[i + 1]); d = Math.max(d, w.p[i + 1]); } return { p: w.p, bb: [a, b, c, d] }; });
const isWater = (x, z) => waterPolys.some((w) => x >= w.bb[0] && x <= w.bb[2] && z >= w.bb[1] && z <= w.bb[3] && pointInPolyG(x, z, w.p));
const Y0 = (ref && ref.y0) || (HI && HI.y0) || 288;
let terrain, shape = null;
if (HI) {
  const hi = HI, b = Buffer.from(hi.hb, 'base64');
  const hAt = (i, j) => { const k = (j * hi.nx + i) * 2; return b.readInt16LE(k) / 10; };
  let tN = 0, tMin = 1e9, tMax = -1e9, tSum = 0, flatUnder1 = 0, steep20 = 0, waterNodes = 0;
  const nodes = [];
  for (let j = 0; j < hi.nz; j++) for (let i = 0; i < hi.nx; i++) {
    const x = hi.x0 + i * hi.dx, z = hi.z0 + j * hi.dz;
    if (!inCircle(x, z)) continue;
    const h = hAt(i, j), land = !isWater(x, z);
    nodes.push({ i, j, x, z, h, land });
    tN++; tSum += h; if (h < tMin) tMin = h; if (h > tMax) tMax = h;
    if (!land) { waterNodes++; continue; }
    if (h < 1.0) flatUnder1++;
    if (i > 0 && i < hi.nx - 1 && j > 0 && j < hi.nz - 1) {
      const sx = (hAt(i + 1, j) - hAt(i - 1, j)) / (2 * hi.dx), sz = (hAt(i, j + 1) - hAt(i, j - 1)) / (2 * hi.dz);
      if (Math.hypot(sx, sz) >= 0.2) steep20++;
    }
  }
  terrain = { nodes: tN, waterNodes, min: +tMin.toFixed(1), max: +tMax.toFixed(1), mean: +(tSum / Math.max(1, tN)).toFixed(1), flatUnder1Pct: +((flatUnder1 / Math.max(1, tN - waterNodes)) * 100).toFixed(1), steepGE20Pct: +((steep20 / Math.max(1, tN - waterNodes)) * 100).toFixed(1) };
  if (refGrid) {
    const land = nodes.filter((n) => n.land);
    const mean = (a) => a.reduce((s, v) => s + v, 0) / a.length;
    const corr = (a, b) => { const ma = mean(a), mb = mean(b); let sa = 0, sb = 0, sab = 0; for (let i = 0; i < a.length; i++) { const da = a[i] - ma, db = b[i] - mb; sa += da * da; sb += db * db; sab += da * db; } return sab / Math.sqrt(sa * sb || 1); };
    const pctl = (a, p) => { const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor((s.length - 1) * p))]; };
    const slopeArr = (get) => { const out = []; for (const n of land) { if (n.i < 1 || n.i >= hi.nx - 1 || n.j < 1 || n.j >= hi.nz - 1) continue; const sx = (get(n.i + 1, n.j) - get(n.i - 1, n.j)) / (2 * hi.dx), sz = (get(n.i, n.j + 1) - get(n.i, n.j - 1)) / (2 * hi.dz); out.push(Math.hypot(sx, sz)); } return out; };
    const mSlope = slopeArr((i, j) => hAt(i, j));
    const rSlope = slopeArr((i, j) => Math.max(0, refAt(hi.x0 + i * hi.dx, hi.z0 + j * hi.dz) - Y0));
    const ch = land.map((n) => n.h), rh = land.map((n) => Math.max(0, refAt(n.x, n.z) - Y0));
    const flat5 = mSlope.filter((v) => v < 0.05).length, ge10 = mSlope.filter((v) => v >= 0.10).length;
    let peakX = 0, peakZ = 0, peakH = -1e9, lowX = 0, lowZ = 0, lowH = 1e9;
    for (const n of nodes) { if (n.h > peakH) { peakH = n.h; peakX = n.x; peakZ = n.z; } if (n.land && n.h < lowH) { lowH = n.h; lowX = n.x; lowZ = n.z; } }
    shape = {
      y0: Y0, refY0: ref.y0 || null,
      corr: +corr(ch, rh).toFixed(4), rmseM: +Math.sqrt(mean(ch.map((v, i) => (v - rh[i]) ** 2))).toFixed(2),
      northHillRelM: +peakH.toFixed(1), northHillAt: [+peakX.toFixed(0), +peakZ.toFixed(0)],
      lowRelM: +lowH.toFixed(1), lowAt: [+lowX.toFixed(0), +lowZ.toFixed(0)],
      slopeP50Pct: +(pctl(mSlope, 0.5) * 100).toFixed(1), slopeP90Pct: +(pctl(mSlope, 0.9) * 100).toFixed(1),
      flatLt5Pct: +((flat5 / Math.max(1, mSlope.length)) * 100).toFixed(1), slopeGE10Pct: +((ge10 / Math.max(1, mSlope.length)) * 100).toFixed(1),
      refSlopeP50Pct: +(pctl(rSlope, 0.5) * 100).toFixed(1), refFlatLt5Pct: +((rSlope.filter((v) => v < 0.05).length / Math.max(1, rSlope.length)) * 100).toFixed(1),
      landNodes: land.length, slopeNodes: mSlope.length,
    };
  }
} else {
  const buf = Buffer.from(T.hb, 'base64');
  const q16 = new Int16Array(buf.buffer, buf.byteOffset, buf.length / 2);
  let tN = 0, tMin = 1e9, tMax = -1e9, tSum = 0, flatUnder1 = 0, steep20 = 0;
  for (let iz = 0; iz < T.nz; iz++) for (let ix = 0; ix < T.nx; ix++) {
    const x = T.x0 + ix * T.dx, z = T.z0 + iz * T.dz;
    if (!inCircle(x, z)) continue;
    const h = q16[iz * T.nx + ix] / 10;
    tN++; tSum += h; if (h < tMin) tMin = h; if (h > tMax) tMax = h;
    if (h < 1.0) flatUnder1++;
    if (ix + 1 < T.nx && iz + 1 < T.nz) {
      const dhx = Math.abs(q16[iz * T.nx + ix + 1] / 10 - h), dhz = Math.abs(q16[(iz + 1) * T.nx + ix] / 10 - h);
      if (Math.hypot(dhx / T.dx, dhz / T.dz) >= 0.2) steep20++;
    }
  }
  terrain = { nodes: tN, min: +tMin.toFixed(1), max: +tMax.toFixed(1), mean: +(tSum / Math.max(1, tN)).toFixed(1), flatUnder1Pct: +((flatUnder1 / Math.max(1, tN)) * 100).toFixed(1), steepGE20Pct: +((steep20 / Math.max(1, tN)) * 100).toFixed(1) };
}
// C5a 形态门禁（R32 口径；不再以 h<0.05 比例衡量“还原”）
const SHAPE_MIN = { corr: 0.95, northHillRelM: 60, slopeP50Pct: 10, flatLt5MaxPct: 25 };
const offline = {
  district: MODEL_DISTRICT,
  areaKm2: +(circleArea / 1e6).toFixed(4),
  buildings: {
    insideByCentroid: bIn,
    footprintKm2: +(bArea / 1e6).toFixed(4),
    coveragePct: +((bArea / circleArea) * 100).toFixed(2),
    heightKnown: hKnown,
    avgHeight: hKnown ? +(hSum / hKnown).toFixed(1) : 0,
    tall30,
    hsrcOrConf: hsrcCount,
    top10: bList.slice(0, 10),
  },
  landmarks: { inside: landmarks.filter((l) => l.inside), outside: landmarks.filter((l) => !l.inside), coreInside: coreIds.length - missingCore.length, missingCore },
  roads: { ways: roadWays, kmInside: +(roadMeters / 1000).toFixed(2) },
  water, greens, parks, forests,
  terrain,
  terrainShape: shape,
};

let runtime = null;
if (RUNTIME) {
  const puppeteer = (await import('puppeteer-core')).default;
  const browser = await puppeteer.launch({
    executablePath: process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    headless: 'new',
    args: ['--enable-gpu', '--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader', '--window-size=1280,720', '--allow-file-access-from-files'],
  });
  const page = await browser.newPage();
  const errs = [];
  page.on('pageerror', (e) => errs.push(String(e)));
  await page.setViewport({ width: 1280, height: 720 });
  const camQ = `cam=${cx},300,${cz + 620},${cx},0,${cz}`;
  await page.goto(pathToFileURL(path.join(root, 'dist/index.html')).href + `?autostart=1&clean=1&time=1&nolock=1&freeze=1&${camQ}`, { waitUntil: 'load', timeout: 60000 });
  await page.waitForFunction('window.__zgBooted === true', { timeout: 60000 });
  await page.waitForFunction('window.__zgCtl && window.__zgCtl.state.mode === "play"', { timeout: 20000 }).catch(() => {});
  await new Promise((r) => setTimeout(r, 1500));
  const info = await page.evaluate(() => {
    const p = window.__zgCtl.perf ? window.__zgCtl.perf() : null;
    const u = window.__zgUrban || null;
    return { perf: p && { fps: p.fps, calls: p.calls, callsAvg: p.callsAvg, tris: p.tris, trisAvg: p.trisAvg, meshes: p.meshes, geo: p.geo, quality: p.quality }, urban: u && { redZoneTiles: u.redZoneTiles, redZoneKm2: u.redZoneKm2, redZoneAreaKm2: u.redZoneAreaKm2, hiTiles: u.hiTiles } };
  });
  await browser.close();
  runtime = { camera: camQ, machine: process.env.COMPUTERNAME || '', perf: info.perf, urban: info.urban, errs };
}

const out = { date: new Date().toISOString(), schema: 'district-gate-v2', note: '建筑覆盖率按质心在圆内口径；与 check-stats 的 box 口径不同；离线统计与 runtime 混存仅作证据，runtime 非门禁基线；v2 起 terrain 走 terrainHi + Y0 基准，terrainShape 为 C5a 形态门禁', avgHeightBaseline: AVG_HEIGHT_BASELINE, offline, runtime };
const WRITE = !GATE || HAS_OUT;
if (WRITE) fs.writeFileSync(OUT, JSON.stringify(out, null, 2) + '\n');

const b = offline.buildings;
console.log(`模范街区 (${cx}, ${cz}) R=${r} m = ${offline.areaKm2} km²`);
console.log(`建筑 ${b.insideByCentroid} 栋 / 基底 ${b.footprintKm2} km² / 覆盖率 ${b.coveragePct}%（质心口径）；高度已知 ${b.heightKnown}，均高 ${b.avgHeight} m，≥30 m ${b.tall30}，hsrc/conf ${b.hsrcOrConf}`);
console.log(`地标圈内 ${offline.landmarks.inside.length} / 核心 ${offline.landmarks.coreInside}/${coreIds.length}${missingCore.length ? ' 缺 ' + missingCore.join(',') : ''}`);
console.log(`道路 ${offline.roads.ways} 条 / ${offline.roads.kmInside} km；水面 ${water.n} 片 ${water.km2} km²；公园 ${parks.n} 片 ${parks.km2} km²；绿地 ${greens.n} 片 ${greens.km2} km²`);
console.log(`均高基线 ${MIN.avgHeight} m 为${AVG_HEIGHT_BASELINE.kind}；恢复条件：${AVG_HEIGHT_BASELINE.recoveryCondition}`);
console.log(`地形节点 ${offline.terrain.nodes}：${offline.terrain.min}..${offline.terrain.max} m（均 ${offline.terrain.mean}）；h<1.0 ${offline.terrain.flatUnder1Pct}%；坡度≥20% ${offline.terrain.steepGE20Pct}%`);
if (shape) console.log(`C5a 形态（Y0=${shape.y0}）：相关 ${shape.corr} / RMSE ${shape.rmseM} m / 北山 ${shape.northHillRelM} m @ (${shape.northHillAt}) / 坡度 P50 ${shape.slopeP50Pct}% P90 ${shape.slopeP90Pct}% / 平地<5% ${shape.flatLt5Pct}%（参考 ${shape.refFlatLt5Pct}%）/ ≥10% ${shape.slopeGE10Pct}%（参考坡度P50 ${shape.refSlopeP50Pct}%）`);
if (runtime) console.log(`运行期：${JSON.stringify(runtime.perf)} errs=${runtime.errs.length}`);
console.log(WRITE ? `写入 ${path.relative(root, OUT)}` : '未写盘（--gate 无 --out；入库 JSON 保持不变）');

if (GATE) {
  const fail = [];
  if (MODEL_DISTRICT.cx !== -3650 || MODEL_DISTRICT.cz !== 830 || MODEL_DISTRICT.r !== 760) fail.push('MODEL_DISTRICT 参数漂移（R47 起批准 R=760）');
  if (missingCore.length) fail.push(`核心地标不在圈内: ${missingCore.join(',')}`);
  if (offline.landmarks.coreInside < MIN.coreInside) fail.push(`核心地标圈内 ${offline.landmarks.coreInside}/${MIN.coreInside}`);
  if (bIn < MIN.buildings) fail.push(`街区建筑 ${bIn} < 基线 ${MIN.buildings}`);
  if (!(offline.areaKm2 > 1.7 && offline.areaKm2 < 1.9)) fail.push(`面积异常 ${offline.areaKm2}`);
  if (!(b.coveragePct >= MIN.coveragePct)) fail.push(`覆盖率 ${b.coveragePct}% < 基线 ${MIN.coveragePct}%`);
  if (!(b.avgHeight >= MIN.avgHeight)) fail.push(`均高 ${b.avgHeight} m < 基线 ${MIN.avgHeight} m`);
  if (b.tall30 < MIN.tall30) fail.push(`≥30 m ${b.tall30} 栋 < 基线 ${MIN.tall30}`);
  if (b.hsrcOrConf < MIN.hsrcOrConf) fail.push(`hsrc/conf ${b.hsrcOrConf} < 基线 ${MIN.hsrcOrConf}`);
  if (offline.roads.ways < MIN.roadsWays) fail.push(`道路 ${offline.roads.ways} 条 < 基线 ${MIN.roadsWays}`);
  if (!(offline.roads.kmInside >= MIN.roadsKm)) fail.push(`道路长度 ${offline.roads.kmInside} km < 基线 ${MIN.roadsKm} km`);
  if (offline.terrain.nodes < MIN.terrainNodes) fail.push(`地形节点 ${offline.terrain.nodes} < 基线 ${MIN.terrainNodes}`);
  if (!HI) fail.push('C5a 缺少 terrainHi 高密地形');
  if (!shape) fail.push('C5a 缺少参考网格/形态统计（tools/district-dem-ref.json）');
  else {
    if (shape.y0 !== 288) fail.push(`Y0=${shape.y0} 偏离 C5a 基准 288 m`);
    if (shape.corr < SHAPE_MIN.corr) fail.push(`与真实 DEM 相关 ${shape.corr} < ${SHAPE_MIN.corr}`);
    if (shape.northHillRelM < SHAPE_MIN.northHillRelM) fail.push(`北山相对 Y0 ${shape.northHillRelM} m < ${SHAPE_MIN.northHillRelM} m`);
    if (shape.slopeP50Pct < SHAPE_MIN.slopeP50Pct) fail.push(`坡度中位 ${shape.slopeP50Pct}% < ${SHAPE_MIN.slopeP50Pct}%`);
    if (shape.flatLt5Pct > SHAPE_MIN.flatLt5MaxPct) fail.push(`平地(<5%) ${shape.flatLt5Pct}% > ${SHAPE_MIN.flatLt5MaxPct}%`);
  }
  if (RUNTIME) {
    if (!runtime || !runtime.perf) fail.push('--runtime 未采到 perf');
    else {
      if (runtime.errs.length) fail.push(`runtime pageerror ${runtime.errs.length}`);
      if (!(runtime.perf.fps > 0)) fail.push(`runtime fps 异常 ${runtime.perf.fps}`);
    }
  }
  if (fail.length) { console.log('DISTRICT GATE FAIL: ' + fail.join('；')); process.exit(1); }
  console.log(`DISTRICT GATE OK（基线：建筑≥${MIN.buildings} / 覆盖≥${MIN.coveragePct}% / 均高≥${MIN.avgHeight} m / ≥30 m≥${MIN.tall30} / 道路≥${MIN.roadsWays} 条 ≥${MIN.roadsKm} km / 地形节点≥${MIN.terrainNodes} / 核心 5/5；C5a 形态：相关≥${SHAPE_MIN.corr}、北山≥${SHAPE_MIN.northHillRelM} m、坡度中位≥${SHAPE_MIN.slopeP50Pct}%、平地<5%≤${SHAPE_MIN.flatLt5MaxPct}%）`);
}
