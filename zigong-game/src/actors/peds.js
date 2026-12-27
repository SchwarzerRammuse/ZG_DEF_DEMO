// V4.0 A1 模块拆分 · actors/peds：低模行人 InstancedMesh、沿路游走 AI、恐慌/碰撞反应
// 原 game.js 的 peds / pedMesh / pedDummy / _pp / PED_*_COLS 与 roadCum / roadAt / spawnPeds / writePedMatrices /
// updatePeds / panicPeds / hitPeds 逐字迁出；window.__zgPeds 探针仍由模块内 spawnPeds 暴露。
import { HOSPITAL_ROADS } from '../../tools/hospital-model.mjs';
export function createPeds({ THREE, DATA, TAU, groundH, clamp, buildingAt, inTunnel, rand, getCamShake, setCamShake, getScene, isInWater, cars, traffic, spawnPuff, addScore, sfx, collidePlayerCar }) {
  // =====================================================================
  //  V2.7 PEDESTRIANS：沿人行道游走的低模行人（InstancedMesh 合批）
  // =====================================================================
  const peds = [];
  let pedMesh = null;
  // C7：行为累计计数（探针用，证明 idle/cross/avoid 状态机在运行中真实发生）
  const pedActivity = { crossStarted: 0, idleStarted: 0, avoidEvents: 0 };
  const pedDummy = new THREE.Object3D();
  pedDummy.rotation.order = 'YXZ';
  const _pp = { x: 0, z: 0, tx: 0, tz: 1 };
  const PED_TORSO_COLS = [[214, 64, 56], [58, 116, 196], [236, 186, 58], [66, 158, 110], [226, 226, 232], [188, 88, 150], [72, 120, 180], [246, 128, 58], [120, 72, 150]];
  const PED_LEG_COLS = [[42, 52, 76], [58, 58, 64], [76, 66, 56], [36, 44, 60]];
  const PED_HEAD_COLS = [[234, 198, 162], [212, 170, 130], [52, 42, 36], [72, 54, 42]];
  // C7：换装/配饰（0 挎包 / 1 工帽 / 2 双肩包 / 3 手提袋 / 4 遮阳帽），与行为（walk/idle/cross/avoid/flee/down）独立
  const PED_OUTFITS = [
    { name: 'casual', torsos: [0, 1, 7], legs: [0, 1], accType: 0, accCols: [[48, 42, 38], [92, 60, 44], [38, 52, 72]] },
    { name: 'worker', torsos: [7, 2, 3], legs: [0, 2], accType: 1, accCols: [[246, 186, 42], [238, 120, 42]] },
    { name: 'student', torsos: [4, 1, 6], legs: [0, 3], accType: 2, accCols: [[208, 70, 64], [46, 84, 146], [40, 44, 52]] },
    { name: 'elder', torsos: [3, 5, 4], legs: [1, 2], accType: 3, accCols: [[182, 164, 132], [140, 92, 62]] },
    { name: 'tourist', torsos: [7, 2, 5], legs: [2, 1], accType: 4, accCols: [[240, 232, 208], [228, 168, 92], [214, 86, 78]] },
  ];
  function prand(p) {
    p.seed = (p.seed * 1664525 + 1013904223) >>> 0;
    return p.seed / 4294967296;
  }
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
    // R47：医院—十字口三主干道为抬高 0.19 m 的自建人行道，行人贴近路缘站立/行走并抬高脚底
    const SW_ROADS = new Set(['自由路', '同兴路', '五星街']);
    const modelHot = down.filter((r) => {
      const n = r.p.length / 2, i = (Math.floor(n / 2) * 2) | 0;
      return r._len >= 40 && Math.hypot(r.p[i] - (-3650), r.p[i + 1] - 830) < 780;
    });
    // R48：医院接入路/前庭步行线（自建道路不在 DATA.roads，这里合成只给行人用的伪道路对象）
    const horRoads = (HOSPITAL_ROADS.walkPaths || []).map((wp) => {
      const p = []; for (const q of wp.p) p.push(q[0], q[1]);
      const r = { p, w: 0, n: '', _walkY: wp.y || 0, _hor: true };
      roadCum(r);
      return r;
    });
    const target = 960;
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
        if (horRoads.length && pick < 0.09) {
          r = horRoads[Math.floor(rng() * horRoads.length)];
        } else {
          const pool = (modelHot.length && pick < 0.50) ? modelHot : (down.length && pick < 0.78) ? down : (gjHot.length && pick < 0.88) ? gjHot : cands;
          r = pool[Math.floor(rng() * pool.length)];
          if (r._len < 40) continue;
        }
        t = 4 + rng() * (r._len - 8);
      }
      roadAt(r, t, P);
      const dir = rng() < 0.5 ? 1 : -1;
      const dx = P.tx * dir, dz = P.tz * dir;
      const hor = !!r._hor;
      const side = hor ? 1 : (rng() < 0.5 ? 1 : -1);
      const swRoad = SW_ROADS.has(r.n);
      const laneOff = hor ? (rng() * 0.3 - 0.15) : swRoad ? (0.32 + 0.5 + rng() * 1.55) : (1.02 + rng() * 0.38);
      const off = hor ? laneOff : (r.w / 2 + laneOff) * side;        // 人行道两侧外沿（随机选边）
      const x = P.x - dz * off, z = P.z + dx * off;
      if (buildingAt(x, z) || isInWater(x, z)) continue;
      if (inTunnel && inTunnel(x, z)) continue;
      const of = PED_OUTFITS[Math.floor(rng() * PED_OUTFITS.length)];
      const oi = PED_OUTFITS.indexOf(of);
      const stR = rng();
      const initState = hor ? (stR < 0.22 ? 'idle' : 'walk') : (stR < 0.16 ? 'idle' : stR < 0.21 ? 'cross' : 'walk');
      if (initState === 'idle') pedActivity.idleStarted++;
      else if (initState === 'cross') pedActivity.crossStarted++;
      peds.push({ road: r, swY: hor ? (r._walkY || 0) : (swRoad ? 0.19 : 0), t, dir, x, z, heading: Math.atan2(dx, dz), speed: (1.15 + rng() * 0.85) * (oi === 3 ? 0.82 : oi === 2 ? 1.1 : 1), phase: rng() * TAU,
        state: initState, timer: 1.0 + rng() * 3.2, dvx: 0, dvz: 0,
        side: initState === 'cross' ? -side : side, laneOff, crossT: hor ? 1e9 : 7 + rng() * 16,
        crossK: initState === 'cross' ? 0.12 + rng() * 0.45 : 0, crossDur: 2.1 + rng() * 1.4, crossSide: side,
        idleT: 2.6 + rng() * 6.5, idleDur: 2, avoidT: 0, avoidOff: 0, avoidDir: 0, avoidScan: rng() * 0.25,
        outfit: of.name, outfitIdx: oi, accType: of.accType, acc: of.accCols[Math.floor(rng() * of.accCols.length)],
        seed: (Math.floor(rng() * 4294967296)) >>> 0,
        scale: 0.9 + rng() * 0.16,
        torso: PED_TORSO_COLS[of.torsos[Math.floor(rng() * of.torsos.length)]],
        legs: PED_LEG_COLS[of.legs[Math.floor(rng() * of.legs.length)]],
        head: PED_HEAD_COLS[Math.floor(rng() * PED_HEAD_COLS.length)] });
    }
    const geo = new THREE.BoxGeometry(1, 1, 1);
    const mat = new THREE.MeshLambertMaterial({ color: 0xffffff });
    pedMesh = new THREE.InstancedMesh(geo, mat, Math.max(1, peds.length * 7));
    pedMesh.frustumCulled = false;
    pedMesh.castShadow = true;
    pedMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    const col = new THREE.Color();
    for (let i = 0; i < peds.length; i++) {
      const p = peds[i], b = i * 7;
      col.setRGB(p.legs[0] / 255, p.legs[1] / 255, p.legs[2] / 255); pedMesh.setColorAt(b, col); pedMesh.setColorAt(b + 1, col);
      col.setRGB(p.torso[0] / 255, p.torso[1] / 255, p.torso[2] / 255); pedMesh.setColorAt(b + 2, col);
      col.setRGB(p.head[0] / 255, p.head[1] / 255, p.head[2] / 255); pedMesh.setColorAt(b + 3, col);
      col.setRGB(p.torso[0] * 0.82 / 255, p.torso[1] * 0.82 / 255, p.torso[2] * 0.82 / 255); pedMesh.setColorAt(b + 4, col); pedMesh.setColorAt(b + 5, col);
      col.setRGB(p.acc[0] / 255, p.acc[1] / 255, p.acc[2] / 255); pedMesh.setColorAt(b + 6, col);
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
      const p = peds[i], s = p.scale, b = i * 7;
      let y0 = groundH(p.x, p.z);
      if (p.swY) y0 += p.state === 'cross' ? p.swY * Math.abs(1 - 2 * p.crossK) : p.swY;
      const fx = Math.sin(p.heading), fz = Math.cos(p.heading);
      const rxv = -fz, rzv = fx;   // 右手方向
      if (p.state === 'down') {
        // 被撞倒：六块躺平在地 + 配饰落在身旁
        d.rotation.set(1.42, p.heading, 0);
        d.position.set(p.x - fx * 0.62 * s - rxv * 0.11 * s, y0 + 0.2, p.z - fz * 0.62 * s - rzv * 0.11 * s); d.scale.set(0.19 * s, 0.80 * s, 0.26 * s); d.updateMatrix(); pedMesh.setMatrixAt(b, d.matrix);
        d.position.set(p.x - fx * 0.62 * s + rxv * 0.11 * s, y0 + 0.2, p.z - fz * 0.62 * s + rzv * 0.11 * s); d.updateMatrix(); pedMesh.setMatrixAt(b + 1, d.matrix);
        d.position.set(p.x, y0 + 0.24, p.z); d.scale.set(0.52 * s, 0.60 * s, 0.34 * s); d.updateMatrix(); pedMesh.setMatrixAt(b + 2, d.matrix);
        d.position.set(p.x + fx * 0.7 * s, y0 + 0.22, p.z + fz * 0.7 * s); d.scale.set(0.30 * s, 0.30 * s, 0.30 * s); d.updateMatrix(); pedMesh.setMatrixAt(b + 3, d.matrix);
        d.position.set(p.x - rxv * 0.36 * s + fx * 0.05 * s, y0 + 0.2, p.z - rzv * 0.36 * s + fz * 0.05 * s); d.scale.set(0.14 * s, 0.56 * s, 0.20 * s); d.updateMatrix(); pedMesh.setMatrixAt(b + 4, d.matrix);
        d.position.set(p.x + rxv * 0.36 * s + fx * 0.05 * s, y0 + 0.2, p.z + rzv * 0.36 * s + fz * 0.05 * s); d.updateMatrix(); pedMesh.setMatrixAt(b + 5, d.matrix);
        d.position.set(p.x - fx * 0.15 * s + rxv * 0.42 * s, y0 + 0.16, p.z - fz * 0.15 * s + rzv * 0.42 * s); d.scale.set(0.32 * s, 0.14 * s, 0.28 * s); d.updateMatrix(); pedMesh.setMatrixAt(b + 6, d.matrix);
        continue;
      }
      const speedK = p.state === 'flee' ? 1.5 : p.state === 'walk' ? 1 : p.state === 'cross' ? 0.72 : 0.05;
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
      // C7：换装配饰（挎包/工帽/双肩包/手提袋/遮阳帽）
      let ax = p.x, ay = y0 + 1.15 * s + bob, az = p.z, asx = 0.2 * s, asy = 0.3 * s, asz = 0.14 * s;
      if (p.accType === 0) {          // 挎包
        ax = p.x - rxv * 0.36 * s; az = p.z - rzv * 0.36 * s; ay = y0 + 0.94 * s + bob; asx = 0.18 * s; asy = 0.28 * s; asz = 0.34 * s;
      } else if (p.accType === 1) {   // 工帽/安全帽
        ay = y0 + 1.72 * s + bob; asx = 0.36 * s; asy = 0.11 * s; asz = 0.36 * s;
      } else if (p.accType === 2) {   // 双肩包
        ax = p.x - fx * 0.24 * s; az = p.z - fz * 0.24 * s; ay = y0 + 1.12 * s + bob; asx = 0.36 * s; asy = 0.46 * s; asz = 0.2 * s;
      } else if (p.accType === 3) {   // 手提袋（右手侧）
        ax = p.x + rxv * 0.4 * s + fx * 0.05 * s; az = p.z + rzv * 0.4 * s + fz * 0.05 * s; ay = y0 + 0.58 * s + bob; asx = 0.22 * s; asy = 0.34 * s; asz = 0.18 * s;
      } else {                        // 遮阳帽
        ay = y0 + 1.70 * s + bob; asx = 0.5 * s; asy = 0.06 * s; asz = 0.5 * s;
      }
      d.rotation.set(0, p.heading, 0);
      d.position.set(ax, ay, az); d.scale.set(asx, asy, asz);
      d.updateMatrix(); pedMesh.setMatrixAt(b + 6, d.matrix);
    }
    pedMesh.instanceMatrix.needsUpdate = true;
  }
  function updatePeds(dt) {
    if (!pedMesh || !peds.length) return;
    const P = _pp;
    for (let i = 0; i < peds.length; i++) {
      const p = peds[i];
      if (p.state === 'down') {
        p.timer -= dt;
        const nx = p.x + p.dvx * dt, nz = p.z + p.dvz * dt;
        if (!buildingAt(nx, nz)) { p.x = nx; p.z = nz; }
        const k = Math.exp(-dt * 3.2); p.dvx *= k; p.dvz *= k;
        if (p.timer <= 0) { p.state = 'flee'; p.timer = 3 + Math.random() * 1.5; p.dvx = 0; p.dvz = 0; }
        continue;
      }
      if (p.state === 'flee') { p.timer -= dt; if (p.timer <= 0) p.state = 'walk'; }
      // C7：避让扫描（每 0.22 s 一次，检测 5 m 内车辆，向远离车辆一侧侧移 0.95 m 并加速通过）
      p.avoidScan -= dt;
      if (p.avoidScan <= 0) {
        p.avoidScan = 0.22 + (i % 6) * 0.012;
        let nrx = 0, nrz = 0, nd2 = 25, moving = false;
        const testCar = (cx, cz, cvx, cvz) => {
          const rx = cx - p.x, rz = cz - p.z, d2 = rx * rx + rz * rz;
          if (d2 < nd2 && (cvx * cvx + cvz * cvz) > 0.5) { nd2 = d2; nrx = rx; nrz = rz; moving = true; }
        };
        for (const c of cars) { if (!c.occupied) testCar(c.x, c.z, c.kvx || 0, c.kvz || 0); }
        for (const tr of traffic) testCar(tr.x, tr.z, tr.vx || 0, tr.vz || 0);
        if (moving) {
          const fx = Math.sin(p.heading), fz = Math.cos(p.heading);
          const rightDot = nrx * (-fz) + nrz * fx;
          p.avoidDir = rightDot > 0 ? -1 : 1;
          p.avoidT = 0.85;
          pedActivity.avoidEvents++;
        }
      }
      if (p.avoidT > 0) p.avoidT -= dt;
      const avTarget = p.state === 'cross' ? 0 : (p.avoidT > 0 ? p.avoidDir * 0.95 : 0);
      p.avoidOff += (avTarget - p.avoidOff) * Math.min(1, dt * 7);
      // 行为状态机：walk 步行 / idle 驻足 / cross 过街 / flee 逃散 / down 倒地
      if (p.state === 'idle') {
        p.timer -= dt;
        p.phase += dt * 0.9;
        if (p.timer <= 0) { p.state = 'walk'; p.idleT = 3 + prand(p) * 7; }
      } else if (p.state === 'cross') {
        p.crossK += dt / (p.crossDur || 2.4);
        if (p.crossK >= 1) { p.crossK = 1; p.state = 'walk'; p.crossT = 7 + prand(p) * 16; }
      } else if (p.state === 'walk') {
        p.idleT -= dt; p.crossT -= dt;
        if (p.idleT <= 0) { p.state = 'idle'; p.timer = 1.6 + prand(p) * 3.4; pedActivity.idleStarted++; }
        else if (p.crossT <= 0 && !p.road._hor && !p.road._nohor && p.t > 6 && p.t < p.road._len - 6) {
          p.state = 'cross'; p.crossK = 0; p.crossSide = p.side; p.side = -p.side;
          p.crossDur = 2.1 + prand(p) * 1.4; p.avoidT = 0;
          pedActivity.crossStarted++;
        }
      }
      const sp = p.state === 'flee' ? 5.8 : p.state === 'idle' ? 0 : p.state === 'cross' ? p.speed * 0.5 : p.speed * (p.avoidT > 0 ? 1.24 : 1);
      if (p.state !== 'idle') {
        p.t += sp * dt * p.dir;
        if (p.t >= p.road._len - 3) { p.t = p.road._len - 3; p.dir = -1; }
        else if (p.t <= 3) { p.t = 3; p.dir = 1; }
      }
      roadAt(p.road, p.t, P);
      const dx = P.tx * p.dir, dz = P.tz * p.dir;
      let sideNow = p.side;
      if (p.state === 'cross') {
        const e = p.crossK * p.crossK * (3 - 2 * p.crossK);
        sideNow = p.crossSide * (1 - 2 * e);
      }
      const latOff = (p.road.w / 2 + p.laneOff) * sideNow + p.avoidOff;
      p.x = P.x - dz * latOff; p.z = P.z + dx * latOff;
      let want;
      if (p.state === 'cross') want = Math.atan2(-dz * p.side, dx * p.side);
      else want = Math.atan2(dx, dz);
      let dh = want - p.heading;
      while (dh > Math.PI) dh -= TAU; while (dh < -Math.PI) dh += TAU;
      p.heading += dh * Math.min(1, dt * (p.state === 'cross' ? 5 : 8));
      if (p.state !== 'idle') p.phase += sp * dt * 2.1;
    }
    writePedMatrices();
  }
  function pedStats() {
    const states = { walk: 0, idle: 0, cross: 0, flee: 0, down: 0, avoid: 0 }, outfits = {}, accessories = {};
    const accNames = ['bag', 'helmet', 'backpack', 'tote', 'sunhat'];
    for (const p of peds) {
      states[p.state] = (states[p.state] || 0) + 1;
      if (p.state === 'walk' && p.avoidT > 0) states.avoid++;
      outfits[p.outfit] = (outfits[p.outfit] || 0) + 1;
      const an = accNames[p.accType] || '?';
      accessories[an] = (accessories[an] || 0) + 1;
    }
    const out = { count: peds.length, instances: peds.length * 7, states, outfits, accessories, activity: Object.assign({}, pedActivity) };
    if (typeof window !== 'undefined') window.__zgC7Peds = out;
    return out;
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

  return { peds, spawnPeds, writePedMatrices, updatePeds, panicPeds, hitPeds, pedStats };
}
