// V4.0 A1 返工（R10 P1-3）：由 city/landmarks.js 拆出
export function createMain1(ctx) {
  const { THREE, DATA, LM, TAU, lerp, terrSample, window, setFerrisWheel, makeSign, makeCanvas, makeChineseRoof, signPlane, beamBetween, archShellGeo, doubleLambert, basicGlow, lambert, box, cyl, cylBetween, lmTexMat, PLANK_M, LATTICE_M, WOODWALL_M, STONE_TEX_M, nearestRiverAt, riverBankSegs, addLandmarkBase, makeDinoModel } = ctx;
  function buildLandmarkCaideng(lm) {
    const g = new THREE.Group();
    // plaza
    const pc = makeCanvas(256, 256), px = pc.getContext('2d');
    px.fillStyle = '#74777c'; px.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 2200; i++) {
      const g = 96 + Math.floor(Math.random() * 44);
      px.fillStyle = `rgba(${g},${g + 2},${g + 6},${0.18 + Math.random() * 0.2})`;
      const sz = 2 + Math.random() * 5;
      px.fillRect(Math.random() * 256, Math.random() * 256, sz, sz);
    }
    for (let r = 46; r < 128; r += 40) { px.strokeStyle = 'rgba(40,42,46,.28)'; px.lineWidth = 2; px.beginPath(); px.arc(128, 128, r, 0, Math.PI * 2); px.stroke(); }
    const ptex = new THREE.CanvasTexture(pc);
    const plazaMat = new THREE.MeshLambertMaterial({ map: ptex });
    const plaza = new THREE.Mesh(new THREE.CylinderGeometry(52, 52, 0.3, 40), plazaMat);
    plaza.position.y = 0.25; plaza.receiveShadow = true; g.add(plaza);
    // Ferris wheel
    const wheel = new THREE.Group();
    wheel.position.y = 36;
    const ringMat = lambert(0xffd166, 0xffb020, 1.2);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(30, 0.9, 8, 48), ringMat); wheel.add(ring);
    const ring2 = new THREE.Mesh(new THREE.TorusGeometry(22, 0.5, 6, 40), basicGlow(0x7ff0ff)); wheel.add(ring2);
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * TAU;
      const spoke = box(0.35, 30, 0.35, new THREE.MeshLambertMaterial({ color: 0xf0f3f6 }), 0, 0, 0);
      spoke.position.set(Math.cos(a) * 15, Math.sin(a) * 15, 0);
      spoke.rotation.z = a - Math.PI / 2;
      wheel.add(spoke);
      const cols = [0xff6b6b, 0xffd166, 0x6bf0c8, 0x7aa8ff, 0xff8ad6];
      const cab = box(3.4, 3, 3.4, lambert(cols[i % cols.length], cols[i % cols.length], 0.9), Math.cos(a) * 31, Math.sin(a) * 31, 0);
      wheel.add(cab);
      const bulb = new THREE.Mesh(new THREE.SphereGeometry(1.1, 8, 8), basicGlow(cols[(i + 2) % cols.length]));
      bulb.position.set(Math.cos(a) * 22, Math.sin(a) * 22, 0.5); wheel.add(bulb);
    }
    wheel.rotation.y = 0.35;
    wheel.userData.dynamic = true;
    setFerrisWheel(wheel);
    g.add(wheel);
    // support A-frame：从轮毂 (0,36,0) 斜落到地面 (±19, 0, ±2.2)
    const steel = new THREE.MeshLambertMaterial({ color: 0xd9dee4 });
    for (const s of [-1, 1]) {
      for (const zs of [-1.6, 1.6]) {
        const foot = new THREE.Vector3(s * 18, 0, zs);
        const hub = new THREE.Vector3(0, 36, 0);
        const mid = foot.clone().add(hub).multiplyScalar(0.5);
        const dir = hub.clone().sub(foot);
        const len = dir.length();
        const leg = new THREE.Mesh(new THREE.BoxGeometry(1.3, len, 1.3), steel);
        leg.position.copy(mid);
        leg.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
        g.add(leg);
      }
    }
    // gate arch
    const red = lambert(0xd8352c, 0xff3b2a, 0.8), gold = lambert(0xffc94d, 0xffb020, 1.1);
    for (const s of [-1, 1]) {
      g.add(cyl(2.2, 2.6, 19, 10, red, s * 17, 9.5, 34));
      g.add(cyl(3.1, 3.1, 1.4, 12, gold, s * 17, 19.5, 34));
      const lantern = new THREE.Mesh(new THREE.SphereGeometry(3, 14, 12), lambert(0xff4b3a, 0xff3a22, 1.6));
      lantern.scale.y = 0.82; lantern.position.set(s * 17, 23.5, 34); g.add(lantern);
      g.add(cyl(1, 1, 1.4, 8, gold, s * 17, 27.2, 34)); g.add(cyl(1, 1, 1.4, 8, gold, s * 17, 20.2, 34));
    }
    g.add(box(40, 3.2, 3.2, red, 0, 20.5, 34));
    const sign = makeSign('彩灯公园', '自贡灯会 · ZIGONG LANTERN PARK', 44, 11);
    sign.position.set(0, 29.5, 34); g.add(sign);
    // colourful lantern trees around
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * TAU, r = 44;
      const px = Math.cos(a) * r, pz = Math.sin(a) * r * 0.6 + 14;
      const cols = [0xff5a4a, 0xffd166, 0x66e6c2, 0xff86c8];
      g.add(cyl(0.4, 0.5, 7, 6, lambert(0x6b4a34), px, 3.5, pz));
      const lan = new THREE.Mesh(new THREE.SphereGeometry(2.1, 12, 10), lambert(cols[i % 4], cols[i % 4], 1.5));
      lan.scale.y = 0.85; lan.position.set(px, 8.2, pz); g.add(lan);
    }
    // 八角蓝瓦彩灯塔（对应彩灯公园/彩灯博物馆的塔式建筑）
    const pagoda = new THREE.Group(); pagoda.position.set(36, 0, -22);
    const pgWall = lambert(0xe6ddc8), pgRed = lambert(0xa63a2c), pgBlue = lambert(0x2c62a8, 0x143c74, 0.55), pgGold = lambert(0xe0aa3e, 0x7a5310, 0.55);
    pagoda.add(new THREE.Mesh(new THREE.CylinderGeometry(5.6, 6.2, 2.4, 8), lambert(0x9d9a92))); pagoda.children[0].position.y = 1.2;
    let py = 2.4, pr = 4.6;
    for (let t = 0; t < 6; t++) {
      const bh = 4.4 - t * 0.28;
      const body = cyl(pr * 0.82, pr * 0.86, bh, 8, pgWall, 0, py + bh / 2, 0); body.rotation.y = Math.PI / 8; pagoda.add(body);
      for (let k = 0; k < 8; k++) {
        const a = (k / 8) * TAU + Math.PI / 8 + 0.08;
        pagoda.add(box(0.42, bh * 0.96, 0.42, pgRed, Math.cos(a) * pr * 0.82, py + bh / 2, Math.sin(a) * pr * 0.82));
      }
      const eave = new THREE.Mesh(new THREE.ConeGeometry(pr * 1.5, 1.35, 8), pgBlue);
      eave.rotation.y = Math.PI / 8; eave.position.y = py + bh + 0.5; pagoda.add(eave);
      py += bh + 0.75; pr *= 0.86;
    }
    pagoda.add(cyl(0.22, 0.7, 4.6, 8, pgGold, 0, py + 2.0, 0));
    g.add(pagoda);
    addLandmarkBase(lm, g);
  }

  // 地标建模辅助（beamBetween / cylBetween / signPlane / makeChineseRoof / archShellGeo / doubleLambert）已迁至 city/landmark-utils.js
  //  盐业历史博物馆（西秦会馆）：重檐门楼 + 石狮红栏 + 院落两厢与正殿
  // ---------------------------------------------------------------------
  function buildLandmarkSalt(lm) {
    const g = new THREE.Group();
    const stone = lambert(0x9d9a92), stoneL = lambert(0xc7c1b3), red = lambert(0xa83a2c);
    const tile = lambert(0x23262c), trim = lambert(0x8a6c34), wood = lambert(0x4a3227);
    const gold = lambert(0xe0aa3e, 0x7a5310, 0.55), wallW = lambert(0xe2dccf);
    const black = lambert(0x1b1a1c);
    // 台基与台阶
    g.add(box(86, 1.6, 50, stone, 0, 0.8, 0));
    g.add(box(30, 0.8, 6, stoneL, 0, 1.0, 27));
    g.add(box(26, 0.8, 4, stoneL, 0, 1.6, 25));
    // ----- 门楼（山门）-----
    const gz = 18; // 门楼中心 z
    // 前后两排红柱
    for (const zz of [gz - 4, gz + 4]) {
      for (const xx of [-17, -10, -4, 4, 10, 17]) g.add(cyl(0.62, 0.7, 15, 10, red, xx, 1.6 + 7.5, zz));
    }
    // 门墙与门窗
    g.add(box(32, 11.5, 1.6, wood, 0, 1.6 + 5.75, gz));
    // 三个门洞：中门大、两侧小（白石门框 + 深色门扇）
    g.add(box(7.2, 8.2, 1.9, stoneL, 0, 1.6 + 4.1, gz + 0.1));
    g.add(box(5.2, 7.0, 2.0, black, 0, 1.6 + 3.5, gz + 0.15));
    for (const s of [-1, 1]) {
      g.add(box(4.6, 6.4, 1.9, stoneL, s * 11, 1.6 + 3.2, gz + 0.1));
      g.add(box(3.1, 5.4, 2.0, black, s * 11, 1.6 + 2.7, gz + 0.15));
      // 侧间白粉墙 + 木格窗
      g.add(box(5.2, 8.8, 2.0, wallW, s * 18.6, 1.6 + 4.4, gz + 0.1));
      g.add(box(3.2, 3.0, 2.1, wood, s * 18.6, 1.6 + 5.6, gz + 0.16));
    }
    // 金色匾额与雕花金饰
    g.add(box(15.5, 3.4, 0.5, gold, 0, 1.6 + 10.6, gz + 1.15));
    g.add(box(14.2, 2.5, 0.55, black, 0, 1.6 + 10.6, gz + 1.2));
    const plaque = signPlane('自贡市盐业历史博物馆', null, 13.5, 2.4, '#141416', '#f4cf6a');
    plaque.position.set(0, 1.6 + 10.6, gz + 1.55); g.add(plaque);
    for (const s of [-1, 1]) {
      for (const xx of [10, 17]) {
        const med = cyl(1.05, 1.05, 0.3, 16, gold, s * xx, 1.6 + 8.3, gz + 1.0);
        med.rotation.x = Math.PI / 2; g.add(med);
      }
    }
    // 三重檐屋顶：门楼正中最高，两侧逐级跌落（V3.6：金褐色脊饰 + 增大的弧形翘角 + 檐下金色雕花额枋）
    const r1 = makeChineseRoof(36, 15, 4.2, tile, trim, { corner: 1.25 }); r1.position.set(0, 1.6 + 13.0, gz); g.add(r1);
    g.add(box(33, 0.7, 0.5, gold, 0, 1.6 + 12.7, gz + 7.4));
    g.add(box(20, 3.4, 9, wood, 0, 1.6 + 16.6, gz));
    g.add(box(24, 0.6, 0.45, gold, 0, 1.6 + 17.9, gz + 4.6));
    const r2 = makeChineseRoof(24, 12, 4.4, tile, trim, { corner: 1.35 }); r2.position.set(0, 1.6 + 18.2, gz); g.add(r2);
    g.add(box(11, 3.0, 6, wood, 0, 1.6 + 21.8, gz));
    g.add(box(11.4, 0.55, 0.4, gold, 0, 1.6 + 23.05, gz + 3.0));
    const r3 = makeChineseRoof(14, 9, 4.6, tile, trim, { corner: 1.4 }); r3.position.set(0, 1.6 + 23.2, gz); g.add(r3);
    // 两侧跌落的翼檐
    for (const s of [-1, 1]) {
      g.add(box(9, 3.0, 7, wood, s * 20.5, 1.6 + 13.0, gz));
      const rs = makeChineseRoof(11, 10, 3.2, tile, trim, { corner: 1.1 }); rs.position.set(s * 20.5, 1.6 + 14.2, gz); g.add(rs);
      g.add(box(5, 2.6, 6, wood, s * 26.5, 1.6 + 11.2, gz));
      const ro = makeChineseRoof(7, 9, 2.6, tile, trim, { corner: 1.0 }); ro.position.set(s * 26.5, 1.6 + 12.2, gz); g.add(ro);
    }
    // 檐下红灯笼
    for (const xx of [-13, -6.5, 6.5, 13]) {
      const lan = new THREE.Mesh(new THREE.SphereGeometry(1.15, 12, 10), lambert(0xe23a2a, 0xd42a1c, 1.4));
      lan.scale.y = 0.85; lan.position.set(xx, 1.6 + 12.6, gz + 6.4); g.add(lan);
      g.add(cyl(0.08, 0.08, 1.0, 5, gold, xx, 1.6 + 13.8, gz + 6.4));
    }
    // 门前石狮一对
    const lz = gz + 10.2;
    for (const s of [-1, 1]) {
      const lx = s * 11.5;
      g.add(box(3.0, 1.8, 4.2, stone, lx, 1.6 + 0.9, lz));
      const lion = lambert(0xbcb29c);
      g.add(box(1.9, 2.4, 2.9, lion, lx, 1.6 + 3.0, lz - 0.2));
      const head = new THREE.Mesh(new THREE.SphereGeometry(1.25, 12, 10), lion); head.position.set(lx, 1.6 + 4.7, lz + 1.1); g.add(head);
      const mane = new THREE.Mesh(new THREE.SphereGeometry(1.42, 10, 8), lion); mane.position.set(lx, 1.6 + 4.5, lz + 0.55); mane.scale.set(1.05, 1.1, 0.8); g.add(mane);
      for (const p of [-1, 1]) g.add(box(0.62, 1.3, 1.1, lion, lx + p * 0.62, 1.6 + 2.6, lz + 1.25));
      const pearl = new THREE.Mesh(new THREE.SphereGeometry(0.45, 8, 8), gold); pearl.position.set(lx, 1.6 + 5.1, lz + 2.25); g.add(pearl);
    }
    // 红色栅栏
    for (const s of [-1, 1]) {
      for (let i = 0; i < 4; i++) {
        const px = s * (7.2 + i * 3.6);
        g.add(box(0.34, 1.9, 0.34, red, px, 1.6 + 0.95, lz + 3.2));
      }
      g.add(box(12.2, 0.22, 0.22, red, s * 12.6, 1.6 + 1.7, lz + 3.2));
      g.add(box(12.2, 0.22, 0.22, red, s * 12.6, 1.6 + 0.8, lz + 3.2));
    }
    // ----- 院落两厢与正殿 -----
    for (const s of [-1, 1]) {
      g.add(box(11, 8.2, 30, wallW, s * 33, 1.6 + 4.1, 2));
      const wr = makeChineseRoof(15, 32, 3.8, tile, trim, { corner: 0.7, ridge: 0.75 }); wr.position.set(s * 33, 1.6 + 8.2, 2); g.add(wr);
      for (let i = 0; i < 5; i++) g.add(cyl(0.45, 0.5, 8.0, 8, red, s * 26.5, 1.6 + 4.0, -10 + i * 6));
    }
    g.add(box(44, 11, 16, wallW, 0, 1.6 + 5.5, -20));
    g.add(box(36, 8, 1.6, wood, 0, 1.6 + 5.2, -12.2));
    const rr1 = makeChineseRoof(50, 22, 5.2, tile, trim, { corner: 1.05 }); rr1.position.set(0, 1.6 + 11.0, -20); g.add(rr1);
    g.add(box(26, 3.6, 10, wood, 0, 1.6 + 16.4, -20));
    const rr2 = makeChineseRoof(30, 14, 4.6, tile, trim, { corner: 1.1 }); rr2.position.set(0, 1.6 + 18.2, -20); g.add(rr2);
    for (const s of [-1, 1]) {
      const lan = new THREE.Mesh(new THREE.SphereGeometry(1.1, 10, 8), lambert(0xe23a2a, 0xd42a1c, 1.4));
      lan.scale.y = 0.85; lan.position.set(s * 8, 1.6 + 10.4, -11.0); g.add(lan);
    }
    const sign = makeSign('盐业历史博物馆', '西秦会馆 · 清乾隆元年', 38, 9.5, 'rgba(20,14,10,.94)', '#f4c552');
    sign.position.set(0, 36, 18); g.add(sign);
    addLandmarkBase(lm, g);
  }

  // ---------------------------------------------------------------------
  //  燊海井：木制天车（A 字井架）+ 井棚 + 大车 + 盐锅灶房
  // ---------------------------------------------------------------------
  function buildLandmarkShenhai(lm) {
    const g = new THREE.Group();
    const woodD = lambert(0x54361f), woodM = lambert(0x7a5330), woodL = lambert(0x99714a);
    const roofT = lambert(0x38352f), stone = lambert(0x9a9488), iron = lambert(0x2f3135);
    const red = lambert(0xc23a28, 0xb02f1e, 0.9);
    // 石砌台基
    g.add(cyl(26, 27.5, 1.4, 24, stone, 0, 0.7, 0));
    g.add(box(14, 0.9, 10, lambert(0xa8a296), 0, 0.65, 26));
    const Y0 = 1.4;
    // ----- 井棚（木构敞厅，双坡瓦顶）-----
    const shedH = 7.6, sx = 17, sz = 6.2, rows = 7;
    for (let i = 0; i < rows; i++) {
      const px = -sx + (i / (rows - 1)) * sx * 2;
      for (const zz of [-sz, sz]) {
        g.add(cyl(0.3, 0.36, shedH, 7, woodD, px, Y0 + shedH / 2, zz));
        g.add(box(0.9, 0.5, 0.9, stone, px, Y0 + 0.25, zz));
      }
    }
    // 前后檐枋与横向梁
    for (const zz of [-sz, sz]) g.add(box(sx * 2 + 2.4, 0.42, 0.42, woodM, 0, Y0 + shedH, zz));
    for (let i = 0; i < rows; i++) {
      const px = -sx + (i / (rows - 1)) * sx * 2;
      g.add(box(0.34, 0.34, sz * 2 + 1.0, woodD, px, Y0 + shedH + 0.25, 0));
    }
    // 双坡屋面（两片斜板）
    const slopeLen = Math.hypot(sz + 1.6, 4.2), slopeAng = Math.atan2(4.2, sz + 1.6);
    for (const s of [-1, 1]) {
      const slab = box(sx * 2 + 4.6, 0.4, slopeLen, roofT, 0, 0, 0);
      slab.position.set(0, Y0 + shedH + 0.4 + 2.1, s * (sz + 1.6) / 2);
      slab.rotation.x = s * (Math.PI / 2 - slopeAng);
      g.add(slab);
    }
    g.add(box(sx * 2 + 4.8, 0.48, 0.48, woodD, 0, Y0 + shedH + 4.52, 0));
    for (const s of [-1, 1]) {
      // 山墙斜撑
      beamBetween(g, -sx - 0.4, Y0 + shedH, s * sz, -sx - 0.4, Y0 + shedH + 4.1, 0, 0.3, woodD);
      beamBetween(g, sx + 0.4, Y0 + shedH, s * sz, sx + 0.4, Y0 + shedH + 4.1, 0, 0.3, woodD);
    }
    // 井棚内：大车（卷扬木轮）+ 井口
    const drum = cyl(1.7, 1.7, 7.5, 14, woodM, 0, Y0 + 5.6, -3.2); drum.rotation.z = Math.PI / 2; g.add(drum);
    for (const s of [-1, 1]) {
      g.add(cyl(0.28, 0.28, 5.4, 8, woodD, s * 4.4, Y0 + 2.7, -3.2));
      for (let k = 0; k < 4; k++) { const sp = box(0.2, 4.0, 0.2, woodD, s * 4.9, Y0 + 5.6, -3.2); sp.rotation.x = k * Math.PI / 4; g.add(sp); }
    }
    g.add(cyl(1.0, 1.0, 0.5, 12, iron, 0, Y0 + 0.2, 0));
    // 横幅标语与红灯笼
    g.add(box(9, 0.9, 0.16, red, 0, Y0 + shedH - 1.1, sz + 0.35));
    for (const xx of [-10, 10]) {
      const lan = new THREE.Mesh(new THREE.SphereGeometry(1.15, 12, 10), lambert(0xe23a2a, 0xd42a1c, 1.4));
      lan.scale.y = 0.85; lan.position.set(xx, Y0 + shedH - 1.6, sz + 0.7); g.add(lan);
    }
    // ----- 天车：四组向内收分的圆木束 + 多层横箍 + 顶部天轮 -----
    const TH = 34, topY = Y0 + TH + 1.0;
    const rb = 5.6, rt = 0.85;
    const legs = [1, 2, 3, 4].map((i) => (i * Math.PI / 2) + Math.PI / 4);
    const radAt = (t) => lerp(rb, rt, Math.pow(t, 0.82));
    for (const a of legs) {
      const ca = Math.cos(a), sa = Math.sin(a);
      let prev = null;
      for (let k = 0; k <= 8; k++) {
        const t = k / 8;
        const rr = radAt(t);
        const p = [ca * rr, Y0 + TH * t, sa * rr];
        if (prev) cylBetween(g, prev[0], prev[1], prev[2], p[0], p[1], p[2], 0.56, 0.42, woodD, 7);
        // 绑扎绳箍
        if (k > 0 && k % 2 === 0) {
          const band = cyl(0.62, 0.62, 0.55, 8, woodL, p[0], p[1], p[2]);
          g.add(band);
        }
        prev = p;
      }
    }
    // 横撑（每层把相邻两根主腿连成方框）
    for (const t of [0.16, 0.27, 0.38, 0.49, 0.60, 0.71, 0.82, 0.92]) {
      const rr = radAt(t), y = Y0 + TH * t;
      const pts = legs.map((a) => [Math.cos(a) * rr, y, Math.sin(a) * rr]);
      for (let i = 0; i < 4; i++) {
        const p1 = pts[i], p2 = pts[(i + 1) % 4];
        beamBetween(g, p1[0], p1[1], p1[2], p2[0], p2[1], p2[2], 0.36, woodM);
      }
    }
    // 斜撑（X 形）
    for (const [t1, t2] of [[0.16, 0.27], [0.38, 0.49], [0.60, 0.71], [0.82, 0.92]]) {
      const r1 = radAt(t1), r2 = radAt(t2), y1 = Y0 + TH * t1, y2 = Y0 + TH * t2;
      for (let i = 0; i < 4; i++) {
        const a1 = legs[i], a2 = legs[(i + 1) % 4];
        beamBetween(g, Math.cos(a1) * r1, y1, Math.sin(a1) * r1, Math.cos(a2) * r2, y2, Math.sin(a2) * r2, 0.22, woodD);
      }
    }
    // 顶部平台 + 天轮
    g.add(box(2.6, 0.4, 2.6, woodM, 0, topY + 0.2, 0));
    const wheel1 = new THREE.Mesh(new THREE.TorusGeometry(0.95, 0.16, 6, 16), iron); wheel1.position.set(0, topY + 1.2, 0); wheel1.rotation.y = 0; g.add(wheel1);
    const wheel2 = new THREE.Mesh(new THREE.TorusGeometry(0.62, 0.13, 6, 14), iron); wheel2.position.set(0, topY + 1.85, 0.1); g.add(wheel2);
    g.add(cyl(0.12, 0.12, 2.6, 6, iron, 0, topY + 1.6, 0));
    // 顶部拉向四方的缆绳（地锚）
    const anchorR = 34;
    for (const a of legs) {
      const ca = Math.cos(a), sa = Math.sin(a);
      beamBetween(g, ca * rt, topY + 0.5, sa * rt, ca * anchorR, Y0, sa * anchorR * 0.85, 0.11, iron);
    }
    beamBetween(g, 0, topY, 0, 0, Y0 + 2.4, 0, 0.16, iron);
    // ----- 灶房：一排盐锅 + 砖灶 -----
    const stove = lambert(0x8a6a52), panM = lambert(0x33363a);
    g.add(box(18, 2.4, 6.2, stove, -24, Y0 + 1.2, 2));
    for (let i = 0; i < 4; i++) {
      const px = -30 + i * 4;
      g.add(cyl(2.0, 1.7, 1.1, 14, panM, px, Y0 + 2.95, 2));
      const rim = new THREE.Mesh(new THREE.TorusGeometry(2.0, 0.16, 6, 16), panM); rim.rotation.x = Math.PI / 2; rim.position.set(px, Y0 + 3.5, 2); g.add(rim);
    }
    for (let i = 0; i < 3; i++) g.add(cyl(0.35, 0.35, 5.5, 8, stove, -30 + i * 6, Y0 + 5.2, -0.4));
    // 高烟囱
    g.add(cyl(0.75, 1.0, 16, 10, lambert(0x6b6259), 13, Y0 + 8, -9));
    const sign = makeSign('燊海井', '盐井深钻汲制技艺 · 1835', 28, 7.4, 'rgba(30,18,10,.94)', '#ffc552');
    sign.position.set(0, Y0 + TH + 9, 0); g.add(sign);
    addLandmarkBase(lm, g);
  }

  // ---------------------------------------------------------------------
  //  自贡恐龙博物馆：老馆波浪石壳 + 新馆白色“恐龙蛋”双穹顶
  // ---------------------------------------------------------------------
  function buildLandmarkDinoMuseum(lm) {
    const g = new THREE.Group();
    const stone = lambert(0xc9bfa8), stoneL = lambert(0xded6c2), shellM = doubleLambert(0xbcae92);
    const concrete = lambert(0x8e8a80), glassM = lambert(0x3c5f7c, 0x16334c, 0.55), white = doubleLambert(0xf0ede4);
    // 广场与水池
    g.add(box(128, 0.6, 76, concrete, 0, 0.3, 6));
    g.add(box(60, 0.34, 12, lambert(0x3e6c8e, 0x12324c, 0.4), 0, 0.62, 38));
    g.add(box(60.6, 0.5, 12.6, lambert(0xb5afa2), 0, 0.4, 38));
    // ----- 老馆：长条基座 + 石质拱廊 + 非对称波浪壳体 -----
    g.add(box(82, 8.6, 26, stoneL, -2, 4.3, -8));
    for (let i = 0; i < 7; i++) {
      const ax = -34 + i * 10.5;
      g.add(box(6.2, 6.0, 1.2, lambert(0x4a463f), ax, 3.2, 5.3));
      const archTop = new THREE.Mesh(new THREE.CylinderGeometry(3.1, 3.1, 1.2, 14, 1, false, 0, Math.PI), lambert(0x4a463f));
      archTop.rotation.set(Math.PI / 2, 0, Math.PI / 2); archTop.position.set(ax, 6.2, 5.3); g.add(archTop);
    }
    // 屋顶横向采光带
    g.add(box(70, 0.5, 2.6, glassM, -2, 9.4, -2));
    // 壳体（左高右低波峰）
    const shell = new THREE.Mesh(archShellGeo(34, 17, 86, 1.6, true), shellM);
    shell.rotation.y = Math.PI / 2; shell.position.set(-2, 8.4, -8);
    g.add(shell);
    // 壳体上的圆形“窗眼”与脊线
    for (let i = 0; i < 4; i++) {
      const eye = new THREE.Mesh(new THREE.TorusGeometry(2.1, 0.34, 6, 18), lambert(0xf2ead8));
      eye.position.set(-28 + i * 17, 19.2, -8 + 3.5); eye.rotation.x = -0.2; eye.rotation.y = 0.3; g.add(eye);
    }
    // 檐下廊柱：一排粗石柱托住出挑的壳体檐口
    for (let i = 0; i <= 6; i++) g.add(cyl(0.85, 0.95, 8.6, 10, stone, -36 + i * 12, 4.6, 6.2));
    for (let i = 0; i <= 6; i++) g.add(box(2.4, 0.7, 2.4, stoneL, -36 + i * 12, 9.3, 6.2));
    // 老馆左侧高耸的弧墙
    g.add(box(12, 15, 20, stone, -46, 5.2, -8));
    const crest = new THREE.Mesh(archShellGeo(22, 12, 22, 1.4, true), shellM);
    crest.position.set(-48, 12.6, -8); crest.rotation.y = Math.PI / 2; g.add(crest);
    // ----- 新馆：两枚白色“蛋壳”穹顶（偏右前方）-----
    const domeGrp = new THREE.Group(); domeGrp.position.set(44, 0, 14);
    for (const [dx, dz, sc, scz] of [[0, 0, 1.0, 0.86], [1.05, 0.62, 0.86, 0.8]]) {
      const base = new THREE.Mesh(new THREE.CylinderGeometry(15.5 * sc, 16.4 * sc, 2.2, 28), lambert(0xc9c4b8));
      base.position.set(dx * 12, 1.5, dz * 10); base.scale.z = scz; domeGrp.add(base);
      const dome = new THREE.Mesh(new THREE.SphereGeometry(15.2 * sc, 30, 16, 0, TAU, 0, Math.PI / 2), white);
      dome.scale.set(1.02, 1.05, scz); dome.position.set(dx * 12, 2.6, dz * 10); domeGrp.add(dome);
      // 蛋壳裂缝：斜向玻璃带
      const slit = box(30 * sc, 1.2, 1.1, glassM, dx * 12, 8.5 * sc, dz * 10 + 14.6 * sc * scz);
      slit.rotation.z = 0.42; domeGrp.add(slit);
      const crown = new THREE.Mesh(new THREE.TorusGeometry(2.6 * sc, 0.4, 6, 18), lambert(0xe2ded2));
      crown.rotation.x = Math.PI / 2; crown.position.set(dx * 12, 2.6 + 15.2 * 1.05 * sc, dz * 10); domeGrp.add(crown);
    }
    const atrium = box(9, 6.5, 4, glassM, 6.2, 5.4, 8.2); domeGrp.add(atrium);
    domeGrp.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    g.add(domeGrp);
    // ----- 门前：恐龙蛋化石雕塑 + 霸王龙铜像 -----
    const eggPed = box(9, 1.6, 9, concrete, -30, 0.8, 30); g.add(eggPed);
    const egg = new THREE.Mesh(new THREE.SphereGeometry(3.6, 20, 16), lambert(0x5c4a3a)); egg.scale.set(1.05, 0.98, 1.05); egg.position.set(-30, 5.6, 30); g.add(egg);
    const crack1 = box(3.4, 0.5, 0.5, lambert(0xcaa25e, 0x7a5a20, 0.3), -30, 5.9, 33.4); crack1.rotation.z = 0.5; g.add(crack1);
    const crack2 = box(2.8, 0.45, 0.45, lambert(0xcaa25e, 0x7a5a20, 0.3), -28.6, 4.8, 33.2); crack2.rotation.z = -0.7; g.add(crack2);
    const statue = makeDinoModel(0x8a5a34, 0xb98a5c, true);
    statue.scale.set(2.0, 2.0, 2.0); statue.position.set(-4, 0.5, 30); statue.rotation.y = Math.PI; g.add(statue);
    const sign = makeSign('自贡恐龙博物馆', '大山铺恐龙化石群 · ZIGONG DINOSAUR MUSEUM', 48, 12, 'rgba(18,32,52,.92)', '#ffbc34');
    sign.position.set(-6, 32, 0); g.add(sign);
    addLandmarkBase(lm, g);
  }

  // ---------------------------------------------------------------------
  //  方特恐龙王国：流线塔群 + 双长颈龙 + 入口长廊
  // ---------------------------------------------------------------------
  function buildLandmarkFangte(lm) {
    const g = new THREE.Group();
    const white = lambert(0xf1f2ef), teal = lambert(0x2fb7b0, 0x0e5e5a, 0.4), blue = lambert(0x3f6fd8, 0x16357a, 0.4);
    const purple = lambert(0x8a5fd0, 0x3e2670, 0.4), yellow = lambert(0xf2c23c, 0x8a650e, 0.4), grey = lambert(0xb9bdbf);
    const dinoM = lambert(0xa8763d), dinoB = lambert(0xd6b078);
    // 广场
    g.add(box(132, 0.8, 70, lambert(0xd6cfc3), 0, 0.4, 6));
    // 叠环塔：白色底盘 + 蓝/紫/黄环带 + 穹顶 + 尖顶
    const ringTower = (x, z, r, levels, capCol, spire) => {
      let y = 0.8;
      g.add(cyl(r * 1.15, r * 1.25, 3.2, 18, grey, x, y + 1.6, z)); y += 3.2;
      for (let i = 0; i < levels; i++) {
        const rr = r * (1.0 - i * 0.07);
        const hBody = 3.0;
        g.add(cyl(rr * 0.94, rr * 0.94, hBody, 18, white, x, y + hBody / 2, z)); y += hBody;
        const bandMat = i % 3 === 0 ? teal : (i % 3 === 1 ? blue : purple);
        g.add(cyl(rr * 1.22, rr * 1.25, 0.85, 18, i === levels - 1 ? yellow : bandMat, x, y + 0.42, z)); y += 0.9;
      }
      const cap = new THREE.Mesh(new THREE.SphereGeometry(r * 0.86, 16, 10, 0, TAU, 0, Math.PI / 2), capCol || purple);
      cap.position.set(x, y, z); g.add(cap);
      if (spire) { g.add(cyl(0.12, 0.3, spire, 6, grey, x, y + r * 0.86 + spire / 2, z)); }
      return y;
    };
    ringTower(-30, 2, 8.2, 4, purple, 6);
    ringTower(30, 2, 8.2, 4, blue, 6);
    ringTower(-14, 6, 5.6, 3, teal, 4);
    ringTower(14, 6, 5.6, 3, purple, 4);
    ringTower(-46, -8, 6.4, 3, blue, 5);
    ringTower(46, -8, 6.4, 3, teal, 5);
    // 中央门楼与红色标志牌
    g.add(box(24, 12.5, 9, white, 0, 0.8 + 6.25, 6));
    g.add(box(26, 1.2, 10, teal, 0, 0.8 + 12.9, 6));
    g.add(box(12, 8.5, 1.0, blue, 0, 0.8 + 5.0, 11));
    g.add(box(12, 8.5, 1.0, blue, 0, 0.8 + 5.0, 1));
    const portal = signPlane('方特恐龙王国', 'FANGTE DINO KINGDOM', 20, 4.4, '#e23b2a', '#ffffff');
    portal.position.set(0, 0.8 + 15.2, 9.2); g.add(portal);
    // 前方白色柱廊雨棚
    g.add(box(64, 1.0, 11, white, 0, 0.8 + 8.2, 20));
    g.add(box(64.4, 0.5, 1.4, teal, 0, 0.8 + 8.9, 25.4));
    for (let i = 0; i < 9; i++) {
      const cx = -32 + i * 8;
      g.add(cyl(0.55, 0.7, 8.2, 10, white, cx, 0.8 + 4.1, 25.0));
    }
    // 两只长颈龙（腕龙）分立门楼两侧
    const longNeck = (x, z, rotY, rotZ) => {
      const d = new THREE.Group();
      const body = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 12), dinoM); body.scale.set(4.6, 4.0, 7.4); body.position.set(0, 10, 0); d.add(body);
      const belly = new THREE.Mesh(new THREE.SphereGeometry(1, 14, 10), dinoB); belly.scale.set(3.6, 2.8, 5.6); belly.position.set(0, 8.6, 0.4); d.add(belly);
      for (const [lx, lz] of [[-2.8, 4.0], [2.8, 4.0], [-2.8, -4.0], [2.8, -4.0]]) d.add(cyl(1.7, 2.2, 9.5, 10, dinoM, lx, 4.75, lz));
      for (let i = 0; i < 5; i++) { const seg = cyl(1.7 - i * 0.28, 2.0 - i * 0.28, 5.2, 9, dinoM, 0, 9.6 - i * 0.55, -8 - i * 4.4); seg.rotation.x = -0.2 - i * 0.09; d.add(seg); }
      // 颈：沿曲线逐节变细
      let px = 0, py = 13.5, pz = 5.2;
      for (let i = 0; i < 9; i++) {
        const t = (i + 1) / 9;
        const nx = 0, ny = 13.5 + t * 27 + Math.sin(t * 2.2) * 2.5, nz = 5.2 + t * 9.5 - Math.sin(t * 2.6) * 3.0;
        const r1 = 2.5 - i * 0.17, r2 = 2.5 - (i + 1) * 0.17;
        cylBetween(d, px, py, pz, nx, ny, nz, r1, r2, dinoM, 10);
        px = nx; py = ny; pz = nz;
      }
      const head = new THREE.Mesh(new THREE.SphereGeometry(1, 12, 10), dinoM); head.scale.set(1.5, 1.4, 3.0); head.position.set(px, py + 0.4, pz + 1.6); d.add(head);
      d.position.set(x, 0.8, z); d.rotation.y = rotY; d.rotation.z = rotZ;
      g.add(d);
    };
    longNeck(-42, 22, 0.42, 0.34);
    longNeck(42, 22, -0.42, -0.34);
    const statue = makeDinoModel(0xff8a3c, 0xffd166, true);
    statue.scale.set(2.0, 2.0, 2.0); statue.position.set(0, 0.8, 38); statue.rotation.y = Math.PI; g.add(statue);
    const sign = makeSign('方特恐龙王国', '自贡方特 · 恐龙主题乐园', 44, 11, 'rgba(36,20,60,.92)', '#ffd166');
    sign.position.set(0, 44, 4); g.add(sign);
    addLandmarkBase(lm, g);
  }

  // ---------------------------------------------------------------------
  //  中华彩灯大世界：鎏金三重檐门楼 + 走马大灯鼓 + 万灯环绕
  // ---------------------------------------------------------------------
  function buildLandmarkLanternWorld(lm) {
    const g = new THREE.Group();
    const red = lambert(0xc0271c, 0x9a1c12, 0.9), gold = lambert(0xe0a92e, 0xb47a14, 1.25), goldT = lambert(0xd9a02a, 0x8a5c0c, 0.55);
    const dark = lambert(0x2c1712), cream = lambert(0xf1e3c2);
    g.add(box(122, 1.2, 46, lambert(0x5a2a22), 0, 0.6, 2));
    g.add(box(30, 1.6, 8, goldT, 0, 1.4, 25));
    // 中央主门楼
    g.add(box(30, 17, 13, red, 0, 1.2 + 8.5, 0));
    g.add(box(11, 12, 13.4, dark, 0, 1.2 + 6, 0));
    for (const s of [-1, 1]) g.add(box(5.5, 12, 13.4, gold, s * 9.5, 1.2 + 6, 0));
    // 鎏金多重檐
    const t1 = makeChineseRoof(36, 18, 5.0, goldT, gold, { corner: 1.2 }); t1.position.set(0, 1.2 + 17.4, 0); g.add(t1);
    g.add(box(22, 8.6, 10, red, 0, 1.2 + 24.6, 0));
    for (const s of [-1, 1]) g.add(box(2.2, 8.6, 10.2, gold, s * 7.5, 1.2 + 24.6, 0));
    const t2 = makeChineseRoof(27, 14, 4.8, goldT, gold, { corner: 1.2 }); t2.position.set(0, 1.2 + 28.6, 0); g.add(t2);
    g.add(box(12, 6.4, 7.5, red, 0, 1.2 + 35.0, 0));
    for (const s of [-1, 1]) g.add(box(1.6, 6.4, 7.6, gold, s * 4.4, 1.2 + 35.0, 0));
    const t3 = makeChineseRoof(16, 10, 4.6, goldT, gold, { corner: 1.15 }); t3.position.set(0, 1.2 + 38.0, 0); g.add(t3);
    g.add(cyl(0.3, 0.9, 4.0, 8, gold, 0, 1.2 + 47.6, 0));
    const orb = new THREE.Mesh(new THREE.SphereGeometry(1.3, 14, 12), lambert(0xffe27a, 0xffc23a, 1.6)); orb.position.set(0, 1.2 + 50.2, 0); g.add(orb);
    // 鎏光门匾
    const plaque = signPlane('中国·自贡 中华彩灯大世界', 'CHINESE LANTERN WORLD', 26, 5.6, 'rgba(120,18,12,.95)', '#ffd76a');
    plaque.position.set(0, 1.2 + 14.2, 8.2); g.add(plaque);
    // 两侧递降楼阁
    for (const s of [-1, 1]) {
      const levels = [[27, 17.5, 10, 4.6], [42, 13.5, 8.5, 4.0], [54.5, 10.5, 7, 3.4]];
      for (const [dx, bh, bw, bd] of levels) {
        g.add(box(bw, bh, bd, red, s * dx, 1.2 + bh / 2, 0));
        for (const k of [-1, 1]) g.add(box(1.5, bh, bd + 0.2, gold, s * dx + k * bw * 0.36, 1.2 + bh / 2, 0));
        const rf = makeChineseRoof(bw + 4.5, bd + 4.0, 3.6, goldT, gold, { corner: 1.0 });
        rf.position.set(s * dx, 1.2 + bh, 0); g.add(rf);
      }
    }
    // 门前“走马大灯”：两座巨型红灯笼鼓
    for (const s of [-1, 1]) {
      const lx = s * 15, lz = 17;
      g.add(cyl(0.9, 1.1, 4.5, 10, gold, lx, 1.2 + 2.25, lz));
      g.add(cyl(4.6, 4.6, 8.2, 20, lambert(0xe23424, 0xd42216, 1.5), lx, 1.2 + 8.6, lz));
      for (const yy of [4.5, 8.6, 12.7]) g.add(cyl(4.75, 4.75, 0.5, 20, gold, lx, 1.2 + yy - 0.0, lz));
      g.add(cyl(2.4, 4.1, 1.4, 18, gold, lx, 1.2 + 13.5, lz));
      g.add(cyl(2.4, 4.1, 1.4, 18, gold, lx, 1.2 + 3.7, lz));
      const tassel = cyl(0.25, 0.25, 2.2, 6, red, lx, 1.2 + 2.0 - 1.6, lz);
      g.add(tassel);
    }
    // 万灯环绕：彩色发光灯球
    const cols = [0xff6b5a, 0xffd166, 0x6bf0c8, 0x7aa8ff, 0xff86c8, 0xffffff];
    for (let i = 0; i < 22; i++) {
      const a = (i / 22) * TAU + 0.15, rr = 52 + (i % 3) * 5;
      const px = Math.cos(a) * rr, pz = Math.sin(a) * rr * 0.55 + 2;
      const c = cols[i % cols.length];
      const hgt = 6 + (i % 4) * 2.6;
      g.add(cyl(0.18, 0.24, hgt, 6, gold, px, 1.2 + hgt / 2, pz));
      const lan = new THREE.Mesh(new THREE.SphereGeometry(2.0 + (i % 3) * 0.4, 12, 10), lambert(c, c, 1.5));
      lan.scale.y = 0.85; lan.position.set(px, 1.2 + hgt + 1.6, pz); g.add(lan);
    }
    const sign = makeSign('中华彩灯大世界', '天下第一灯 · 自贡国际恐龙灯会', 46, 11.5, 'rgba(70,12,18,.92)', '#ffbc34');
    sign.position.set(0, 61, 0); g.add(sign);
    addLandmarkBase(lm, g);
  }

  // ---------------------------------------------------------------------
  //  南湖体育中心：椭圆体育场 + 红跑道绿茵场 + 白色膜结构屋盖
  // ---------------------------------------------------------------------
  function buildLandmarkNanhu(lm) {
    const g = new THREE.Group();
    // ---- 场地贴图（中央球场 + 塑胶跑道）----
    const c = makeCanvas(512, 512), x = c.getContext('2d');
    x.fillStyle = '#b33a2c'; x.fillRect(0, 0, 512, 512);
    x.strokeStyle = 'rgba(255,255,255,.55)'; x.lineWidth = 2;
    for (let r = 150; r <= 244; r += 16) { x.beginPath(); x.ellipse(256, 256, r * 1.32, r, 0, 0, Math.PI * 2); x.stroke(); }
    // 内场草坪（椭圆）
    x.save(); x.beginPath(); x.ellipse(256, 256, 190, 144, 0, 0, Math.PI * 2); x.clip();
    for (let i = 0; i < 12; i++) { x.fillStyle = i % 2 ? '#4f9c4c' : '#58a854'; x.fillRect(i * 44, 60, 44, 400); }
    x.strokeStyle = '#f2f4ee'; x.lineWidth = 3; x.strokeRect(110, 168, 292, 176);
    x.beginPath(); x.moveTo(256, 168); x.lineTo(256, 344); x.stroke();
    x.beginPath(); x.ellipse(256, 256, 36, 36, 0, 0, Math.PI * 2); x.stroke();
    x.strokeRect(110, 206, 38, 100); x.strokeRect(364, 206, 38, 100);
    x.restore();
    const fieldTex = new THREE.CanvasTexture(c);
    const field = new THREE.Mesh(new THREE.CircleGeometry(46, 48), new THREE.MeshLambertMaterial({ map: fieldTex }));
    field.rotation.x = -Math.PI / 2; field.scale.set(1.32, 1.0, 1.0); field.position.y = 0.55; field.receiveShadow = true; g.add(field);
    // ---- 外立面与看台（椭圆筒）----
    const outer = new THREE.Mesh(new THREE.CylinderGeometry(50, 53, 13, 44, 1, true), doubleLambert(0xd2cdc2));
    outer.scale.set(1.32, 1, 1.0); outer.position.y = 6.5; g.add(outer);
    const stand = new THREE.Mesh(new THREE.CylinderGeometry(41, 47.5, 9.5, 44, 1, true), doubleLambert(0xb03a2f));
    stand.scale.set(1.32, 1, 1.0); stand.position.y = 10.2; g.add(stand);
    const seatRing = new THREE.Mesh(new THREE.TorusGeometry(46.2, 1.0, 8, 52), lambert(0xe9e6de));
    seatRing.rotation.x = Math.PI / 2; seatRing.scale.set(1.32, 1.0, 1); seatRing.position.y = 15.2; g.add(seatRing);
    // 红色座椅区块点缀
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * TAU;
      if (Math.abs(Math.cos(a)) < 0.42) continue; // 东西两侧留给白色屋盖下的看台
      const bx = Math.cos(a) * 44.6 * 1.32, bz = Math.sin(a) * 44.6;
      const seat = box(6.5, 0.5, 2.6, lambert(0xd14a38), bx, 15.9, bz);
      seat.rotation.y = -a + Math.PI / 2; g.add(seat);
    }
    // ---- 两片白色膜结构屋盖（东西看台上空）----
    const canopyMat = doubleLambert(0xf3f2ee);
    for (const s of [-1, 1]) {
      const can = new THREE.Mesh(archShellGeo(26, 9.5, 62, 0.9, false), canopyMat);
      can.position.set(s * 54, 15.4, 0);
      g.add(can);
      // 屋盖下的桁架立柱
      for (let i = -2; i <= 2; i++) {
        g.add(cyl(0.4, 0.45, 11, 8, lambert(0xc7cbcd), s * 60, 7.5, i * 13));
      }
    }
    // ---- 广场与四角灯塔 ----
    const plaza = new THREE.Mesh(new THREE.CircleGeometry(72, 48), new THREE.MeshLambertMaterial({ color: 0x9c978a }));
    plaza.rotation.x = -Math.PI / 2; plaza.scale.set(1.24, 1, 0.9); plaza.position.y = 0.25; plaza.receiveShadow = true; g.add(plaza);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      const mx = sx * 58, mz = sz * 37;
      g.add(cyl(0.5, 0.9, 34, 8, lambert(0xb9bec2), mx, 17, mz));
      g.add(box(5.2, 1.6, 2.6, lambert(0xf6f4ea, 0xfff2c2, 0.8), mx, 35, mz));
    }
    const sign = makeSign('南湖体育中心', '自贡 · 川南主场 24963 座', 36, 9, 'rgba(16,30,48,.92)', '#7fd4ff');
    sign.position.set(0, 42, 0); g.add(sign);
    addLandmarkBase(lm, g);
  }

  // ---------------------------------------------------------------------
  //  老盐场1957：红砖厂房 + 黄色管廊 + 大烟囱 + 锥顶圆仓 + 钢架
  // ---------------------------------------------------------------------
  function buildLandmarkLaoyan(lm) {
    const g = new THREE.Group();
    const ochre = lambert(0xc2923c), ochreD = lambert(0xa1772c), brick = lambert(0x984a36), brickD = lambert(0x7c4030);
    const tile = lambert(0x4b4f52), concrete = lambert(0x8e8a80), steel = lambert(0x555b60), pipeY = lambert(0xdab04e, 0x6e5014, 0.35);
    const red = lambert(0xb93a2a), dark = lambert(0x2b2f33);
    g.add(box(116, 0.7, 60, lambert(0x7f7b72), 0, 0.35, 4));
    // ----- 主制盐车间（土黄水泥外墙，锯齿厂房 + 外廊红柱）-----
    g.add(box(50, 15, 22, ochre, -12, 0.7 + 7.5, -8));
    g.add(box(50.4, 1.2, 22.4, ochreD, -12, 0.7 + 15.2, -8));
    // 锯齿形屋顶（4 组单坡）
    for (let i = 0; i < 4; i++) {
      const zx = -12 - 18 + i * 12;
      const slope = box(9.6, 0.4, 23, tile, zx, 0, 0);
      slope.position.set(zx, 0.7 + 17.2, -8); slope.rotation.z = 0.42; g.add(slope);
      g.add(box(9.0, 2.4, 22.6, ochreD, zx + 4.2, 0.7 + 16.6, -8));
    }
    // 外墙窗带（三排深色长窗）
    for (let r = 0; r < 3; r++) {
      for (let i = 0; i < 5; i++) {
        g.add(box(6.4, 1.5, 0.4, lambert(0x2f3b42, 0x4a6a7a, 0.35), -32 + i * 10, 0.7 + 4.2 + r * 3.9, 3.2));
      }
    }
    // 前廊红柱与雨棚
    g.add(box(48, 0.5, 6.5, ochreD, -12, 0.7 + 6.6, 6.6));
    for (let i = 0; i < 9; i++) g.add(cyl(0.34, 0.38, 6.6, 8, red, -34 + i * 5.5, 0.7 + 3.3, 9.2));
    // 黄色大管道：水平 + 弯头 + 竖向
    const pipeH = cyl(1.55, 1.55, 22, 14, pipeY, 14, 0.7 + 12.6, 6); pipeH.rotation.z = Math.PI / 2; g.add(pipeH);
    g.add(cyl(1.55, 1.55, 12.6, 14, pipeY, 25, 0.7 + 6.3, 6));
    const elbow = new THREE.Mesh(new THREE.SphereGeometry(1.55, 12, 10), pipeY); elbow.position.set(14, 0.7 + 12.6, 6); g.add(elbow);
    const elbow2 = new THREE.Mesh(new THREE.SphereGeometry(1.6, 12, 10), pipeY); elbow2.position.set(25, 0.7 + 12.6, 6); g.add(elbow2);
    const pipeH2 = cyl(1.2, 1.2, 16, 12, pipeY, -2, 0.7 + 9.6, 4.4); pipeH2.rotation.z = Math.PI / 2; g.add(pipeH2);
    // 右侧黄色附楼与横向管道
    g.add(box(18, 19, 18, ochre, 22, 0.7 + 9.5, -6));
    g.add(box(18.4, 1.0, 18.4, ochreD, 22, 0.7 + 19.2, -6));
    for (let r = 0; r < 4; r++) g.add(box(1.8, 2.2, 0.4, dark, 26, 0.7 + 4.5 + r * 4.2, 3.2));
    const pipeV = cyl(1.3, 1.3, 17, 12, pipeY, 30.5, 0.7 + 12.5, 5); g.add(pipeV);
    const pipeTop = cyl(1.3, 1.3, 9, 12, pipeY, 26.5, 0.7 + 20.5, 5); pipeTop.rotation.z = Math.PI / 2; g.add(pipeTop);
    // ----- 大烟囱 -----
    g.add(cyl(1.6, 2.9, 50, 16, brick, 44, 0.7 + 25, -14));
    for (const yy of [14, 26, 38]) g.add(cyl(2.9 - yy * 0.026 + 0.15, 2.9 - yy * 0.026 + 0.15, 0.9, 16, brickD, 44, 0.7 + yy, -14));
    g.add(cyl(1.9, 1.9, 1.4, 16, dark, 44, 0.7 + 50.4, -14));
    // ----- 四座锥顶圆仓（砖砌筒仓，排在前院左侧）-----
    for (let i = 0; i < 4; i++) {
      const kx = -46 + i * 7.8, kz = 20 - (i % 2) * 3.2, kh = 10 + (i % 2) * 1.6;
      g.add(cyl(2.9, 3.1, kh, 14, i % 2 ? brick : brickD, kx, 0.7 + kh / 2, kz));
      g.add(cyl(3.0, 3.0, 0.5, 14, dark, kx, 0.7 + kh + 0.2, kz));
      const cone = new THREE.Mesh(new THREE.ConeGeometry(3.4, 4.6, 14), lambert(0x5e3a2b)); cone.position.set(kx, 0.7 + kh + 2.8, kz); g.add(cone);
      g.add(cyl(0.22, 0.3, 1.4, 6, dark, kx, 0.7 + kh + 5.6, kz));
    }
    // ----- 钢结构塔架（换热塔）-----
    const tx = 34, tz = 14, tH = 24;
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) beamBetween(g, tx + sx * 3.2, 0.7, tz + sz * 3.2, tx + sx * 1.6, 0.7 + tH, tz + sz * 1.6, 0.42, steel);
    for (let lv = 1; lv <= 4; lv++) {
      const y = 0.7 + (lv / 4.5) * tH, r = 3.2 - (lv / 4.5) * 1.6;
      const pts = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => [tx + a * r, y, tz + b * r]);
      for (let i = 0; i < 4; i++) beamBetween(g, pts[i][0], pts[i][1], pts[i][2], pts[(i + 1) % 4][0], pts[(i + 1) % 4][1], pts[(i + 1) % 4][2], 0.26, steel);
    }
    g.add(box(6, 0.5, 6, steel, tx, 0.7 + tH + 0.25, tz));
    const sign = makeSign('老盐场1957', '大安盐厂 · 国家工业遗产', 34, 8.6, 'rgba(38,24,14,.92)', '#ffcf6a');
    sign.position.set(-10, 42, 2); g.add(sign);
    addLandmarkBase(lm, g);
  }
  return { buildLandmarkCaideng, buildLandmarkSalt, buildLandmarkShenhai, buildLandmarkDinoMuseum, buildLandmarkFangte, buildLandmarkLanternWorld, buildLandmarkNanhu, buildLandmarkLaoyan };
}
