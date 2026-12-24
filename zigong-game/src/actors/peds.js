// V4.0 A1 模块拆分 · actors/peds：低模行人 InstancedMesh、沿路游走 AI、恐慌/碰撞反应
// 原 game.js 的 peds / pedMesh / pedDummy / _pp / PED_*_COLS 与 roadCum / roadAt / spawnPeds / writePedMatrices /
// updatePeds / panicPeds / hitPeds 逐字迁出；window.__zgPeds 探针仍由模块内 spawnPeds 暴露。
export function createPeds({ THREE, DATA, TAU, groundH, clamp, buildingAt, inTunnel, rand, getCamShake, setCamShake, getScene, isInWater, cars, traffic, spawnPuff, addScore, sfx, collidePlayerCar }) {
  // =====================================================================
  //  V2.7 PEDESTRIANS：沿人行道游走的低模行人（InstancedMesh 合批）
  // =====================================================================
  const peds = [];
  let pedMesh = null;
  const pedDummy = new THREE.Object3D();
  pedDummy.rotation.order = 'YXZ';
  const _pp = { x: 0, z: 0, tx: 0, tz: 1 };
  const PED_TORSO_COLS = [[214, 64, 56], [58, 116, 196], [236, 186, 58], [66, 158, 110], [226, 226, 232], [188, 88, 150], [72, 120, 180], [246, 128, 58], [120, 72, 150]];
  const PED_LEG_COLS = [[42, 52, 76], [58, 58, 64], [76, 66, 56], [36, 44, 60]];
  const PED_HEAD_COLS = [[234, 198, 162], [212, 170, 130], [52, 42, 36], [72, 54, 42]];
  function roadCum(r) {
    if (r._cum) return r._cum;
    const p = r.p, n = p.length / 2;
    const cum = new Float32Array(n); let acc = 0;
    for (let i = 1; i < n; i++) { acc += Math.hypot(p[i * 2] - p[i * 2 - 2], p[i * 2 + 1] - p[i * 2 - 1]); cum[i] = acc; }
    r._cum = cum; r._len = acc;
    return cum;
  }
  function roadAt(r, t, out) {
    const p = r.p, cum = r._cum;
    let lo = 0, hi = cum.length - 1;
    while (lo + 1 < hi) { const mid = (lo + hi) >> 1; if (cum[mid] <= t) lo = mid; else hi = mid; }
    const x1 = p[lo * 2], z1 = p[lo * 2 + 1], x2 = p[lo * 2 + 2], z2 = p[lo * 2 + 3];
    const L = (cum[lo + 1] - cum[lo]) || 1;
    const k = clamp((t - cum[lo]) / L, 0, 1);
    out.x = x1 + (x2 - x1) * k; out.z = z1 + (z2 - z1) * k;
    out.tx = (x2 - x1) / L; out.tz = (z2 - z1) / L;
    return out;
  }
  function spawnPeds() {
    let s = 20261223;
    const rng = () => { s = (s * 1664525 + 1013904223) % 4294967296; return s / 4294967296; };
    const cands = DATA.roads.filter((r) => r.c <= 1 && r.w >= 7 && r.p.length >= 6 && !r.tn);
    for (const r of cands) roadCum(r);
    // 城区（彩灯公园 2.6 km 内）道路：优先在此投放，避免行人全散在郊外
    const down = cands.filter((r) => {
      const n = r.p.length / 2, i = (Math.floor(n / 2) * 2) | 0;
      return r._len >= 40 && Math.hypot(r.p[i] - (-3772), r.p[i + 1] - 451) < 2600;
    });
    // V3.1 第二热点：贡井老街 1.6 km 内道路（贡井城区）
    const gjHot = cands.filter((r) => {
      if (down.includes(r)) return false;
      const n = r.p.length / 2, i = (Math.floor(n / 2) * 2) | 0;
      return r._len >= 40 && Math.hypot(r.p[i] - (-9370), r.p[i + 1] - 1046) < 1600;
    });
    const target = 420;
    let guard = 0;
    const P = _pp;
    while (peds.length < target && guard++ < 40000) {
      let r, t;
      if (peds.length > 8 && rng() < 0.34) {
        // 结伴：跟着已有的某个行人走同一段路，前后错开 4~22 m
        const o = peds[Math.floor(rng() * peds.length)];
        r = o.road;
        t = clamp(o.t + (rng() < 0.5 ? -1 : 1) * (4 + rng() * 18), 3, r._len - 3);
      } else {
        const pick = rng();
        const pool = (down.length && pick < 0.5) ? down : (gjHot.length && pick < 0.72) ? gjHot : cands;
        r = pool[Math.floor(rng() * pool.length)];
        if (r._len < 40) continue;
        t = 4 + rng() * (r._len - 8);
      }
      roadAt(r, t, P);
      const dir = rng() < 0.5 ? 1 : -1;
      const dx = P.tx * dir, dz = P.tz * dir;
      const off = r.w / 2 + 1.15;                    // 人行道外沿
      const x = P.x - dz * off, z = P.z + dx * off;  // 行进方向右侧
      if (buildingAt(x, z) || isInWater(x, z)) continue;
      if (inTunnel && inTunnel(x, z)) continue;
      peds.push({ road: r, t, dir, x, z, heading: Math.atan2(dx, dz), speed: 1.15 + rng() * 0.85, phase: rng() * TAU, state: 'walk', timer: 0, dvx: 0, dvz: 0,
        scale: 0.9 + rng() * 0.16, torso: PED_TORSO_COLS[Math.floor(rng() * PED_TORSO_COLS.length)], legs: PED_LEG_COLS[Math.floor(rng() * PED_LEG_COLS.length)], head: PED_HEAD_COLS[Math.floor(rng() * PED_HEAD_COLS.length)] });
    }
    const geo = new THREE.BoxGeometry(1, 1, 1);
    const mat = new THREE.MeshLambertMaterial({ color: 0xffffff });
    pedMesh = new THREE.InstancedMesh(geo, mat, Math.max(1, peds.length * 6));
    pedMesh.frustumCulled = false;
    pedMesh.castShadow = true;
    pedMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    const col = new THREE.Color();
    for (let i = 0; i < peds.length; i++) {
      const p = peds[i], b = i * 6;
      col.setRGB(p.legs[0] / 255, p.legs[1] / 255, p.legs[2] / 255); pedMesh.setColorAt(b, col); pedMesh.setColorAt(b + 1, col);
      col.setRGB(p.torso[0] / 255, p.torso[1] / 255, p.torso[2] / 255); pedMesh.setColorAt(b + 2, col);
      col.setRGB(p.head[0] / 255, p.head[1] / 255, p.head[2] / 255); pedMesh.setColorAt(b + 3, col);
      col.setRGB(p.torso[0] * 0.82 / 255, p.torso[1] * 0.82 / 255, p.torso[2] * 0.82 / 255); pedMesh.setColorAt(b + 4, col); pedMesh.setColorAt(b + 5, col);
    }
    if (pedMesh.instanceColor) pedMesh.instanceColor.needsUpdate = true;
    getScene().add(pedMesh);
    window.__zgPeds = { count: peds.length, mesh: pedMesh, list: peds, traffic, cars, collide: collidePlayerCar, hit: hitPeds, panic: panicPeds, gh: groundH };
    writePedMatrices();
  }
  // 每行人 6 个实例：左腿、右腿（绕髋部前后摆）、躯干、头、左臂、右臂
  function writePedMatrices() {
    if (!pedMesh || !peds.length) return;
    const d = pedDummy;
    for (let i = 0; i < peds.length; i++) {
      const p = peds[i], s = p.scale, b = i * 6;
      const y0 = groundH(p.x, p.z);
      const fx = Math.sin(p.heading), fz = Math.cos(p.heading);
      const rxv = -fz, rzv = fx;   // 右手方向
      if (p.state === 'down') {
        // 被撞倒：六块躺平在地
        d.rotation.set(1.42, p.heading, 0);
        d.position.set(p.x - fx * 0.62 * s - rxv * 0.11 * s, y0 + 0.2, p.z - fz * 0.62 * s - rzv * 0.11 * s); d.scale.set(0.19 * s, 0.80 * s, 0.26 * s); d.updateMatrix(); pedMesh.setMatrixAt(b, d.matrix);
        d.position.set(p.x - fx * 0.62 * s + rxv * 0.11 * s, y0 + 0.2, p.z - fz * 0.62 * s + rzv * 0.11 * s); d.updateMatrix(); pedMesh.setMatrixAt(b + 1, d.matrix);
        d.position.set(p.x, y0 + 0.24, p.z); d.scale.set(0.52 * s, 0.60 * s, 0.34 * s); d.updateMatrix(); pedMesh.setMatrixAt(b + 2, d.matrix);
        d.position.set(p.x + fx * 0.7 * s, y0 + 0.22, p.z + fz * 0.7 * s); d.scale.set(0.30 * s, 0.30 * s, 0.30 * s); d.updateMatrix(); pedMesh.setMatrixAt(b + 3, d.matrix);
        d.position.set(p.x - rxv * 0.36 * s + fx * 0.05 * s, y0 + 0.2, p.z - rzv * 0.36 * s + fz * 0.05 * s); d.scale.set(0.14 * s, 0.56 * s, 0.20 * s); d.updateMatrix(); pedMesh.setMatrixAt(b + 4, d.matrix);
        d.position.set(p.x + rxv * 0.36 * s + fx * 0.05 * s, y0 + 0.2, p.z + rzv * 0.36 * s + fz * 0.05 * s); d.updateMatrix(); pedMesh.setMatrixAt(b + 5, d.matrix);
        continue;
      }
      const speedK = p.state === 'flee' ? 1.5 : 1;
      const swing = Math.sin(p.phase) * 0.52 * speedK;
      const bob = Math.abs(Math.sin(p.phase)) * 0.05 * s * speedK;
      const hipY = 0.80 * s, half = 0.40 * s;
      // 左腿 / 右腿：绕髋部旋转（腿中心 = 髋部沿腿方向下移半个腿长）
      for (let k = 0; k < 2; k++) {
        const a = k === 0 ? swing : -swing;
        const lat = (k === 0 ? -1 : 1) * 0.115 * s;
        const lz = -half * Math.sin(a), ly = -half * Math.cos(a);
        d.rotation.set(a, p.heading, 0);
        d.position.set(p.x + rxv * lat + fx * lz, y0 + hipY + ly + bob * 0.4, p.z + rzv * lat + fz * lz);
        d.scale.set(0.19 * s, 0.80 * s, 0.26 * s);
        d.updateMatrix(); pedMesh.setMatrixAt(b + k, d.matrix);
      }
      // 躯干（奔跑前倾 + 轻微左右晃）
      d.rotation.set((p.state === 'flee' ? 0.24 : 0.04) + Math.abs(swing) * 0.07, p.heading, Math.sin(p.phase) * 0.05 * speedK);
      d.position.set(p.x, y0 + 1.08 * s + bob, p.z); d.scale.set(0.52 * s, 0.62 * s, 0.30 * s); d.updateMatrix(); pedMesh.setMatrixAt(b + 2, d.matrix);
      // 头
      d.rotation.set(0, p.heading, 0);
      d.position.set(p.x, y0 + 1.54 * s + bob, p.z); d.scale.set(0.30 * s, 0.30 * s, 0.30 * s); d.updateMatrix(); pedMesh.setMatrixAt(b + 3, d.matrix);
      // 左臂 / 右臂：与同侧腿反相摆动
      for (let k = 0; k < 2; k++) {
        const a = (k === 0 ? -swing : swing) * 0.62;
        const lat = (k === 0 ? -1 : 1) * 0.33 * s;
        const ah = 0.28 * s;
        const lz = -ah * Math.sin(a), ly = -ah * Math.cos(a);
        d.rotation.set(a, p.heading, lat > 0 ? -0.06 : 0.06);
        d.position.set(p.x + rxv * lat + fx * lz, y0 + 1.31 * s + bob + ly, p.z + rzv * lat + fz * lz);
        d.scale.set(0.14 * s, 0.56 * s, 0.20 * s);
        d.updateMatrix(); pedMesh.setMatrixAt(b + 4 + k, d.matrix);
      }
    }
    pedMesh.instanceMatrix.needsUpdate = true;
  }
  function updatePeds(dt) {
    if (!pedMesh || !peds.length) return;
    const P = _pp;
    let moved = false;
    for (let i = 0; i < peds.length; i++) {
      const p = peds[i];
      moved = true;
      if (p.state === 'down') {
        p.timer -= dt;
        const nx = p.x + p.dvx * dt, nz = p.z + p.dvz * dt;
        if (!buildingAt(nx, nz)) { p.x = nx; p.z = nz; }
        const k = Math.exp(-dt * 3.2); p.dvx *= k; p.dvz *= k;
        if (p.timer <= 0) { p.state = 'flee'; p.timer = 3 + Math.random() * 1.5; p.dvx = 0; p.dvz = 0; }
        continue;
      }
      if (p.state === 'flee') { p.timer -= dt; if (p.timer <= 0) p.state = 'walk'; }
      const sp = p.state === 'flee' ? 5.8 : p.speed;
      p.t += sp * dt * p.dir;
      if (p.t >= p.road._len - 3) { p.t = p.road._len - 3; p.dir = -1; }
      else if (p.t <= 3) { p.t = 3; p.dir = 1; }
      roadAt(p.road, p.t, P);
      const dx = P.tx * p.dir, dz = P.tz * p.dir;
      const off = p.road.w / 2 + 1.15;
      p.x = P.x - dz * off; p.z = P.z + dx * off;
      const want = Math.atan2(dx, dz);
      let dh = want - p.heading;
      while (dh > Math.PI) dh -= TAU; while (dh < -Math.PI) dh += TAU;
      p.heading += dh * Math.min(1, dt * 8);
      p.phase += sp * dt * 2.1;
    }
    if (moved) writePedMatrices();
  }
  function panicPeds(x, z, radius) {
    const R = Math.max(radius * 3.4, 42);
    for (const p of peds) {
      if (p.state === 'down') continue;
      const dx = p.x - x, dz = p.z - z;
      const d2 = dx * dx + dz * dz;
      if (d2 > R * R) continue;
      roadAt(p.road, p.t, _pp);
      const ahead = (_pp.tx * p.dir) * dx + (_pp.tz * p.dir) * dz;  // >0 表示正在远离爆点
      if (ahead < 0) p.dir = -p.dir;
      p.state = 'flee'; p.timer = 3.2 + Math.random() * 2.4;
    }
  }
  function hitPeds(x, z, vx, vz, carLen, carW, silent) {
    const sp = Math.hypot(vx, vz);
    if (sp < 2.5) return 0;
    const rr = Math.max(carW, 1.9) * 0.6 + carLen * 0.42 + 0.4;
    let hits = 0;
    for (const p of peds) {
      if (p.state === 'down') continue;
      const dx = p.x - x, dz = p.z - z;
      if (dx * dx + dz * dz > rr * rr) continue;
      p.state = 'down'; p.timer = 1.5;
      const k = 0.6 + 0.4 * Math.min(1, sp / 14);
      p.dvx = vx * k + rand(-1.2, 1.2); p.dvz = vz * k + rand(-1.2, 1.2);
      hits++;
    }
    if (hits) {
      if (!silent) { addScore(30 * hits); setCamShake(Math.max(getCamShake(), 0.16)); }
      sfx('thud');
      spawnPuff('dust', x, groundH(x, z) + 0.6, z, 1.5, 0.7, { op: 0.35 });
    }
    return hits;
  }

  return { peds, spawnPeds, writePedMatrices, updatePeds, panicPeds, hitPeds };
}
