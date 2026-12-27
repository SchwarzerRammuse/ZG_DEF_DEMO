// V4.0 A1 模块拆分 · world/terrain-build：地形/建成区铺装/道路/桥梁/隧道/水面/绿地生成
// 原 game.js 的 LAYER / LAYERED / TN_SEGS / CONFORM_ON / layerize / buildGround / buildUrbanGround / buildRoads /
// buildBridges / inTunnel / buildTunnels / buildWaterRibbon / buildNature 逐字迁出；scene / QUALITY 以 getter 注入。
import { chunkStaticMesh, chunkingEnabled } from '../render/static-chunks.js';
import { MATERIAL_IDS, tagMaterial } from '../render/material-id.js';
import { forEachTerrainCell } from '../core/terrain.js';
import { MODEL_DISTRICT } from '../../tools/landmarks.mjs';
import { SHIZIKOU, HOSPITAL_ROADS, HOSPITAL_SITE_POLY, pointInRing } from '../../tools/hospital-model.mjs';

export function createTerrainBuild({ chunkCuller, THREE, TERR, DATA, getScene, terrSample, drapeCut, BR, getQuality, hash01, clamp, waterYFor, WATER_Y, makeRoadTexture, makeRoadMaterial, makeGroundTexture, makeGreenTexture, makeUrbanTexture, makeWaterMaterial, _buildRibbonGeometry, _buildConformalPolygons, _buildPolygons, _buildWaterRibbon }) {
  let waterMat = null;
  // R39：彩灯公园多边形识别（供园内 OSM 道路改红褐园路跳过、绿地分块着色）
  const _cdRingFrom = (flat) => { const r = []; for (let i = 0; i + 1 < flat.length; i += 2) r.push([flat[i], flat[i + 1]]); return r; };
  const _cdPin = (x, z, r) => { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const xi = r[i][0], zi = r[i][1], xj = r[j][0], zj = r[j][1]; if (((zi > z) !== (zj > z)) && (x < (xj - xi) * (z - zi) / (zj - zi) + xi)) c = !c; } return c; };
  let _cdParkCache;
  function cdPark() {
    if (_cdParkCache !== undefined) return _cdParkCache;
    let best = null, bestA = 0;
    for (const p of DATA.parks || []) {
      const r = _cdRingFrom(p.p || []); if (r.length < 4) continue;
      let a = 0; for (let i = 0, j = r.length - 1; i < r.length; j = i++) a += r[j][0] * r[i][1] - r[i][0] * r[j][1];
      a = Math.abs(a / 2);
      if (a > bestA && _cdPin(-3739, 529, r)) { bestA = a; best = { poly: p, ring: r }; }
    }
    _cdParkCache = best; return best;
  }
  function cdParkRoad(r) {
    const cd = cdPark(); if (!cd || r.b || r.c < 2 || !r.p || r.p.length < 4) return false;
    let n = 0, tot = 0;
    for (let i = 0; i + 1 < r.p.length; i += 2) { tot++; if (_cdPin(r.p[i], r.p[i + 1], cd.ring)) n++; }
    return tot > 0 && n / tot >= 0.5;
  }
  // R41 P3-R40-3：彩灯公园湖面多边形（与 caideng-park 同口径：质心近 -3739,529、≥30 点）。
  // 园内 OSM 人行道（c=3，如 x=-3688 南北向便道）实际直接穿过湖面；buildRoads 原来会按灰色车行道/步道画出来，
  // 在 06/02b 机位形成 x≈-3694 宽约 3 m 的浅色条带。这里把这类道路在湖内的部分裁掉，只保留岸上段。
  let _cdLakeCache;
  function cdLake() {
    if (_cdLakeCache !== undefined) return _cdLakeCache;
    let best = null;
    for (const w of DATA.water || []) {
      const r = _cdRingFrom(w.p || []); if (r.length < 30) continue;
      let cx = 0, cz = 0; for (const q of r) { cx += q[0]; cz += q[1]; }
      cx /= r.length; cz /= r.length;
      if (Math.hypot(cx + 3739, cz - 529) < 30) { best = r; break; }
    }
    _cdLakeCache = best; return best;
  }
  function cdClipRoadOutsideLake(flat) {
    const ring = cdLake(); if (!ring) return [flat];
    const n = ring.length; const pieces = []; let cur = [];
    const flush = () => { if (cur.length >= 4) pieces.push(cur); cur = []; };
    for (let i = 0; i + 1 < flat.length; i += 2) {
      const ax = flat[i], az = flat[i + 1], bx = flat[i + 2], bz = flat[i + 3];
      const dx = bx - ax, dz = bz - az; const ts = [0, 1];
      for (let k = 0; k < n; k++) {
        const c = ring[k], d = ring[(k + 1) % n]; const ex = d[0] - c[0], ez = d[1] - c[1];
        const den = dx * ez - dz * ex; if (Math.abs(den) < 1e-9) continue;
        const rx = c[0] - ax, rz = c[1] - az;
        const t = (rx * ez - rz * ex) / den, u = (rx * dz - rz * dx) / den;
        if (t > 0 && t < 1 && u >= 0 && u <= 1) ts.push(t);
      }
      ts.sort((p, q) => p - q);
      for (let j = 0; j + 1 < ts.length; j++) {
        const t0 = ts[j], t1 = ts[j + 1]; if (t1 - t0 < 1e-6) continue;
        const tm = (t0 + t1) / 2; const mx = ax + dx * tm, mz = az + dz * tm;
        if (_cdPin(mx, mz, ring)) { flush(); continue; }
        const x0 = ax + dx * t0, z0 = az + dz * t0, x1 = ax + dx * t1, z1 = az + dz * t1;
        if (!cur.length) cur = [x0, z0, x1, z1];
        else if (Math.hypot(cur[cur.length - 2] - x0, cur[cur.length - 1] - z0) < 1e-4) cur.push(x1, z1);
        else { flush(); cur = [x0, z0, x1, z1]; }
      }
    }
    flush(); return pieces.length ? pieces : [flat];
  }
  function cdParkColor(poly, x, z) {
    // 卫星色块：草坪仅限花坛园周边/圆花园外环/东岸局部/南草坪，其余为林下暗绿-褐土
    if (x > -3800 && x < -3756 && z > 330 && z < 366) return [86, 112, 60];
    if (Math.hypot(x + 3843, z - 470) < 18) return [88, 114, 62];
    if (x > -3672 && x < -3638 && z > 535 && z < 588) return [84, 108, 58];
    if (x > -3732 && x < -3688 && z > 584 && z < 628) return [82, 106, 56];
    const gx = Math.floor((x + 3910) / 7), gz = Math.floor((z - 330) / 7);
    const n = hash01 ? hash01((gx * 73856093) ^ (gz * 19349663)) : 0.5;
    const n2 = hash01 ? hash01((gx * 83492791) ^ (gz * 2971215073)) : 0.3;
    // R40 P2-R39-1：褐土阈值 0.66→0.79（约 34%→21%），亮草坪整体压暗约 12%
    if (n2 > 0.79) return [Math.round(58 + n * 15), Math.round(50 + n * 13), Math.round(37 + n * 10)];   // 林下枯叶褐土斑块
    return [Math.round(34 + n * 16), Math.round(50 + n * 16), Math.round(26 + n * 10)];
  }
  // V3.8.2 S1：地表分层深度策略（polygonOffset + renderOrder），消除多层贴地贴图的 z-fighting。
  // V4.5 B7：新增 clip-space 深度偏移替代方案（顶点着色器 gl_Position.z -= k_layer * gl_Position.w），
  //   polygonOffset 保留为 A/B 对照与回退路径；?bias=po|clip|both|off 或 __zgCtl.layers(mode) 切换。
  // 层级自下而上：地形 0 < 建成区铺装 1 < 绿地/林地/公园 2 < 人行道 3 < 道路 4 < 铁轨 5 < 水域 6
  const LAYER = { pave: 1, green: 2, walk: 3, road: 4, rail: 5, water: 6 };
  const LAYER_MAT_ID = { 1: MATERIAL_IDS.URBAN_PAVE, 2: MATERIAL_IDS.GREEN, 3: MATERIAL_IDS.WALK, 4: MATERIAL_IDS.ROAD_LOCAL, 5: MATERIAL_IDS.RAIL, 6: MATERIAL_IDS.WATER };
  const LAYERED = [];   // V3.8.2 S1：已分层的地表网格登记表（供 __zgCtl.layers 运行时开关做 A/B 探针）
  // V3.8.2 S1 修订：factor 收敛到 0.6~1.4（v2 探针实测：factor 1.6~4.6 在近景掠射角下偏移量被放大，
  // 老街/王爷庙近景闪烁反而上升；远景收益主要来自 near/far 精度与 units，故取小 factor + 递增 units）
  function layerOffset(level) { return { factor: -(0.5 + level * 0.15), units: -(1 + level * 2) }; }
  // B7：与 polygonOffset units 同口径的 clip-space 常量偏移（NDC z 每层多推 k）。
  //   OpenGL polygonOffset 的 r·units 在 24-bit 深度下等价于 NDC Δz = units·2^-23（depth 0..1 的 2 倍），
  //   故 k(level) = (1 + level·2) · 2^-23：level 1..6 = 3.58e-7…1.55e-6（与参考工程 level6 1.55e-6 一致）。
  const LAYER_CLIP_ULP = 1.1920928955078125e-7;   // 2^-23 = 2 × 2^-24
  const LAYER_BIAS_MODES = ['po', 'clip', 'both', 'off'];
  const LAYER_BIAS_DEFAULT = 'clip';               // B7 实测 clip 全机位 max 不劣于 polygonOffset；?bias=po 保留 A/B 与回退
  const BIAS_QUERY = new URLSearchParams(location.search).get('bias');
  let biasMode = LAYER_BIAS_MODES.includes(BIAS_QUERY) ? BIAS_QUERY : LAYER_BIAS_DEFAULT;
  function layerClipBias(level) { return (1 + level * 2) * LAYER_CLIP_ULP; }
  function attachClipBias(m, level, on) {
    if (!m.userData) m.userData = {};
    let u = m.userData.zgClipBias;
    if (!u) {
      u = { value: 0 };
      m.userData.zgClipBias = u;
      m.userData.zgClipK = layerClipBias(level);
      const prevOBC = m.onBeforeCompile;
      const hadOwnKey = Object.prototype.hasOwnProperty.call(m, 'customProgramCacheKey');
      const baseKey = hadOwnKey ? String(m.customProgramCacheKey()) : (prevOBC ? String(prevOBC) : '');
      const matId = (m.userData.zgMatId || 0);
      m.onBeforeCompile = function (shader, renderer) {
        if (prevOBC) prevOBC.call(this, shader, renderer);
        shader.uniforms.uZgLayerClip = u;
        shader.vertexShader = 'uniform float uZgLayerClip;\n' + shader.vertexShader.replace(
          '#include <project_vertex>',
          '#include <project_vertex>\n  gl_Position.z -= uZgLayerClip * gl_Position.w;'
        );
      };
      // B4 的道路/水材质 onBeforeCompile 通过闭包注入不同 GLSL；必须把材质 ID/旧回调源纳入 cache key，
      // 否则同参数 Lambert 材质会误复用第一份 program。
      m.customProgramCacheKey = function () { return 'zgLayerClip|' + level + '|' + matId + '|' + baseKey; };
    }
    u.value = on ? m.userData.zgClipK : 0;
  }
  function layerize(mesh, level) {
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    const off = layerOffset(level);
    const clipOn = biasMode === 'clip' || biasMode === 'both';
    const poOn = biasMode === 'po' || biasMode === 'both';
    for (const m of mats) {
      if (!m) continue;
      if (!(m.userData && m.userData.zgMatId)) tagMaterial(m, LAYER_MAT_ID[level] || MATERIAL_IDS.UNCLASSIFIED);
      m.polygonOffset = poOn;
      m.polygonOffsetFactor = poOn ? off.factor : 0;
      m.polygonOffsetUnits = poOn ? off.units : 0;
      attachClipBias(m, level, clipOn);
      m.needsUpdate = true;
    }
    mesh.renderOrder = biasMode === 'off' ? 0 : level;   // R30 P3-1：off 口径与旧 S1 全关一致（renderOrder 归零）
    mesh.userData.zgLayer = level;   // V3.8.2 S2：供 tools/check-ground.mjs 识别地表层
    LAYERED.push({ mesh, level });
    return mesh;
  }
  function setLayerBias(mode) {
    if (mode === true || mode === undefined) mode = LAYER_BIAS_DEFAULT;
    else if (mode === false || mode === null) mode = 'off';
    if (!LAYER_BIAS_MODES.includes(mode)) return false;
    biasMode = mode;
    const clipOn = mode === 'clip' || mode === 'both';
    const poOn = mode === 'po' || mode === 'both';
    for (const L of LAYERED) {
      L.mesh.renderOrder = mode === 'off' ? 0 : L.level;   // R30 P3-1：off 时归零（po/clip/both 保持 level 层序）
      const mats = Array.isArray(L.mesh.material) ? L.mesh.material : [L.mesh.material];
      const off = layerOffset(L.level);
      for (const m of mats) {
        if (!m) continue;
        const poChanged = !!m.polygonOffset !== poOn;
        m.polygonOffset = poOn;
        m.polygonOffsetFactor = poOn ? off.factor : 0;
        m.polygonOffsetUnits = poOn ? off.units : 0;
        if (m.userData && m.userData.zgClipBias) m.userData.zgClipBias.value = clipOn ? m.userData.zgClipK : 0;
        if (poChanged) m.needsUpdate = true;
      }
    }
    // R31 P3-2：chunkStaticScene 后原 LAYERED 网格多数已移出场景，拆块网格复制了 zgLayer；
    // 运行时 off/on 需同步覆盖场景内全部带 zgLayer 的网格，与 ?bias=off 构建口径一致。
    const scene = getScene && getScene();
    if (scene && typeof scene.traverse === 'function') {
      scene.traverse((o) => {
        if (o && o.userData && o.userData.zgLayer) o.renderOrder = mode === 'off' ? 0 : o.userData.zgLayer;
      });
    }
    return true;
  }

  // 贴地 ribbon 共形开关：默认开；?conform=0 关闭（调试 / 三角面归因用）
  const CONFORM_ON = new URLSearchParams(location.search).get('conform') !== '0';

  function buildRibbonGeometry(items, yBase, useUv, drape) {
    return _buildRibbonGeometry(items, yBase, useUv, drape, { THREE, TERR, CONFORM_ON, terrSample });
  }

  // （polygonGeometry 已废弃删除：无调用点；平面多边形水面由 buildPolygons 生成）

  // V3.8.2 S2：多边形按地形格裁剪 → 与地形三角网严格共形贴地（绿地/林地/公园）。
  // 原实现是「递归细分 + 顶点采样」，三角形仍会横跨地形格与格内对角线 → 坡地互相吞没（实测穿插面积 56%~59%）。
  // 新实现：先把多边形三角化，再把每个三角形按地形格矩形裁剪、再按格内对角线（b–c）裁成两块，
  // 每块都落在单个地形三角形内，顶点取该三角面上的精确高程 → 与地形严格平行，且三角面数反而更少。
  function buildConformalPolygons(list, y, colorFn, material) {
    return _buildConformalPolygons(list, y, colorFn, material, { THREE, TERR, drapeCut });
  }

  function buildPolygons(list, y, colorFn, opacity, material, drape) {
    return _buildPolygons(list, y, colorFn, opacity, material, drape, { THREE, QUALITY: getQuality(), drapeCut });
  }

  // 道路贴图：x 沿路长（8 米一循环），y 横跨路面（0..1）
  // =====================================================================
  //  WORLD BUILD
  // =====================================================================
  function buildGround() {
    const tex = makeGroundTexture();
    if (!TERR) {
      const geo = new THREE.PlaneGeometry(40000, 40000);
      geo.rotateX(-Math.PI / 2);
      const mat = tagMaterial(new THREE.MeshLambertMaterial({ map: tex }), MATERIAL_IDS.GROUND);
      const mesh = new THREE.Mesh(geo, mat);
      mesh.name = 'ground-fallback';   // V4.0 B2b P2-2：与地形分支重名分离（原 'ground'）
      mesh.position.y = 0;
      mesh.frustumCulled = false;
      mesh.receiveShadow = true;
      getScene().add(mesh);
      return;
    }
    // 非均匀网格：数据网格外再各加两圈延伸顶点（高度按边缘钳制），避免地图边缘露出空洞
    const xs = [TERR.x0 - 14000, TERR.x0 - 4200], zs = [TERR.z0 - 14000, TERR.z0 - 4200];
    for (let i = 0; i < TERR.nx; i++) xs.push(TERR.x0 + i * TERR.dx);
    for (let j = 0; j < TERR.nz; j++) zs.push(TERR.z0 + j * TERR.dz);
    xs.push(TERR.x0 + (TERR.nx - 1) * TERR.dx + 4200, TERR.x0 + (TERR.nx - 1) * TERR.dx + 14000);
    zs.push(TERR.z0 + (TERR.nz - 1) * TERR.dz + 4200, TERR.z0 + (TERR.nz - 1) * TERR.dz + 14000);
    const W = xs.length, H = zs.length;
    const pos = new Float32Array(W * H * 3), col = new Float32Array(W * H * 3), uv = new Float32Array(W * H * 2);
    for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
      const x = xs[i], z = zs[j], y = terrSample(x, z), k = j * W + i;
      pos[k * 3] = x; pos[k * 3 + 1] = y; pos[k * 3 + 2] = z;
      // 山坡提亮偏黄绿（城市台地保持原色），叠加低频斑驳
      const hN = clamp(y / 75, 0, 1);
      const n = hash01(x * 0.013 + z * 0.037) * 0.1 + 0.95;
      const a = (1.0 + hN * 0.42) * n;
      col[k * 3] = a * (0.94 + hN * 0.04); col[k * 3 + 1] = a * 1.02; col[k * 3 + 2] = a * 0.86;
      uv[k * 2] = x / 76.9; uv[k * 2 + 1] = z / 76.9;
    }
    const idx = [];
    const hf = TERR.hiFoot;
    for (let j = 0; j < H - 1; j++) for (let i = 0; i < W - 1; i++) {
      // C5a：高密窗口覆盖的底图单元不绘制（由下方 ground-terrain-hi 取代）
      const gi = i - 2, gj = j - 2;
      if (hf && gi >= hf.ci0 && gi < hf.ci1 && gj >= hf.cj0 && gj < hf.cj1) continue;
      const a = j * W + i, b = (j + 1) * W + i, c = a + 1, d = b + 1;
      idx.push(a, b, c, b, d, c);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    const mat = tagMaterial(new THREE.MeshLambertMaterial({ map: tex, vertexColors: true }), MATERIAL_IDS.GROUND);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = 'ground-terrain';   // V4.0 B2b P2-2：与无地形分支重名分离（原 'ground'）
    mesh.frustumCulled = false;
    mesh.receiveShadow = true;
    getScene().add(mesh);
    // C5a：局部 10 m 高密地形网格（与 55 m 底图窗口边界节点对齐，共用同一地面材质/顶点色公式）
    const hi = TERR.hi;
    if (hi) {
      const hw = hi.nx, hh = hi.nz, n = hw * hh;
      const hp = new Float32Array(n * 3), hc = new Float32Array(n * 3), hu = new Float32Array(n * 2);
      for (let j = 0; j < hh; j++) for (let i = 0; i < hw; i++) {
        const x = hi.x0 + i * hi.dx, z = hi.z0 + j * hi.dz, y = terrSample(x, z), k = j * hw + i;
        hp[k * 3] = x; hp[k * 3 + 1] = y; hp[k * 3 + 2] = z;
        const hN = clamp(y / 75, 0, 1), nn = hash01(x * 0.013 + z * 0.037) * 0.1 + 0.95, a = (1.0 + hN * 0.42) * nn;
        hc[k * 3] = a * (0.94 + hN * 0.04); hc[k * 3 + 1] = a * 1.02; hc[k * 3 + 2] = a * 0.86;
        // R50：陡坡（>~26°）地表渐变为岩石色，避免崖壁仍呈草坡绿
        const sl = Math.hypot((terrSample(x + 4, z) - terrSample(x - 4, z)) / 8, (terrSample(x, z + 4) - terrSample(x, z - 4)) / 8);
        const rk = clamp((sl - 0.48) / 0.26, 0, 1);
        if (rk > 0) {
          const rn = 0.89 + hash01(x * 0.21 + z * 0.37) * 0.20;
          hc[k * 3] = hc[k * 3] * (1 - rk) + 0.46 * rn * rk; hc[k * 3 + 1] = hc[k * 3 + 1] * (1 - rk) + 0.42 * rn * rk; hc[k * 3 + 2] = hc[k * 3 + 2] * (1 - rk) + 0.35 * rn * rk;
        }
        hu[k * 2] = x / 76.9; hu[k * 2 + 1] = z / 76.9;
      }
      const hidx = [];
      for (let j = 0; j < hh - 1; j++) for (let i = 0; i < hw - 1; i++) {
        const a = j * hw + i, b = (j + 1) * hw + i, c = a + 1, d = b + 1;
        hidx.push(a, b, c, b, d, c);
      }
      const hgeo = new THREE.BufferGeometry();
      hgeo.setAttribute('position', new THREE.BufferAttribute(hp, 3));
      hgeo.setAttribute('color', new THREE.BufferAttribute(hc, 3));
      hgeo.setAttribute('uv', new THREE.BufferAttribute(hu, 2));
      hgeo.setIndex(hidx);
      hgeo.computeVertexNormals();
      const hmat = tagMaterial(new THREE.MeshLambertMaterial({ map: tex, vertexColors: true }), MATERIAL_IDS.GROUND);
      const hmesh = new THREE.Mesh(hgeo, hmat);
      hmesh.name = 'ground-terrain-hi';
      hmesh.frustumCulled = false; hmesh.receiveShadow = true;
      getScene().add(hmesh);

      // ---------- R50：陡崖岩面覆盖层（坡度>0.55 的高密地形格生成岩石面，压过公园/林地/地表草色；道路/梯道/医院自建路与前庭走廊内不画）----------
      {
        const segs = [];
        for (const r of DATA.roads || []) {
          if (!r.p || r.p.length < 4) continue;
          const rad = Math.max(2.6, (r.w || 2) / 2 + 3.0);
          for (let i = 0; i + 3 < r.p.length; i += 2) segs.push([r.p[i], r.p[i + 1], r.p[i + 2], r.p[i + 3], rad]);
        }
        for (const line of [HOSPITAL_ROADS.access, HOSPITAL_ROADS.south]) {
          for (let i = 0; i + 3 < line.length; i += 2) segs.push([line[i], line[i + 1], line[i + 2], line[i + 3], 5.2]);
        }
        for (const wp of HOSPITAL_ROADS.walkPaths || []) {
          for (let i = 0; i + 3 < wp.p.length; i += 2) segs.push([wp.p[i][0], wp.p[i][1], wp.p[i + 1][0], wp.p[i + 1][1], 2.6]);
        }
        const nearLine = (x, z) => {
          for (let k = 0; k < segs.length; k++) {
            const s = segs[k], dx = s[2] - s[0], dz = s[3] - s[1], pad = s[4] + 14;
            if (x < Math.min(s[0], s[2]) - pad || x > Math.max(s[0], s[2]) + pad || z < Math.min(s[1], s[3]) - pad || z > Math.max(s[1], s[3]) + pad) continue;
            const L2 = dx * dx + dz * dz;
            if (L2 < 1) continue;
            let t = ((x - s[0]) * dx + (z - s[1]) * dz) / L2; t = t < 0 ? 0 : t > 1 ? 1 : t;
            if (Math.hypot(x - (s[0] + dx * t), z - (s[1] + dz * t)) < s[4]) return true;
          }
          return false;
        };
        const excluded = (x, z) => {
          if (Math.hypot(x - SHIZIKOU.x, z - SHIZIKOU.z) < SHIZIKOU.rOuter + 4.2) return true;
          if (Math.hypot(x - HOSPITAL_ROADS.ring.x, z - HOSPITAL_ROADS.ring.z) < HOSPITAL_ROADS.ring.rOuter + 4.2) return true;
          if (x > -4190 && x < -4086 && z > 402 && z < 496) return true;
          return nearLine(x, z);
        };
        const cpos = [], ccol = [];
        let cells = 0;
        const pushV = (x, z, y, r, g, b) => { cpos.push(x, y, z); ccol.push(r, g, b); };
        const hAt = (x, z) => terrSample(x, z) + 0.14;
        for (let j = 0; j < hh - 1; j++) for (let i = 0; i < hw - 1; i++) {
          const xa = hi.x0 + i * hi.dx, za = hi.z0 + j * hi.dz, xb = xa + hi.dx, zb = za + hi.dz;
          const cx = (xa + xb) / 2, cz = (za + zb) / 2;
          const sx = (terrSample(cx + 4, cz) - terrSample(cx - 4, cz)) / 8;
          const sz = (terrSample(cx, cz + 4) - terrSample(cx, cz - 4)) / 8;
          if (Math.hypot(sx, sz) <= 0.55) continue;
          if (excluded(cx, cz)) continue;
          const hA = hAt(xa, za), hB = hAt(xa, zb), hC = hAt(xb, za), hD = hAt(xb, zb);
          const tone = (x, z) => 0.72 + hash01(x * 0.19 + z * 0.41) * 0.42;
          let tA = tone(xa, za), tB = tone(xa, zb), tC = tone(xb, za), tD = tone(xb, zb);
          // 两三角与高密地形网格同剖分（a-b-c, b-d-c），略抬 0.14 m 压住下层草地/林地；深褐灰岩色（线性空间压暗，避免出现浅灰方砖）
          pushV(xa, za, hA, 0.24 * tA, 0.215 * tA, 0.175 * tA); pushV(xa, zb, hB, 0.24 * tB, 0.215 * tB, 0.175 * tB); pushV(xb, za, hC, 0.24 * tC, 0.215 * tC, 0.175 * tC);
          pushV(xa, zb, hB, 0.24 * tB, 0.215 * tB, 0.175 * tB); pushV(xb, zb, hD, 0.24 * tD, 0.215 * tD, 0.175 * tD); pushV(xb, za, hC, 0.24 * tC, 0.215 * tC, 0.175 * tC);
          cells++;
        }
        if (cells) {
          const cgeo = new THREE.BufferGeometry();
          cgeo.setAttribute('position', new THREE.Float32BufferAttribute(cpos, 3));
          cgeo.setAttribute('color', new THREE.Float32BufferAttribute(ccol, 3));
          cgeo.computeVertexNormals();
          const cmat = tagMaterial(new THREE.MeshLambertMaterial({ vertexColors: true }), MATERIAL_IDS.GROUND);
          const cmesh = new THREE.Mesh(cgeo, cmat);
          cmesh.name = 'cliff-faces';
          cmesh.receiveShadow = true; cmesh.frustumCulled = false;
          getScene().add(cmesh);
        }
      }
    }
  }

  function buildUrbanGround() {
    if (!TERR || !TERR.h || !DATA.buildings) return;
    const CS = 18; // 铺装单元边长（米）
    const cells = new Map(); // key(i,j) -> 1 道路沥青 / 2 建筑混凝土
    const put = (cx, cz, kind) => {
      const i = Math.floor(cx / CS), j = Math.floor(cz / CS), k = i * 100003 + j;
      const old = cells.get(k);
      if (!old || kind > old) cells.set(k, kind);
    };
    const stamp = (x, z, r, kind) => {
      if (r < CS * 0.5) r = CS * 0.5;
      const i0 = Math.floor((x - r) / CS), i1 = Math.floor((x + r) / CS), j0 = Math.floor((z - r) / CS), j1 = Math.floor((z + r) / CS);
      for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
        const cx = (i + 0.5) * CS, cz = (j + 0.5) * CS;
        if (Math.hypot(cx - x, cz - z) <= r + CS * 0.35) put(cx, cz, kind);
      }
    };
    // 1) 道路：沿折线每 6 m 落圆，半径 = 半幅 + 3.5 m（宽路再加 2 m）
    for (const r of DATA.roads) {
      if (r.w < 4) continue;
      if (r.tn) continue;                       // 隧道段不铺地面
      const p = r.p, rad = r.w / 2 + 3.5 + (r.c <= 1 ? 2 : 0);
      for (let i = 0; i + 3 < p.length; i += 2) {
        const x1 = p[i], z1 = p[i + 1], x2 = p[i + 2], z2 = p[i + 3];
        const L = Math.hypot(x2 - x1, z2 - z1), n = Math.max(1, Math.ceil(L / 6));
        for (let k = 0; k <= n; k++) stamp(x1 + ((x2 - x1) * k) / n, z1 + ((z2 - z1) * k) / n, rad, 1);
      }
    }
    // 2) 建筑：轮廓包围盒外扩 5 m 的单元铺混凝土
    for (const b of DATA.buildings) {
      const p = b.p; let a = 1e9, bb = -1e9, c = 1e9, d = -1e9;
      for (let i = 0; i < p.length; i += 2) { a = Math.min(a, p[i]); bb = Math.max(bb, p[i]); c = Math.min(c, p[i + 1]); d = Math.max(d, p[i + 1]); }
      if (bb - a > 180 || d - c > 180) continue;
      const i0 = Math.floor((a - 5) / CS), i1 = Math.floor((bb + 5) / CS), j0 = Math.floor((c - 5) / CS), j1 = Math.floor((d + 5) / CS);
      for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) put((i + 0.5) * CS, (j + 0.5) * CS, 2);
    }
    // 公园 / 水域：命中的单元不铺
    const prep = (polys) => {
      for (const w of polys || []) {
        const p = w.p; let a = 1e9, b = -1e9, c = 1e9, d = -1e9;
        for (let i = 0; i < p.length; i += 2) { a = Math.min(a, p[i]); b = Math.max(b, p[i]); c = Math.min(c, p[i + 1]); d = Math.max(d, p[i + 1]); }
        w._a = a; w._b = b; w._c = c; w._d = d;
      }
    };
    // R47：医院院区/前庭周边（清掉残影楼后露出的空档）补铺混凝土硬地，不再露亮绿草地；施工场地/前庭由自建土面/铺装覆盖
    for (let z = 312; z < 822; z += CS) for (let x = -4300; x < -4040; x += CS) {
      const cx = (Math.floor(x / CS) + 0.5) * CS, cz = (Math.floor(z / CS) + 0.5) * CS;
      if (cx < -4300 || cx > -4040 || cz < 312 || cz > 822) continue;
      if (pointInRing(cx, cz, HOSPITAL_SITE_POLY) || _cdPin(cx, cz, HOSPITAL_ROADS.pad)) continue;
      put(cx, cz, 2);
    }
    prep(DATA.parks); prep(DATA.water || []); // V3.8: 水域多边形是 DATA.water（DATA.waters 是河道中线）
    const insideAny = (polys, x, z) => {
      for (const w of polys || []) {
        if (x < w._a || x > w._b || z < w._c || z > w._d) continue;
        const p = w.p; let ins = false;
        for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) {
          const xi = p[i], zi = p[i + 1], xj = p[j], zj = p[j + 1];
          if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) ins = !ins;
        }
        if (ins) return true;
      }
      return false;
    };
    // ---- V3.8.2 S2：贴地铺装改为与地形三角网严格共形 ----
    // 原实现：18 m 栅格四角各自采样地形并沿栅格对角线切分，但栅格与 55 m 地形格不对齐，
    //         栅格边会横跨地形格 → 铺装与地形互相穿插（用户反馈问题 2「贴图和建模不在一个高度」）。
    // 新实现：把每个地形格 3×3 细分成子格（≈18.4 m），子格顶点取地形三角面上的精确高程；
    //         跨地形格对角线（b–c）的子格再沿该对角线裁成两块，各自落在单个地形三角形内 → 与地形严格平行。
    const SUB = 3, PAVE_Y = 0.04;
    const pos = [], col = [], uv = [], idx = [];
    const RZ = { minX: -4750, maxX: -2700, minZ: 100, maxZ: 4700 }; // 红圈片区（与 tools/landmarks.mjs ZILIUJING_ZONE 一致）
    const rzAreaKm2 = (RZ.maxX - RZ.minX) * (RZ.maxZ - RZ.minZ) / 1e6;
    let redTiles = 0, okTiles = 0;
    const tri = (a, b, c) => {   // 保证法线朝上（+Y）
      const ny = (pos[b * 3 + 2] - pos[a * 3 + 2]) * (pos[c * 3] - pos[a * 3]) - (pos[b * 3] - pos[a * 3]) * (pos[c * 3 + 2] - pos[a * 3 + 2]);
      if (ny >= 0) idx.push(a, b, c); else idx.push(a, c, b);
    };
    const emitPoly = (pts, X0, Z0, g, tone) => {   // pts 为地形格归一化坐标 [u,v]
      const b0 = pos.length / 3;
      for (const [u, v] of pts) {
        const x = X0 + u * g.dx, z = Z0 + v * g.dz;
        pos.push(x, terrSample(x, z) + PAVE_Y, z);
        col.push(tone, tone * 0.985, tone * 0.955);
        uv.push(x / 30, z / 30);
      }
      for (let q = 1; q + 1 < pts.length; q++) tri(b0, b0 + q, b0 + q + 1);
    };
    // Sutherland–Hodgman：保留 sign*(u+v-1) <= 0 的一侧（sign=-1 → 对角线左下；+1 → 右上）
    const clipHalf = (poly, sign) => {
      const out = [];
      for (let i = 0; i < poly.length; i++) {
        const A = poly[i], B = poly[(i + 1) % poly.length];
        const fa = (A[0] + A[1] - 1) * sign, fb = (B[0] + B[1] - 1) * sign;
        if (fa <= 0) out.push(A);
        if ((fa < 0 && fb > 0) || (fa > 0 && fb < 0)) { const t = fa / (fa - fb); out.push([A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t]); }
      }
      return out;
    };
    const subArea = (TERR.dx / SUB) * (TERR.dz / SUB);
    let okArea = 0, redArea = 0, hiTiles = 0;
    const gx0 = TERR.x0, gx1 = TERR.x0 + (TERR.nx - 1) * TERR.dx, gz0 = TERR.z0, gz1 = TERR.z0 + (TERR.nz - 1) * TERR.dz;
    forEachTerrainCell(TERR, gx0, gx1, gz0, gz1, (g, ci, cj) => {
      const isHi = g !== TERR, SUBX = isHi ? 1 : SUB;
      const X0 = g.x0 + ci * g.dx, Z0 = g.z0 + cj * g.dz;
      const subA = (g.dx / SUBX) * (g.dz / SUBX);
      for (let sv = 0; sv < SUBX; sv++) for (let su = 0; su < SUBX; su++) {
        const u0 = su / SUBX, u1 = (su + 1) / SUBX, v0 = sv / SUBX, v1 = (sv + 1) / SUBX;
        const cx = X0 + (u0 + u1) / 2 * g.dx, cz = Z0 + (v0 + v1) / 2 * g.dz;
        const ti = Math.floor(cx / CS), tj = Math.floor(cz / CS), key = ti * 100003 + tj;
        const kind = cells.get(key);
        if (!kind) continue;
        if (insideAny(DATA.water || [], cx, cz) || insideAny(DATA.parks, cx, cz)) continue;
        // R47：陡坡（>42%）不铺城市硬地，露出山体地表，避免山坡/路堑出现整面浅灰铺装（同兴路南坡白墙感）
        {
          const sx = (terrSample(cx + 2, cz) - terrSample(cx - 2, cz)) / 4;
          const sz = (terrSample(cx, cz + 2) - terrSample(cx, cz - 2)) / 4;
          if (Math.hypot(sx, sz) > 0.42) continue;
        }
        if (cx >= RZ.minX && cx <= RZ.maxX && cz >= RZ.minZ && cz <= RZ.maxZ) { redTiles++; redArea += subA; }
        okTiles++; okArea += subA; if (isHi) hiTiles++;
        const n = hash01(ti * CS * 0.031 + tj * CS * 0.017);
        // kind 1 沥青（暗冷灰）/ 2 混凝土院坝（浅暖灰）——整体压暗，避免过曝发白
        const tone = (kind === 2 ? 0.60 : 0.46) * (0.86 + n * 0.24);
        const rect = [[u0, v0], [u1, v0], [u1, v1], [u0, v1]];
        const dmin = u0 + v0, dmax = u1 + v1;   // 与对角线 u+v=1 的关系
        if (dmax <= 1 + 1e-9) emitPoly(rect, X0, Z0, g, tone);
        else if (dmin >= 1 - 1e-9) emitPoly(rect, X0, Z0, g, tone);
        else { emitPoly(clipHalf(rect, -1), X0, Z0, g, tone); emitPoly(clipHalf(rect, 1), X0, Z0, g, tone); }
      }
    });
    if (!pos.length) return;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    const mesh = layerize(new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ map: makeUrbanTexture(), vertexColors: true })), LAYER.pave);
    mesh.name = 'urban-ground';   // V4.0 B2a：拆块目标名
    mesh.frustumCulled = false; mesh.receiveShadow = true;
    getScene().add(mesh);
    window.__zgUrban = { tiles: okTiles, km2: +(okArea / 1e6).toFixed(2), cs: +(TERR.dx / SUB).toFixed(2), sub: SUB, conformal: true, hiTiles, hiGrid: TERR.hi ? { nx: TERR.hi.nx, nz: TERR.hi.nz, dx: +TERR.hi.dx.toFixed(2), dz: +TERR.hi.dz.toFixed(2) } : null, redZoneTiles: redTiles, redZoneKm2: +(redArea / 1e6).toFixed(2), redZoneAreaKm2: +rzAreaKm2.toFixed(2), zoneShare: +(redArea / 1e6 / rzAreaKm2 * 100).toFixed(1) };
  }

  // R47：医院—十字口三条主干道改由 buildHospitalRoadworks 统一出「车行道+路缘+抬高人行道」，通用走向不再重复铺
  const isHRoad = (r) => !!r && (r.n === '自由路' || r.n === '同兴路' || r.n === '五星街');
  function buildRoads() {
    const ROAD_COL = [
      [64, 70, 78],   // major
      [70, 76, 84],   // secondary
      [78, 84, 92],   // local
      [156, 162, 170], // path / pedestrian
    ];
    const groups = [[], [], [], []];
    const walks = [];
    for (const r of DATA.roads) {
      // 可通行桥梁由 buildBridges 单独绘制（桥面、护墙、桥墩），这里跳过
      if (r.b && r.c <= 2 && r.w >= 6) continue;
      // R39 P2-R38-1：彩灯公园内 OSM 车行道/步道不再走灰色车行道 + 人行道，改由 caideng-park.js 同线生成红褐园路
      if (cdParkRoad(r)) continue;
      // R41 P3-R40-3：穿彩灯公园湖面的 OSM 人行道（b:1 的 x=-3688 段等）在湖内的部分裁掉，消除湖面浅色条带
      const roadPieces = cdClipRoadOutsideLake(r.p);
      // 隧道段只保留路面（隧道罩自带宽高截面，不再另铺人行道）
      const inTun = r.tn && r.c <= 2 && r.w >= 6;
      // R47：医院—十字口三条主干道不做 C5 纵断面平滑（±0.35 m 会把 14 m 宽新路压到地形/铺装下方，实测 z330–410 路面被埋），
      // 改按地形精确共形 + 0.105 m（与自建接入段/环岛同高），避免被 urban-ground(+0.04) 盖住。
      const hRoad = isHRoad(r);
      for (const rp of roadPieces) groups[r.c].push({ p: rp, w: r.w, col: ROAD_COL[r.c], y: hRoad ? 0.105 : 0.09 - r.c * 0.006, profile: !hRoad && r.c <= 2 && r.w >= 6 && !r.b && !r.tn });
      if (inTun) continue;
      if (r.c <= 1 && r.w >= 6) {
        if (isHRoad(r)) continue;   // R47：由医院—十字口自建人行道（抬高 + 铺装贴图）
        for (const rp of roadPieces) walks.push({ p: rp, w: r.w + (r.c === 0 ? 3.4 : 2.6), col: [206, 202, 190], y: 0.052 });
      }
      else if (r.c === 2 && r.w >= 4.5) for (const rp of roadPieces) walks.push({ p: rp, w: r.w + 1.8, col: [192, 188, 176], y: 0.052 });
    }
    for (let c = 0; c < 4; c++) {
      if (!groups[c].length) continue;
      const g = buildRibbonGeometry(groups[c], 0.09, true, true);
      const m = layerize(new THREE.Mesh(g, makeRoadMaterial(c)), LAYER.road);
      m.name = 'road-' + c;   // V4.0 B2a：拆块目标名
      m.frustumCulled = false; m.receiveShadow = true; getScene().add(m);
    }
    if (walks.length) {
      // C9：人行道铺装贴图（沿街板缝/拼花），UV 沿程平铺、横向 0..1
      const g = buildRibbonGeometry(walks, 0.052, true, true);
      const walkTex = makeRoadTexture(3);
      const m = layerize(new THREE.Mesh(g, new THREE.MeshLambertMaterial({ vertexColors: true, map: walkTex })), LAYER.walk);
      m.name = 'walk';   // V4.0 B2a：拆块目标名
      m.frustumCulled = false; m.receiveShadow = true; getScene().add(m);
    }
    // C9：模范街区路缘石（沿车行道两侧连续石条，贴地 + 外露面；单 mesh 合并）
    {
      const cpos = [], cnor = [], ccol = [], cidx = [];
      const addQ = (a, b, c, d, nx, ny, nz, r, g, b0) => {
        const tri = (p0, p1, p2) => {
          const ux = p1[0] - p0[0], uy = p1[1] - p0[1], uz = p1[2] - p0[2];
          const vx = p2[0] - p0[0], vy = p2[1] - p0[1], vz = p2[2] - p0[2];
          const cx = uy * vz - uz * vy, cy = uz * vx - ux * vz, cz = ux * vy - uy * vx;
          const ps = cx * nx + cy * ny + cz * nz >= 0 ? [p0, p1, p2] : [p0, p2, p1];
          const i0 = cpos.length / 3;
          for (const q of ps) { cpos.push(q[0], q[1], q[2]); cnor.push(nx, ny, nz); ccol.push(r, g, b0); }
          cidx.push(i0, i0 + 1, i0 + 2);
        };
        tri(a, b, c); tri(a, c, d);
      };
      const dcx = MODEL_DISTRICT.cx, dcz = MODEL_DISTRICT.cz, dr2 = MODEL_DISTRICT.r * MODEL_DISTRICT.r;
      let curbSegs = 0;
      for (const r of DATA.roads) {
        if (r.b || r.tn || r.c > 2 || r.w < 5.5 || cdParkRoad(r)) continue;
        if (isHRoad(r)) continue;   // R47：医院—十字口三条主干道路缘由 buildHospitalRoadworks 生成
        const p = r.p, n = p.length >> 1;
        for (let i = 0; i < n - 1; i++) {
          const x1 = p[i * 2], z1 = p[i * 2 + 1], x2 = p[i * 2 + 2], z2 = p[i * 2 + 3];
          const mx = (x1 + x2) * 0.5, mz = (z1 + z2) * 0.5;
          const ddx = mx - dcx, ddz = mz - dcz;
          if (ddx * ddx + ddz * ddz > dr2) continue;
          const dx = x2 - x1, dz = z2 - z1, L = Math.hypot(dx, dz);
          if (L < 0.6) continue;
          const ux = dx / L, uz = dz / L, nx = -uz, nz = ux;
          const hw = r.w * 0.5 + 0.03;
          for (const sd of [-1, 1]) {
            const o0 = sd * hw, o1 = sd * (hw + 0.24);
            const ax1 = x1 + nx * o0, az1 = z1 + nz * o0, ax2 = x2 + nx * o0, az2 = z2 + nz * o0;
            const bx1 = x1 + nx * o1, bz1 = z1 + nz * o1, bx2 = x2 + nx * o1, bz2 = z2 + nz * o1;
            const tA1 = terrSample(ax1, az1) + 0.152, tA2 = terrSample(ax2, az2) + 0.152;
            const tB1 = terrSample(bx1, bz1) + 0.152, tB2 = terrSample(bx2, bz2) + 0.152;
            addQ([ax1, tA1, az1], [ax2, tA2, az2], [bx2, tB2, bz2], [bx1, tB1, bz1], 0, 1, 0, 0.80, 0.795, 0.77);
            const gB1 = terrSample(bx1, bz1) - 0.14, gB2 = terrSample(bx2, bz2) - 0.14;
            addQ([bx1, tB1, bz1], [bx2, tB2, bz2], [bx2, gB2, bz2], [bx1, gB1, bz1], nx * sd, 0, nz * sd, 0.66, 0.655, 0.63);
          }
          curbSegs++;
        }
      }
      let curbTris = 0;
      if (cidx.length) {
        const cg = new THREE.BufferGeometry();
        cg.setAttribute('position', new THREE.Float32BufferAttribute(cpos, 3));
        cg.setAttribute('normal', new THREE.Float32BufferAttribute(cnor, 3));
        cg.setAttribute('color', new THREE.Float32BufferAttribute(ccol, 3));
        cg.setIndex(cidx);
        const cm = new THREE.Mesh(cg, new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }));
        cm.name = 'road-curbs'; cm.frustumCulled = false; cm.receiveShadow = true; getScene().add(cm);
        curbTris = cidx.length / 3;
      }
      window.__zgC9Road = { curbs: { segs: curbSegs, tris: curbTris }, walks: { items: walks.length, textured: true } };
    }
    // rails
    if (DATA.rails.length) {
      const rails = DATA.rails.map((r) => ({ p: r.p, w: 3.2, col: [46, 50, 56], y: 0.1 }));
      const g = buildRibbonGeometry(rails, 0.1, false, true);
      const m = layerize(new THREE.Mesh(g, new THREE.MeshLambertMaterial({ vertexColors: true })), LAYER.rail); m.name = 'rail'; m.frustumCulled = false; getScene().add(m);
    }
  }

  // =====================================================================
  //  R47：医院—十字口道路实景化（用户实拍诉求）
  //   · 十字口环岛（自由路/同兴路/五星街，卫星 (-3985,282)）：环岛沥青环 + 绿岛+绿篱 + 3 条接入段 + 路缘/抬高人行道；
  //   · 自贡市第一人民医院入口环岛（卫星 (-4118,421)）+ 自由路西侧接入段 + 经入口牌坊的南向引道 + 院区前庭混凝土铺装；
  //   · 自由路/同兴路/五星街 三条主干道：连续路缘石 + 抬高人行道铺装（此前通用 walks 贴地过低、无路缘，被当“贴图”）。
  //  全部贴地采样（terrSample），路面 0.105 m / 人行道 0.19 m / 路缘顶 0.23 m，避免与通用 ribbon 重叠。
  // =====================================================================
  function buildHospitalRoadworks() {
    const flat = (pts) => { const a = []; for (const q of pts) a.push(q[0], q[1]); return a; };
    const mkGeo = (pos, nor, uv, col, idx) => {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
      if (uv.length) g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      if (col.length) g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
      g.setIndex(idx);
      return g;
    };

    // ---------- 1) 沥青接入段（车行道级配由 makeRoadMaterial 解析标线）----------
    const ribGrp = { 1: [], 2: [] };
    ribGrp[1].push({ p: flat(SHIZIKOU.connectors.tongxing), w: 11, col: [70, 76, 84] });
    ribGrp[1].push({ p: flat(SHIZIKOU.connectors.wuxing), w: 11, col: [70, 76, 84] });
    ribGrp[1].push({ p: flat(SHIZIKOU.connectors.ziyou), w: 14, col: [70, 76, 84] });
    ribGrp[2].push({ p: flat(HOSPITAL_ROADS.access), w: 7.4, col: [78, 84, 92] });
    ribGrp[2].push({ p: flat(HOSPITAL_ROADS.south), w: 7.2, col: [78, 84, 92] });
    for (const cls of [1, 2]) {
      const g = buildRibbonGeometry(ribGrp[cls], 0.105, true, true);
      const m = layerize(new THREE.Mesh(g, makeRoadMaterial(cls)), LAYER.road);
      m.name = 'hospital-road-' + cls; m.frustumCulled = false; m.receiveShadow = true; getScene().add(m);
    }

    // ---------- 2) 路缘石（多段线 + 环岛岛缘；合并单 mesh）----------
    const cpos = [], cnor = [], ccol = [], cidx = [];
    const addQ = (a, b, c, d, nx, ny, nz, r, g, b0) => {
      const tri = (p0, p1, p2) => {
        const ux = p1[0] - p0[0], uy = p1[1] - p0[1], uz = p1[2] - p0[2];
        const vx = p2[0] - p0[0], vy = p2[1] - p0[1], vz = p2[2] - p0[2];
        const cx = uy * vz - uz * vy, cy = uz * vx - ux * vz, cz = ux * vy - uy * vx;
        const ps = cx * nx + cy * ny + cz * nz >= 0 ? [p0, p1, p2] : [p0, p2, p1];
        const i0 = cpos.length / 3;
        for (const q of ps) { cpos.push(q[0], q[1], q[2]); cnor.push(nx, ny, nz); ccol.push(r, g, b0); }
        cidx.push(i0, i0 + 1, i0 + 2);
      };
      tri(a, b, c); tri(a, c, d);
    };
    const addBox = (x, ty, z, w, h, d, r, g, b0) => {
      const x0 = x - w / 2, x1 = x + w / 2, y0 = ty, y1 = ty + h, z0 = z - d / 2, z1 = z + d / 2;
      addQ([x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1], 0, 1, 0, r, g, b0);
      addQ([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], 0, -1, 0, r * 0.6, g * 0.6, b0 * 0.6);
      addQ([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], 0, 0, 1, r, g, b0);
      addQ([x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0], 0, 0, -1, r, g, b0);
      addQ([x1, y0, z0], [x1, y0, z1], [x1, y1, z1], [x1, y1, z0], 1, 0, 0, r, g, b0);
      addQ([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], -1, 0, 0, r, g, b0);
    };
    let curbCount = 0;
    const curbPoly = (pts, hw) => {
      for (let i = 0; i < pts.length - 1; i++) {
        const [x1, z1] = pts[i], [x2, z2] = pts[i + 1];
        const dx = x2 - x1, dz = z2 - z1, L = Math.hypot(dx, dz); if (L < 0.5) continue;
        const ux = dx / L, uz = dz / L, nx = -uz, nz = ux;
        for (const sd of [-1, 1]) {
          const o0 = sd * (hw + 0.02), o1 = sd * (hw + 0.28);
          const ax1 = x1 + nx * o0, az1 = z1 + nz * o0, ax2 = x2 + nx * o0, az2 = z2 + nz * o0;
          const bx1 = x1 + nx * o1, bz1 = z1 + nz * o1, bx2 = x2 + nx * o1, bz2 = z2 + nz * o1;
          const tA1 = terrSample(ax1, az1) + 0.23, tA2 = terrSample(ax2, az2) + 0.23;
          const tB1 = terrSample(bx1, bz1) + 0.23, tB2 = terrSample(bx2, bz2) + 0.23;
          addQ([ax1, tA1, az1], [ax2, tA2, az2], [bx2, tB2, bz2], [bx1, tB1, bz1], 0, 1, 0, 0.82, 0.80, 0.76);
          const gB1 = terrSample(bx1, bz1) - 0.02, gB2 = terrSample(bx2, bz2) - 0.02;
          addQ([bx1, tB1, bz1], [bx2, tB2, bz2], [bx2, gB2, bz2], [bx1, gB1, bz1], nx * sd, 0, nz * sd, 0.68, 0.66, 0.62);
          curbCount++;
        }
      }
    };
    const curbRing = (cx, cz, r, segs) => {
      const cw = 0.28;
      const P = (a, rr, yo) => { const x = cx + Math.cos(a) * rr, z = cz + Math.sin(a) * rr; return [x, terrSample(x, z) + yo, z]; };
      for (let i = 0; i < segs; i++) {
        const a0 = i / segs * Math.PI * 2, a1 = (i + 1) / segs * Math.PI * 2, am = (a0 + a1) / 2;
        addQ(P(a0, r - cw, 0.23), P(a1, r - cw, 0.23), P(a1, r, 0.23), P(a0, r, 0.23), 0, 1, 0, 0.84, 0.82, 0.77);
        addQ(P(a0, r, 0.23), P(a1, r, 0.23), P(a1, r, -0.02), P(a0, r, -0.02), Math.cos(am), 0, Math.sin(am), 0.68, 0.66, 0.62);
        curbCount++;
      }
    };

    // ---------- 3) 人行道：贴地共形多边形（+0.19 m；按地形格+对角线精确裁剪，过 check-ground 共形门禁） ----------
    // 临坎侧（落差 >0.9 m）不做悬挑铺装，改路缘外护栏；外沿以自然坡地衔接。
    const walkPolys = [];
    let walkQuads = 0, railingSegs = 0;
    const addSidewalks = (pts, w, walkW = 2.3) => {
      const inOff = w / 2 + 0.28, outOff = inOff + walkW;
      for (let i = 0; i < pts.length - 1; i++) {
        const [x1, z1] = pts[i], [x2, z2] = pts[i + 1];
        const dx = x2 - x1, dz = z2 - z1, L = Math.hypot(dx, dz); if (L < 0.5) continue;
        const nx = -dz / L, nz = dx / L;
        const y1 = terrSample(x1, z1) + 0.19, y2 = terrSample(x2, z2) + 0.19;
        for (const sd of [-1, 1]) {
          const ax1 = x1 + nx * sd * inOff, az1 = z1 + nz * sd * inOff, ax2 = x2 + nx * sd * inOff, az2 = z2 + nz * sd * inOff;
          const bx1 = x1 + nx * sd * outOff, bz1 = z1 + nz * sd * outOff, bx2 = x2 + nx * sd * outOff, bz2 = z2 + nz * sd * outOff;
          const gA = terrSample(bx1, bz1), gB = terrSample(bx2, bz2);
          if (Math.min(y1 - gA, y2 - gB) > 0.9) {
            const rx1 = x1 + nx * sd * (inOff + 0.06), rz1 = z1 + nz * sd * (inOff + 0.06);
            const rx2 = x2 + nx * sd * (inOff + 0.06), rz2 = z2 + nz * sd * (inOff + 0.06);
            addQ([rx1, y1 + 0.56, rz1], [rx2, y2 + 0.56, rz2], [rx2, y2 + 0.20, rz2], [rx1, y1 + 0.20, rz1], nx * sd, 0, nz * sd, 0.76, 0.78, 0.80);
            railingSegs++;
            continue;
          }
          // 微收 4 cm 避免相邻段共边 z-fight；三角化后由 buildConformalPolygons 精确贴地
          walkPolys.push({ p: [ax1, az1, bx1, bz1, bx2, bz2, ax2, az2], tone: [214, 210, 198] });
          walkQuads++;
        }
      }
      curbPoly(pts, w / 2);
    };
    for (const r of DATA.roads) {
      if (r.n !== '自由路' && r.n !== '同兴路' && r.n !== '五星街') continue;
      const pts = []; for (let i = 0; i + 1 < r.p.length; i += 2) pts.push([r.p[i], r.p[i + 1]]);
      addSidewalks(pts, r.w);
    }
    addSidewalks(SHIZIKOU.connectors.tongxing, 11);
    addSidewalks(SHIZIKOU.connectors.wuxing, 11);
    addSidewalks(SHIZIKOU.connectors.ziyou, 14);
    addSidewalks(HOSPITAL_ROADS.access, 7.4, 2.0);
    addSidewalks(HOSPITAL_ROADS.south, 7.2, 2.0);
    if (walkPolys.length) {
      const m = buildConformalPolygons(walkPolys, 0.19, (poly) => poly.tone || [214, 210, 198], new THREE.MeshLambertMaterial({ vertexColors: true, map: makeRoadTexture(3) }));
      if (m) {
        m.name = 'hospital-walks'; m.frustumCulled = false; m.receiveShadow = true; layerize(m, LAYER.walk); getScene().add(m);
      }
    }

    // ---------- 4) 环岛：沥青环 + 岛缘路缘 + 绿岛/绿篱 ----------
    const islands = [
      { cx: SHIZIKOU.x, cz: SHIZIKOU.z, rIsland: SHIZIKOU.rIsland, rOuter: SHIZIKOU.rOuter, cls: 1, segs: 44, hedge: true },
      { cx: HOSPITAL_ROADS.ring.x, cz: HOSPITAL_ROADS.ring.z, rIsland: HOSPITAL_ROADS.ring.rIsland, rOuter: HOSPITAL_ROADS.ring.rOuter, cls: 2, segs: 36, hedge: false },
    ];
    const gPos = [], gNor = [], gCol = [], gUv = [], gIdx = [];
    const addGTri = (p0, p1, p2, nx, ny, nz, c0, c1, c2, u0, u1, u2) => {
      const yN = (p1[2] - p0[2]) * (p2[0] - p0[0]) - (p1[0] - p0[0]) * (p2[2] - p0[2]);
      const ps = yN >= 0 ? [p0, p1, p2] : [p0, p2, p1];
      const cs = yN >= 0 ? [c0, c1, c2] : [c0, c2, c1];
      const us = yN >= 0 ? [u0, u1, u2] : [u0, u2, u1];
      const b0 = gPos.length / 3;
      for (let k = 0; k < 3; k++) { gPos.push(ps[k][0], ps[k][1], ps[k][2]); gNor.push(nx, ny, nz); gCol.push(cs[k][0], cs[k][1], cs[k][2]); gUv.push(us[k][0], us[k][1]); }
      gIdx.push(b0, b0 + 1, b0 + 2);
    };
    for (const isl of islands) {
      // 沥青环
      const rInA = isl.rIsland + 0.28, rOutA = isl.rOuter, rMid = (rInA + rOutA) / 2;
      const aPos = [], aNor = [], aUv = [], aCol = [], aIdx = [];
      const cc = isl.cls === 1 ? [70 / 255, 76 / 255, 84 / 255] : [78 / 255, 84 / 255, 92 / 255];
      const rp = (a, r, isOut) => { const x = isl.cx + Math.cos(a) * r, z = isl.cz + Math.sin(a) * r; return [x, terrSample(x, z) + 0.108, z, (a * rMid) / 8, isOut ? 1 : 0]; };
      for (let i = 0; i < isl.segs; i++) {
        const a0 = i / isl.segs * Math.PI * 2, a1 = (i + 1) / isl.segs * Math.PI * 2;
        const P = [rp(a0, rInA, false), rp(a0, rOutA, true), rp(a1, rOutA, true), rp(a1, rInA, false)];
        const b0 = aPos.length / 3;
        for (const q of P) { aPos.push(q[0], q[1], q[2]); aNor.push(0, 1, 0); aUv.push(q[3], q[4]); aCol.push(cc[0], cc[1], cc[2]); }
        for (const tri of [[0, 1, 2], [0, 2, 3]]) {
          const [i0, i1, i2] = tri, q0 = aPos.slice(b0 * 3 + i0 * 3, b0 * 3 + i0 * 3 + 3), q1 = aPos.slice(b0 * 3 + i1 * 3, b0 * 3 + i1 * 3 + 3), q2 = aPos.slice(b0 * 3 + i2 * 3, b0 * 3 + i2 * 3 + 3);
          const yN = (q1[2] - q0[2]) * (q2[0] - q0[0]) - (q1[0] - q0[0]) * (q2[2] - q0[2]);
          if (yN >= 0) aIdx.push(b0 + i0, b0 + i1, b0 + i2); else aIdx.push(b0 + i0, b0 + i2, b0 + i1);
        }
      }
      curbRing(isl.cx, isl.cz, isl.rIsland + 0.28, isl.segs);
      const gm = layerize(new THREE.Mesh(mkGeo(aPos, aNor, aUv, aCol, aIdx), makeRoadMaterial(isl.cls)), LAYER.road);
      gm.name = 'roundabout-asphalt'; gm.frustumCulled = false; gm.receiveShadow = true; getScene().add(gm);
      // 绿岛（中心草地）+ 绿篱环（十字口）
      const rG = isl.rIsland;
      const gp = (a, r, yo) => { const x = isl.cx + Math.cos(a) * r, z = isl.cz + Math.sin(a) * r; return [x, terrSample(x, z) + yo, z]; };
      const gc = () => { const v = 0.72 + hash01(isl.cx + gPos.length * 0.013) * 0.28; return [0.20 * v, 0.38 * v, 0.20 * v]; };
      for (let i = 0; i < isl.segs; i++) {
        const a0 = i / isl.segs * Math.PI * 2, a1 = (i + 1) / isl.segs * Math.PI * 2;
        const p0 = gp(a0, 0.02, 0.27), p1 = gp(a0, rG - 0.02, 0.25), p2 = gp(a1, rG - 0.02, 0.25), p3 = gp(a1, 0.02, 0.27);
        const c0 = gc(), c1 = gc();
        addGTri(p0, p1, p2, 0, 1, 0, c0, c1, c1, [p0[0] / 8, p0[2] / 8], [p1[0] / 8, p1[2] / 8], [p2[0] / 8, p2[2] / 8]);
        addGTri(p0, p2, p3, 0, 1, 0, c0, c1, c0, [p0[0] / 8, p0[2] / 8], [p2[0] / 8, p2[2] / 8], [p3[0] / 8, p3[2] / 8]);
      }
      if (isl.hedge) {
        const rh = Math.max(1.8, rG * 0.45), hw = 0.85, zTop = 0.85;
        for (let i = 0; i < isl.segs; i++) {
          const a0 = i / isl.segs * Math.PI * 2, a1 = (i + 1) / isl.segs * Math.PI * 2, am = (a0 + a1) / 2;
          const hc = [0.15, 0.33, 0.17];
          const T0 = gp(a0, rh, zTop), T1 = gp(a1, rh, zTop), T2 = gp(a1, rh + hw, zTop), T3 = gp(a0, rh + hw, zTop);
          addGTri(T0, T1, T2, 0, 1, 0, hc, hc, hc, [0, 0], [1, 0], [1, 1]);
          addGTri(T0, T2, T3, 0, 1, 0, hc, hc, hc, [0, 0], [1, 1], [0, 1]);
          const B0 = gp(a0, rh + hw, 0.24), B1 = gp(a1, rh + hw, 0.24);
          addGTri(T3, T2, B1, Math.cos(am), 0, Math.sin(am), hc, hc, [0.12, 0.27, 0.14], [0, 0], [1, 0], [1, 1]);
          addGTri(T3, B1, B0, Math.cos(am), 0, Math.sin(am), hc, [0.12, 0.27, 0.14], [0.12, 0.27, 0.14], [0, 0], [1, 1], [0, 1]);
        }
      }
    }
    if (gIdx.length) {
      const gm = new THREE.Mesh(mkGeo(gPos, gNor, gUv, gCol, gIdx), new THREE.MeshLambertMaterial({ vertexColors: true, map: makeGreenTexture(), side: THREE.DoubleSide }));
      gm.name = 'roundabout-green'; gm.frustumCulled = false; gm.receiveShadow = true; getScene().add(gm);
    }

    // ---------- 6) 院区前庭混凝土铺装（贴地共形多边形）----------
    const padMesh = buildConformalPolygons([{ p: flat(HOSPITAL_ROADS.pad) }], 0.065, () => [212, 205, 191], new THREE.MeshLambertMaterial({ vertexColors: true, map: makeUrbanTexture() }));
    if (padMesh) {
      padMesh.name = 'hospital-forecourt'; padMesh.frustumCulled = false; padMesh.receiveShadow = true;
      layerize(padMesh, LAYER.pave); getScene().add(padMesh);
    }

    // ---------- 7) 斑马线 / 停车位线 / 前庭阻车桩（近景细节）----------
    const mkPos = [], mkCol = [], mkIdx = [];
    const emitTopQuad = (C, yo, col) => {
      const base = mkPos.length / 3;
      for (const [x, z] of C) { mkPos.push(x, terrSample(x, z) + yo, z); mkCol.push(col[0], col[1], col[2]); }
      // 朝上绕序（0-2-1 / 0-3-2）
      mkIdx.push(base, base + 2, base + 1, base, base + 3, base + 2);
    };
    let crosswalks = 0;
    const crosswalk = (cx, cz, ux, uz, width) => {
      const L = Math.hypot(ux, uz) || 1; ux /= L; uz /= L;
      const nx = -uz, nz = ux;
      const n = Math.max(5, Math.round(width / 0.95)), step = width / n;
      for (let k = 0; k < n; k++) {
        const o = -width / 2 + (k + 0.5) * step;
        const C = [[-1.3, -0.21], [1.3, -0.21], [1.3, 0.21], [-1.3, 0.21]].map(([lu, ln]) => [cx + ux * lu + nx * (o + ln), cz + uz * lu + nz * (o + ln)]);
        emitTopQuad(C, 0.118, [0.87, 0.87, 0.83]);
      }
      crosswalks++;
    };
    crosswalk(-4011, 267, -0.91, -0.42, 11);     // 同兴路进环岛
    crosswalk(-3948, 289, 0.92, -0.38, 11);      // 五星街出环岛
    crosswalk(-3989, 317, -0.28, 0.96, 14);      // 自由路南口
    crosswalk(-4016, 446, -0.97, 0.10, 7.2);     // 医院入口路（自由路侧）
    crosswalk(-4127, 452, -0.28, 0.96, 7.0);     // 医院入口牌坊前
    // 院区前庭停车位标线（18 个车位，沿 z=470..488 一排）
    let stalls = 0;
    for (let i = 0; i < 18; i++) {
      const x = -4180 + i * 5.0, z0 = 468, z1 = 489;
      emitTopQuad([[x - 0.07, z0], [x + 0.07, z0], [x + 0.07, z1], [x - 0.07, z1]], 0.074, [0.86, 0.86, 0.82]);
      stalls++;
    }
    if (mkIdx.length) {
      const mg = new THREE.BufferGeometry();
      mg.setAttribute('position', new THREE.Float32BufferAttribute(mkPos, 3));
      mg.setAttribute('color', new THREE.Float32BufferAttribute(mkCol, 3));
      mg.setIndex(mkIdx); mg.computeVertexNormals();
      const mm = layerize(new THREE.Mesh(mg, new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide })), LAYER.road);
      mm.name = 'hospital-road-markings'; mm.frustumCulled = false; mm.receiveShadow = true; getScene().add(mm);
    }
    // 前庭/牌坊两侧石材阻车桩（0.4 m 方柱 + 顶面，并入路缘 mesh）
    for (const [bx, bz] of [[-4133, 463], [-4144, 469], [-4179, 446], [-4179, 486], [-4108, 443], [-4112, 419]]) {
      const ty = terrSample(bx, bz) + 0.1, h = 0.85, w = 0.2;
      addQ([bx - w, ty + h, bz - w], [bx + w, ty + h, bz - w], [bx + w, ty + h, bz + w], [bx - w, ty + h, bz + w], 0, 1, 0, 0.86, 0.84, 0.79);
      addQ([bx - w, ty, bz - w], [bx + w, ty, bz - w], [bx + w, ty + h, bz - w], [bx - w, ty + h, bz - w], 0, 0, -1, 0.80, 0.78, 0.73);
      addQ([bx - w, ty, bz + w], [bx + w, ty, bz + w], [bx + w, ty + h, bz + w], [bx - w, ty + h, bz + w], 0, 0, 1, 0.66, 0.64, 0.60);
      addQ([bx - w, ty, bz - w], [bx - w, ty, bz + w], [bx - w, ty + h, bz + w], [bx - w, ty + h, bz - w], -1, 0, 0, 0.72, 0.70, 0.66);
      addQ([bx + w, ty, bz - w], [bx + w, ty, bz + w], [bx + w, ty + h, bz + w], [bx + w, ty + h, bz - w], 1, 0, 0, 0.72, 0.70, 0.66);
    }

    // ---------- R48：接入路/前庭路灯 + 前庭花池（并入路缘/街具合并 mesh）----------
    let lamps = 0, planters = 0;
    {
      const lamp = (x, z, armDx, armDz) => {
        const ty = terrSample(x, z);
        addBox(x, ty, z, 0.34, 0.55, 0.34, 0.30, 0.31, 0.33);
        addBox(x, ty + 0.5, z, 0.15, 5.9, 0.15, 0.23, 0.25, 0.27);
        const ax = Math.abs(armDx) >= Math.abs(armDz) ? 0 : 1;
        const ad = ax ? armDz : armDx;
        const tipX = x + armDx * 1.25, tipZ = z + armDz * 1.25;
        if (ax) addBox(x, ty + 6.2, z + ad * 0.65, 0.12, 0.12, 1.45, 0.25, 0.27, 0.29);
        else addBox(x + ad * 0.65, ty + 6.2, z, 1.45, 0.12, 0.12, 0.25, 0.27, 0.29);
        addBox(tipX, ty + 6.02, tipZ, 0.62, 0.15, 0.32, 0.95, 0.90, 0.74);
        lamps++;
      };
      lamp(-4018, 438.5, 0, 1); lamp(-4044, 439.5, 0, 1); lamp(-4068, 435.0, 0, 1); lamp(-4090, 425.5, 0, 1);
      lamp(-4040, 456.2, 0, -1); lamp(-4088, 446.5, 0, -1);
      lamp(-4185, 416, 1, 0); lamp(-4185, 452, 1, 0);
      // 前庭花池（条石池壁 + 绿篱顶）
      for (const [px, pz, pw, pd] of [[-4164, 410, 4.2, 1.15], [-4100, 410, 4.2, 1.15]]) {
        const ty = terrSample(px, pz);
        addBox(px, ty + 0.06, pz, pw, 0.52, pd, 0.70, 0.67, 0.60);
        addBox(px, ty + 0.58, pz, pw - 0.3, 0.36, pd - 0.25, 0.20, 0.38, 0.22);
        planters++;
      }
    }

    // ---------- 5) 路缘石合并 mesh（含护栏、阻车桩；须在最后统一生成）----------
    let curbTris = 0;
    if (cidx.length) {
      const cg = mkGeo(cpos, cnor, [], ccol, cidx);
      const cm = new THREE.Mesh(cg, new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }));
      cm.name = 'hospital-road-curbs'; cm.frustumCulled = false; cm.receiveShadow = true; getScene().add(cm);
      curbTris = cidx.length / 3;
    }

    window.__zgHospitalRoads = {
      shizikou: { cx: SHIZIKOU.x, cz: SHIZIKOU.z, rOuter: SHIZIKOU.rOuter, rIsland: SHIZIKOU.rIsland, connectors: Object.keys(SHIZIKOU.connectors).length },
      hospitalRing: { cx: HOSPITAL_ROADS.ring.x, cz: HOSPITAL_ROADS.ring.z, rOuter: HOSPITAL_ROADS.ring.rOuter, rIsland: HOSPITAL_ROADS.ring.rIsland },
      walks: walkQuads, railings: railingSegs, crosswalks, stalls, curbs: { segs: curbCount, tris: curbTris }, forecourt: padMesh ? padMesh.geometry.index.count / 3 : 0, lamps, planters,
    };
  }

  // =====================================================================
  //  C5：地面/道路/地形共形补强 —— 模范街区山坡道路的条石堡坎（切坡/填方挡墙）与临坡梯坎（台阶），
  //  全部按 terrainHi 实时采样生成、合并为单 mesh；纵断面约束传播见 terrain/surface.js buildProfileDelta。
  // =====================================================================
  function buildC5Structures() {
    const pos = [], nor = [], col = [], idx = [];
    const emitQuad = (a, b, c, d, nx, ny, nz, r, g, b0) => {
      const tri = (p0, p1, p2) => {
        const ux = p1[0] - p0[0], uy = p1[1] - p0[1], uz = p1[2] - p0[2];
        const vx = p2[0] - p0[0], vy = p2[1] - p0[1], vz = p2[2] - p0[2];
        const cx = uy * vz - uz * vy, cy = uz * vx - ux * vz, cz = ux * vy - uy * vx;
        const ps = cx * nx + cy * ny + cz * nz >= 0 ? [p0, p1, p2] : [p0, p2, p1];
        const i0 = pos.length / 3;
        for (const q of ps) { pos.push(q[0], q[1], q[2]); nor.push(nx, ny, nz); col.push(r, g, b0); }
        idx.push(i0, i0 + 1, i0 + 2);
      };
      tri(a, b, c); tri(a, c, d);
    };
    const dcx = MODEL_DISTRICT.cx, dcz = MODEL_DISTRICT.cz, dr2 = MODEL_DISTRICT.r * MODEL_DISTRICT.r;
    let walls = 0, flights = 0, treads = 0, maxBank = 0, maxLenSlope = 0, sideFlights = 0, sideTreads = 0;
    let sampleWall = null, sampleSteps = null;
    const stoneA = [0.43, 0.40, 0.35], stoneB = [0.53, 0.50, 0.44], stoneCap = [0.62, 0.59, 0.52];
    for (const r of DATA.roads) {
      if (r.b || r.tn || r.c > 2 || r.w < 5.5 || cdParkRoad(r)) continue;
      if (isHRoad(r)) continue;   // R47：医院—十字口三条主干道堡坎/梯坎让位自建人行道
      const p = r.p, n = p.length >> 1;
      const walkOut = r.w * 0.5 + (r.c === 0 ? 1.7 : r.c === 1 ? 1.3 : 0.9);
      const offIn = r.w * 0.5 + 0.24;
      let acc = 0, lastFlight = -1e9, lastSideStep = -1e9;
      for (let i = 0; i < n - 1; i++) {
        const x1 = p[i * 2], z1 = p[i * 2 + 1], x2 = p[i * 2 + 2], z2 = p[i * 2 + 3];
        const dx = x2 - x1, dz = z2 - z1, L = Math.hypot(dx, dz);
        if (L < 0.8) { continue; }
        const mx = (x1 + x2) * 0.5, mz = (z1 + z2) * 0.5;
        const ddx = mx - dcx, ddz = mz - dcz;
        const inDist = ddx * ddx + ddz * ddz <= dr2;
        const ux = dx / L, uz = dz / L, nx = -uz, nz = ux;
        const yC1 = terrSample(x1, z1), yC2 = terrSample(x2, z2);
        const segSlope = Math.abs(yC2 - yC1) / L;
        if (inDist && segSlope > maxLenSlope) maxLenSlope = segSlope;
        if (inDist) {
          let bestSd = 0, bestDh = 0, bestOuter = null;
          // 挡墙面放在人行道外半段（不埋进坡面）：上缘取坡上地坪、下缘压到路床下，形成可见条石堡坎
          const wallOff = r.w * 0.5 + 0.30;
          for (const sd of [-1, 1]) {
            const ox1 = x1 + nx * sd * walkOut, oz1 = z1 + nz * sd * walkOut;
            const ox2 = x2 + nx * sd * walkOut, oz2 = z2 + nz * sd * walkOut;
            const yo1 = terrSample(ox1, oz1), yo2 = terrSample(ox2, oz2);
            const dh = ((yo1 + yo2) - (yC1 + yC2)) * 0.5;
            if (Math.abs(dh) >= 1.15) {
              // 挡墙顶高出坡面（上坡侧按高差 55% 抬高成可见石墙；下坡侧以路面标高为墙顶）
              const top1 = Math.max(yC1 + 0.25, yo1 + 0.22) + Math.max(0, dh) * 0.55;
              const top2 = Math.max(yC2 + 0.25, yo2 + 0.22) + Math.max(0, dh) * 0.55;
              const bot1 = Math.min(yC1 - 0.22, yo1 - 0.28), bot2 = Math.min(yC2 - 0.22, yo2 - 0.28);
              if (top1 - bot1 > 0.8 && top2 - bot2 > 0.8) {
                const wx1 = x1 + nx * sd * wallOff, wz1 = z1 + nz * sd * wallOff;
                const wx2 = x2 + nx * sd * wallOff, wz2 = z2 + nz * sd * wallOff;
                emitQuad([wx1, top1, wz1], [wx2, top2, wz2], [wx2, bot2, wz2], [wx1, bot1, wz1], nx * sd, 0, nz * sd, stoneA[0], stoneA[1], stoneA[2]);
                // 压顶条石（向路侧挑 0.22 m）
                const ix1 = wx1 - nx * sd * 0.22, iz1 = wz1 - nz * sd * 0.22;
                const ix2 = wx2 - nx * sd * 0.22, iz2 = wz2 - nz * sd * 0.22;
                emitQuad([ix1, top1 + 0.08, iz1], [ix2, top2 + 0.08, iz2], [wx2, top2 + 0.08, wz2], [wx1, top1 + 0.08, wz1], 0, 1, 0, stoneCap[0], stoneCap[1], stoneCap[2]);
                walls++;
                if (!sampleWall) {
                  const qx = (wx1 + wx2) * 0.5, qz = (wz1 + wz2) * 0.5;
                  sampleWall = { bank: [+qx.toFixed(1), +terrSample(qx, qz).toFixed(1), +qz.toFixed(1)], road: [+mx.toFixed(1), +terrSample(mx, mz).toFixed(1), +mz.toFixed(1)], heightM: +dh.toFixed(2), top: +top1.toFixed(2), bot: +bot1.toFixed(2), yo: +yo1.toFixed(2), yc: +yC1.toFixed(2) };
                }
                if (Math.abs(dh) > maxBank) maxBank = Math.abs(dh);
              }
            }
            if (Math.abs(dh) > Math.abs(bestDh)) { bestDh = dh; bestSd = sd; bestOuter = [ox1, oz1, ox2, oz2, yo1, yo2]; }
          }
          // 梯坎：临坡侧高差 ≥1.3 m、间隔 ≥22 m 且坡度足够时，沿法向砌 3–7 级踏步连接路缘与坡上/坡下地坪
          if (bestSd && Math.abs(bestDh) >= 1.3 && acc - lastFlight >= 22 && L >= 2.2) {
            const yIn = terrSample(mx + nx * bestSd * offIn, mz + nz * bestSd * offIn) + 0.14;
            const yOut = terrSample(mx + nx * bestSd * walkOut, mz + nz * bestSd * walkOut) + 0.14;
            const totalRise = yOut - yIn;
            if (Math.abs(totalRise) >= 0.8) {
              const nSteps = Math.max(3, Math.min(7, Math.round(Math.abs(totalRise) / 0.32)));
              const rise = totalRise / nSteps;
              const hw = 0.66; // 梯段宽 1.32 m
              const P = (off, tan, yy) => [mx + nx * bestSd * off + ux * tan, yy, mz + nz * bestSd * off + uz * tan];
              for (let k = 0; k < nSteps; k++) {
                const oA = offIn + (walkOut - offIn) * (k / nSteps);
                const oB = offIn + (walkOut - offIn) * ((k + 1) / nSteps);
                const yPrev = yIn + k * rise;
                const yT = yIn + (k + 1) * rise;
                // 踏面（水平）
                emitQuad(P(oA, -hw, yT), P(oB, -hw, yT), P(oB, hw, yT), P(oA, hw, yT), 0, 1, 0, stoneB[0], stoneB[1], stoneB[2]);
                // 踢面（竖直，朝路侧法向）
                emitQuad(P(oA, -hw, yPrev), P(oA, -hw, yT), P(oA, hw, yT), P(oA, hw, yPrev), -nx * bestSd, 0, -nz * bestSd, stoneA[0], stoneA[1], stoneA[2]);
                treads++;
              }
              flights++;
              if (!sampleSteps) sampleSteps = { steps: [+mx.toFixed(1), +terrSample(mx, mz).toFixed(1), +mz.toFixed(1)], road: [+(mx + nx * bestSd * offIn).toFixed(1), +terrSample(mx + nx * bestSd * offIn, mz + nz * bestSd * offIn).toFixed(1), +(mz + nz * bestSd * offIn).toFixed(1)] };
              lastFlight = acc;
            }
          }
          // 梯坎（陡坡人行道踏步）：纵坡 ≥6.5% 且间隔 ≥14 m 时，在人行道内侧砌 3–6 级踏步（踏面水平 + 踢面）
          if (r.c <= 1 && segSlope >= 0.065 && acc - lastSideStep >= 14) {
            const nSt = Math.max(3, Math.min(6, Math.round(Math.abs(yC2 - yC1) / 0.22))) || 3;
            const totalRun = Math.min(L * 0.72, nSt * 0.62);
            const run = totalRun / nSt;
            const s0 = (L - totalRun) * 0.5;
            const offS = r.w * 0.5 + 0.74;
            const pp0x = x1 + ux * s0 + nx * offS, pp0z = z1 + uz * s0 + nz * offS;
            const pp1x = x1 + ux * (s0 + totalRun) + nx * offS, pp1z = z1 + uz * (s0 + totalRun) + nz * offS;
            const ySt = terrSample(pp0x, pp0z) + 0.26, yEn = terrSample(pp1x, pp1z) + 0.26;
            const rise = (yEn - ySt) / nSt;
            if (Math.abs(yEn - ySt) >= 0.35) {
              const hw2 = 0.58;
              const ptS = (dist, tan, yy) => [pp0x + ux * dist + nx * tan, yy, pp0z + uz * dist + nz * tan];
              for (let k = 0; k < nSt; k++) {
                const dA = k * run, dB = (k + 1) * run;
                const yPrev = ySt + k * rise, yTop = ySt + (k + 1) * rise;
                emitQuad(ptS(dA, -hw2, yTop), ptS(dB, -hw2, yTop), ptS(dB, hw2, yTop), ptS(dA, hw2, yTop), 0, 1, 0, stoneB[0], stoneB[1], stoneB[2]);
                const rS = rise >= 0 ? -1 : 1;
                emitQuad(ptS(dA, -hw2, yPrev - 0.20), ptS(dA, -hw2, yTop), ptS(dA, hw2, yTop), ptS(dA, hw2, yPrev - 0.20), ux * rS, 0, uz * rS, stoneA[0], stoneA[1], stoneA[2]);
                sideTreads++;
              }
              sideFlights++;
              if (!sampleSteps) { const sx2 = (pp0x + pp1x) * 0.5, sz2 = (pp0z + pp1z) * 0.5; sampleSteps = { steps: [+sx2.toFixed(1), +terrSample(sx2, sz2).toFixed(1), +sz2.toFixed(1)], road: [+mx.toFixed(1), +terrSample(mx, mz).toFixed(1), +mz.toFixed(1)] }; }
              lastSideStep = acc;
            }
          }
        }
        acc += L;
      }
    }
    const tris = idx.length / 3;
    if (tris > 0) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
      g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
      g.setIndex(idx);
      const m = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }));
      m.name = 'c5-groundworks';
      m.frustumCulled = false; m.receiveShadow = true; m.castShadow = true;
      getScene().add(m);
    }
    window.__zgC5 = {
      retaining: { walls, tris: walls * 4, maxBankM: +maxBank.toFixed(2), sample: sampleWall },
      steps: { flights, treads, sideFlights, sideTreads, tris: (treads + sideTreads) * 4, sample: sampleSteps },
      roadGradeMaxPct: +(maxLenSlope * 100).toFixed(1),
      terrain: 'terrainHi',
    };
  }

  // =====================================================================
  //  BRIDGES：把 OSM bridge=* 的车行道建成真正的桥
  //  平面按 4 m 加密采样 → 桥面沿程做「缓坡引道 + 抬高主跨」纵断面、逐段贴图桥面、
  //  两侧连续护墙（外/内/顶三面）、主跨下方薄壁桥墩；桥面登记进桥面索引（core/bridge.js）供角色贴地。
  // =====================================================================
  function buildBridges() {
    BR.reset();
    if (!DATA.roads) { window.__zgBridges = { ways: 0, segs: 0, stat: null }; return; }
    const decks = { 0: null, 1: null, 2: null };
    for (const c of [0, 1, 2]) decks[c] = { pos: [], nor: [], uv: [], idx: [], acc: 0 };
    const con = { pos: [], nor: [], col: [], idx: [] };
    // 定向盒（作用于 con，写顶点色法线）
    const obox = (cx, cy, cz, ux, uz, hu, hy, hv, r, g, b) => {
      const vx = -uz, vz = ux;
      const P = (a, bb, c) => [cx + ux * a + vx * bb, cy + c, cz + uz * a + vz * bb];
      const faces = [
        { n: [ux, 0, uz], q: [P(hu, -hv, -hy), P(hu, hv, -hy), P(hu, hv, hy), P(hu, -hv, hy)] },
        { n: [-ux, 0, -uz], q: [P(-hu, hv, -hy), P(-hu, -hv, -hy), P(-hu, -hv, hy), P(-hu, hv, hy)] },
        { n: [vx, 0, vz], q: [P(-hu, hv, -hy), P(hu, hv, -hy), P(hu, hv, hy), P(-hu, hv, hy)] },
        { n: [-vx, 0, -vz], q: [P(hu, -hv, -hy), P(-hu, -hv, -hy), P(-hu, -hv, hy), P(hu, -hv, hy)] },
        { n: [0, 1, 0], q: [P(-hu, -hv, hy), P(hu, -hv, hy), P(hu, hv, hy), P(-hu, hv, hy)] },
        { n: [0, -1, 0], q: [P(-hu, hv, -hy), P(hu, hv, -hy), P(hu, -hv, -hy), P(-hu, -hv, -hy)] },
      ];
      for (const f of faces) {
        const b0 = con.pos.length / 3;
        for (const w of f.q) { con.pos.push(w[0], w[1], w[2]); con.nor.push(f.n[0], f.n[1], f.n[2]); con.col.push(r / 255, g / 255, b / 255); }
        con.idx.push(b0, b0 + 1, b0 + 2, b0, b0 + 2, b0 + 3);
      }
    };
    // 单面（法线显式给出；材质双面渲染兜底）
    const cquad = (w0, w1, w2, w3, nx, ny, nz, r, g, b) => {
      const b0 = con.pos.length / 3;
      for (const w of [w0, w1, w2, w3]) { con.pos.push(w[0], w[1], w[2]); con.nor.push(nx, ny, nz); con.col.push(r / 255, g / 255, b / 255); }
      con.idx.push(b0, b0 + 1, b0 + 2, b0, b0 + 2, b0 + 3);
    };
    let nBridge = 0;
    // V4.0 P0-1 指标（只量化；P0-1② 起桥面相对地形）：记录每条桥「桥面 − 地形」的净空（负 = 地形高于桥面 = 被埋），
    // 供 check-ground 打印 / WARN，P0-1③ 起供其做硬门禁（非 hump 桥主跨被埋 = FAIL）。
    const brStat = { ways: 0, samples: 0, skippedShort: 0, midBuried: 0, midLow: 0, spanBuried: 0, spanLow: 0, buriedWays: 0, zeroWays: 0,
      liftedWays: 0, maxLiftM: 0, humpSuspect: 0, humpSuspects: [],
      spanBuriedNonHump: 0, spanLowNonHump: 0, spanBuriedList: [], spanLowList: [],
      spanMinClearNonHumpM: 1e9, spanMinClearNonHumpName: '',
      spanMinClearM: 1e9, spanMinClearName: '', spanMaxBuryM: 0, spanMaxBuryName: '',
      minClearM: 1e9, minClearName: '', maxBuryM: 0, maxBuryName: '', midBuriedList: [], mode: 'relative',
      gradeOver30: 0, gradeOver30NonHump: 0, gradeList: [], gradeWarnList: [], maxGradeNonHumpPct: 0, maxGradeNonHumpName: '' };
    for (const r of DATA.roads) {
      if (!r.b || r.c > 2 || r.w < 6 || r.tn) continue;
      const p = r.p, n = p.length >> 1;
      if (n < 2) { brStat.skippedShort++; continue; }
      // 原始折线累计弧长
      const cum = new Float32Array(n);
      for (let i = 1; i < n; i++) cum[i] = cum[i - 1] + Math.hypot(p[i * 2] - p[i * 2 - 2], p[i * 2 + 1] - p[i * 2 - 1]);
      const L = cum[n - 1];
      if (L < 14) { brStat.skippedShort++; continue; }
      // 按 ≤4 m 加密采样，得到 (x, z, s) 序列
      const q = [];
      for (let i = 0; i < n - 1; i++) {
        const x1 = p[i * 2], z1 = p[i * 2 + 1], x2 = p[i * 2 + 2], z2 = p[i * 2 + 3];
        const segL = cum[i + 1] - cum[i], k = Math.max(1, Math.ceil(segL / 4));
        for (let m = 0; m < k; m++) q.push([x1 + ((x2 - x1) * m) / k, z1 + ((z2 - z1) * m) / k, cum[i] + (segL * m) / k]);
      }
      q.push([p[(n - 1) * 2], p[(n - 1) * 2 + 1], L]);
      const H = r.c === 0 ? (r.w >= 14 ? 3.0 : 2.4) : r.c === 1 ? 2.0 : 1.4;
      const ramp = Math.min(22, L * 0.5);   // R6 P0-1：短桥坡道由 0.3L 放宽到 0.5L（L=21 时 3 m/6.3 m=47.6% → 3 m/10.5 m=28.6%）
      // V4.0 P0-1②：桥面改相对地形——基线 = 两端地形线性插值（桥头各按自身地面落位，沿用 +0.12 铺装），
      //   纵断面沿用 0.12 + H·prof(s)；按全线采样点求「桥面低于地形」的最大欠量 needLift：
      //   needLift ≤ 5 m → 非跨山脊桥：桥面 = max(端点插值基线 + 纵断面, 地形 + 0.05)，地形局部凸起处桥面跟随抬升（引道端点仍贴地，不悬空）；
      //   needLift > 5 m → 跨山脊疑似误标（humpSuspect）：不抬升（否则会成 15–21 m 悬崖高架），保持基线纵断面、单独判定。
      const HUMP_LIFT_MAX = 5.0;
      const eA = terrSample(q[0][0], q[0][1]), eB = terrSample(q[q.length - 1][0], q[q.length - 1][1]);
      const prof = (s) => Math.min(1, s / ramp, (L - s) / ramp);
      const deckNom = (s) => eA + (eB - eA) * (s / L) + 0.12 + H * prof(s);
      let needLift = 0;
      for (let i = 0; i < q.length; i++) { const d = terrSample(q[i][0], q[i][1]) - deckNom(q[i][2]); if (d > needLift) needLift = d; }
      const humpSuspect = needLift > HUMP_LIFT_MAX;
      let lift = 0;   // 本桥最大抬升量（桥面超出基线纵断面的幅度，仅统计用）
      let ys;
      if (humpSuspect) ys = q.map(([x, z, s]) => deckNom(s));
      else {
        // R6 P0-1：局部纵坡上限——先取 lb=max(nom, 地形+0.05)，再做斜率 ≤30% 的最小上包络（McShane 双向传播），
        //   替代原先逐点 max 造成的地形凸起处 64% 折线；仍保证全线桥面 ≥ 地形+0.05 且引道/主跨连续。
        const G = 0.28, ds = (i) => Math.max(0.01, q[i][2] - q[i - 1][2]);
        ys = q.map(([x, z, s]) => Math.max(deckNom(s), terrSample(x, z) + 0.05));
        for (let i = 1; i < ys.length; i++) ys[i] = Math.max(ys[i], ys[i - 1] - G * ds(i));
        for (let i = ys.length - 2; i >= 0; i--) ys[i] = Math.max(ys[i], ys[i + 1] - G * ds(i + 1));
        for (let i = 0; i < ys.length; i++) { const l = ys[i] - deckNom(q[i][2]); if (l > lift) lift = l; }
      }
      // 局部纵坡统计（P0-1 R6）：相邻加密点（≤4 m）高差 / 弧长
      let maxGrade = 0, maxGradeAtS = 0;
      for (let i = 1; i < ys.length; i++) { const g = Math.abs(ys[i] - ys[i - 1]) / Math.max(0.01, q[i][2] - q[i - 1][2]); if (g > maxGrade) { maxGrade = g; maxGradeAtS = q[i][2]; } }
      const deckY = (s) => {   // 沿 q 对 ys 线性插值（桥墩等中间 s 取值用）
        let j = 0; while (j < q.length - 2 && q[j + 1][2] < s) j++;
        const segL = q[j + 1][2] - q[j][2] || 1, t = Math.max(0, Math.min(1, (s - q[j][2]) / segL));
        return ys[j] + (ys[j + 1] - ys[j]) * t;
      };
      const hw = r.w / 2;
      // --- V4.0 P0-1 指标：桥面净空 / 被埋（沿加密采样点，桥面中线；P0-1② 起桥面已相对地形，用于验证）---
      {
        const midS = L / 2;
        // 「主跨段」= s ∈ [ramp, L-ramp]（桥面纵断面平台段；L ≤ 2·ramp 时整条都算）；引道两端贴地（deckY≈0.12）属设计，不计入净空口径
        const s0 = L > 2 * ramp ? ramp : Math.max(0, L / 2 - 2), s1 = L > 2 * ramp ? L - ramp : Math.min(L, L / 2 + 2);   // 短桥 ramp=L/2：主跨取坡顶 ±2 m，避免端点 0.05 m 贴地计入主跨净空
        let minCl = 1e9, maxBury = -1e9, zeroPts = 0, buriedPts = 0;
        let spanMinCl = 1e9, spanMaxBury = -1e9, spanN = 0;
        let midCl = 1e9, midTy = 0, midDy = 0, midD = 1e9;
        for (let i = 0; i < q.length; i++) {
          const x = q[i][0], z = q[i][1], s = q[i][2];
          const dy = deckY(s), ty = terrSample(x, z), cl = dy - ty;
          if (cl < minCl) minCl = cl;
          if (-cl > maxBury) maxBury = -cl;
          if (cl < 0.5) zeroPts++;
          if (cl < 0) buriedPts++;
          if (s >= s0 && s <= s1) { spanN++; if (cl < spanMinCl) spanMinCl = cl; if (-cl > spanMaxBury) spanMaxBury = -cl; }
          const dmid = Math.abs(s - midS);
          if (dmid < midD) { midD = dmid; midCl = cl; midTy = ty; midDy = dy; }
        }
        if (!spanN) { spanMinCl = minCl; spanMaxBury = maxBury; }
        const nm = r.n || '(未命名)';
        brStat.ways++; brStat.samples += q.length;
        if (lift > 0.01) { brStat.liftedWays++; if (lift > brStat.maxLiftM) brStat.maxLiftM = lift; }
        if (humpSuspect) {
          brStat.humpSuspect++;
          brStat.humpSuspects.push({ n: nm, x: +q[0][0].toFixed(0), z: +q[0][1].toFixed(0), c: r.c, w: r.w, L: +L.toFixed(0), eA: +eA.toFixed(2), eB: +eB.toFixed(2), needLift: +needLift.toFixed(2), spanMinCl: +spanMinCl.toFixed(2) });
        }
        if (maxGrade > 0.30) {
          brStat.gradeOver30++;
          const gRec = { n: nm, x: +q[0][0].toFixed(0), z: +q[0][1].toFixed(0), L: +L.toFixed(0), maxGradePct: +(maxGrade * 100).toFixed(1), atS: +maxGradeAtS.toFixed(0), hump: humpSuspect };
          if (humpSuspect) brStat.gradeWarnList.push(gRec);
          else { brStat.gradeOver30NonHump++; brStat.gradeList.push(gRec); }
        }
        if (!humpSuspect && maxGrade * 100 > brStat.maxGradeNonHumpPct) { brStat.maxGradeNonHumpPct = +(maxGrade * 100).toFixed(1); brStat.maxGradeNonHumpName = nm; }
        if (midCl < 0) {
          brStat.midBuried++;
          brStat.midBuriedList.push({ n: nm, x: +q[0][0].toFixed(0), z: +q[0][1].toFixed(0), c: r.c, w: r.w, L: +L.toFixed(0), midCl: +midCl.toFixed(2), midTy: +midTy.toFixed(2), midDy: +midDy.toFixed(2), maxBury: +Math.max(0, maxBury).toFixed(2), spanMinCl: +spanMinCl.toFixed(2) });
        }
        if (midCl < 0.5) brStat.midLow++;
        if (spanMinCl < 0) brStat.spanBuried++;
        if (spanMinCl < 0.5) brStat.spanLow++;
        // P0-1③ 硬门禁口径：非 hump 桥的主跨净空（hump 桥走白名单 WARN；<0 即被埋）
        if (!humpSuspect && spanMinCl < 0) {
          brStat.spanBuriedNonHump++;
          brStat.spanBuriedList.push({ n: nm, x: +q[0][0].toFixed(0), z: +q[0][1].toFixed(0), c: r.c, w: r.w, L: +L.toFixed(0), spanMinCl: +spanMinCl.toFixed(2), needLift: +needLift.toFixed(2), lift: +lift.toFixed(2) });
        }
        if (!humpSuspect && spanMinCl < 0.5) {
          brStat.spanLowNonHump++;
          brStat.spanLowList.push({ n: nm, x: +q[0][0].toFixed(0), z: +q[0][1].toFixed(0), c: r.c, w: r.w, L: +L.toFixed(0), spanMinCl: +spanMinCl.toFixed(2) });
        }
        if (!humpSuspect && spanMinCl < brStat.spanMinClearNonHumpM) { brStat.spanMinClearNonHumpM = spanMinCl; brStat.spanMinClearNonHumpName = nm; }
        if (buriedPts > 0) brStat.buriedWays++;
        if (zeroPts > 0) brStat.zeroWays++;
        if (spanMinCl < brStat.spanMinClearM) { brStat.spanMinClearM = spanMinCl; brStat.spanMinClearName = nm; }
        if (spanMaxBury > brStat.spanMaxBuryM) { brStat.spanMaxBuryM = spanMaxBury; brStat.spanMaxBuryName = nm; }
        if (minCl < brStat.minClearM) { brStat.minClearM = minCl; brStat.minClearName = nm; }
        if (maxBury > brStat.maxBuryM) { brStat.maxBuryM = maxBury; brStat.maxBuryName = nm; }
      }
      const SW = 1.3;             // 两侧外挑人行道宽（双幅桥各挑 1.3 m，可合上 ≤2.6 m 的中央缝，如解放桥 0.7 m 缝）
      const hwOut = hw + SW;
      const rib = decks[r.c];
      const th = 0.16;          // 护墙半厚
      const wallT = 0.85;       // 护墙顶相对桥面的高度
      for (let i = 0; i < q.length - 1; i++) {
        const ax0 = q[i][0], az0 = q[i][1], bx0 = q[i + 1][0], bz0 = q[i + 1][1];
        let dx = bx0 - ax0, dz = bz0 - az0;
        const len = Math.hypot(dx, dz);
        if (len < 0.01) continue;
        dx /= len; dz /= len;
        const nx = -dz, nz = dx;
        const y1 = deckY(q[i][2]), y2 = deckY(q[i + 1][2]);
        // 桥面
        const b0 = rib.pos.length / 3, u0 = rib.acc / 8, u1 = (rib.acc + len) / 8;
        rib.pos.push(ax0 + nx * hw, y1, az0 + nz * hw, ax0 - nx * hw, y1, az0 - nz * hw, bx0 - nx * hw, y2, bz0 - nz * hw, bx0 + nx * hw, y2, bz0 + nz * hw);
        rib.nor.push(0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0);
        rib.uv.push(u0, 0, u0, 1, u1, 1, u1, 0);
        rib.idx.push(b0, b0 + 2, b0 + 1, b0, b0 + 3, b0 + 2);
        rib.acc += len;
        const seg = { x1: ax0, z1: az0, y1: y1 - 0.1, x2: bx0, z2: bz0, y2: y2 - 0.1, hw: hwOut + 0.15 };
        BR.add(seg);
        // 两侧：外挑人行道（内路缘立面 / 顶面 / 外缘边梁立面）+ 护栏（外立面 / 内立面 / 压顶）
        for (const s of [-1, 1]) {
          const off = (px, pz, k, y) => [px + nx * k, y, pz + nz * k];
          const o0 = s * hw, o1 = s * hwOut, oW = s * (hwOut - th);
          // 人行道内路缘立面（高 0.14）
          cquad(off(ax0, az0, o0, y1), off(ax0, az0, o0, y1 + 0.14), off(bx0, bz0, o0, y2 + 0.14), off(bx0, bz0, o0, y2), -nx * s, 0.2, -nz * s, 156, 154, 148);
          // 人行道顶面（混凝土砖）
          cquad(off(ax0, az0, o0, y1 + 0.14), off(ax0, az0, o1, y1 + 0.14), off(bx0, bz0, o1, y2 + 0.14), off(bx0, bz0, o0, y2 + 0.14), 0, 1, 0, 186, 184, 176);
          // 外缘边梁立面（从人行道顶一直落到桥面以下 1.05 m，兼作箱梁侧板）
          cquad(off(ax0, az0, o1, y1 - 1.05), off(bx0, bz0, o1, y2 - 1.05), off(bx0, bz0, o1, y2 + 0.14), off(ax0, az0, o1, y1 + 0.14), nx * s, 0, nz * s, 168, 166, 160);
          // 边梁底面（防止仰视露空）
          cquad(off(ax0, az0, o0, y1 - 1.05), off(ax0, az0, o1, y1 - 1.05), off(bx0, bz0, o1, y2 - 1.05), off(bx0, bz0, o0, y2 - 1.05), 0, -1, 0, 146, 146, 142);
          // 护栏：外立面 / 内立面 / 压顶
          const kOut = oW + s * th, kIn = oW - s * th;
          const wallB = 0.0, wallTp = wallT;
          cquad(off(ax0, az0, kOut, y1 + wallB), off(bx0, bz0, kOut, y2 + wallB), off(bx0, bz0, kOut, y2 + wallTp), off(ax0, az0, kOut, y1 + wallTp), nx * s, 0.15, nz * s, 196, 194, 186);
          cquad(off(ax0, az0, kIn, y1 + wallB), off(ax0, az0, kIn, y1 + wallTp), off(bx0, bz0, kIn, y2 + wallTp), off(bx0, bz0, kIn, y2 + wallB), -nx * s, 0.15, -nz * s, 176, 174, 168);
          cquad(off(ax0, az0, kIn, y1 + wallTp), off(bx0, bz0, kIn, y2 + wallTp), off(bx0, bz0, kOut, y2 + wallTp), off(ax0, az0, kOut, y1 + wallTp), 0, 1, 0, 214, 212, 204);
        }
      }
      // 薄壁桥墩：沿加密采样点按 ~26 m 间隔布置（避开两端引道 9 m）
      const inner = L - 18;
      if (inner > 10) {
        const cnt = Math.max(1, Math.round(inner / 26));
        for (let k = 0; k <= cnt; k++) {
          const s = 9 + (inner * k) / cnt;
          let j = 0; while (j < q.length - 2 && q[j + 1][2] < s) j++;
          const segL = q[j + 1][2] - q[j][2] || 1, tt = (s - q[j][2]) / segL;
          let tx = q[j + 1][0] - q[j][0], tz = q[j + 1][1] - q[j][1];
          const tl = Math.hypot(tx, tz) || 1; tx /= tl; tz /= tl;
          const px = q[j][0] + (q[j + 1][0] - q[j][0]) * tt, pz = q[j][1] + (q[j + 1][1] - q[j][1]) * tt;
          // 桥墩底：V4.0 P0-1② 改随桥位地形（原来固定 -2.4 绝对高程，桥面改相对地形后会把桥墩悬在半空）
          const top = deckY(s) - 1.05, bot = Math.min(-2.4, terrSample(px, pz) - 1.5);
          if (top - bot < 1.2) continue;
          obox(px, (top + bot) / 2, pz, tx, tz, 0.75, (top - bot) / 2, hw * 0.62, 170, 166, 158);
        }
      }
      nBridge++;
    }
    for (const c of [0, 1, 2]) {
      const rib = decks[c];
      if (!rib.pos.length) continue;
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(rib.pos, 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(rib.nor, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(rib.uv, 2));
      g.setIndex(rib.idx);
      const m = new THREE.Mesh(g, tagMaterial(makeRoadMaterial(c), MATERIAL_IDS.ROAD_BRIDGE_DECK));
      m.name = 'bridge-deck-' + c;   // V4.0 B2a：审计名（本轮未拆，<15k tris）
      m.frustumCulled = false; m.receiveShadow = true; getScene().add(m);
    }
    if (con.pos.length) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(con.pos, 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(con.nor, 3));
      g.setAttribute('color', new THREE.Float32BufferAttribute(con.col, 3));
      g.setIndex(con.idx);
      const m = new THREE.Mesh(g, tagMaterial(new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }), MATERIAL_IDS.BRIDGE_CONCRETE));
      m.name = 'bridge-concrete';   // V4.0 B2a：拆块目标名（castShadow 块，不注册相机可见性剔除）
      m.frustumCulled = false; m.receiveShadow = true; m.castShadow = true; getScene().add(m);
    }
    BR.setCount(nBridge);
    brStat.minClearM = +brStat.minClearM.toFixed(2); brStat.maxBuryM = +brStat.maxBuryM.toFixed(2);
    brStat.spanMinClearM = +brStat.spanMinClearM.toFixed(2); brStat.spanMaxBuryM = +brStat.spanMaxBuryM.toFixed(2);
    brStat.maxLiftM = +brStat.maxLiftM.toFixed(2);
    if (brStat.spanMinClearNonHumpM > 1e8) brStat.spanMinClearNonHumpM = null; else brStat.spanMinClearNonHumpM = +brStat.spanMinClearNonHumpM.toFixed(2);
    brStat.humpSuspects.sort((a, b) => b.needLift - a.needLift);
    brStat.midBuriedList.sort((a, b) => a.midCl - b.midCl);
    window.__zgBridges = { ways: nBridge, segs: BR.segs.length, stat: brStat };
  }

  // =====================================================================
  //  TUNNELS：把 OSM tunnel=* 的车行道建成真隧道
  //  隧道罩 = 两侧内壁（暗） + 洞顶棚（暗） + 外壁/覆土顶板（浅混凝土/绿化）
  //         + 两端 U 形洞门（门柱/门楣/翼墙/铭牌） + 洞顶自发光灯带 + 洞内路面压暗层
  //  洞口两端地形沿路已压平为 0，路网原路面照常绘制（隧道只是给路加了个“罩子”）
  // =====================================================================
  const TN_SEGS = []; // { x1, z1, x2, z2, hw } 原始折线段（树木避让用）
  function inTunnel(x, z) {
    for (let i = 0; i < TN_SEGS.length; i++) {
      const s = TN_SEGS[i], dx = s.x2 - s.x1, dz = s.z2 - s.z1, L2 = dx * dx + dz * dz;
      let t = L2 > 0 ? ((x - s.x1) * dx + (z - s.z1) * dz) / L2 : 0;
      if (t < 0 || t > 1) continue;
      const px = s.x1 + dx * t, pz = s.z1 + dz * t;
      if ((x - px) * (x - px) + (z - pz) * (z - pz) <= s.hw * s.hw) return true;
    }
    return false;
  }
  function buildTunnels() {
    TN_SEGS.length = 0;
    const pos = [], nor = [], col = [], idx = [];  // 隧道结构（Lambert + 顶点色）
    const ovP = [], ovI = [];                      // 洞内路面压暗层（半透明黑）
    const lp = [];                                 // 顶灯发光条（Basic 自发光）
    const quad = (w0, w1, w2, w3, nx, ny, nz, r, g, b) => {
      const b0 = pos.length / 3;
      for (const w of [w0, w1, w2, w3]) { pos.push(w[0], w[1], w[2]); nor.push(nx, ny, nz); col.push(r / 255, g / 255, b / 255); }
      idx.push(b0, b0 + 1, b0 + 2, b0, b0 + 2, b0 + 3);
    };
    let nTun = 0, totalLen = 0, lampN = 0;
    for (const r of DATA.roads) {
      if (!r.tn || r.b || r.c > 2 || r.w < 6) continue;
      const p = r.p, n = p.length >> 1;
      if (n < 2) continue;
      const cum = new Float32Array(n);
      for (let i = 1; i < n; i++) cum[i] = cum[i - 1] + Math.hypot(p[i * 2] - p[i * 2 - 2], p[i * 2 + 1] - p[i * 2 - 1]);
      const L = cum[n - 1];
      if (L < 16) continue;
      // 加密 ≤6 m 采样
      const q = [];
      for (let i = 0; i < n - 1; i++) {
        const x1 = p[i * 2], z1 = p[i * 2 + 1], x2 = p[i * 2 + 2], z2 = p[i * 2 + 3];
        const segL = cum[i + 1] - cum[i], k = Math.max(1, Math.ceil(segL / 6));
        for (let m = 0; m < k; m++) q.push([x1 + ((x2 - x1) * m) / k, z1 + ((z2 - z1) * m) / k, cum[i] + (segL * m) / k]);
      }
      q.push([p[(n - 1) * 2], p[(n - 1) * 2 + 1], L]);
      const hw = r.w / 2;
      const hwIn = hw + 0.2, WT = 0.45, hwOut = hwIn + WT, hwR = hwOut + 0.3; // hwR：顶板出挑 0.3 m 盖住外壁顶边
      const H = r.c === 0 ? 5.0 : r.c === 1 ? 4.6 : 4.2;   // 净高
      const ROOF = H + 0.55;
      const dy = (nTun % 2) * 0.07;                         // 双洞顶板错开 7 cm，避免共面闪烁
      const eOff = (nTun % 2) * 0.09;                       // 双洞洞门错开 9 cm
      for (let i = 0; i < n - 1; i++) TN_SEGS.push({ x1: p[i * 2], z1: p[i * 2 + 1], x2: p[i * 2 + 2], z2: p[i * 2 + 3], hw: hwOut + 0.6 });
      for (let i = 0; i < q.length - 1; i++) {
        const ax = q[i][0], az = q[i][1], bx = q[i + 1][0], bz = q[i + 1][1];
        let tx = bx - ax, tz = bz - az; const len = Math.hypot(tx, tz); if (len < 0.01) continue;
        tx /= len; tz /= len;
        const nx = -tz, nz = tx;
        const P = (px, pz, off, y) => [px + nx * off, y, pz + nz * off];
        // 内壁左（法线朝洞内 +n）
        quad(P(ax, az, -hwIn, 0), P(bx, bz, -hwIn, 0), P(bx, bz, -hwIn, H), P(ax, az, -hwIn, H), nx, 0, nz, 38, 40, 44);
        // 内壁右（法线朝洞内 -n）
        quad(P(ax, az, hwIn, 0), P(ax, az, hwIn, H), P(bx, bz, hwIn, H), P(bx, bz, hwIn, 0), -nx, 0, -nz, 38, 40, 44);
        // 内顶棚（朝下）
        quad(P(ax, az, -hwIn, H), P(ax, az, hwIn, H), P(bx, bz, hwIn, H), P(bx, bz, -hwIn, H), 0, -1, 0, 24, 26, 30);
        // 外壁（浅混凝土）
        quad(P(ax, az, -hwOut, 0), P(ax, az, -hwOut, ROOF + dy), P(bx, bz, -hwOut, ROOF + dy), P(bx, bz, -hwOut, 0), -nx, 0, -nz, 98, 96, 90);
        quad(P(ax, az, hwOut, 0), P(bx, bz, hwOut, 0), P(bx, bz, hwOut, ROOF + dy), P(ax, az, hwOut, ROOF + dy), nx, 0, nz, 98, 96, 90);
        // 顶板（覆土绿化）
        quad(P(ax, az, -hwR, ROOF + dy), P(bx, bz, -hwR, ROOF + dy), P(bx, bz, hwR, ROOF + dy), P(ax, az, hwR, ROOF + dy), 0, 1, 0, 100, 116, 92);
        // 洞内路面压暗层
        const b0 = ovP.length / 3;
        const o1 = P(ax, az, -hwIn, 0.115), o2 = P(ax, az, hwIn, 0.115), o3 = P(bx, bz, hwIn, 0.115), o4 = P(bx, bz, -hwIn, 0.115);
        ovP.push(o1[0], o1[1], o1[2], o2[0], o2[1], o2[2], o3[0], o3[1], o3[2], o4[0], o4[1], o4[2]);
        ovI.push(b0, b0 + 1, b0 + 2, b0, b0 + 2, b0 + 3);
      }
      // 两端 U 形洞门（门柱 + 上梁 + 翼墙 + 红褐铭牌）
      const endList = [[q[0], q[1], 1], [q[q.length - 1], q[q.length - 2], -1]];
      for (const [e, ein, sgn] of endList) {
        let tx = (e[0] - ein[0]) * sgn, tz = (e[1] - ein[1]) * sgn; const tl = Math.hypot(tx, tz) || 1; tx /= tl; tz /= tl;
        const nx = -tz, nz = tx;
        const ex = e[0] + tx * eOff, ez = e[1] + tz * eOff;
        const WING = 2.6, TOPH = ROOF + 1.15;
        const P2 = (off, y) => [ex + nx * off, y, ez + nz * off];
        // 左门柱 + 左翼墙
        quad(P2(-hwOut - WING, 0), P2(-hwOut - WING, TOPH), P2(-hwIn, TOPH), P2(-hwIn, 0), tx, 0, tz, 178, 176, 168);
        // 右门柱 + 右翼墙
        quad(P2(hwIn, 0), P2(hwIn, TOPH), P2(hwOut + WING, TOPH), P2(hwOut + WING, 0), tx, 0, tz, 178, 176, 168);
        // 门楣
        quad(P2(-hwOut - WING, H), P2(-hwOut - WING, TOPH), P2(hwOut + WING, TOPH), P2(hwOut + WING, H), tx, 0, tz, 178, 176, 168);
        // 铭牌（红褐色横条）
        quad(P2(-hw, H + 0.16), P2(-hw, H + 0.46), P2(hw, H + 0.46), P2(hw, H + 0.16), tx, 0, tz, 122, 52, 44);
      }
      // 洞顶灯带：约 22 m 一条，贴顶棚中线下方（自发光暖白）
      const nl = Math.max(2, Math.round(L / 22));
      for (let k = 0; k < nl; k++) {
        const s = ((k + 0.5) / nl) * L;
        let j = 0; while (j < q.length - 2 && q[j + 1][2] < s) j++;
        const segL = q[j + 1][2] - q[j][2] || 1, tt = (s - q[j][2]) / segL;
        const px = q[j][0] + (q[j + 1][0] - q[j][0]) * tt, pz = q[j][1] + (q[j + 1][1] - q[j][1]) * tt;
        let ltx = q[j + 1][0] - q[j][0], ltz = q[j + 1][1] - q[j][1]; const ll = Math.hypot(ltx, ltz) || 1; ltx /= ll; ltz /= ll;
        const lnx = -ltz, lnz = ltx, hl = 0.8, hwL = 0.17, ly = H - 0.08;
        const b0 = lp.length / 3;
        lp.push(px - ltx * hl - lnx * hwL, ly, pz - ltz * hl - lnz * hwL, px + ltx * hl - lnx * hwL, ly, pz + ltz * hl - lnz * hwL, px + ltx * hl + lnx * hwL, ly, pz + ltz * hl + lnz * hwL, px - ltx * hl + lnx * hwL, ly, pz - ltz * hl + lnz * hwL);
        lampN++;
      }
      nTun++; totalLen += L;
    }
    if (pos.length) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
      g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
      g.setIndex(idx);
      const m = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }));
      m.name = 'tunnel-shell';   // V4.0 B2a：审计名（castShadow 块，本轮不拆）
      m.frustumCulled = false; m.receiveShadow = true; m.castShadow = true; getScene().add(m);
    }
    if (ovP.length) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(ovP, 3));
      g.setIndex(ovI);
      const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: 0x06080c, transparent: true, opacity: 0.46, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true }));   // r180 透明双面默认分两 pass；锁定 r128 单 pass 口径
      m.name = 'tunnel-overlay';
      m.frustumCulled = false; m.renderOrder = 2; getScene().add(m);
    }
    if (lp.length) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(lp, 3));
      const li = [];
      for (let i = 0; i < lp.length / 3; i += 4) li.push(i, i + 1, i + 2, i, i + 2, i + 3);
      g.setIndex(li);
      const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: 0xffe2a4, side: THREE.DoubleSide }));
      m.name = 'tunnel-lamps';
      m.frustumCulled = false; getScene().add(m);
    }
    window.__zgTunnels = { ways: nTun, len: Math.round(totalLen), lamps: lampN };
  }

  function buildWaterRibbon(waters, y, polys) {
    return _buildWaterRibbon(waters, y, polys, { THREE });
  }

  function buildNature() {
    waterMat = makeWaterMaterial();
    if (DATA.water.length) {
      // V4.0 A3 水面单层/贴地规则：小水面（<8 万 m²）若回落到河道水位且轮廓地形高差 >4 m（陡坡溪/塘），
      // 平面水片无解（必然被埋或悬空）→ 改贴地水面（随本地地形 +0.06 m）；其余保持平面按 waterYFor 抬水。
      const flatW = [], drapeW = [];
      for (const w of DATA.water) {
        const yy = waterYFor(w);
        let steep = false;
        if (Math.abs(yy - WATER_Y) < 0.01) {
          const p = w.p; let area = 0, mn = 1e9, mx = -1e9;
          for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) area += p[j] * p[i + 1] - p[i] * p[j + 1];
          area = Math.abs(area) / 2;
          if (area < 80000) {
            for (let i = 0; i < p.length; i += 2) { const t = terrSample(p[i], p[i + 1]); if (t < mn) mn = t; if (t > mx) mx = t; }
            // 进度 47：即使坡度不大，若回落河道水位时整片地形都远高于水面（mn > WATER_Y+1.5），平面水片会被 100% 被埋 → 改贴地
            if (mx - mn > 4 || mn > WATER_Y + 1.5) steep = true;
          }
        }
        (steep ? drapeW : flatW).push(w);
      }
      if (flatW.length) {
        const water = layerize(buildPolygons(flatW, waterYFor, () => [46, 122, 164], 0.93, waterMat), LAYER.water);
        water.name = 'water-poly-flat';   // V4.0 B2a：审计名
        water.userData.zgWater = 'poly';   // V3.8.2 S2：水域多边形（湖/塘），供 check-ground 区分统计
        getScene().add(water);
      }
      if (drapeW.length) {
        const dw = buildConformalPolygons(drapeW, 0.06, () => [46, 122, 164], waterMat);
        if (dw) { const water = layerize(dw, LAYER.water); water.name = 'water-poly-drape'; water.userData.zgWater = 'poly'; getScene().add(water); }
      }
    }
    if (DATA.waters.length) {
      const g = buildWaterRibbon(DATA.waters, 0.15, DATA.water);   // 水面单层：多边形范围内的河道 ribbon 不重复生成
      const m = layerize(new THREE.Mesh(g, waterMat), LAYER.water);
      m.name = 'water-river';   // V4.0 B2a：审计名
      m.userData.zgWater = 'river';   // V3.8.2 S2：河道 ribbon（固定水位，非贴地要素）
      m.frustumCulled = false; getScene().add(m);
    }
    // C6：水面探针（釜溪河 ribbon + 彩灯公园湖/其余水域；单层规则计数）
    {
      let lakeArea = 0, cdLake = 0, cdLakeCount = 0;
      const cdP = cdPark();
      for (const w of DATA.water) {
        const p = w.p; let a = 0;
        for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) a += p[j] * p[i + 1] - p[i] * p[j + 1];
        a = Math.abs(a / 2); lakeArea += a;
        let inCd = _cdPin(-3737, 531, _cdRingFrom(p));
        if (!inCd && cdP) { for (let i = 0; i < p.length; i += 2) if (_cdPin(p[i], p[i + 1], cdP.ring)) { inCd = true; break; } }
        if (inCd) { cdLake += a; cdLakeCount++; }
      }
      let riverLen = 0;
      for (const w of DATA.waters) { const p = w.p; for (let i = 2; i < p.length; i += 2) riverLen += Math.hypot(p[i] - p[i - 2], p[i + 1] - p[i - 1]); }
      window.__zgC6 = {
        river: { ways: DATA.waters.length, centerlineM: Math.round(riverLen), material: 'MeshPhong+ripple', colorBand: 'edge-shallow' },
        lakes: { polygons: DATA.water.length, areaM2: Math.round(lakeArea), caidengLakeM2: Math.round(cdLake), caidengLakePolys: cdLakeCount, caidengLake: cdLake > 0 },
        singleLayer: { polygons: DATA.water.length, ribbons: DATA.waters.length, rule: 'waterYFor lift + ribbon clipped inside polygons', clippedSegments: window.__zgC6River ? window.__zgC6River.clipped : 0 },
        ribbon: window.__zgC6River || null,
      };
    }
    // V3.8.2 S2：绿地/林地/公园改为「按地形格裁剪的严格共形贴地」（原递归细分实测穿插面积 56%~59%）
    // C3-A R38：绿地/公园由纯色片改为程序化地表贴图（UV 由 conformal 按世界坐标生成，顶点色做色相/明度调制）
    const greenMat = new THREE.MeshLambertMaterial({ map: makeGreenTexture(), vertexColors: true, side: THREE.DoubleSide });
    const addGreen = (list, y, colorFn, name) => { const m = buildConformalPolygons(list, y, colorFn, greenMat); if (m) { m.name = name; m.receiveShadow = true; getScene().add(layerize(m, LAYER.green)); } };
    if (DATA.parks.length) addGreen(DATA.parks, 0.06, (p, x, z) => {
      const cd = cdPark();
      // R46：非彩灯公园的城市公园（如龙凤山公园）卫星多为成片林荫山体，底色由亮草绿改暗林绿（树冠由 scenery 加密）
      return (cd && p === cd.poly && x !== undefined) ? cdParkColor(p, x, z) : [58, 92, 60];
    }, 'green-parks');
    if (DATA.greens.length) addGreen(DATA.greens, 0.05, (p) => (p.n ? [100, 150, 88] : [94, 148, 90]), 'green-greens');
    if (DATA.forests.length) addGreen(DATA.forests, 0.055, () => [76, 128, 82], 'green-forests');
    chunkStaticScene();
  }

  // V4.0 B2a：把永不全量剔除的静态大合并网格拆成空间块（新 Mesh 预算 ≤200、总 Mesh ≤1,400）。
  // 只拆「三角形收益 / calls 比」最高的 7 个：五大面层（urban-ground/ground/bridge-concrete/road-2/walk）4×4 + 绿地/公园 3×3；
  // 低收益小块（tunnel-shell/water-river/森林/支路 road-0/1/3）保留整块（拆了 calls 涨、tris 省得少，实测不划算）。
  // 拆块不改变三角形/材质/属性/投影标记；chunk.frustumCulled=true，非 caster 块另用紧致 AABB 自建相机剔除。
  // 阴影 caster（bridge-concrete）不注册相机剔除，仍由 Three 按光源视锥逐块球剔除（R17 双可见性分离）。
  // V4.0 B2 收口：B2a 7 个目标加密（bridge 5×4 / walk 5×4 / parks 4×4 / greens 4×4）+ road-1 3×3；
  // forests 2×2 四机位全可见无收益、road-0/3 3×3 的 4–5 块→整块可省 6–7 次 cld/street calls，均回退整块（B2b 预算让给建筑 LOD）。
  const CHUNK_PLAN = {
    'urban-ground': [4, 4], 'ground-terrain': [4, 4], 'ground-fallback': [4, 4],
    'bridge-concrete': [5, 4], 'road-2': [4, 4], walk: [5, 4],
    'green-greens': [4, 4], 'green-parks': [4, 4],
    'road-1': [3, 3],
  };
  function chunkStaticScene() {
    const scene = getScene();
    const stat = { enabled: chunkingEnabled(), targets: [], beforeTris: 0, afterTris: 0, chunks: 0, replaced: 0, newMeshes: 0, cullers: chunkCuller && chunkCuller.count ? chunkCuller.count() : 0 };
    window.__zgChunkStat = stat;
    if (!stat.enabled) return stat;
    const targets = scene.children.filter((o) => o && o.isMesh && !o.isInstancedMesh && o.frustumCulled === false && o.geometry && CHUNK_PLAN[o.name]);
    for (const mesh of targets) {
      const g = mesh.geometry;
      const tris = Math.floor((g.index ? g.index.count : g.attributes.position.count) / 3);
      const [nx, nz] = CHUNK_PLAN[mesh.name];
      const chunks = chunkStaticMesh(THREE, mesh, { nx, nz, minTris: 1 });
      if (!chunks || chunks.length < 2) continue;
      scene.remove(mesh);
      let added = 0, cTris = 0;
      for (const cm of chunks) {
        scene.add(cm);
        if (!cm.castShadow && chunkCuller && chunkCuller.register) chunkCuller.register(cm);   // 仅非 caster 注册自建相机剔除
        added++; cTris += (cm.userData.zgChunk && cm.userData.zgChunk.tris) || 0;
      }
      stat.targets.push({ name: mesh.name, tris, grid: [nx, nz], chunks: added, chunkTris: cTris });
      stat.beforeTris += tris; stat.afterTris += cTris; stat.chunks += added; stat.replaced++; stat.newMeshes += added - 1;
      if (g.dispose) g.dispose();
    }
    stat.cullers = chunkCuller && chunkCuller.count ? chunkCuller.count() : 0;
    return stat;
  }

  return { LAYER, LAYERED, TN_SEGS, inTunnel, buildGround, buildUrbanGround, buildRoads, buildHospitalRoadworks, buildBridges, buildTunnels, buildWaterRibbon, buildNature, buildC5Structures, chunkStaticScene, getWaterMat: () => waterMat, layerOffset, layerClipBias, setLayerBias, getLayerBias: () => biasMode };
}
