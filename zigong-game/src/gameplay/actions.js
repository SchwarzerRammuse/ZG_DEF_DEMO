// 玩法动作：武器/视角/骑乘/破坏/波及/守城挑战/提示横幅：createActions({...})
export function createActions({ $, CELL, LM, TAU, THREE, TIME_MODES, applyTime, bGrid, bigBanner, box, buildClusterMesh, buildingAt, buildings, getCamera, clamp, getClock, dirtyClusters, effH, enterCar, exitCar, explode, groundH, markClusterDirty, pieceDamage, collapseFrom, monsters, nearestCar, getPlayer, rand, getRideableDinos, getScene, sfx, spawnBuildingCollapse, spawnDebris, spawnDust, spawnFx, spawnMonster, spawnPuff, state, teleportTo, toastWrap, getCamPos, setCamPos, getCamClipT, setCamClipT, getCamDist, setCamDist, getCamShake, setCamShake }) {
// =====================================================================
//  ACTIONS
// =====================================================================
function setWeapon(i) {
  state.weapon = i;
  document.querySelectorAll('#weaponSlots .slot').forEach((el, k) => el.classList.toggle('active', k === i));
  sfx('tick');
}
function toggleView() {
  state.view = state.view === 'tps' ? 'fps' : 'tps';
  toast(state.view === 'fps' ? '第一人称视角' : '第三人称视角', '');
}
function cycleTime() {
  state.timeIdx = (state.timeIdx + 1) % TIME_MODES.length;
  applyTime();
  toast(`时间切换 · ${TIME_MODES[state.timeIdx].name}`, '');
}
function shockwave() {
  state.cooldownQ = 5;
  const p = getPlayer().inCar ? new THREE.Vector3(getPlayer().inCar.x, 1.2, getPlayer().inCar.z) : getPlayer().pos;
  explode(p.x, groundH(p.x, p.z) + 1.2, p.z, 26, 320);
  toast('盐晶震退！', 'mint');
}
function interact() {
  if (getPlayer().inCar) { exitCar(); return; }
  if (getPlayer().onDino) { dismountDino(); return; }
  const car = nearestCar(6.5);
  if (car) { enterCar(car); return; }
  // nearest dino
  let best = null, bd = 11 * 11;
  for (const d of getRideableDinos()) {
    const dd = (d.x - getPlayer().pos.x) ** 2 + (d.z - getPlayer().pos.z) ** 2;
    if (dd < bd) { bd = dd; best = d; }
  }
  if (best) { mountDino(best); return; }
}
function makeRiderFigure() {
  const g = new THREE.Group();
  const jacket = new THREE.MeshLambertMaterial({ color: 0xf2c531 });
  const skin = new THREE.MeshLambertMaterial({ color: 0xf0c8a0 });
  const pants = new THREE.MeshLambertMaterial({ color: 0x1e2733 });
  g.add(box(0.66, 0.72, 0.4, jacket, 0, 5.42, 0.08));
  g.add(box(0.42, 0.4, 0.4, skin, 0, 6.0, 0.1));
  g.add(box(0.46, 0.14, 0.44, jacket, 0, 6.24, 0.08));
  for (const s of [-1, 1]) {
    const arm = box(0.2, 0.62, 0.22, jacket, s * 0.46, 5.5, 0.38); arm.rotation.x = -1.0; g.add(arm);
    g.add(box(0.22, 0.62, 0.28, pants, s * 0.42, 4.95, 0.34));
  }
  g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  return g;
}
function mountDino(d) {
  if (getPlayer().inCar) exitCar();
  if (!d.rider) { d.rider = makeRiderFigure(); d.model.add(d.rider); }
  d.rider.visible = true;
  getPlayer().onDino = d; d.mounted = true;
  getPlayer().model.visible = false;
  setCamDist(16); setCamPos(null); setCamClipT(1);
  sfx('roar');
  toast(`已骑乘 · ${d.name} · 左键喷吐龙息`, 'gold');
  setTimeout(() => sfx('roar'), 40);
}
function dismountDino() {
  const d = getPlayer().onDino; if (!d) return;
  if (d.rider) d.rider.visible = false;
  d.mounted = false; getPlayer().onDino = null;
  getPlayer().model.visible = true;
  getPlayer().pos.set(d.x - Math.sin(d.heading) * 3.5, 0, d.z - Math.cos(d.heading) * 3.5);
  if (buildingAt(getPlayer().pos.x, getPlayer().pos.z)) { getPlayer().pos.set(d.x + Math.cos(d.heading) * 4, 0, d.z - Math.sin(d.heading) * 4); }
  getPlayer().pos.y = groundH(getPlayer().pos.x, getPlayer().pos.z);
  setCamDist(8.5); setCamPos(null); setCamClipT(1);
  toast(`已离开 ${d.name}`, '');
}

function addScore(pts, pos) {
  const gained = Math.max(1, Math.round(pts * state.combo));
  state.score += gained;
  state.comboTimer = 3;
  state.hitStreak++;
  state.combo = clamp(1 + Math.floor(state.hitStreak / 10), 1, 8);
}
function resetCombo() { state.combo = 1; state.hitStreak = 0; }

function spawnPieceDebris(b, res) {
  if (!res || !res.removed) return;
  const c = b.color;
  const n = Math.min(20, Math.max(4, res.removed));
  for (let i = 0; i < n; i++) {
    const s = res.centers[i % res.centers.length];
    if (!s) break;
    const sz = clamp(s[3] * 0.16, 0.35, 1.4);
    const col = s[5] === 1 ? [168, 166, 160] : c;
    spawnDebris(s[0], s[1], s[2], rand(-3.4, 3.4), rand(0.6, 3.4), rand(-3.4, 3.4), sz * rand(0.8, 1.4), sz, sz * rand(0.8, 1.4), col, rand(2.4, 4.2));
  }
  const s0 = res.centers[0];
  spawnDust(s0[0], s0[1], s0[2], clamp(Math.max(3.5, res.removed * 0.9), 3.5, 11));
  if (res.levels > 0) {
    sfx('collapse');
    const by = b._baseY || 0;
    const dCam = Math.hypot(s0[0] - getCamera().position.x, s0[2] - getCamera().position.z);
    setCamShake(Math.max(getCamShake(), clamp(1 - dCam / 160, 0, 1) * 0.55));
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * TAU + Math.random() * 0.6, rr = b.radius * rand(0.6, 1.05);
      spawnPuff('dust', b.cx + Math.cos(a) * rr, by + rand(1.2, 3.4), b.cz + Math.sin(a) * rr, Math.max(6, b.radius * rand(0.9, 1.4)), rand(1.4, 2.6), { vx: Math.cos(a) * rand(4, 9), vy: rand(0.6, 2.0), vz: Math.sin(a) * rand(4, 9), op: 0.45, s1: Math.max(12, b.radius * 2.2), drag: 0.92 });
    }
  }
}
function damageBuilding(b, dmg, hitPos) {
  if (!b.alive) return;
  dmg = Math.round(dmg);
  b.hp -= dmg;
  addScore(dmg * 0.5, hitPos);
  const frac = b.hp / b.hpMax;
  if (b._pieces && hitPos && pieceDamage) {
    // C8：MODEL_DISTRICT 内建筑走件级破坏（球命中 → 件清零 → 支撑不足则逐层坍塌），不做整栋 stage 降高
    if (frac <= 0 && collapseFrom) {
      // 致命一击：从底层逐层清空件表再走全毁计分/提示，避免绕过件级直接整栋隐藏
      const res = collapseFrom(b, 0);
      res.live = 0;
      spawnPieceDebris(b, res);
      destroyBuilding(b, hitPos);
    } else {
      const res = pieceDamage(b, hitPos.x, hitPos.y, hitPos.z, clamp(1.5 + dmg * 0.045, 2.0, 6.0), dmg);
      spawnPieceDebris(b, res);
      // 件已全空 = 整栋塌完：转入既有全毁路径（隐藏 index 区间 / 计分 / 提示），重建仍可恢复
      if (res.removed && res.live === 0) destroyBuilding(b, hitPos);
    }
  } else if (frac <= 0) {
    destroyBuilding(b, hitPos);
  } else {
    const stage = frac < 0.25 ? 3 : frac < 0.5 ? 2 : frac < 0.78 ? 1 : 0;
    if (stage > b.stage) {
      b.stage = stage;
      markClusterDirty(b);
      spawnBuildingCollapseStage(b);
    }
  }
}
function spawnBuildingCollapseStage(b) {
  const h = effH(b), p = b.pts, n = p.length / 2, by = b._baseY || 0;
  let minX2 = 1e9, maxX2 = -1e9, minZ2 = 1e9, maxZ2 = -1e9;
  for (let i = 0; i < p.length; i += 2) { minX2 = Math.min(minX2, p[i]); maxX2 = Math.max(maxX2, p[i]); minZ2 = Math.min(minZ2, p[i + 1]); maxZ2 = Math.max(maxZ2, p[i + 1]); }
  for (let i = 0; i < 12; i++) {
    const x = rand(minX2, maxX2), z = rand(minZ2, maxZ2);
    const sz = rand(0.8, 1.9);
    spawnDebris(x, by + h + rand(0, 4), z, rand(-3, 3), rand(1, 4), rand(-3, 3), sz * rand(0.8, 1.5), sz, sz, b.color, rand(2.5, 4.5));
  }
  spawnDust(b.cx, by + h + 2, b.cz, Math.max(4, b.radius * 0.8));
  // 楼底四周翻涌的尘土环
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * TAU + Math.random() * 0.5, rr = b.radius * rand(0.7, 1.05);
    spawnPuff('dust', b.cx + Math.cos(a) * rr, by + rand(1.2, 3.2), b.cz + Math.sin(a) * rr, Math.max(7, b.radius * rand(1.0, 1.5)), rand(1.6, 2.8), { vx: Math.cos(a) * rand(5, 10), vy: rand(0.8, 2.2), vz: Math.sin(a) * rand(5, 10), op: 0.5, s1: Math.max(14, b.radius * 2.6), drag: 0.92 });
  }
}
function destroyBuilding(b) {
  if (!b.alive) return;
  const by = b._baseY || 0;
  b.alive = false; b.stage = 4; b.hp = 0;
  state.destroyed++;
  markClusterDirty(b);
  spawnBuildingCollapse(b);
  spawnDust(b.cx, by + 4, b.cz, Math.max(6, b.radius));
  spawnFx('ring', b.cx, by + 0.6, b.cz, Math.max(10, b.radius * 1.6), 0.5);
  addScore(320 + b.h * 8);
  sfx('collapse');
  const dCam = Math.hypot(b.cx - getCamera().position.x, b.cz - getCamera().position.z);
  setCamShake(Math.max(getCamShake(), clamp(1 - dCam / 200, 0, 1) * 0.8));
  if (b.name && b.h > 14) toast(`「${b.name}」被拆除了！`, 'gold');
}

function rebuildNearby(radius) {
  let touched = 0;
  const seen = new Set();
  const gx0 = Math.floor((getPlayer().pos.x - radius) / CELL), gx1 = Math.floor((getPlayer().pos.x + radius) / CELL);
  const gz0 = Math.floor((getPlayer().pos.z - radius) / CELL), gz1 = Math.floor((getPlayer().pos.z + radius) / CELL);
  for (let gx = gx0; gx <= gx1; gx++) for (let gz = gz0; gz <= gz1; gz++) {
    const arr = bGrid.get(gx * 100003 + gz);
    if (!arr) continue;
    for (const bi of arr) {
      if (seen.has(bi)) continue; seen.add(bi);
      const b = buildings[bi];
      if (Math.hypot(b.cx - getPlayer().pos.x, b.cz - getPlayer().pos.z) > radius) continue;
      if (!b.alive || b.stage > 0 || b.hp < b.hpMax) {
        b.alive = true; b.hp = b.hpMax; b.stage = 0;
        markClusterDirty(b); touched++;
      }
    }
  }
  // flush all dirty clusters
  let n = 0;
  for (const cl of Array.from(dirtyClusters)) { buildClusterMesh(cl); dirtyClusters.delete(cl); if (++n > 60) break; }
  if (touched) {
    toast(`街区已重建 · 修复 ${touched} 栋建筑`, 'mint');
    for (let i = 0; i < 6; i++) {
      const dx = getPlayer().pos.x + rand(-radius * 0.5, radius * 0.5), dz = getPlayer().pos.z + rand(-radius * 0.5, radius * 0.5);
      spawnDust(dx, groundH(dx, dz) + 1.5, dz, 6);
    }
    sfx('rebuild');
  }
}

function hurtPlayer(dmg) {
  if (getPlayer().dead || state.mode !== 'play') return;
  if (getPlayer().inCar) {
    getPlayer().hp -= dmg * 0.6;
  } else getPlayer().hp -= dmg;
  getPlayer().lastHurt = getClock().elapsed;
  setCamShake(Math.max(getCamShake(), 0.35));
  sfx('hurt');
  if (getPlayer().hp <= 0) {
    getPlayer().hp = 0;
    getPlayer().dead = true; getPlayer().deadTimer = 2.2;
    resetCombo();
    if (getPlayer().inCar) exitCar();
    if (getPlayer().onDino) dismountDino();
    bigBannerShow('倒下了', '盐都医院正在赶来…', 2.0);
    sfx('hurt');
  }
}
function respawnPlayer() {
  // nearest landmark
  let best = LM[0], bd = Infinity;
  for (const lm of LM) { const d = (lm.x - getPlayer().pos.x) ** 2 + (lm.z - getPlayer().pos.z) ** 2; if (d < bd) { bd = d; best = lm; } }
  teleportTo(best.x, best.z, true);
  getPlayer().hp = getPlayer().hpMax; getPlayer().dead = false; getPlayer().deadTimer = 0;
  toast(`在「${best.name}」附近醒来 · 继续守护盐都`, 'mint');
}

// wave challenge
function toggleWave() {
  if (state.waveActive) {
    state.waveActive = false; state.wave = 0; state.waveTimer = 0;
    for (const m of monsters) { m.alive = false; getScene().remove(m.model); }
    monsters.length = 0; state.waveAlive = 0;
    toast('守城挑战已中止', '');
    $('challengeBar').hidden = true; $('challengeTag').hidden = true;
    return;
  }
  state.waveActive = true; state.wave = 1; state.waveTimer = 0;
  $('challengeTag').hidden = false;
  toast('守城挑战开始！盐晶怪正在逼近', 'gold');
  spawnWave();
  sfx('horn');
}
function spawnWave() {
  const w = state.wave;
  const isBoss = w % 5 === 0;
  let count = Math.min(5 + w * 2, 16);
  if (isBoss) count = Math.max(4, count - 4);
  state.waveTotal = count + (isBoss ? 1 : 0);
  state.waveAlive = state.waveTotal;
  for (let i = 0; i < count; i++) { if (!spawnMonster(false)) state.waveAlive--; }
  if (isBoss) {
    if (spawnMonster(true)) { bigBannerShow('首领来袭', `第 ${w} 波 · 沉钟盐龙`, 2.4); sfx('roar'); }
    else state.waveAlive--;
  } else {
    bigBannerShow(`第 ${w} 波`, `盐晶怪 × ${count}`, 1.6);
  }
  $('challengeBar').hidden = false;
}
function updateWave(dt) {
  if (!state.waveActive) return;
  state.waveAlive = monsters.reduce((n, m) => n + (m.alive ? 1 : 0), 0);
  if (state.waveAlive === 0) {
    if (state.waveTimer <= 0) {
      state.waveTimer = 3.2;
      addScore(260 + state.wave * 120);
      toast(`第 ${state.wave} 波清除！奖励 +${260 + state.wave * 120}`, 'gold');
      if (state.wave % 5 === 0) bigBannerShow('首领已倒下', '盐都暂时安全了', 1.8);
      state.wave++;
    } else {
      state.waveTimer -= dt;
      if (state.waveTimer <= 0) { state.waveTimer = 0; spawnWave(); }
    }
  }
}

// score / toast / banner
function toast(text, cls) {
  const el = document.createElement('div');
  el.className = 'toast ' + (cls || '');
  el.textContent = text;
  toastWrap.appendChild(el);
  while (toastWrap.children.length > 4) toastWrap.removeChild(toastWrap.firstChild);
  setTimeout(() => { el.classList.add('fade'); setTimeout(() => el.remove(), 520); }, 2200);
}
let bannerTimer = null;
function bigBannerShow(title, sub, dur) {
  $('bigBannerTitle').textContent = title;
  $('bigBannerSub').textContent = sub || '';
  bigBanner.hidden = false;
  bigBanner.style.animation = 'none'; void bigBanner.offsetWidth; bigBanner.style.animation = '';
  clearTimeout(bannerTimer);
  bannerTimer = setTimeout(() => { bigBanner.hidden = true; }, (dur || 2) * 1000);
}
let hitMarkerTimer = null;
function hitMarker() {
  const el = $('hitMarker');
  el.classList.remove('show'); void el.offsetWidth; el.classList.add('show');
}

  return { setWeapon, toggleView, cycleTime, shockwave, interact, makeRiderFigure, mountDino, dismountDino, addScore, resetCombo, damageBuilding, spawnBuildingCollapseStage, destroyBuilding, rebuildNearby, hurtPlayer, respawnPlayer, toggleWave, spawnWave, updateWave, toast, bigBannerShow, hitMarker };
}
