// V4.0 A1 返工（R10 P1-3）：由 city/landmarks.js 拆出（主城地标 4 处）
export function createMain2(ctx, parts) {
  const { THREE, DATA, LM, TAU, lerp, terrSample, window, setFerrisWheel, makeSign, makeCanvas, makeChineseRoof, signPlane, beamBetween, archShellGeo, doubleLambert, basicGlow, lambert, box, cyl, cylBetween, lmTexMat, PLANK_M, LATTICE_M, WOODWALL_M, STONE_TEX_M, nearestRiverAt, riverBankSegs, addLandmarkBase, makeDinoModel } = ctx;
  const { gongjingHouse } = parts;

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
      for (const l of LM) {
        if (l.id === 'zilaostreet') continue;   // R46：老街自身范围内可布置（此前 56 m 禁建把老街中心挖空、反而把铺面铺满整条解放路/中华路）
        if (Math.hypot(x - l.x, z - l.z) < 56) return true;
      }
      for (const p of DATA.parks) if (inPoly(x, z, p.p)) return true;
      for (const w of DATA.water) if (inPoly(x, z, w.p)) return true;
      return false;
    };
    const by = terrSample(lm.x, lm.z);
    const houses = [];   // V4.0 B2b：远端 LOD 用的房屋安放记录（root 局部坐标）
    const stoneBaseM = STONE_TEX_M(), stiltTimberM = lambert(0x4c3323);
    const HW = 7.6, HD = 10.4;
    // C2 R36（P2-R35-1）：逐栋 0.4 m 加密网格采样（不再用角点+中心 13 点）——WB 0.4 m 复算曾发现 16/301 栋
    // 在 13 点之间漏掉局部高点、地形穿出楼面 0.05..0.36 m；楼面落加密最高点 +0.05 m（P3-R36-1：+0.02 改 +0.05，覆盖 0.1 m 超密采样亚网格穿刺），低侧做台基/吊脚。
    const FOOT_STEP = 0.4;
    const FNX = Math.ceil(HW / FOOT_STEP) + 1, FNZ = Math.ceil(HD / FOOT_STEP) + 1;
    const footPts = [];
    for (let iz = 0; iz < FNZ; iz++) for (let ix = 0; ix < FNX; ix++) footPts.push([-HW / 2 + HW * ix / (FNX - 1), -HD / 2 + HD * iz / (FNZ - 1)]);
    const footStep = [HW / (FNX - 1), HD / (FNZ - 1)];
    const reliefs = [], plinthHs = [];
    let placed = 0, stiltHouses = 0, audited = 0, worstBaseGap = 0, maxPenetration = 0, maxFloat = 0;
    // R46 实景校正：百度全景 2016-11 在 (-3620,798)→(-3555,853) 拍到真实自流井老街（安全巷一带）——一条约 110 m 的窄巷，两侧为川南民居；
    // 旧实现把 300+ 栋木构铺面沿全图 /^(解放路|中华路)/ 铺满（含中华路东段、解放路名人世代春天商圈），与卫星/全景矛盾。
    // 现限定为这条真实巷道的两侧（约 20 栋），解放路/中华路其余区段归还给真实城市建筑与行道树。
    const ZG_LANE = [[-3652, 804], [-3642, 801], [-3620, 798], [-3603, 793], [-3593, 792], [-3589, 798], [-3585, 808], [-3584, 815], [-3581, 822], [-3578, 830], [-3572, 835], [-3564, 840], [-3555, 853], [-3548, 862]];
    const zlStations = [];
    {
      const segs = []; let total = 0;
      for (let i = 0; i + 1 < ZG_LANE.length; i++) {
        const a = ZG_LANE[i], b = ZG_LANE[i + 1], L = Math.hypot(b[0] - a[0], b[1] - a[1]);
        segs.push({ a, L, tx: (b[0] - a[0]) / L, tz: (b[1] - a[1]) / L, s0: total }); total += L;
      }
      for (let s = 5.8; s < total - 4; s += 11.4) {
        const sg = segs.find((q) => s >= q.s0 && s <= q.s0 + q.L) || segs[segs.length - 1];
        const d = s - sg.s0;
        zlStations.push({ px: sg.a[0] + sg.tx * d, pz: sg.a[1] + sg.tz * d, tx: sg.tx, tz: sg.tz });
      }
    }
    const hw = 2.0;   // 巷道半宽（百度全景：两侧民居间约 4 m）
    for (const st of zlStations) {
      const px = st.px, pz = st.pz, tx = st.tx, tz = st.tz, nx = -tz, nz = tx;
      for (const side of [-1, 1]) {
            const off = hw + 0.8 + 3.8;
            const cx = px + nx * side * off, cz = pz + nz * side * off;
            if (blocked(cx, cz)) continue;
            const ry = Math.atan2(-nz * side, nx * side);     // 正面（局部 -x）朝向巷道
            // C2 逐栋落位：按实际 10 m 地形采样该栋轮廓，高地角定楼面、低地角做台基/吊脚，不再以中心点一刀切
            const c = Math.cos(ry), s = Math.sin(ry);
            let tMin = 1e9, tMax = -1e9;
            const ts = [];
            for (const [lx, lz] of footPts) {
              const wx = cx + lx * c + lz * s, wz = cz - lx * s + lz * c;
              const tv = terrSample(wx, wz); ts.push(tv);
              if (tv < tMin) tMin = tv; if (tv > tMax) tMax = tv;
            }
            const relief = tMax - tMin;
            const y0 = tMax - by + 0.05;                 // 楼面落在最高采样点上方 0.05 m（P3-R36-1）
            const yBot = tMin - by - 0.5;                // 台基/吊脚柱脚落到最低点以下 0.5 m
            const topLocal = y0 + 0.04;
            const hPlinth = topLocal - yBot;
            const stilt = relief > 2.2;
            const pg = new THREE.Group();
            pg.position.set(cx - lm.x, 0, cz - lm.z); pg.rotation.y = ry;
            if (!stilt) {
              // 完整石砌台基（堡坎）+ 压顶石檐：随街逐栋级差跌落
              pg.add(box(HW + 0.5, hPlinth, HD + 0.5, stoneBaseM, 0, (yBot + topLocal) / 2, 0));
              pg.add(box(HW + 0.72, 0.18, HD + 0.72, stoneBaseM, 0, topLocal - 0.09, 0));
            } else {
              // 陡坡栋（高差 >2.2 m）：临街前半实砌堡坎，下坡后半架空吊脚木柱 + 柱础 + 横枋
              const fx0 = -HW / 2 - 0.25, fx1 = 0.55, fw = fx1 - fx0, fcx = (fx0 + fx1) / 2;
              pg.add(box(fw, hPlinth, HD + 0.5, stoneBaseM, fcx, (yBot + topLocal) / 2, 0));
              pg.add(box(fw + 0.16, 0.18, HD + 0.68, stoneBaseM, fcx, topLocal - 0.09, 0));
              const colH = Math.max(0.5, y0 - yBot);
              for (const lz of [-HD / 2 + 0.35, -1.75, 1.75, HD / 2 - 0.35]) {
                for (const lx of [HW / 2 - 0.28, 2.05]) {
                  pg.add(box(0.32, colH, 0.32, stiltTimberM, lx, (yBot + y0) / 2, lz));
                  pg.add(box(0.5, 0.32, 0.5, stoneBaseM, lx, yBot + 0.16, lz));
                }
              }
              for (const ly of [yBot + Math.min(1.2, (y0 - yBot) * 0.45), y0 - 0.55]) {
                if (ly > yBot + 0.1 && ly < y0 - 0.1) pg.add(box(0.22, 0.24, HD - 0.3, stiltTimberM, HW / 2 - 0.28, ly, 0));
              }
              pg.add(box(HW + 0.1, 0.26, HD + 0.1, stiltTimberM, 0, y0 - 0.16, 0));
              stiltHouses++;
            }
            g.add(pg);
            gongjingHouse(g, cx - lm.x, cz - lm.z, 1, wallM, timberM, tileM, winM, lanternM, ry, y0);
            houses.push({ x: cx - lm.x, z: cz - lm.z, y: y0, yb: yBot, ry, hw: HW, hd: HD });
            // 逐栋落位审计（真实残差）：轮廓全部 0.4 m 采样点地形不得高于楼面、不得低于基脚；
            // 残差 = max(地形−楼面, 基脚−地形) 的正部；只有全部采样点落在 [基脚, 楼面] 内才计 covered。
            const coverFloor = by + y0, coverBot = by + yBot;
            let pen = 0, flt = 0;
            for (const tv of ts) {
              if (tv - coverFloor > pen) pen = tv - coverFloor;
              if (coverBot - tv > flt) flt = coverBot - tv;
            }
            if (pen > maxPenetration) maxPenetration = pen;
            if (flt > maxFloat) maxFloat = flt;
            const houseGap = Math.max(0, pen, flt);
            if (houseGap > worstBaseGap) worstBaseGap = houseGap;
            if (houseGap <= 0.02) audited++;
            reliefs.push(relief); plinthHs.push(hPlinth);
            bl.push([cx, cz]);
            placed++;
      }
    }
    const sortedRelief = reliefs.slice().sort((a, b) => a - b);
    const p95 = sortedRelief.length ? sortedRelief[Math.min(sortedRelief.length - 1, Math.floor(sortedRelief.length * 0.95))] : 0;
    const oldStreetStats = {
      mode: 'per-house-plinth-stilt', houses: placed, plinthHouses: placed - stiltHouses, stiltHouses,
      footprintSamples: footPts.length, sampleGrid: [FNX, FNZ], sampleStepM: footStep.map((v) => +v.toFixed(3)),
      sampleSource: 'terrSample(terrainHi)',
      reliefMinM: +(sortedRelief[0] || 0).toFixed(2), reliefMeanM: +(reliefs.reduce((a, v) => a + v, 0) / Math.max(1, reliefs.length)).toFixed(2),
      reliefP95M: +p95.toFixed(2), reliefMaxM: +(sortedRelief[sortedRelief.length - 1] || 0).toFixed(2),
      plinthHMinM: +(Math.min(...plinthHs) || 0).toFixed(2), plinthHMaxM: +(Math.max(...plinthHs) || 0).toFixed(2),
      worstGapM: +worstBaseGap.toFixed(3), maxPenetrationM: +Math.max(0, maxPenetration).toFixed(3), maxFloatM: +Math.max(0, maxFloat).toFixed(3),
      coveredPct: placed ? +(100 * audited / placed).toFixed(1) : 100,
      auditSource: 'builder dense 0.4 m grid（check-ground 独立重采样复核，不信任本对象数字）',
    };
    g.userData.zgSelfBase = oldStreetStats;
    g.userData.zgBaseY = by;
    window.__zgOldStreetStats = oldStreetStats;
    window.__zgOldStreet = placed;
    g.userData.zgOldStreetHouses = houses;
    const sign = makeSign('自流井老街', '安全巷 · 川南传统民居', 30, 7.5, 'rgba(24,16,10,.94)', '#ffcf6a');
    sign.position.set(-4, 22, 4); g.add(sign);
    addLandmarkBase(lm, g);
  }
  return { buildLandmarkGov, buildLandmarkWangyemiao, buildLandmarkCldMuseum, buildLandmarkZiliujingOldStreet };
}
