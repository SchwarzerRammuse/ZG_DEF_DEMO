// V4.0 A1 模块拆分 · actors/models：恐龙（雕像/可骑）与玩家角色模型构建
// 原 game.js 的 makeDinoModel / spawnRideableDino / makePlayerModel 逐字迁出；rideableDinos 传入同一数组引用。
export function createActorModels({ THREE, box, findSpawnNear, groundNear, buildingAt, groundH, TAU, getScene, getRideableDinos }) {
  // =====================================================================
  //  DINO MODEL (statue + rideable + mount)
  // =====================================================================
  function makeDinoModel(colBody, colBelly, isStatue) {
    const g = new THREE.Group();
    const bodyMat = new THREE.MeshLambertMaterial({ color: colBody });
    const bellyMat = new THREE.MeshLambertMaterial({ color: colBelly });
    const darkMat = new THREE.MeshLambertMaterial({ color: 0x272b33 });
    const goldMat = new THREE.MeshLambertMaterial({ color: 0xffc94d });
    const teethMat = new THREE.MeshLambertMaterial({ color: 0xf5f0e0 });
    // 躯干（参考霸王龙比例：窄而深，前倾）
    const body = box(1.9, 2.15, 4.4, bodyMat, 0, 3.62, -0.15); body.rotation.x = -0.1; g.add(body);
    g.add(box(1.72, 1.55, 1.7, bodyMat, 0, 3.78, 1.6));            // 胸
    g.add(box(1.45, 1.05, 3.5, bellyMat, 0, 3.0, 0.15));            // 腹
    g.add(box(1.1, 1.9, 0.9, bellyMat, 0, 3.45, 2.35));             // 颈前浅色
    // 颈 + 头
    const neck = box(1.12, 1.75, 1.35, bodyMat, 0, 5.02, 2.38); neck.rotation.x = -0.52; g.add(neck);
    g.add(box(1.34, 1.22, 2.1, bodyMat, 0, 6.06, 3.5));             // 头
    g.add(box(1.06, 0.72, 1.45, bodyMat, 0, 5.94, 4.55));           // 吻部
    g.add(box(1.42, 0.22, 0.72, bodyMat, 0, 6.6, 3.92));            // 眉骨
    g.add(box(1.02, 0.3, 1.75, bellyMat, 0, 5.42, 4.02));           // 下颌
    // 牙
    for (let i = 0; i < 5; i++) {
      for (const s of [-1, 1]) {
        const t = new THREE.Mesh(new THREE.ConeGeometry(0.085, 0.3, 5), teethMat);
        t.position.set(s * 0.44, 5.5, 3.95 + i * 0.34); t.rotation.x = Math.PI; g.add(t);
      }
    }
    // 眼睛
    for (const s of [-1, 1]) {
      const e = new THREE.Mesh(new THREE.SphereGeometry(0.17, 8, 8), new THREE.MeshBasicMaterial({ color: 0xffe36a }));
      e.position.set(s * 0.68, 6.3, 4.3); g.add(e);
      const brow = box(0.36, 0.14, 0.42, bodyMat, s * 0.66, 6.52, 4.2); brow.rotation.z = -s * 0.25; g.add(brow);
    }
    // 头顶金色角冠
    for (const s of [-1, 1]) {
      const horn = new THREE.Mesh(new THREE.ConeGeometry(0.17, 0.62, 6), goldMat);
      horn.position.set(s * 0.4, 6.92, 3.25); horn.rotation.x = -0.35; g.add(horn);
    }
    // 尾巴（4 段渐细）
    const tailSegs = [];
    const ty = [3.55, 3.5, 3.42, 3.34], tz = [-2.55, -4.05, -5.45, -6.65], tw = [1.6, 1.25, 0.9, 0.6], th = [1.55, 1.2, 0.9, 0.62], tl = [1.65, 1.5, 1.35, 1.1];
    for (let i = 0; i < 4; i++) {
      const seg = box(tw[i], th[i], tl[i], bodyMat, 0, ty[i], tz[i]);
      g.add(seg); tailSegs.push(seg);
    }
    // 后肢（大腿 / 小腿 / 脚掌 成组，便于摆动）
    const legs = [];
    for (const s of [-1, 1]) {
      const leg = new THREE.Group();
      leg.add(box(1.0, 1.75, 1.55, bodyMat, 0, 2.05, 0.12));
      leg.add(box(0.72, 1.25, 0.78, bodyMat, 0, 0.95, 0.32));
      leg.add(box(0.95, 0.36, 1.55, darkMat, 0, 0.2, 0.62));
      leg.position.set(s * 0.98, 0, -0.45);
      g.add(leg); legs.push(leg);
      // 小短手
      const arm = box(0.3, 0.82, 0.34, bodyMat, s * 1.02, 3.82, 2.22); arm.rotation.x = 0.8; g.add(arm);
    }
    // 背棘
    for (let i = 0; i < 7; i++) {
      const sp = new THREE.Mesh(new THREE.ConeGeometry(0.24 - i * 0.02, 0.66 - i * 0.04, 5), goldMat);
      sp.position.set(0, 4.86 - i * 0.07, 1.35 - i * 0.82); g.add(sp);
    }
    // 鞍座
    if (!isStatue) {
      g.add(box(1.5, 0.26, 1.85, new THREE.MeshLambertMaterial({ color: 0x4a2f22 }), 0, 4.76, 0.05));
      g.add(box(1.62, 0.16, 0.34, new THREE.MeshLambertMaterial({ color: 0xffc94d }), 0, 4.94, 0.9));
    }
    g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
    g.userData = { legs, tailSegs };
    return g;
  }

  function spawnRideableDino(nearX, nearZ, name) {
    let pos;
    const s = (typeof findSpawnNear === 'function') ? findSpawnNear(nearX, nearZ) : null;
    if (s && (s[0] !== nearX || s[1] !== nearZ)) {
      // 放在出生视线轴线的侧旁，既不挡路又一眼能看到
      const dx = nearX - s[0], dz = nearZ - s[1];
      const dl = Math.hypot(dx, dz) || 1;
      const ox = s[0] + (-dz / dl) * 11 + (dx / dl) * 15, oz = s[1] + (dx / dl) * 11 + (dz / dl) * 15;
      pos = buildingAt(ox, oz) ? groundNear(s[0], s[1], 8) : [ox, oz];
    } else {
      pos = groundNear(nearX, nearZ, 26);
    }
    const model = makeDinoModel(0xd97a3e, 0xf2d5a0, false);
    model.scale.set(1.15, 1.15, 1.15);
    model.position.set(pos[0], groundH(pos[0], pos[1]), pos[1]);
    // V4.0 B1：朝向改为按落点确定性推导（不再消费 Math.random），避免模板化减少 UUID 随机调用后可见对象序列漂移
    model.rotation.y = ((pos[0] * 0.013 + pos[1] * 0.007) % TAU + TAU) % TAU;
    getScene().add(model);
    const d = { model, x: pos[0], z: pos[1], heading: model.rotation.y, mounted: false, name, walkT: 0 };
    getRideableDinos().push(d);
    return d;
  }

  // =====================================================================
  //  PLAYER
  // =====================================================================
  function makePlayerModel() {
    const g = new THREE.Group();
    const yellow = new THREE.MeshLambertMaterial({ color: 0xffc43a });
    const skin = new THREE.MeshLambertMaterial({ color: 0xf1c9a5 });
    const navy = new THREE.MeshLambertMaterial({ color: 0x1e2b3d });
    const pack = new THREE.MeshLambertMaterial({ color: 0x2b3a4a });
    const mint = new THREE.MeshBasicMaterial({ color: 0x93f5d6 });
    const torso = box(0.86, 0.95, 0.5, yellow, 0, 1.45, 0); g.add(torso);
    const head = box(0.56, 0.56, 0.56, skin, 0, 2.25, 0); g.add(head);
    g.add(box(0.62, 0.2, 0.62, yellow, 0, 2.58, 0)); // cap
    g.add(box(0.64, 0.08, 0.3, navy, 0, 2.56, 0.38)); // brim
    // backpack
    g.add(box(0.66, 0.72, 0.3, pack, 0, 1.48, -0.38));
    g.add(box(0.36, 0.1, 0.05, mint, 0, 1.56, -0.56));
    const eyes = new THREE.MeshBasicMaterial({ color: 0x1b2430 });
    for (const s of [-1, 1]) g.add(box(0.08, 0.08, 0.04, eyes, s * 0.14, 2.28, 0.29));
    // arms
    const armL = new THREE.Group(); armL.position.set(-0.56, 1.86, 0);
    const armLM = box(0.26, 0.78, 0.28, yellow, 0, -0.36, 0); armL.add(armLM);
    const handL = box(0.24, 0.2, 0.26, skin, 0, -0.82, 0); armL.add(handL);
    g.add(armL);
    const armR = new THREE.Group(); armR.position.set(0.56, 1.86, 0);
    const armRM = box(0.26, 0.78, 0.28, yellow, 0, -0.36, 0); armR.add(armRM);
    const handR = box(0.24, 0.2, 0.26, skin, 0, -0.82, 0); armR.add(handR);
    g.add(armR);
    // gun on right hand
    const gun = box(0.18, 0.42, 0.95, new THREE.MeshLambertMaterial({ color: 0x263240 }), 0, -0.86, 0.36); armR.add(gun);
    const gunTip = box(0.14, 0.14, 0.16, mint, 0, -0.86, 0.86); armR.add(gunTip);
    // legs
    const legL = new THREE.Group(); legL.position.set(-0.22, 0.95, 0);
    legL.add(box(0.3, 0.86, 0.32, navy, 0, -0.43, 0)); legL.add(box(0.32, 0.16, 0.46, new THREE.MeshLambertMaterial({ color: 0xf2f2f2 }), 0, -0.86, 0.06));
    g.add(legL);
    const legR = new THREE.Group(); legR.position.set(0.22, 0.95, 0);
    legR.add(box(0.3, 0.86, 0.32, navy, 0, -0.43, 0)); legR.add(box(0.32, 0.16, 0.46, new THREE.MeshLambertMaterial({ color: 0xf2f2f2 }), 0, -0.86, 0.06));
    g.add(legR);
    g.userData = { armL, armR, legL, legR, head, torso, gunTip };
    return g;
  }

  return { makeDinoModel, spawnRideableDino, makePlayerModel };
}
