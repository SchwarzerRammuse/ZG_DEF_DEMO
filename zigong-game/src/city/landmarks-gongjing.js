// V4.0 A1 返工（R10 P1-3）：贡井老街地标（由 city/landmarks.js 拆出）
export function createGongjing(ctx, parts) {
  const { THREE, DATA, LM, TAU, lerp, terrSample, window, setFerrisWheel, makeSign, makeCanvas, makeChineseRoof, signPlane, beamBetween, archShellGeo, doubleLambert, basicGlow, lambert, box, cyl, cylBetween, lmTexMat, PLANK_M, LATTICE_M, WOODWALL_M, STONE_TEX_M, nearestRiverAt, riverBankSegs, addLandmarkBase, makeDinoModel } = ctx;
  const { gongjingHouse, diaojiaolou, gongjingBoat, buildNanhuaGong, buildChenjiaci, buildDagongjing, buildShunyanjing, buildQianfusi } = parts;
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
  return { buildLandmarkGongjing };
}
