// V4.0 A1 模块拆分 · actors/vehicles：车辆模型、停放车、AI 车流、碰撞推挤与松手车辆物理
// 原 game.js 的 cars / traffic / CAR_TYPES / CAR_COLORS 与 makeCarModel / spawnCars / buildTraffic / trafficPose /
// updateTraffic / _crashFx / collidePlayerCar / updateLooseCars 逐字迁出。
export function createVehicles({ THREE, box, DATA, cars, traffic, getPeds, getPlayer, getScene, state, getCamShake, setCamShake, groundH, buildingAt, clamp, rand, TAU, lerp, attachHeadlights, mergeStaticGroup, spawnPuff, hitPeds, knockLamp, spawnDebrisBurst, addScore, toast, sfx, LAMPS }) {
  //  VEHICLES
  // =====================================================================
  const CAR_TYPES = [
    { name: '旅行轿车', w: 1.9, h: 1.35, len: 4.5, max: 42 },
    { name: '盐都出租车', w: 1.9, h: 1.45, len: 4.6, max: 38, taxi: true },
    { name: '面包车', w: 2.0, h: 1.9, len: 4.9, max: 32 },
    { name: '盐都巴士', w: 2.5, h: 3.0, len: 10.5, max: 26, bus: true },
    { name: '红色跑车', w: 2.0, h: 1.15, len: 4.4, max: 52, sports: true },
  ];
  const CAR_COLORS = [0x3f7fd6, 0xe9eef2, 0xd8453a, 0x6c7a89, 0xffc43a, 0x42b883, 0x8e5cd9, 0x2fa8c9];

  function makeCarModel(type, color, noLights) {
    const g = new THREE.Group();
    g.rotation.order = 'YXZ';
    const bodyMat = new THREE.MeshLambertMaterial({ color });
    // V3.8.1: 合并车身材质桶（bodyDark/glass 并入主色/深色，减少每车 Mesh 桶数 10→7）
    const darkMat = new THREE.MeshLambertMaterial({ color: 0x171b20 });
    const bodyDark = bodyMat;
    const glassMat = darkMat;
    const tireMat = new THREE.MeshLambertMaterial({ color: 0x13161a });
    const hubMat = new THREE.MeshLambertMaterial({ color: 0x9aa2ab });
    const headMat = new THREE.MeshBasicMaterial({ color: 0xfff0c2 });
    const tailMat = new THREE.MeshBasicMaterial({ color: 0x8a1d16 });   // V3.8.2 C：尾灯独立材质（V3.8.1 曾与前灯共用，刹车时前灯被改成暗红）
    const len = type.len, w = type.w, h = type.h;
    const wy = 0.44;
    const wheelGeo = new THREE.CylinderGeometry(0.44, 0.44, 0.32, 14); wheelGeo.rotateZ(Math.PI / 2);
    const hubGeo = new THREE.CylinderGeometry(0.24, 0.24, 0.34, 8); hubGeo.rotateZ(Math.PI / 2);
    if (type.bus) {
      const fy = 0.42;
      g.add(box(w, h * 0.82, len, bodyMat, 0, fy + h * 0.45, 0));
      g.add(box(w * 1.01, h * 0.26, len * 0.96, glassMat, 0, fy + h * 0.62, 0));
      g.add(box(w * 0.9, h * 0.2, 0.12, glassMat, 0, fy + h * 0.58, len / 2 + 0.02));
      g.add(box(w * 0.98, 0.22, len * 0.99, new THREE.MeshLambertMaterial({ color: 0xffc43a }), 0, fy + h * 0.18, 0));
      g.add(box(w * 0.6, 0.22, len * 0.3, darkMat, 0, fy + h * 0.95, -len * 0.1));
      g.add(box(w * 0.9, 0.3, 0.18, darkMat, 0, fy + 0.3, len / 2 + 0.05));
      g.add(box(w * 0.9, 0.3, 0.18, darkMat, 0, fy + 0.3, -len / 2 - 0.05));
      for (const sx of [-1, 1]) {
        g.add(box(0.34, 0.22, 0.1, headMat, sx * w * 0.32, fy + 0.55, len / 2 + 0.06));
        g.add(box(0.3, 0.3, 0.1, tailMat, sx * w * 0.36, fy + 0.72, -len / 2 - 0.04));
      }
    } else {
      const low = h * 0.34;
      const bodyY = 0.56;
      g.add(box(w, low, len, bodyMat, 0, bodyY + low / 2 - 0.05, 0));
      g.add(box(w * 0.94, 0.12, len * 0.96, bodyDark, 0, bodyY + low + 0.02, 0));
      const cabLen = len * (type.sports ? 0.44 : 0.5);
      const cabH = h * 0.46;
      const cabZ = -len * 0.06;
      g.add(box(w * 0.84, cabH, cabLen, bodyMat, 0, bodyY + low + cabH / 2 - 0.02, cabZ));
      g.add(box(w * 0.86, cabH * 0.62, cabLen * 1.01, glassMat, 0, bodyY + low + cabH * 0.52, cabZ));
      g.add(box(w * 0.8, 0.08, cabLen * 0.84, bodyMat, 0, bodyY + low + cabH, cabZ));
      g.add(box(w * 0.84, 0.07, 0.16, darkMat, 0, bodyY + low + cabH * 0.2, cabZ + cabLen * 0.53));
      g.add(box(w * 0.84, 0.07, 0.16, darkMat, 0, bodyY + low + cabH * 0.2, cabZ - cabLen * 0.53));
      g.add(box(w * 1.02, 0.24, 0.3, darkMat, 0, 0.52, len / 2 - 0.08));
      g.add(box(w * 1.02, 0.24, 0.3, darkMat, 0, 0.52, -len / 2 + 0.08));
      g.add(box(w * 0.46, 0.16, 0.08, darkMat, 0, bodyY + low * 0.5, len / 2 + 0.03));
      for (const sx of [-1, 1]) {
        g.add(box(w * 0.2, 0.14, 0.08, headMat, sx * w * 0.33, bodyY + low * 0.66, len / 2 + 0.04));
        g.add(box(w * 0.22, 0.13, 0.08, tailMat, sx * w * 0.32, bodyY + low * 0.72, -len / 2 - 0.04));
        g.add(box(0.18, 0.12, 0.1, bodyDark, sx * (w / 2 + 0.08), bodyY + low + cabH * 0.42, cabZ + cabLen * 0.42));
      }
      if (type.taxi) g.add(box(0.72, 0.2, 0.42, new THREE.MeshLambertMaterial({ color: 0xfff2b0 }), 0, bodyY + low + cabH + 0.12, cabZ));
      if (type.sports) {
        g.add(box(w * 0.92, 0.07, 0.34, darkMat, 0, bodyY + low + 0.34, -len / 2 + 0.18));
        for (const sx of [-1, 1]) g.add(box(0.1, 0.26, 0.1, darkMat, sx * w * 0.38, bodyY + low + 0.2, -len / 2 + 0.18));
        g.add(box(w * 1.03, 0.14, len * 0.62, darkMat, 0, 0.34, 0));
      }
    }
    // 车轮（前轮带转向枢轴）
    const wheels = [], frontPivots = [];
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      const pivot = new THREE.Group();
      pivot.position.set(sx * (w / 2 - 0.06), wy, sz * (len * 0.31));
      pivot.userData.dynamic = true;   // 车轮/转向枢轴不参与车身合批
      const wh = new THREE.Group();
      wh.add(new THREE.Mesh(wheelGeo, tireMat));
      pivot.add(wh); g.add(pivot); wheels.push(wh);
      if (sz > 0) frontPivots.push(pivot);
    }
    g.traverse((o) => { if (o.isMesh) { o.castShadow = false; o.receiveShadow = false; } });   // 阴影白名单：车辆不投影
    g.userData.wheels = wheels;
    g.userData.frontPivots = frontPivots;
    g.userData.tailMat = tailMat;
    g.userData.headMat = headMat;
    if (!noLights) attachHeadlights(g, type);   // V3.8.1: 停放车辆不预建车灯（进车时再挂），省 116 Mesh
    mergeStaticGroup(g);   // V3.8.1 车身按材质合批（每车 ~30 Mesh → ~6 桶 + 4 轮 + 2 灯）
    return g;
  }

  function spawnCars() {
    const rng = (() => { let s = 20261222; return () => { s = (s * 1664525 + 1013904223) % 4294967296; return s / 4294967296; }; })();
    const candidates = DATA.roads.filter((r) => r.c <= 2 && r.w >= 5 && r.p.length >= 6 && /[\u4e00-\u9fa5]/.test(r.n));
    let placed = 0, guard = 0;
    const used = new Set();
    while (placed < 58 && guard++ < 4000) {
      const r = candidates[Math.floor(rng() * candidates.length)];
      if (!r || used.has(r)) continue;
      used.add(r);
      const segs = r.p.length / 2 - 1;
      const si = Math.floor(rng() * segs);
      const x1 = r.p[si * 2], z1 = r.p[si * 2 + 1], x2 = r.p[si * 2 + 2], z2 = r.p[si * 2 + 3];
      const len = Math.hypot(x2 - x1, z2 - z1);
      if (len < 18 || len > 400) continue;
      const t = 0.3 + rng() * 0.4;
      const dx = (x2 - x1) / len, dz = (z2 - z1) / len;
      const off = r.w / 2 - 1.6;
      const x = x1 + (x2 - x1) * t - dz * off, z = z1 + (z2 - z1) * t + dx * off;
      if (buildingAt(x, z)) continue;
      const ti = rng() < 0.22 ? 1 : Math.floor(rng() * CAR_TYPES.length);
      const type = CAR_TYPES[ti];
      const color = type.taxi ? 0xffc43a : CAR_COLORS[Math.floor(rng() * CAR_COLORS.length)];
      const model = makeCarModel(type, color, true);
      const heading = Math.atan2(dx, dz);
      model.position.set(x, groundH(x, z), z);
      model.rotation.y = heading;
      getScene().add(model);
      cars.push({ model, type, x, z, heading, speed: 0, occupied: false, color, vx: 0, vz: 0, steer: 0, roll: 0, pitch: 0, smokeT: 0 });
      placed++;
    }
    buildTraffic();
  }

  // ---- 巡航车流：沿主干道车道匀速行驶，到路端折返 ----
  function buildTraffic() {
    let s = 777001;
    const rng = () => { s = (s * 1664525 + 1013904223) % 4294967296; return s / 4294967296; };
    const cands = DATA.roads.filter((r) => r.c <= 1 && r.w >= 9 && r.p.length >= 18);
    let guard = 0;
    while (traffic.length < 18 && cands.length && guard++ < 400) {
      const k = Math.floor(rng() * cands.length);
      const r = cands[k];
      let L = 0;
      for (let i = 0; i < r.p.length - 2; i += 2) L += Math.hypot(r.p[i + 2] - r.p[i], r.p[i + 3] - r.p[i + 1]);
      cands.splice(k, 1);
      if (L < 280) continue;
      const ri = rng();
      const type = CAR_TYPES[ri < 0.28 ? 1 : ri < 0.42 ? 3 : ri < 0.58 ? 4 : ri < 0.76 ? 0 : 2];
      const color = type.taxi ? 0xffc43a : CAR_COLORS[Math.floor(rng() * CAR_COLORS.length)];
      const model = makeCarModel(type, color);
      if (model.userData.lights) model.userData.lights.always = true;   // AI 车流夜间常亮前照灯
      getScene().add(model);
      traffic.push({ model, type, road: r, total: L, t: 20 + rng() * (L - 40), dir: rng() < 0.5 ? 1 : -1, speed: 8.5 + rng() * 4.5, heading: 0, x: r.p[0], z: r.p[1] });
    }
  }
  function trafficPose(tr, dist, out) {
    const p = tr.road.p; let acc = dist;
    for (let i = 0; i < p.length - 2; i += 2) {
      const x1 = p[i], z1 = p[i + 1], x2 = p[i + 2], z2 = p[i + 3];
      const L = Math.hypot(x2 - x1, z2 - z1);
      if (acc <= L || i === p.length - 4) {
        const t = L > 0 ? clamp(acc / L, 0, 1) : 0;
        out.x = x1 + (x2 - x1) * t; out.z = z1 + (z2 - z1) * t;
        out.tx = (x2 - x1) / (L || 1); out.tz = (z2 - z1) / (L || 1);
        return out;
      }
      acc -= L;
    }
    return out;
  }
  const _tp = { x: 0, z: 0, tx: 0, tz: 1 };
  function updateTraffic(dt) {
    const pc = getPlayer().inCar || null;
    for (const tr of traffic) {
      let spd = tr.speed;
      if (tr.stun > 0) { tr.stun -= dt; spd *= 0.1; }   // 被玩家车撞后短暂失控
      // ---- 前方感知：减速让行 + 横向避让（V2.8）----
      // 静态障碍（停放车 / 行人 / 步行玩家）：就近绕行并减速；动态障碍（车流 / 玩家车）：跟车减速，
      // 前车明显更慢或停下时借道绕行。卡死超过 4.5 s 会短暂无视静态障碍（ghost），防止永久堵死。
      if (tr.ghostT > 0) tr.ghostT -= dt;
      const ghost = tr.ghostT > 0;
      const hx = Math.sin(tr.heading), hz = Math.cos(tr.heading);
      let slow = 1, avoidT = 0;
      const scan = (ox, oz, half, dynamic, tSpd) => {
        const rx = ox - tr.x, rz = oz - tr.z;
        const along = rx * hx + rz * hz;
        if (along < 1.2 || along > 26) return;
        const lat = -rx * hz + rz * hx;               // >0：障碍在行进方向右侧
        const lim = half + 1.5;
        if (Math.abs(lat) > lim) return;
        if (!dynamic && ghost) return;
        const f = dynamic ? clamp((along - half - 5.5) / 13, 0, 1) : clamp((along - half - 2.6) / 9, 0, 1);
        if (f < slow) slow = f;
        if (!dynamic || tSpd < tr.speed * 0.65) {
          const shift = (lat > 0 ? -1 : 1) * 2.8;     // 往障碍另一侧让
          if (Math.abs(shift) > Math.abs(avoidT)) avoidT = shift;
        }
      };
      if (pc) scan(pc.x, pc.z, 1.5, true, pc.vx * hx + pc.vz * hz);
      else scan(getPlayer().pos.x, getPlayer().pos.z, 0.6, false, 0);
      for (const o of traffic) {
        if (o === tr) continue;
        const rx = o.x - tr.x, rz = o.z - tr.z;
        if (rx * rx + rz * rz > 900) continue;
        scan(o.x, o.z, 1.5, true, o.vx * hx + o.vz * hz);
      }
      for (const c of cars) {
        if (c.occupied) continue;
        const rx = c.x - tr.x, rz = c.z - tr.z;
        if (rx * rx + rz * rz > 676) continue;
        scan(c.x, c.z, 1.5, false, 0);
      }
      for (const p of getPeds()) {                          // 车让人
        const rx = p.x - tr.x, rz = p.z - tr.z;
        if (rx * rx + rz * rz > 256) continue;
        scan(p.x, p.z, 0.45, false, 0);
      }
      // 绕行保持：发现障碍后锁住避让方向 1.8 s，避免在临界线上来回抖
      if (avoidT !== 0) { tr.avoidHold = 1.8; tr.avoidDir = Math.sign(avoidT); }
      else if ((tr.avoidHold || 0) > 0) tr.avoidHold = Math.max(0, tr.avoidHold - dt);
      const maxShift = Math.max(0, tr.road.w / 2 - 1.1);
      const targetAvoid = (tr.avoidHold || 0) > 0 ? clamp((tr.avoidDir || 0) * 2.8, -maxShift, maxShift) : 0;
      tr.avoid = lerp(tr.avoid || 0, targetAvoid, Math.min(1, dt * 2.6));
      if (Math.abs(tr.avoid - targetAvoid) < 0.02) tr.avoid = targetAvoid;
      spd *= Math.max(0.03, slow);
      tr.stuckT = spd < 0.6 ? (tr.stuckT || 0) + dt : 0;
      if (tr.stuckT > 4.5) { tr.stuckT = 0; tr.ghostT = 2.5; }
      tr.curSpd = spd;
      tr.t += spd * dt * tr.dir;
      if (tr.t > tr.total - 8) { tr.t = tr.total - 8; tr.dir = -1; }
      else if (tr.t < 8) { tr.t = 8; tr.dir = 1; }
      const pose = trafficPose(tr, tr.t, _tp);
      const dx = pose.tx * tr.dir, dz = pose.tz * tr.dir;
      const off = tr.road.w / 2 - 1.9 + (tr.avoid || 0);
      // 被动偏移（车辆碰撞冲量）与偏移回正
      let ox = tr.ox || 0, oz = tr.oz || 0;
      if (tr.ovx || tr.ovz || ox || oz) {
        ox += (tr.ovx || 0) * dt; oz += (tr.ovz || 0) * dt;
        const k = Math.exp(-dt * 2.4), rec = Math.exp(-dt * 0.55);
        tr.ovx = (tr.ovx || 0) * k; tr.ovz = (tr.ovz || 0) * k;
        if (Math.abs(tr.ovx) < 0.08) tr.ovx = 0; if (Math.abs(tr.ovz) < 0.08) tr.ovz = 0;
        ox *= rec; oz *= rec;
        if (Math.abs(ox) < 0.03) ox = 0; if (Math.abs(oz) < 0.03) oz = 0;
        tr.ox = ox; tr.oz = oz;
      }
      const x = pose.x - dz * off + ox, z = pose.z + dx * off + oz;
      const want = Math.atan2(dx, dz);
      if (tr.spin) {
        tr.heading += tr.spin * dt;
        tr.spin *= Math.exp(-dt * 1.5);
        if (Math.abs(tr.spin) < 0.015) tr.spin = 0;
      } else {
        let dh = want - tr.heading;
        while (dh > Math.PI) dh -= TAU; while (dh < -Math.PI) dh += TAU;
        tr.heading += dh * Math.min(1, dt * 5);
      }
      tr.x = x; tr.z = z;
      tr.vx = dx * spd; tr.vz = dz * spd;
      tr.model.position.set(x, groundH(x, z), z);
      tr.model.rotation.set(0, tr.heading, 0);
      const wheels = tr.model.userData.wheels || [];
      for (const w of wheels) w.rotation.x += spd * dt * 2.4;
      // 绕行失败时蹭到停放车：把停放车顶开
      for (const c of cars) {
        if (c.occupied) continue;
        const rx = c.x - x, rz = c.z - z;
        const d2 = rx * rx + rz * rz;
        const rr = (tr.type.len + c.type.len) * 0.33;
        if (d2 > rr * rr || d2 < 1e-4) continue;
        const d = Math.sqrt(d2), nx = rx / d, nz = rz / d;
        const vn = (tr.vx - (c.kvx || 0)) * nx + (tr.vz - (c.kvz || 0)) * nz;
        if (vn > 0.5) {
          const push = Math.min(14, vn * 0.7);
          c.kvx = (c.kvx || 0) + nx * push; c.kvz = (c.kvz || 0) + nz * push;
          c.kspin = (c.kspin || 0) + (rand(0, 1) < 0.5 ? -1 : 1) * Math.min(1.6, push * 0.12);
          tr.vx *= 0.6; tr.vz *= 0.6;
          sfx('thud');
          spawnPuff('dust', (x + c.x) / 2, groundH(x, z) + 0.8, (z + c.z) / 2, 1.6, 0.7, { op: 0.35 });
        }
      }
      // 来不及避让时撞到行人（不计分，只倒地）
      if (spd > 2.5) hitPeds(x + dx * tr.type.len * 0.4, z + dz * tr.type.len * 0.4, dx * spd, dz * spd, tr.type.len * 0.85, tr.type.w, true);
    }
  }
  // 车-车碰撞：把玩家车与车流 / 停放车的接触冲量放进统一入口
  function _crashFx(x, z, vn) {
    const y = groundH(x, z);
    sfx(vn > 9 ? 'boom' : 'thud');
    setCamShake(Math.max(getCamShake(), Math.min(0.7, vn * 0.04)));
    spawnPuff('dust', x, y + 0.9, z, 1.6 + vn * 0.08, 0.8, { op: 0.4 });
    if (vn > 9) {
      spawnPuff('smoke', x, y + 0.7, z, 2.2, 1.2, { op: 0.5, color: 0x8c8c94 });
      spawnDebrisBurst(x, y + 1.0, z, 6, [190, 190, 200], 4 + vn * 0.25);
    }
    addScore(Math.round(20 + vn * 6));
    state.crashes = (state.crashes || 0) + 1;
    if (vn > 14) toast(`猛烈碰撞 · 撞车 ${state.crashes}`, 'gold');
  }
  function collidePlayerCar(car) {
    // 1) 与 AI 车流
    for (const tr of traffic) {
      const dx = tr.x - car.x, dz = tr.z - car.z;
      const rr = (car.type.len + tr.type.len) * 0.33;
      const d2 = dx * dx + dz * dz;
      if (d2 >= rr * rr || d2 < 1e-4) continue;
      const d = Math.sqrt(d2), nx = dx / d, nz = dz / d;
      const vn = car.vx * nx + car.vz * nz;
      car.x -= nx * (rr - d) * 0.55; car.z -= nz * (rr - d) * 0.55;
      if (vn > 0.6) {
        const push = Math.min(24, vn * 0.75);
        tr.ovx = (tr.ovx || 0) + nx * push; tr.ovz = (tr.ovz || 0) + nz * push;
        tr.spin = (tr.spin || 0) + (rand(0, 1) < 0.5 ? -1 : 1) * Math.min(2.4, push * 0.13);
        tr.stun = 1.8;
        car.vx -= nx * vn * 0.5; car.vz -= nz * vn * 0.5;
        _crashFx((car.x + tr.x) / 2, (car.z + tr.z) / 2, vn);
      }
    }
    // 2) 与停放车（被撞后滑出去）
    for (const c of cars) {
      if (c === car || c.occupied) continue;
      const dx = c.x - car.x, dz = c.z - car.z;
      const rr = (car.type.len + c.type.len) * 0.33;
      const d2 = dx * dx + dz * dz;
      if (d2 >= rr * rr || d2 < 1e-4) continue;
      const d = Math.sqrt(d2), nx = dx / d, nz = dz / d;
      const vn = car.vx * nx + car.vz * nz;
      car.x -= nx * (rr - d) * 0.6; car.z -= nz * (rr - d) * 0.6;
      if (vn > 0.6) {
        const push = Math.min(24, vn * 0.82);
        c.kvx = (c.kvx || 0) + nx * push; c.kvz = (c.kvz || 0) + nz * push;
        c.kspin = (c.kspin || 0) + (rand(0, 1) < 0.5 ? -1 : 1) * Math.min(2.4, push * 0.14);
        car.vx -= nx * vn * 0.55; car.vz -= nz * vn * 0.55;
        _crashFx((car.x + c.x) / 2, (car.z + c.z) / 2, vn);
      }
    }
    // 3) 撞到行人
    const fx = Math.sin(car.heading), fz = Math.cos(car.heading);
    hitPeds(car.x + fx * car.type.len * 0.4, car.z + fz * car.type.len * 0.4, car.vx, car.vz, car.type.len * 0.85, car.type.w);
    // 4) 撞倒路灯（车头 / 车身中 / 车尾三点检测）
    const spd4 = Math.hypot(car.vx, car.vz);
    if (spd4 > 4 && LAMPS.length) {
      const r = car.type.w * 0.5 + 0.5;
      let hitLamp = false;
      for (const s of [-0.32, 0, 0.32]) {
        if (knockLamp(car.x + fx * car.type.len * s, car.z + fz * car.type.len * s, r, car.vx, car.vz, spd4)) { hitLamp = true; break; }
      }
      if (hitLamp) { car.vx *= 0.86; car.vz *= 0.86; }
    }
  }
  function updateLooseCars(dt) {
    for (const c of cars) {
      if (c.occupied) continue;
      if (!c.kvx && !c.kvz && !c.kspin) continue;
      const nx = c.x + (c.kvx || 0) * dt, nz = c.z + (c.kvz || 0) * dt;
      if (buildingAt(nx, nz)) {
        c.kvx = (c.kvx || 0) * -0.25; c.kvz = (c.kvz || 0) * -0.25; c.kspin = (c.kspin || 0) * -0.3;
      } else { c.x = nx; c.z = nz; }
      const k = Math.exp(-dt * 3.0);
      c.kvx = (c.kvx || 0) * k; c.kvz = (c.kvz || 0) * k;
      c.kspin = (c.kspin || 0) * Math.exp(-dt * 2.4);
      if (Math.abs(c.kvx) < 0.06) c.kvx = 0; if (Math.abs(c.kvz) < 0.06) c.kvz = 0;
      if (Math.abs(c.kspin) < 0.02) c.kspin = 0;
      c.heading += (c.kspin || 0) * dt;
      c.model.position.set(c.x, groundH(c.x, c.z), c.z);
      c.model.rotation.set(0, c.heading, 0);
      // 撞到停放的其它车 / 行人 / 路灯
      const kv = Math.hypot(c.kvx || 0, c.kvz || 0);
      hitPeds(c.x, c.z, c.kvx || 0, c.kvz || 0, c.type.len, c.type.w);
      if (kv > 4) knockLamp(c.x, c.z, c.type.w * 0.5 + 0.5, c.kvx, c.kvz, kv);
    }
  }

  return { makeCarModel, spawnCars, buildTraffic, trafficPose, updateTraffic, _crashFx, collidePlayerCar, updateLooseCars };
}
