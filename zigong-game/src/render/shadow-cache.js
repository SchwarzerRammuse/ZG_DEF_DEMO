// V4.0 B3：静态阴影缓存（r128 WebGLShadowMap 仅支持全局 autoUpdate/needsUpdate，无 per-light autoUpdate）
// 策略：关闭每帧阴影重绘，仅在脏标记（时间/画质切换）、玩家位移超过阈值或固定低频间隔时刷新一次；
//       静态建筑/地标阴影几乎完全缓存，移动角色/车辆的阴影随低频刷新更新（运动阴影层为可选后续项）。
export const SHADOW_UPDATE_INTERVAL = 0.2;   // 低频刷新间隔（秒）
export const SHADOW_MOVE_STEP = 4;            // 玩家位移超过该距离（米）时刷新阴影相机跟随

export function createShadowCache({ getRenderer, getPlayer, getState }) {
  let inited = false;
  let dirty = true;
  let lastReason = 'init';
  let timer = 0;
  let lastX = NaN, lastZ = NaN;
  let lastMode = '';
  let updates = 0, frames = 0, skipped = 0;

  function init() {
    const r = getRenderer();
    if (!r || !r.shadowMap) return false;
    r.shadowMap.autoUpdate = false;
    r.shadowMap.needsUpdate = true;
    inited = true;
    dirty = true;
    lastReason = 'init';
    timer = 0;
    lastX = NaN; lastZ = NaN;
    return true;
  }

  function markDirty(reason) {
    dirty = true;
    lastReason = reason || 'manual';
  }

  function tick(dt) {
    const r = getRenderer();
    if (!r || !r.shadowMap || !inited) return false;
    frames++;
    if (!r.shadowMap.enabled) { skipped++; return false; }
    const st = getState ? getState() : null;
    const mode = st ? st.mode : '';
    const p = getPlayer ? getPlayer() : null;
    timer += dt || 0;
    let why = null;
    if (dirty) { why = lastReason; dirty = false; }
    else if (p && p.pos && isFinite(lastX) && isFinite(lastZ) && Math.hypot(p.pos.x - lastX, p.pos.z - lastZ) > SHADOW_MOVE_STEP) { why = 'move'; }
    else if (!p || !p.pos || !isFinite(lastX)) { why = 'follow'; }
    else if (mode !== lastMode && mode === 'play') { why = 'resume'; }
    else if ((!st || mode === 'play') && timer >= SHADOW_UPDATE_INTERVAL) { why = 'interval'; }
    lastMode = mode;
    if (!why) { skipped++; return false; }
    r.shadowMap.needsUpdate = true;
    updates++;
    timer = 0;
    lastReason = why;
    if (p && p.pos) { lastX = p.pos.x; lastZ = p.pos.z; }
    return true;
  }

  function stats() {
    const r = getRenderer();
    return {
      enabled: inited,
      autoUpdate: !!(r && r.shadowMap && r.shadowMap.autoUpdate),
      updates, frames, skipped,
      lastReason,
      updateRatio: frames ? +(updates / frames).toFixed(4) : 0,
      interval: SHADOW_UPDATE_INTERVAL,
      moveStep: SHADOW_MOVE_STEP,
    };
  }

  return { init, markDirty, tick, stats };
}