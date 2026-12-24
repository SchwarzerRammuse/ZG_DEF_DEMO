import fs from 'node:fs';
const p = 'src/game.js';
const lines = fs.readFileSync(p, 'utf8').split('\n');
const a = lines.findIndex(l => l.trim() === '//  GAME UPDATE') - 1;
const b = lines.findIndex(l => l.trim() === '//  FLOW: START / PAUSE / MAP / LOAD') - 1;
console.log('extract', a + 1, b);
let block = lines.slice(a, b).join('\n')
  .replace(/\bplayer\./g, 'getPlayer().')
  .replace(/\bcamera\./g, 'getCamera().')
  .replace(/\bclock\./g, 'getClock().')
  .replace(/\bferrisWheel\b/g, 'getFerrisWheel()');
const ret = ['getMoveInput','updatePlayer','animateDino','firePulse','fireRocket','getAimDir','getShotDir','getShotOrigin','updateCar','updateDinos','isInWater','updatePickups','updateAmbient','updateGame'];
const sig = '{ DATA, THREE, addScore, buildingAt, getCamShake, getCamYaw, clamp, collidePlayerCar, damageBuilding, resetCombo, respawnPlayer, fireProjectile, flushDirtyClusters, getWaterMat, groundH, keys, lerp, pickups, rand, rideableDinos, sfx, spawnDebrisBurst, spawnPuff, state, toast, touch, traffic, updateCarLights, updateFx, updateLamps, updateLooseCars, updateMonsters, updatePeds, updateProjectiles, updateTraffic, updateWave, getPlayer, getCamera, getClock, getFerrisWheel }';
const mod = `// 逐帧更新：玩家/载具/恐龙/拾取物/怪物与总调度：createUpdate({...})
export function createUpdate(${sig}) {
${block}
  return { ${ret.join(', ')} };
}
`;
fs.mkdirSync('src/gameplay', { recursive: true });
fs.writeFileSync('src/gameplay/update.js', mod);
const a2 = lines.findIndex(l => l.trim() === '//  GAME UPDATE') - 1;
const b2 = lines.findIndex(l => l.trim() === '//  FLOW: START / PAUSE / MAP / LOAD') - 1;
lines.splice(a2, b2 - a2,
  '// 逐帧更新已迁至 gameplay/update.js：createUpdate({...})',
  `const { ${ret.join(', ')} } = createUpdate({ DATA, THREE, addScore, buildingAt, getCamShake: () => camShake, getCamYaw: () => camYaw, clamp, collidePlayerCar, damageBuilding, resetCombo, respawnPlayer, fireProjectile, flushDirtyClusters, getWaterMat, groundH, keys, lerp, pickups, rand, rideableDinos, sfx, spawnDebrisBurst, spawnPuff, state, toast, touch, traffic, updateCarLights, updateFx, updateLamps, updateLooseCars, updateMonsters, updatePeds, updateProjectiles, updateTraffic, updateWave, getPlayer: () => player, getCamera: () => camera, getClock: () => clock, getFerrisWheel: () => ferrisWheel });`,
  '');
let s = lines.join('\n');
s = s.replace("import { createActions } from './gameplay/actions.js';", "import { createActions } from './gameplay/actions.js';\nimport { createUpdate } from './gameplay/update.js';");
fs.writeFileSync(p, s);
console.log('game lines', lines.length, 'update lines', mod.split('\n').length);