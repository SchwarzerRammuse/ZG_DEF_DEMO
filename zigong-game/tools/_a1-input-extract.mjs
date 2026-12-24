import fs from 'node:fs';
const p = 'src/game.js';
const lines = fs.readFileSync(p, 'utf8').split('\n');
const a = lines.findIndex(l => l.trim() === '//  INPUT') - 1;
const b = lines.findIndex(l => l.startsWith('// 玩法动作已迁至')) - 1;
console.log('extract', a + 1, b);
let block = lines.slice(a, b).join('\n');
block = block
  .replace(/camYaw -= mx \* 0\.0022;/g, 'setCamYaw(getCamYaw() - mx * 0.0022);')
  .replace(/camYaw -= \(t\.clientX - lookX\) \* 0\.006;/g, 'setCamYaw(getCamYaw() - (t.clientX - lookX) * 0.006);')
  .replace(/camPitch \+= my \* 0\.0022;/g, 'setCamPitch(getCamPitch() + my * 0.0022);')
  .replace(/camPitch \+= \(t\.clientY - lookY\) \* 0\.005;/g, 'setCamPitch(getCamPitch() + (t.clientY - lookY) * 0.005);')
  .replace(/camPitch = clamp\(camPitch, ([^;]+)\);/g, 'setCamPitch(clamp(getCamPitch(), $1));')
  .replace(/\bplayer\./g, 'getPlayer().')
  .replace(/if \(masterGain\) masterGain\.gain\.value = state\.muted \? 0 : 0\.2;/g, 'setAudioMuted(state.muted);');
// sanity: no bare assignments
if (/\bcamYaw\s*[-+]?=/.test(block.replace(/setCamYaw/g,'')) || /\bcamPitch\s*[-+]?=/.test(block.replace(/setCamPitch/g,''))) throw new Error('cam assign left');
if (/masterGain/.test(block)) throw new Error('masterGain left');
const sig = '{ $, clamp, sfx, setAudioMuted, state, keys, touch, canvas, helpScreen, getPlayer, getCamYaw, setCamYaw, getCamPitch, setCamPitch, closeMap, openMap, pauseGame, resumeGame, resetMapView, zoomMapAt, cycleTime, interact, setWeapon, shockwave, toggleWave, toggleView, toggleLookMode, enableFreeLook, requestLock, syncLookClass, toast }';
const mod = `// 键盘/鼠标/触屏输入：initInput / setupTouch：createInput({...})
export function createInput(${sig}) {
${block}
  return { initInput, setupTouch };
}
`;
fs.mkdirSync('src/input', { recursive: true });
fs.writeFileSync('src/input/controls.js', mod);
const a2 = lines.findIndex(l => l.trim() === '//  INPUT') - 1;
const b2 = lines.findIndex(l => l.startsWith('// 玩法动作已迁至')) - 1;
lines.splice(a2, b2 - a2,
  '// 键鼠/触屏输入已迁至 input/controls.js：createInput({...})',
  `const { initInput, setupTouch } = createInput({ $, clamp, sfx, setAudioMuted, state, keys, touch, canvas, helpScreen, getPlayer: () => player, getCamYaw: () => camYaw, setCamYaw: (v) => { camYaw = v; }, getCamPitch: () => camPitch, setCamPitch: (v) => { camPitch = v; }, closeMap: (...a) => closeMap(...a), openMap: (...a) => openMap(...a), pauseGame: (...a) => pauseGame(...a), resumeGame: (...a) => resumeGame(...a), resetMapView: (...a) => resetMapView(...a), zoomMapAt: (...a) => zoomMapAt(...a), cycleTime: (...a) => cycleTime(...a), interact: (...a) => interact(...a), setWeapon: (...a) => setWeapon(...a), shockwave: (...a) => shockwave(...a), toggleWave: (...a) => toggleWave(...a), toggleView: (...a) => toggleView(...a), toggleLookMode: (...a) => toggleLookMode(...a), enableFreeLook: (...a) => enableFreeLook(...a), requestLock: (...a) => requestLock(...a), syncLookClass: (...a) => syncLookClass(...a), toast: (...a) => toast(...a) });`);
let s = lines.join('\n');
s = s.replace("import { createUpdate } from './gameplay/update.js';", "import { createUpdate } from './gameplay/update.js';\nimport { createInput } from './input/controls.js';");
s = s.replace("const { initAudio, tone, noise, sfx } = createAudio({ state });", "const { initAudio, tone, noise, sfx, setMasterMuted: setAudioMuted } = createAudio({ state });");
fs.writeFileSync(p, s);
// audio module add setMasterMuted
let au = fs.readFileSync('src/audio/sfx.js', 'utf8');
au = au.replace('  return { initAudio, tone, noise, sfx };', `  function setMasterMuted(muted) {
    if (masterGain) masterGain.gain.value = muted ? 0 : 0.2;
  }
  return { initAudio, tone, noise, sfx, setMasterMuted };`);
fs.writeFileSync('src/audio/sfx.js', au);
console.log('game lines', lines.length, 'input lines', mod.split('\n').length);