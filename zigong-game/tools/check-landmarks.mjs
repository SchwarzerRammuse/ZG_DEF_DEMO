// 地标单一数据源校验（V3.8，可进 CI）：node tools/check-landmarks.mjs
// 校验 tools/landmarks.mjs 的 15 处地标与以下各处的 id / 坐标 / 禁建半径一致：
//   ① src/game.js 的 LM 数组（id / name / x / z）
//   ② tools/build-data.mjs、tools/infill-ziliujing.mjs、tools/infill-blocks.mjs、tools/process-terrain.mjs 必须 import ./landmarks.mjs 且不得硬编码地标坐标数组
//   ③ data/game-data.json 的 meta.counts.buildings 与 buildings.length 一致
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { LANDMARKS, NOBUILD } from './landmarks.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
let errors = 0;
const err = (m) => { errors++; console.log('FAIL ' + m); };
const ok = (m) => console.log('ok   ' + m);

if (LANDMARKS.length !== 15) err(`landmarks.mjs 应有 15 处地标，实际 ${LANDMARKS.length}`);
if (NOBUILD.length !== LANDMARKS.length) err('NOBUILD 长度与 LANDMARKS 不一致');
for (const l of LANDMARKS) {
  if (!(l.x > -13100 && l.x < 7430 && l.z > -11100 && l.z < 8200)) err(`${l.id} 坐标越界 (${l.x}, ${l.z})`);
  if (!(l.r > 0 && l.nb > 0 && l.nb <= l.r)) err(`${l.id} 半径不合法 r=${l.r} nb=${l.nb}`);
}
if (!errors) ok('landmarks.mjs: 15 处地标字段合法');

// ① game.js LM 数组
const gameSrc = fs.readFileSync(path.join(root, 'src', 'game.js'), 'utf8');
const m = gameSrc.match(/const LM = \[([\s\S]*?)\n\];/);
if (!m) err('src/game.js 未找到 LM 数组');
else {
  const G = {};
  for (const line of m[1].split('\n')) {
    const r = line.match(/id:\s*'([^']+)'\s*,\s*name:\s*'([^']+)'\s*,\s*x:\s*(-?[\d.]+)\s*,\s*z:\s*(-?[\d.]+)/);
    if (r) G[r[1]] = { name: r[2], x: +r[3], z: +r[4] };
  }
  let n = 0;
  for (const l of LANDMARKS) {
    const g = G[l.id];
    if (!g) { err(`game.js LM 缺地标 ${l.id}`); continue; }
    if (g.x !== l.x || g.z !== l.z) err(`game.js ${l.id} 坐标不一致: game.js (${g.x},${g.z}) vs landmarks.mjs (${l.x},${l.z})`);
    if (g.name !== l.name) err(`game.js ${l.id} 名称不一致: ${g.name} vs ${l.name}`);
    n++;
  }
  for (const id of Object.keys(G)) if (!LANDMARKS.some((l) => l.id === id)) err(`game.js LM 多出未登记地标 ${id}`);
  if (n === LANDMARKS.length) ok(`src/game.js LM：${n} 处地标 id / 名称 / 坐标一致`);
}

// ①-b game.js LM_R 半径表（V3.8.2 S2 地标局部台地用）必须与 landmarks.mjs 的 r 一致
{
  const mr = gameSrc.match(/const LM_R = \{([\s\S]*?)\};/);
  if (!mr) err('src/game.js 未找到 LM_R 半径表（V3.8.2 S2 地标台地需要）');
  else {
    const R = {};
    for (const p of mr[1].split(',')) { const t = p.match(/(\w+)\s*:\s*([\d.]+)/); if (t) R[t[1]] = +t[2]; }
    let n = 0;
    for (const l of LANDMARKS) {
      if (!(l.id in R)) { err(`game.js LM_R 缺 ${l.id}`); continue; }
      if (R[l.id] !== l.r) err(`game.js LM_R.${l.id}=${R[l.id]} ≠ landmarks.mjs r=${l.r}`);
      n++;
    }
    for (const id of Object.keys(R)) if (!LANDMARKS.some((l) => l.id === id)) err(`game.js LM_R 多出未登记地标 ${id}`);
    if (n === LANDMARKS.length) ok(`src/game.js LM_R：${n} 处地标半径与 landmarks.mjs 一致`);
  }
}

// ② 各工具脚本必须 import landmarks.mjs（单一数据源），不得硬编码地标坐标数组
const scripts = ['tools/build-data.mjs', 'tools/infill-ziliujing.mjs', 'tools/infill-blocks.mjs', 'tools/process-terrain.mjs'];
for (const f of scripts) {
  const src = fs.readFileSync(path.join(root, f), 'utf8');
  if (!/from\s+['"]\.\/landmarks\.mjs['"]/.test(src)) err(`${f} 未 import ./landmarks.mjs`);
  // 硬编码检测：同时出现 王爷庙坐标数字与 NOBUILD 风格数组
  if (/const\s+NOBUILD\s*=\s*\[\[/.test(src)) err(`${f} 仍硬编码 NOBUILD 数组`);
  if (/const\s+LANDMARKS\s*=\s*\[/.test(src)) err(`${f} 仍硬编码 LANDMARKS 数组`);
  ok(`${f} 引用 landmarks.mjs`);
}

// ③ 数据计数
const D = JSON.parse(fs.readFileSync(path.join(root, 'data', 'game-data.json'), 'utf8'));
if (D.meta?.counts?.buildings !== D.buildings.length) err(`meta.counts.buildings=${D.meta?.counts?.buildings} ≠ buildings.length=${D.buildings.length}`);
else ok(`game-data.json buildings=${D.buildings.length} 与 meta.counts 一致`);

// ④ 地标坐标在数据里不得有 OSM 同名残留建筑（王爷庙旧轮廓）
const dup = D.buildings.filter((b) => b.n === '王爷庙');
if (dup.length) err(`buildings 里仍有名为「王爷庙」的 OSM 残影 ${dup.length} 栋`); else ok('buildings 无「王爷庙」旧轮廓残留');

console.log(errors ? `check-landmarks FAILED (${errors})` : 'check-landmarks PASSED');
process.exit(errors ? 1 : 0);