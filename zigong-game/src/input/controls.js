import { JUMP_BUFFER_SEC } from '../core/constants.js';
// 键盘/鼠标/触屏输入：initInput / setupTouch：createInput({...})
export function createInput({ $, clamp, sfx, setAudioMuted, state, keys, touch, canvas, helpScreen, getPlayer, getCamYaw, setCamYaw, getCamPitch, setCamPitch, closeMap, openMap, pauseGame, resumeGame, resetMapView, zoomMapAt, cycleTime, interact, setWeapon, shockwave, toggleWave, toggleView, toggleLookMode, enableFreeLook, requestLock, syncLookClass, toast }) {
// =====================================================================
//  INPUT
// =====================================================================
function initInput() {
  window.addEventListener('keydown', (e) => {
    if (e.target && /INPUT|TEXTAREA/.test(e.target.tagName)) return;
    const k = e.key.toLowerCase();
    if ([' ', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(k)) e.preventDefault();
    if (state.mode !== 'play') {
      if (k === 'escape') {
        if (!$('mapScreen').hidden) closeMap();
        else if (!helpScreen.hidden) helpScreen.hidden = true;
        else if (state.mode === 'pause') resumeGame();
      }
      if (k === 'm' && state.mode === 'map') closeMap();
      if (state.mode === 'map') {
        if (k === '+' || k === '=') zoomMapAt(1.5);
        else if (k === '-' || k === '_') zoomMapAt(1 / 1.5);
        else if (k === '0') resetMapView();
      }
      return;
    }
    if (e.repeat) { keys[k] = true; return; }
    keys[k] = true;
    // 跳跃缓冲：低帧率时一次短按可能在两帧之间按下又松开，必须在 keydown 直接记账
    if (k === ' ' && !getPlayer().inCar && !getPlayer().onDino) getPlayer().jumpBuf = JUMP_BUFFER_SEC;
    switch (k) {
      case '1': setWeapon(0); break;
      case '2': setWeapon(1); break;
      case 'q': if (state.cooldownQ <= 0) shockwave(); break;
      case 'v': toggleView(); break;
      case 't': cycleTime(); break;
      case 'm': openMap(); break;
      case 'j': toggleWave(); break;
      case 'f': interact(); break;
      case 'h': if (getPlayer().inCar) sfx('honk'); break;
      case 'r': toggleLookMode(); break;
      case 'l': if (state.freeLook) toggleLookMode(); else if (document.pointerLockElement) { state.ignoreUnlock = true; document.exitPointerLock(); toast('鼠标已释放 · 点击画面继续', ''); } break;
      case 'escape': if (document.pointerLockElement) { document.exitPointerLock(); } else pauseGame(); break;
    }
  });
  window.addEventListener('keyup', (e) => { keys[e.key.toLowerCase()] = false; });

  // 鼠标视角：
  //   1) 指针锁定成功 → 用 movementX/Y（最佳体验）
  //   2) 指针锁定不可用/被内嵌浏览器拦截 → 自由鼠标视角 lookFree：直接移动鼠标转视角（光标隐藏）
  //   3) 任意模式下按住右键拖拽也能转视角（兜底）
  let lastMX = null, lastMY = null;
  document.addEventListener('mousemove', (e) => {
    const dxc = lastMX === null ? 0 : e.clientX - lastMX, dyc = lastMY === null ? 0 : e.clientY - lastMY;
    lastMX = e.clientX; lastMY = e.clientY;
    if (state.mode !== 'play') return;
    let mx = 0, my = 0;
    if (state.locked && document.pointerLockElement === canvas) { mx = e.movementX || 0; my = e.movementY || 0; }
    else if (state.freeLook || keys.lookDrag) {
      if (Math.abs(dxc) > 220 || Math.abs(dyc) > 220) return;  // 光标重新进入窗口造成的跳变
      mx = dxc; my = dyc;
    } else return;
    if (!mx && !my) return;
    setCamYaw(getCamYaw() - mx * 0.0022);
    setCamPitch(getCamPitch() + my * 0.0022);
    setCamPitch(clamp(getCamPitch(), state.view === 'fps' ? -0.9 : 0.06, state.view === 'fps' ? 1.0 : 1.25));
  });
  document.addEventListener('mousedown', (e) => {
    if (state.mode !== 'play') return;
    if (e.target.closest && e.target.closest('button')) return;
    if (e.button === 2) { keys.lookDrag = true; return; }
    if (e.button !== 0) return;
    if (!state.locked && !state.freeLook && !state.isTouch) { requestLock(); return; }
    keys.fire = true;
  });
  document.addEventListener('mouseup', (e) => {
    if (e.button === 0) keys.fire = false;
    if (e.button === 2) keys.lookDrag = false;
  });
  document.addEventListener('mouseleave', () => { keys.lookDrag = false; });
  window.addEventListener('contextmenu', (e) => { if (state.mode === 'play') e.preventDefault(); });
  document.addEventListener('pointerlockchange', () => {
    const wasLocked = state.locked;
    state.locked = document.pointerLockElement === canvas;
    lastMX = null; lastMY = null;
    if (state.locked) { state.lockFails = 0; if (state.freeLook) { state.freeLook = false; } syncLookClass(); return; }
    // 从自由视角主动退出锁定时不处理
    if (!wasLocked && state.freeLook) return;
    keys.fire = false;
    if (state.ignoreUnlock) { state.ignoreUnlock = false; return; }
    if (state.mode === 'play' && !state.isTouch) pauseGame();
  });
  document.addEventListener('pointerlockerror', () => {
    if (state.mode !== 'play' || state.isTouch || state.freeLook) return;
    state.lockFails++;
    if (state.lockFails >= 2) enableFreeLook(false);
    else toast('鼠标锁定未成功 · 点击画面重试，或按 R 切换自由鼠标视角', '');
  });
  window.addEventListener('blur', () => { for (const k in keys) keys[k] = false; });

  // minimize button
  $('btnMap').addEventListener('click', (e) => { e.stopPropagation(); openMap(); });
  $('btnView').addEventListener('click', (e) => { e.stopPropagation(); toggleView(); });
  $('btnTime').addEventListener('click', (e) => { e.stopPropagation(); cycleTime(); });
  $('btnMute').addEventListener('click', (e) => { e.stopPropagation(); state.muted = !state.muted; $('btnMute').textContent = state.muted ? '✕' : '♪'; setAudioMuted(state.muted); });
  $('btnMenu').addEventListener('click', (e) => { e.stopPropagation(); pauseGame(); });

  // touch
  state.isTouch = matchMedia('(pointer:coarse)').matches || new URLSearchParams(location.search).has('touch');
  if (state.isTouch) setupTouch();
  else if (typeof canvas.requestPointerLock !== 'function') enableFreeLook(true);
}

function setupTouch() {
  const joy = $('joyBase'), knob = $('joyKnob');
  let joyId = null, joyCX = 0, joyCY = 0, lookId = null, lookX = 0, lookY = 0;
  const startJoy = (e) => {
    for (const t of e.changedTouches) {
      if (joyId === null && t.clientX < window.innerWidth * 0.45) {
        joyId = t.identifier;
        const r = joy.getBoundingClientRect(); joyCX = r.left + r.width / 2; joyCY = r.top + r.height / 2;
      } else if (lookId === null) { lookId = t.identifier; lookX = t.clientX; lookY = t.clientY; }
    }
  };
  const moveJoy = (e) => {
    for (const t of e.changedTouches) {
      if (t.identifier === joyId) {
        const dx = t.clientX - joyCX, dy = t.clientY - joyCY, m = Math.min(1, Math.hypot(dx, dy) / 48);
        const a = Math.atan2(dy, dx);
        touch.moveX = Math.cos(a) * m; touch.moveY = -Math.sin(a) * m;
        knob.style.transform = `translate(${Math.cos(a) * m * 36}px,${Math.sin(a) * m * 36}px)`;
      } else if (t.identifier === lookId) {
        setCamYaw(getCamYaw() - (t.clientX - lookX) * 0.006); setCamPitch(getCamPitch() + (t.clientY - lookY) * 0.005);
        setCamPitch(clamp(getCamPitch(), 0.08, 1.1));
        lookX = t.clientX; lookY = t.clientY;
      }
    }
  };
  const endTouch = (e) => {
    for (const t of e.changedTouches) {
      if (t.identifier === joyId) { joyId = null; touch.moveX = 0; touch.moveY = 0; knob.style.transform = ''; }
      if (t.identifier === lookId) lookId = null;
    }
  };
  document.addEventListener('touchstart', startJoy, { passive: true });
  document.addEventListener('touchmove', moveJoy, { passive: true });
  document.addEventListener('touchend', endTouch, { passive: true });
  document.addEventListener('touchcancel', endTouch, { passive: true });
  const bind = (id, on, off) => {
    const el = $(id);
    el.addEventListener('touchstart', (e) => { e.preventDefault(); e.stopPropagation(); on(); }, { passive: false });
    el.addEventListener('touchend', (e) => { e.preventDefault(); e.stopPropagation(); if (off) off(); }, { passive: false });
  };
  bind('tFire', () => { keys.fire = true; }, () => { keys.fire = false; });
  bind('tJump', () => { keys[' '] = true; if (getPlayer() && !getPlayer().inCar && !getPlayer().onDino) getPlayer().jumpBuf = JUMP_BUFFER_SEC; setTimeout(() => { keys[' '] = false; }, 120); });
  bind('tAct', () => interact());
  bind('tWeapon', () => setWeapon(state.weapon === 0 ? 1 : 0));
}
  return { initInput, setupTouch };
}
