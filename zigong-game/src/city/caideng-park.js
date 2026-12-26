// C3-A R38 彩灯公园精修（卫星 Esri z18 配准 + 百度街景 2015-05 + DEM 复核）
// 坐标口径：卫星像素→世界 WGS84/OSM 投影，已扣除 Esri 影像相对 OSM 的平移偏差（pixel→world: x=-3999+0.375*px, z=206+0.3515625*py）。
// 依据：refs/C3_彩灯公园/卫星_EsriWorldImagery_z18_彩灯公园.png、街景 01~05 组、参考数据索引.md；
// 湖面轮廓按卫星水岸线重描（37 点，面积 5286 m²），替代原 OSM 偏胖轮廓；驳岸按街景红砂岩条石 + 深灰石板 + 红砖石栏建模。
// 真实构件：跨湖石拱廊桥（N-S，约29m，绿琉璃瓦/红柱/单石拱）、东池东北岸水榭长廊（约55m）、南岸临水红墙蓝灰顶水榭、
// 解放纪念塔（红褐弧形花坛台阶+灰石基座+深灰碑身）、同心圆花园、北入口“自贡彩灯公园”红柱白墙灰瓦门楼+宽石阶、售票处/蜡像馆、北侧方形花坛园。
// 不采用任何未经卫星/街景证实的旧构件（原三孔石拱桥/50m木构风雨长廊/白色方尖碑/100级北山石阶/转马海盗船大象/芙蓉亭/四门/游船均移除，见清单）。
export function createCaidengPark(ctx) {
  const { THREE, DATA, TAU, terrSample, waterYFor, makeCanvas, makeChineseRoof, signPlane, lambert, box, cyl, basicGlow, lmTexMat, getScene, getLandmarkGroups, mergeStaticGroup, mergeColorLambert, terrainMeshY } = ctx;

  function buildCaidengPark(lm) {
    const g = new THREE.Group();
    g.name = 'caideng-park';

    // ---------- 基础工具 ----------
    const ringFrom = (p) => { const r = []; for (let i = 0; i + 1 < p.length; i += 2) r.push([p[i], p[i + 1]]); return r; };
    const polyArea = (r) => { let a = 0; for (let i = 0, j = r.length - 1; i < r.length; j = i++) a += r[j][0] * r[i][1] - r[i][0] * r[j][1]; return a / 2; };
    const ensureCCW = (r) => (polyArea(r) < 0 ? r.slice().reverse() : r);
    const polyCentroid = (r) => { let x = 0, z = 0; for (const p of r) { x += p[0]; z += p[1]; } const n = r.length || 1; return [x / n, z / n]; };
    function subdivideRing(r, maxLen) {
      const out = [];
      for (let i = 0; i < r.length; i++) {
        const a = r[i], b = r[(i + 1) % r.length], n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / maxLen));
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
    function distToLine(x, z, pts) { let d = 1e9; for (let i = 0; i + 1 < pts.length; i++) d = Math.min(d, segDist(x, z, pts[i], pts[i + 1])); return d; }
    function distToRing(x, z, r) { let d = 1e9; for (let i = 0; i < r.length; i++) d = Math.min(d, segDist(x, z, r[i], r[(i + 1) % r.length])); return d; }
    function terrain(x, z) { return terrainMeshY ? terrainMeshY(x, z) : terrSample(x, z); }
    function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
    let _texSeed = 20261239; function trand() { _texSeed = (_texSeed * 1664525 + 1013904223) >>> 0; return _texSeed / 4294967296; }
    function rng(seed) { let s = seed >>> 0; return function () { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }

    // 湖面：按 37 点卫星重描轮廓匹配（原 OSM 10475 m² 改为 5286 m²）
    let lakePoly = null, lakeRaw = null;
    for (const w of DATA.water || []) {
      const r = ringFrom(w.p || []);
      if (r.length < 20) continue;
      const c = polyCentroid(r);
      if (Math.hypot(c[0] + 3739, c[1] - 529) < 30 && r.length >= 30) { lakePoly = w; lakeRaw = ensureCCW(r); break; }
    }
    if (!lakePoly) { console.warn('[caideng-park] 未找到彩灯公园湖面多边形，跳过整园精修'); return; }
    // R39：真实 OSM 公园多边形（106,831 m²）作为林冠/地被分块边界
    let parkRing = null, parkArea = 0;
    for (const p of DATA.parks || []) {
      const r = ringFrom(p.p || []); if (r.length < 4) continue;
      const a = Math.abs(polyArea(r));
      if (a > parkArea && pointInRing(-3739, 529, r)) { parkArea = a; parkRing = ensureCCW(r); }
    }
    if (!parkRing) parkRing = ensureCCW([[-3910, 435], [-3860, 400], [-3800, 365], [-3740, 350], [-3735, 400], [-3680, 455], [-3645, 520], [-3645, 590], [-3720, 635], [-3800, 630], [-3885, 570], [-3900, 500]]);
    const WATER = waterYFor(lakePoly);
    const TOPY = WATER + 1.35;   // 街景 04：红砂岩驳岸高出水面约 1.5~2.0 m；DEM 岸区已被压平至 40.9，取 1.35 m 折中并做外坡裙衔接
    const lakeRing = subdivideRing(lakeRaw, 4.8);
    const quayW = 3.2, skirtW = 6.4;
    const quayOut = offsetRingClosed(lakeRing, quayW);
    const skirtOut = offsetRingClosed(lakeRing, skirtW);

    // ---------- 程序化材质（全部 CanvasTexture，无外部贴图，单文件离线） ----------
    function makeTex(draw, w, h) {
      const c = makeCanvas(w || 128, h || 128), x = c.getContext('2d');
      draw(x, w || 128, h || 128);
      const t = new THREE.CanvasTexture(c);
      t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4;
      return t;
    }
    function speckle(x, W, H, n, base, v) {
      for (let i = 0; i < n; i++) { const g = base + (trand() * v - v / 2) | 0; x.fillStyle = `rgba(${g},${g},${g - 4},${0.10 + trand() * 0.16})`; x.fillRect(trand() * W, trand() * H, 1 + trand() * 4, 1 + trand() * 3); }
    }
    // 红褐色园路（含两侧红砖收边）——strip 材质，v=0..1 跨路宽
    const redPathTex = makeTex((x, W, H) => {
      x.fillStyle = '#8b4b39'; x.fillRect(0, 0, W, H);
      for (let r = 0; r < 16; r++) {
        const y = r * 8;
        x.fillStyle = r % 2 ? '#94513c' : '#834434'; x.fillRect(0, y, W, 8);
        x.strokeStyle = 'rgba(66,34,26,.55)'; x.lineWidth = 1; x.beginPath(); x.moveTo(0, y + 0.5); x.lineTo(W, y + 0.5); x.stroke();
        for (let cx2 = (r % 2) * 8; cx2 < W; cx2 += 16) { x.beginPath(); x.moveTo(cx2, y); x.lineTo(cx2, y + 8); x.stroke(); }
      }
      speckle(x, W, H, 350, 128, 80);
      // 两侧砖红收边
      x.fillStyle = '#a45a44'; x.fillRect(0, 0, 13, H); x.fillRect(W - 13, 0, 13, H);
      x.strokeStyle = 'rgba(60,28,22,.75)'; x.lineWidth = 2; x.beginPath(); x.moveTo(13, 0); x.lineTo(13, H); x.moveTo(W - 13, 0); x.lineTo(W - 13, H); x.stroke();
      for (let y = 0; y < H; y += 16) { x.beginPath(); x.moveTo(0, y); x.lineTo(13, y); x.moveTo(W - 13, y); x.lineTo(W, y); x.stroke(); }
    });
    // 深灰蓝石板（quay / 环湖步道）
    const slateTex = makeTex((x, W, H) => {
      x.fillStyle = '#4e5b62'; x.fillRect(0, 0, W, H);
      for (let r = 0; r < 8; r++) {
        const y = r * 16; x.fillStyle = r % 2 ? '#526068' : '#48555c'; x.fillRect(0, y, W, 16);
        x.strokeStyle = 'rgba(28,32,36,.55)'; x.lineWidth = 1.2; x.beginPath(); x.moveTo(0, y + 0.5); x.lineTo(W, y + 0.5); x.stroke();
        for (let cx2 = (r % 2) * 16; cx2 < W; cx2 += 32) { x.beginPath(); x.moveTo(cx2, y); x.lineTo(cx2, y + 16); x.stroke(); }
      }
      speckle(x, W, H, 300, 112, 70);
    });
    // 浅米色方砖广场（含砖缝与颗粒）
    const beigeTex = makeTex((x, W, H) => {
      x.fillStyle = '#7e7362'; x.fillRect(0, 0, W, H);
      for (let j = 0; j < 8; j++) for (let i = 0; i < 8; i++) {
        const k = 116 + ((i * 7 + j * 13) % 5) * 4; x.fillStyle = `rgb(${k},${k - 8},${k - 24})`; x.fillRect(i * 32 + 1, j * 32 + 1, 30, 30);
      }
      x.strokeStyle = 'rgba(96,86,70,.42)'; x.lineWidth = 1.4;
      for (let k = 0; k <= 8; k++) { x.beginPath(); x.moveTo(k * 32, 0); x.lineTo(k * 32, H); x.moveTo(0, k * 32); x.lineTo(W, k * 32); x.stroke(); }
      speckle(x, W, H, 420, 170, 80);
    });
    // 红砖带（广场嵌带 / 花坛压顶）
    const brickTex = makeTex((x, W, H) => {
      x.fillStyle = '#9e4d3b'; x.fillRect(0, 0, W, H);
      for (let r = 0; r < 16; r++) {
        const y = r * 8; x.fillStyle = r % 2 ? '#a85440' : '#924535'; x.fillRect(0, y, W, 8);
        x.strokeStyle = 'rgba(214,198,176,.35)'; x.lineWidth = 1; x.beginPath(); x.moveTo(0, y + 0.5); x.lineTo(W, y + 0.5); x.stroke();
        for (let cx2 = (r % 2) * 16; cx2 < W; cx2 += 32) { x.beginPath(); x.moveTo(cx2, y); x.lineTo(cx2, y + 8); x.stroke(); }
      }
      speckle(x, W, H, 220, 120, 70);
    });
    // 红砂岩条石挡墙（带青苔水渍）
    const sandstoneTex = makeTex((x, W, H) => {
      x.fillStyle = '#9a6b57'; x.fillRect(0, 0, W, H);
      for (let r = 0; r < 4; r++) {
        const y = r * 64; x.fillStyle = r % 2 ? '#a1745f' : '#8f6250'; x.fillRect(0, y, W, 64);
        x.strokeStyle = 'rgba(54,34,26,.55)'; x.lineWidth = 3; x.beginPath(); x.moveTo(0, y + 1); x.lineTo(W, y + 1); x.stroke();
        for (let cx2 = (r % 2) * 64; cx2 < W; cx2 += 128) { x.beginPath(); x.moveTo(cx2, y); x.lineTo(cx2, y + 64); x.stroke(); }
        for (let i = 0; i < 8; i++) { x.fillStyle = `rgba(${trand() < 0.5 ? '64,86,54' : '48,38,32'},${0.10 + trand() * 0.22})`; x.fillRect(trand() * W, y + trand() * 60, 12 + trand() * 50, 6 + trand() * 22); }
      }
      for (let i = 0; i < 22; i++) { x.strokeStyle = `rgba(48,78,44,${0.10 + trand() * 0.18})`; x.lineWidth = 2 + trand() * 5; const px = trand() * W; x.beginPath(); x.moveTo(px, trand() * H * 0.4); x.lineTo(px + (trand() - 0.5) * 16, H); x.stroke(); }
      speckle(x, W, H, 300, 120, 80);
    });
    // 蓝绿琉璃瓦（筒瓦垄 + 横向搭接）
    const glazedTex = makeTex((x, W, H) => {
      x.fillStyle = '#2d7a6c'; x.fillRect(0, 0, W, H);
      for (let i = 0; i < 16; i++) { x.fillStyle = i % 2 ? 'rgba(18,74,66,.55)' : 'rgba(128,208,188,.16)'; x.fillRect(i * 8, 0, 2, H); }
      for (let j = 0; j < 16; j++) { x.fillStyle = 'rgba(12,52,46,.55)'; x.fillRect(0, j * 8, W, 2); x.fillStyle = 'rgba(182,232,214,.18)'; x.fillRect(0, j * 8 + 2, W, 2); }
      speckle(x, W, H, 120, 90, 60);
    });
    // 青灰瓦（门楼/水榭）
    const grayTileTex = makeTex((x, W, H) => {
      x.fillStyle = '#4c5358'; x.fillRect(0, 0, W, H);
      for (let i = 0; i < 16; i++) { x.fillStyle = 'rgba(24,28,30,.55)'; x.fillRect(i * 8, 0, 2, H); }
      for (let j = 0; j < 16; j++) { x.fillStyle = 'rgba(18,20,22,.5)'; x.fillRect(0, j * 8, W, 2); x.fillStyle = 'rgba(172,184,190,.14)'; x.fillRect(0, j * 8 + 2, W, 2); }
    });
    const areaMat = (tex) => new THREE.MeshLambertMaterial({ map: tex, side: THREE.DoubleSide });
    const stripMat = (tex) => { const t = tex.clone(); t.needsUpdate = true; t.wrapT = THREE.ClampToEdgeWrapping; t.wrapS = THREE.RepeatWrapping; return new THREE.MeshLambertMaterial({ map: t, side: THREE.DoubleSide }); };
    const matRedPath = stripMat(redPathTex);
    const matSlate = areaMat(slateTex);
    const matRedPathArea = areaMat(redPathTex);
    const matBeige = areaMat(beigeTex);
    const matBrick = areaMat(brickTex);
    const matSand = areaMat(sandstoneTex);
    const matGlazed = new THREE.MeshLambertMaterial({ map: glazedTex });
    const matGrayTile = new THREE.MeshLambertMaterial({ map: grayTileTex });
    const matLawn = new THREE.MeshLambertMaterial({ map: makeGreenLikeTex(), side: THREE.DoubleSide });
    function makeGreenLikeTex() {
      const t = makeTex((x, W, H) => {
        x.fillStyle = '#345a2b'; x.fillRect(0, 0, W, H);
        for (let i = 0; i < 180; i++) { const g = 56 + trand() * 46 | 0; x.fillStyle = `rgba(${g},${g + 30},${Math.max(18, g - 26)},${0.20 + trand() * 0.22})`; const px = trand() * W, py = trand() * H, r = 6 + trand() * 24; for (const ox of [-W, 0, W]) for (const oy of [-H, 0, H]) { x.beginPath(); x.arc(px + ox, py + oy, r, 0, 6.3); x.fill(); } }
        for (let i = 0; i < 700; i++) { x.strokeStyle = `rgba(${44 + trand() * 38 | 0},${82 + trand() * 42 | 0},${34 + trand() * 28 | 0},.42)`; x.lineWidth = 1; const px = trand() * W, py = trand() * H; x.beginPath(); x.moveTo(px, py); x.lineTo(px + (trand() - .5) * 5, py - 2 - trand() * 4); x.stroke(); }
      });
      return t;
    }
    const redWood = lambert(0xb13a2d), darkRed = lambert(0x8e2f26), trimGreen = lambert(0x2a6459), paleStone = lambert(0xd2cbbb);
    const whiteWall = lambert(0xeeeae0), grayStone = lambert(0x8f9394), darkGranite = lambert(0x565c60), bronze = lambert(0x7a6a4a);
    const blueFence = lambert(0x2f5f9c), hedge = lambert(0x3f6a3c);
    // R41 P3-R40-4：树冠再压（相对 R40 叶色 0x223d24/0x2a4a28/0x19301c 约 −12.5% → 0x1e3520/0x254123/0x162a19），
    // R42 P3-R41-4：WB 宽阈值 R41 仍达 G96.7/L75.9（仅低于 95 阈值 1 个点），本轮按 0.95 逐通道再压约 5% → 0x1d321e/0x233e21/0x152818；
    // 验收口径见 tools/caideng-canopy-stats.mjs（窄 G≤95/L≤75 + 宽口径参考）。
    const leafBase = [0x1d321e, 0x233e21, 0x152818];
    const leafA = lambert(leafBase[0]), leafB = lambert(leafBase[1]), leafC = lambert(leafBase[2]);
    const leafPal = [];
    for (const base of leafBase) for (let k = 0; k < 8; k++) {
      const f = 0.91 + (k % 4) * 0.045;   // 0.91..1.045（约 ±8%）
      const r = Math.min(255, Math.max(0, Math.round(((base >> 16) & 255) * f + ((k * 7) % 5 - 2))));
      const gg = Math.min(255, Math.max(0, Math.round(((base >> 8) & 255) * f + ((k * 3) % 5 - 2))));
      const b = Math.min(255, Math.max(0, Math.round((base & 255) * f + ((k * 5) % 5 - 2))));
      leafPal.push(lambert((r << 16) | (gg << 8) | b));
    }
    const willowA = lambert(0x304b28), willowB = lambert(0x273e21), trunkCol = lambert(0x5a4632), redBandSolid = lambert(0xa85743), concrete = lambert(0xb9b2a2), stepStone = lambert(0x6f6a5f);
    const flowerRed = lambert(0xc8423b), flowerYel = lambert(0xe0c24a), flowerPink = lambert(0xd58ab0), flowerWhite = lambert(0xeee8dd);
    const waterBlue = lambert(0x3f7e8a), blueRoof = lambert(0x4d6570), ticketRed = lambert(0xc2362d), ticketYellow = lambert(0xe6c55a);
    const darkIron = lambert(0x2e3235), glowWarm = basicGlow(0xffd9a0);
    const openRed = new THREE.MeshLambertMaterial({ color: 0xb13a2d, side: THREE.DoubleSide });

    function addBox(parent, w, h, d, mat, x, y, z, ry, cast) {
      const m = box(w, h, d, mat, x, y, z);
      if (ry) m.rotation.y = ry;
      if (cast) m.castShadow = true;
      parent.add(m); return m;
    }
    function addCyl(parent, rt, rb, h, seg, mat, x, y, z, cast) {
      const m = cyl(rt, rb, h, seg, mat, x, y, z);
      if (cast) m.castShadow = true;
      parent.add(m); return m;
    }
    function castAll(grp) { grp.traverse((o) => { if (o.isMesh) o.castShadow = true; }); }
    function frameFromX(parent, cx, cz, dx, dz, y) {
      const xA = new THREE.Vector3(dx, 0, dz).normalize(), yA = new THREE.Vector3(0, 1, 0), zA = new THREE.Vector3().crossVectors(xA, yA).normalize();
      const m = new THREE.Matrix4().makeBasis(xA, yA, zA); m.setPosition(cx, y || 0, cz);
      const grp = new THREE.Group(); grp.applyMatrix4(m); parent.add(grp); return grp;
    }
    function scaleUV(geo, sx, sy) { const uv = geo.attributes && geo.attributes.uv; if (!uv) return; for (let i = 0; i < uv.array.length; i += 2) { uv.array[i] *= sx; uv.array[i + 1] *= sy; } uv.needsUpdate = true; }
    function gableRoof(L, W, rise, mat, uvScale) {
      const hl = L / 2, hw = W / 2, P = [], U = [];
      const tri = (a, b, c, ua, ub, uc) => { P.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]); U.push(ua[0], ua[1], ub[0], ub[1], uc[0], uc[1]); };
      const A = [-hl, 0, -hw], B = [hl, 0, -hw], C = [hl, rise, 0], D = [-hl, rise, 0];
      tri(A, D, C, [0, 0], [0, 1], [1, 1]); tri(A, C, B, [0, 0], [1, 1], [1, 0]);
      const A2 = [-hl, 0, hw], B2 = [hl, 0, hw], C2 = [hl, rise, 0], D2 = [-hl, rise, 0];
      tri(A2, B2, C2, [0, 0], [1, 0], [1, 1]); tri(A2, C2, D2, [0, 0], [1, 1], [0, 1]);
      tri([hl, 0, -hw], C, [hl, 0, hw], [0, 0], [0.5, 1], [1, 0]);
      tri([-hl, 0, -hw], [-hl, 0, hw], D, [0, 0], [1, 0], [0.5, 1]);
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
      geo.computeVertexNormals();
      const m = new THREE.Mesh(geo, mat); m.castShadow = true; m.receiveShadow = true; return m;
    }
    function densify(wps, step) {
      const out = [];
      for (let i = 0; i + 1 < wps.length; i++) {
        const a = wps[i], b = wps[i + 1], n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / step));
        for (let k = 0; k < n; k++) out.push([a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n]);
      }
      out.push(wps[wps.length - 1]); return out;
    }
    function resampleLine(wps, spacing, off) {
      const pts = densify(wps, 2.5), out = []; let cum = 0, next = off || 0; out.push([pts[0][0], pts[0][1]]);
      for (let i = 1; i < pts.length; i++) { const a = pts[i - 1], b = pts[i], seg = Math.hypot(b[0] - a[0], b[1] - a[1]); cum += seg; while (cum >= next) { const t = (next - (cum - seg)) / seg; out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]); next += spacing; } }
      return out;
    }
    function resampleRing(r, spacing, off) {
      const out = [], n = r.length; let cum = 0, next = off || 0;
      for (let i = 0; i < n; i++) { const a = r[i], b = r[(i + 1) % n], seg = Math.hypot(b[0] - a[0], b[1] - a[1]); while (cum + seg >= next) { const t = (next - cum) / (seg || 1); out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]); next += spacing; } cum += seg; }
      return out;
    }

    // ---------- 贴地几何辅助（路径 / 广场 / 圆环 / 网格） ----------
    function stripGeo(wps, width, lift, closed) {
      const pts = densify(wps, 3.0);
      if (closed) pts.push(pts[0]);
      const pos = [], uv = [], ind = []; let cum = 0;
      for (let i = 0; i < pts.length; i++) {
        const prev = pts[Math.max(0, i - 1)], next = pts[Math.min(pts.length - 1, i + 1)];
        let dx = next[0] - prev[0], dz = next[1] - prev[1]; const L = Math.hypot(dx, dz) || 1; dx /= L; dz /= L;
        const nx = -dz, nz = dx, hw = width / 2;
        const lx = pts[i][0] + nx * hw, lz = pts[i][1] + nz * hw, rx = pts[i][0] - nx * hw, rz = pts[i][1] - nz * hw;
        if (i > 0) cum += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
        // 水面附近不贴地形抬太高：terrain 已被压平
        const yl = terrain(lx, lz) + lift, yr = terrain(rx, rz) + lift, yc = terrain(pts[i][0], pts[i][1]) + lift;
        pos.push(lx, yl, lz, pts[i][0], yc, pts[i][1], rx, yr, rz);
        uv.push(cum / 2.0, 0, cum / 2.0, 0.5, cum / 2.0, 1);
      }
      for (let i = 0; i < pts.length - 1; i++) {
        const a = i * 3, b = (i + 1) * 3;
        ind.push(a, b, a + 1, a + 1, b, b + 1, a + 1, b + 1, a + 2, a + 2, b + 1, b + 2);
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      geo.setIndex(ind); geo.computeVertexNormals();
      return geo;
    }
    function addPath(wps, width, mat, lift) {
      const m = new THREE.Mesh(stripGeo(wps, width, lift === undefined ? 0.09 : lift, false), mat || matRedPath);
      m.receiveShadow = true; g.add(m); return m;
    }
    function drapeRectGeo(cx, cz, w, d, rot, lift, rep) {
      const n = Math.max(1, Math.ceil(Math.max(w, d) / 2.6));
      const nx = Math.max(1, Math.ceil(w / 2.6)), nz = Math.max(1, Math.ceil(d / 2.6));
      const cr = Math.cos(rot || 0), sr = Math.sin(rot || 0), pos = [], uv = [], ind = [];
      for (let j = 0; j <= nz; j++) for (let i = 0; i <= nx; i++) {
        const lx = (i / nx - 0.5) * w, lz = (j / nz - 0.5) * d;
        const x = cx + lx * cr - lz * sr, z = cz + lx * sr + lz * cr;
        pos.push(x, terrain(x, z) + lift, z); uv.push(lx / (rep || 3.2), lz / (rep || 3.2));
      }
      for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
        const a = j * (nx + 1) + i, b = a + 1, c = a + nx + 1, e = c + 1;
        ind.push(a, c, b, b, c, e);
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      geo.setIndex(ind); geo.computeVertexNormals(); return geo;
    }
    function addDrapeRect(cx, cz, w, d, mat, lift, rot, rep) {
      const m = new THREE.Mesh(drapeRectGeo(cx, cz, w, d, rot || 0, lift === undefined ? 0.08 : lift, rep), mat);
      m.receiveShadow = true; g.add(m); return m;
    }
    function annulusGeo(cx, cz, r0, r1, lift, rep, segs, rings) {
      const S = segs || 56, R = rings || 3, pos = [], uv = [], ind = [];
      for (let ri = 0; ri <= R; ri++) {
        const r = r0 + (r1 - r0) * ri / R;
        for (let s = 0; s <= S; s++) {
          const a = s / S * TAU, x = cx + Math.cos(a) * r, z = cz + Math.sin(a) * r;
          pos.push(x, terrain(x, z) + lift, z); uv.push(x / (rep || 3.2), z / (rep || 3.2));
        }
      }
      for (let ri = 0; ri < R; ri++) for (let s = 0; s < S; s++) {
        const a = ri * (S + 1) + s, b = a + 1, c = a + S + 1, d = c + 1;
        ind.push(a, c, b, b, c, d);
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      geo.setIndex(ind); geo.computeVertexNormals(); return geo;
    }
    function addAnnulus(cx, cz, r0, r1, mat, lift, rep, segs, rings) {
      const m = new THREE.Mesh(annulusGeo(cx, cz, r0, r1, lift, rep, segs, rings), mat);
      m.receiveShadow = true; g.add(m); return m;
    }
    function addDisk(cx, cz, r, mat, lift, rep, segs, rings) { return addAnnulus(cx, cz, 0, r, mat, lift, rep, segs || 64, rings || 10); }
    // 平台式平铺圆盘/圆环（抬平到 max(terrain)+0.18，裙墙落地，避免粗地形网格穿出铺装）
    function flatAnnulusGeo(cx, cz, r0, r1, y, rep, segs, rings) {
      const S = segs || 64, R = rings || 4, pos = [], uv = [], ind = [];
      for (let ri = 0; ri <= R; ri++) {
        const r = r0 + (r1 - r0) * ri / R;
        for (let s = 0; s <= S; s++) { const a = s / S * TAU, x = cx + Math.cos(a) * r, z = cz + Math.sin(a) * r; pos.push(x, y, z); uv.push(x / (rep || 3.2), z / (rep || 3.2)); }
      }
      for (let ri = 0; ri < R; ri++) for (let s = 0; s < S; s++) { const a = ri * (S + 1) + s, b = a + 1, c = a + S + 1, d = c + 1; ind.push(a, b, c, b, d, c); }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      geo.setIndex(ind); geo.computeVertexNormals(); return geo;
    }
    function addFlatDisk(cx, cz, r, y, mat, rep, segs, rings) { const m = new THREE.Mesh(flatAnnulusGeo(cx, cz, 0, r, y, rep, segs || 64, rings || 3), mat); m.receiveShadow = true; g.add(m); return m; }
    function addFlatAnnulus(cx, cz, r0, r1, y, mat, rep, segs, rings) { const m = new THREE.Mesh(flatAnnulusGeo(cx, cz, r0, r1, y, rep, segs || 64, rings || 3), mat); m.receiveShadow = true; g.add(m); return m; }
    function terrainRange(cx, cz, r) {
      let mn = 1e9, mx = -1e9;
      for (let k = 0; k <= 24; k++) { const a = k / 24 * TAU; for (const rr of [0, r * 0.45, r * 0.78, r]) { const t = terrain(cx + Math.cos(a) * rr, cz + Math.sin(a) * rr); if (t < mn) mn = t; if (t > mx) mx = t; } }
      return [mn, mx];
    }
    function addTerraceSkirt(cx, cz, r, yTop, mat) {
      const [mn] = terrainRange(cx, cz, r);
      const h = Math.max(0.5, yTop - (mn - 0.45));
      const geo = new THREE.CylinderGeometry(r, r + 0.25, h, 40, 1, true);
      scaleUV(geo, 6, Math.max(1, h / 2.4));
      const m = new THREE.Mesh(geo, mat); m.position.set(cx, yTop - h / 2, cz); m.castShadow = true; m.receiveShadow = true; g.add(m);
    }

    // ---------- 1. 湖面驳岸 / 外坡 / 环湖石板步道 / 石栏 ----------
    (function buildQuay() {
      const quayY = TOPY, n = lakeRing.length;
      // 步道顶面（深灰蓝石板）
      {
        const pos = [], uv = [], ind = []; const cum = [0];
        for (let i = 0; i < n; i++) { const a = lakeRing[i], b = lakeRing[(i + 1) % n]; cum.push(cum[i] + Math.hypot(b[0] - a[0], b[1] - a[1])); }
        for (let i = 0; i < n; i++) {
          const j = (i + 1) % n, u0 = cum[i] / 2.2, u1 = cum[i + 1] / 2.2, v0 = 0, v1 = quayW / 2.2;
          pos.push(lakeRing[i][0], quayY, lakeRing[i][1], quayOut[i][0], quayY, quayOut[i][1], lakeRing[j][0], quayY, lakeRing[j][1], quayOut[j][0], quayY, quayOut[j][1]);
          uv.push(u0, v0, u0, v1, u1, v0, u1, v1);
          const b0 = i * 4; ind.push(b0, b0 + 1, b0 + 2, b0 + 2, b0 + 1, b0 + 3);
        }
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
        geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
        geo.setIndex(ind); geo.computeVertexNormals();
        const m = new THREE.Mesh(geo, matSlate); m.receiveShadow = true; g.add(m);
      }
      // 内壁（红砂岩条石，高出水面 1.35 m）与外侧护坡裙
      {
        const pos = [], uv = [], ind = []; let cum = 0; const yBot = WATER - 0.9;
        const pushQuad = (p0, p1, p2, p3, u0, v0, u1, v1) => {
          const b0 = pos.length / 3; for (const p of [p0, p1, p2, p3]) pos.push(p[0], p[1], p[2]);
          uv.push(u0, v0, u1, v0, u0, v1, u1, v1); ind.push(b0, b0 + 2, b0 + 1, b0 + 2, b0 + 3, b0 + 1);
        };
        for (let i = 0; i < n; i++) {
          const j = (i + 1) % n, a = lakeRing[i], b = lakeRing[j], seg = Math.hypot(b[0] - a[0], b[1] - a[1]);
          const u0 = cum / 2.6, u1 = (cum + seg) / 2.6; cum += seg;
          pushQuad([a[0], yBot, a[1]], [b[0], yBot, b[1]], [a[0], quayY, a[1]], [b[0], quayY, b[1]], u0, 0, u1, 1.1);
        }
        let cum2 = 0;
        for (let i = 0; i < n; i++) {
          const j = (i + 1) % n, a = quayOut[i], b = quayOut[j], seg = Math.hypot(b[0] - a[0], b[1] - a[1]);
          const u0 = cum2 / 3.2, u1 = (cum2 + seg) / 3.2; cum2 += seg;
          const ya0 = Math.max(terrain(skirtOut[i][0], skirtOut[i][1]) + 0.05, WATER - 0.85), ya1 = Math.max(terrain(skirtOut[j][0], skirtOut[j][1]) + 0.05, WATER - 0.85);
          pushQuad([a[0], quayY, a[1]], [b[0], quayY, b[1]], [skirtOut[i][0], ya0, skirtOut[i][1]], [skirtOut[j][0], ya1, skirtOut[j][1]], u0, 0.3, u1, 1.6);
        }
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
        geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
        geo.setIndex(ind); geo.computeVertexNormals();
        const m = new THREE.Mesh(geo, matSand); m.receiveShadow = true; g.add(m);
      }
      // 红砖石栏（街景 04：浅灰石栏板 + 红砖花格嵌板 + 方形望柱），沿 quayOut 外缘
      const railRing = offsetRingClosed(lakeRing, quayW - 0.28);
      const pts = resampleRing(railRing, 2.6, 5);
      const topY = TOPY + 1.0;
      for (let i = 0; i < pts.length; i++) {
        const a = pts[i], b = pts[(i + 1) % pts.length];
        const dx = b[0] - a[0], dz = b[1] - a[1], L = Math.hypot(dx, dz), yaw = Math.atan2(dx, dz);
        const mx = (a[0] + b[0]) / 2, mz = (a[1] + b[1]) / 2;
        // 望柱
        addBox(g, 0.3, 1.08, 0.3, paleStone, a[0], TOPY + 0.54, a[1], 0, false);
        addBox(g, 0.4, 0.12, 0.4, paleStone, a[0], topY + 0.06, a[1], 0, false);
        if (L > 0.8) {
          // 上/下横梁 + 红砖嵌板
          addBox(g, 0.22, 0.14, L, paleStone, mx, TOPY + 0.92, mz, yaw, false);
          addBox(g, 0.18, 0.10, L, paleStone, mx, TOPY + 0.16, mz, yaw, false);
          addBox(g, 0.10, 0.52, Math.max(0.3, L - 0.34), redBandSolid, mx, TOPY + 0.55, mz, yaw, false);
        }
      }
    })();

    // ---------- 2. 跨湖石拱廊桥（单石拱 + 绿琉璃瓦红柱廊，北南向，中心 x=-3710.5,z=543.8） ----------
    const bridge = { x: -3710.5, z: 543.8, len: 29.0, width: 4.6, deckY: TOPY + 0.30 };
    (function buildArchBridge() {
      const half = bridge.len / 2, W = bridge.width, deckY = bridge.deckY, zc = W / 2 - 0.28;
      const fr = frameFromX(g, bridge.x, bridge.z, 0, 1, 0); // 局部 +x = 南向
      // 桥面石板
      addBox(fr, bridge.len, 0.24, W - 0.5, matSlate, 0, deckY - 0.12, 0, 0, true);
      // 桥台
      for (const sx of [-1, 1]) addBox(fr, 2.0, deckY - (WATER - 0.8), W - 0.4, matSand, sx * (half - 1.0), (deckY + WATER - 0.8) / 2 - 0.1, 0, 0, true);
      // 单石拱：两侧各一排楔形石（椭圆拱，跨 5.2 m，矢高 1.35 m）
      const archN = 14, halfSpan = 2.6, rise = 1.35, ySpring = WATER + 0.12;
      for (const zSide of [-1, 1]) {
        const zw = zSide * zc;
        for (let i = 0; i < archN; i++) {
          const t0 = i / archN, t1 = (i + 1) / archN, a0 = Math.PI * (1 - t0), a1 = Math.PI * (1 - t1);
          const x0 = halfSpan * Math.cos(a0), y0 = ySpring + rise * Math.sin(a0), x1 = halfSpan * Math.cos(a1), y1 = ySpring + rise * Math.sin(a1);
          const mx = (x0 + x1) / 2, my = (y0 + y1) / 2, len = Math.hypot(x1 - x0, y1 - y0) + 0.08;
          const seg = addBox(fr, len, 0.42, 0.42, grayStone, mx, my, zw, 0, true);
          seg.rotation.z = Math.atan2(y1 - y0, x1 - x0);
        }
        // 拱肩墙（拱上方至桥面）
        for (const sx of [-1, 1]) addBox(fr, 2.35, Math.max(0.2, deckY - 0.24 - (ySpring + rise * 0.55)), 0.44, matSand, sx * (halfSpan + 1.15), (deckY - 0.24 + ySpring + rise * 0.55) / 2, zw, 0, true);
      }
      // 拱顶以上挡墙条石
      for (const zSide of [-1, 1]) addBox(fr, 5.0, deckY - 0.24 - (ySpring + rise), 0.44, matSand, 0, (deckY - 0.24 + ySpring + rise) / 2, zSide * zc, 0, true);
      // 两端台阶（接环湖步道 TOPY）
      for (const sx of [-1, 1]) {
        addBox(fr, 0.55, 0.15, W - 0.4, matBeige, sx * (half + 0.15), TOPY + 0.075, 0, 0, true);
        addBox(fr, 0.55, 0.15, W - 0.4, matBeige, sx * (half + 0.7), TOPY + 0.04, 0, 0, true);
      }
      // 红柱 + 石柱础
      const bays = 9, x0 = -half + 1.4, x1 = half - 1.4, span = (x1 - x0) / bays, colH = 2.45;
      const colTop = deckY + colH;
      for (let i = 0; i <= bays; i++) {
        const px = x0 + span * i;
        for (const zSide of [-1, 1]) {
          addCyl(fr, 0.16, 0.18, colH, 8, redWood, px, deckY + colH / 2, zSide * zc, true);
          addCyl(fr, 0.27, 0.31, 0.26, 8, paleStone, px, deckY + 0.13, zSide * zc, false);
        }
      }
      // 石栏板 + 坐凳
      for (let i = 0; i < bays; i++) {
        const xa = x0 + span * i, xb = xa + span, xm = (xa + xb) / 2;
        for (const zSide of [-1, 1]) {
          addBox(fr, span - 0.12, 0.11, 0.16, paleStone, xm, deckY + 0.90, zSide * zc, 0, false);
          addBox(fr, span - 0.12, 0.46, 0.10, redBandSolid, xm, deckY + 0.58, zSide * zc, 0, false);
          if (i % 2 === 1) addBox(fr, span - 0.8, 0.10, 0.40, paleStone, xm, deckY + 0.48, zSide * (zc - 0.26), 0, false);
        }
      }
      // 廊顶：绿琉璃瓦双坡 + 中/端三座起翘亭顶
      const eaveY = colTop + 0.06, roofLen = (x1 - x0) + 1.4, roofW = W + 2.2, rise2 = 1.35;
      const roof = gableRoof(roofLen, roofW, rise2, matGlazed);
      roof.position.set(0, eaveY, 0); fr.add(roof);
      for (const zSide of [-1, 1]) addBox(fr, roofLen + 0.5, 0.18, 0.22, trimGreen, 0, eaveY - 0.02, zSide * (roofW / 2), 0, true);
      addBox(fr, roofLen, 0.28, 0.36, trimGreen, 0, eaveY + rise2 + 0.10, 0, 0, true);
      for (const px of [-roofLen / 2 + 1.2, 0, roofLen / 2 - 1.2]) {
        const pr = makeChineseRoof(px === 0 ? 4.6 : 3.4, 7.0, px === 0 ? 1.65 : 1.25, matGlazed, trimGreen, { corner: 0.18, ridge: 0.38 });
        pr.position.set(px, eaveY + 0.32, 0); castAll(pr); fr.add(pr);
      }
    })();

    // ---------- 3. 西北汊口石板便桥（卫星可见青色便桥跨越湖汊） ----------
    (function buildNWFootbridge() {
      // R40 P2-R39-3：按卫星青色桥体（px≈576,882→622,840）重新落位，两端距湖岸 ≤1 m（湖面 38 点收口）
      const a = [-3783.0, 517.4], b = [-3766.5, 500.2];
      const mx = (a[0] + b[0]) / 2, mz = (a[1] + b[1]) / 2, dx = b[0] - a[0], dz = b[1] - a[1], L = Math.hypot(dx, dz);
      const fr = frameFromX(g, mx, mz, dx / L, dz / L, 0);
      const deckY = TOPY + 0.12;
      addBox(fr, L + 0.8, 0.24, 2.2, matSlate, 0, deckY, 0, 0, true);
      for (const zSide of [-1, 1]) {
        addBox(fr, L + 0.8, 0.10, 0.14, paleStone, 0, deckY + 0.78, zSide * 1.02, 0, false);
        for (let i = 0; i <= 5; i++) addBox(fr, 0.18, 0.80, 0.18, paleStone, -L / 2 + i * L / 5, deckY + 0.40, zSide * 1.02, 0, false);
      }
      // 桥下石墩
      for (const sx of [-1, 0, 1]) addBox(fr, 0.8, deckY - (WATER - 0.4), 1.8, matSand, sx * L * 0.30, (deckY + WATER - 0.4) / 2 - 0.1, 0, 0, true);
    })();

    // ---------- 4. 东池东北岸水榭长廊（沿卫星屋脊线约 55 m） ----------
    (function buildEastCorridor() {
      const a = [-3698, 532], b = [-3648, 555];
      const dx0 = b[0] - a[0], dz0 = b[1] - a[1], L = Math.hypot(dx0, dz0), ux = dx0 / L, uz = dz0 / L;
      const mx = (a[0] + b[0]) / 2, mz = (a[1] + b[1]) / 2;
      const fr = frameFromX(g, mx, mz, ux, uz, 0);
      const deckY = TOPY + 0.16, W = 3.3, zc = W / 2 - 0.22;
      addBox(fr, L, 0.22, W, matSlate, 0, deckY - 0.11, 0, 0, true);
      for (let i = 0; i <= 8; i++) {
        const px = -L / 2 + 0.8 + i * (L - 1.6) / 8;
        for (const zSide of [-1, 1]) {
          addCyl(fr, 0.15, 0.17, 2.35, 8, redWood, px, deckY + 1.175, zSide * zc, true);
          addCyl(fr, 0.25, 0.28, 0.24, 8, paleStone, px, deckY + 0.12, zSide * zc, false);
        }
        if (i > 0) {
          const p0 = -L / 2 + 0.8 + (i - 1) * (L - 1.6) / 8, xm = (p0 + px) / 2, sp = px - p0;
          for (const zSide of [-1, 1]) {
            addBox(fr, sp - 0.12, 0.10, 0.14, paleStone, xm, deckY + 0.86, zSide * zc, 0, false);
            addBox(fr, sp - 0.12, 0.42, 0.09, redBandSolid, xm, deckY + 0.55, zSide * zc, 0, false);
          }
        }
        // 水下木桩
        addCyl(fr, 0.16, 0.16, deckY - (WATER - 0.5), 6, trunkCol, px, (deckY + WATER - 0.5) / 2 - 0.1, 0, true);
      }
      const eaveY = deckY + 2.35;
      // R40 P2-R39-2：去掉与通长坡顶穿插的 makeChineseRoof 叠层；改为通长低坡 + 两座同向干净的起坡亭顶（脊线连续、无竖立翘角板）
      const roof = gableRoof(L + 1.0, W + 2.0, 1.05, matGlazed);
      roof.position.set(0, eaveY, 0); fr.add(roof);
      for (const zSide of [-1, 1]) addBox(fr, L + 1.0, 0.16, 0.2, trimGreen, 0, eaveY - 0.02, zSide * (W / 2 + 1.0), 0, true);
      addBox(fr, L + 0.6, 0.24, 0.32, trimGreen, 0, eaveY + 1.05 + 0.08, 0, 0, true);
      for (const px of [-L * 0.26, L * 0.26]) {
        const pr = gableRoof(7.4, W + 2.8, 1.42, matGlazed);
        pr.position.set(px, eaveY + 0.04, 0); castAll(pr); fr.add(pr);
        addBox(fr, 7.4, 0.22, 0.30, trimGreen, px, eaveY + 0.04 + 1.42 + 0.07, 0, 0, true);
        for (const zSide of [-1, 1]) addBox(fr, 7.5, 0.14, 0.20, trimGreen, px, eaveY + 0.02, zSide * (W / 2 + 1.4), 0, true);
      }
    })();

    // ---------- 5. 南岸临水红墙水榭（卫星红墙蓝灰顶建筑，桥南端东侧） ----------
    (function buildSouthHall() {
      const cx = -3694, cz = 568.5, baseY = TOPY + 0.04, W = 21, D = 8.4, H = 3.15;
      // 台基与临水台阶
      addBox(g, W + 2.2, 0.75, D + 2.0, matSand, cx, baseY - 0.375 + 0.15, cz, 0, true);
      addBox(g, W + 2.4, 0.12, D + 2.2, matSlate, cx, baseY + 0.18, cz, 0, true);
      addBox(g, W, H, D, redWood, cx, baseY + 0.24 + H / 2, cz, 0, true);
      // 白窗带（北立面朝湖）
      for (let i = -2; i <= 2; i++) addBox(g, 2.3, 1.25, 0.10, whiteWall, cx + i * 3.8, baseY + 1.95, cz - D / 2 - 0.04, 0, false);
      // 北侧廊柱
      for (let i = -3; i <= 3; i++) addCyl(g, 0.18, 0.2, H, 8, redWood, cx + i * W / 6.4, baseY + 0.24 + H / 2, cz - D / 2 - 1.15, true);
      addBox(g, W + 0.8, 0.22, 2.6, matGlazed, cx, baseY + H + 0.46, cz - D / 2 - 0.65, 0, true).rotation.x = 0.10;
      // 主屋顶蓝灰瓦双坡
      const roof = gableRoof(W + 2.2, D + 3.2, 2.05, blueRoof);
      roof.position.set(cx, baseY + 0.24 + H + 0.15, cz); g.add(roof);
      addBox(g, W + 2.6, 0.28, 0.42, grayStone, cx, baseY + 0.24 + H + 0.15 + 2.15, cz, 0, true);
      // 檐口石线（主屋顶已为蓝灰双坡大屋面）
      for (const zSide of [-1, 1]) addBox(g, W + 2.4, 0.16, 0.2, grayStone, cx, baseY + 0.24 + H + 0.15, cz + zSide * (D / 2 + 1.55), 0, true);
    })();

    // ---------- 6. 自贡市解放纪念塔 + 同心圆广场（卫星/街景 03：红褐色弧形花坛台阶+灰石基座+深灰碑身） ----------
    const MON = { x: -3828, z: 553, height: 9.4 };
    (function buildMonument() {
      const cx = MON.x, cz = MON.z;
      // R39 P2-R38-4：取消高台鼓形裙墙，铺装顺坡共形加密（S96×R14），仅构件按中心地面落位
      const base = terrain(cx, cz) + 0.16;
      addDisk(cx, cz, 20.8, matBeige, 0.13, 3.2, 96, 14);
      for (const [r0, r1] of [[19.2, 20.8], [15.2, 16.2], [11.2, 12.4], [7.6, 8.8]]) addAnnulus(cx, cz, r0, r1, matBrick, 0.16, 2.2, 96, 5);
      // 4 条放射红砖嵌带（通向入口，贴地共形）
      for (let k = 0; k < 4; k++) {
        const a = k * Math.PI / 2 + Math.PI / 4;
        const x0 = cx + Math.cos(a) * 3.6, z0 = cz + Math.sin(a) * 3.6, x1 = cx + Math.cos(a) * 19.2, z1 = cz + Math.sin(a) * 19.2;
        addPath([[x0, z0], [x1, z1]], 0.55, matBrick, 0.18);
      }
      // 红褐色弧形花坛（四段，低墙+土台+花卉）
      for (let k = 0; k < 4; k++) {
        const mid = k * Math.PI / 2 + Math.PI / 4, r = 12.2, span = 0.72;
        const nSeg = 7;
        for (let i = 0; i < nSeg; i++) {
          const a0 = mid - span / 2 + span * i / nSeg, a1 = mid - span / 2 + span * (i + 1) / nSeg, am = (a0 + a1) / 2;
          const px = cx + Math.cos(am) * r, pz = cz + Math.sin(am) * r, segL = r * (a1 - a0) + 0.08;
          const wy = terrain(px, pz) + 0.24;
          const wall = addBox(g, 0.42, 0.82, segL, redBandSolid, px, wy, pz, 0, true);
          wall.rotation.y = -am;
          addBox(g, 0.34, 0.16, segL - 0.1, paleStone, px, wy + 0.48, pz, -am, false);
          const fx = cx + Math.cos(am) * (r + 0.75), fz = cz + Math.sin(am) * (r + 0.75);
          const fy = terrain(fx, fz) + 0.12;
          addCyl(g, 0.12, 0.14, 0.34, 6, i % 2 ? leafB : leafA, fx, fy + 0.17, fz, false);
          const petal = [flowerRed, flowerYel, flowerPink, flowerWhite][(k + i) % 4];
          const fl = new THREE.Mesh(new THREE.SphereGeometry(0.22, 5, 3), petal); fl.position.set(fx, fy + 0.50, fz); g.add(fl);
        }
      }
      // 三层红褐八角台阶座
      const tiers = [[7.4, 0.32], [6.2, 0.34], [5.0, 0.36]]; let ty = base;
      for (const [r, h] of tiers) { const m = addCyl(g, r, r + 0.15, h, 8, redBandSolid, cx, ty + h / 2, cz, true); m.rotation.y = Math.PI / 8; addCyl(g, r * 0.94, r * 0.94, 0.07, 8, paleStone, cx, ty + h + 0.03, cz, false).rotation.y = Math.PI / 8; ty += h; }
      // 灰石基座 + 碑文石板
      const pedH = 2.25, pedW = 3.1, pedD = 2.7;
      addBox(g, pedW, pedH, pedD, grayStone, cx, ty + pedH / 2, cz, 0, true);
      addBox(g, pedW + 0.5, 0.24, pedD + 0.5, paleStone, cx, ty + pedH + 0.12, cz, 0, true);
      addBox(g, pedW + 0.3, 0.22, pedD + 0.3, paleStone, cx, ty + 0.11, cz, 0, true);
      // 基座正面（东侧朝湖）碑文板
      const plaque = signPlane('解放纪念塔', null, 1.7, 0.52, 'rgba(64,68,66,.94)', '#d6cfba');
      plaque.position.set(cx + pedW / 2 + 0.02, ty + pedH * 0.62, cz); plaque.rotation.y = Math.PI / 2; g.add(plaque);
      const plaque2 = signPlane('自贡市', null, 1.1, 0.42, 'rgba(64,68,66,.94)', '#d6cfba');
      plaque2.position.set(cx - pedW / 2 - 0.02, ty + pedH * 0.62, cz); plaque2.rotation.y = -Math.PI / 2; g.add(plaque2);
      // 深灰花岗岩碑身（方锥台）
      const topY = ty + pedH + 0.24;
      const shaftH = 5.35;
      const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.98, shaftH, 4, 1), darkGranite);
      shaft.rotation.y = Math.PI / 4; shaft.scale.z = 0.82; shaft.position.set(cx, topY + shaftH / 2, cz); shaft.castShadow = true; g.add(shaft);
      // 碑身四面竖向碑文板（浅灰）
      for (let k = 0; k < 4; k++) {
        const a = k * Math.PI / 2;
        const bx = cx + Math.sin(a) * 0.80, bz = cz + Math.cos(a) * 0.66;
        const pl = addBox(g, 0.62, 2.6, 0.05, paleStone, bx, topY + 2.7, bz, a, false);
        pl.material = paleStone;
      }
      // 顶部收分与碑帽
      addCyl(g, 0.74, 0.62, 0.30, 4, grayStone, cx, topY + shaftH + 0.15, cz, true).rotation.y = Math.PI / 4;
      addCyl(g, 0.10, 0.62, 0.52, 4, darkGranite, cx, topY + shaftH + 0.55, cz, true).rotation.y = Math.PI / 4;
      MON.height = +(topY + shaftH + 0.8 - base).toFixed(2);
      MON.base = +base.toFixed(2);
      MON.plazaY = +terrain(cx, cz).toFixed(2);
      // 广场周边坐凳与路灯
    })();

    // ---------- 7. 西侧同心圆花园（卫星：红砖环带 + 中心圆形花坛/水池） ----------
    (function buildCircleGarden() {
      // R39 P2-R38-3：按卫星圆心移到 (−3843,470)，外圈铺装扩到 r14.5（直径约 29 m）；顺坡共形，无高裙墙
      const cx = -3843, cz = 470, R = 14.5;
      addDisk(cx, cz, R, matBeige, 0.13, 3.0, 96, 16);
      addAnnulus(cx, cz, 12.6, 14.3, matBrick, 0.16, 2.2, 96, 4);
      addAnnulus(cx, cz, 5.0, 6.2, matBrick, 0.16, 2.2, 72, 3);
      addDisk(cx, cz, 4.8, matLawn, 0.17, 1.8, 56, 4);
      // 中心石砌水池/花钵（基座下沉入坡地）
      const by = terrain(cx, cz) + 0.06;
      addCyl(g, 2.5, 2.7, 0.95, 16, paleStone, cx, by + 0.12, cz, true);
      addCyl(g, 2.78, 2.85, 0.14, 16, redBandSolid, cx, by + 0.62, cz, false);
      addCyl(g, 2.3, 2.3, 0.08, 16, waterBlue, cx, by + 0.71, cz, false);
      addCyl(g, 0.42, 0.6, 0.95, 8, paleStone, cx, by + 0.88, cz, true);
      // R40 P2-R39-4：不再画固定四向连接路（原 N/S/W 断头 5.6 m 红砖块）；改为 PATHS[0] 东端 / PATHS[1] 西南端直接接到圆环边
    })();

    // ---------- 8. 北侧方形花坛园（卫星：规整方形绿篱园，约 34×28 m） ----------
    (function buildParterre() {
      const cx = -3778, cz = 348, W = 34, D = 27;
      addDrapeRect(cx, cz, W + 6, D + 5, matBeige, 0.15, 0, 3.0);
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
        const bx = cx + sx * 8.1, bz = cz + sz * 6.3, bw = 13.4, bd = 9.6;
        addDrapeRect(bx, bz, bw, bd, matLawn, 0.18, 0, 2.2);
        const hy = terrain(bx, bz) + 0.30;
        addBox(g, bw + 0.3, 0.5, 0.34, hedge, bx, hy, bz - bd / 2, 0, false);
        addBox(g, bw + 0.3, 0.5, 0.34, hedge, bx, hy, bz + bd / 2, 0, false);
        addBox(g, 0.34, 0.5, bd, hedge, bx - bw / 2, hy, bz, 0, false);
        addBox(g, 0.34, 0.5, bd, hedge, bx + bw / 2, hy, bz, 0, false);
        // 花卉色块
        const rnd = rng(Math.floor((bx + 4000) * 31 + (bz + 400) * 17));
        const cols = [flowerRed, flowerYel, flowerPink, flowerWhite];
        for (let i = 0; i < 26; i++) {
          const fx = bx + (rnd() - 0.5) * (bw - 2.2), fz = bz + (rnd() - 0.5) * (bd - 2.0);
          const m = new THREE.Mesh(new THREE.SphereGeometry(0.16 + rnd() * 0.10, 5, 3), cols[(i + (sx > 0 ? 1 : 0)) % 4]);
          m.position.set(fx, terrain(fx, fz) + 0.43, fz); g.add(m);
        }
      }
      // 中心十字小径已由缝隙留出；四周矮石缘
      const edgePts = [[cx - W / 2, cz - D / 2], [cx + W / 2, cz - D / 2], [cx + W / 2, cz + D / 2], [cx - W / 2, cz + D / 2]];
      for (let i = 0; i < 4; i++) {
        const a = edgePts[i], b = edgePts[(i + 1) % 4], mx = (a[0] + b[0]) / 2, mz = (a[1] + b[1]) / 2;
        const yaw = Math.atan2(b[0] - a[0], b[1] - a[1]), L = Math.hypot(b[0] - a[0], b[1] - a[1]);
        addBox(g, 0.26, 0.22, L, paleStone, mx, terrain(mx, mz) + 0.15, mz, yaw, false);
      }
    })();

    // ---------- 9. 北入口“自贡彩灯公园”门楼 + 宽石阶 + 门前广场 + 售票处/蜡像馆 ----------
    const GATE = { x: -3738, z: 364 };
    let gateY = 0;
    (function buildEntrance() {
      const gx = GATE.x, gz = GATE.z;
      gateY = terrain(gx, gz + 1) + 0.08;
      // 抬高台基（红砂岩条石挡墙）
      addBox(g, 24, 2.5, 11, matSand, gx, gateY - 1.25, gz - 2.5, 0, true);
      addBox(g, 24.3, 0.10, 11.3, matBeige, gx, gateY + 0.02, gz - 2.5, 0, true);
      // 北侧宽石阶（10 级，宽 20 m）
      const stepH = 0.16, stepRun = 0.46, nStep = 10;
      for (let i = 0; i < nStep; i++) {
        const z = gz - 2.5 - 5.5 - (nStep - 1 - i + 0.5) * stepRun;
        const y = gateY - (i + 0.5) * stepH;
        addBox(g, 20, stepH + 0.16, stepRun + 0.06, matBeige, gx, y - 0.08, z, 0, true);
      }
      // 台阶两侧红砂岩矮挡墙
      for (const sx of [-1, 1]) addBox(g, 0.9, 1.2, 6.2, matSand, gx + sx * 10.45, gateY - 0.8, gz - 6.2, 0, true);
      // 红柱（4 根）+ 柱础
      const beamY = gateY + 6.10, colH = 7.25;   // R39 P2-R38-2：按街景 01_h180 加高：白墙到檐口约 5.4 m、总高约 9 m
      for (const cx of [-8.4, -3.8, 3.8, 8.4]) {
        addCyl(g, 0.36, 0.40, colH, 10, redWood, gx + cx, gateY + colH / 2, gz, 0, true);
        addCyl(g, 0.62, 0.68, 0.40, 10, paleStone, gx + cx, gateY + 0.20, gz, 0, false);
      }
      // 两侧白墙（加高到 5.4 m 到檐口）
      for (const sx of [-1, 1]) {
        addBox(g, 2.7, 5.35, 0.5, whiteWall, gx + sx * 9.9, gateY + 2.675, gz + 0.2, 0, true);
        addBox(g, 3.1, 0.38, 0.82, matGrayTile, gx + sx * 9.9, gateY + 5.45, gz + 0.2, 0, true);
      }
      // 白色横梁墙 + 瓦檐线 + 匾额
      addBox(g, 19.2, 1.45, 0.62, whiteWall, gx, beamY, gz, 0, true);
      addBox(g, 19.6, 0.32, 0.94, matGrayTile, gx, beamY + 0.82, gz, 0, true);
      const plaque = signPlane('自贡彩灯公园', null, 5.6, 0.96, 'rgba(44,28,14,.95)', '#f0cc72');
      plaque.position.set(gx, beamY + 0.02, gz - 0.34); plaque.rotation.y = Math.PI; g.add(plaque);
      // 蓝色铁栅门（柱间下段）
      for (const [x0, x1] of [[-8.1, -4.1], [-3.5, 3.5], [4.1, 8.1]]) {
        const xm = (x0 + x1) / 2, w = x1 - x0;
        for (let i = 0; i <= 6; i++) addBox(g, 0.07, 2.9, 0.07, blueFence, gx + x0 + w * i / 6, gateY + 1.55, gz + 0.05, 0, false);
        addBox(g, w, 0.12, 0.10, blueFence, gx + xm, gateY + 2.55, gz + 0.05, 0, false);
        addBox(g, w, 0.12, 0.10, blueFence, gx + xm, gateY + 0.9, gz + 0.05, 0, false);
      }
      // 灰瓦起翘门楼顶（中 1 + 边 2）
      // 灰瓦双坡门楼顶（长跨度矩形屋顶，脊端微翘）
      {
        const roofBase = beamY + 0.86;
        const roof = gableRoof(22.2, 4.0, 1.72, matGrayTile);
        roof.position.set(gx, roofBase + 0.18, gz); g.add(roof);
        for (const zSide of [-1, 1]) addBox(g, 22.4, 0.20, 0.24, grayStone, gx, roofBase + 0.16, gz + zSide * 2.01, 0, true);
        addBox(g, 21.4, 0.32, 0.44, grayStone, gx, roofBase + 0.18 + 1.72 + 0.06, gz, 0, true);
        for (const sx of [-1, 1]) {
          const tip = addBox(g, 1.25, 0.28, 0.38, grayStone, gx + sx * 11.1, roofBase + 0.18 + 1.72 + 0.46, gz, 0, true);
          tip.rotation.z = sx * 0.55;
        }
        GATE.totalH = +(roofBase + 0.18 + 1.72 + 0.76 - gateY).toFixed(2);
      }
      // 门前广场铺装 + 红砖嵌带（街景 01：米色方砖 + 红砖带）
      addDrapeRect(-3733, 344, 40, 22, matBeige, 0.16, 0, 3.0);
      for (const z of [337.5, 341.0, 345.0, 349.5]) addPath([[-3752, z], [-3713, z]], 0.45, matRedPathArea, 0.19);
      for (const x of [-3746, -3733, -3720]) addPath([[x, 335], [x, 354]], 0.45, matRedPathArea, 0.19);
      // 售票处（红亭 + 黄色檐带 + “售票处”/“世界名人蜡像馆”）
      const tx = -3752.6, tz = 352.2, ty = terrain(tx, tz) + 0.06;
      addBox(g, 4.2, 0.35, 4.0, paleStone, tx, ty + 0.175, tz, 0, true);
      addBox(g, 3.1, 2.55, 2.7, ticketRed, tx, ty + 0.35 + 1.275, tz, 0, true);
      addBox(g, 3.45, 0.38, 3.05, ticketYellow, tx, ty + 2.98, tz, 0, true);
      addBox(g, 3.8, 0.24, 3.4, matGrayTile, tx, ty + 3.30, tz, 0, true);
      for (const [ry, zoff, xoff] of [[Math.PI, -1.38, 0], [Math.PI / 2, 0, 1.38]]) {
        const sp = signPlane('售票处', null, 1.9, 0.52, 'rgba(196,44,34,.96)', '#ffe07a');
        sp.position.set(tx + xoff, ty + 2.28, tz + zoff); sp.rotation.y = ry; g.add(sp);
      }
      const wax = signPlane('世界名人蜡像馆', null, 4.4, 0.82, 'rgba(60,26,18,.95)', '#f2cf78');
      wax.position.set(tx, ty + 3.62, tz + 1.25); wax.rotation.y = Math.PI; g.add(wax);
    })();

    // ---------- 9b. R46 实景补建：中华路正门（百度全景 2016-11 (-3743,702) h0 实拍）----------
    // 园区南缘临中华路的白墙灰瓦门楼：红柱 4 根 + 白墙侧翼 + “自贡彩灯公园”匾 + 蓝色铁栅门 + 门前米色铺装。
    // 原 R39 门楼在园区北缘 (-3738,364)，中华路一侧此前为空白草坡，与街景/卫星不符。
    (function buildSouthGate() {
      const GX = -3743, GZ = 686;
      const gy = terrain(GX, GZ + 1) + 0.06;
      addBox(g, 25.4, 0.7, 8.6, matSand, GX, gy - 0.35, GZ + 1.2, 0, true);
      addBox(g, 25.8, 0.10, 9.0, matBeige, GX, gy + 0.02, GZ + 1.2, 0, true);
      for (const cx of [-9.6, -4.6, 4.6, 9.6]) {
        addCyl(g, 0.36, 0.40, 6.4, 10, redWood, GX + cx, gy + 3.2, GZ, 0, true);
        addCyl(g, 0.62, 0.68, 0.40, 10, paleStone, GX + cx, gy + 0.20, GZ, 0, false);
      }
      for (const sx of [-1, 1]) {
        addBox(g, 5.2, 4.6, 0.55, whiteWall, GX + sx * 12.4, gy + 2.3, GZ, 0, true);
        addBox(g, 5.6, 0.36, 0.92, matGrayTile, GX + sx * 12.4, gy + 4.72, GZ, 0, true);
        addBox(g, 3.0, 5.2, 0.55, whiteWall, GX + sx * 7.1, gy + 2.6, GZ, 0, true);
        addBox(g, 3.4, 0.36, 0.92, matGrayTile, GX + sx * 7.1, gy + 5.32, GZ, 0, true);
      }
      addBox(g, 22.6, 1.45, 0.62, whiteWall, GX, gy + 5.85, GZ, 0, true);
      addBox(g, 23.0, 0.32, 0.94, matGrayTile, GX, gy + 6.67, GZ, 0, true);
      const plaque = signPlane('自贡彩灯公园', null, 5.8, 1.0, 'rgba(44,28,14,.95)', '#f0cc72');
      plaque.position.set(GX, gy + 5.80, GZ + 0.36); g.add(plaque);
      for (const [x0, x1] of [[-9.2, -4.9], [-4.2, 4.2], [4.9, 9.2]]) {
        const xm = (x0 + x1) / 2, w = x1 - x0;
        for (let i = 0; i <= 6; i++) addBox(g, 0.07, 2.9, 0.07, blueFence, GX + x0 + w * i / 6, gy + 1.55, GZ + 0.06, 0, false);
        addBox(g, w, 0.12, 0.10, blueFence, GX + xm, gy + 2.55, GZ + 0.06, 0, false);
        addBox(g, w, 0.12, 0.10, blueFence, GX + xm, gy + 0.9, GZ + 0.06, 0, false);
      }
      const roofBase = gy + 6.70;
      const roof = gableRoof(24.8, 4.2, 1.8, matGrayTile);
      roof.position.set(GX, roofBase + 0.18, GZ); g.add(roof);
      for (const zSide of [-1, 1]) addBox(g, 25.0, 0.20, 0.24, grayStone, GX, roofBase + 0.16, GZ + zSide * 2.11, 0, true);
      addBox(g, 24.0, 0.32, 0.44, grayStone, GX, roofBase + 0.18 + 1.8 + 0.06, GZ, 0, true);
      for (const sx of [-1, 1]) {
        const tip = addBox(g, 1.25, 0.28, 0.38, grayStone, GX + sx * 12.4, roofBase + 0.18 + 1.8 + 0.46, GZ, 0, true);
        tip.rotation.z = sx * 0.55;
      }
      addDrapeRect(GX, GZ + 5.0, 32, 9.0, matBeige, 0.16, 0, 3.0);   // 门前铺装（中华路北侧）
    })();

    // ---------- 10. 园路网络（卫星可见红褐色铺装路网，贴地形） ----------
    const PATHS = [
      { pts: [[-3738, 369], [-3750, 372], [-3762, 380], [-3778, 395], [-3800, 414], [-3814, 436], [-3818, 452], [-3825, 465], [-3829.0, 470]], w: 2.8 },
      { pts: [[-3853.8, 479.2], [-3848, 498], [-3838, 520], [-3829, 536]], w: 3.2 },
      { pts: [[-3760, 352], [-3746, 366], [-3732, 388], [-3715, 415], [-3696, 447], [-3678, 480], [-3664, 505], [-3660, 524]], w: 3.0 },
      { pts: [[-3808, 553], [-3795, 551], [-3782, 549], [-3768, 546], [-3756, 540]], w: 2.8 },
      { pts: [[-3716, 566], [-3710, 581], [-3688, 582], [-3658, 577], [-3645, 568]], w: 2.8 },
      { pts: [[-3650, 566], [-3640, 582], [-3650, 602], [-3675, 620], [-3710, 632]], w: 2.8 },
      { pts: [[-3726, 350], [-3748, 336], [-3762, 326]], w: 2.4 },
    ];
    // R40 P2-R39-4：已绘红路的中心线段表，供园内 OSM 路去重（间距 <3 m 视为重复/平行合并）与台阶避让
    const redSegs = [];
    const pushRedSegs = (pts, w) => { for (let i = 0; i + 1 < pts.length; i++) redSegs.push({ a: pts[i], b: pts[i + 1], w }); };
    const nearRedRoad = (x, z) => { for (const s of redSegs) if (segDist(x, z, s.a, s.b) < 3.0) return true; return false; };
    const pathLen = (pts) => { let L = 0; for (let i = 1; i < pts.length; i++) L += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); return L; };
    const drawParkPath = (pp) => {
      const samples = resampleLine(pp.pts, 3.0, 1.5);
      let cur = [], curLen = 0, steep = [], steepLen = 0;
      const fl = () => { if (cur.length >= 2 && curLen >= 4.5) { addPath(cur, pp.w, matRedPath, 0.09); pushRedSegs(cur, pp.w); } cur = []; curLen = 0; };
      const flS = () => { if (steep.length >= 2 && steepLen >= 4.0) { addStoneSteps(steep, pp.w); pushRedSegs(steep, pp.w); } steep = []; steepLen = 0; };
      for (const s of samples) {
        const slope = Math.max(Math.abs(terrain(s[0] + 1.5, s[1]) - terrain(s[0] - 1.5, s[1])), Math.abs(terrain(s[0], s[1] + 1.5) - terrain(s[0], s[1] - 1.5))) / 3;
        if (slope > 0.30) {
          fl();
          if (steep.length) steepLen += Math.hypot(s[0] - steep[steep.length - 1][0], s[1] - steep[steep.length - 1][1]);
          steep.push(s);
        } else {
          flS();
          if (cur.length) curLen += Math.hypot(s[0] - cur[cur.length - 1][0], s[1] - cur[cur.length - 1][1]);
          cur.push(s);
        }
      }
      fl(); flS();
    };
    for (const p of PATHS) drawParkPath(p);
    // 环湖外圈红褐园路（沿新湖岸外扩 4.3 m，绕过跨湖桥/东岸长廊/南岸水榭）
    const loopRing = resampleRing(offsetRingClosed(lakeRing, 4.3), 4.0, 3);
    let seg = [];
    const flushLoop = () => { if (seg.length >= 2) { addPath(seg, 2.4, matRedPath, 0.08); pushRedSegs(seg, 2.4); } seg = []; };
    for (const p of loopRing) {
      const nearBridge = segDist(p[0], p[1], [bridge.x, bridge.z - 15], [bridge.x, bridge.z + 15]) < 5.4;
      const nearHall = Math.abs(p[0] + 3694) < 13 && Math.abs(p[1] - 568.5) < 8.5;
      const nearEastCorr = segDist(p[0], p[1], [-3698, 532], [-3648, 555]) < 4.6;
      const bad = nearBridge || nearHall || nearEastCorr || pointInRing(p[0], p[1], lakeRaw) || distToRing(p[0], p[1], lakeRaw) < 3.4;
      if (bad) { flushLoop(); } else seg.push(p);
    }
    flushLoop();
    // R39 P2-R38-1 / R40：公园多边形内 OSM 道路（占比≥50%）改绘红褐园路，不再走城市道路；桥路仅由城市桥系统绘制一次
    const parkRoadSet = new Set(), parkRoads = [], parkRoadSegs = [];
    let steepRuns = 0;
    function addStoneSteps(wps, roadW) {
      // 3 m 宽石阶：0.9 m 踏面，顶面压在本级踏面最高地形之上，侧壁落到本级最低地形以下，避免被坡面掩成三角片
      const dense = resampleLine(wps, 0.9, 0.45);
      for (let i = 0; i < dense.length; i++) {
        const p = dense[i];
        const q = dense[Math.min(dense.length - 1, i + 1)];
        let dx = q[0] - p[0], dz = q[1] - p[1]; const dl = Math.hypot(dx, dz) || 1; dx /= dl; dz /= dl;
        const nx = -dz, nz = dx, hw = roadW / 2, hl = 0.55;
        let tmax = -1e9, tmin = 1e9;
        for (const a of [-hl, 0, hl]) for (const b of [-hw, 0, hw]) {
          const y = terrain(p[0] + dx * a + nx * b, p[1] + dz * a + nz * b);
          if (y > tmax) tmax = y; if (y < tmin) tmin = y;
        }
        const top = tmax + 0.06, bot = tmin - 0.22, h = top - bot;
        addBox(g, roadW, h, Math.min(1.25, dl + 0.30), stepStone, p[0], (top + bot) / 2, p[1], Math.atan2(dx, dz), true);
      }
    }
    for (const r of DATA.roads || []) {
      if ((r.c ?? 0) < 2 || r.b) continue;
      const flat = r.p || []; if (flat.length < 4) continue;
      const pts = []; for (let i = 0; i + 1 < flat.length; i += 2) pts.push([flat[i], flat[i + 1]]);
      let ins = 0; for (const q of pts) if (pointInRing(q[0], q[1], parkRing)) ins++;
      if (ins / pts.length < 0.5) continue;
      const samples = resampleLine(pts, 3.4, 2);
      parkRoadSet.add(r); parkRoads.push({ c: r.c, w: r.w || 0 });
      const ww = clamp((r.w || 0) <= 3 ? 2.4 : (r.w || 0) <= 5 ? 2.6 : 2.8, 2.2, 3.0);
      let cur = [], curLen = 0, steep = [], steepLen = 0;
      const fl = () => { if (cur.length >= 3 && curLen >= 9.0) { addPath(cur, ww, matRedPath, 0.10); parkRoadSegs.push({ pts: cur.slice(), w: ww }); pushRedSegs(cur, ww); } cur = []; curLen = 0; };
      const flSteep = () => { if (steep.length >= 3 && steepLen >= 6.0) { addStoneSteps(steep, ww); pushRedSegs(steep, ww); steepRuns++; } steep = []; steepLen = 0; };
      for (const s of samples) {
        const inPark = pointInRing(s[0], s[1], parkRing);
        const slope = Math.max(Math.abs(terrain(s[0] + 1.5, s[1]) - terrain(s[0] - 1.5, s[1])), Math.abs(terrain(s[0], s[1] + 1.5) - terrain(s[0], s[1] - 1.5))) / 3;
        const clearOfPlaza = Math.hypot(s[0] + 3843, s[1] - 470) >= 28.0 && Math.hypot(s[0] - MON.x, s[1] - MON.z) >= 23.0 && !(s[0] > -3760 && s[0] < -3706 && s[1] > 329 && s[1] < 360);
        const valid = inPark && clearOfPlaza && !nearRedRoad(s[0], s[1]);
        if (valid && slope > 0.30) {
          fl();
          if (steep.length) steepLen += Math.hypot(s[0] - steep[steep.length - 1][0], s[1] - steep[steep.length - 1][1]);
          steep.push(s); continue;
        }
        flSteep();
        if (valid) {
          if (cur.length) curLen += Math.hypot(s[0] - cur[cur.length - 1][0], s[1] - cur[cur.length - 1][1]);
          cur.push(s);
        } else fl();
      }
      fl(); flSteep();
    }
    // 园路作为乔木/路灯避让
    const allPathPts = []; for (const p of PATHS) allPathPts.push({ pts: p.pts, w: p.w });
    for (let i = 0; i < loopRing.length - 1; i++) allPathPts.push({ pts: [loopRing[i], loopRing[i + 1]], w: 2.4 });
    for (const s of parkRoadSegs) allPathPts.push(s);

    // ---------- 11. 植被：滨水垂柳 + 成熟乔木密集林 + 灌木/花卉 ----------
    const nearRoads = [];
    for (const r of DATA.roads || []) {
      if (parkRoadSet.has(r)) continue;
      const flat = r.p || [];
      for (let i = 0; i + 3 < flat.length; i += 2) {
        const ax = flat[i], az = flat[i + 1], bx = flat[i + 2], bz = flat[i + 3];
        if (Math.max(ax, bx) < -3945 || Math.min(ax, bx) > -3600 || Math.max(az, bz) < 300 || Math.min(az, bz) > 680) continue;
        nearRoads.push({ a: [ax, az], b: [bx, bz], hw: Math.max(3, (r.w || 8) / 2 + 2.5) });
      }
    }
    const nearBuildings = [];
    for (const b of DATA.buildings || []) {
      const flat = b.p || []; let minx = 1e9, maxx = -1e9, minz = 1e9, maxz = -1e9;
      for (let i = 0; i + 1 < flat.length; i += 2) { minx = Math.min(minx, flat[i]); maxx = Math.max(maxx, flat[i]); minz = Math.min(minz, flat[i + 1]); maxz = Math.max(maxz, flat[i + 1]); }
      if (maxx < -3940 || minx > -3600 || maxz < 300 || minz > 680) continue;
      const ring = ringFrom(flat); nearBuildings.push({ ring, minx: minx - 2, maxx: maxx + 2, minz: minz - 2, maxz: maxz + 2 });
    }
    function inBuilding(x, z) {
      for (const b of nearBuildings) { if (x < b.minx || x > b.maxx || z < b.minz || z > b.maxz) continue; if (pointInRing(x, z, b.ring)) return true; }
      return false;
    }
    function nearRoad(x, z) { for (const r of nearRoads) if (segDist(x, z, r.a, r.b) < r.hw) return true; return false; }
    // R39 P1-R38-1：真实 OSM 公园多边形作种植边界（卫星林冠覆盖全区）
    const plantPoly = parkRing;
    function nearAnyPath(x, z, extra) {
      for (const pp of allPathPts) if (distToLine(x, z, pp.pts) < pp.w / 2 + (extra || 1.5)) return true;
      return false;
    }
    function clearForTree(x, z, isWillow) {
      if (!pointInRing(x, z, plantPoly)) return false;
      if (pointInRing(x, z, lakeRaw) || distToRing(x, z, lakeRaw) < (isWillow ? 6.6 : 8.2)) return false;
      if (Math.hypot(x - MON.x, z - MON.z) < 23.5) return false;
      if (Math.hypot(x + 3843, z - 470) < 23.5) return false;
      if (Math.abs(x + 3778) < 23.5 && Math.abs(z - 348) < 19.5) return false;
      if (Math.abs(x + 3733) < 27 && Math.abs(z - 344) < 15) return false;
      if (Math.abs(x + 3738) < 14 && Math.abs(z - 361) < 10) return false;
      if (Math.abs(x + 3694) < 19 && Math.abs(z - 568.5) < 12) return false;
      if (Math.abs(x + 3694) < 10 && z > 575 && z < 602) return false;
      if (segDist(x, z, [-3698, 532], [-3648, 555]) < 5.2) return false;
      if (segDist(x, z, [bridge.x, bridge.z - 15], [bridge.x, bridge.z + 15]) < 5.0) return false;
      if (distToRing(x, z, quayOut) < 1.8) return false;
      if (nearAnyPath(x, z, isWillow ? 1.0 : 2.0)) return false;
      if (nearRoad(x, z)) return false;
      if (inBuilding(x, z)) return false;
      return true;
    }
    let willows = 0;
    function addWillow(x, z) {
      const y = terrain(x, z);
      addCyl(g, 0.20, 0.34, 4.4, 6, trunkCol, x, y + 2.2, z, true);
      // 斜向水面一侧的树冠（垂柳）
      const toLake = [polyCentroid(lakeRaw)[0] - x, polyCentroid(lakeRaw)[1] - z]; const tl = Math.hypot(toLake[0], toLake[1]) || 1;
      const ox = toLake[0] / tl * 1.8, oz = toLake[1] / tl * 1.8;
      for (let k = 0; k < 3; k++) {
        const c = new THREE.Mesh(new THREE.SphereGeometry(1, 7, 5), k % 2 ? willowA : willowB);
        c.scale.set(3.0 + (k % 2) * 0.6, 1.3 + (k % 2) * 0.3, 3.0 + ((k + 1) % 2) * 0.5);
        c.position.set(x + ox * (0.4 + k * 0.4) + (k - 1) * 1.2, y + 4.2 + k * 0.45, z + oz * (0.4 + k * 0.4) + (k % 2 ? 1.0 : -1.0));
        c.castShadow = true; g.add(c);
      }
      // 垂枝（细长盒）
      for (let k = 0; k < 5; k++) { const bx = x + (k - 2) * 0.9 + ox, bz = z + (k % 2 ? 0.8 : -0.8) + oz; addBox(g, 0.09, 2.6, 0.09, k % 2 ? willowA : willowB, bx, y + 2.9, bz, 0, false); }
    }
    const willowRing = offsetRingClosed(lakeRing, 7.4);
    for (const p of resampleRing(willowRing, 15.0, 4)) {
      if (willows >= 26) break;
      if (clearForTree(p[0], p[1], true)) { addWillow(p[0], p[1]); willows++; }
    }
    let trees = 0, canopyArea = 0; const treePts = [], treeRecs = [];
    // R39 P1-R38-1：成熟乔木 8~13 m、冠幅 r4.2~5.8 m，林冠覆盖 ≥45%；共享低段数几何控制三角形预算
    const trunkGeo = new THREE.CylinderGeometry(0.20, 0.46, 1, 6, 1);
    const blobGeoA = new THREE.SphereGeometry(1, 6, 4), blobGeoB = new THREE.SphereGeometry(1, 5, 3);
    function addTree(x, z, rnd) {
      const y = terrain(x, z), h = 8.0 + rnd() * 5.0, s = 4.2 + rnd() * 1.6;
      const tr = new THREE.Mesh(trunkGeo, trunkCol); tr.scale.set(1, h, 1); tr.position.set(x, y + h / 2, z); tr.castShadow = true; g.add(tr);
      const m1 = leafPal[Math.floor(rnd() * leafPal.length)];
      const c1 = new THREE.Mesh(blobGeoA, m1);
      c1.scale.set(s, s * 0.72, s); c1.position.set(x, y + h + s * 0.25, z); c1.castShadow = true; g.add(c1);
      const c2 = new THREE.Mesh(blobGeoB, leafPal[Math.floor(rnd() * leafPal.length)]);
      c2.scale.set(s * 0.68, s * 0.55, s * 0.68); c2.position.set(x + (rnd() - 0.5) * s * 1.05, y + h + s * 0.55, z + (rnd() - 0.5) * s * 1.05); c2.castShadow = true; g.add(c2);
      const rec = { x, z, s, meshes: [tr, c1, c2] };
      if (rnd() > 0.45) { const c3 = new THREE.Mesh(blobGeoB, leafPal[Math.floor(rnd() * leafPal.length)]); c3.scale.set(s * 0.58, s * 0.48, s * 0.58); c3.position.set(x + (rnd() - 0.5) * s * 1.15, y + h + s * 0.18, z + (rnd() - 0.5) * s * 1.15); c3.castShadow = true; g.add(c3); rec.meshes.push(c3); }
      canopyArea += Math.PI * s * s;   // Σπs²（逐株冠幅投影累加，未去重叠；另给栅格并集 canopyUnionPct）
      treeRecs.push(rec);
      return s;
    }
    const rndTree = rng(20261226);
    let tries = 0;
    while (trees < 760 && tries < 80000) {
      tries++;
      const x = -3940 + rndTree() * 320, z = 330 + rndTree() * 330;
      if (!clearForTree(x, z, false)) continue;
      if (treePts.some((q) => Math.hypot(q[0] - x, q[1] - z) < 4.55)) continue;
      const s = addTree(x, z, rndTree); treePts.push([x, z, s]); trees++;
    }
    // R41 P3-R40-2：机位净空——03 纪念塔主视角机位 (-3803,56,566) 半径 12 m 内的乔木不种（否则近景树冠遮挡右侧约 40% 画面）。
    // 只删除相机附近已生成的树，不重排拒绝采样序列，避免整园树位漂移；单株/少数株数量与林冠覆盖率同步扣除。
    let cameraCleared = 0;
    for (let i = treeRecs.length - 1; i >= 0; i--) {
      const rec = treeRecs[i];
      if (Math.hypot(rec.x + 3803, rec.z - 566) < 12.0) {
        for (const m of rec.meshes) g.remove(m);
        canopyArea -= Math.PI * rec.s * rec.s;
        treePts.splice(i, 1); treeRecs.splice(i, 1); trees--; cameraCleared++;
      }
    }
    // 林下灌木 / 棕榈 / 竹丛 340+（优先绕树根分布，避湖/铺装/建筑/道路）
    let shrubs = 0; const rndShrub = rng(7712);
    function shrubClear(x, z) {
      if (!pointInRing(x, z, parkRing)) return false;
      if (pointInRing(x, z, lakeRaw) || distToRing(x, z, lakeRaw) < 4.2) return false;
      if (Math.hypot(x - MON.x, z - MON.z) < 21.5) return false;
      if (Math.hypot(x + 3843, z - 470) < 18.5) return false;
      if (Math.abs(x + 3778) < 21 && Math.abs(z - 348) < 17.5) return false;
      if (Math.abs(x + 3733) < 25 && Math.abs(z - 344) < 13.5) return false;
      if (Math.abs(x + 3694) < 16 && Math.abs(z - 568.5) < 9.5) return false;
      if (segDist(x, z, [-3698, 532], [-3648, 555]) < 4.4) return false;
      if (segDist(x, z, [bridge.x, bridge.z - 15], [bridge.x, bridge.z + 15]) < 4.6) return false;
      if (distToRing(x, z, quayOut) < 0.8) return false;
      if (nearAnyPath(x, z, 0.35)) return false;
      if (nearRoad(x, z)) return false;
      if (inBuilding(x, z)) return false;
      return true;
    }
    for (let i = 0; i < 1400 && shrubs < 360; i++) {
      const tp = treePts[Math.floor(rndShrub() * treePts.length)];
      const ang = rndShrub() * TAU, rr = 1.4 + rndShrub() * 2.4;
      const x = tp[0] + Math.cos(ang) * rr, z = tp[1] + Math.sin(ang) * rr;
      if (!shrubClear(x, z)) continue;
      const y = terrain(x, z), type = rndShrub();
      const s = 0.62 + rndShrub() * 0.55;
      if (type < 0.14) {           // 棕榈：细干 + 伞叶
        const ph = 1.7 + rndShrub() * 1.0;
        addCyl(g, 0.12, 0.18, ph, 5, trunkCol, x, y + ph / 2, z, false);
        for (let k = 0; k < 5; k++) { const a = k / 5 * TAU + rndShrub() * 0.3; const lf = new THREE.Mesh(blobGeoB, leafB); lf.scale.set(1.15, 0.16, 0.42); lf.position.set(x + Math.cos(a) * 0.78, y + ph + 0.08, z + Math.sin(a) * 0.78); lf.rotation.y = -a; lf.rotation.z = 0.32; lf.castShadow = true; g.add(lf); }
      } else if (type < 0.30) {    // 竹丛：细竿 + 叶团
        for (let k = 0; k < 3; k++) { const bx = x + (rndShrub() - .5) * 0.7, bz = z + (rndShrub() - .5) * 0.7, bh = 2.2 + rndShrub() * 1.2; addCyl(g, 0.045, 0.055, bh, 4, leafB, bx, y + bh / 2, bz, false); const lf = new THREE.Mesh(blobGeoB, k % 2 ? leafA : leafB); lf.scale.set(0.55, 0.42, 0.55); lf.position.set(bx, y + bh, bz); g.add(lf); }
      } else {                      // 灌木球
        const m = new THREE.Mesh(blobGeoB, rndShrub() > 0.5 ? leafA : leafB);
        m.scale.set(s, s * 0.78, s); m.position.set(x, y + s * 0.55, z); m.castShadow = true; g.add(m);
      }
      shrubs++;
    }
    // 水下/岸边芦苇丛（湖岸外扩 0.5m）
    const rndReed = rng(991);
    for (const p of resampleRing(offsetRingClosed(lakeRing, 0.7), 13, 6)) {
      if (Math.hypot(p[0] - bridge.x, p[1] - bridge.z) < 5.5) continue;
      if (segDist(p[0], p[1], [-3698, 532], [-3648, 555]) < 3.2) continue;
      if (rndReed() > 0.65) continue;
      for (let k = 0; k < 5; k++) { const rx = p[0] + (rndReed() - .5) * 1.6, rz = p[1] + (rndReed() - .5) * 1.6; addBox(g, 0.07, 0.8 + rndReed() * 0.7, 0.07, k % 2 ? willowA : leafB, rx, WATER + 0.35, rz, 0, false); }
    }

    // ---------- 12. 园灯与坐凳 ----------
    function addLamp(x, z, baseY) {
      addCyl(g, 0.07, 0.11, 3.15, 6, darkIron, x, baseY + 1.575, z, false);
      addBox(g, 0.4, 0.1, 0.4, darkIron, x, baseY + 3.18, z, 0, false);
      addBox(g, 0.36, 0.42, 0.36, darkIron, x, baseY + 3.42, z, 0, false);
      const bulb = box(0.24, 0.28, 0.24, glowWarm, x, baseY + 3.42, z); g.add(bulb);
      addBox(g, 0.44, 0.1, 0.44, darkIron, x, baseY + 3.66, z, 0, false);
    }
    let lamps = 0;
    for (const pp of PATHS) {
      for (const p of resampleLine(pp.pts, 30, 14)) {
        if (pointInRing(p[0], p[1], lakeRaw) || distToRing(p[0], p[1], lakeRaw) < 4.5) continue;
        if (Math.hypot(p[0] - MON.x, p[1] - MON.z) < 21 || Math.hypot(p[0] + 3843, p[1] - 470) < 19.5) continue;
        // R39 P2-R38-5：门前广场中轴不放园灯（避免遮挡门楼）
        if (p[0] > -3758 && p[0] < -3710 && p[1] > 331 && p[1] < 362) continue;
        addLamp(p[0], p[1], terrain(p[0], p[1]) + 0.06); lamps++;
      }
    }
    for (const p of resampleRing(offsetRingClosed(lakeRing, quayW - 0.55), 29, 11)) {
      if (segDist(p[0], p[1], [bridge.x, bridge.z - 15], [bridge.x, bridge.z + 15]) < 3.6) continue;
      if (segDist(p[0], p[1], [-3698, 532], [-3648, 555]) < 3.2) continue;
      if (Math.abs(p[0] + 3694) < 12 && Math.abs(p[1] - 568.5) < 6.5) continue;
      addLamp(p[0], p[1], TOPY); lamps++;
    }
    // 坐凳：纪念塔广场外环 8 张、圆花园 4 张、环湖步道 12 张
    function addBench(x, z, baseY, yaw) {
      const fr = new THREE.Group(); fr.position.set(x, baseY, z); fr.rotation.y = yaw; g.add(fr);
      addBox(fr, 1.85, 0.10, 0.46, paleStone, 0, 0.46, 0, 0, false);
      addBox(fr, 1.85, 0.40, 0.10, paleStone, 0, 0.74, -0.24, 0, false).rotation.x = -0.14;
      for (const sx of [-0.72, 0.72]) addBox(fr, 0.16, 0.42, 0.42, concrete, sx, 0.21, 0, 0, false);
    }
    for (let k = 0; k < 8; k++) { const a = k / 8 * TAU + 0.2, x = MON.x + Math.cos(a) * 19.8, z = MON.z + Math.sin(a) * 19.8; addBench(x, z, terrain(x, z) + 0.16, -a + Math.PI / 2); }
    for (let k = 0; k < 4; k++) { const a = k / 4 * TAU + Math.PI / 4, x = -3843 + Math.cos(a) * 11.4, z = 470 + Math.sin(a) * 11.4; addBench(x, z, terrain(x, z) + 0.16, -a + Math.PI / 2); }
    let benches = 8 + 4;
    for (const p of resampleRing(offsetRingClosed(lakeRing, quayW - 0.75), 34, 21)) {
      if (benches >= 28) break;
      if (segDist(p[0], p[1], [bridge.x, bridge.z - 15], [bridge.x, bridge.z + 15]) < 4.0) continue;
      if (segDist(p[0], p[1], [-3698, 532], [-3648, 555]) < 3.6) continue;
      if (Math.abs(p[0] + 3694) < 13 && Math.abs(p[1] - 568.5) < 7.4) continue;
      const lc = polyCentroid(lakeRaw); const yaw = Math.atan2(lc[0] - p[0], lc[1] - p[1]);
      addBench(p[0], p[1], TOPY, yaw); benches++;
    }

    // R40 P2-R39-1：2 m 栅格并集林冠覆盖率（树冠投影去重叠后占公园面积比例）
    let gridIn = 0, gridCov = 0;
    {
      let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
      for (const [x, z] of parkRing) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
      for (let x = x0 + 1; x < x1; x += 2) for (let z = z0 + 1; z < z1; z += 2) {
        if (!pointInRing(x, z, parkRing)) continue; gridIn++;
        for (const t of treePts) { if (Math.hypot(t[0] - x, t[1] - z) <= t[2]) { gridCov++; break; } }
      }
    }
    const canopyUnionPct = gridIn ? +(gridCov / gridIn * 100).toFixed(1) : 0;

    // ---------- 合批入场景 ----------
    const st0 = mergeStaticGroup(g);
    const st1 = mergeColorLambert(g);
    g.updateMatrixWorld(true);
    getScene().add(g);
    if (typeof getLandmarkGroups === 'function') getLandmarkGroups().push({ lm, group: g });
    g.userData.zgCaidengPark = {
      source: 'Esri World Imagery z18 (2026-12-26) + Baidu panorama 2015-05 + DEM cross-check',
      waterY: +WATER.toFixed(2), quayTop: +TOPY.toFixed(2), lakeArea: lakePoly.a, lakePts: lakeRaw.length,
      bridge: { x: bridge.x, z: bridge.z, len: bridge.len, deckY: +bridge.deckY.toFixed(2) },
      corridor: { a: [-3698, 532], b: [-3648, 555], len: +Math.hypot(50, 23).toFixed(1) },
      southHall: { x: -3694, z: 568.5 },
      monument: { x: MON.x, z: MON.z, height: MON.height, base: MON.base },
      gate: { x: GATE.x, z: GATE.z, y: +gateY.toFixed(2), totalH: GATE.totalH },
      parterre: { x: -3778, z: 348 }, circleGarden: { x: -3843, z: 470, r: 14.5 },
      parkArea: +parkArea.toFixed(0), trees, willows, shrubs, cameraClearTrees: cameraCleared, cameraClear: { cam03: [-3803, 566], r: 12 }, canopyArea: Math.round(canopyArea), canopyPct: +(canopyArea / parkArea * 100).toFixed(1), canopyUnionPct, canopyPctNote: 'canopyPct=Σπs²未去重叠；canopyUnionPct=2m栅格并集',
      parkRoadsReplaced: parkRoads.length, steepStepsRuns: steepRuns, lamps, benches, removed: ['三孔石拱桥', '50.8m木构风雨长廊', '白色方尖碑', '北山百级石阶', '转马/海盗船/大象梭梭板', '芙蓉亭', '四门牌楼', '游船码头'],
      merged: { static: st0.merged, color: st1.merged },
    };
    if (typeof window !== 'undefined') window.__zgCaidengPark = g.userData.zgCaidengPark;
  }
  return { buildCaidengPark };
}

