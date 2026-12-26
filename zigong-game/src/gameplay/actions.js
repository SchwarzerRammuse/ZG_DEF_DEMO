// 玩法动作：武器/视角/骑乘/破坏/波及/守城挑战/提示横幅：createActions({...})
export function createActions({ $, CELL, LM, TAU, THREE, TIME_MODES, applyTime, bGrid, bigBanner, box, buildClusterMesh, buildingAt, buildings, getCamera, clamp, getClock, dirtyClusters, effH, enterCar, exitCar, explode, groundH, markClusterDirty, pieceDamage, collapseFrom, spawnPieceFall, clearPieceDebris, monsters, nearestCar, getPlayer, rand, getRideableDinos, getScene, sfx, spawnBuildingCollapse, spawnDebris, spawnDust, spawnFx, spawnMonster, spawnPuff, state, teleportTo, toastWrap, getCamPos, setCamPos, getCamClipT, setCamClipT, getCamDist, setCamDist, getCamShake, setCamShake }) {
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

// C8-C 表现层：件级落件（逐层时序/翻滚/落地堆积）+ 碎屑 + 多层尘土烟柱 + 材质专属音 + 镜头轻震
function spawnPieceDebris(b, res) {
  if (!res || !res.removed) return;
  const c = b.color, by = b._baseY || 0;
  const floors = b._floors || 1, h = b.h || 12, fl = h / floors;
  const levels = res.levels || 0, l0 = Number.isFinite(res.l0) ? res.l0 : 0;
  const centers = res.centers || [];
  const hit = res.hit || null;
  const foot = Math.max((b.hx0 || 0) * 2, (b.hz0 || 0) * 2) || b.radius * 2;
  const tall = h > foot * 1.19 && h > 11;   // 窄塔：倾倒感更明显（更晚、侧移更大）
  let dirX = 0, dirZ = 0;
  if (hit) {
    dirX = b.cx - hit[0]; dirZ = b.cz - hit[2];
    const dl = Math.hypot(dirX, dirZ);
    if (dl > 0.01) { dirX /= dl; dirZ /= dl; } else { dirX = 0; dirZ = 0; }
  } else if (levels > 0) {
    // 无爆点（脚本指定层坍塌）：确定性方向，避免 A/B 不可复现
    dirX = Math.cos(b.rid * 0.013); dirZ = Math.sin(b.rid * 0.013);
  }
  // 1) 件级落件：复用 debris 池；延迟期间保持原位，层越低越先落
  const cap = centers.length;
  const addFall = (px, py, pz, sx, sy, sz, col, ry, l, subDelay) => {
    let delay = subDelay, drift = 0;
    if (levels > 0) {
      const dl = Math.max(0, l - l0);
      delay += dl * (tall ? 0.105 : 0.085) + rand(0, 0.05);
      drift = dl * (tall ? 0.8 : 0.22) + rand(0, 0.3);
    } else {
      delay += rand(0.0, 0.05);
      drift = rand(0.1, 0.5);
    }
    const ox = px - b.cx, oz = pz - b.cz, ol = Math.hypot(ox, oz) || 1;
    let vx = (dirX * 0.6 + (ox / ol) * 0.55) * drift + rand(-0.3, 0.3);
    let vz = (dirZ * 0.6 + (oz / ol) * 0.55) * drift + rand(-0.3, 0.3);
    if (levels === 0 && hit) {   // 直接命中：碎块从爆点向外飞
      const hx = px - hit[0], hz = pz - hit[2], hl = Math.hypot(hx, hz) || 1;
      vx += (hx / hl) * rand(1.4, 3.4); vz += (hz / hl) * rand(1.4, 3.4);
    }
    const vy = levels > 0 ? rand(-0.4, 0.5) : rand(0.6, 2.4);
    const spin = levels > 0 ? rand(0.45, 1.8) : rand(1.4, 3.4);
    spawnPieceFall(px, py, pz, sx, sy, sz, col, {
      delay, vx, vy, vz, ry, rid: b.rid,
      rvx: rand(-spin, spin), rvy: rand(-spin * 0.5, spin * 0.5), rvz: rand(-spin, spin),
      life: rand(26, 40),
    });
  };
  for (let i = 0; i < cap; i++) {
    const s = centers[i];
    const cx = s[0], cy = s[1], cz = s[2], l = s[4], t = s[5], dx = s[6], dy = s[7], dz = s[8], yaw = s[9] || 0, ww = s[10] || 0;
    if (t === 2) {          // 屋顶壳 → 按开间切成 ≤3×3 块屋面板（避免整片巨板）
      const nx = clamp(Math.round(dx / 5), 1, 3), nz = clamp(Math.round(dz / 5), 1, 3);
      const rx = dx * 0.92 / nx, rz = dz * 0.92 / nz;
      const col = [Math.round(c[0] * 0.72 + 50), Math.round(c[1] * 0.72 + 50), Math.round(c[2] * 0.72 + 50)];
      for (let ix = 0; ix < nx; ix++) for (let iz = 0; iz < nz; iz++) {
        const px = cx - dx * 0.46 + (ix + 0.5) * rx, pz = cz - dz * 0.46 + (iz + 0.5) * rz;
        addFall(px, by + h - 0.1, pz, Math.max(1, rx), 0.42, Math.max(1, rz), col, 0, l, rand(0, 0.04));
      }
    } else if (t === 1) {   // 楼板 → 大面积按 2×2 分成板块
      const big = dx * dz > 90;
      const nx = big ? 2 : 1, nz = big ? 2 : 1;
      const rx = dx / nx, rz = dz / nz;
      for (let ix = 0; ix < nx; ix++) for (let iz = 0; iz < nz; iz++) {
        const px = cx - dx * 0.5 + (ix + 0.5) * rx, pz = cz - dz * 0.5 + (iz + 0.5) * rz;
        addFall(px, cy, pz, Math.max(0.8, rx), clamp(dy, 0.22, 0.45), Math.max(0.8, rz), [168, 166, 160], 0, l, rand(0, 0.03));
      }
    } else {                // 墙板：真实开间长 × 层高 × 0.22 m 厚，带朝向
      let sx, sy, sz, ry = 0;
      if (ww > 0.05) { sx = ww; sy = Math.max(0.5, dy); sz = 0.22; ry = yaw; }
      else if (dx < 0.25 && dz >= 0.25) { sx = 0.22; sy = Math.max(0.5, dy); sz = dz; }
      else if (dz < 0.25 && dx >= 0.25) { sx = dx; sy = Math.max(0.5, dy); sz = 0.22; }
      else { sx = Math.max(0.3, dx); sy = Math.max(0.5, dy); sz = Math.max(0.3, dz); }
      // R46（P3-R43-2 收尾）：落件墙板按立面近似——部分块取玻璃蓝灰（模拟带窗墙面碎裂混色），其余取接近立面受光后的墙色
      const glassBit = (i % 5 === 4);
      const col = glassBit
        ? [Math.round(52 + c[0] * 0.08), Math.round(74 + c[1] * 0.06), Math.round(92 + c[2] * 0.04)]
        : [Math.min(255, Math.round(c[0] * 1.03)), Math.min(255, Math.round(c[1] * 1.03)), Math.min(255, Math.round(c[2] * 1.03))];
      addFall(cx, cy, cz, sx, sy, sz, col, ry, l, 0);
    }
  }
  // 2) 小碎块（≤14，走既有 debris 池）
  const n = Math.min(14, Math.max(4, Math.min(res.removed, 14)));
  for (let i = 0; i < n && cap; i++) {
    const s = centers[i % cap];
    const sz = clamp(s[3] * 0.16, 0.35, 1.4);
    const col = s[5] === 1 || s[5] === 2 ? [168, 166, 160] : c;
    spawnDebris(s[0], s[1], s[2], rand(-3.4, 3.4), rand(0.6, 3.4), rand(-3.4, 3.4), sz * rand(0.8, 1.4), sz, sz * rand(0.8, 1.4), col, rand(2.4, 4.2), b.rid);
  }
  // 3) 尘土/烟
  const s0 = centers[0];
  if (s0) spawnDust(s0[0], Math.max(by + 0.5, s0[1]), s0[2], clamp(Math.max(3.5, Math.min(res.removed, 40) * 0.3), 3.5, 11));
  if (levels > 0) {
    // 逐层尘环：沿坍塌区高度分布
    const nRing = Math.min(6, Math.max(2, levels)) + (levels >= floors ? 2 : 0);
    for (let i = 0; i < nRing; i++) {
      const frac = nRing > 1 ? i / (nRing - 1) : 0;
      const y = by + clamp((l0 + frac * levels) * fl, 0.6, h);
      const a = Math.random() * TAU, rr = b.radius * rand(0.55, 1.05);
      spawnPuff('dust', b.cx + Math.cos(a) * rr, y, b.cz + Math.sin(a) * rr, Math.max(6, b.radius * rand(0.85, 1.3)), rand(1.6, 2.8), { vx: Math.cos(a) * rand(3, 8), vy: rand(0.2, 1.6), vz: Math.sin(a) * rand(3, 8), op: 0.38, s1: Math.max(10, b.radius * 1.9), drag: 0.92 });
    }
    // 楼底翻涌尘环
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * TAU + Math.random() * 0.6, rr = b.radius * rand(0.6, 1.05);
      spawnPuff('dust', b.cx + Math.cos(a) * rr, by + rand(1.0, 3.2), b.cz + Math.sin(a) * rr, Math.max(6, b.radius * rand(0.9, 1.4)), rand(1.4, 2.6), { vx: Math.cos(a) * rand(4, 9), vy: rand(0.6, 2.0), vz: Math.sin(a) * rand(4, 9), op: 0.45, s1: Math.max(12, b.radius * 2.2), drag: 0.92 });
    }
    if (levels >= 2) {   // 上升烟柱/尘云
      spawnPuff('smoke', b.cx + rand(-1, 1), by + h * 0.55, b.cz + rand(-1, 1), Math.max(8, b.radius * 1.1), rand(2.2, 3.4), { vx: rand(-0.6, 0.6), vy: rand(1.8, 3.2), vz: rand(-0.6, 0.6), op: 0.36, s1: Math.max(16, b.radius * 2.6), color: 0x9a9186, drag: 0.96 });
    }
    // 材质专属坍塌声
    const st = b.style | 0;
    sfx(st === 2 || st === 3 ? 'collapseGlass' : st === 4 ? 'collapseMetal' : 'collapseBrick');
    if (levels >= floors) sfx('collapse');
    const dCam = Math.hypot(b.cx - getCamera().position.x, b.cz - getCamera().position.z);
    setCamShake(Math.max(getCamShake(), clamp(1 - dCam / 160, 0, 1) * (levels >= floors ? 0.72 : 0.5) * (tall ? 1.15 : 1)));
  } else if (res.removed >= 3) {
    sfx('crumble');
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
  const rids = new Set();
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
        if (b._pieces) rids.add(b.rid);
        markClusterDirty(b); touched++;
      }
    }
  }
  // flush all dirty clusters
  let n = 0;
  for (const cl of Array.from(dirtyClusters)) { buildClusterMesh(cl); dirtyClusters.delete(cl); if (++n > 60) break; }
  if (touched) {
    if (clearPieceDebris) {
      clearPieceDebris(getPlayer().pos.x, getPlayer().pos.z, radius + 12);
      for (const rid of rids) clearPieceDebris(0, 0, 0, rid);   // 按栋清（滑出范围外的同栋落件）
    }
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
