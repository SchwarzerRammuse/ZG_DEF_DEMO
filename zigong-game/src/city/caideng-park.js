// C3-A 彩灯公园整园精修（R37 第 1 批）
// 依据官方导览图 + 实景：湖岸条石驳岸与环湖步道 / 风雨长廊（廊桥）/ 石拱桥 / 自贡市解放纪念塔 /
// 北山百级石阶+山体步道+挡墙+揽胜亭 / 山丘游乐（大象梭梭板、转马、海盗船）/ 游船码头与游船 /
// 芙蓉亭 / 四门入口 / 环湖垂柳与园内乔木 / 园灯与坐凳。
// 不进 caideng 地标组（整园 bbox 390×465 m 超 addLandmarkBase 的 LM_R*1.2 cap），逐件按 terrainHi 落位后直接入 scene 合批。
export function createCaidengPark(ctx) {
  const { THREE, DATA, TAU, terrSample, waterYFor, makeCanvas, makeChineseRoof, signPlane, beamBetween, cylBetween, lambert, box, cyl, basicGlow, lmTexMat, getScene, getLandmarkGroups, mergeStaticGroup, mergeColorLambert, terrainMeshY } = ctx;

  function buildCaidengPark(lm) {
    const g = new THREE.Group();
    g.name = 'caideng-park';
    const park = DATA.parks.find((p) => p.n === '彩灯公园');
    const parkRing = ensureCCW(ringFrom(park ? park.p : []));
    let lakePoly = null, lakeRaw = null;
    for (const w of DATA.water || []) {
      const r = ringFrom(w.p || []);
      if (r.length < 20) continue;
      const c = polyCentroid(r);
      if (Math.hypot(c[0] + 3736.6, c[1] - 530.6) < 16) { lakePoly = w; lakeRaw = r; break; }
    }
    if (!lakePoly) return;
    const WATER = waterYFor(lakePoly);
    const TOPY = WATER + 0.52;
    const lakeRing = subdivideRing(ensureCCW(lakeRaw), 5.2);
    const quayW = 3.6, skirtW = 6.5;
    const quayOut = offsetRingClosed(lakeRing, quayW);
    const skirtOut = offsetRingClosed(lakeRing, skirtW);

    // ---------- 共享材质（贴图仅 2 个实例；纯色走 lambert 缓存，合批后 ≤ 3 个 draw call） ----------
    const stoneMap = lmTexMat('stone', 1, 1).map;
    const stoneMat = new THREE.MeshLambertMaterial({ map: stoneMap, color: 0xc9c3b4 });
    const pathMat = new THREE.MeshLambertMaterial({ map: stoneMap, color: 0xc9c3b4, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
    const stoneCast = new THREE.MeshLambertMaterial({ map: stoneMap, color: 0xd2ccbd });
    const tileBlue = lambert(0x39424c), tileGray = lambert(0x474b50);
    const trimWood = lambert(0x6b5034), redWood = lambert(0xb13a2d), wood = lambert(0x6a4b2f), plank = lambert(0x8b6a45);
    const white = lambert(0xf2eee3), pale = lambert(0xcfc7b6), concrete = lambert(0xbcb5a6), gold = lambert(0xd2a445);
    const darkIron = lambert(0x33373b), leafA = lambert(0x618f48), leafB = lambert(0x79a95a), leafC = lambert(0x507d3e);
    const willowA = lambert(0x86b26a), willowB = lambert(0x6d9a55), trunkCol = lambert(0x5a4632);
    const glowWarm = basicGlow(0xffd9a0);
    const openRed = new THREE.MeshLambertMaterial({ color: 0xb13a2d, side: THREE.DoubleSide });
    const openWood = new THREE.MeshLambertMaterial({ color: 0x6b5034, side: THREE.DoubleSide });

    // ---------- 基础几何工具 ----------
    function ringFrom(p) { const r = []; for (let i = 0; i + 1 < p.length; i += 2) r.push([p[i], p[i + 1]]); return r; }
    function polyArea(r) { let a = 0; for (let i = 0, j = r.length - 1; i < r.length; j = i++) a += r[j][0] * r[i][1] - r[i][0] * r[j][1]; return a / 2; }
    function polyCentroid(r) { let x = 0, z = 0; for (const p of r) { x += p[0]; z += p[1]; } const n = r.length || 1; return [x / n, z / n]; }
    function ensureCCW(r) { return polyArea(r) < 0 ? r.slice().reverse() : r; }
    function subdivideRing(r, maxLen) {
      const out = [];
      for (let i = 0; i < r.length; i++) {
        const a = r[i], b = r[(i + 1) % r.length];
        const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / maxLen));
        for (let k = 0; k < n; k++) out.push([a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n]);
      }
      return out;
    }
    function offsetRingClosed(r, dist) {
      const n = r.length, out = [], sign = polyArea(r) < 0 ? -1 : 1;
      for (let i = 0; i < n; i++) {
        const p0 = r[(i - 1 + n) % n], p1 = r[i], p2 = r[(i + 1) % n];
        const e1 = [p1[0] - p0[0], p1[1] - p0[1]], e2 = [p2[0] - p1[0], p2[1] - p1[1]];
        const l1 = Math.hypot(e1[0], e1[1]) || 1, l2 = Math.hypot(e2[0], e2[1]) || 1;
        const n1 = [sign * e1[1] / l1, -sign * e1[0] / l1], n2 = [sign * e2[1] / l2, -sign * e2[0] / l2];
        let bx = n1[0] + n2[0], bz = n1[1] + n2[1]; const bl = Math.hypot(bx, bz) || 1; bx /= bl; bz /= bl;
        const sc = dist / Math.max(0.4, bx * n1[0] + bz * n1[1]);
        out.push([p1[0] + bx * sc, p1[1] + bz * sc]);
      }
      return out;
    }
    function pointInRing(x, z, r) {
      let c = false;
      for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
        const xi = r[i][0], zi = r[i][1], xj = r[j][0], zj = r[j][1];
        if (((zi > z) !== (zj > z)) && (x < (xj - xi) * (z - zi) / (zj - zi) + xi)) c = !c;
      }
      return c;
    }
    function segDist(x, z, a, b) {
      const dx = b[0] - a[0], dz = b[1] - a[1];
      const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz || 1)));
      return Math.hypot(x - a[0] - t * dx, z - a[1] - t * dz);
    }
    function distToRing(x, z, r) { let d = 1e9; for (let i = 0; i < r.length; i++) d = Math.min(d, segDist(x, z, r[i], r[(i + 1) % r.length])); return d; }
    function terrain(x, z) { return terrainMeshY ? terrainMeshY(x, z) : terrSample(x, z); }
    function addBox(parent, w, h, d, mat, x, y, z, ry, cast) {
      const m = box(w, h, d, mat, x, y, z);
      if (ry) m.rotation.y = ry;
      if (cast) m.castShadow = true;
      parent.add(m);
      return m;
    }
    function addCyl(parent, rt, rb, h, seg, mat, x, y, z, cast) {
      const m = cyl(rt, rb, h, seg, mat, x, y, z);
      if (cast) m.castShadow = true;
      parent.add(m);
      return m;
    }
    function scaleUV(geo, s) {
      const uv = geo.attributes && geo.attributes.uv;
      if (!uv) return;
      for (let i = 0; i < uv.array.length; i++) uv.array[i] *= s;
      uv.needsUpdate = true;
    }
    function frameFromX(parent, cx, cz, dx, dz, y) {
      const xA = new THREE.Vector3(dx, 0, dz).normalize();
      const yA = new THREE.Vector3(0, 1, 0);
      const zA = new THREE.Vector3().crossVectors(xA, yA).normalize();
      const m = new THREE.Matrix4().makeBasis(xA, yA, zA);
      m.setPosition(cx, y || 0, cz);
      const grp = new THREE.Group();
      grp.applyMatrix4(m);
      parent.add(grp);
      return grp;
    }
    function castAll(grp) { grp.traverse((o) => { if (o.isMesh) o.castShadow = true; }); }
    function gableRoof(L, W, rise, mat) {
      const hl = L / 2, hw = W / 2, P = [], U = [];
      const tri = (a, b, c, ua, ub, uc) => { P.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]); U.push(ua[0], ua[1], ub[0], ub[1], uc[0], uc[1]); };
      const A = [-hl, 0, -hw], B = [hl, 0, -hw], C = [hl, rise, 0], D = [-hl, rise, 0];
      tri(A, D, C, [0, 0], [0, 1], [1, 1]); tri(A, C, B, [0, 0], [1, 1], [1, 0]);
      const A2 = [-hl, 0, hw], B2 = [hl, 0, hw], C2 = [hl, rise, 0], D2 = [-hl, rise, 0];
      tri(A2, B2, C2, [0, 0], [1, 0], [1, 1]); tri(A2, C2, D2, [0, 0], [1, 1], [0, 1]);
      tri([hl, 0, -hw], C, [hl, 0, hw], [0, 0], [0.5, 1], [1, 0]);
      tri([-hl, 0, -hw], [-hl, 0, hw], C, [0, 0], [1, 0], [0.5, 1]);
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
      geo.computeVertexNormals();
      const m = new THREE.Mesh(geo, mat);
      m.castShadow = true; m.receiveShadow = true;
      return m;
    }
    function densify(wps, step) {
      const out = [];
      for (let i = 0; i + 1 < wps.length; i++) {
        const a = wps[i], b = wps[i + 1], n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / step));
        for (let k = 0; k < n; k++) out.push([a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n]);
      }
      out.push(wps[wps.length - 1]);
      return out;
    }
    function resampleLine(wps, spacing, startOff) {
      const pts = densify(wps, 2.5), out = [];
      let acc = startOff || 0, next = acc, cum = 0;
      out.push([pts[0][0], pts[0][1]]);
      for (let i = 1; i < pts.length; i++) {
        const a = pts[i - 1], b = pts[i], seg = Math.hypot(b[0] - a[0], b[1] - a[1]);
        cum += seg;
        while (cum >= next) {
          const t = (next - (cum - seg)) / seg;
          out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
          next += spacing;
        }
      }
      return out;
    }
    function resampleRing(r, spacing, startOff) {
      const out = [], n = r.length;
      let cum = 0, next = startOff || 0;
      for (let i = 0; i < n; i++) {
        const a = r[i], b = r[(i + 1) % n], seg = Math.hypot(b[0] - a[0], b[1] - a[1]);
        while (cum + seg >= next) {
          const t = (next - cum) / (seg || 1);
          out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, i]);
          next += spacing;
        }
        cum += seg;
      }
      return out;
    }

    // ---------- 1. 湖岸条石驳岸 + 抬升式环湖步道 + 外坡护坡 ----------
    const quayY = TOPY;
    (() => {
      const A = lakeRing, B = quayOut, n = A.length, pos = [], uv = [];
      const cum = [0];
      for (let i = 0; i < n; i++) { const a = A[i], b = A[(i + 1) % n]; cum.push(cum[i] + Math.hypot(b[0] - a[0], b[1] - a[1])); }
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n, u0 = cum[i] * 0.33, u1 = cum[i + 1] * 0.33, v1 = quayW * 0.33;
        pos.push(A[i][0], quayY, A[i][1], A[j][0], quayY, A[j][1], B[i][0], quayY, B[i][1]);
        uv.push(u0, 0, u1, 0, u0, v1);
        pos.push(A[j][0], quayY, A[j][1], B[j][0], quayY, B[j][1], B[i][0], quayY, B[i][1]);
        uv.push(u1, 0, u1, v1, u0, v1);
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      geo.computeVertexNormals();
      const m = new THREE.Mesh(geo, stoneMat); m.receiveShadow = true; g.add(m);
    })();
    // 内壁（面向湖水）与外侧护坡裙
    (function buildQuayFaces() {
      const n = lakeRing.length, pos = [], uv = [];
      let cum = 0;
      const yBot = WATER - 0.9;
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n, a = lakeRing[i], b = lakeRing[j], seg = Math.hypot(b[0] - a[0], b[1] - a[1]);
        const u0 = cum * 0.45, u1 = (cum + seg) * 0.45; cum += seg;
        const topA = [a[0], quayY, a[1]], topB = [b[0], quayY, b[1]], botA = [a[0], yBot, a[1]], botB = [b[0], yBot, b[1]];
        pos.push(...botA, ...botB, ...topA, ...botB, ...topB, ...topA);
        uv.push(u0, 0, u1, 0, u0, 1.05, u1, 0, u1, 1.05, u0, 1.05);
      }
      let cum2 = 0;
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n, a = quayOut[i], b = quayOut[j], seg = Math.hypot(b[0] - a[0], b[1] - a[1]);
        const u0 = cum2 * 0.33, u1 = (cum2 + seg) * 0.33; cum2 += seg;
        const ya0 = Math.max(terrain(skirtOut[i][0], skirtOut[i][1]) + 0.06, WATER - 0.85);
        const ya1 = Math.max(terrain(skirtOut[j][0], skirtOut[j][1]) + 0.06, WATER - 0.85);
        const a0 = [a[0], quayY, a[1]], a1 = [b[0], quayY, b[1]], b0 = [skirtOut[i][0], ya0, skirtOut[i][1]], b1 = [skirtOut[j][0], ya1, skirtOut[j][1]];
        pos.push(...a0, ...a1, ...b0, ...a1, ...b1, ...b0);
        uv.push(u0, 0, u1, 0, u0, 1.0, u1, 0, u1, 1.0, u0, 1.0);
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      geo.computeVertexNormals();
      const m = new THREE.Mesh(geo, stoneMat); m.receiveShadow = true; g.add(m);
    })();

    // ---------- 2. 湖区弦线与两座桥定位 ----------
    const AX = { cx: -3736.6, cz: 530.6, ux: 0.887, uz: 0.462, nx: -0.462, nz: 0.887, t0: -125.5, len: 265.7 };
    function chordAt(f) {
      const t = AX.t0 + f * AX.len, px = AX.cx + AX.ux * t, pz = AX.cz + AX.uz * t, ss = [];
      for (let i = 0; i < lakeRaw.length; i++) {
        const a = lakeRaw[i], b = lakeRaw[(i + 1) % lakeRaw.length];
        const ex = b[0] - a[0], ez = b[1] - a[1], den = AX.nx * ez - AX.nz * ex;
        if (Math.abs(den) < 1e-9) continue;
        const s = ((a[0] - px) * ez - (a[1] - pz) * ex) / den;
        const tq = ((px + s * AX.nx - a[0]) * ex + (pz + s * AX.nz - a[1]) * ez) / (ex * ex + ez * ez || 1);
        if (tq >= -0.002 && tq <= 1.002) ss.push(s);
      }
      ss.sort((a, b) => a - b);
      if (ss.length < 2) return { center: [px, pz], width: 20 };
      const smin = ss[0], smax = ss[ss.length - 1], mid = (smin + smax) / 2;
      return { center: [px + AX.nx * mid, pz + AX.nz * mid], width: smax - smin };
    }
    const cChord = chordAt(0.34), sChord = chordAt(0.72);

    // ---------- 3. 风雨长廊（廊桥，跨湖上段） ----------
    const cBridge = { center: cChord.center, width: cChord.width, half: cChord.width / 2 + 2.4, deckY: TOPY + 0.45 };
    (function buildCorridorBridge() {
      const ch = cBridge, half = ch.half, L = half * 2, W = 5.6, zc = W / 2 - 0.38;
      const fr = frameFromX(g, ch.center[0], ch.center[1], 0.462, -0.887, 0); // 局部 +z = 湖轴 SE 向
      // 桥板与石墩
      addBox(fr, L, 0.32, 3.5, stoneCast, 0, ch.deckY - 0.16, 0, 0, true);
      for (const s of [-0.42, -0.21, 0, 0.21, 0.42]) {
        const px = s * ch.width;
        const bot = 40.7, top = ch.deckY - 0.32;
        addBox(fr, 1.9, top - bot, 3.3, stoneCast, px, (top + bot) / 2, 0, 0, true);
      }
      // 两端石阶（接环湖步道 quayY）
      for (const sx of [-1, 1]) {
        addBox(fr, 1.2, 0.24, 4.1, stoneCast, sx * (half + 0.45), TOPY + 0.12, 0, 0, true);
        addBox(fr, 0.6, 0.22, 4.1, stoneCast, sx * (half + 0.02), TOPY + 0.33, 0, 0, true);
      }
      // 红柱 + 柱础
      const bays = 12, x0 = -half + 1.1, x1 = half - 1.1, span = (x1 - x0) / bays;
      const colTop = ch.deckY + 2.75;
      for (let i = 0; i <= bays; i++) {
        const px = x0 + span * i;
        for (const zs of [-1, 1]) {
          addCyl(fr, 0.17, 0.2, 2.75, 8, redWood, px, ch.deckY + 1.375, zs * zc, true);
          addCyl(fr, 0.28, 0.32, 0.34, 8, pale, px, ch.deckY + 0.17, zs * zc, false);
        }
      }
      // 栏杆、坐凳
      for (let i = 0; i < bays; i++) {
        const xa = x0 + span * i, xb = xa + span, xm = (xa + xb) / 2;
        for (const zs of [-1, 1]) {
          const z = zs * zc;
          addBox(fr, span - 0.12, 0.12, 0.14, wood, xm, ch.deckY + 1.08, z, 0, true);
          addBox(fr, span - 0.12, 0.09, 0.1, wood, xm, ch.deckY + 0.58, z, 0, false);
          for (let k = 1; k <= 4; k++) {
            const bx = xa + span * k / 5;
            addBox(fr, 0.07, 0.5, 0.07, wood, bx, ch.deckY + 0.83, z, 0, false);
          }
          if (i % 2 === 1) addBox(fr, span - 0.7, 0.1, 0.42, plank, xm, ch.deckY + 0.48, z * 0.84, 0, false);
        }
      }
      // 长坡屋顶 + 端/中三座亭顶
      const eaveY = colTop + 0.12, roofLen = (x1 - x0) + 0.6, roofW = W + 2.9, rise = 1.65;
      for (const zs of [-1, 1]) addBox(fr, roofLen + 0.4, 0.24, 0.22, trimWood, 0, colTop + 0.05, zs * zc, 0, true);
      const roof = gableRoof(roofLen, roofW, rise, tileBlue);
      roof.position.set(0, eaveY, 0); fr.add(roof);
      addBox(fr, roofLen, 0.32, 0.46, tileGray, 0, eaveY + rise + 0.15, 0, 0, true);
      for (const zs of [-1, 1]) addBox(fr, roofLen + 0.7, 0.2, 0.26, tileGray, 0, eaveY - 0.02, zs * (roofW / 2), 0, true);
      for (const px of [-roofLen / 2 + 1.4, 0, roofLen / 2 - 1.4]) {
        const pr = makeChineseRoof(4.8, 8.4, 2.05, tileBlue, trimWood, { corner: 0.7, ridge: 0.55 });
        pr.position.set(px, eaveY + 0.42, 0); castAll(pr); fr.add(pr);
      }
      // 匾额「风雨长廊」
      const pz = W / 2 + 0.22, py = ch.deckY + 2.22;
      addBox(fr, 4.7, 1.28, 0.12, wood, 0, py, pz - 0.07, 0, false);
      const plaque = signPlane('风雨长廊', null, 4.4, 1.1, 'rgba(44,26,14,.96)', '#f4d17e');
      plaque.position.set(0, py, pz + 0.01); fr.add(plaque);
    })();

    // ---------- 4. 石拱桥（跨湖下段，三孔条石拱桥） ----------
    const sBridge = { center: sChord.center, width: sChord.width, half: sChord.width / 2 + 2.9 };
    (function buildArchBridge() {
      const half = sBridge.half, L = half * 2, W = 5.5, hw = W / 2;
      const fr = frameFromX(g, sBridge.center[0], sBridge.center[1], 0.462, -0.887, 0);
      const deckY = (s) => TOPY + 3.3 * Math.pow(Math.cos(Math.PI * s / L), 2);
      sBridge.deckY = deckY;
      const bottom = 40.5;
      const sh = new THREE.Shape();
      sh.moveTo(-half, bottom); sh.lineTo(half, bottom); sh.lineTo(half, deckY(half));
      for (let i = 14; i >= 0; i--) { const s = -half + 2 * half * i / 14; sh.lineTo(s, deckY(s)); }
      sh.lineTo(-half, bottom);
      const hole = (c, hs, spring, crown) => {
        const p = new THREE.Path(), hb = 40.9;
        p.moveTo(c - hs, hb); p.lineTo(c - hs, spring);
        const ctrlY = 2 * crown - spring;
        p.quadraticCurveTo(c, ctrlY, c + hs, spring);
        p.lineTo(c + hs, hb); p.lineTo(c - hs, hb);
        return p;
      };
      const midCrown = deckY(0) - 1.25;
      const sideCrown = (sgn) => Math.max(deckY(sgn * 16.5) - 0.95, WATER + 0.62);
      sh.holes.push(hole(0, 10.5, WATER - 0.9, midCrown));
      sh.holes.push(hole(-16.5, 4.5, WATER - 0.6, sideCrown(-1)));
      sh.holes.push(hole(16.5, 4.5, WATER - 0.6, sideCrown(1)));
      const geo = new THREE.ExtrudeGeometry(sh, { depth: W, bevelEnabled: false, curveSegments: 12 });
      geo.translate(0, 0, -hw);
      scaleUV(geo, 0.42);
      const body = new THREE.Mesh(geo, stoneCast); body.castShadow = true; body.receiveShadow = true; fr.add(body);
      // 石栏板与望柱
      const postStep = 2.55;
      for (const zs of [-1, 1]) {
        const z = zs * (hw - 0.22);
        const posts = [];
        for (let s = -half + 1.2; s <= half - 1.2 + 0.01; s += postStep) posts.push(s);
        if (posts[posts.length - 1] < half - 2.2) posts.push(half - 1.2);
        for (const s of posts) {
          addBox(fr, 0.26, 1.08, 0.26, pale, s, deckY(s) + 0.54, z, 0, true);
          addBox(fr, 0.36, 0.16, 0.36, pale, s, deckY(s) + 1.16, z, 0, false);
        }
        for (let i = 0; i + 1 < posts.length; i++) {
          const a = posts[i], b = posts[i + 1];
          beamBetween(fr, a, deckY(a) + 0.88, z, b, deckY(b) + 0.88, z, 0.14, pale).castShadow = true;
          beamBetween(fr, a, deckY(a) + 0.45, z, b, deckY(b) + 0.45, z, 0.11, pale);
          const mid = (a + b) / 2;
          addBox(fr, 0.12, 0.42, 0.12, pale, mid, deckY(mid) + 0.66, z, 0, false);
        }
      }
      // 桥名牌「石桥」
      const py = deckY(0) + 1.36, pz = hw + 0.08;
      addBox(fr, 2.55, 0.72, 0.1, wood, 0, py, pz - 0.06, 0, false);
      const plaque = signPlane('石桥', null, 2.4, 0.6, 'rgba(58,52,44,.94)', '#f3e6c8');
      plaque.position.set(0, py, pz + 0.01); fr.add(plaque);
    })();

    // ---------- 5. 自贡市解放纪念塔（湖西北端环岛，约 12.5 m 白塔红字） ----------
    const MON = { x: -3830, z: 434, r: 11.5 };
    (function buildMonument() {
      let hmax = -1e9, hmin = 1e9;
      for (let a = 0; a < 16; a++) for (const rr of [0, 5, 9, 12]) {
        const h = terrain(MON.x + Math.cos(a / 16 * TAU) * rr, MON.z + Math.sin(a / 16 * TAU) * rr);
        if (h > hmax) hmax = h; if (h < hmin) hmin = h;
      }
      const top = hmax + 0.16;
      MON.top = top;
      addCyl(g, MON.r, MON.r + 0.25, top - hmin + 0.5, 32, pale, MON.x, (top + hmin - 0.5) / 2, MON.z, false);
      addCyl(g, MON.r + 0.15, MON.r + 0.35, 0.3, 32, concrete, MON.x, top + 0.15, MON.z, false);
      // 环岛花坛草环 + 时花
      const ringGeo = new THREE.RingGeometry(6.2, 7.5, 36); ringGeo.rotateX(-Math.PI / 2);
      const ringMesh = new THREE.Mesh(ringGeo, leafA); ringMesh.position.set(MON.x, top + 0.36, MON.z); g.add(ringMesh);
      for (let i = 0; i < 18; i++) {
        const a = (i / 18) * TAU, r = 6.85;
        const fl = new THREE.Mesh(new THREE.SphereGeometry(0.5, 8, 6), lambert(i % 3 === 0 ? 0xe9bc4a : i % 3 === 1 ? 0xd8503f : 0xf0e4d2));
        fl.scale.y = 0.55; fl.position.set(MON.x + Math.cos(a) * r, top + 0.86, MON.z + Math.sin(a) * r); g.add(fl);
      }
      // 两层方台 + 基座 + 白色方尖碑
      addBox(g, 5.6, 0.28, 5.6, pale, MON.x, top + 0.44, MON.z, 0, true);
      addBox(g, 4.8, 0.28, 4.8, pale, MON.x, top + 0.72, MON.z, 0, true);
      addBox(g, 3.2, 1.6, 3.2, white, MON.x, top + 1.36, MON.z, 0, true);
      addBox(g, 2.65, 0.35, 2.65, white, MON.x, top + 2.335, MON.z, 0, true);
      const shaftBottom = top + 2.51, shaftH = 8.4, shaftCy = shaftBottom + shaftH / 2;
      const shaft = new THREE.Mesh(new THREE.CylinderGeometry(1.18, 1.88, shaftH, 4, 1), white);
      shaft.rotation.y = Math.PI / 4; shaft.position.set(MON.x, shaftCy, MON.z); shaft.castShadow = true; g.add(shaft);
      const cap = new THREE.Mesh(new THREE.ConeGeometry(1.34, 1.3, 4), white);
      cap.rotation.y = Math.PI / 4; cap.position.set(MON.x, shaftBottom + shaftH + 0.65, MON.z); cap.castShadow = true; g.add(cap);
      const fin = new THREE.Mesh(new THREE.SphereGeometry(0.18, 8, 6), white); fin.position.set(MON.x, shaftBottom + shaftH + 1.42, MON.z); g.add(fin);
      MON.height = +(shaftBottom + shaftH + 1.44 - hmax).toFixed(2);
      // 白底红字竖排题字（正面朝南向湖；背面同文）
      const cv = makeCanvas(256, 1024), cx = cv.getContext('2d');
      cx.clearRect(0, 0, 256, 1024); cx.fillStyle = '#c62822'; cx.textAlign = 'center'; cx.textBaseline = 'middle';
      cx.font = '900 132px "Microsoft YaHei UI","PingFang SC","SimSun",serif';
      const chars = [...'自贡市解放纪念塔'], step = 1024 / (chars.length + 1);
      chars.forEach((ch, i) => cx.fillText(ch, 128, step * (i + 1)));
      const tex = new THREE.CanvasTexture(cv);
      const txtMat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false });
      const tilt = -Math.atan(0.5 / shaftH);
      for (const flip of [0, Math.PI]) {
        const tg = new THREE.Group(); tg.position.set(MON.x, shaftCy, MON.z); tg.rotation.y = flip; g.add(tg);
        const pl = new THREE.Mesh(new THREE.PlaneGeometry(1.32, 5.9), txtMat);
        pl.position.set(0, 0, 1.15); pl.rotation.x = tilt; tg.add(pl);
      }
    })();

    // ---------- 6. 北山百级石阶 + 挡墙 + 山体步道 + 揽胜亭 ----------
    const STAIR = { a: [-3744, 404], b: [-3756, 371.9] };
    const RIDGE = { x: -3756, z: 367.5 };
    let stairsTopY = 0;
    (function buildNorthStairs() {
      const [ax, az] = STAIR.a, [bx, bz] = STAIR.b;
      const dx = bx - ax, dz = bz - az, len = Math.hypot(dx, dz), ry = Math.atan2(dx, dz);
      const n = 100, rise = 0.151, y0 = terrain(ax, az);
      const width = 4.2, tread = len / n;
      for (let i = 0; i < n; i++) {
        const s = (i + 0.5) / n, px = ax + dx * s, pz = az + dz * s;
        const top = y0 + (i + 1) * rise, tg = terrain(px, pz), bot = Math.min(tg - 0.35, top - 0.24);
        addBox(g, width, top - bot, tread + 0.05, stoneCast, px, (top + bot) / 2, pz, ry, true);
        if (i % 4 === 0 || i === n - 1) {
          const botW = Math.min(tg - 0.45, top - 1.15), topW = top + 0.34;
          for (const side of [-1, 1]) {
            const ox = px + Math.cos(ry) * side * (width / 2 + 0.26), oz = pz - Math.sin(ry) * side * (width / 2 + 0.26);
            addBox(g, 0.52, topW - botW, tread * 4 + 0.12, stoneCast, ox, (topW + botW) / 2, oz, ry, true);
          }
        }
      }
      stairsTopY = y0 + n * rise;
      // 梯脚两侧挡墙
      for (const side of [-1, 1]) {
        const fx = ax + Math.cos(ry) * side * (width / 2 + 2.3), fz = az - Math.sin(ry) * side * (width / 2 + 2.3);
        const gy = terrain(fx, fz), h = 1.25;
        addBox(g, 0.6, h + 0.4, 7.5, stoneMat, fx, gy + h / 2 - 0.2, fz, ry, false);
      }
      // 揽胜亭（山脊观景亭）
      let rmax = -1e9, rmin = 1e9;
      for (let a = 0; a < 12; a++) for (const rr of [0, 3, 4.5]) {
        const h = terrain(RIDGE.x + Math.cos(a / 12 * TAU) * rr, RIDGE.z + Math.sin(a / 12 * TAU) * rr);
        if (h > rmax) rmax = h; if (h < rmin) rmin = h;
      }
      const ptop = rmax + 0.16, pierH = ptop - Math.min(rmin - 0.6, stairsTopY - 1.2);
      addCyl(g, 4.3, 4.5, pierH, 8, stoneCast, RIDGE.x, ptop - pierH / 2, RIDGE.z, true);
      addCyl(g, 4.5, 4.6, 0.22, 8, pale, RIDGE.x, ptop - 0.11, RIDGE.z, false);
      const pv = new THREE.Group(); pv.position.set(RIDGE.x, ptop, RIDGE.z); g.add(pv);
      const colH = 3.25, rr2 = 3.0;
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * TAU + Math.PI / 6, cx = Math.cos(a) * rr2, cz = Math.sin(a) * rr2;
        addCyl(pv, 0.19, 0.23, colH, 8, redWood, cx, colH / 2, cz, true);
        addCyl(pv, 0.3, 0.34, 0.3, 8, pale, cx, 0.15, cz, false);
      }
      for (let i = 0; i < 6; i++) {
        const a1 = (i / 6) * TAU + Math.PI / 6, a2 = ((i + 1) / 6) * TAU + Math.PI / 6;
        beamBetween(pv, Math.cos(a1) * rr2, colH - 0.12, Math.sin(a1) * rr2, Math.cos(a2) * rr2, colH - 0.12, Math.sin(a2) * rr2, 0.22, trimWood).castShadow = true;
        if (i % 2 === 0) beamBetween(pv, Math.cos(a1) * rr2, 0.85, Math.sin(a1) * rr2, Math.cos(a2) * rr2, 0.85, Math.sin(a2) * rr2, 0.13, wood);
      }
      const roof1 = new THREE.Mesh(new THREE.ConeGeometry(5.1, 1.9, 6), tileBlue);
      roof1.position.y = colH + 1.15; roof1.rotation.y = Math.PI / 6; roof1.castShadow = true; pv.add(roof1);
      const roof2 = new THREE.Mesh(new THREE.ConeGeometry(3.0, 1.35, 6), tileBlue);
      roof2.position.y = colH + 2.45; roof2.rotation.y = Math.PI / 6; roof2.castShadow = true; pv.add(roof2);
      addCyl(pv, 0.08, 0.22, 1.1, 6, gold, 0, colH + 3.55, 0, false);
    })();

    // ---------- 7. 芙蓉亭（湖东南岸，六柱重檐水榭亭） ----------
    const FURONG = { x: -3614, z: 580 };
    (function buildFurong() {
      let hmax = -1e9, hmin = 1e9;
      for (let a = 0; a < 16; a++) for (const rr of [0, 3, 4.8, 6.2]) {
        const h = terrain(FURONG.x + Math.cos(a / 12 * TAU) * rr, FURONG.z + Math.sin(a / 12 * TAU) * rr);
        if (h > hmax) hmax = h; if (h < hmin) hmin = h;
      }
      const top = Math.max(hmax + 0.18, WATER + 0.58), bot = Math.min(hmin - 0.5, WATER - 0.9);
      FURONG.top = top;
      addCyl(g, 4.8, 5.1, top - bot, 6, stoneCast, FURONG.x, (top + bot) / 2, FURONG.z, true);
      addCyl(g, 5.0, 5.15, 0.22, 6, pale, FURONG.x, top - 0.11, FURONG.z, false);
      const pv = new THREE.Group(); pv.position.set(FURONG.x, top, FURONG.z); g.add(pv);
      const colH = 3.5, rr = 3.25;
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * TAU + Math.PI / 6, cx = Math.cos(a) * rr, cz = Math.sin(a) * rr;
        addCyl(pv, 0.2, 0.24, colH, 8, redWood, cx, colH / 2, cz, true);
        addCyl(pv, 0.32, 0.36, 0.32, 8, pale, cx, 0.16, cz, false);
      }
      for (let i = 0; i < 6; i++) {
        const a1 = (i / 6) * TAU + Math.PI / 6, a2 = ((i + 1) / 6) * TAU + Math.PI / 6;
        beamBetween(pv, Math.cos(a1) * rr, colH - 0.12, Math.sin(a1) * rr, Math.cos(a2) * rr, colH - 0.12, Math.sin(a2) * rr, 0.24, trimWood).castShadow = true;
        if (i !== 1) {
          beamBetween(pv, Math.cos(a1) * rr, 0.92, Math.sin(a1) * rr, Math.cos(a2) * rr, 0.92, Math.sin(a2) * rr, 0.13, wood);
          beamBetween(pv, Math.cos(a1) * rr, 0.45, Math.sin(a1) * rr, Math.cos(a2) * rr, 0.45, Math.sin(a2) * rr, 0.1, wood);
        }
      }
      const roof1 = new THREE.Mesh(new THREE.ConeGeometry(5.6, 2.0, 6), tileBlue);
      roof1.position.y = colH + 1.12; roof1.rotation.y = Math.PI / 6; roof1.castShadow = true; pv.add(roof1);
      const roof2 = new THREE.Mesh(new THREE.ConeGeometry(3.4, 1.45, 6), tileBlue);
      roof2.position.y = colH + 2.5; roof2.rotation.y = Math.PI / 6; roof2.castShadow = true; pv.add(roof2);
      addCyl(pv, 0.08, 0.24, 1.15, 6, gold, 0, colH + 3.65, 0, false);
      const pl = signPlane('芙蓉亭', null, 2.3, 0.58, 'rgba(44,26,14,.96)', '#f4d17e');
      pl.position.set(0, colH - 0.55, 3.38); pv.add(pl);
    })();

    // ---------- 8. 山丘游乐区（转马 / 海盗船 / 大象梭梭板） ----------
    const RIDES = { carousel: [-3628, 498], pirate: [-3612, 535], elephant: [-3670, 620] };
    function platformFor(x, z, r) {
      let hmax = -1e9, hmin = 1e9;
      for (let a = 0; a < 16; a++) for (const rr of [0, r * 0.55, r, r + 1.4]) {
        const h = terrain(x + Math.cos(a / 16 * TAU) * rr, z + Math.sin(a / 16 * TAU) * rr);
        if (h > hmax) hmax = h; if (h < hmin) hmin = h;
      }
      const top = hmax + 0.16, bot = hmin - 0.6;
      addCyl(g, r, r + 0.25, top - bot, 20, stoneMat, x, (top + bot) / 2, z, false);
      addCyl(g, r + 0.05, r + 0.1, 0.16, 20, pale, x, top + 0.08, z, false);
      return top + 0.16;
    }
    (function buildCarousel() {
      const [x, z] = RIDES.carousel, y0 = platformFor(x, z, 6.3);
      RIDES.carouselTop = y0;
      const teal = lambert(0x3f8682), cream = lambert(0xe9dfc8);
      addCyl(g, 0.48, 0.58, 7.3, 10, gold, x, y0 + 3.65, z, true);
      const canopy = new THREE.Mesh(new THREE.ConeGeometry(5.7, 2.0, 12), teal);
      canopy.position.set(x, y0 + 7.15, z); canopy.castShadow = true; g.add(canopy);
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * TAU;
        beamBetween(g, x, y0 + 8.05, z, x + Math.cos(a) * 5.6, y0 + 6.2, z + Math.sin(a) * 5.6, 0.1, redWood);
        if (i % 3 === 0) { const b = new THREE.Mesh(new THREE.SphereGeometry(0.17, 6, 5), glowWarm); b.position.set(x + Math.cos(a) * 5.58, y0 + 6.14, z + Math.sin(a) * 5.58); g.add(b); }
      }
      const valance = new THREE.Mesh(new THREE.CylinderGeometry(5.7, 5.75, 0.55, 12, 1, true), openRed);
      valance.position.set(x, y0 + 5.97, z); g.add(valance);
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * TAU + 0.2, r = 3.5, hx = x + Math.cos(a) * r, hz = z + Math.sin(a) * r;
        addCyl(g, 0.055, 0.055, 4.1, 5, gold, hx, y0 + 3.85, hz, false);
        const body = addBox(g, 1.15, 0.5, 0.42, i % 2 ? cream : gold, hx - Math.sin(a) * 0.1, y0 + 2.6, hz + Math.cos(a) * 0.1, -a, false);
        addBox(g, 0.36, 0.62, 0.32, i % 2 ? cream : gold, hx + Math.cos(a) * 0.5 - Math.sin(a) * 0.1, y0 + 3.05, hz + Math.sin(a) * 0.5 + Math.cos(a) * 0.1, -a, false);
        body.castShadow = false;
      }
    })();
    (function buildPirate() {
      const [x, z] = RIDES.pirate;
      const ry = 0.35;
      let hmax = -1e9, hmin = 1e9;
      const cs = Math.cos(ry), sn = Math.sin(ry);
      for (const [lx, lz] of [[-6, -4], [6, -4], [6, 4], [-6, 4], [0, 0]]) {
        const h = terrain(x + lx * cs + lz * sn, z - lx * sn + lz * cs);
        if (h > hmax) hmax = h; if (h < hmin) hmin = h;
      }
      const top = hmax + 0.18, bot = hmin - 0.45;
      addBox(g, 12, top - bot, 8, stoneMat, x, (top + bot) / 2, z, ry, false);
      const fr = new THREE.Group(); fr.position.set(x, top, z); fr.rotation.y = ry; g.add(fr);
      const hullMat = lambert(0x8a3b2e), deckMat = plank, steel = lambert(0xd0d3d6);
      const pivotY = 7.0;
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) beamBetween(fr, sx * 2.5, 0, sz * 3.0, sx * 2.5, pivotY, 0, 0.32, steel).castShadow = true;
        beamBetween(fr, sx * 2.5, 2.4, -1.9, sx * 2.5, 2.4, 1.9, 0.2, steel);
      }
      beamBetween(fr, -2.5, pivotY, 0, 2.5, pivotY, 0, 0.24, steel).castShadow = true;
      const ship = new THREE.Group(); ship.position.set(0, pivotY, 0); ship.rotation.x = 0.3; fr.add(ship);
      const hull = addBox(ship, 2.5, 1.5, 9.0, hullMat, 0, 0, 0, 0, true);
      hull.receiveShadow = true;
      for (const sz of [-1, 1]) {
        const cone = new THREE.Mesh(new THREE.ConeGeometry(1.22, 2.3, 8), hullMat);
        cone.rotation.x = sz * Math.PI / 2; cone.position.set(0, 0, sz * 5.55); cone.castShadow = true; ship.add(cone);
      }
      addBox(ship, 2.1, 0.16, 8.2, deckMat, 0, 0.82, 0, 0, false);
      for (const sz of [-2.6, 0, 2.6]) addBox(ship, 2.25, 0.55, 0.16, trimWood, 0, 1.12, sz, 0, false);
      addCyl(ship, 0.1, 0.15, 4.8, 6, wood, 0, 3.2, 0, true);
      addBox(ship, 2.2, 0.1, 0.1, wood, 0, 4.55, 0, 0, false);
      addBox(ship, 0.9, 0.5, 0.05, redWood, 0.45, 4.55, 0, 0, false);
      RIDES.pirateTop = top;
    })();
    (function buildElephant() {
      const [x, z] = RIDES.elephant, ry = 0.15;
      let hmax = -1e9, hmin = 1e9;
      for (let a = 0; a < 16; a++) for (const rr of [0, 2.5, 4.5, 6.2]) {
        const h = terrain(x + Math.cos(a / 16 * TAU) * rr, z + Math.sin(a / 16 * TAU) * rr);
        if (h > hmax) hmax = h; if (h < hmin) hmin = h;
      }
      const top = hmax + 0.16, bot = hmin - 0.55;
      addCyl(g, 4.8, 5.1, top - bot, 16, stoneMat, x, (top + bot) / 2, z, false);
      const e = new THREE.Group(); e.position.set(x, 0, z); e.rotation.y = ry; g.add(e);
      const whiteC = lambert(0xe9e3d4), pinkC = lambert(0xd8b2aa), dark = lambert(0x24262a);
      const sphere = (rx, ryScale, rz, mat, px, py, pz) => { const m = new THREE.Mesh(new THREE.SphereGeometry(1, 12, 9), mat); m.scale.set(rx, ryScale, rz); m.position.set(px, py, pz); m.castShadow = true; e.add(m); return m; };
      sphere(2.7, 2.35, 3.2, whiteC, 0, top + 3.15, 0);
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) addCyl(e, 0.62, 0.74, 2.9, 9, whiteC, sx * 1.35, top + 1.45, sz * 1.85, true);
      sphere(1.62, 1.68, 1.62, whiteC, 0, top + 4.35, 2.85);
      for (const sx of [-1, 1]) {
        const ear = new THREE.Mesh(new THREE.CylinderGeometry(1.35, 1.35, 0.2, 12), pinkC);
        ear.rotation.z = Math.PI / 2; ear.position.set(sx * 1.68, top + 4.55, 2.55); ear.castShadow = true; e.add(ear);
        const eye = new THREE.Mesh(new THREE.SphereGeometry(0.16, 7, 6), dark); eye.position.set(sx * 0.52, top + 4.88, 4.28); e.add(eye);
      }
      // 象鼻滑道：从头部斜落到前场地面
      const endLx = Math.sin(ry) * 11.8, endLz = Math.cos(ry) * 11.8;
      const endY = terrain(x + endLx, z + endLz) + 0.28;
      cylBetween(e, 0, top + 4.05, 4.15, 0, top + 2.55, 6.55, 0.74, 0.72, whiteC, 9).castShadow = true;
      cylBetween(e, 0, top + 2.55, 6.55, 0, top + 1.25, 9.0, 0.72, 0.68, whiteC, 9).castShadow = true;
      cylBetween(e, 0, top + 1.25, 9.0, 0, endY + 0.42, 11.8, 0.68, 0.78, whiteC, 9).castShadow = true;
      for (const sx of [-1, 1]) {
        beamBetween(e, sx * 0.72, top + 1.55, 8.9, sx * 0.82, endY + 0.95, 11.6, 0.13, pinkC);
      }
      RIDES.elephantTop = top;
      RIDES.elephantEnd = [x + endLx, z + endLz];
    })();

    // ---------- 9. 游船码头（北端、南端）与游船 ----------
    const DOCKS = { north: { a: [-3771, 491], b: [-3784, 491] }, south: { a: [-3610, 591.2], b: [-3628, 585.5] } };
    function buildDock(dk) {
      const [ax, az] = dk.a, [bx, bz] = dk.b;
      const dx = bx - ax, dz = bz - az, len = Math.hypot(dx, dz), mx = (ax + bx) / 2, mz = (az + bz) / 2;
      const fr = frameFromX(g, mx, mz, dx / len, dz / len, 0);
      const deckY = TOPY - 0.06, width = 2.5;
      addBox(fr, len, 0.18, width, plank, 0, deckY - 0.09, 0, 0, true);
      for (const sx of [-1, 1]) addBox(fr, len, 0.16, 0.14, wood, 0, deckY + 0.08, sx * (width / 2 - 0.07), 0, false);
      const nPost = Math.max(3, Math.round(len / 3.2));
      for (let i = 0; i <= nPost; i++) {
        const lx = -len / 2 + len * i / nPost;
        for (const sz of [-1, 1]) {
          const pz = sz * (width / 2 - 0.14);
          addCyl(fr, 0.14, 0.18, 1.75, 6, wood, lx, deckY + 0.55, pz, false);
          if (i > 0 && i < nPost) addCyl(fr, 0.08, 0.1, 1.05, 6, wood, lx, deckY + 0.55, pz, false);
        }
      }
      return deckY;
    }
    buildDock(DOCKS.north); buildDock(DOCKS.south);
    function addBoat(x, z, yaw, col, roof) {
      const b = new THREE.Group(); b.position.set(x, WATER + 0.14, z); b.rotation.y = yaw; g.add(b);
      const hull = new THREE.Mesh(new THREE.CylinderGeometry(0.98, 0.64, 3.8, 8, 1), col);
      hull.rotation.x = Math.PI / 2; hull.scale.set(1, 1, 0.46); hull.position.y = 0.15; hull.castShadow = true; b.add(hull);
      addBox(b, 1.3, 0.1, 0.36, plank, 0, 0.36, -0.55, 0, false);
      addBox(b, 1.3, 0.1, 0.36, plank, 0, 0.36, 0.55, 0, false);
      if (roof) {
        const r = new THREE.Mesh(new THREE.CylinderGeometry(1.05, 1.05, 1.7, 8, 1, true), openWood);
        r.rotation.x = Math.PI / 2; r.scale.set(1, 1, 0.45); r.position.set(0, 1.05, 0); b.add(r);
        for (const sz of [-0.82, 0.82]) for (const sx of [-0.8, 0.8]) addCyl(b, 0.045, 0.05, 0.85, 5, wood, sx, 0.72, sz, false);
      }
    }
    addBoat(-3779, 489.5, 0.4, white, false);
    addBoat(-3781, 492.8, -0.3, lambert(0x3f6f96), true);
    addBoat(-3777, 494.2, 1.0, lambert(0xb54a3c), false);
    addBoat(-3620, 589.0, 0.9, white, true);
    addBoat(-3624, 587.0, 1.4, lambert(0x4c7d69), false);
    addBoat(-3621, 592.0, 0.5, lambert(0xd0a23e), true);

    // ---------- 10. 四门入口（北门道生灏主牌楼；东/南/西为次级门） ----------
    const GATES = [
      { x: -3760, z: 236, ry: 0, kind: 'main', label: '彩灯公园', sub: '道生灏大门 · 自贡彩灯公园' },
      { x: -3604, z: 514, ry: -Math.PI / 2, kind: 'sub', label: '东方广场', sub: null },
      { x: -3703, z: 680, ry: Math.PI, kind: 'sub', label: '灯杆坝', sub: null },
      { x: -3924, z: 390, ry: Math.PI / 2, kind: 'sub', label: '石塔上', sub: null },
    ];
    for (const gt of GATES) {
      let hmax = -1e9, hmin = 1e9;
      for (let a = 0; a < 12; a++) for (const rr of [0, 4, 7]) {
        const h = terrain(gt.x + Math.cos(a / 12 * TAU) * rr, gt.z + Math.sin(a / 12 * TAU) * rr);
        if (h > hmax) hmax = h; if (h < hmin) hmin = h;
      }
      const top = hmax + 0.22, bot = hmin - 0.45;
      const fr = new THREE.Group(); fr.position.set(gt.x, top, gt.z); fr.rotation.y = gt.ry; g.add(fr);
      const main = gt.kind === 'main';
      const span = main ? 14.2 : 8.6, depth = main ? 3.2 : 2.5;
      addBox(fr, span + 2, top - bot, depth, stoneMat, 0, -(top - bot) / 2, 0, 0, false);
      addBox(fr, span + 0.8, 0.24, depth - 0.4, pale, 0, 0.12, 0, 0, false);
      const colXs = main ? [-6.2, -2.7, 2.7, 6.2] : [-3.5, 3.5];
      const colH = main ? 6.2 : 4.9;
      for (const cx of colXs) {
        addCyl(fr, main ? 0.34 : 0.28, main ? 0.38 : 0.32, colH, 10, redWood, cx, colH / 2, 0, true);
        addCyl(fr, 0.52, 0.58, 0.42, 8, pale, cx, 0.21, 0, false);
      }
      if (main) {
        addBox(fr, span + 0.4, 0.62, 0.56, redWood, 0, colH - 0.35, 0, 0, true);
        addBox(fr, 8.6, 0.5, 0.5, redWood, 0, colH - 1.15, 0, 0, true);
        for (const cx of [-4.45, 4.45]) addBox(fr, 0.5, 0.85, 0.52, gold, cx, colH - 1.1, 0, 0, false);
        const roof = makeChineseRoof(13.8, 3.0, 1.65, tileBlue, trimWood, { corner: 0.85, ridge: 0.55 });
        roof.position.set(0, colH + 0.32, 0); castAll(roof); fr.add(roof);
        const yawPlaque = signPlane(gt.label, gt.sub, 5.8, 1.45, 'rgba(34,18,12,.96)', '#f3cf7a');
        yawPlaque.position.set(0, colH - 0.35, 0.34); fr.add(yawPlaque);
      } else {
        addBox(fr, span + 0.2, 0.46, 0.44, redWood, 0, colH - 0.25, 0, 0, true);
        const roof = makeChineseRoof(8.4, 2.25, 1.15, tileBlue, trimWood, { corner: 0.6, ridge: 0.55 });
        roof.position.set(0, colH + 0.25, 0); castAll(roof); fr.add(roof);
        const plaque = signPlane(gt.label, gt.sub, 3.5, 0.88, 'rgba(34,18,12,.96)', '#f3cf7a');
        plaque.position.set(0, colH - 0.25, 0.27); fr.add(plaque);
      }
    }

    // ---------- 11. 园路网络（terrainHi 贴地石径） ----------
    const PATHS = [
      { name: '北山步道', w: 2.5, pts: [[-3760, 240], [-3772, 258], [-3790, 282], [-3802, 315], [-3818, 340], [-3808, 356], [-3782, 365], [-3762, 370]] },
      { name: '广场-纪念塔', w: 2.8, pts: [[-3791, 447], [-3811, 442], [-3820, 438]] },
      { name: '广场-石阶脚', w: 2.6, pts: [[-3760, 436], [-3748, 418], [-3745, 406]] },
      { name: '广场-廊桥北', w: 2.5, pts: [[-3772, 470], [-3764, 484], [-3758, 496]] },
      { name: '广场-游乐区', w: 2.6, pts: [[-3747, 459], [-3715, 472], [-3680, 485], [-3650, 494], [-3632, 497]] },
      { name: '广场-灯塔', w: 2.4, pts: [[-3752, 443], [-3742, 434], [-3737, 431]] },
      { name: '灯塔-游乐区', w: 2.4, pts: [[-3728, 436], [-3698, 448], [-3668, 464], [-3645, 480], [-3632, 495]] },
      { name: '东门-转马', w: 2.3, pts: [[-3604, 514], [-3612, 508], [-3622, 502], [-3628, 497]] },
      { name: '廊桥西-博物馆', w: 2.6, pts: [[-3782.5, 542.6], [-3794, 556], [-3804, 572], [-3814, 588], [-3810, 595], [-3792, 595]] },
      { name: '广场-石桥东', w: 2.6, pts: [[-3747, 461], [-3720, 478], [-3695, 498], [-3678, 518], [-3667.5, 540]] },
      { name: '石桥西-大象', w: 2.5, pts: [[-3692.7, 588.9], [-3688, 600], [-3679, 612], [-3671, 619]] },
      { name: '大象-南门', w: 2.5, pts: [[-3671, 621], [-3676, 636], [-3689, 654], [-3703, 678]] },
      { name: '转马-海盗船', w: 2.4, pts: [[-3628, 499], [-3614, 516], [-3604, 530], [-3612, 536]] },
      { name: '海盗船-芙蓉亭', w: 2.4, pts: [[-3612, 536], [-3603, 550], [-3602, 564], [-3606, 574], [-3610, 577]] },
      { name: '芙蓉亭-石桥东', w: 2.4, pts: [[-3610, 575], [-3602, 566], [-3600, 552], [-3612, 549], [-3640, 543], [-3667, 541]] },
      { name: '西门-纪念塔', w: 2.5, pts: [[-3924, 390], [-3912, 402], [-3892, 417], [-3868, 430], [-3844, 435]] },
      { name: '博物馆-南门', w: 2.4, pts: [[-3740, 646], [-3722, 660], [-3708, 675]] },
    ];
    function buildPath(def) {
      const pts = densify(def.pts, 3.0), n = pts.length, w = def.w, Lp = [], Rp = [], cum = [0];
      for (let i = 0; i < n; i++) {
        const p = pts[i], pp = pts[Math.max(0, i - 1)], pn = pts[Math.min(n - 1, i + 1)];
        let tx = pn[0] - pp[0], tz = pn[1] - pp[1]; const tl = Math.hypot(tx, tz) || 1; tx /= tl; tz /= tl;
        const sx = -tz * w / 2, sz = tx * w / 2;
        Lp.push([p[0] + sx, terrain(p[0] + sx, p[1] + sz) + 0.16, p[1] + sz]);
        Rp.push([p[0] - sx, terrain(p[0] - sx, p[1] - sz) + 0.16, p[1] - sz]);
        if (i < n - 1) cum.push(cum[i] + Math.hypot(pts[i + 1][0] - p[0], pts[i + 1][1] - p[1]));
      }
      const pos = [], uv = [], vs = w * 0.42;
      for (let i = 0; i < n - 1; i++) {
        const u0 = cum[i] * 0.42, u1 = cum[i + 1] * 0.42;
        const L0 = Lp[i], L1 = Lp[i + 1], R0 = Rp[i], R1 = Rp[i + 1];
        pos.push(...L0, ...L1, ...R0, ...L1, ...R1, ...R0);
        uv.push(u0, 0, u1, 0, u0, vs, u1, 0, u1, vs, u0, vs);
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      geo.computeVertexNormals();
      const m = new THREE.Mesh(geo, pathMat); m.receiveShadow = true; g.add(m);
    }
    for (const def of PATHS) buildPath(def);

    // ---------- 12. 环湖垂柳 / 园内乔木 / 路灯 / 坐凳 ----------
    let seed = 20261226;
    const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
    const bld = { x0: -3683, x1: -3668, z0: 409, z1: 426 };
    const bridgeSegs = [
      [[cBridge.center[0] + AX.nx * cBridge.half, cBridge.center[1] + AX.nz * cBridge.half], [cBridge.center[0] - AX.nx * cBridge.half, cBridge.center[1] - AX.nz * cBridge.half]],
      [[sBridge.center[0] + AX.nx * sBridge.half, sBridge.center[1] + AX.nz * sBridge.half], [sBridge.center[0] - AX.nx * sBridge.half, sBridge.center[1] - AX.nz * sBridge.half]],
      [DOCKS.north.a, DOCKS.north.b], [DOCKS.south.a, DOCKS.south.b],
      [STAIR.a, STAIR.b], [RIDES.elephant, RIDES.elephantEnd || RIDES.elephant],
    ];
    const ptsAvoid = [
      [MON.x, MON.z, 15.5], [FURONG.x, FURONG.z, 8.5], [RIDGE.x, RIDGE.z, 8.5], [RIDES.carousel[0], RIDES.carousel[1], 8.5],
      [RIDES.pirate[0], RIDES.pirate[1], 9.5], [-3736, 429, 11], [-3772, 451, 25], [-3759, 623, 35],
    ];
    for (const gt of GATES) ptsAvoid.push([gt.x, gt.z, 9]);
    function pathDist(x, z) {
      let d = 1e9;
      for (const def of PATHS) { const p = def.pts; for (let i = 0; i + 1 < p.length; i++) d = Math.min(d, segDist(x, z, p[i], p[i + 1])); }
      return d;
    }
    const roadSegs = [];
    for (const rd of DATA.roads || []) {
      const p = rd.p || [], hw = (rd.w || 6) / 2 + 1.4;
      for (let i = 0; i + 3 < p.length; i += 2) {
        if (Math.max(p[i], p[i + 2]) < -3960 || Math.min(p[i], p[i + 2]) > -3540 || Math.max(p[i + 1], p[i + 3]) < 210 || Math.min(p[i + 1], p[i + 3]) > 710) continue;
        roadSegs.push([p[i], p[i + 1], p[i + 2], p[i + 3], hw]);
      }
    }
    function roadClear(x, z) {
      let d = 1e9;
      for (const s of roadSegs) d = Math.min(d, segDist(x, z, [s[0], s[1]], [s[2], s[3]]) - s[4]);
      return d;
    }
    function clearForTree(x, z, will) {
      if (!pointInRing(x, z, parkRing) || distToRing(x, z, parkRing) < 4.0) return false;
      if (pointInRing(x, z, lakeRaw) || distToRing(x, z, lakeRaw) < (will ? 8.8 : 10.4)) return false;
      if (x > bld.x0 - 8 && x < bld.x1 + 8 && z > bld.z0 - 8 && z < bld.z1 + 8) return false;
      if (roadClear(x, z) < (will ? -0.2 : 2.8)) return false;
      for (const s of bridgeSegs) if (segDist(x, z, s[0], s[1]) < 9.0) return false;
      for (const p of ptsAvoid) if (Math.hypot(x - p[0], z - p[1]) < p[2]) return false;
      if (pathDist(x, z) < (will ? 3.8 : 3.4)) return false;
      return true;
    }
    const treePts = [];
    function addWillow(x, z) {
      treePts.push([x, z]);
      const y = terrain(x, z), h = 5.0 + rnd() * 1.6;
      addCyl(g, 0.24, 0.44, h, 6, trunkCol, x, y + h / 2, z, false);
      const crown = new THREE.Mesh(new THREE.SphereGeometry(1, 9, 7), rnd() > 0.5 ? willowA : willowB);
      crown.scale.set(2.9 + rnd() * 0.7, 2.2 + rnd() * 0.5, 2.9 + rnd() * 0.7); crown.position.set(x, y + h + 0.55, z); g.add(crown);
      for (let k = 0; k < 5; k++) {
        const a = (k / 5) * TAU + rnd() * 1.2, r = 1.8 + rnd() * 0.7;
        const st = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.16, 2.9, 5), k % 2 ? willowA : willowB);
        st.position.set(x + Math.cos(a) * r, y + h - 0.92, z + Math.sin(a) * r); g.add(st);
      }
    }
    function addTree(x, z) {
      treePts.push([x, z]);
      const y = terrain(x, z), h = 4.6 + rnd() * 3.0;
      addCyl(g, 0.2, 0.38, h, 6, trunkCol, x, y + h / 2, z, false);
      const m = [leafA, leafB, leafC][Math.floor(rnd() * 3)];
      const c1 = new THREE.Mesh(new THREE.SphereGeometry(1, 8, 6), m);
      c1.scale.set(2.6 + rnd() * 0.9, 2.2 + rnd() * 0.6, 2.6 + rnd() * 0.9); c1.position.set(x, y + h + 0.8, z); g.add(c1);
      const c2 = new THREE.Mesh(new THREE.SphereGeometry(1, 7, 5), rnd() > 0.5 ? leafB : leafC);
      c2.scale.set(1.8 + rnd() * 0.5, 1.6 + rnd() * 0.4, 1.8 + rnd() * 0.5);
      c2.position.set(x + (rnd() - 0.5) * 2.2, y + h + 1.7, z + (rnd() - 0.5) * 2.2); g.add(c2);
    }
    const willowRing = offsetRingClosed(lakeRing, 10.4);
    let willows = 0;
    for (const p of resampleRing(willowRing, 19.5, 6)) {
      if (willows >= 34) break;
      if (clearForTree(p[0], p[1], true)) { addWillow(p[0], p[1]); willows++; }
    }
    let trees = 0, tries = 0;
    while (trees < 46 && tries < 1600) {
      tries++;
      const x = -3922 + rnd() * 350, z = 248 + rnd() * 440;
      if (!clearForTree(x, z, false)) continue;
      if (treePts.some((q) => Math.hypot(q[0] - x, q[1] - z) < 6.5)) continue;
      addTree(x, z); trees++;
    }
    // 园灯
    function addLamp(x, z, baseY) {
      addCyl(g, 0.07, 0.11, 3.15, 6, darkIron, x, baseY + 1.575, z, false);
      addBox(g, 0.4, 0.1, 0.4, darkIron, x, baseY + 3.18, z, 0, false);
      addBox(g, 0.36, 0.42, 0.36, darkIron, x, baseY + 3.42, z, 0, false);
      const bulb = box(0.24, 0.28, 0.24, glowWarm, x, baseY + 3.42, z); g.add(bulb);
      addBox(g, 0.44, 0.1, 0.44, darkIron, x, baseY + 3.66, z, 0, false);
    }
    let lamps = 0;
    const lampPts = [];
    for (const p of resampleRing(offsetRingClosed(lakeRing, 2.9), 31, 9)) {
      let ok = true;
      if (roadClear(p[0], p[1]) < 1.2) ok = false;
      for (const s of bridgeSegs.slice(0, 4)) if (segDist(p[0], p[1], s[0], s[1]) < 5.0) { ok = false; break; }
      if (!ok) continue;
      addLamp(p[0], p[1], TOPY + 0.02); lampPts.push([p[0], p[1]]); lamps++;
    }
    for (const def of PATHS) {
      for (const p of resampleLine(def.pts, 34, 12)) {
        if (distToRing(p[0], p[1], lakeRaw) < 11.5) continue;
        if (roadClear(p[0], p[1]) < 1.2) continue;
        if (lampPts.some((q) => Math.hypot(q[0] - p[0], q[1] - p[1]) < 8)) continue;
        if (Math.hypot(p[0] + 3772, p[1] - 451) < 22 || Math.hypot(p[0] + 3830, p[1] - 434) < 13 || Math.hypot(p[0] + 3736, p[1] - 429) < 9) continue;
        if (GATES.some((gt) => Math.hypot(p[0] - gt.x, p[1] - gt.z) < 7)) continue;
        addLamp(p[0], p[1], terrain(p[0], p[1]) + 0.05); lampPts.push([p[0], p[1]]); lamps++;
      }
    }
    // 坐凳（环湖步道外缘，面向湖心）
    let benches = 0;
    const lakeC = polyCentroid(lakeRaw);
    for (const p of resampleRing(offsetRingClosed(lakeRing, 2.85), 32, 27)) {
      if (benches >= 10) break;
      if (lampPts.some((q) => Math.hypot(q[0] - p[0], q[1] - p[1]) < 3.0)) continue;
      if (roadClear(p[0], p[1]) < -0.8) continue;
      let ok = true;
      for (const s of bridgeSegs.slice(0, 4)) if (segDist(p[0], p[1], s[0], s[1]) < 4.5) { ok = false; break; }
      if (!ok) continue;
      let ix = lakeC[0] - p[0], iz = lakeC[1] - p[1]; const il = Math.hypot(ix, iz) || 1; ix /= il; iz /= il;
      const yaw = Math.atan2(ix, iz);
      const fr = new THREE.Group(); fr.position.set(p[0], TOPY + 0.02, p[1]); fr.rotation.y = yaw; g.add(fr);
      addBox(fr, 1.85, 0.1, 0.46, plank, 0, 0.47, 0, 0, false);
      addBox(fr, 1.85, 0.42, 0.1, plank, 0, 0.76, -0.24, 0, false).rotation.x = -0.12;
      for (const sx of [-0.72, 0.72]) addBox(fr, 0.16, 0.42, 0.42, pale, sx, 0.21, 0, 0, false);
      benches++;
    }

    // ---------- 合批入场景（按材质归并；纯色再按 castShadow 归并成顶点色） ----------
    const st0 = mergeStaticGroup(g);
    const st1 = mergeColorLambert(g);
    g.updateMatrixWorld(true);
    getScene().add(g);
    // 并入地标组清单，让 B4 material-id 的 LANDMARK 标签覆盖整园（不参与 addLandmarkBase 台基/门禁口径）
    if (typeof getLandmarkGroups === 'function') getLandmarkGroups().push({ lm, group: g });
    g.userData.zgCaidengPark = {
      waterY: +WATER.toFixed(2), quayTop: +TOPY.toFixed(2),
      corridor: { x: +cBridge.center[0].toFixed(1), z: +cBridge.center[1].toFixed(1), span: +cBridge.width.toFixed(1), len: +(cBridge.half * 2).toFixed(1), deckY: +cBridge.deckY.toFixed(2) },
      archBridge: { x: +sBridge.center[0].toFixed(1), z: +sBridge.center[1].toFixed(1), span: +sBridge.width.toFixed(1), len: +(sBridge.half * 2).toFixed(1), centerDeckY: +sBridge.deckY(0).toFixed(2) },
      monument: { x: MON.x, z: MON.z, height: MON.height }, furong: { x: FURONG.x, z: FURONG.z, top: +(FURONG.top || 0).toFixed(2) },
      stair: { steps: 100, topY: +stairsTopY.toFixed(2) }, rides: RIDES, willows, trees, lamps, benches,
      merged: { static: st0.merged, color: st1.merged },
    };
    if (typeof window !== 'undefined') window.__zgCaidengPark = g.userData.zgCaidengPark;
  }

  return { buildCaidengPark };
}
