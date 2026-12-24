// V4.0 A1 返工（R10 P1-3）：贡井/老街共享构件（由 city/landmarks.js 拆出）
export function createGongjingParts(ctx) {
  const { THREE, DATA, LM, TAU, lerp, terrSample, window, setFerrisWheel, makeSign, makeCanvas, makeChineseRoof, signPlane, beamBetween, archShellGeo, doubleLambert, basicGlow, lambert, box, cyl, cylBetween, lmTexMat, PLANK_M, LATTICE_M, WOODWALL_M, STONE_TEX_M, nearestRiverAt, riverBankSegs, addLandmarkBase, makeDinoModel } = ctx;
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
  return { gongjingHouse, diaojiaolou, gongjingBoat, buildNanhuaGong, buildChenjiaci, buildDagongjing, buildShunyanjing, buildQianfusi };
}
