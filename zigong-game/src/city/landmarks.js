// V4.0 A1 模块拆分 · city/landmarks：15 处地标程序化建模（主城 9 + 贡井/艾叶/自流井 6）
// 原 game.js 的 buildLandmarkCaideng … buildLandmarkAiye 及其内部构件函数（gongjingHouse / diaojiaolou /
// gongjingBoat / buildNanhuaGong / buildChenjiaci / buildDagongjing / buildShunyanjing / buildQianfusi）逐字迁出。
export function createLandmarks({
  THREE, DATA, LM, TAU, lerp, terrSample, window, setFerrisWheel,
  makeSign, makeCanvas, makeChineseRoof, signPlane, beamBetween, archShellGeo, doubleLambert,
  basicGlow, lambert, box, cyl, cylBetween, lmTexMat, PLANK_M, LATTICE_M, WOODWALL_M, STONE_TEX_M,
  nearestRiverAt, riverBankSegs, addLandmarkBase, makeDinoModel,
}) {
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

  // ---------------------------------------------------------------------
  //  自流井区政府：柱廊式办公楼 + 广场
  // ---------------------------------------------------------------------
  function buildLandmarkGov(lm) {
    const g = new THREE.Group();
    const wallC = lambert(0xd9d3c6), white = lambert(0xefece4), glass = lambert(0x35566e, 0x1d3f58, 0.45);
    const redC = lambert(0xb8302a, 0x8a1c16, 0.5), stone = lambert(0xbdb8ab);
    // 广场与台阶
    g.add(box(88, 0.5, 58, stone, 0, 0.25, 4));
    g.add(box(38, 0.6, 6, lambert(0xcfcabf), 0, 0.55, 21));
    g.add(box(36, 0.6, 4, lambert(0xd9d4c9), 0, 1.05, 19));
    // 主楼
    g.add(box(52, 26, 18, wallC, 0, 0.5 + 13, 0));
    g.add(box(53.5, 1.5, 19.5, lambert(0xc4beae), 0, 0.5 + 26.8, 0));
    // 立面窗带（每层两条深色带）
    for (let r = 0; r < 6; r++) {
      g.add(box(44, 1.9, 0.5, glass, 0, 0.5 + 5.4 + r * 3.6, 9.1));
    }
    // 竖向壁柱
    for (let i = 0; i <= 8; i++) g.add(box(1.3, 25, 1.2, white, -22 + i * 5.5, 0.5 + 13, 9.4));
    // 门廊：四根白柱 + 雨棚 + 红色横幅
    g.add(box(22, 4.2, 5.6, white, 0, 0.5 + 8.4, 11.5));
    for (const xx of [-8.5, -3, 3, 8.5]) g.add(cyl(0.7, 0.75, 8.6, 12, white, xx, 0.5 + 4.3, 13.6));
    g.add(box(18, 1.5, 0.35, redC, 0, 0.5 + 6.6, 14.2));
    const banner = signPlane('依法行政 · 服务人民', null, 17, 1.6, '#b8302a', '#ffe08a');
    banner.position.set(0, 0.5 + 6.6, 14.45); g.add(banner);
    const plaque = signPlane('自流井区人民政府', null, 19, 2.6, 'rgba(250,248,240,.96)', '#b8302a');
    plaque.position.set(0, 0.5 + 23.6, 9.5); g.add(plaque);
    // 顶部小塔楼与桅杆
    g.add(box(14, 3.6, 8, white, 0, 0.5 + 29, 0));
    g.add(cyl(0.15, 0.22, 8, 6, lambert(0xc9cdd0), 0, 0.5 + 34.6, 0));
    // 两翼
    for (const s of [-1, 1]) {
      g.add(box(16, 19, 15, wallC, s * 36, 0.5 + 9.5, -2));
      g.add(box(16.8, 1.2, 15.8, lambert(0xc4beae), s * 36, 0.5 + 19.4, -2));
      for (let r = 0; r < 5; r++) g.add(box(12, 1.6, 0.4, glass, s * 36, 0.5 + 4.4 + r * 3.2, 5.6));
    }
    // 院前升旗台
    g.add(box(4, 1.2, 4, stone, 0, 0.5 + 0.6, 28));
    g.add(cyl(0.14, 0.2, 16, 8, lambert(0xd7dadc), 0, 0.5 + 8.6, 28));
    const sign = makeSign('自流井区', '自贡市 · 老城核心', 22, 6, 'rgba(18,30,44,.92)', '#ffbc34');
    sign.position.set(0, 48, 6); g.add(sign);
    addLandmarkBase(lm, g);
  }

  // ---------------------------------------------------------------------
  //  V3.6 自流井区精修 A：王爷庙 —— 釜溪河石矶上的重檐楼阁（川盐运道「镇江王爷庙」）
  //  局部坐标：正面朝 -x（面向釜溪河，河中心线约在 local x=-34），原点在台前街面地面
  // ---------------------------------------------------------------------
  function buildLandmarkWangyemiao(lm) {
    const g = new THREE.Group();
    const stoneTex = lmTexMat('stone', 4, 2), stoneTop = lmTexMat('stone', 6, 2);
    const stoneD = lambert(0x8f897c), stoneL = lambert(0xb9b2a2);
    const red = lambert(0xa8362a), redD = lambert(0x7c2a20), woodD = lambert(0x3a2a1c), wood = lambert(0x5a3e2a);
    const white = lambert(0xe4ddcd), tileM = lmTexMat('roof', 3, 2), trim = lambert(0x4f4a40);
    const gold = lambert(0xd8a840, 0x7a5310, 0.5), dark = lambert(0x1c1a18);
    const lattice = lmTexMat('lattice', 1, 1), woodrail = lmTexMat('woodrail', 2, 1), woodwall = lmTexMat('woodwall', 2, 1);
    // ---- 石砌高台（条石台基，临水侧直立入河，东侧石阶下到街面）----
    const TX = -24;
    g.add(box(18, 8.2, 26, stoneTex, TX, 2.9, 0));          // y -1.2 .. 7.0
    g.add(box(18.8, 0.45, 26.8, stoneTop, TX, 7.05, 0));   // 台顶压面石
    const TOP = 7.25;
    for (const zz of [-8, -2.5, 3, 8.5]) g.add(box(0.4, 0.9, 1.5, dark, TX - 9.05, 1.3, zz));   // 临水方洞
    // 台顶临水石栏（望柱 + 栏板）
    for (let i = 0; i <= 6; i++) g.add(box(0.42, 1.15, 0.42, stoneL, TX - 8.7, TOP + 0.57, -12.5 + i * 4.17));
    g.add(box(0.28, 0.62, 25.2, stoneL, TX - 8.7, TOP + 0.4, 0));
    // 东侧下行石阶（台顶 → 街面）
    for (let k = 0; k < 7; k++) g.add(box(1.45, 0.4, 9, stoneD, TX + 9.6 + k * 1.35, TOP - 0.55 - k * 0.98, 0));
    // ---- 一层殿身：白墙 + 红柱 + 铺板大门 + 木格窗 ----
    const bx = -24.5;
    g.add(box(10, 4.8, 17, white, bx, TOP + 2.4, 0));
    for (const zz of [-8.2, -4.9, -1.65, 1.65, 4.9, 8.2]) g.add(cyl(0.36, 0.42, 4.8, 10, red, -29.6, TOP + 2.4, zz));
    g.add(box(0.5, 0.7, 17.6, redD, -29.6, TOP + 4.55, 0));         // 红色额枋
    g.add(box(0.3, 0.26, 17.6, gold, -29.86, TOP + 4.62, 0));       // 金色饰带
    g.add(box(0.36, 3.5, 3.0, dark, -29.42, TOP + 1.75, 0));       // 大门洞
    g.add(box(0.5, 0.5, 3.6, woodD, -29.5, TOP + 3.62, 0));         // 门楣
    for (const zz of [-6.5, -3.3, 3.3, 6.5]) g.add(box(0.22, 2.3, 2.5, lattice, -29.47, TOP + 2.7, zz));
    // 匾额「王爷庙」
    const plaque = signPlane('王爷庙', null, 5.6, 1.6, '#1a140e', '#f2c85a');
    plaque.rotation.y = -Math.PI / 2; plaque.position.set(-29.98, TOP + 4.52, 0); g.add(plaque);
    // ---- 腰檐（楼层托檐，绕楼一周）----
    const skirt = makeChineseRoof(20.6, 14.4, 2.3, tileM, trim, { corner: 1.05, ridge: 0.001 });
    skirt.position.set(bx, TOP + 4.8, 0); skirt.rotation.y = Math.PI / 2; g.add(skirt);
    // ---- 二层楼阁：木构楼身 + 临河挑廊（挑 2.8 m）+ 木栏杆 + 木格窗 ----
    const y2 = TOP + 5.1;
    g.add(box(9.6, 4.0, 16.2, woodwall, bx, y2 + 2.0, 0));
    g.add(box(2.8, 0.32, 17.4, woodD, -30.7, y2 + 0.16, 0));        // 挑廊楼板
    for (const zz of [-7.5, -5, -2.5, 0, 2.5, 5, 7.5]) beamBetween(g, -29.4, y2 - 1.25, zz, -31.9, y2 - 0.05, zz, 0.22, woodD);   // 木斜撑
    g.add(box(0.16, 1.05, 17.4, woodrail, -31.95, y2 + 0.72, 0));   // 木栏杆
    for (const zz of [-8.5, -4.25, 0, 4.25, 8.5]) g.add(cyl(0.16, 0.18, 3.6, 8, redD, -31.9, y2 + 0.3 + 1.8, zz));   // 廊柱
    for (const zz of [-6.4, -3.2, 0, 3.2, 6.4]) g.add(box(0.2, 1.9, 2.3, lattice, -29.42, y2 + 2.2, zz));   // 木格窗
    // ---- 主屋顶（歇山翘角，瓦垄纹理）----
    const roof = makeChineseRoof(18.6, 13.2, 3.4, tileM, trim, { corner: 1.35 });
    roof.position.set(bx, y2 + 4.0, 0); roof.rotation.y = Math.PI / 2; g.add(roof);
    // 檐下红灯笼
    for (const zz of [-7.6, -2.6, 2.6, 7.6]) {
      const lan = new THREE.Mesh(new THREE.SphereGeometry(0.58, 10, 8), lambert(0xe23a2a, 0xd42a1c, 1.4));
      lan.scale.y = 0.85; lan.position.set(-30.8, y2 - 0.55, zz); g.add(lan);
      g.add(cyl(0.05, 0.05, 0.6, 5, gold, -30.8, y2 - 0.05, zz));
    }
    // ---- 黄桷树（大冠幅，台顶 + 岸边）----
    const treeAt = (x, y, z, s) => {
      g.add(cyl(0.32 * s, 0.55 * s, 4.4 * s, 7, lambert(0x5b4936), x, y + 2.2 * s, z));
      const leafA = lambert(0x3d6a38), leafB = lambert(0x4a7a42);
      [[0, 6.4, 0, 3.4, leafA], [1.9, 5.6, 0.8, 2.5, leafB], [-1.8, 5.7, -0.7, 2.4, leafB], [0.3, 5.4, -1.9, 2.2, leafA], [-0.4, 5.8, 1.9, 2.3, leafB]].forEach(([dx, dy, dz, r, m]) => {
        const sp = new THREE.Mesh(new THREE.SphereGeometry(r * s, 9, 7), m); sp.position.set(x + dx * s, y + dy * s, z + dz * s); g.add(sp);
      });
    };
    treeAt(TX - 5, TOP, -11.2, 0.95); treeAt(TX + 5.5, TOP, 11.4, 1.0); treeAt(TX + 4.5, TOP, -11.6, 0.85);
    treeAt(TX + 14.5, 0, -12.5, 1.15); treeAt(TX + 15.0, 0, 12.0, 1.1); treeAt(TX + 13.0, 0, 11.8, 0.9);
    const sign = makeSign('王爷庙', '釜溪河 · 盐运古道镇江王爷庙', 32, 8, 'rgba(22,14,10,.94)', '#ffcf6a');
    sign.position.set(bx - 2, 27, 0); g.add(sign);
    addLandmarkBase(lm, g);
  }

  // ---------------------------------------------------------------------
  //  V3.6 自流井区精修 B：中国彩灯博物馆 —— 彩灯公园南山的「宫灯造型」建筑群
  //  米黄色阶梯式方体块 + 红褐色挑檐框 + 圆形花窗 / 圆盘 + 大台阶。局部坐标：正面朝 -z
  // ---------------------------------------------------------------------
  function buildLandmarkCldMuseum(lm) {
    const g = new THREE.Group();
    const cream = lambert(0xe6dcc2), creamD = lambert(0xd8cdb2), maroon = lambert(0x7a3026), maroonD = lambert(0x5a221c);
    const darkGlass = lambert(0x243a4a, 0x3a6a88, 0.3), stoneL = lambert(0xc9c3b4), stone = lambert(0xb0aa9a);
    const discD = lambert(0x2f4a52), gold = lambert(0xd8a840, 0x7a5310, 0.5);
    // 圆盘花窗（深色圆盘 + 金环）：垂直贴墙，dz 为墙面 z 坐标，朝 -z
    const disc = (x, y, z, r) => {
      const ring = cyl(r * 1.18, r * 1.18, 0.16, 18, gold, x, y, z - 0.04); ring.rotation.x = Math.PI / 2; g.add(ring);
      const d = cyl(r, r, 0.24, 18, discD, x, y, z + 0.06); d.rotation.x = Math.PI / 2; g.add(d);
    };
    // 红褐色挑檐框（宫灯顶部方框）：挑檐板 + 上框 + 四角立柱
    const cap = (w, d, x, yTop, z, fh) => {
      g.add(box(w + 2.0, 0.55, d + 2.0, maroon, x, yTop + 0.27, z));
      g.add(box(w + 1.6, 0.3, d + 1.6, maroonD, x, yTop + fh, z));
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) g.add(box(0.34, fh, 0.34, maroon, x + sx * (w + 1.6) / 2, yTop + fh / 2, z + sz * (d + 1.6) / 2));
    };
    // ---- 前广场铺地（覆盖草地、托住台阶侧面） ----
    g.add(box(66, 0.2, 46, stoneL, 0, 0.0, -4));
    // ---- 台基与大台阶 ----
    g.add(box(48, 1.2, 30, stone, 0, 0.6, 0));
    for (let k = 0; k < 8; k++) g.add(box(22 - k * 0.7, 0.16, 1.15, stoneL, 0, 1.12 - k * 0.15, -15.4 - k * 1.15));
    for (const s of [-1, 1]) g.add(box(0.9, 0.9, 9.6, stone, s * 11.6, 0.75, -19.4));
    // ---- 下层基座体块：一排圆窗 + 入口 ----
    g.add(box(40, 5.4, 16, cream, 0, 1.2 + 2.7, 0));
    for (let i = -4; i <= 4; i++) disc(i * 4.0, 4.2, -8.18, 1.06);
    g.add(box(5.2, 3.6, 0.6, darkGlass, 0, 1.2 + 1.8, -8.22));
    g.add(box(5.8, 0.45, 0.8, maroon, 0, 1.2 + 3.8, -8.25));
    cap(40, 16, 0, 6.6, 0, 1.0);
    // ---- 中层退台体块：3 个圆盘 ----
    g.add(box(30, 4.8, 13, cream, 0, 6.6 + 2.4, 1.5));
    for (const xx of [-9, 0, 9]) disc(xx, 9.0, -5.12, 1.7);
    for (const xx of [-4.5, 4.5]) g.add(box(2.6, 1.5, 0.3, darkGlass, xx, 8.1, -5.08));
    cap(30, 13, 0, 11.4, 1.5, 1.0);
    // ---- 顶层中央体块 + 两侧阶梯翼楼 + 角楼 ----
    g.add(box(14, 4.4, 11, cream, 0, 11.4 + 2.2, 0.5));
    disc(0, 13.5, -5.12, 2.1);
    for (const xx of [-4.6, 4.6]) g.add(box(2.4, 1.8, 0.3, darkGlass, xx, 13.4, -5.08));
    cap(14, 11, 0, 15.8, 0.5, 1.1);
    for (const s of [-1, 1]) {
      g.add(box(9, 3.8, 11, cream, s * 19, 6.6 + 1.9, 0));
      disc(s * 19, 8.7, -5.62, 1.4);
      cap(9, 11, s * 19, 10.4, 0, 0.9);
      g.add(box(6, 3.4, 6, cream, s * 20.5, 10.4 + 1.7, -2.5));
      disc(s * 20.5, 12.2, -5.62, 1.05);
      cap(6, 6, s * 20.5, 13.8, -2.5, 0.9);
    }
    // 檐下红灯笼
    for (const xx of [-17, -8.5, 8.5, 17]) {
      const lan = new THREE.Mesh(new THREE.SphereGeometry(0.6, 10, 8), lambert(0xe23a2a, 0xd42a1c, 1.4));
      lan.scale.y = 0.85; lan.position.set(xx, 6.0, -8.6); g.add(lan);
    }
    const sign = makeSign('中国彩灯博物馆', '彩灯公园 · 宫灯造型建筑群', 38, 9.5, 'rgba(30,16,12,.94)', '#ffcf6a');
    sign.position.set(0, 27.5, 0); g.add(sign);
    addLandmarkBase(lm, g);
  }

  // ---------------------------------------------------------------------
  //  V3.6 自流井老街：沿解放路 / 中华路 两侧的川南穿斗二层铺面（只在沿街空档摆放，避开已有建筑 / 公园 / 水域 / 地标）
  //  复用 V3.4 gongjingHouse；局部坐标 = 世界坐标 - lm
  // ---------------------------------------------------------------------
  function buildLandmarkZiliujingOldStreet(lm) {
    const g = new THREE.Group();
    const wallM = lambert(0xe3dccb), timberM = lambert(0x4c3323), tileM = lambert(0x3a3f45), winM = lambert(0x2c1d12), lanternM = lambert(0xe23a2a, 0xd42a1c, 1.4);
    const bl = [];
    for (const b of DATA.buildings) { let sx = 0, sz = 0; const n = b.p.length / 2; for (let i = 0; i < b.p.length; i += 2) { sx += b.p[i]; sz += b.p[i + 1]; } bl.push([sx / n, sz / n]); }
    const inPoly = (x, z, flat) => { let inside = false; for (let i = 0, j = flat.length - 2; i < flat.length; j = i, i += 2) { const xi = flat[i], zi = flat[i + 1], xj = flat[j], zj = flat[j + 1]; if (((zi > z) !== (zj > z)) && (x < ((xj - xi) * (z - zi)) / (zj - zi) + xi)) inside = !inside; } return inside; };
    const blocked = (x, z) => {
      for (const b of bl) if (Math.hypot(b[0] - x, b[1] - z) < 6.2) return true;
      for (const l of LM) if (Math.hypot(x - l.x, z - l.z) < 56) return true;
      for (const p of DATA.parks) if (inPoly(x, z, p.p)) return true;
      for (const w of DATA.water) if (inPoly(x, z, w.p)) return true;
      return false;
    };
    const by = terrSample(lm.x, lm.z);
    let placed = 0;
    for (const r of DATA.roads) {
      if (!r.n || !/^(解放路|中华路)/.test(r.n) || r.b || r.tn || r.w < 6) continue;
      const p = r.p, hw = r.w / 2;
      for (let i = 0; i + 3 < p.length; i += 2) {
        const x1 = p[i], z1 = p[i + 1], x2 = p[i + 2], z2 = p[i + 3];
        const L = Math.hypot(x2 - x1, z2 - z1); if (L < 14) continue;
        const tx = (x2 - x1) / L, tz = (z2 - z1) / L, nx = -tz, nz = tx;
        const n = Math.floor(L / 10.7);
        for (let k = 0; k < n; k++) {
          const d = (k + 0.5) * (L / n);
          const px = x1 + tx * d, pz = z1 + tz * d;
          for (const side of [-1, 1]) {
            const off = hw + 1.6 + 3.8;
            const cx = px + nx * side * off, cz = pz + nz * side * off;
            if (blocked(cx, cz)) continue;
            const ry = Math.atan2(-nz * side, nx * side);     // 正面（局部 -x）朝向街道
            const y0 = Math.max(0, terrSample(cx, cz) - by);
            gongjingHouse(g, cx - lm.x, cz - lm.z, 1, wallM, timberM, tileM, winM, lanternM, ry, y0);
            bl.push([cx, cz]);
            placed++;
          }
        }
      }
    }
    window.__zgOldStreet = placed;
    const sign = makeSign('自流井老街', '解放路 · 川南穿斗铺面', 30, 7.5, 'rgba(24,16,10,.94)', '#ffcf6a');
    sign.position.set(0, 26, 0); g.add(sign);
    addLandmarkBase(lm, g);
  }

  // ---------------------------------------------------------------------
  //  V3.1 贡井区地标 A：贡井老街（河街历史文化街区）—— 石牌坊 + 川南民居 + 盐码头
  // ---------------------------------------------------------------------
  // 河岸查询与程序化老街材质（nearestRiverAt / riverBankSegs / lmTexMat / PLANK_M 等）已迁至 city/landmark-utils.js
  // 川南穿斗铺面民居（V3.4 对照老街/河街实景照片重做）：
  // 二层木构：前檐木柱 + 一层铺板门 + 二层木格窗 + 大挑檐（挑枋）+ 小青瓦双坡顶 + 屋脊 + 檐下红灯笼
  // face=±1 门窗朝 ±x；ry 整体旋转；y0 底座高度（广场上 0.6，平地上 0）
  function gongjingHouse(g, cx, cz, face, wallM, timberM, tileM, winM, lanternM, ry, y0) {
    if (y0 === undefined) y0 = 0.6;
    const W = 7.6, H = 7.0, D = 10.4;
    const h = new THREE.Group();
    const plankM = PLANK_M(), latticeM = LATTICE_M();
    const roofM = lmTexMat('roof', 2, 2);   // V3.5 瓦垄纹理坡顶
    // 墙体（米黄抹灰/竹编夹泥墙）+ 石砌墙脚
    h.add(box(W - 0.4, H, D - 0.1, wallM, 0, y0 + H / 2, 0));
    h.add(box(W + 0.1, 0.6, D + 0.1, STONE_TEX_M(), 0, y0 + 0.3, 0));
    // 前立面木构架：立柱 4 根 + 楼层枋 + 檐枋 + 后墙木柱
    const fxx = -face * (W / 2 + 0.02);
    for (const sz of [-D / 2 + 0.3, -1.8, 1.8, D / 2 - 0.3]) h.add(box(0.36, H, 0.36, timberM, fxx, y0 + H / 2, sz));
    for (const sz of [-D / 2 + 0.3, D / 2 - 0.3]) h.add(box(0.34, H, 0.34, timberM, -fxx, y0 + H / 2, sz));
    h.add(box(W + 0.3, 0.36, D + 0.2, timberM, 0, y0 + 3.25, 0));      // 楼层枋
    h.add(box(W + 0.3, 0.3, D + 0.2, timberM, 0, y0 + H - 0.14, 0));   // 檐枋
    // 一层铺板门（3 开间）+ 门楣
    for (const sz of [-3.4, 0, 3.4]) {
      h.add(box(0.16, 2.55, 2.7, plankM, fxx - face * 0.06, y0 + 0.6 + 1.28, sz));
      h.add(box(0.2, 0.22, 2.9, timberM, fxx - face * 0.06, y0 + 3.28, sz)); // 门楣
    }
    // 二层木格窗（3 樘）
    for (const sz of [-3.4, 0, 3.4]) {
      h.add(box(0.16, 1.7, 2.1, latticeM, fxx - face * 0.05, y0 + 4.75, sz));
      h.add(box(0.22, 0.16, 2.5, timberM, fxx - face * 0.05, y0 + 3.82, sz)); // 窗台
    }
    // 大挑檐双坡顶：前坡长（出挑到街上 1.5 m+），后坡短；屋脊小青瓦
    const rh = 1.75, runF = 5.4, runB = 4.4;
    const sF = -face;  // 前坡朝向街
    const lenF = Math.hypot(runF, rh), lenB = Math.hypot(runB, rh);
    const slF = box(lenF, 0.32, D + 1.5, roofM, sF * runF / 2, y0 + H + rh / 2, 0); slF.rotation.z = -sF * Math.atan2(rh, runF); h.add(slF);
    const slB = box(lenB, 0.32, D + 1.3, roofM, -sF * runB / 2, y0 + H + rh / 2, 0); slB.rotation.z = -(-sF) * Math.atan2(rh, runB); h.add(slB);
    h.add(box(0.62, 0.44, D + 1.56, lambert(0x3a3f43), 0, y0 + H + rh + 0.1, 0));   // 屋脊
    // 挑枋（檐下斜挑木）+ 檐口封檐板
    for (const sz of [-3.6, 0, 3.6]) {
      const br = box(1.9, 0.2, 0.2, timberM, fxx + sF * 0.85, y0 + H - 0.5, sz); h.add(br);
      const br2 = box(1.6, 0.18, 0.18, timberM, fxx + sF * 0.72, y0 + H - 1.0, sz + 0.9); br2.rotation.z = sF * 0.55; h.add(br2);
    }
    h.add(box(0.16, 0.26, D + 1.5, timberM, fxx + sF * 1.62, y0 + H - 0.1, 0)); // 封檐板
    // 檐下红灯笼（3 盏）
    const lx = fxx + sF * 1.05;
    for (const sz of [-3.4, 0, 3.4]) {
      h.add(cyl(0.03, 0.03, 0.5, 4, timberM, lx, y0 + H - 0.45, sz));
      const lan = new THREE.Mesh(new THREE.SphereGeometry(0.34, 10, 8), lanternM); lan.position.set(lx, y0 + H - 1.0, sz); h.add(lan);
    }
    if (ry) h.rotation.y = ry;
    h.position.set(cx, 0, cz);
    g.add(h);
  }
  // 临河吊脚楼（V3.4 新增，对照贡井河街 / 艾叶古镇照片）：局部 +x 朝河
  // 底层架空木柱 + 二层木板壁屋身 + 临河挑廊/花格栏杆/木格窗 + 悬山青瓦顶 + 红灯笼
  function diaojiaolou(g, cx, cz, ry, opts) {
    const o = opts || {};
    const wallM = o.wallM || lambert(0xdcd6c8), timberM = o.timberM || lambert(0x5d4632), tileM = o.tileM || lambert(0x474c50);
    const lanternM = o.lanternM || lambert(0xd8352a, 0xff3a20, 1.25);
    const yb = o.yb !== undefined ? o.yb : 0;     // 地面/岸顶基准高度
    const W = 7.2, D = 9.2, floorY = yb + 1.55;   // 屋身楼板标高（架空 1.55 m）
    const h = new THREE.Group();
    const woodM = WOODWALL_M(), latticeM = LATTICE_M(), railM = lmTexMat('woodrail', 2, 1);
    // 底部架空木柱（前排落入河滩/岸脚，后排落在岸上）+ 横枋 + 斜撑
    for (const sz of [-D / 2 + 0.5, -1.55, 1.55, D / 2 - 0.5]) {
      h.add(box(0.3, 1.75, 0.3, timberM, W / 2 - 0.35, yb + 0.85, sz));     // 前柱
      h.add(box(0.3, 1.75, 0.3, timberM, -W / 2 + 0.35, yb + 0.85, sz));    // 后柱
      h.add(box(0.22, 0.22, W - 0.5, timberM, 0, floorY - 0.35, sz));       // 横枋
      const br = box(0.2, 0.2, 1.9, timberM, W / 2 - 0.3, floorY - 0.85, sz); br.rotation.x = 0.72; h.add(br); // 斜撑
    }
    // 楼板 + 临河挑廊
    h.add(box(W + 2.0, 0.26, D + 0.4, timberM, 0.55, floorY, 0));
    // 屋身木板壁（3.55 m 高）
    h.add(box(W, 3.55, D, woodM, 0, floorY + 1.9, 0));
    // 前立面：木格窗 3 樘 + 门
    for (const sz of [-3.0, 0, 3.0]) {
      h.add(box(0.16, 1.55, 2.2, latticeM, W / 2 + 0.03, floorY + 2.35, sz));
    }
    // 挑廊立柱 + 绿色花格栏杆 + 扶手
    const pxEdge = W / 2 + 1.5;
    for (const sz of [-D / 2, -1.55, 1.55, D / 2]) h.add(box(0.26, 3.6, 0.26, timberM, pxEdge, floorY + 1.85, sz));
    h.add(box(0.12, 0.9, D + 0.2, railM, pxEdge, floorY + 0.62, 0));
    h.add(box(0.16, 0.14, D + 0.3, timberM, pxEdge, floorY + 1.12, 0));
    for (const sz of [-D / 2, D / 2]) { h.add(box(1.6, 0.12, 0.9, railM, W / 2 + 0.75, floorY + 0.62, sz)); h.add(box(1.7, 0.14, 0.16, timberM, W / 2 + 0.75, floorY + 1.12, sz)); }
    // 悬山青瓦顶（屋脊沿 z 向，前檐出挑覆盖挑廊）
    const rh = 1.65, runF = 5.4, runB = 4.6;
    const lenF = Math.hypot(runF, rh), lenB = Math.hypot(runB, rh);
    const slF = box(lenF, 0.3, D + 1.5, lmTexMat('roof', 2, 2), runF / 2 - 0.25, floorY + 3.7 + rh / 2, 0); slF.rotation.z = -Math.atan2(rh, runF); h.add(slF);
    const slB = box(lenB, 0.3, D + 1.3, lmTexMat('roof', 2, 2), -runB / 2 + 0.25, floorY + 3.7 + rh / 2, 0); slB.rotation.z = Math.atan2(rh, runB); h.add(slB);
    h.add(box(0.6, 0.42, D + 1.56, lambert(0x3a3f43), 0, floorY + 3.7 + rh + 0.08, 0));
    // 挑廊檐下灯笼 2 盏
    for (const sz of [-2.8, 2.8]) {
      const lan = new THREE.Mesh(new THREE.SphereGeometry(0.32, 10, 8), lanternM); lan.position.set(pxEdge - 0.5, floorY + 2.5, sz); h.add(lan);
    }
    if (ry) h.rotation.y = ry;
    h.position.set(cx, 0, cz);
    g.add(h);
  }
  function gongjingBoat(g, x, y, z, ry, wood, woodL) {
    const b = new THREE.Group();
    b.add(box(3.4, 1.1, 12, wood, 0, 0.55, 0));
    b.add(box(2.8, 0.25, 11, woodL, 0, 1.12, 0));
    b.add(box(2.2, 1.7, 3.4, wood, 0, 1.9, -2.6));
    b.add(cyl(0.11, 0.14, 7, 6, lambert(0x4f3622), 0, 3.4, 2.2));
    b.position.set(x, y, z); b.rotation.y = ry;
    g.add(b);
  }
  // =====================================================================
  //  V3.5 贡井老街历史文化街区：具体建筑单体（对照实景照片）
  //  南华宫（广东会馆）· 陈家祠堂 · 大公井遗址 · 顺岩井独脚天车 · 千佛寺山门
  //  均以局部坐标建模（正面朝 +z，原点在建筑中心地面），由 buildLandmarkGongjing 摆放
  // =====================================================================
  // 南华宫：临街白墙门楼（石框中门 + 两座翘檐小门罩 + 灰塑腰线）+ 院落 + 两层木构戏楼（翘角歇山顶、红柱、花格栏杆）+ 两侧厢廊
  function buildNanhuaGong(g, cx, cz, ry) {
    const p = new THREE.Group();
    const white = lambert(0xe6e1d4), stone = lambert(0xb3ad9f), stoneD = lambert(0x948e82);
    const tile = lambert(0x4a4f54), ridge = lambert(0x3a3f44), wood = lambert(0x4a3324), redC = lambert(0x8b3226);
    const gold = lambert(0xd8ad4e, 0xb08018, 0.5), latticeM = LATTICE_M(), railM = lmTexMat('rail', 1, 1);
    const roofTex = lmTexMat('roof', 3, 2), stoneTex = lmTexMat('stone', 2, 2);
    // 院落青石板
    p.add(box(27, 0.28, 30, stoneTex, 0, 0.14, -9));
    // ① 临街门楼（白墙 + 灰塑腰线 + 石框中门 + 两侧翘檐小门）
    p.add(box(27, 7.6, 3.2, white, 0, 3.8, 6.2));
    p.add(box(27.4, 0.5, 3.8, tile, 0, 7.75, 6.2));
    p.add(box(27.2, 1.0, 3.5, stoneTex, 0, 0.5, 6.2));
    p.add(box(27.5, 0.5, 3.6, lambert(0x8d8880), 0, 7.0, 6.2));
    p.add(box(4.8, 5.6, 0.7, stoneTex, 0, 2.9, 7.85));
    p.add(box(2.9, 4.3, 0.4, lambert(0x241c14), 0, 2.35, 8.15));
    p.add(box(3.9, 0.7, 0.8, stoneD, 0, 5.9, 7.9));
    for (const sx of [-1, 1]) {
      p.add(box(1.0, 3.2, 0.95, stoneD, sx * 8.3, 1.9, 7.7));
      p.add(box(1.7, 2.4, 0.3, lambert(0x5a3a24), sx * 8.3, 1.8, 7.92));
      p.add(box(4.6, 0.42, 1.7, tile, sx * 8.3, 4.65, 7.95));
      p.add(box(3.4, 0.32, 1.3, ridge, sx * 8.3, 5.1, 7.95));
      for (const s2 of [-1, 1]) { const h = box(1.2, 0.32, 0.42, ridge, sx * 8.3 + s2 * 2.1, 5.0, 8.2); h.rotation.z = s2 * 0.5; p.add(h); }
    }
    const gateSign = signPlane('南华宫', null, 4.8, 1.5, 'rgba(22,16,10,.94)', '#f1d38a');
    gateSign.position.set(0, 6.55, 8.08); p.add(gateSign);
    // ② 正殿 / 戏楼（两层木构，翘角歇山顶）
    const bz = -14;
    p.add(box(21, 1.0, 11, stoneTex, 0, 0.5, bz));
    p.add(box(19, 6.2, 9, wood, 0, 1.0 + 3.1, bz));
    p.add(box(19.8, 0.5, 9.8, redC, 0, 7.35, bz));
    p.add(box(17, 4.2, 7.6, wood, 0, 7.6 + 2.1, bz - 0.5));
    for (const sx of [-8.6, -3.2, 3.2, 8.6]) p.add(box(0.55, 6.4, 0.55, redC, sx, 1.0 + 3.2, bz + 4.6));
    for (let i = 0; i < 5; i++) p.add(box(3.2, 2.5, 0.2, latticeM, (i - 2) * 3.5, 8.85, bz + 3.35));
    p.add(box(18.4, 0.9, 0.24, railM, 0, 7.95, bz + 4.6));
    p.add(box(18.6, 0.16, 0.34, gold, 0, 8.45, bz + 4.6));
    for (const sx of [-8.2, -4.1, 0, 4.1, 8.2]) p.add(box(2.5, 3.3, 0.25, lambert(0x2c2118), sx, 2.85, bz + 4.5));
    const roof = makeChineseRoof(21, 11.5, 4.4, roofTex, ridge); roof.position.set(0, 12.0, bz); p.add(roof);
    // ③ 两侧厢廊（两层木构：一层门洞 + 二层木格窗 + 青瓦坡顶）
    for (const sx of [-1, 1]) {
      const rx = sx * 11.6;
      p.add(box(4.2, 6.4, 20, wood, rx, 3.2, -6));
      p.add(box(4.7, 0.42, 20.6, redC, rx, 3.3, -6));
      for (let i = 0; i < 6; i++) {
        p.add(box(0.22, 2.0, 2.2, latticeM, rx - sx * 2.16, 4.7, -14 + i * 3.2));
        p.add(box(0.22, 2.4, 2.4, lambert(0x2c2118), rx - sx * 2.16, 1.6, -14 + i * 3.2));
      }
      const sr = box(5.8, 0.34, 21.4, roofTex, rx + sx * 1.0, 6.95, -6); sr.rotation.z = -sx * 0.42; p.add(sr);
      const sr2 = box(3.2, 0.34, 21.4, roofTex, rx - sx * 1.7, 7.0, -6); sr2.rotation.z = sx * 0.5; p.add(sr2);
    }
    const lanM = lambert(0xd8352a, 0xff3a20, 1.25);
    for (const sx of [-3.6, 3.6]) { const l = new THREE.Mesh(new THREE.SphereGeometry(0.44, 10, 8), lanM); l.position.set(sx, 6.15, 8.4); p.add(l); }
    p.position.set(cx, 0, cz); if (ry) p.rotation.y = ry; g.add(p);
  }
  // 陈家祠堂：灰砖门楼（石框大门 + 翘角小屋顶 + 匾额）+ 院落 + 两层木构戏楼（雕花栏杆 + 翘角歇山顶）+ 两侧厢房
  function buildChenjiaci(g, cx, cz, ry) {
    const p = new THREE.Group();
    const brick = lambert(0x938e84), stone = lambert(0xb0aa9c), stoneD = lambert(0x8d877c), wood = lambert(0x46311f);
    const ridge = lambert(0x393e43), redC = lambert(0x7e2c22), dark = lambert(0x241c14), gold = lambert(0xd8ad4e, 0xb08018, 0.5);
    const roofTex = lmTexMat('roof', 3, 2), stoneTex = lmTexMat('stone', 2, 2), latticeM = LATTICE_M(), railM = lmTexMat('rail', 1, 1), wrail = lmTexMat('woodrail', 2, 1);
    p.add(box(22, 0.26, 26, stoneTex, 0, 0.13, -7));
    // ① 门楼（灰砖 + 翘角小屋顶 + 石框门）
    p.add(box(15, 7.4, 2.6, brick, 0, 3.7, 6.6));
    p.add(box(15.4, 0.7, 3.0, stoneD, 0, 0.35, 6.6));
    p.add(box(4.4, 5.0, 0.6, stoneTex, 0, 2.6, 7.95));
    p.add(box(2.9, 3.9, 0.3, dark, 0, 2.1, 8.12));
    p.add(box(3.8, 0.6, 0.75, stone, 0, 5.3, 7.95));
    const gr = makeChineseRoof(14.4, 4.4, 2.3, roofTex, ridge); gr.position.set(0, 7.5, 6.6); p.add(gr);
    const gs = signPlane('陈家祠堂', null, 4.4, 1.3, 'rgba(18,14,10,.95)', '#f1d38a'); gs.position.set(0, 5.95, 8.15); p.add(gs);
    const lanM = lambert(0xd8352a, 0xff3a20, 1.25);
    for (const sx of [-4.4, 4.4]) { const l = new THREE.Mesh(new THREE.SphereGeometry(0.4, 10, 8), lanM); l.position.set(sx, 5.7, 8.3); p.add(l); }
    // ② 戏楼（两层木构：一层柱廊戏台 + 二层花格栏杆 + 木格窗）
    const bz = -13;
    p.add(box(17, 0.9, 9, stoneTex, 0, 0.45, bz));
    p.add(box(15.6, 3.2, 7.4, wood, 0, 2.5, bz));
    p.add(box(16.2, 0.45, 8.0, redC, 0, 4.25, bz));
    p.add(box(14.6, 3.4, 6.0, wood, 0, 4.5 + 1.7, bz - 0.6));
    for (const sx of [-6.6, -2.2, 2.2, 6.6]) p.add(box(0.5, 3.2, 0.5, redC, sx, 2.5, bz + 3.9));
    p.add(box(15.8, 0.9, 0.22, wrail, 0, 4.85, bz + 3.9));
    p.add(box(16.0, 0.16, 0.32, gold, 0, 5.35, bz + 3.9));
    for (let i = 0; i < 4; i++) p.add(box(2.6, 2.2, 0.2, latticeM, (i - 1.5) * 3.4, 6.5, bz + 2.45));
    for (const sx of [-4.6, -1.5, 1.5, 4.6]) p.add(box(2.4, 2.6, 0.25, dark, sx, 2.4, bz + 3.72));
    const roof = makeChineseRoof(17, 9.6, 3.9, roofTex, ridge); roof.position.set(0, 7.9, bz - 0.3); p.add(roof);
    // ③ 两侧厢房（一层：木格窗 + 青瓦单坡）
    for (const sx of [-1, 1]) {
      const rx = sx * 9.6;
      p.add(box(3.6, 4.6, 16, lambert(0x8a8478), rx, 2.3, -5));
      for (let i = 0; i < 4; i++) p.add(box(0.2, 1.8, 2.4, latticeM, rx - sx * 1.86, 2.6, -11 + i * 4));
      const sr = box(5.2, 0.34, 17.2, roofTex, rx + sx * 0.9, 5.0, -5); sr.rotation.z = -sx * 0.4; p.add(sr);
    }
    p.position.set(cx, 0, cz); if (ry) p.rotation.y = ry; g.add(p);
  }
  // 大公井遗址：三块巨石垒成的「石棚」纪念碑（两侧巨岩 + 横卧巨石额枋，石面刻云纹带）+ 木框匾「大公井」+ 井口石台 + 石碑
  function buildDagongjing(g, cx, cz, ry) {
    const p = new THREE.Group();
    const rock = lmTexMat('stone', 2, 2), rockL = lambert(0xaeaa9c), rockD = lambert(0x807c70), moss = lambert(0x5d7a45);
    // 石棚：左墩 / 右墩 / 横梁
    const l1 = box(3.4, 4.4, 2.6, rock, -3.2, 2.2, 0); l1.rotation.z = 0.04; p.add(l1);
    const r1 = box(3.6, 4.8, 2.8, rock, 3.3, 2.4, 0); r1.rotation.z = -0.05; p.add(r1);
    const beam = box(9.6, 2.7, 2.4, rock, 0.1, 6.3, 0); beam.rotation.z = 0.035; p.add(beam);
    p.add(box(8.2, 0.5, 2.5, rockL, 0.1, 6.35, 0.05));          // 石面云纹带（浅色刻线）
    p.add(box(8.2, 0.28, 2.52, rockD, 0.1, 5.6, 0.05));
    for (const [bx, bz, br] of [[-4.6, 1.2, 1.3], [4.9, -0.9, 1.5], [-1.2, 1.6, 1.0]]) {
      const b = new THREE.Mesh(new THREE.SphereGeometry(br, 7, 5), rock); b.position.set(bx, br * 0.5, bz); b.scale.y = 0.75; p.add(b);
    }
    // 井口石台（圆台 + 深色井口）
    p.add(cyl(2.4, 2.7, 0.8, 12, rockL, 0, 0.4, 2.6));
    p.add(cyl(0.95, 0.95, 0.12, 12, lambert(0x1e1a15), 0, 0.84, 2.6));
    // 木框匾额「大公井」（立于石棚前）
    for (const sx of [-2.2, 2.2]) p.add(box(0.34, 3.2, 0.34, lambert(0x5d4632), sx, 1.6, 4.6));
    p.add(box(5.4, 0.4, 0.42, lambert(0x6b4a2c), 0, 3.3, 4.6));
    p.add(box(4.8, 1.5, 0.3, lambert(0x1c2a3c), 0, 2.5, 4.62));
    const bs = signPlane('大公井', null, 4.2, 1.3, 'rgba(18,30,48,.96)', '#f3efe2'); bs.position.set(0, 2.5, 4.8); p.add(bs);
    // 石碑（遗址说明碑）
    p.add(box(2.2, 0.5, 1.1, rockD, 5.6, 0.25, 3.4));
    const stele = box(1.5, 2.6, 0.42, rockL, 5.6, 1.8, 3.4); stele.rotation.x = -0.06; p.add(stele);
    p.add(box(0.9, 0.5, 0.44, rockD, 5.6, 2.5, 3.44));
    // 草丛
    for (const [sx, sz, sr] of [[-5.8, -1.8, 0.9], [6.4, 1.6, 1.0], [-3.8, 2.9, 0.7], [3.2, -2.2, 0.8]]) {
      const gr = new THREE.Mesh(new THREE.SphereGeometry(sr, 7, 5), moss); gr.position.set(sx, sr * 0.6, sz); gr.scale.y = 0.65; p.add(gr);
    }
    p.position.set(cx, 0, cz); if (ry) p.rotation.y = ry; g.add(p);
  }
  // 顺岩井独脚天车：30 m 斜立主柱（80°，带木箍 + 横档）+ 天箍头 + 井口木屋 + 茅草棚 + 推卤大车 + 石碑
  function buildShunyanjing(g, cx, cz, ry) {
    const p = new THREE.Group();
    const wood = lambert(0x6a4c2e), woodD = lambert(0x4c3620), thatch = lambert(0xb2965c), thatchD = lambert(0x94794a), rockL = lambert(0xaeaa9c);
    // 主柱（斜靠岩壁，局部 +x 倾）
    const H = 30;
    const piv = new THREE.Group(); piv.rotation.z = -0.16;
    piv.add(cyl(0.36, 0.62, H, 8, wood, 0, H / 2, 0));
    for (let i = 0; i < 13; i++) { const r = 0.68 - i * 0.015; piv.add(cyl(r, r, 0.26, 8, woodD, 0, 1.6 + i * 2.15, 0)); }
    for (let i = 0; i < 12; i++) { piv.add(box(1.6, 0.14, 0.14, woodD, 0.7, 2.3 + i * 2.15, 0)); piv.add(box(1.6, 0.14, 0.14, woodD, -0.7, 2.3 + i * 2.15, 0)); }
    piv.add(box(1.1, 0.9, 0.55, woodD, 0, H + 0.1, 0));           // 天箍头
    piv.add(box(2.4, 0.16, 0.16, wood, 0.5, H - 0.6, 0));          // 天辊横担
    p.add(piv);
    // 井口木屋 + 四坡茅草顶
    p.add(box(3.0, 2.5, 2.8, wood, 0, 1.25, 0));
    p.add(box(2.2, 2.1, 0.2, lambert(0x241c14), 0, 1.1, 1.42));
    const th = new THREE.Mesh(new THREE.ConeGeometry(3.0, 1.5, 4), thatch); th.rotation.y = Math.PI / 4; th.position.set(0, 3.25, 0); p.add(th);
    // 茅草棚（四柱 + 茅草双坡顶）
    const sx0 = 6.6, sz0 = 2.2;
    for (const [ax, az] of [[-3.4, -2], [3.4, -2], [-3.4, 2], [3.4, 2]]) p.add(box(0.26, 3.0, 0.26, wood, sx0 + ax, 1.5, sz0 + az));
    const tr1 = box(8.0, 0.42, 2.6, thatch, sx0, 3.3, sz0 + 1.1); tr1.rotation.x = 0.5; p.add(tr1);
    const tr2 = box(8.0, 0.42, 2.6, thatchD, sx0, 3.3, sz0 - 1.1); tr2.rotation.x = -0.5; p.add(tr2);
    p.add(box(8.2, 0.34, 0.5, thatchD, sx0, 3.95, sz0));
    // 推卤大车（木轮 + 轮轴 + 摇柄）
    const wheel = new THREE.Mesh(new THREE.CylinderGeometry(1.8, 1.8, 0.34, 16), woodD); wheel.rotation.z = Math.PI / 2; wheel.position.set(2.8, 1.85, 2.4); p.add(wheel);
    for (let i = 0; i < 4; i++) { const sp = box(0.2, 3.4, 0.2, wood, 2.8, 1.85, 2.4); sp.rotation.x = i * Math.PI / 4; p.add(sp); }
    p.add(cyl(0.2, 0.2, 1.6, 6, wood, 3.4, 1.85, 2.4));
    p.add(box(0.24, 0.24, 2.4, wood, 2.8, 1.85, 1.4));
    // 石碑「顺岩井」
    p.add(box(1.8, 0.5, 0.9, rockL, -4.6, 0.25, 3.0));
    p.add(box(1.1, 2.2, 0.4, rockL, -4.6, 1.6, 3.0));
    p.position.set(cx, 0, cz); if (ry) p.rotation.y = ry; g.add(p);
  }
  // 千佛寺山门：3 级石阶 + 白墙（石墙脚）+ 木门 + 匾「千佛寺」+ 翘角歇山顶 + 一对石狮 + 红灯笼
  function buildQianfusi(g, cx, cz, ry) {
    const p = new THREE.Group();
    const white = lambert(0xe4dfd2), stone = lmTexMat('stone', 2, 2), stoneD = lambert(0x8d877c), wood = lambert(0x5a3c24);
    const ridge = lambert(0x393e43), roofTex = lmTexMat('roof', 3, 2), redC = lambert(0x8b3226);
    for (let k = 0; k < 3; k++) p.add(box(11 - k * 1.2, 0.3, 1.3, stoneD, 0, 0.75 - k * 0.3, 3.2 + k * 1.1));
    p.add(box(11, 5.8, 1.8, white, 0, 2.9, 0));
    p.add(box(11.2, 0.9, 2.0, stone, 0, 0.45, 0));
    p.add(box(4.2, 4.2, 0.5, stoneD, 0, 2.2, 0.95));
    p.add(box(2.8, 3.5, 0.3, lambert(0x2c1f15), 0, 1.9, 1.12));
    for (const sx of [-1, 1]) p.add(box(0.5, 4.0, 0.6, redC, sx * 2.5, 2.0, 1.0));
    const r = makeChineseRoof(11.4, 4.6, 2.6, roofTex, ridge); r.position.set(0, 5.8, 0); p.add(r);
    const qs = signPlane('千佛寺', null, 3.6, 1.2, 'rgba(20,14,10,.95)', '#f1d38a'); qs.position.set(0, 4.55, 1.3); p.add(qs);
    const lanM = lambert(0xd8352a, 0xff3a20, 1.25);
    for (const sx of [-3.2, 3.2]) { const l = new THREE.Mesh(new THREE.SphereGeometry(0.38, 10, 8), lanM); l.position.set(sx, 4.4, 1.5); p.add(l); }
    for (const sx of [-3.6, 3.6]) { // 石狮（简化为石座 + 蹲狮体块）
      p.add(box(1.1, 0.9, 1.3, stoneD, sx, 0.45, 2.5));
      p.add(box(0.8, 1.0, 1.0, lambert(0xb8b2a4), sx, 1.4, 2.5));
      const hd = new THREE.Mesh(new THREE.SphereGeometry(0.46, 8, 6), lambert(0xb8b2a4)); hd.position.set(sx, 2.15, 2.7); p.add(hd);
    }
    p.position.set(cx, 0, cz); if (ry) p.rotation.y = ry; g.add(p);
  }
  function buildLandmarkGongjing(lm) {
    const g = new THREE.Group();
    const stone = lambert(0xb9b3a5), stoneD = lambert(0x9d978b), tile = lambert(0x474c50), timber = lambert(0x5d4632);
    const wallM = lambert(0xdcd6c8), winM = lambert(0x3a2f26, 0xffc25a, 0.3), lanternM = lambert(0xd8352a, 0xff3a20, 1.25);
    g.add(box(104, 0.6, 76, lambert(0x8a867c), 0, 0.3, 0));              // V3.3 收小广场为街面（104×76）
    g.add(box(10, 0.66, 66, lambert(0x9c968c), 0, 0.33, -4));           // 青石板老街
    // ----- 三间四柱石牌坊（入口朝 +z）-----
    const gz = 30;
    for (const px of [-7.6, -2.7, 2.7, 7.6]) {
      g.add(box(1.6, 1.1, 1.6, stoneD, px, 0.6 + 0.55, gz));
      g.add(box(0.95, 8.4, 0.95, stone, px, 0.6 + 4.2, gz));
      g.add(box(1.25, 0.35, 1.25, stoneD, px, 0.6 + 8.6, gz));
    }
    g.add(box(17.6, 0.95, 1.1, stone, 0, 0.6 + 7.4, gz));
    g.add(box(17.0, 0.7, 0.8, stoneD, 0, 0.6 + 6.1, gz));
    for (const [bw, bx, by] of [[8.8, 0, 10.6], [4.8, -5.2, 9.15], [4.8, 5.2, 9.15]]) {
      g.add(box(bw, 0.36, 2.2, tile, bx, 0.6 + by, gz));
      g.add(box(bw * 0.86, 0.5, 1.2, lambert(0x3c4044), bx, 0.6 + by + 0.4, gz));
    }
    const plaque = makeSign('贡井老街', '河街历史文化街区 · 贡井盐场', 9.4, 2.5, 'rgba(30,22,14,.95)', '#ffcf6a');
    plaque.position.set(0, 0.6 + 9.9, gz + 0.3); g.add(plaque);
    // ----- 街两侧川南民居 / 铺面（各 5 栋，沿街直线排布，门窗朝街）-----
    for (const s of [-1, 1]) for (let i = 0; i < 5; i++) gongjingHouse(g, s * 10.8, 18 - i * 11.3, s, wallM, timber, tile, winM, lanternM);
    // ----- 老街南口盐码头：下行石阶 + 系船桩 + 盐船 -----
    for (let k = 0; k < 4; k++) g.add(box(16 - k * 2.2, 0.42, 1.9, stoneD, 0, 0.6 - k * 0.15, -35 - k * 1.9));
    for (const bx of [-8.6, 8.6]) g.add(cyl(0.24, 0.3, 1.3, 8, timber, bx, 0.6 + 0.65, -35.5));
    gongjingBoat(g, -7.2, 0.05, -43.6, 0.16, lambert(0x6a4a30), lambert(0x9a7a52));
    gongjingBoat(g, 6.8, 0.05, -44.6, -0.1, lambert(0x5f4229), lambert(0x8f6f4a));
    // ----- V3.3 河街：沿旭水河岸（镇侧）的条石堡坎 + 临河吊脚楼 + 石阶码头「河街码头」+ 泊船 + 接驳石板路 -----
    const banks = riverBankSegs(lm.x, lm.z, 440, 2.2);
    if (banks.length) {
      const bankM = lambert(0x8f897d), bankM2 = lambert(0x7d776c);
      // ① 先找「石阶码头」位置：距广场最近的岸线采样点
      let nearestBank = null, nbD = 1e9;
      for (const s of banks) for (let d = 2; d < s.L; d += 5) {
        const px = s.ax + s.tx * d, pz = s.az + s.tz * d, dd = Math.hypot(px, pz);
        if (dd < nbD) { nbD = dd; nearestBank = { x: px, z: pz, nx: s.nx, nz: s.nz, tx: s.tx, tz: s.tz }; }
      }
      // ② 堡坎 + 临河吊脚楼（码头两侧各留 9 m 空档，只在河街段 z −40..200 内布置）
      let hc = 0;
      for (const s of banks) {
        const ang = Math.atan2(s.bx - s.ax, s.bz - s.az);
        const mx = (s.ax + s.bx) / 2, mz = (s.az + s.bz) / 2;
        // 堡坎墙身（顶 1.32，底 -1.5）+ 压顶条石
        const wall = box(3.2, 2.8, s.L + 2.6, bankM, mx, -0.22, mz); wall.rotation.y = ang; g.add(wall);
        const cap = box(3.9, 0.34, s.L + 2.6, bankM2, mx, 1.32, mz); cap.rotation.y = ang; g.add(cap);
        // 临河吊脚楼：距岸线（镇侧）5.8 m 一排，门窗朝河
        const ryH = Math.atan2(s.nz, -s.nx);
        for (let d = 7; d < s.L - 5; d += 13.4) {
          const px = s.ax + s.tx * d, pz = s.az + s.tz * d;
          if (px * px + pz * pz < 95 * 95) continue;                 // 不压广场
          if (pz < -45 || pz > 205 || px < 120 || px > 330) continue; // 只布置河街段
          if (nearestBank && Math.hypot(px - nearestBank.x, pz - nearestBank.z) < 9.5) continue; // 码头口留空
          diaojiaolou(g, px + s.nx * 5.8, pz + s.nz * 5.8, ryH, { wallM, timberM: timber, tileM: tile, lanternM, yb: 0 });
          hc++;
        }
        // 河街石板路：吊脚楼后街（距岸线 15.8 m，宽 6.2 m 的青石板街）
        if (mz > -45 && mz < 215 && mx > 118 && mx < 335) {
          const pd = box(6.2, 0.26, s.L + 1.4, lmTexMat('stone', 2, 1), mx + s.nx * 15.8, 0.13, mz + s.nz * 15.8);
          pd.rotation.y = ang; g.add(pd);
          for (const s2 of [-1, 1]) { const kb = box(0.5, 0.36, s.L + 1.4, stoneD, mx + s.nx * (15.8 + s2 * 3.35), 0.18, mz + s.nz * (15.8 + s2 * 3.35)); kb.rotation.y = ang; g.add(kb); }
        }
      }
      if (nearestBank) {
        const { x, z, nx, nz, tx, tz } = nearestBank;
        const ryT = Math.atan2(-tz, tx);   // 局部 x 轴沿河岸切线（石阶 / 牌坊横跨码头方向）
        // 石阶码头：从岸顶向河面下行 4 级
        for (let k = 0; k < 4; k++) {
          const st = box(4.8, 0.55, 2.1, bankM2, x - nx * (1.0 + k * 1.95), 1.04 - k * 0.44, z - nz * (1.0 + k * 1.95));
          st.rotation.y = ryT; g.add(st);
        }
        // 码头牌坊「河街码头」（立在岸上，横跨石阶）
        const gate = new THREE.Group();
        for (const sx of [-1, 1]) { gate.add(box(1.1, 0.7, 1.1, stoneD, sx * 3.6, 0.35, 0)); gate.add(box(0.62, 4.6, 0.62, stone, sx * 3.6, 3.0, 0)); }
        gate.add(box(8.6, 0.62, 0.9, stone, 0, 5.2, 0));
        gate.add(box(9.4, 0.32, 1.7, tile, 0, 5.72, 0));
        const gs = signPlane('河街码头', null, 4.8, 1.35, 'rgba(30,22,14,.95)', '#ffcf6a'); gs.position.set(0, 4.35, -0.5); gate.add(gs);
        gate.position.set(x + nx * 3.2, 0.06, z + nz * 3.2); gate.rotation.y = ryT; g.add(gate);
        // 系船桩 + 泊船（水面 y≈0.16）
        for (const s of [-1, 1]) g.add(cyl(0.22, 0.28, 1.4, 8, timber, x + tx * s * 5.4 + nx * 1.4, 1.1, z + tz * s * 5.4 + nz * 1.4));
        const bAng = Math.atan2(tx, tz);
        gongjingBoat(g, x - nx * 17 - tx * 6, 0.16, z - nz * 17 - tz * 6, bAng, lambert(0x6a4a30), lambert(0x9a7a52));
        gongjingBoat(g, x - nx * 19 + tx * 7, 0.16, z - nz * 19 + tz * 7, bAng + 0.08, lambert(0x5f4229), lambert(0x8f6f4a));
        // 接驳石板路：老街广场东口 → 河街吊脚楼后街
        const p0 = [49, 30], p1 = [x + nx * 15.6, z + nz * 15.6];
        const pdx = p1[0] - p0[0], pdz = p1[1] - p0[1], plen = Math.hypot(pdx, pdz), pAng = Math.atan2(pdx, pdz);
        g.add((() => { const m = box(5.2, 0.24, plen, lambert(0x9c968c), (p0[0] + p1[0]) / 2, 0.12, (p0[1] + p1[1]) / 2); m.rotation.y = pAng; return m; })());
        for (const s of [-1, 1]) g.add((() => { const c = box(0.42, 0.34, plen, stoneD, (p0[0] + p1[0]) / 2 - pdz / plen * s * 2.75, 0.17, (p0[1] + p1[1]) / 2 + pdx / plen * s * 2.75); c.rotation.y = pAng; return c; })());
        // 路灯柱 2 对（石板路中段）
        for (const tt of [0.35, 0.7]) {
          const lx0 = p0[0] + pdx * tt, lz0 = p0[1] + pdz * tt;
          for (const s of [-1, 1]) {
            const lx = lx0 - pdz / plen * s * 3.5, lz = lz0 + pdx / plen * s * 3.5;
            g.add(cyl(0.16, 0.24, 2.5, 6, stoneD, lx, 1.25, lz));
            const cap2 = new THREE.Mesh(new THREE.SphereGeometry(0.36, 10, 8), lanternM); cap2.position.set(lx, 2.85, lz); g.add(cap2);
            g.add(box(0.85, 0.16, 0.85, tile, lx, 3.25, lz));
          }
        }
      }
    }
    // ----- V3.5 两级台地之间的「陡岩」+ 崖壁大石梯（老街台地 → 河街）+ 五处具体建筑单体 -----
    const rockM = lmTexMat('stone', 1, 1);
    for (let z = -54; z <= 208; z += 6.0) {
      if (z > 52 && z < 84) continue;       // 留出接驳石板路的石阶缺口
      const j = Math.floor(z * 13.7);
      const w = 6.0 + ((j & 3) * 1.0);
      let h = 2.6 + ((j % 5) * 0.5);
      if (z > 156 && z < 186) h *= 0.4;     // 千佛寺山门前崖壁放低，露出山门
      const rkx = 152 + ((j % 7) - 3) * 0.45;
      const rk = box(w, h + 1.0, 9.6, rockM, rkx, (h + 1.0) / 2 - 0.5, z); rk.rotation.y = ((j % 5) - 2) * 0.03; g.add(rk);
      if ((j & 1) === 0) { const b = new THREE.Mesh(new THREE.SphereGeometry(1.4 + (j % 3) * 0.35, 7, 5), rockM); b.position.set(rkx - 1.6, h + 0.1, z + 1.2); b.scale.y = 0.7; g.add(b); }
      if ((j % 3) === 0) { const bs = new THREE.Mesh(new THREE.SphereGeometry(1.6 + (j % 4) * 0.3, 8, 6), lambert(0x4c6a3a)); bs.position.set(rkx + 0.8, h + 1.0, z - 1.4); g.add(bs); }
    }
    for (let k = 0; k < 6; k++) g.add(box(8.4, 0.3, 1.7, stoneD, 148.2 + k * 1.3, 0.6 - k * 0.1 - 0.15, 68));
    for (const sz of [-1, 1]) g.add(box(8.6, 0.75, 0.9, stoneD, 152.2, 0.42, 68 + sz * 4.75));
    buildNanhuaGong(g, 34, 6, -Math.PI / 2);
    buildChenjiaci(g, 30, -58, 0);
    buildDagongjing(g, 76, 50, Math.PI);
    buildShunyanjing(g, 142, 128, 0);
    buildQianfusi(g, 143, 168, Math.PI / 2);
    const nameSign = (t, x, y, z) => { const s = makeSign(t, null, 8, 2.2, 'rgba(26,20,12,.92)', '#ffcf6a'); s.position.set(x, y, z); g.add(s); };
    nameSign('南华宫', 34, 17, 6); nameSign('陈家祠堂', 30, 17, -58); nameSign('大公井', 76, 11.5, 50);
    nameSign('顺岩井 · 独脚天车', 142, 33, 128); nameSign('千佛寺', 143, 14, 168);
    addLandmarkBase(lm, g);
  }

  // ---------------------------------------------------------------------
  //  V3.1 贡井区地标 B：张家花园（张伯卿公馆）—— 民国中西合璧公馆 + 园林
  // ---------------------------------------------------------------------
  function buildLandmarkZhangGarden(lm) {
    const g = new THREE.Group();
    const brick = lambert(0xa8a398), brickD = lambert(0x8e897e), stone = lambert(0xbdb7a8), white = lambert(0xece7db);
    const tile = lambert(0x494d51), dark = lambert(0x32363a), glass = lambert(0x33526a, 0xffcf7a, 0.22);
    const green = lambert(0x30573c), water = lambert(0x2c6a88, 0x0d3a55, 0.3), red = lambert(0xb2372c, 0x8a1e16, 0.4);
    const y0 = 0.5;
    g.add(box(112, 0.5, 84, lambert(0x777a70), 0, 0.25, 2));
    // ----- 围墙 + 门楼 -----
    g.add(box(104, 1.9, 0.7, white, 0, y0 + 0.95, 36));
    g.add(box(104, 1.9, 0.7, white, 0, y0 + 0.95, -34));
    for (const sx of [-1, 1]) g.add(box(0.7, 1.9, 70, white, sx * 52, y0 + 0.95, 1));
    g.add(box(12, 5.2, 2.4, brick, 0, y0 + 2.6, 36));
    g.add(box(13.8, 0.5, 3.2, tile, 0, y0 + 5.45, 36));
    g.add(box(6.4, 3.2, 0.3, dark, 0, y0 + 1.6, 37.25));
    const gateSign = signPlane('张家花园', null, 7.2, 1.9, 'rgba(28,22,14,.94)', '#ffd27a');
    gateSign.position.set(0, y0 + 4.5, 37.3); g.add(gateSign);
    // ----- V3.4 主楼：对照实景照片重做的二层券廊洋楼 -----
    // 实景特征：米白墙身 + 双层拱券外廊；一层白色方墩拱券、二层红白螺旋纹圆柱；
    // 绿色陶瓷花格栏杆；楼层腰线与檐口为红白锯齿彩带灰塑；红框拱窗；灰瓦四坡顶 + 老虎窗；正面大石阶
    const plinth = lambert(0xb9b3a6), redF = lambert(0xa5342a), greenCap = lambert(0x2f6b4e), cream = lambert(0xe9e2d2);
    const tripeM = lmTexMat('tripe', 1, 2), railM = lmTexMat('rail', 1, 1), chevM = lmTexMat('chev', 10, 1), chevS = lmTexMat('chev', 3, 1);
    const yb = y0 + 1.1;                         // 台基顶（外廊地面）
    const zCol = 2.8;                            // 券廊立柱所在 z
    const nBay = 7, bayW = 4.2, halfW = nBay * bayW / 2;   // 29.4 m 面宽
    // 台基 + 正面大石阶（5 级，下到地面）
    g.add(box(46, 1.1, 27, stone, 0, y0 + 0.55, -8));
    for (let k = 0; k < 5; k++) g.add(box(17, 0.24, 1.15, plinth, 0, y0 + 1.1 - 0.22 * (k + 1) - 0.12, 5.5 + 0.55 + k * 1.05));
    for (const sx of [-1, 1]) g.add(box(0.7, 0.75, 5.6, plinth, sx * 8.85, y0 + 0.75, 8.0));
    // 主体墙身（米白抹灰）
    g.add(box(30.8, 10.2, 14, cream, 0, yb + 5.1, -7.5));
    // 楼层腰线 & 檐口：红白锯齿彩带（灰塑）+ 白色线脚
    g.add(box(31.9, 0.5, 15.2, chevM, 0, yb + 5.2, -7.2));
    g.add(box(32.1, 0.26, 15.4, cream, 0, yb + 5.62, -7.2));
    g.add(box(31.9, 0.45, 15.2, chevM, 0, yb + 9.92, -7.2));
    g.add(box(32.4, 0.34, 15.7, cream, 0, yb + 10.22, -7.2));
    // 一层券廊：白色方墩 + 红漆柱脚 + 绿柱头 + 半圆拱券
    for (let i = 0; i <= nBay; i++) {
      const x = -halfW + i * bayW;
      g.add(box(1.08, 0.55, 1.08, redF, x, yb + 0.27, zCol));           // 红漆柱脚
      g.add(box(0.92, 2.75, 0.92, plinth, x, yb + 0.55 + 1.38, zCol));  // 白色方墩
      g.add(box(1.02, 0.32, 1.02, greenCap, x, yb + 3.35, zCol));       // 绿色柱头
      g.add(box(1.1, 0.3, 1.7, cream, x, yb + 5.45, zCol));             // 托梁
    }
    for (let i = 0; i < nBay; i++) {
      const ax = -halfW + bayW * (i + 0.5);
      const arch = new THREE.Mesh(new THREE.CylinderGeometry(1.62, 1.62, 0.7, 12, 1, false, 0, Math.PI), cream);
      arch.rotation.order = 'ZYX'; arch.rotation.set(Math.PI / 2, 0, Math.PI / 2); arch.position.set(ax, yb + 3.45, zCol); g.add(arch);
      g.add(box(0.4, 0.56, 0.78, redF, ax, yb + 4.86, zCol));           // 拱顶红色拱心石
    }
    // 二层券廊：红白螺旋纹圆柱 + 拱券 + 绿色陶瓷花格栏杆
    for (let i = 0; i <= nBay; i++) {
      const x = -halfW + i * bayW;
      g.add(box(0.78, 0.28, 0.78, plinth, x, yb + 5.6, zCol));
      g.add(cyl(0.4, 0.44, 2.4, 12, tripeM, x, yb + 5.74 + 1.2, zCol));
      g.add(box(0.82, 0.3, 0.82, greenCap, x, yb + 8.24, zCol));        // 柱头
      g.add(box(0.95, 0.3, 1.5, cream, x, yb + 9.95, zCol));            // 檐下托梁
    }
    for (let i = 0; i < nBay; i++) {
      const ax = -halfW + bayW * (i + 0.5);
      const arch = new THREE.Mesh(new THREE.CylinderGeometry(1.62, 1.62, 0.66, 12, 1, false, 0, Math.PI), cream);
      arch.rotation.order = 'ZYX'; arch.rotation.set(Math.PI / 2, 0, Math.PI / 2); arch.position.set(ax, yb + 8.4, zCol); g.add(arch);
      g.add(box(0.4, 0.56, 0.74, redF, ax, yb + 9.78, zCol));            // 拱顶红色拱心石
      // 绿色花格栏杆 + 白色扶手
      g.add(box(bayW - 0.88, 0.86, 0.14, railM, ax, yb + 5.78, zCol));
      g.add(box(bayW - 0.8, 0.14, 0.22, cream, ax, yb + 6.28, zCol));
    }
    // 外廊顶板 / 二层楼板 / 外廊地面
    g.add(box(31.2, 0.3, 4.4, plinth, 0, yb + 0.15, 1.0));
    g.add(box(31.2, 0.36, 4.4, plinth, 0, yb + 5.36, 1.0));
    // 廊后墙面的门窗（红框拱窗 / 红框门）
    for (let i = 0; i < nBay; i++) {
      const bx = -halfW + bayW * (i + 0.5);
      // 一层：红框门/窗
      g.add(box(2.0, 3.1, 0.16, redF, bx, yb + 1.85, -0.42));
      g.add(box(1.6, 2.7, 0.18, dark, bx, yb + 1.75, -0.41));
      // 二层：红框拱窗
      g.add(box(1.8, 2.2, 0.16, redF, bx, yb + 7.0, -0.42));
      g.add(box(1.4, 1.85, 0.18, glass, bx, yb + 6.92, -0.41));
      const wa = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 0.9, 0.16, 10, 1, false, 0, Math.PI), redF);
      wa.rotation.order = 'ZYX'; wa.rotation.set(Math.PI / 2, 0, Math.PI / 2); wa.position.set(bx, yb + 8.1, -0.42); g.add(wa);
      const wa2 = new THREE.Mesh(new THREE.CylinderGeometry(0.72, 0.72, 0.18, 10, 1, false, 0, Math.PI), glass);
      wa2.rotation.order = 'ZYX'; wa2.rotation.set(Math.PI / 2, 0, Math.PI / 2); wa2.position.set(bx, yb + 8.1, -0.41); g.add(wa2);
    }
    // 灰瓦四坡顶 + 檐口 + 老虎窗 ×2
    const roof = new THREE.Mesh(new THREE.ConeGeometry(24.8, 5.2, 4), tile);
    roof.rotation.y = Math.PI / 4; roof.scale.z = 0.56; roof.position.set(0, yb + 10.3 + 2.6, -5.4); g.add(roof);
    for (const dx of [-7.6, 7.6]) {
      g.add(box(2.6, 1.9, 2.2, cream, dx, yb + 12.1, -1.3));
      g.add(box(1.5, 1.15, 0.2, glass, dx, yb + 12.25, -0.22));
      g.add(box(2.9, 0.34, 2.3, chevS, dx, yb + 13.16, -1.3));
      const dr = new THREE.Mesh(new THREE.ConeGeometry(2.05, 1.15, 4), tile); dr.rotation.y = Math.PI / 4; dr.scale.z = 0.72; dr.position.set(dx, yb + 13.9, -1.3); g.add(dr);
    }
    // 两侧翼楼（灰砖 + 红白彩带腰线 + 红框拱窗）
    for (const s of [-1, 1]) {
      const wx = s * 20.6, wz = -7.5;
      g.add(box(8.6, 8.8, 13.2, brickD, wx, yb + 4.4, wz));
      g.add(box(8.8, 0.45, 13.4, chevS, wx, yb + 5.15, wz));
      g.add(box(8.9, 0.3, 13.5, cream, wx, yb + 8.85, wz));
      const wr = new THREE.Mesh(new THREE.ConeGeometry(9.2, 3.0, 4), tile); wr.rotation.y = Math.PI / 4; wr.scale.z = 0.78; wr.position.set(wx, yb + 8.8 + 1.5, wz); g.add(wr);
      for (const wx2 of [-2.4, 0, 2.4]) {
        g.add(box(1.5, 2.2, 0.2, redF, wx + wx2, yb + 6.9, wz + 6.6));
        g.add(box(1.15, 1.85, 0.22, glass, wx + wx2, yb + 6.85, wz + 6.62));
      }
      g.add(box(1.6, 2.5, 0.2, redF, wx, yb + 2.05, wz + 6.6));
      g.add(box(1.2, 2.2, 0.22, glass, wx, yb + 1.95, wz + 6.62));
    }
    // ----- 园林：池塘 + 亭 + 假山 + 树 + 甬道 -----
    g.add(box(24, 0.26, 15, water, 26, y0 + 0.16, 16));
    for (const [bx, bz, bw, bd] of [[26, 8.2, 25, 0.7], [26, 23.8, 25, 0.7], [13.8, 16, 0.7, 15.6], [38.2, 16, 0.7, 15.6]]) g.add(box(bw, 0.5, bd, stone, bx, y0 + 0.25, bz));
    const px = -26, pz = 14;
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) g.add(cyl(0.24, 0.28, 4.4, 8, red, px + sx * 2.5, y0 + 2.4, pz + sz * 2.5));
    g.add(box(6.6, 0.35, 6.6, red, px, y0 + 4.7, pz));
    const pr = new THREE.Mesh(new THREE.ConeGeometry(5.4, 2.6, 4), tile); pr.rotation.y = Math.PI / 4; pr.position.set(px, y0 + 6.2, pz); g.add(pr);
    g.add(cyl(0.12, 0.2, 1.6, 6, dark, px, y0 + 8.3, pz));
    for (const [rx, rz, rr] of [[-12, 22, 2.6], [-15.5, 24, 1.9], [-9, 24.5, 1.6]]) { const rock = new THREE.Mesh(new THREE.SphereGeometry(rr, 8, 6), lambert(0x8c8a84)); rock.position.set(rx, y0 + rr * 0.7, rz); rock.scale.y = 0.8; g.add(rock); }
    for (const [tx, tz, th] of [[12, 28, 5.5], [-36, 27, 6], [-42, -22, 5], [42, -24, 5.5], [13.5, 13, 5.4], [-14.5, 17, 6.4], [30, 30, 5.2], [-26, 30, 5.6]]) {
      g.add(cyl(0.28, 0.38, th, 6, lambert(0x5a4330), tx, y0 + th / 2, tz));
      const cn = new THREE.Mesh(new THREE.SphereGeometry(th * 0.42, 10, 8), green); cn.position.set(tx, y0 + th + th * 0.2, tz); g.add(cn);
    }
    g.add(box(3.2, 0.2, 30, lambert(0xbcb6a8), 0, y0 + 0.1, 20));
    const sign = makeSign('张家花园', '张伯卿公馆 · 民国九年', 18, 5, 'rgba(24,30,22,.92)', '#ffcf6a');
    sign.position.set(0, 22, -10); g.add(sign);
    addLandmarkBase(lm, g);
  }

  // ---------------------------------------------------------------------
  //  V3.1 贡井区地标 C：艾叶古镇（艾叶滩）—— 门楼 + 古镇街屋 + 旭水河古石桥
  // ---------------------------------------------------------------------
  function buildLandmarkAiye(lm) {
    const g = new THREE.Group();
    const stone = lambert(0xb3ada0), stoneD = lambert(0x938d82), tile = lambert(0x474c50), timber = lambert(0x5d4632);
    const wallM = lambert(0xd7d1c2), winM = lambert(0x3a2f26, 0xffc25a, 0.3), lanternM = lambert(0xd8352a, 0xff3a20, 1.25);
    g.add(box(110, 0.6, 60, lambert(0x8a867c), 0, 0.3, 4));
    g.add(box(8, 0.66, 52, lambert(0x9c968c), 0, 0.33, 2));
    // ----- 古镇门楼（朝 +z）-----
    for (const px of [-5.4, 5.4]) { g.add(box(1.4, 1.0, 1.4, stoneD, px, 0.6 + 0.5, 22)); g.add(box(0.9, 8.0, 0.9, stone, px, 0.6 + 4.0, 22)); }
    g.add(box(13.2, 0.95, 1.05, stone, 0, 0.6 + 7.3, 22));
    g.add(box(13.8, 0.4, 2.0, tile, 0, 0.6 + 8.5, 22));
    g.add(box(11.6, 0.55, 1.1, lambert(0x3c4044), 0, 0.6 + 8.95, 22));
    const plaque = signPlane('艾叶滩', null, 6.8, 1.9, 'rgba(30,22,14,.95)', '#ffcf6a');
    plaque.position.set(0, 0.6 + 6.3, 22.56); g.add(plaque);
    // ----- 街两侧古镇街屋（各 3 栋）-----
    for (const s of [-1, 1]) for (let i = 0; i < 3; i++) gongjingHouse(g, s * (11 + i * 7.95), 10 - i * 11.5, s, wallM, timber, tile, winM, lanternM);
    // ----- 码头木船 -----
    for (const bx of [-8.5, 8.5]) g.add(cyl(0.24, 0.3, 1.3, 8, timber, bx, 0.6 + 0.65, -21));
    gongjingBoat(g, -7.5, 0.6, -27, 0.14, lambert(0x6a4a30), lambert(0x9a7a52));
    gongjingBoat(g, 6.6, 0.6, -27.8, -0.12, lambert(0x5f4229), lambert(0x8f6f4a));
    // ----- 旭水河古石桥（自动对齐最近的宽河段，桥面沿水流垂直方向跨河）-----
    const rv = nearestRiverAt(lm.x, lm.z);
    if (rv && rv.d < 1500 && rv.d > 30) {
      const bg = new THREE.Group();
      const deckY = 2.7;   // 河面 y≈0，平坦石梁桥抬高
      bg.add(box(36, 0.85, 7.4, stone, 0, deckY, 0));
      for (const sz of [-1, 1]) {
        bg.add(box(36, 0.42, 0.42, stoneD, 0, deckY + 0.78, sz * 3.5));
        for (let i = 0; i <= 8; i++) bg.add(box(0.42, 1.05, 0.42, stoneD, -17 + i * 4.25, deckY + 0.62, sz * 3.5));
      }
      for (const px of [-9, 0, 9]) bg.add(box(2.6, deckY, 7.9, stoneD, px, deckY / 2, 0));
      for (const px of [-4.5, 4.5]) {
        const a = new THREE.Mesh(new THREE.CylinderGeometry(3.0, 3.0, 7.05, 12, 1, false, 0, Math.PI), lambert(0x252c33));
        a.rotation.set(Math.PI / 2, 0, Math.PI / 2); a.position.set(px, 1.9, 0); bg.add(a);
      }
      // ---- V3.2：桥头下行石阶（与步道衔接）----
      for (let k = 0; k < 4; k++) {
        const top = deckY + 0.4 - (k + 1) * 0.62;
        bg.add(box(1.55, top, 6.9, stone, 18.75 + k * 1.45, top / 2, 0));
      }
      bg.position.set(rv.x - lm.x, 0, rv.z - lm.z);
      bg.rotation.y = Math.atan2(rv.dx, rv.dz);
      g.add(bg);
      // ---- V3.2：古镇 → 古桥 青石板步道（沿地形采样分段贴合，地形已压平）----
      const th = Math.atan2(rv.dx, rv.dz);
      const ax = Math.cos(th), az = -Math.sin(th);         // 桥局部 +x 轴（桥长方向）在世界系的方向
      const rlx = rv.x - lm.x, rlz = rv.z - lm.z;
      const endA = [rlx + 18 * ax, rlz + 18 * az], endB = [rlx - 18 * ax, rlz - 18 * az];
      const end = Math.hypot(endA[0], endA[1]) < Math.hypot(endB[0], endB[1]) ? endA : endB;
      const p0 = [0, 34], pdx = end[0] - p0[0], pdz = end[1] - p0[1], plen = Math.hypot(pdx, pdz);
      const pu = pdx / plen, pv = pdz / plen, ppu = -pv, ppv = pu;   // 路径方向 / 左侧法向
      const pAng = Math.atan2(pdx, pdz);
      const stoneL = lambert(0x9c968c), stoneD2 = lambert(0x847e74);
      // 石板路面 + 两侧路缘石（每 24 m 一段，按地形微调高度）
      const SEGS = Math.ceil(plen / 24);
      for (let k = 0; k < SEGS; k++) {
        const t0 = k / SEGS, t1 = (k + 1) / SEGS, tm = (t0 + t1) / 2, sl = plen / SEGS;
        const mx = p0[0] + pdx * tm, mz = p0[1] + pdz * tm;
        const gy = terrSample(lm.x + mx, lm.z + mz) - terrSample(lm.x, lm.z);
        const slab = box(9.8, 0.24, sl + 0.25, stoneL, mx, gy + 0.12, mz); slab.rotation.y = pAng; g.add(slab);
        for (const s of [-1, 1]) { const cb = box(0.42, 0.34, sl + 0.25, stoneD2, mx + ppu * s * 4.95, gy + 0.17, mz + ppv * s * 4.95); cb.rotation.y = pAng; g.add(cb); }
      }
      // 沿路石灯柱（每 40 m 一对，顶灯夜间发光）
      for (let d = 22; d < plen - 10; d += 40) {
        const t = d / plen, bx = p0[0] + pdx * t, bz = p0[1] + pdz * t;
        for (const s of [-1, 1]) {
          const lx = bx + ppu * s * 4.1, lz = bz + ppv * s * 4.1;
          const gy = terrSample(lm.x + lx, lm.z + lz) - terrSample(lm.x, lm.z);
          g.add(cyl(0.16, 0.24, 2.5, 6, stoneD, lx, gy + 1.25, lz));
          const cap = new THREE.Mesh(new THREE.SphereGeometry(0.36, 10, 8), lanternM); cap.position.set(lx, gy + 2.85, lz); g.add(cap);
          g.add(box(0.85, 0.16, 0.85, tile, lx, gy + 3.25, lz));
        }
      }
      // 桥头石牌坊「艾叶滩古桥」（跨在步道末端）
      { const d = plen - 16, t = d / plen, gx = p0[0] + pdx * t, gz = p0[1] + pdz * t;
        const gate = new THREE.Group();
        gate.add(box(1.0, 0.9, 1.0, stoneD, -4.0, 0.45, 0)); gate.add(box(1.0, 0.9, 1.0, stoneD, 4.0, 0.45, 0));
        gate.add(box(0.72, 5.2, 0.72, stone, -4.0, 3.4, 0)); gate.add(box(0.72, 5.2, 0.72, stone, 4.0, 3.4, 0));
        gate.add(box(9.6, 0.8, 1.05, stone, 0, 5.8, 0));
        gate.add(box(10.4, 0.36, 1.9, tile, 0, 6.45, 0)); gate.add(box(8.8, 0.5, 1.1, lambert(0x3c4044), 0, 6.9, 0));
        const gs = signPlane('艾叶滩古桥', null, 5.2, 1.5, 'rgba(30,22,14,.95)', '#ffcf6a'); gs.position.set(0, 4.6, 0.56); gate.add(gs);
        gate.position.set(gx, 0.2, gz); gate.rotation.y = pAng; g.add(gate);
      }
      // 步道两侧川南穿斗铺面民居（古镇 → 桥头街巷，两侧各 5 栋连续排布）
      for (let i = 0; i < 5; i++) {
        gongjingHouse(g, 8.6, 46 + i * 30, 1, wallM, timber, tile, winM, lanternM, 0, 0);
        gongjingHouse(g, -8.6, 60 + i * 30, -1, wallM, timber, tile, winM, lanternM, 0, 0);
      }
      // ---- V3.4 艾叶滩临河段（对照实景照片）：条石堡坎 + 临河吊脚楼群 + 大石滩石阶码头 ----
      const banks = riverBankSegs(lm.x, lm.z, 640, 2.2);
      for (const s of banks) {
        const ang = Math.atan2(s.bx - s.ax, s.bz - s.az);
        const mx = (s.ax + s.bx) / 2, mz = (s.az + s.bz) / 2;
        if (mz < 40 || mz > 430 || Math.abs(mx) > 300) continue;       // 只做艾叶滩河段
        // 条石堡坎（顶 1.32）+ 压顶条石
        const wall = box(3.4, 2.8, s.L + 2.4, lambert(0x8f897d), mx, -0.2, mz); wall.rotation.y = ang; g.add(wall);
        const cap = box(4.1, 0.34, s.L + 2.4, stoneD, mx, 1.32, mz); cap.rotation.y = ang; g.add(cap);
        // 临河吊脚楼群（距岸线镇侧 5.6 m 一排，+x 朝河；避让古镇广场与古桥桥头）
        const ryH = Math.atan2(s.nz, -s.nx);
        for (let d = 6; d < s.L - 4; d += 13.4) {
          const px = s.ax + s.tx * d, pz = s.az + s.tz * d;
          if (Math.hypot(px, pz) < 64) continue;
          if (Math.hypot(px - rlx, pz - rlz) < 32) continue;
          diaojiaolou(g, px + s.nx * 5.6, pz + s.nz * 5.6, ryH, { wallM, timberM: timber, tileM: tile, lanternM, yb: 0 });
        }
      }
      // 大石滩码头：距古桥 ~52 m 的岸点，石滩 + 三段扇形大石阶 + 系船石桩 + 泊船
      let mb = null, mbScore = 1e9;
      for (const s of banks) for (let d = 4; d < s.L; d += 4) {
        const px = s.ax + s.tx * d, pz = s.az + s.tz * d;
        if (pz < 110 || pz > 350) continue;
        const db = Math.hypot(px - rlx, pz - rlz);
        if (db < 30 || db > 110) continue;
        const sc = Math.abs(db - 52);
        if (sc < mbScore) { mbScore = sc; mb = { x: px, z: pz, nx: s.nx, nz: s.nz, tx: s.tx, tz: s.tz }; }
      }
      if (mb) {
        const ryT = Math.atan2(-mb.tz, mb.tx);
        const stTex = lmTexMat('stone', 2, 1);
        for (const [o, w, dp] of [[14, 40, 18], [25, 28, 13]]) {
          const slab = box(w, 0.34, dp, stTex, mb.x - mb.nx * o, 0.1, mb.z - mb.nz * o); slab.rotation.y = ryT; g.add(slab);
        }
        for (const seg of [-9.2, 0, 9.2]) {
          const ox = mb.x + mb.tx * seg, oz = mb.z + mb.tz * seg;
          for (let k = 0; k < 6; k++) {
            const top = 1.32 - k * 0.185;
            const stp = box(7.8, top + 1.4, 1.55, stTex, ox - mb.nx * (0.75 + k * 1.42), top - (top + 1.4) / 2, oz - mb.nz * (0.75 + k * 1.42));
            stp.rotation.y = ryT; g.add(stp);
          }
        }
        for (const seg of [-14, 14]) g.add(cyl(0.26, 0.32, 1.5, 8, stoneD, mb.x + mb.tx * seg - mb.nx * 2.0, 0.9, mb.z + mb.tz * seg - mb.nz * 2.0));
        gongjingBoat(g, mb.x - mb.nx * 27 + mb.tx * 4, 0.16, mb.z - mb.nz * 27 + mb.tz * 4, Math.atan2(mb.tx, mb.tz), lambert(0x6a4a30), lambert(0x9a7a52));
      }
    }
    const sign = makeSign('艾叶古镇', '旭水河古码头 · 盐运古道', 16, 4.6, 'rgba(26,20,12,.92)', '#ffcf6a');
    sign.position.set(0, 18, 0); g.add(sign);
    addLandmarkBase(lm, g);
  }

  return { buildLandmarkCaideng, buildLandmarkSalt, buildLandmarkShenhai, buildLandmarkDinoMuseum, buildLandmarkFangte, buildLandmarkLanternWorld, buildLandmarkNanhu, buildLandmarkLaoyan, buildLandmarkGov, buildLandmarkWangyemiao, buildLandmarkCldMuseum, buildLandmarkZiliujingOldStreet, buildLandmarkGongjing, buildLandmarkZhangGarden, buildLandmarkAiye };
}
