import { AUDIO_MASTER_GAIN } from '../core/constants.js';
// 程序化音效（WebAudio 振荡器 + 噪声）：initAudio / tone / noise / sfx
export function createAudio({ state }) {
  let actx = null, masterGain = null, noiseBuf = null;
  function initAudio() {
    if (actx) return;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      actx = new AC();
      if (actx.state === 'suspended' && actx.resume) actx.resume().catch(() => {});
      masterGain = actx.createGain();
      masterGain.gain.value = state.muted ? 0 : AUDIO_MASTER_GAIN;
      masterGain.connect(actx.destination);
      const len = actx.sampleRate * 1.2;
      noiseBuf = actx.createBuffer(1, len, actx.sampleRate);
      const d = noiseBuf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    } catch (e) { actx = null; }
  }
  function tone(f0, f1, dur, type, vol, delay) {
    if (!actx) return;
    const t = actx.currentTime + (delay || 0);
    const o = actx.createOscillator(), g = actx.createGain();
    o.type = type || 'square'; o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g); g.connect(masterGain); o.start(t); o.stop(t + dur + 0.02);
  }
  function noise(dur, vol, freq, delay) {
    if (!actx || !noiseBuf) return;
    const t = actx.currentTime + (delay || 0);
    const src = actx.createBufferSource(); src.buffer = noiseBuf;
    const f = actx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.setValueAtTime(freq, t); f.frequency.exponentialRampToValueAtTime(Math.max(60, freq * 0.25), t + dur);
    const g = actx.createGain(); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(f); f.connect(g); g.connect(masterGain); src.start(t); src.stop(t + dur + 0.02);
  }
  function sfx(name) {
    if (!actx || state.muted) return;
    if (actx.state === 'suspended' && actx.resume) actx.resume().catch(() => {});
    switch (name) {
      case 'laser': tone(980, 240, 0.1, 'square', 0.16); break;
      case 'rocket': noise(0.35, 0.35, 900); tone(220, 520, 0.3, 'sawtooth', 0.12); break;
      case 'boom': noise(0.75, 0.8, 380); tone(110, 34, 0.55, 'sine', 0.7); break;
      case 'collapse': noise(1.1, 0.7, 260); tone(80, 28, 0.9, 'sine', 0.55); break;
      // C8-C：材质专属坍塌声（砖混 / 玻璃幕墙 / 工业钢构）与局部破墙
      case 'collapseBrick': noise(0.9, 0.55, 300); tone(92, 32, 0.75, 'sine', 0.45); break;
      case 'collapseGlass': noise(0.35, 0.32, 5200); tone(2400, 900, 0.18, 'triangle', 0.1); noise(1.0, 0.5, 240); tone(84, 30, 0.8, 'sine', 0.38); break;
      case 'collapseMetal': noise(0.5, 0.35, 1900); tone(310, 110, 0.45, 'sawtooth', 0.18); noise(0.9, 0.45, 220); tone(88, 32, 0.7, 'sine', 0.35); break;
      case 'crumble': noise(0.35, 0.35, 420); tone(140, 70, 0.25, 'sine', 0.15); break;
      case 'pop': tone(720, 1320, 0.12, 'triangle', 0.25); noise(0.1, 0.2, 2200); break;
      case 'hurt': tone(220, 80, 0.22, 'sawtooth', 0.32); break;
      case 'honk': tone(440, 440, 0.16, 'square', 0.2); tone(554, 554, 0.2, 'square', 0.2, 0.02); break;
      case 'roar': tone(170, 62, 0.7, 'sawtooth', 0.5); noise(0.6, 0.35, 500); break;
      case 'horn': tone(160, 320, 0.6, 'sawtooth', 0.35); break;
      case 'rebuild': tone(330, 660, 0.25, 'triangle', 0.28); tone(495, 990, 0.3, 'triangle', 0.22, 0.1); break;
      case 'tick': tone(600, 480, 0.05, 'square', 0.1); break;
      case 'thud': noise(0.22, 0.5, 240); tone(96, 50, 0.2, 'sine', 0.3); break;
      case 'pickup': tone(660, 990, 0.12, 'triangle', 0.3); tone(990, 1320, 0.16, 'triangle', 0.25, 0.09); break;
    }
  }
  function setMasterMuted(muted) {
    if (masterGain) masterGain.gain.value = muted ? 0 : AUDIO_MASTER_GAIN;
  }
  return { initAudio, tone, noise, sfx, setMasterMuted };
}
