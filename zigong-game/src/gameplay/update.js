import { REBUILD_HOLD_SEC } from '../core/constants.js';
// 逐帧更新：玩家/载具/恐龙/拾取物/怪物与总调度：createUpdate({...})
export function createUpdate({ DATA, THREE, addScore, buildingAt, cliffAt, getCamShake, setCamShake, getCamYaw, clamp, collidePlayerCar, applyCarDamage, damageBuilding, resetCombo, respawnPlayer, fireProjectile, flushDirtyClusters, getWaterMat, groundH, keys, lerp, getPickups, rand, getRideableDinos, sfx, spawnDebrisBurst, spawnPuff, state, toast, touch, traffic, updateCarLights, updateFx, updateLamps, updateLooseCars, updateMonsters, updatePeds, updateProjectiles, updateTraffic, updateWave, getPlayer, getCamera, getClock, getFerrisWheel, pointInPoly, rebuildNearby }) {
// =====================================================================
//  GAME UPDATE
// =====================================================================
function getMoveInput() {
  let ix = 0, iy = 0;
  if (keys['w'] || keys['arrowup']) iy += 1;
  if (keys['s'] || keys['arrowdown']) iy -= 1;
  if (keys['d'] || keys['arrowright']) ix += 1;
  if (keys['a'] || keys['arrowleft']) ix -= 1;
  if (state.isTouch) { ix += touch.moveX; iy += touch.moveY; }
  const m = Math.hypot(ix, iy);
  if (m > 1) { ix /= m; iy /= m; }
  return [ix, iy];
}

function updatePlayer(dt) {
  if (getPlayer().dead) {
    getPlayer().deadTimer -= dt;
    if (getPlayer().deadTimer <= 0) respawnPlayer();
    return;
  }
  const fx = -Math.sin(getCamYaw()), fz = -Math.cos(getCamYaw());
  const rx = -fz, rz = fx;
  const [ix, iy] = getMoveInput();
  const mvx = fx * iy + rx * ix, mvz = fz * iy + rz * ix;
  const moving = Math.hypot(mvx, mvz) > 0.05;
  getPlayer().moving = moving ? 1 : 0;

  if (getPlayer().inCar) {
    updateCar(dt);
    return;
  }
  if (getPlayer().onDino) {
    const d = getPlayer().onDino;
    const sprint = keys['shift'] ? 1.35 : 1;
    const sp = 19 * sprint;
    if (moving) {
      const len = Math.hypot(mvx, mvz);
      const dx = (mvx / len) * sp, dz = (mvz / len) * sp;
      const nx = d.x + dx * dt, nz = d.z + dz * dt;
      let ax = d.x, az = d.z;
      if (!buildingAt(nx, d.z) && !(cliffAt && cliffAt(nx, d.z) && !cliffAt(d.x, d.z))) ax = nx;
      if (!buildingAt(ax, nz) && !(cliffAt && cliffAt(ax, nz) && !cliffAt(ax, d.z))) az = nz;
      d.x = ax; d.z = az;
      d.heading = Math.atan2(mvx, mvz);
      d.walkT += dt * sp * 0.55;
    }
    const dgy = groundH(d.x, d.z);
    d.model.position.set(d.x, dgy + Math.abs(Math.sin(d.walkT)) * 0.22, d.z);
    d.model.rotation.y = d.heading;
    animateDino(d, moving, dt);
    getPlayer().pos.set(d.x, dgy, d.z);
    // fireball
    state.fireCd -= dt;
    if (keys.fire && state.fireCd <= 0) {
      state.fireCd = 0.4;
      fireRocket(8);
    }
    return;
  }

  // on foot
  const sprint = keys['shift'] ? 1 : 0;
  const inWater = isInWater(getPlayer().pos.x, getPlayer().pos.z);
  const speed = (sprint ? 12.5 : 6.8) * (inWater ? 0.5 : 1);
  if (moving) {
    const nx = getPlayer().pos.x + mvx * speed * dt, nz = getPlayer().pos.z + mvz * speed * dt;
    let ax = getPlayer().pos.x, az = getPlayer().pos.z;
    if (!buildingAt(nx, getPlayer().pos.z) && !(cliffAt && cliffAt(nx, getPlayer().pos.z) && !cliffAt(getPlayer().pos.x, getPlayer().pos.z))) ax = nx;
    if (!buildingAt(ax, nz) && !(cliffAt && cliffAt(ax, nz) && !cliffAt(ax, getPlayer().pos.z))) az = nz;
    getPlayer().pos.x = ax; getPlayer().pos.z = az;
    getPlayer().heading = Math.atan2(mvx, mvz);
    getPlayer().walkT += dt * speed * 1.15;
  }
  // jump / gravity（贴地：跟随地形高度，走上坡自动抬升，走下坡自然落回）
  const px0 = getPlayer().pos.x, pz0 = getPlayer().pos.z;
  const gh0 = groundH(px0, pz0);
  if (getPlayer().grounded) getPlayer().coyote = 0.12; else getPlayer().coyote = Math.max(0, (getPlayer().coyote || 0) - dt);
  if (getPlayer().jumpBuf > 0) getPlayer().jumpBuf = Math.max(0, getPlayer().jumpBuf - dt);
  const wantJump = getPlayer().jumpBuf > 0 || keys[' '];
  if (wantJump && (getPlayer().grounded || getPlayer().coyote > 0) && getPlayer().vy <= 0.01) {
    getPlayer().vy = inWater ? 7.6 : 10.5;
    getPlayer().grounded = false; getPlayer().coyote = 0; getPlayer().jumpBuf = 0;
    sfx('tick');
  }
  if (!getPlayer().grounded) {
    getPlayer().vy -= 30 * dt;
    getPlayer().pos.y += getPlayer().vy * dt;
    if (getPlayer().pos.y <= gh0 && getPlayer().vy <= 0) { getPlayer().pos.y = gh0; getPlayer().vy = 0; getPlayer().grounded = true; }
  } else getPlayer().pos.y = gh0;
  getPlayer().model.position.copy(getPlayer().pos);
  getPlayer().model.rotation.y = getPlayer().heading;
  // animation
  const ud = getPlayer().model.userData;
  if (moving) {
    const sw = Math.sin(getPlayer().walkT) * 0.75;
    ud.legL.rotation.x = sw; ud.legR.rotation.x = -sw;
    ud.armL.rotation.x = -sw * 0.8; ud.armR.rotation.x = 0.25; // gun hand forward-ish
  } else {
    ud.legL.rotation.x = lerp(ud.legL.rotation.x, 0, dt * 10); ud.legR.rotation.x = lerp(ud.legR.rotation.x, 0, dt * 10);
    ud.armL.rotation.x = lerp(ud.armL.rotation.x, 0, dt * 10); ud.armR.rotation.x = lerp(ud.armR.rotation.x, 0.25, dt * 10);
  }
  // health regen
  if (getClock().elapsed - getPlayer().lastHurt > 5 && getPlayer().hp < getPlayer().hpMax) getPlayer().hp = Math.min(getPlayer().hpMax, getPlayer().hp + dt * 6);

  // shooting
  state.fireCd -= dt;
  if (keys.fire && state.fireCd <= 0) {
    if (state.weapon === 0) { state.fireCd = 0.11; firePulse(); }
    else { state.fireCd = 0.85; fireRocket(0); }
  }
  // rebuild hold
  if (keys['e']) {
    state.rebuildHold += dt;
    if (state.rebuildHold >= REBUILD_HOLD_SEC) { state.rebuildHold = 0; rebuildNearby(260); }
  } else state.rebuildHold = 0;
}

function animateDino(d, moving, dt) {
  const ud = d.model.userData;
  if (!ud || !ud.tailSegs) return;
  const t = d.walkT || 0;
  ud.tailSegs.forEach((seg, i) => { seg.position.x = Math.sin(t * 1.6 - i * 0.7) * 0.55; });
  if (moving) { ud.legs.forEach((l, i) => { l.position.z = -0.5 + Math.sin(t * 2.1 + i * Math.PI) * 0.9; }); }
  else { ud.legs.forEach((l) => { l.position.z = lerp(l.position.z, -0.5, dt * 5); }); }
}

function firePulse() {
  const dir = getShotDir();
  const origin = getShotOrigin(dir);
  fireProjectile(origin, dir, 0);
}
function fireRocket(type) {
  const dir = getShotDir();
  const origin = getShotOrigin(dir);
  fireProjectile(origin, dir, 1);
}
function getAimDir() {
  const d = new THREE.Vector3();
  getCamera().getWorldDirection(d);
  return d;
}
function getShotDir() {
  const d = getAimDir();
  // converge slightly toward a point ahead
  const aim = getCamera().position.clone().addScaledVector(d, 55);
  const origin = getShotOrigin(d);
  return aim.sub(origin).normalize();
}
function getShotOrigin(dir) {
  if (state.view === 'fps' && !getPlayer().inCar && !getPlayer().onDino) {
    return new THREE.Vector3(getCamera().position.x, getCamera().position.y - 0.15, getCamera().position.z).addScaledVector(dir, 0.8);
  }
  if (getPlayer().onDino) {
    const d = getPlayer().onDino;
    return new THREE.Vector3(d.x + Math.sin(d.heading) * 5.2, groundH(d.x, d.z) + 6.6, d.z + Math.cos(d.heading) * 5.2);
  }
  return new THREE.Vector3(getPlayer().pos.x, getPlayer().pos.y + 1.9, getPlayer().pos.z).addScaledVector(dir, 1.1).add(new THREE.Vector3(0, 0, 0));
}

function updateCar(dt) {
  const car = getPlayer().inCar;
  const type = car.type, maxF = type.max;
  const thr = keys['w'] || keys['arrowup'] ? 1 : 0;
  const brk = keys['s'] || keys['arrowdown'] ? 1 : 0;
  const hand = keys[' '] ? 1 : 0;
  const steerIn = (keys['a'] || keys['arrowleft'] ? 1 : 0) - (keys['d'] || keys['arrowright'] ? 1 : 0);
  // 车身坐标系：forward = (sin h, cos h)，right = (-cos h, sin h)
  let fx = Math.sin(car.heading), fz = Math.cos(car.heading);
  let rx = -fz, rz = fx;
  let vF = car.vx * fx + car.vz * fz;      // 纵向前进速度
  let vL = car.vx * rx + car.vz * rz;      // 横向侧滑速度
  // 转向角（速度越快转向幅度越小）
  const steerMax = 0.62 * (1 - 0.58 * clamp(Math.abs(vF) / maxF, 0, 1));
  car.steer = lerp(car.steer, steerIn * steerMax, Math.min(1, dt * 8));
  // 油门 / 刹车 / 阻力
  const accelF = type.sports ? 23 : type.bus ? 11 : 18;
  if (thr) vF += accelF * dt * (vF < 0 ? 1.7 : (0.35 + 0.65 * (1 - clamp(vF / maxF, 0, 1))));
  if (brk) {
    if (vF > 0.8) vF -= (type.sports ? 34 : 28) * dt;
    else vF -= 11 * dt;
  }
  if (!thr && !brk) {
    const drag = (2.4 + Math.abs(vF) * 0.17) * dt;
    vF -= Math.sign(vF) * Math.min(Math.abs(vF), drag);
  }
  if (hand) { vF -= Math.sign(vF) * Math.min(Math.abs(vF), (type.bus ? 12 : 9) * dt); sfx('tick'); }
  vF = clamp(vF, -12, maxF);
  // 偏航：速度太低转不动；高速转向变钝；手刹提高甩尾角速度
  const speedK = clamp(Math.abs(vF) / 6, 0, 1) * (1 - 0.4 * clamp(Math.abs(vF) / maxF, 0, 1));
  let yawRate = car.steer * 3.0 * speedK * Math.sign(vF || 1);
  if (hand && Math.abs(vF) > 5) yawRate *= 1.8;
  car.heading += yawRate * dt;
  // 侧向抓地：普通状态很快吃掉侧滑，手刹时保留侧滑形成漂移
  const gripKeep = Math.pow(hand ? 0.90 : (type.bus ? 0.78 : 0.87), dt * 60);
  vL = vL * gripKeep + yawRate * vF * dt * (hand ? 0.85 : 0.42);
  vL = clamp(vL, -maxF * 0.9, maxF * 0.9);
  // 重新合成世界速度
  fx = Math.sin(car.heading); fz = Math.cos(car.heading);
  rx = -fz; rz = fx;
  car.vx = fx * vF + rx * vL;
  car.vz = fz * vF + rz * vL;
  const nx = car.x + car.vx * dt, nz = car.z + car.vz * dt;
  const b = buildingAt(nx, nz);
  const cliffHit = !b && cliffAt && cliffAt(nx, nz) && !cliffAt(car.x, car.z);
  if (b || cliffHit) {
    const spd = Math.hypot(car.vx, car.vz);
    if (b && spd > 7) {
      const cgy = groundH(nx, nz);
      damageBuilding(b, 30 + spd * 9, new THREE.Vector3(nx, cgy + 1.2, nz));
      spawnDebrisBurst(nx, cgy + 1.4, nz, 8, b.color, 3 + spd * 0.25);
      if (spd > 14) { spawnPuff('dust', nx, cgy + 1.6, nz, 5, 1.1, { op: 0.45 }); spawnPuff('dust', nx + rand(-2, 2), cgy + 1.2, nz + rand(-2, 2), 4, 0.9, { op: 0.4 }); }
      sfx('boom');
      setCamShake(Math.max(getCamShake(), 0.55));
    } else if (cliffHit && spd > 4) {
      const cgy = groundH(car.x, car.z);
      spawnPuff('dust', nx, cgy + 1.0, nz, 2.2, 0.8, { op: 0.35 });
      sfx('thud'); setCamShake(Math.max(getCamShake(), 0.22));
    } else if (!cliffHit && spd > 3.5) { sfx('thud'); }
    if (b && spd > 3.5 && applyCarDamage) applyCarDamage(car, spd);
    car.vx *= cliffHit ? -0.12 : -0.24; car.vz *= cliffHit ? -0.12 : -0.24;
  } else {
    car.x = nx; car.z = nz;
  }
  if (isInWater(car.x, car.z)) { car.vx *= (1 - dt * 1.8); car.vz *= (1 - dt * 1.8); }
  collidePlayerCar(car);
  car.speed = car.vx * fx + car.vz * fz;
  // ---- 车身姿态：侧倾、俯仰、转向轮、轮胎烟 ----
  const spdN = clamp(Math.abs(car.speed) / maxF, 0, 1);
  const wantRoll = clamp(-car.steer * spdN * 0.55 - vL * 0.012, -0.16, 0.16);
  car.roll = lerp(car.roll || 0, wantRoll, Math.min(1, dt * 6));
  const accel = (car.speed - (car.prevVF || 0)) / Math.max(dt, 0.0001);
  car.prevVF = car.speed;
  const wantPitch = clamp(accel * 0.004, -0.06, 0.06);
  car.pitch = lerp(car.pitch || 0, wantPitch, Math.min(1, dt * 5));
  const cy = groundH(car.x, car.z);
  // 纵向坡度自适应：上坡抬头、下坡低头
  const slopePitch = -Math.atan2(groundH(car.x + fx * 2.2, car.z + fz * 2.2) - groundH(car.x - fx * 2.2, car.z - fz * 2.2), 4.4);
  car.model.position.set(car.x, cy, car.z);
  car.model.rotation.set((car.pitch || 0) + slopePitch + (car.dmgPitch || 0), car.heading, car.roll + (car.dmgRoll || 0));
  if ((car.damage || 0) >= 2) {
    car.dmgSmokeT = (car.dmgSmokeT || 0) + dt;
    if (car.dmgSmokeT > 0.32) {
      car.dmgSmokeT = 0;
      spawnPuff('smoke', car.x - fx * type.len * 0.28, cy + 1.05, car.z - fz * type.len * 0.28, 0.7, 0.9, { op: 0.3, color: 0x6d6f76 });
    }
  }
  const ud = car.model.userData;
  const wheels = ud.wheels || [];
  for (const w of wheels) w.rotation.x += (car.speed / 0.44) * dt;
  for (const pv of (ud.frontPivots || [])) pv.rotation.y = car.steer * 0.85;
  // 刹车灯
  if (ud.tailMat) ud.tailMat.color.setHex(brk || hand ? 0xff3a2c : 0x8a1d16);
  // 漂移 / 手刹 轮胎烟
  car.smokeT = (car.smokeT || 0) - dt;
  if ((Math.abs(vL) > 4.5 || (hand && Math.abs(car.speed) > 6)) && car.smokeT <= 0) {
    car.smokeT = 0.045;
    for (const sx of [-1, 1]) {
      const px = car.x - fx * type.len * 0.31 + rx * sx * (type.w / 2 - 0.15);
      const pz = car.z - fz * type.len * 0.31 + rz * sx * (type.w / 2 - 0.15);
      spawnPuff('smoke', px, groundH(px, pz) + 0.45, pz, 2.2, 0.75, { vx: -fx * 1.5 + rand(-0.8, 0.8), vy: 1.1, vz: -fz * 1.5 + rand(-0.8, 0.8), color: 0xe6e6e8, op: 0.36, s1: 4.4, drag: 0.93 });
    }
  }
  getPlayer().pos.set(car.x, cy, car.z);
  getPlayer().heading = car.heading;
  // 驾驶中仍可开脉冲炮
  state.fireCd -= dt;
  if (keys.fire && state.fireCd <= 0 && state.weapon === 0) { state.fireCd = 0.15; firePulse(); }
  if (window.__probe) {
    state.probeT = (state.probeT || 0) - dt;
    if (state.probeT <= 0) {
      state.probeT = 0.4;
      console.log('[probe] car', car.x.toFixed(1), car.z.toFixed(1), 'pitch', (car.pitch || 0).toFixed(3), 'roll', (car.roll || 0).toFixed(3), 'head', car.heading.toFixed(2), 'spd', car.speed.toFixed(1), 'model', car.model.position.x.toFixed(1), car.model.position.z.toFixed(1), 'vis', car.model.visible, 'cam', getCamera().position.x.toFixed(1), getCamera().position.y.toFixed(1), getCamera().position.z.toFixed(1), 't', getClock().elapsed.toFixed(1));
    }
  }
}

function updateDinos(dt) {
  for (const d of getRideableDinos()) {
    if (d.mounted) continue;
    d.model.position.set(d.x, groundH(d.x, d.z), d.z);
    d.model.rotation.y = d.heading;
    const ud = d.model.userData;
    if (ud.tailSegs) ud.tailSegs.forEach((seg, i) => { seg.position.x = Math.sin(getClock().elapsed * 1.4 + i * 0.6) * 0.35; });
  }
}

function isInWater(x, z) {
  for (const poly of DATA.water) {
    const p = poly.p;
    if (!poly._bb) {
      let a = 1e9, b = -1e9, c = 1e9, d = -1e9;
      for (let i = 0; i < p.length; i += 2) { a = Math.min(a, p[i]); b = Math.max(b, p[i]); c = Math.min(c, p[i + 1]); d = Math.max(d, p[i + 1]); }
      poly._bb = [a, c, b, d];
    }
    const bb = poly._bb;
    if (x < bb[0] || x > bb[2] || z < bb[1] || z > bb[3]) continue;
    if (pointInPoly(x, z, p)) return true;
  }
  return false;
}

function updatePickups(dt) {
  const px = getPlayer().inCar ? getPlayer().inCar.x : getPlayer().pos.x;
  const pz = getPlayer().inCar ? getPlayer().inCar.z : getPlayer().pos.z;
  for (const p of getPickups()) {
    if (p.taken) continue;
    if ((p.x - px) ** 2 + (p.z - pz) ** 2 < 4.2 * 4.2) {
      p.taken = true; p.group.visible = false;
      state.lanterns++;
      addScore(200);
      sfx('pickup');
      toast(`拾得彩灯 ${state.lanterns} / ${state.lanternTotal}`, 'gold');
      spawnDebrisBurst(p.x, 4, p.z, 6, [255, 220, 130], 4);
    }
  }
}

function updateAmbient(dt) {
  if (getFerrisWheel()) getFerrisWheel().rotation.z += dt * 0.11;
  const wm = getWaterMat();
  if (wm && wm.userData.shader) wm.userData.shader.uniforms.uTime.value = getClock().elapsed;
  if (traffic.length) updateTraffic(dt);
  updateLamps(dt);
  updateCarLights();
  updatePeds(dt);
  for (const p of getPickups()) {
    if (p.taken) continue;
    p.phase += dt * 0.8;
    p.group.rotation.y += dt * 0.8;
    p.group.children[1].position.y = 3.9 + Math.sin(p.phase * 2) * 0.25;
  }
  updateFx(dt);
}

function updateGame(dt) {
  // timers
  state.cooldownQ = Math.max(0, state.cooldownQ - dt);
  if (state.comboTimer > 0) { state.comboTimer -= dt; if (state.comboTimer <= 0) resetCombo(); }
  updatePlayer(dt);
  updateLooseCars(dt);
  updateProjectiles(dt);
  updateMonsters(dt);
  updatePickups(dt);
  updateWave(dt);
  updateDinos(dt);
  flushDirtyClusters(4);
}

  return { getMoveInput, updatePlayer, animateDino, firePulse, fireRocket, getAimDir, getShotDir, getShotOrigin, updateCar, updateDinos, isInWater, updatePickups, updateAmbient, updateGame };
}
