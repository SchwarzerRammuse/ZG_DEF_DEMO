// V4.0 B3：静态阴影缓存（r128 WebGLShadowMap 仅支持全局 autoUpdate/needsUpdate，无 per-light autoUpdate）
// 策略：关闭每帧阴影重绘，仅在脏标记（时间/画质切换）、传送/大位移或自适应间隔到期时刷新一次。
// 自适应间隔：按玩家（含坐骑）速度维持阴影滞后不超过 SHADOW_LAG_BUDGET 米（稳态 0.5 m，突变起步因间隔立即收紧，实测 ≤0.5 m）；静止 0.2 s（5 次/秒，60 fps 下约 92% 帧跳过阴影 pass；updateRatio 随帧率变化，验收以 updates/s 为主）。
// 动态投影体：420 行人为 InstancedMesh、可骑乘恐龙与骑手会投影；速度越快刷新越密，高速时按 60 Hz 上限刷新（60 Hz 屏逐帧）。
// 代价说明：静止/步行时行人阴影有 ≤0.2 s / ≤0.5 m 级低频台阶；彻底解（动态投影体单独阴影层）留待 B1 及后续。
export const SHADOW_MAX_INTERVAL = 0.2;      // 静止/低速刷新上限（秒）
export const SHADOW_MIN_INTERVAL = 1 / 60;   // 刷新下限：约 60 Hz（逐帧）
export const SHADOW_LAG_BUDGET = 0.5;        // 目标：阴影跟随点与本体最大滞后（米）
export const SHADOW_MOVE_STEP = 4;           // 单帧/累计位移超过该值（传送、高速坐骑）时立即刷新（兜底）

export function createShadowCache({ getRenderer, getPlayer, getState }) {
  let inited = false;
  let dirty = true;
  let dirtyReason = 'init';
  let lastDirtyReason = 'init';
  let lastUpdateReason = 'init';
  let timer = 0;
  let prevX = NaN, prevZ = NaN;       // 上一帧位置（用于估算速度）
  let followX = NaN, followZ = NaN;   // 上次刷新时玩家位置（阴影相机跟随点）
  let speed = 0;
  let currentInterval = SHADOW_MAX_INTERVAL;
  let lastMode = '';
  let updates = 0, frames = 0, skipped = 0;
  const byReason = Object.create(null);

  function init() {
    const r = getRenderer();
    if (!r || !r.shadowMap) return false;
    r.shadowMap.autoUpdate = false;
    r.shadowMap.needsUpdate = true;
    inited = true;
    dirty = true;
    dirtyReason = 'init';
    lastDirtyReason = 'init';
    lastUpdateReason = 'init';
    timer = 0;
    prevX = NaN; prevZ = NaN;
    followX = NaN; followZ = NaN;
    speed = 0;
    currentInterval = SHADOW_MAX_INTERVAL;
    return true;
  }

  function markDirty(reason) {
    dirty = true;
    dirtyReason = reason || 'manual';
    lastDirtyReason = dirtyReason;
  }

  function tick(dt) {
    const r = getRenderer();
    if (!r || !r.shadowMap || !inited) return false;
    frames++;
    if (!r.shadowMap.enabled) { skipped++; return false; }
    const st = getState ? getState() : null;
    const mode = st ? st.mode : '';
    const p = getPlayer ? getPlayer() : null;
    const step = dt || 0;
    // 速度估算：逐帧位置差分 + 指数平滑（用于展示/稳态）；间隔取「平滑速度与瞬时速度较大者」，
    // 使突变起步立刻缩间隔（避免 3-4 帧的低估把瞬态滞后推高到 >0.5 m）；raw 上限 60 m/s 防传送后长时间逐帧。
    let movedFrame = 0;
    let effSpeed = speed;
    if (p && p.pos) {
      if (isFinite(prevX) && isFinite(prevZ)) {
        movedFrame = Math.hypot(p.pos.x - prevX, p.pos.z - prevZ);
        const raw = step > 0 ? Math.min(60, movedFrame / step) : 0;
        speed = speed * 0.7 + raw * 0.3;
        effSpeed = Math.max(speed, raw);
      }
      prevX = p.pos.x; prevZ = p.pos.z;
    } else { speed = 0; effSpeed = 0; }
    // 自适应间隔：刷新上限 60 Hz（60 Hz 屏为逐帧，144 Hz 屏隔 2–3 帧）；<20 m/s 用 0.5/speed，上下限 [1/60, 0.2]
    currentInterval = effSpeed >= 20 ? SHADOW_MIN_INTERVAL
      : Math.max(SHADOW_MIN_INTERVAL, Math.min(SHADOW_MAX_INTERVAL, SHADOW_LAG_BUDGET / Math.max(1, effSpeed)));
    timer += step;
    let why = null;
    if (dirty) { why = dirtyReason; dirty = false; }
    else if (!p || !p.pos || !isFinite(followX) || !isFinite(followZ)) { why = 'follow'; }
    else if (movedFrame > SHADOW_MOVE_STEP) { why = 'move'; }
    else if (mode !== lastMode && mode === 'play') { why = 'resume'; }
    else if (timer + 1e-6 >= currentInterval) { why = 'interval'; }
    lastMode = mode;
    if (!why) { skipped++; return false; }
    r.shadowMap.needsUpdate = true;
    updates++;
    timer = 0;
    lastUpdateReason = why;
    byReason[why] = (byReason[why] || 0) + 1;
    if (p && p.pos) { followX = p.pos.x; followZ = p.pos.z; }
    return true;
  }

  function stats() {
    const r = getRenderer();
    const p = getPlayer ? getPlayer() : null;
    const followLag = (p && p.pos && isFinite(followX) && isFinite(followZ))
      ? +Math.hypot(p.pos.x - followX, p.pos.z - followZ).toFixed(2) : 0;
    return {
      enabled: inited,
      autoUpdate: !!(r && r.shadowMap && r.shadowMap.autoUpdate),
      updates, frames, skipped,
      updateRatio: frames ? +(updates / frames).toFixed(4) : 0,
      dirtyReason: dirty ? dirtyReason : null,
      lastDirtyReason,
      lastUpdateReason,
      lastReason: lastUpdateReason,   // 兼容旧探针字段
      byReason: { ...byReason },
      speed: +speed.toFixed(2),
      currentInterval: +currentInterval.toFixed(4),
      maxInterval: SHADOW_MAX_INTERVAL,
      minInterval: +SHADOW_MIN_INTERVAL.toFixed(4),
      lagBudget: SHADOW_LAG_BUDGET,
      moveStep: SHADOW_MOVE_STEP,
      followLag,
    };
  }

  return { init, markDirty, tick, stats };
}
