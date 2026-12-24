// V4.0 A1 返工（R10 P1-3）：张家花园 / 艾叶古镇地标（由 city/landmarks.js 拆出）
export function createEast(ctx, parts) {
  const { THREE, DATA, LM, TAU, lerp, terrSample, window, setFerrisWheel, makeSign, makeCanvas, makeChineseRoof, signPlane, beamBetween, archShellGeo, doubleLambert, basicGlow, lambert, box, cyl, cylBetween, lmTexMat, PLANK_M, LATTICE_M, WOODWALL_M, STONE_TEX_M, nearestRiverAt, riverBankSegs, addLandmarkBase, makeDinoModel } = ctx;
  const { gongjingHouse, diaojiaolou, gongjingBoat } = parts;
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
  return { buildLandmarkZhangGarden, buildLandmarkAiye };
}
