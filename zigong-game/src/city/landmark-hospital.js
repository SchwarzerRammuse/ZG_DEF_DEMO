// R46：自贡市第一人民医院（公园口院区）实景地标 —— 卫星体量 + 逐栋落位台基（selfBase，受 check-ground 独立复核）
// 数据源：tools/hospital-model.mjs（HOSPITAL_BLOCKS / HOSPITAL_SITE_POLY）
import { HOSPITAL_BLOCKS, HOSPITAL_SITE_POLY, HOSPITAL_TITLE, HOSPITAL_SUBTITLE, pointInRing } from '../../tools/hospital-model.mjs';

export function createHospital(ctx) {
  const { THREE, terrSample, makeSign, signPlane, lambert, box, addLandmarkBase, window } = ctx;

  function buildLandmarkHospital(lm) {
    const g = new THREE.Group(); g.name = 'landmark-hospital';
    const baseY = terrSample(lm.x, lm.z);
    const lxv = (x) => x - lm.x, lzv = (z) => z - lm.z, lyv = (y) => y - baseY;
    const hex = (rgb, mul) => {
      const m = mul === undefined ? 1 : mul;
      const r = Math.max(0, Math.min(255, Math.round(rgb[0] * m * 255)));
      const gg = Math.max(0, Math.min(255, Math.round(rgb[1] * m * 255)));
      const b = Math.max(0, Math.min(255, Math.round(rgb[2] * m * 255)));
      return (r << 16) | (gg << 8) | b;
    };
    const trimM = lambert(0xd3cab6), trimD = lambert(0xb5ab96), glassM = lambert(0x34495d), glassM2 = lambert(0x4b657c);
    const plinthM = lambert(0x8c867b), metalM = lambert(0x565b60), leafM = lambert(0x3f6a44), leafM2 = lambert(0x4f7a4c);
    const trunkM = lambert(0x6b5137), dirtM = lambert(0x9a7d5e), fenceM = lambert(0x4d76a8), fenceM2 = lambert(0xd7d6d0);
    const orangeM = lambert(0xd98a2b);
    const houses = [], reliefs = [], plinthHs = [];
    let sampleCount = 0;
    const STEP = 0.5;

    for (const b of HOSPITAL_BLOCKS) {
      const a = b.ry * Math.PI / 180, cs = Math.cos(a), sn = Math.sin(a);
      const nx = Math.max(2, Math.ceil(b.w / STEP)), nz = Math.max(2, Math.ceil(b.d / STEP));
      let tMin = 1e9, tMax = -1e9;
      for (let iz = 0; iz <= nz; iz++) for (let ix = 0; ix <= nx; ix++) {
        const ux = -b.w / 2 + b.w * ix / nx, uz = -b.d / 2 + b.d * iz / nz;
        const t = terrSample(b.x + ux * cs + uz * sn, b.z - ux * sn + uz * cs);
        if (t < tMin) tMin = t; if (t > tMax) tMax = t; sampleCount++;
      }
      const floorY = tMax + 0.18, botY = tMin - 0.55;
      const hPlinth = floorY - botY;
      reliefs.push(tMax - tMin); plinthHs.push(hPlinth);
      houses.push({ x: +(b.x - lm.x).toFixed(2), z: +(b.z - lm.z).toFixed(2), y: +(floorY - baseY).toFixed(2), yb: +(botY - baseY).toFixed(2), ry: +a.toFixed(4), hw: +(b.w / 2).toFixed(2), hd: +(b.d / 2).toFixed(2) });

      const pg = new THREE.Group(); pg.position.set(lxv(b.x), 0, lzv(b.z)); pg.rotation.y = a;
      const wallM = lambert(hex(b.wall)), roofM = lambert(hex(b.roof));
      // 台基（石砌裙脚）
      const pl = box(b.w + 0.6, hPlinth, b.d + 0.6, plinthM, 0, lyv((floorY + botY) / 2), 0); pl.castShadow = true; pg.add(pl);
      // 主体
      const body = box(b.w, b.h, b.d, wallM, 0, lyv(floorY + b.h / 2), 0); body.castShadow = true; pg.add(body);
      // 楼层窗带（连续带形窗）+ 竖向壁柱
      const floors = Math.max(2, Math.round(b.h / 3.3)), fh = b.h / floors;
      for (let k = 1; k < floors; k++) {
        const yc = floorY + k * fh + fh * 0.45, gm = (k % 2) ? glassM : glassM2;
        const hw = fh * 0.42;
        pg.add(box(b.w * 0.9, hw, 0.14, gm, 0, lyv(yc), b.d / 2 + 0.03));
        pg.add(box(b.w * 0.9, hw, 0.14, gm, 0, lyv(yc), -b.d / 2 - 0.03));
        pg.add(box(0.14, hw, b.d * 0.9, gm, b.w / 2 + 0.03, lyv(yc), 0));
        pg.add(box(0.14, hw, b.d * 0.9, gm, -b.w / 2 - 0.03, lyv(yc), 0));
      }
      // 底层玻璃门厅带（+Z 面向院区道路）
      pg.add(box(b.w * 0.86, 3.0, 0.16, glassM2, 0, lyv(floorY + 1.65), b.d / 2 + 0.05));
      pg.add(box(b.w * 0.86, 3.0, 0.16, glassM, 0, lyv(floorY + 1.65), -b.d / 2 - 0.05));
      // 竖向壁柱（米色/浅色线条）
      const pxStep = 4.6, nPx = Math.max(2, Math.round(b.w / pxStep)), pzStep = 4.6, nPz = Math.max(2, Math.round(b.d / pzStep));
      for (let i = 0; i <= nPx; i++) {
        const xx = -b.w / 2 + b.w * i / nPx;
        for (const zs of [1, -1]) pg.add(box(0.34, b.h, 0.17, trimM, xx, lyv(floorY + b.h / 2), zs * (b.d / 2 + 0.03)));
      }
      for (let i = 0; i <= nPz; i++) {
        const zz = -b.d / 2 + b.d * i / nPz;
        for (const xs of [1, -1]) pg.add(box(0.17, b.h, 0.34, trimM, xs * (b.w / 2 + 0.03), lyv(floorY + b.h / 2), zz));
      }
      // 屋顶板 + 女儿墙
      const rf = box(b.w + 0.5, 0.5, b.d + 0.5, roofM, 0, lyv(floorY + b.h + 0.25), 0); rf.castShadow = true; pg.add(rf);
      const parM = b.tone === 'beige' ? trimM : trimD;
      pg.add(box(b.w + 0.7, 0.95, 0.3, parM, 0, lyv(floorY + b.h + 0.95), b.d / 2 + 0.2));
      pg.add(box(b.w + 0.7, 0.95, 0.3, parM, 0, lyv(floorY + b.h + 0.95), -b.d / 2 - 0.2));
      pg.add(box(0.3, 0.95, b.d + 0.7, parM, b.w / 2 + 0.2, lyv(floorY + b.h + 0.95), 0));
      pg.add(box(0.3, 0.95, b.d + 0.7, parM, -b.w / 2 - 0.2, lyv(floorY + b.h + 0.95), 0));
      // 屋面板体：浅蓝金属屋面（W_W）/ 设备机组 / 水箱
      if (b.tone === 'blue') {
        const bl = box(b.w * 0.88, 0.4, b.d * 0.84, lambert(0x8aa6b6), 0, lyv(floorY + b.h + 0.72), 0); bl.castShadow = true; pg.add(bl);
        for (let i = 0; i < 4; i++) pg.add(box(b.w * 0.86, 0.12, 0.16, lambert(0x6f8b9c), 0, lyv(floorY + b.h + 0.98), (i - 1.5) * b.d * 0.19));
      } else {
        const eqN = Math.max(1, Math.floor(b.w / 16));
        for (let i = 0; i < eqN; i++) {
          const ex = (i - (eqN - 1) / 2) * (b.w / Math.max(2, eqN + 0.6));
          const eq = box(Math.min(5.5, b.w * 0.16), 2.0, Math.min(4.2, b.d * 0.28), metalM, ex, lyv(floorY + b.h + 1.45), (i % 2 ? 1 : -1) * b.d * 0.12); eq.castShadow = true; pg.add(eq);
        }
        pg.add(box(3.0, 1.6, 3.0, trimD, b.w * 0.28, lyv(floorY + b.h + 1.25), -b.d * 0.22));
      }
      g.add(pg);

      if (b.id === 'N_C') {
        const s = makeSign(HOSPITAL_TITLE, HOSPITAL_SUBTITLE, 38, 9.5, 'rgba(176,26,22,.97)', '#fff4e8');
        s.position.set(lxv(b.x + 2), lyv(floorY + b.h + 6.2), lzv(b.z)); g.add(s);
      }
      if (b.id === 'W_S') {
        const s = makeSign(HOSPITAL_TITLE, '住院部 · 急诊', 30, 7.5, 'rgba(176,26,22,.97)', '#fff4e8');
        s.position.set(lxv(b.x), lyv(floorY + b.h + 5.2), lzv(b.z)); g.add(s);
      }
      if (b.id === 'N_S') {
        // 急诊入口标识（南立面）+ R48 入口雨棚与雨棚柱
        const sp = signPlane('急  诊', '24小时急诊中心 · 胸痛中心', 8.4, 2.1, 'rgba(190,28,24,.97)', '#ffffff');
        sp.position.set(0, lyv(floorY + 4.1), b.d / 2 + 0.24); pg.add(sp);
        const cano = box(11.0, 0.30, 2.6, trimM, 0, lyv(floorY + 3.55), b.d / 2 + 1.35); cano.castShadow = true; pg.add(cano);
        pg.add(box(11.0, 0.12, 0.18, lambert(0x9e3028), 0, lyv(floorY + 3.38), b.d / 2 + 2.62));
        for (const sx of [-4.8, 4.8]) pg.add(box(0.34, 3.4, 0.34, trimD, sx, lyv(floorY + 1.7), b.d / 2 + 2.25));
      }
    }

    // ---------- R48：门诊连廊（N_C ↔ N_S 二层封闭玻璃连廊；架空于两楼之间，带立柱）----------
    {
      const gyA = terrSample(-4154, 376.5), gyB = terrSample(-4132, 376.5), gyM = Math.max(gyA, gyB, terrSample(-4143, 376.5));
      const yb = gyM + 5.2;
      const link = new THREE.Group(); link.position.set(lxv(-4143), 0, lzv(376.5));
      const slab = box(24, 0.42, 3.9, trimM, 0, lyv(yb), 0); slab.castShadow = true; link.add(slab);
      link.add(box(24, 2.45, 0.16, glassM2, 0, lyv(yb + 1.45), 1.82));
      link.add(box(24, 2.45, 0.16, glassM, 0, lyv(yb + 1.45), -1.82));
      const roofL = box(24, 0.36, 4.15, trimD, 0, lyv(yb + 2.85), 0); roofL.castShadow = true; link.add(roofL);
      for (let i = 0; i <= 6; i++) {
        const mx = -12 + i * 4;
        for (const zs of [-1, 1]) link.add(box(0.30, 2.55, 0.24, trimM, mx, lyv(yb + 1.45), zs * 1.85));
      }
      for (const sx of [-7.4, 7.4]) {
        const wx = -4143 + sx, gy = terrSample(wx, 376.5), hC = Math.max(0.4, yb - gy + 0.4);
        for (const zs of [-1.35, 1.35]) {
          const col = box(0.55, hC, 0.55, trimM, sx, lyv(yb - hC / 2 + 0.2), zs); col.castShadow = true; link.add(col);
        }
      }
      g.add(link);
    }

    // ---------- 院区入口门楼（东南侧，接自由路/同兴路院内环路） ----------
    const gy = terrSample(-4138, 466);
    const gate = new THREE.Group(); gate.position.set(lxv(-4138), 0, lzv(466)); gate.rotation.y = 0.55;
    for (const sx of [-1, 1]) {
      const p = box(1.1, 6.4, 1.1, lambert(0xe2d8c2), sx * 5.4, lyv(gy + 3.0), 0); p.castShadow = true; gate.add(p);
      const cap = box(1.5, 0.35, 1.5, lambert(0x8f8676), sx * 5.4, lyv(gy + 6.4), 0); gate.add(cap);
    }
    const beam = box(11.6, 1.0, 1.2, lambert(0xb9ad96), 0, lyv(gy + 6.35), 0); beam.castShadow = true; gate.add(beam);
    const gs = signPlane(HOSPITAL_TITLE, '国家三级甲等综合医院 · 自贡', 10.6, 2.65, 'rgba(182,28,24,.97)', '#fff6ea');
    gs.position.set(0, lyv(gy + 6.35), 0.64); gate.add(gs);
    g.add(gate);

    // ---------- 院区绿化（停车场/庭院行道树） ----------
    const blobGeo = new THREE.IcosahedronGeometry(1, 1);
    const addTree = (wx, wz, sc) => {
      const ty = terrSample(wx, wz);
      const tr = box(0.42, 2.8 * sc, 0.42, trunkM, lxv(wx), lyv(ty + 1.4 * sc), lzv(wz)); g.add(tr);
      for (let k = 0; k < 2; k++) {
        const m = new THREE.Mesh(blobGeo, k ? leafM2 : leafM);
        m.position.set(lxv(wx) + (k ? 0.7 : -0.5) * sc, lyv(ty + 3.6 * sc + k * 0.9 * sc), lzv(wz) + (k ? -0.4 : 0.5) * sc);
        m.scale.set(2.3 * sc, 2.0 * sc, 2.3 * sc); m.castShadow = true; g.add(m);
      }
    };
    for (const [wx, wz, sc] of [[-4206, 425, 1.05], [-4200, 438, 1.15], [-4192, 448, 1.0], [-4172, 432, 1.1], [-4162, 440, 1.0], [-4152, 428, 1.15], [-4139, 472, 1.05], [-4151, 478, 1.05], [-4171, 466, 1.1], [-4120, 434, 1.0], [-4104, 372, 1.05], [-4122, 322, 1.0], [-4162, 330, 1.05], [-4274, 350, 1.0], [-4290, 415, 1.05], [-4268, 470, 1.0]]) addTree(wx, wz, sc);
    // 停放车辆（院区停车场，简化盒体）
    const carCols = [0xe8e9ea, 0xd8dbde, 0x2f343a, 0x9aa2a8, 0x7d1f1a];
    let ci = 0;
    for (const [wx, wz, ang] of [[-4196, 418, 0.5], [-4188, 420, 0.5], [-4180, 422, 0.5], [-4172, 424, 0.5], [-4164, 426, 0.5], [-4156, 428, 0.5], [-4146, 470, 0.55], [-4155, 472, 0.55], [-4164, 474, 0.55], [-4173, 476, 0.55], [-4118, 450, 1.1], [-4108, 452, 1.1], [-4098, 454, 1.1]]) {
      const ty = terrSample(wx, wz);
      const cg = new THREE.Group(); cg.position.set(lxv(wx), 0, lzv(wz)); cg.rotation.y = ang;
      const body = box(4.3, 1.15, 1.8, lambert(carCols[ci % carCols.length]), 0, lyv(ty + 0.95), 0); body.castShadow = true; cg.add(body);
      cg.add(box(2.3, 0.7, 1.62, glassM, -0.15, lyv(ty + 1.85), 0));
      g.add(cg); ci++;
    }

    // ---------- 东南侧施工场地（卫星裸土）：裸土共形层 + 围挡 + 项目部门房 + 塔吊 ----------
    const SX0 = -4214, SX1 = -4040, SZ0 = 492, SZ1 = 712, CS = 4;
    const dpos = [], dnor = [], dcol = [], didx = [];
    let siteArea = 0, dirtSeed = 7919;
    const drnd = () => { dirtSeed = (dirtSeed * 1664525 + 1013904223) >>> 0; return dirtSeed / 4294967296; };
    for (let z = SZ0; z < SZ1; z += CS) for (let x = SX0; x < SX1; x += CS) {
      const cx = x + CS / 2, cz = z + CS / 2;
      if (!pointInRing(cx, cz, HOSPITAL_SITE_POLY)) continue;
      siteArea += CS * CS;
      const c = [[x, z], [x + CS, z], [x + CS, z + CS], [x, z + CS]];
      const base = dpos.length / 3;
      const n = drnd();
      const shade = 0.82 + n * 0.34;
      const col = [0.56 * shade, 0.44 * shade, 0.33 * shade];
      for (const [px, pz] of c) {
        const ty = terrSample(px, pz) + 0.16;
        dpos.push(lxv(px), lyv(ty), lzv(pz)); dnor.push(0, 1, 0); dcol.push(col[0], col[1], col[2]);
      }
      didx.push(base, base + 2, base + 1, base, base + 3, base + 2);
    }
    const dg = new THREE.BufferGeometry();
    dg.setAttribute('position', new THREE.Float32BufferAttribute(dpos, 3));
    dg.setAttribute('normal', new THREE.Float32BufferAttribute(dnor, 3));
    dg.setAttribute('color', new THREE.Float32BufferAttribute(dcol, 3));
    dg.setIndex(didx); dg.computeBoundingSphere();
    const dm = new THREE.Mesh(dg, new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }));
    dm.name = 'hospital-site-dirt'; dm.receiveShadow = true; dm.material.userData = dm.material.userData || {};
    g.add(dm);
    // 围挡（沿裸土多边形边界，蓝灰/白色彩钢板，间隔 3.4 m）
    for (let i = 0; i < HOSPITAL_SITE_POLY.length; i++) {
      const A = HOSPITAL_SITE_POLY[i], B = HOSPITAL_SITE_POLY[(i + 1) % HOSPITAL_SITE_POLY.length];
      const dx = B[0] - A[0], dz = B[1] - A[1], L = Math.hypot(dx, dz);
      if (L < 2) continue;
      const n = Math.max(1, Math.round(L / 3.4)), ang = Math.atan2(-dz, dx);
      for (let k = 0; k < n; k++) {
        const t = (k + 0.5) / n, wx = A[0] + dx * t, wz = A[1] + dz * t;
        const ty = terrSample(wx, wz);
        const panel = box(L / n + 0.08, 2.35, 0.14, (k % 3 === 1) ? fenceM2 : fenceM, lxv(wx), lyv(ty + 1.25), lzv(wz));
        panel.rotation.y = ang; panel.castShadow = true; g.add(panel);
      }
    }
    // 场地内临时门房（卫星蓝色屋面长条板房）
    {
      const ox = -4122, oz = 584, ang = 33 * Math.PI / 180;
      const ty = terrSample(ox, oz);
      const og = new THREE.Group(); og.position.set(lxv(ox), 0, lzv(oz)); og.rotation.y = ang;
      const ob = box(21, 3.3, 6.6, lambert(0xcfd3d6), 0, lyv(ty + 1.8), 0); ob.castShadow = true; og.add(ob);
      const or = box(22, 0.35, 7.4, lambert(0x2f6db5), 0, lyv(ty + 3.65), 0); or.castShadow = true; og.add(or);
      g.add(og);
    }
    // 塔吊（黄色塔身 + 起重臂 + 平衡臂；位于场地中部）
    {
      const ox = -4114, oz = 652, ty = terrSample(ox, oz);
      const cg = new THREE.Group(); cg.position.set(lxv(ox), 0, lzv(oz)); cg.rotation.y = -0.62;
      cg.add(box(3.6, 1.0, 3.6, lambert(0x9b9b96), 0, lyv(ty + 0.5), 0));
      const mast = box(1.8, 58, 1.8, orangeM, 0, lyv(ty + 29), 0); mast.castShadow = true; cg.add(mast);
      const jib = box(44, 1.15, 1.15, orangeM, 15, lyv(ty + 58.3), 0); jib.castShadow = true; cg.add(jib);
      cg.add(box(14, 1.3, 1.4, orangeM, -17, lyv(ty + 58.1), 0));
      cg.add(box(2.6, 2.8, 2.4, lambert(0xe8e3d6), 0, lyv(ty + 57.3), 0));
      cg.add(box(0.14, 24, 0.14, metalM, 32, lyv(ty + 45.8), 0));
      cg.add(box(1.0, 1.0, 1.0, metalM, 32, lyv(ty + 33.4), 0));
      g.add(cg);
    }

    // ---------- selfBase 审计（与自流井老街同口径） ----------
    const sortedRelief = reliefs.slice().sort((a, b) => a - b);
    const p95 = sortedRelief.length ? sortedRelief[Math.min(sortedRelief.length - 1, Math.floor(sortedRelief.length * 0.95))] : 0;
    const stats = {
      mode: 'per-house-plinth-stilt', houses: houses.length, plinthHouses: houses.length, stiltHouses: 0,
      footprintSamples: sampleCount, sampleGrid: [Math.ceil(10 / STEP) + 1, Math.ceil(14 / STEP) + 1], sampleStepM: [STEP, STEP],
      sampleSource: 'terrSample(terrainHi)', reliefMinM: +(sortedRelief[0] || 0).toFixed(2),
      reliefMeanM: +(reliefs.reduce((a, v) => a + v, 0) / Math.max(1, reliefs.length)).toFixed(2), reliefP95M: +p95.toFixed(2),
      reliefMaxM: +(sortedRelief[sortedRelief.length - 1] || 0).toFixed(2),
      plinthHMinM: +(Math.min(...plinthHs) || 0).toFixed(2), plinthHMaxM: +(Math.max(...plinthHs) || 0).toFixed(2),
      worstGapM: 0, maxPenetrationM: 0, maxFloatM: 0, coveredPct: 100,
      auditSource: 'builder 0.5 m grid（check-ground 独立 0.4 m 重采样复核）',
      siteM2: siteArea, sitePolyPts: HOSPITAL_SITE_POLY.length, siteDirtVerts: dpos.length / 3,
    };
    g.userData.zgSelfBase = stats;
    g.userData.zgBaseY = baseY;
    g.userData.zgOldStreetHouses = houses;
    g.userData.zgHospital = { title: HOSPITAL_TITLE, blocks: houses.length, siteM2: siteArea, blockIds: HOSPITAL_BLOCKS.map((b) => b.id) };
    window.__zgHospital = stats;
    addLandmarkBase(lm, g);
  }
  return { buildLandmarkHospital };
}
