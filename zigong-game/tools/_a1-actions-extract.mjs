import fs from 'node:fs';
const p = 'src/game.js';
const lines = fs.readFileSync(p, 'utf8').split('\n');
const a = lines.findIndex(l => l.trim() === '//  ACTIONS') - 1;
const b = lines.findIndex(l => l.trim() === '//  CAMERA') - 1;
console.log('extract', a + 1, b);
let block = lines.slice(a, b).join('\n');
block = block
  .replace(/camShake = Math\.max\(camShake, (.+?)\);/g, 'setCamShake(Math.max(getCamShake(), $1));')
  .replace(/\bcamDist = 16;/g, 'setCamDist(16);')
  .replace(/\bcamDist = 8\.5;/g, 'setCamDist(8.5);')
  .replace(/\bcamPos = null;/g, 'setCamPos(null);')
  .replace(/\bcamClipT = 1;/g, 'setCamClipT(1);');
const ret = ['setWeapon','toggleView','cycleTime','shockwave','interact','makeRiderFigure','mountDino','dismountDino','addScore','resetCombo','damageBuilding','spawnBuildingCollapseStage','destroyBuilding','rebuildNearby','hurtPlayer','respawnPlayer','toggleWave','spawnWave','updateWave','toast','bigBannerShow','hitMarker'];
const sig = '{ $, CELL, LM, TAU, THREE, TIME_MODES, applyTime, bGrid, bigBanner, box, buildClusterMesh, buildingAt, buildings, camera, clamp, clock, dirtyClusters, effH, enterCar, exitCar, explode, groundH, markClusterDirty, monsters, nearestCar, getPlayer, rand, getRideableDinos, getScene, sfx, spawnBuildingCollapse, spawnDebris, spawnDust, spawnFx, spawnMonster, spawnPuff, state, teleportTo, toastWrap, getCamPos, setCamPos, getCamClipT, setCamClipT, getCamDist, setCamDist, getCamShake, setCamShake }';
const mod = `// 玩法动作：武器/视角/骑乘/破坏/波及/守城挑战/提示横幅：createActions({...})
export function createActions(${sig}) {
${block}
  return { ${ret.join(', ')} };
}
`;
fs.mkdirSync('src/gameplay', { recursive: true });
fs.writeFileSync('src/gameplay/actions.js', mod);
const a2 = lines.findIndex(l => l.trim() === '//  ACTIONS') - 1;
const b2 = lines.findIndex(l => l.trim() === '//  CAMERA') - 1;
lines.splice(a2, b2 - a2,
  '// 玩法动作已迁至 gameplay/actions.js：createActions({...})',
  `const { ${ret.join(', ')} } = createActions({ $, CELL, LM, TAU, THREE, TIME_MODES, applyTime, bGrid, bigBanner, box, buildClusterMesh, buildingAt, buildings, camera, clamp, clock, dirtyClusters, effH, enterCar, exitCar, explode, groundH, markClusterDirty, monsters, nearestCar, getPlayer: () => player, rand, getRideableDinos: () => rideableDinos, getScene: () => scene, sfx, spawnBuildingCollapse, spawnDebris, spawnDust, spawnFx, spawnMonster, spawnPuff, state, teleportTo, toastWrap, getCamPos: () => camPos, setCamPos: (v) => { camPos = v; }, getCamClipT: () => camClipT, setCamClipT: (v) => { camClipT = v; }, getCamDist: () => camDist, setCamDist: (v) => { camDist = v; }, getCamShake: () => camShake, setCamShake: (v) => { camShake = v; } });`,
  '');
let s = lines.join('\n');
s = s.replace("import { createHud } from './ui/hud.js';", "import { createHud } from './ui/hud.js';\nimport { createActions } from './gameplay/actions.js';");
// replace now-unresolvable globals inside module? player/rideableDinos/scene inside block need getters: handled by lexical? block references player. -> replace
const mp = 'src/gameplay/actions.js';
let ms = fs.readFileSync(mp, 'utf8');
ms = ms.replace(/\bplayer\./g, 'getPlayer().').replace(/\brideableDinos\b/g, 'getRideableDinos()').replace(/\bscene\./g, 'getScene().');
fs.writeFileSync(mp, ms);
fs.writeFileSync(p, s);
console.log('game lines', lines.length, 'actions lines', mod.split('\n').length);