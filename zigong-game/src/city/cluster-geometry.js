// V4.0 A1 模块拆分 · city/cluster-geometry：建筑集群几何生成、屋顶细节与脏集群增量重建
// 原 game.js 的 roofQuad / roofTri / roofBox、buildClusterGeometry、buildClusterMesh、markClusterDirty、flushDirtyClusters 逐字迁出。
import { BUILD_CELL, TILE_CELLS } from '../core/constants.js';
export function createClusterGeometry({ THREE, buildings, effH, terrSample, clamp, hash01, qProfile, getQuality, getFacadeMat, getRoofMat, getScene, clusters, dirtyClusters, spatialIndex }) {
  // ---------- 屋顶几何辅助（roofMat 顶点色，全部并入 cluster 的第二组材质）----------
  function roofQuad(A, p0, p1, p2, p3, nx, ny, nz, r, g, b) {
    const base = A.pos.length / 3;
    A.pos.push(p0[0], p0[1], p0[2], p1[0], p1[1], p1[2], p2[0], p2[1], p2[2], p3[0], p3[1], p3[2]);
    for (let k = 0; k < 4; k++) { A.nor.push(nx, ny, nz); A.col.push(r, g, b); }
    A.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  function roofTri(A, p0, p1, p2, nx, ny, nz, r, g, b) {
    const base = A.pos.length / 3;
    A.pos.push(p0[0], p0[1], p0[2], p1[0], p1[1], p1[2], p2[0], p2[1], p2[2]);
    for (let k = 0; k < 3; k++) { A.nor.push(nx, ny, nz); A.col.push(r, g, b); }
    A.idx.push(base, base + 1, base + 2);
  }
  // 定向长方体（ux,uz 为长度方向单位向量；宽 hx 沿 U，高 hy，深 hz 沿 V），不含底面
  function roofBox(A, cx, cy, cz, ux, uz, hx, hy, hz, r, g, b) {
    const vx = -uz, vz = ux;
    const P = (sx, sy, sz) => [cx + sx * hx * ux + sz * hz * vx, cy + sy * hy, cz + sx * hx * uz + sz * hz * vz];
    roofQuad(A, P(1, -1, 1), P(1, -1, -1), P(1, 1, -1), P(1, 1, 1), ux, 0, uz, r, g, b);          // +U
    roofQuad(A, P(-1, -1, -1), P(-1, -1, 1), P(-1, 1, 1), P(-1, 1, -1), -ux, 0, -uz, r * 0.94, g * 0.94, b * 0.94); // -U
    roofQuad(A, P(-1, 1, 1), P(1, 1, 1), P(1, 1, -1), P(-1, 1, -1), 0, 1, 0, r * 1.04, g * 1.04, b * 1.04); // +Y
    roofQuad(A, P(-1, -1, 1), P(1, -1, 1), P(1, 1, 1), P(-1, 1, 1), vx, 0, vz, r * 0.97, g * 0.97, b * 0.97); // +V
    roofQuad(A, P(1, -1, -1), P(-1, -1, -1), P(-1, 1, -1), P(1, 1, -1), -vx, 0, -vz, r * 0.88, g * 0.88, b * 0.88); // -V
  }

  function newAcc() {
    return { pos: [], nor: [], uv: [], col: [], idx: [], fUv: [], fB: [], fTop: [], R: { pos: [], nor: [], col: [], idx: [] } };
  }

  // ---------- V4.0 B2b：建筑 tile 距离 LOD（远端 tile 用极简盒体 + 平/坡屋顶代理）----------
  // 阈值按相机到 tile 世界 AABB 的 3D 距离；阴影 pass 由 withShadowCasters() 临时恢复全量 caster，
  // 保证阴影内容与 B2a 逐像素一致（r128 相机/阴影共用 visible，需在 shadowMap.render 前后切换）。
  const LOD_DIST = 240;
  const LOD_MIN_BLD = 6;   // 仅 ≤5 栋的 5 个极稀疏 tile 不建 LOD（其余 78 tile 保留：高机位每 tile 2 次全量 draw 变 1 次 LOD）
  function lodEnabled() {
    if (typeof window !== 'undefined' && window.__ZG_LOD_OFF__ === 1) return false;
    try { if (typeof location !== 'undefined' && /[?&]lod=0(?:&|$)/.test(String(location.search || ''))) return false; } catch (e) { /* 非浏览器环境 */ }
    return true;
  }
  function newLodAcc() { return { pos: [], nor: [], col: [], uv: [], idx: [] }; }
  // 远景 LOD 专用共享材质：白底 + 4×4 窗格贴图 × 顶点色（墙面窗格与全量立面观感接近，屋顶取贴图留白处单色）；
  // 全图 83 个 LOD Mesh 共用 1 个材质/1 张 128² 贴图，不增加 draw call。
  let lodMat = null;
  function getLodMat() {
    if (lodMat) return lodMat;
    let tex = null;
    if (typeof document !== 'undefined') {
      const cv = document.createElement('canvas'); cv.width = 128; cv.height = 128;
      const ctx = cv.getContext('2d');
      ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, 128, 128);
      for (let gy = 0; gy < 4; gy++) for (let gx = 0; gx < 4; gx++) {
        const x = gx * 32, y = gy * 32;
        ctx.fillStyle = 'rgba(22,28,36,0.86)'; ctx.fillRect(x + 8, y + 7, 16, 16);
        ctx.fillStyle = 'rgba(255,255,255,0.16)'; ctx.fillRect(x + 9, y + 8, 6, 3);
        ctx.fillStyle = 'rgba(44,50,58,0.45)'; ctx.fillRect(x + 6, y + 24, 20, 2);
        ctx.fillStyle = 'rgba(60,66,74,0.28)'; ctx.fillRect(x + 15, y + 7, 2, 16);
      }
      tex = new THREE.CanvasTexture(cv);
      tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
      tex.anisotropy = 4;
    }
    lodMat = new THREE.MeshLambertMaterial({ vertexColors: true, map: tex });
    return lodMat;
  }
  function lodTri(L, a, b, c, nx, ny, nz, r, g, b0, ua, ub, uc) {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    const cx = uy * vz - uz * vy, cy = uz * vx - ux * vz, cz = ux * vy - uy * vx;
    let swap = false;
    if (cx * nx + cy * ny + cz * nz < 0) { const tmp = b; b = c; c = tmp; swap = true; }   // 正面朝向指定法线
    const base = L.pos.length / 3;
    L.pos.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
    for (let k = 0; k < 3; k++) { L.nor.push(nx, ny, nz); L.col.push(r, g, b0); }
    if (ua) {
      if (swap) L.uv.push(ua[0], ua[1], uc[0], uc[1], ub[0], ub[1]);
      else L.uv.push(ua[0], ua[1], ub[0], ub[1], uc[0], uc[1]);
    } else L.uv.push(0.015, 0.015, 0.015, 0.015, 0.015, 0.015);
    L.idx.push(base, base + 1, base + 2);
  }
  // C2 地形适应：建筑落地高程采样从「轮廓顶点 + 中心」扩到「顶点 + 边中点 + 中心→顶点 0.5 内点」，
  // 避免 10 m 高密地形在建筑轮廓内部隆起时楼体半埋；低侧仍由 skirt 基座补到最低采样点以下。
  function buildingTerrRange(b) {
    let tmin = 1e9, tmax = -1e9;
    const pts = b.pts, n = pts.length / 2;
    const take = (x, z) => { const tv = terrSample(x, z); if (tv < tmin) tmin = tv; if (tv > tmax) tmax = tv; };
    for (let i = 0; i < pts.length; i += 2) take(pts[i], pts[i + 1]);
    take(b.cx, b.cz);
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const x1 = pts[i * 2], z1 = pts[i * 2 + 1], x2 = pts[j * 2], z2 = pts[j * 2 + 1];
      take((x1 + x2) * 0.5, (z1 + z2) * 0.5);
      take((x1 + b.cx) * 0.5, (z1 + b.cz) * 0.5);
    }
    return { tmin, tmax };
  }
  function lodQuad(L, a, b, c, d, nx, ny, nz, r, g, b0, ua, ub, uc, ud) {
    lodTri(L, a, b, c, nx, ny, nz, r, g, b0, ua, ub, uc);
    lodTri(L, a, c, d, nx, ny, nz, r, g, b0, ua, uc, ud);
  }
  function emitBuildingLOD(b, L) {
    const h = effH(b);
    if (h < 0.5) return null;
    const { tmin, tmax } = buildingTerrRange(b);
    let by = tmax, skirt = tmax - tmin;
    if (b.baseY !== undefined && b.baseY > by) { skirt = b.baseY - tmin; by = b.baseY; }
    const yBase = by - skirt;   // 坡地补到最低角，避免远景露基座缝
    const c = b.color, cr = c[0] / 255, cg = c[1] / 255, cb = c[2] / 255;
    const rr = cr * 0.42 + 0.11, rg = cg * 0.42 + 0.11, rb = cb * 0.42 + 0.11;
    const start = L.idx.length;
    let cx, cz, hx, hz, ux, uz;
    if (b.isRect && b.ux !== undefined && b.hx0 > 0 && b.hz0 > 0) {
      cx = b.rcx; cz = b.rcz; hx = b.hx0; hz = b.hz0; ux = b.ux; uz = b.uz;
    } else {
      let minx = 1e9, maxx = -1e9, minz = 1e9, maxz = -1e9;
      const p = b.pts;
      for (let i = 0; i < p.length; i += 2) { if (p[i] < minx) minx = p[i]; if (p[i] > maxx) maxx = p[i]; if (p[i + 1] < minz) minz = p[i + 1]; if (p[i + 1] > maxz) maxz = p[i + 1]; }
      cx = (minx + maxx) / 2; cz = (minz + maxz) / 2; hx = (maxx - minx) / 2; hz = (maxz - minz) / 2; ux = 1; uz = 0;
    }
    if (!(hx > 0.4)) hx = 0.4;
    if (!(hz > 0.4)) hz = 0.4;
    const vx = -uz, vz = ux;
    const Pw = (u, y, v) => [cx + u * ux + v * vx, y, cz + u * uz + v * vz];
    const c00 = Pw(-hx, 0, -hz), c10 = Pw(hx, 0, -hz), c11 = Pw(hx, 0, hz), c01 = Pw(-hx, 0, hz);
    const ring = [c00, c10, c11, c01];
    const topY = by + h;
    const uScale = 1 / ((b.bayW || 3.6) * 4), vScale = 1 / ((b.floorH || 3.1) * 4);
    let acc = 0;
    for (let i = 0; i < 4; i++) {
      const p1 = ring[i], p2 = ring[(i + 1) % 4];
      const dx = p2[0] - p1[0], dz = p2[2] - p1[2];
      const len = Math.hypot(dx, dz) || 1;
      let nx = dz / len, nz = -dx / len;
      const mx = (p1[0] + p2[0]) / 2 - cx, mz = (p1[2] + p2[2]) / 2 - cz;
      if (nx * mx + nz * mz < 0) { nx = -nx; nz = -nz; }
      const u0 = acc * uScale, u1 = (acc + len) * uScale, v0 = -skirt * vScale, v1 = h * vScale;
      lodQuad(L, [p1[0], yBase, p1[2]], [p2[0], yBase, p2[2]], [p2[0], topY, p2[2]], [p1[0], topY, p1[2]], nx, 0, nz, cr * 0.98, cg * 0.98, cb * 0.98,
        [u0, v0], [u1, v0], [u1, v1], [u0, v1]);
      acc += len;
    }
    const pitchOK = b.isRect && b.alive && b.stage === 0 && h <= 19 && (b.style === 0 || b.style === 5) && b.hx0 > 4.2 && b.hz0 > 3.0;
    if (pitchOK) {
      const ex = hx + 0.45, ez = hz + 0.55, rh = clamp(hz * 0.26, 1.3, 3.4);
      const tt = hash01(b.rid * 4.13 + 0.9);
      let tr, tg, tb;
      if (tt < 0.6) { tr = 0.34; tg = 0.38; tb = 0.44; } else { tr = 0.58; tg = 0.33; tb = 0.25; }
      const wv = 0.9 + hash01(b.rid * 0.713 + 11 * 3.17) * 0.2;
      tr *= wv; tg *= wv; tb *= wv;
      const nl = Math.hypot(ez, rh) || 1;
      lodQuad(L, Pw(-ex, topY - 0.05, ez), Pw(ex, topY - 0.05, ez), Pw(ex, topY + rh, 0), Pw(-ex, topY + rh, 0), vx * rh / nl, ez / nl, vz * rh / nl, tr, tg, tb);
      lodQuad(L, Pw(ex, topY - 0.05, -ez), Pw(-ex, topY - 0.05, -ez), Pw(-ex, topY + rh, 0), Pw(ex, topY + rh, 0), -vx * rh / nl, ez / nl, -vz * rh / nl, tr * 0.93, tg * 0.93, tb * 0.93);
      lodTri(L, Pw(hx, topY, hz), Pw(hx, topY, -hz), Pw(hx, topY + rh * 0.98, 0), ux, 0, uz, cr * 0.9, cg * 0.9, cb * 0.9);
      lodTri(L, Pw(-hx, topY, -hz), Pw(-hx, topY, hz), Pw(-hx, topY + rh * 0.98, 0), -ux, 0, -uz, cr * 0.9, cg * 0.9, cb * 0.9);
    } else {
      lodQuad(L, [c00[0], topY, c00[2]], [c10[0], topY, c10[2]], [c11[0], topY, c11[2]], [c01[0], topY, c01[2]], 0, 1, 0, rr, rg, rb);
    }
    return { start, count: L.idx.length - start, tris: (L.idx.length - start) / 3, verts: 0 };
  }
  function buildLodGeo(L) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(L.pos, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(L.nor, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(L.col, 3));
    if (L.uv.length) geo.setAttribute('uv', new THREE.Float32BufferAttribute(L.uv, 2));
    geo.setIndex(L.idx);
    geo.computeBoundingSphere();
    return geo;
  }
  // 把单栋建筑写入累加器 A（facade 在 A.pos/fUv/fB/fTop/idx，屋顶在 A.R）；返回本栋索引/顶点增量。
  function emitBuilding(b, A) {
    const FULL_DETAIL = qProfile(getQuality()).roofDetail === 'full';   // V3.8.1: mid/low 省屋顶小构件（空调/通风器/脊兽），降三角面
    const pos = A.pos, nor = A.nor, uv = A.uv, col = A.col, idx = A.idx, fUv = A.fUv, fB = A.fB, fTop = A.fTop;
    const R = A.R;
    const fIdxStart = idx.length, rIdxStart = R.idx.length;
    const fVertStart = pos.length / 3, rVertStart = R.pos.length / 3;
    const pStart = pos.length, rStart = R.pos.length;
    const h = effH(b);
    if (h < 0.5) return null;
    {
      // 地形适配（C2）：轮廓顶点 + 边中点 + 中心内点取地面高程极值，楼体落在最高采样点上，低侧用基座（挡土裙脚）补到最低点以下
      const { tmin, tmax } = buildingTerrRange(b);
      let by = tmax, skirt = tmax - tmin;
      if (b.baseY !== undefined && b.baseY > by) { skirt = b.baseY - tmin; by = b.baseY; }   // V3.8.1 滨河堡坎：水掩膜削低处保持建筑基底高程 b.y
      const p = b.pts;
      const n = p.length / 2;
      const c = b.color;
      const cr = c[0] / 255, cg = c[1] / 255, cb = c[2] / 255;
      // 屋顶基础色
      const rr = cr * 0.62 + 0.22, rg = cg * 0.62 + 0.22, rb = cb * 0.62 + 0.22;
      // sides
      let acc = 0;
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        const x1 = p[i * 2], z1 = p[i * 2 + 1], x2 = p[j * 2], z2 = p[j * 2 + 1];
        const dx = x2 - x1, dz = z2 - z1;
        const len = Math.hypot(dx, dz);
        if (len < 0.05) continue;
        let nx = dz / len, nz = -dx / len;
        const mx = (x1 + x2) / 2 - b.cx, mz = (z1 + z2) / 2 - b.cz;
        if (nx * mx + nz * mz < 0) { nx = -nx; nz = -nz; }
        const base = pos.length / 3;
        pos.push(x1, 0, z1, x2, 0, z2, x2, h, z2, x1, h, z1);
        nor.push(nx, 0, nz, nx, 0, nz, nx, 0, nz, nx, 0, nz);
        const u0 = acc / 8, u1 = (acc + len) / 8;
        uv.push(u0, 0, u1, 0, u1, h / 6.4, u0, h / 6.4);
        // 程序化立面参数：aUv = 沿墙米数 / 高度米数；aB = seed, style, floorH, bayW
        fUv.push(acc, 0, acc + len, 0, acc + len, h, acc, h);
        for (let k = 0; k < 4; k++) {
          fB.push(b.seed, b.style, b.floorH, b.bayW);
          fTop.push(h);
        }
        col.push(cr, cg, cb, cr, cg, cb, cr, cg, cb, cr, cg, cb);
        idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
        acc += len;
      }
      // ---- 屋顶：矩形足印的低层住宅/公建做坡屋顶（川南灰瓦/红瓦），其余平屋顶 ----
      const hsh = (k) => hash01(b.rid * 0.713 + k * 3.17);
      const pitchOK = b.isRect && b.alive && b.stage === 0 && h <= 19 && (b.style === 0 || b.style === 5) && b.hx0 > 4.2 && b.hz0 > 3.0;
      if (pitchOK) {
        const ux = b.ux, uz = b.uz, vx = -uz, vz = ux;
        const cx = b.rcx, cz = b.rcz;
        const ex = b.hx0 + 0.45, ez = b.hz0 + 0.55;
        const rh = clamp(b.hz0 * 0.26, 1.3, 3.4);
        const tt = hash01(b.rid * 4.13 + 0.9);
        let tr, tg, tb;
        if (tt < 0.6) { tr = 0.34; tg = 0.38; tb = 0.44; } else { tr = 0.58; tg = 0.33; tb = 0.25; } // 青灰瓦 / 红瓦
        const wv = 0.9 + hsh(11) * 0.2;
        tr *= wv; tg *= wv; tb *= wv;
        const Pw = (u, y, v) => [cx + u * ux + v * vx, y, cz + u * uz + v * vz];
        // 两片坡面（含出檐）
        let nl = Math.hypot(ez, rh) || 1;
        roofQuad(R, Pw(-ex, h - 0.05, ez), Pw(ex, h - 0.05, ez), Pw(ex, h + rh, 0), Pw(-ex, h + rh, 0), vx * ez / nl, rh / nl, vz * ez / nl, tr, tg, tb);
        roofQuad(R, Pw(ex, h - 0.05, -ez), Pw(-ex, h - 0.05, -ez), Pw(-ex, h + rh, 0), Pw(ex, h + rh, 0), -vx * ez / nl, rh / nl, -vz * ez / nl, tr * 0.93, tg * 0.93, tb * 0.93);
        // 两端山墙
        roofTri(R, Pw(b.hx0, h, b.hz0), Pw(b.hx0, h, -b.hz0), Pw(b.hx0, h + rh * 0.98, 0), ux, 0, uz, cr * 0.9, cg * 0.9, cb * 0.9);
        roofTri(R, Pw(-b.hx0, h, -b.hz0), Pw(-b.hx0, h, b.hz0), Pw(-b.hx0, h + rh * 0.98, 0), -ux, 0, -uz, cr * 0.9, cg * 0.9, cb * 0.9);
        // 屋脊
        roofBox(R, cx, h + rh + 0.12, cz, ux, uz, ex, 0.15, 0.2, tr * 1.18, tg * 1.18, tb * 1.18);
        // 阳台式老虎窗/烟囱：屋脊两端小脊兽
        if (FULL_DETAIL) for (const s of [-1, 1]) {
          const e = Pw(s * (ex - 0.35), h + rh + 0.35, 0);
          roofBox(R, e[0], e[1], e[2], ux, uz, 0.22, 0.35, 0.22, tr * 1.25, tg * 1.25, tb * 1.25);
        }
      } else {
        // 平屋顶（原地形三角化）
        const contour = [];
        for (let i = 0; i < p.length; i += 2) contour.push(new THREE.Vector2(p[i], p[i + 1]));
        let faces = null;
        try { faces = THREE.ShapeUtils.triangulateShape(contour, []); } catch (e) { faces = null; }
        const rb0 = R.pos.length / 3;
        for (let i = 0; i < p.length; i += 2) { R.pos.push(p[i], h, p[i + 1]); R.nor.push(0, 1, 0); R.col.push(rr, rg, rb); }
        if (faces && faces.length) {
          for (const f of faces) {
            const a = f[0], bb = f[1], d = f[2];
            const ax = p[a * 2], az = p[a * 2 + 1], bx = p[bb * 2], bz = p[bb * 2 + 1], cx2 = p[d * 2], cz2 = p[d * 2 + 1];
            const cross = (bx - ax) * (cz2 - az) - (bz - az) * (cx2 - ax);
            if (cross > 0) R.idx.push(rb0 + a, rb0 + bb, rb0 + d); else R.idx.push(rb0 + a, rb0 + d, rb0 + bb);
          }
        } else {
          R.pos.push(b.cx, h, b.cz); R.nor.push(0, 1, 0); R.col.push(rr, rg, rb);
          const cc = rb0 + n;
          for (let i = 0; i < n; i++) { const j = (i + 1) % n; R.idx.push(rb0 + j, rb0 + i, cc); }
        }
      }
      // ---- 屋顶附属物（女儿墙 / 楼梯间 / 水箱 / 空调 / 广告牌 / 排风 / 高楼收分塔冠）----
      if (b.isRect && !pitchOK) {
        const ux = b.ux, uz = b.uz, vx = -uz, vz = ux;
        const cx = b.rcx, cz = b.rcz, hx0 = b.hx0, hz0 = b.hz0;
        const Pc = (du, dv) => [cx + du * ux + dv * vx, cz + du * uz + dv * vz];
        const wallR = cr * 0.86 + 0.03, wallG = cg * 0.86 + 0.03, wallB = cb * 0.86 + 0.03;
        const st = b.style;
        const tall = h >= 36;
        // 女儿墙
        if (b.stage === 0 && h >= 5 && !tall) {
          const ph = 0.5 + hsh(1) * 0.5, pc = 0.82 + hsh(8) * 0.12;
          const pr = wallR * pc, pg = wallG * pc, pb = wallB * pc;
          const hxw = hx0 - 0.16, hzw = hz0 - 0.16;
          if (hxw > 1 && hzw > 1) {
            let cc = Pc(0, hzw); roofBox(R, cc[0], h + ph / 2, cc[1], ux, uz, hx0, ph / 2, 0.15, pr, pg, pb);
            cc = Pc(0, -hzw); roofBox(R, cc[0], h + ph / 2, cc[1], ux, uz, hx0, ph / 2, 0.15, pr, pg, pb);
            cc = Pc(hxw, 0); roofBox(R, cc[0], h + ph / 2, cc[1], ux, uz, 0.15, ph / 2, hz0 - 0.3, pr, pg, pb);
            cc = Pc(-hxw, 0); roofBox(R, cc[0], h + ph / 2, cc[1], ux, uz, 0.15, ph / 2, hz0 - 0.3, pr, pg, pb);
          }
        }
        // 高楼收分塔冠 + 桅杆
        if (tall && b.stage === 0) {
          const tH = 2.2 + hsh(2) * 3.2;
          const kx = 0.56 + hsh(3) * 0.12, kz = 0.56 + hsh(4) * 0.12;
          const tw = 0.86, tg = 0.88, tb = 0.9;
          roofBox(R, cx, h + tH / 2, cz, ux, uz, hx0 * kx, tH / 2, hz0 * kz, cr * tw, cg * tg, cb * tb);
          // 塔冠顶部亮边（玻璃幕墙感）
          roofBox(R, cx, h + tH + 0.25, cz, ux, uz, hx0 * kx * 1.04, 0.3, hz0 * kz * 1.04, 0.55, 0.68, 0.8);
          if (h >= 52) {
            const mh = 4 + hsh(5) * 5;
            roofBox(R, cx, h + tH + mh / 2, cz, ux, uz, 0.28, mh / 2, 0.28, 0.86, 0.88, 0.9);
            roofBox(R, cx, h + tH + mh, cz, ux, uz, 0.5, 0.35, 0.5, 0.86, 0.26, 0.2);
          }
          // 设备层小体块
          const sp = Pc((hsh(6) - 0.5) * hx0 * 0.5, (hsh(7) - 0.5) * hz0 * 0.5);
          roofBox(R, sp[0], h + 1.3, sp[1], ux, uz, 2.2, 1.3, 1.6, wallR * 0.9, wallG * 0.9, wallB * 0.9);
        } else if (b.stage === 0) {
          if (st === 0 || st === 1 || st === 5) {
            // 楼梯间出屋面
            if (h >= 8 && hx0 > 5 && hz0 > 4.2) {
              const du = (hsh(2) - 0.5) * hx0 * 0.8, dv = (hsh(3) - 0.5) * hz0 * 0.6;
              const sw = Math.min(1.9 + hsh(4) * 1.2, hx0 * 0.5), sd = Math.min(1.7 + hsh(5) * 0.8, hz0 * 0.5), sh = 1.9 + hsh(6) * 0.9;
              const cc = Pc(du, dv);
              roofBox(R, cc[0], h + sh / 2, cc[1], ux, uz, sw, sh / 2, sd, wallR, wallG, wallB);
              roofBox(R, cc[0], h + sh + 0.12, cc[1], ux, uz, sw + 0.3, 0.14, sd + 0.3, rr * 0.92, rg * 0.92, rb * 0.92);
            }
            // 屋顶水箱（不锈钢/蓝桶）
            if (h >= 9 && hsh(7) > 0.42 && hz0 > 4) {
              const du = (hsh(9) - 0.5) * hx0 * 1.1, dv = (hsh(10) - 0.5) * hz0 * 0.6;
              const cc = Pc(du, dv);
              const blue = hsh(12) > 0.55;
              const tR = blue ? 0.36 : 0.68, tG = blue ? 0.52 : 0.71, tB = blue ? 0.70 : 0.74;
              roofBox(R, cc[0], h + 0.5, cc[1], ux, uz, 1.25, 0.22, 1.25, 0.3, 0.32, 0.34);
              roofBox(R, cc[0], h + 1.55, cc[1], ux, uz, 1.05, 0.85, 1.05, tR, tG, tB);
            }
            // 空调外机 / 太阳能热水器
            const nAc = FULL_DETAIL ? 1 + Math.floor(hsh(13) * 2.4) : 0;
            for (let k = 0; k < nAc; k++) {
              const du = (hsh(20 + k * 5) - 0.5) * (hx0 * 1.6), dv = (hsh(21 + k * 5) - 0.5) * (hz0 * 1.4);
              if (Math.abs(du) > hx0 - 0.8 || Math.abs(dv) > hz0 - 0.8) continue;
              const cc = Pc(du, dv);
              roofBox(R, cc[0], h + 0.42, cc[1], ux, uz, 0.62, 0.36, 0.45, 0.72, 0.74, 0.76);
            }
          } else if (st === 2 || st === 3) {
            // 商业/办公：屋顶广告牌
            if (!tall && hsh(2) > 0.35 && hx0 > 6.5 && b.stage === 0) {
              const colPick = hsh(3);
              let bR = 0.85, bG = 0.25, bB = 0.2;
              if (colPick > 0.75) { bR = 0.16; bG = 0.45; bB = 0.82; } else if (colPick > 0.5) { bR = 0.93; bG = 0.74; bB = 0.22; } else if (colPick > 0.25) { bR = 0.16; bG = 0.62; bB = 0.48; }
              const bw = Math.min(5.2, hx0 * 0.8), bh = 1.5 + hsh(4) * 1.1;
              const dv = (hsh(5) > 0.5 ? 1 : -1) * (hz0 - 1.6);
              const cc = Pc(0, dv);
              roofBox(R, cc[0], h + 1.1 + bh / 2, cc[1], ux, uz, bw, bh / 2, 0.14, bR, bG, bB);
              roofBox(R, cc[0], h + 1.1 + bh / 2, cc[1], ux, uz, bw * 0.78, bh * 0.3, 0.18, 0.95, 0.93, 0.86);
              for (const s of [-1, 1]) {
                const pc = Pc(s * bw * 0.62, dv);
                roofBox(R, pc[0], h + 0.62, pc[1], ux, uz, 0.14, 0.62, 0.14, 0.3, 0.32, 0.35);
              }
            }
            // 空调机组
            const nAc = 2 + Math.floor(hsh(6) * 2);
            for (let k = 0; k < nAc; k++) {
              const du = (hsh(30 + k * 5) - 0.5) * (hx0 * 1.55), dv = (hsh(31 + k * 5) - 0.5) * (hz0 * 1.3);
              if (Math.abs(du) > hx0 - 1.2 || Math.abs(dv) > hz0 - 1.0) continue;
              const cc = Pc(du, dv);
              roofBox(R, cc[0], h + 0.55, cc[1], ux, uz, 1.0, 0.5, 0.8, 0.63, 0.66, 0.69);
            }
          } else if (st === 4) {
            // 工业厂房：屋顶通风器 + 风管
            const nV = FULL_DETAIL ? 2 + Math.floor(hsh(2) * 2.5) : 0;
            for (let k = 0; k < nV; k++) {
              const du = ((k + 0.5) / nV - 0.5) * hx0 * 1.5, dv = (hsh(40 + k) - 0.5) * hz0 * 0.8;
              const cc = Pc(du, dv);
              roofBox(R, cc[0], h + 0.55, cc[1], ux, uz, 0.75, 0.55, 0.75, 0.58, 0.62, 0.66);
              roofBox(R, cc[0], h + 1.22, cc[1], ux, uz, 0.95, 0.12, 0.95, 0.42, 0.45, 0.48);
            }
            const cc = Pc((hsh(3) - 0.5) * hx0 * 0.7, (hsh(4) - 0.5) * hz0 * 0.5);
            roofBox(R, cc[0], h + 1.0, cc[1], ux, uz, 2.2, 1.0, 1.5, 0.55, 0.58, 0.6);
          }
        }
      }
      // 基座裙脚：坡地建筑（by>0.25 或轮廓高差>0.4）加一圈混凝土基座，避免悬空/露缝
      if (b.isRect && (by > 0.25 || skirt > 0.4)) {
        const ux0 = b.ux, uz0 = b.uz, vx0 = -uz0, vz0 = ux0;
        const sk = skirt + 2.2, top0 = 0.45;
        // 砖石基座（比外墙略深），从 by-sk 一直到 by+top0，坐标相对 by
        roofBox(R, b.rcx, (top0 - sk) / 2, b.rcz, ux0, uz0, b.hx0 + 0.28, (sk + top0) / 2, b.hz0 + 0.28, 0.36, 0.34, 0.31);
      }
      // 把本栋建筑的所有顶点（立面 + 屋顶）抬到所在地面高程
      if (by !== 0) {
        for (let k = pStart + 1; k < pos.length; k += 3) pos[k] += by;
        for (let k = rStart + 1; k < R.pos.length; k += 3) R.pos[k] += by;
      }
    }
    return {
      facadeTris: (idx.length - fIdxStart) / 3,
      roofTris: (R.idx.length - rIdxStart) / 3,
      facadeVerts: pos.length / 3 - fVertStart,
      roofVerts: R.pos.length / 3 - rVertStart,
      facadeIdx: idx.length - fIdxStart,
      roofIdx: R.idx.length - rIdxStart,
    };
  }

  // 合并累加器 A 为双 group BufferGeometry（仅 overlay / 旧调用；基础静态几何走 buildBaseGeo 拆两 mesh 以保材质）
  function combineAcc(A) {
    const pos = A.pos, nor = A.nor, uv = A.uv, col = A.col, idx = A.idx, fUv = A.fUv, fB = A.fB, fTop = A.fTop, R = A.R;
    const geo = new THREE.BufferGeometry();
    const rpos = R.pos, rnor = R.nor, rcol = R.col, ridx = R.idx;
    const allPos = rpos.length ? pos.concat(rpos) : pos;
    const allNor = rnor.length ? nor.concat(rnor) : nor;
    const allCol = rcol.length ? col.concat(rcol) : col;
    geo.setAttribute('position', new THREE.Float32BufferAttribute(allPos, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(allNor, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(allCol, 3));
    const roofVerts = rpos.length / 3;
    geo.setAttribute('aUv', new THREE.Float32BufferAttribute(fUv.concat(new Float32Array(roofVerts * 2)), 2));
    geo.setAttribute('aB', new THREE.Float32BufferAttribute(fB.concat(new Float32Array(roofVerts * 4)), 4));
    geo.setAttribute('aTop', new THREE.Float32BufferAttribute(fTop.concat(new Float32Array(roofVerts)), 1));
    if (rpos.length) {
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv.concat(new Float32Array(roofVerts * 2)), 2));
      const totalIdx = [];
      for (const i of idx) totalIdx.push(i);
      const offset = pos.length / 3;
      for (const i of ridx) totalIdx.push(i + offset);
      geo.setIndex(totalIdx);
      geo.addGroup(0, idx.length, 0);
      geo.addGroup(idx.length, ridx.length, 1);
    } else {
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      geo.setIndex(idx);
      geo.addGroup(0, idx.length, 0);
    }
    geo.computeBoundingSphere();
    return geo;
  }

  function buildClusterGeometry(cl, opts) {
    const onlyDamaged = !!(opts && opts.onlyDamaged);
    const A = newAcc();
    for (const bi of cl.ids) {
      const b = buildings[bi];
      if (!b || !b.alive) continue;
      if (onlyDamaged && b.stage === 0) continue;
      emitBuilding(b, A);
    }
    return combineAcc(A);
  }

  // 基础静态几何：按 tile（TILE_CELLS × 72 m）合并，使全部 9,735 栋建筑仅 ~2×N tile 个 draw call；
  // 每栋在原 index buffer 占连续区间，损坏/重建时只在原处清零/恢复区间并局部 updateRange 上传，另建 72 m cell overlay。
  const baseTiles = [];
  const hiddenBld = new Set();
  let baseFacadeTris = 0, baseRoofTris = 0, baseLodTris = 0, lodActiveCount = 0;

  function buildBaseGeo(A, name) {
    let facadeGeo = null, roofGeo = null;
    if (A.pos.length) {
      facadeGeo = new THREE.BufferGeometry();
      facadeGeo.setAttribute('position', new THREE.Float32BufferAttribute(A.pos, 3));
      facadeGeo.setAttribute('normal', new THREE.Float32BufferAttribute(A.nor, 3));
      facadeGeo.setAttribute('color', new THREE.Float32BufferAttribute(A.col, 3));
      facadeGeo.setAttribute('uv', new THREE.Float32BufferAttribute(A.uv, 2));
      facadeGeo.setAttribute('aUv', new THREE.Float32BufferAttribute(A.fUv, 2));
      facadeGeo.setAttribute('aB', new THREE.Float32BufferAttribute(A.fB, 4));
      facadeGeo.setAttribute('aTop', new THREE.Float32BufferAttribute(A.fTop, 1));
      facadeGeo.setIndex(A.idx);
      facadeGeo.computeBoundingSphere();
    }
    if (A.R.pos.length) {
      roofGeo = new THREE.BufferGeometry();
      roofGeo.setAttribute('position', new THREE.Float32BufferAttribute(A.R.pos, 3));
      roofGeo.setAttribute('normal', new THREE.Float32BufferAttribute(A.R.nor, 3));
      roofGeo.setAttribute('color', new THREE.Float32BufferAttribute(A.R.col, 3));
      roofGeo.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(A.R.pos.length / 3 * 2), 2));
      roofGeo.setIndex(A.R.idx);
      roofGeo.computeBoundingSphere();
    }
    return { facadeGeo, roofGeo };
  }

  function makeBaseMesh(geo, mat, name) {
    if (!geo) return null;
    const m = new THREE.Mesh(geo, mat);
    m.frustumCulled = true;
    m.castShadow = true; m.receiveShadow = true;
    m.name = name;
    getScene().add(m);
    return m;
  }

  function clearBaseTiles() {
    const scene = getScene();
    for (const tile of baseTiles) {
      for (const m of [tile.facadeMesh, tile.roofMesh, tile.lodMesh]) {
        if (m) { scene.remove(m); m.geometry.dispose(); }
      }
    }
    baseTiles.length = 0;
    baseFacadeTris = baseRoofTris = baseLodTris = 0;
    lodActiveCount = 0;
    for (const b of buildings) b._lod = null;
  }

  function buildAllBuildings() {
    clearBaseTiles();
    hiddenBld.clear();
    baseFacadeTris = baseRoofTris = baseLodTris = 0;
    for (const b of buildings) { b._base = null; b._lod = null; }
    for (const cl of clusters.values()) {
      if (cl.mesh) { getScene().remove(cl.mesh); cl.mesh.geometry.dispose(); cl.mesh = null; }
    }
    dirtyClusters.clear();
    if (spatialIndex) spatialIndex.reset();
    const tileCells = new Map();
    for (const [ck, cl] of clusters) {
      const parts = ck.split(',');
      const gx = +parts[0], gz = +parts[1];
      const tx = Math.floor(gx / TILE_CELLS), tz = Math.floor(gz / TILE_CELLS);
      const tk = tx + ',' + tz;
      let tc = tileCells.get(tk);
      if (!tc) { tc = { tx, tz, cells: [] }; tileCells.set(tk, tc); }
      tc.cells.push({ gx, gz, cl });
    }
    const tileKeys = Array.from(tileCells.keys()).sort((a, b) => {
      const A = a.split(',').map(Number), B = b.split(',').map(Number);
      return A[1] - B[1] || A[0] - B[0];
    });
    for (const tk of tileKeys) {
      const tc = tileCells.get(tk);
      tc.cells.sort((a, b) => a.gz - b.gz || a.gx - b.gx);
      const A = newAcc();
      const L = newLodAcc();
      const tile = {
        key: tk, facadeMesh: null, roofMesh: null, lodMesh: null, lodBox: null, lodActive: false,
        fDirtyLo: Infinity, fDirtyHi: -1, rDirtyLo: Infinity, rDirtyHi: -1, lDirtyLo: Infinity, lDirtyHi: -1,
      };
      let ft = 0, rt = 0, lt = 0;
      let tileBldN = 0;
      for (const cell of tc.cells) for (const bi of cell.cl.ids) { const bb = buildings[bi]; if (bb && bb.alive) tileBldN++; }
      const useLod = tileBldN >= LOD_MIN_BLD;
      for (const cell of tc.cells) {
        for (const bi of cell.cl.ids) {
          const b = buildings[bi];
          if (!b || !b.alive) continue;
          const fStart = A.idx.length, rStart = A.R.idx.length;
          const rec = emitBuilding(b, A);
          if (!rec) continue;
          b._base = {
            tile, fStart, fCount: rec.facadeIdx, rStart, rCount: rec.roofIdx,
            fBackup: A.idx.slice(fStart, fStart + rec.facadeIdx),
            rBackup: A.R.idx.slice(rStart, rStart + rec.roofIdx),
            hidden: false,
          };
          if (useLod) {
            const lrec = emitBuildingLOD(b, L);
            if (lrec) {
              b._lod = { tile, start: lrec.start, count: lrec.count, backup: L.idx.slice(lrec.start, lrec.start + lrec.count) };
              lt += lrec.tris;
            }
          }
          ft += rec.facadeTris; rt += rec.roofTris;
          if (spatialIndex) spatialIndex.addBuilding(cell.gx, cell.gz, { tris: rec.facadeTris + rec.roofTris, facadeTris: rec.facadeTris, roofTris: rec.roofTris, verts: rec.facadeVerts + rec.roofVerts });
        }
      }
      if (!A.pos.length && !A.R.pos.length) continue;
      const g = buildBaseGeo(A, tk);
      tile.facadeMesh = makeBaseMesh(g.facadeGeo, getFacadeMat(), 'bldBase:facade:' + tk);
      tile.roofMesh = makeBaseMesh(g.roofGeo, getRoofMat(), 'bldBase:roof:' + tk);
      if (tile.facadeMesh) tile.facadeMesh.userData.zgFrustumTag = 'bldBase';
      if (tile.roofMesh) tile.roofMesh.userData.zgFrustumTag = 'bldBase';
      // 世界 AABB（仅用于距离 LOD；用全量几何，避免 LOD 几何与全量包围盒微差影响切换）
      let box = null;
      for (const gg of [g.facadeGeo, g.roofGeo]) {
        if (!gg) continue;
        gg.computeBoundingBox();
        box = box ? box.union(gg.boundingBox) : gg.boundingBox.clone();
      }
      tile.lodBox = box;
      if (L.pos.length) {
        const lg = buildLodGeo(L);
        const lm = new THREE.Mesh(lg, getLodMat());
        lm.frustumCulled = true; lm.castShadow = false; lm.receiveShadow = true; lm.visible = false;
        lm.name = 'bldLod:' + tk;
        lm.userData.zgFrustumTag = 'bldLod';
        getScene().add(lm);
        tile.lodMesh = lm;
      }
      baseTiles.push(tile);
      baseFacadeTris += ft; baseRoofTris += rt; baseLodTris += lt;
    }
  }

  function markTileDirty(tile, attr, lo, hi) {
    if (attr === 'f') { if (lo < tile.fDirtyLo) tile.fDirtyLo = lo; if (hi > tile.fDirtyHi) tile.fDirtyHi = hi; }
    else if (attr === 'l') { if (lo < tile.lDirtyLo) tile.lDirtyLo = lo; if (hi > tile.lDirtyHi) tile.lDirtyHi = hi; }
    else { if (lo < tile.rDirtyLo) tile.rDirtyLo = lo; if (hi > tile.rDirtyHi) tile.rDirtyHi = hi; }
  }
  function flushBaseUpdates() {
    for (const tile of baseTiles) {
      for (const kind of ['f', 'r', 'l']) {
        const lo = kind === 'f' ? tile.fDirtyLo : kind === 'r' ? tile.rDirtyLo : tile.lDirtyLo;
        const hi = kind === 'f' ? tile.fDirtyHi : kind === 'r' ? tile.rDirtyHi : tile.lDirtyHi;
        if (hi < lo) continue;
        const mesh = kind === 'f' ? tile.facadeMesh : kind === 'r' ? tile.roofMesh : tile.lodMesh;
        if (mesh) {
          const attr = mesh.geometry.index;
          attr.clearUpdateRanges();
          attr.addUpdateRange(lo, hi - lo + 1);
          attr.needsUpdate = true;
        }
        if (kind === 'f') { tile.fDirtyLo = Infinity; tile.fDirtyHi = -1; }
        else if (kind === 'r') { tile.rDirtyLo = Infinity; tile.rDirtyHi = -1; }
        else { tile.lDirtyLo = Infinity; tile.lDirtyHi = -1; }
      }
    }
  }
  function hideBuilding(b) {
    const base = b && b._base;
    if (!base || base.hidden) return;
    const fArr = base.tile.facadeMesh && base.tile.facadeMesh.geometry.index.array;
    const rArr = base.tile.roofMesh && base.tile.roofMesh.geometry.index.array;
    const lArr = base.tile.lodMesh && base.tile.lodMesh.geometry.index.array;
    if (fArr && base.fCount) {
      fArr.fill(0, base.fStart, base.fStart + base.fCount);
      markTileDirty(base.tile, 'f', base.fStart, base.fStart + base.fCount - 1);
    }
    if (rArr && base.rCount) {
      rArr.fill(0, base.rStart, base.rStart + base.rCount);
      markTileDirty(base.tile, 'r', base.rStart, base.rStart + base.rCount - 1);
    }
    const lb = b._lod;
    if (lArr && lb && lb.count) {
      lArr.fill(0, lb.start, lb.start + lb.count);
      markTileDirty(base.tile, 'l', lb.start, lb.start + lb.count - 1);
    }
    base.hidden = true;
    hiddenBld.add(b);
  }
  function restoreBuilding(b) {
    const base = b && b._base;
    if (!base || !base.hidden) return;
    const fArr = base.tile.facadeMesh && base.tile.facadeMesh.geometry.index.array;
    const rArr = base.tile.roofMesh && base.tile.roofMesh.geometry.index.array;
    const lArr = base.tile.lodMesh && base.tile.lodMesh.geometry.index.array;
    if (fArr && base.fCount) {
      fArr.set(base.fBackup, base.fStart);
      markTileDirty(base.tile, 'f', base.fStart, base.fStart + base.fCount - 1);
    }
    if (rArr && base.rCount) {
      rArr.set(base.rBackup, base.rStart);
      markTileDirty(base.tile, 'r', base.rStart, base.rStart + base.rCount - 1);
    }
    const lb = b._lod;
    if (lArr && lb && lb.count) {
      lArr.set(lb.backup, lb.start);
      markTileDirty(base.tile, 'l', lb.start, lb.start + lb.count - 1);
    }
    base.hidden = false;
    hiddenBld.delete(b);
  }

  function buildClusterMesh(cl) {
    const scene = getScene();
    for (const bi of cl.ids) {
      const b = buildings[bi];
      if (!b) continue;
      const pristine = b.alive && b.stage === 0;
      if (pristine) { if (b._base && b._base.hidden) restoreBuilding(b); }
      else { if (b._base && !b._base.hidden) hideBuilding(b); }
    }
    flushBaseUpdates();
    if (cl.mesh) { scene.remove(cl.mesh); cl.mesh.geometry.dispose(); cl.mesh = null; }
    const geo = buildClusterGeometry(cl, { onlyDamaged: true });
    if (!geo.attributes.position.count) { geo.dispose(); return; }
    const mesh = new THREE.Mesh(geo, [getFacadeMat(), getRoofMat()]);
    mesh.frustumCulled = true;
    mesh.castShadow = true; mesh.receiveShadow = true;
    mesh.name = 'bldOverlay:' + cl.key;
    cl.mesh = mesh;
    scene.add(mesh);
  }

  function resetBuildingBatches() {
    for (const b of Array.from(hiddenBld)) restoreBuilding(b);
    flushBaseUpdates();
    const scene = getScene();
    for (const cl of clusters.values()) {
      if (cl.mesh) { scene.remove(cl.mesh); cl.mesh.geometry.dispose(); cl.mesh = null; }
    }
    dirtyClusters.clear();
  }

  function markClusterDirty(b) {
    const ck = `${Math.floor(b.cx / BUILD_CELL)},${Math.floor(b.cz / BUILD_CELL)}`;
    const cl = clusters.get(ck);
    if (cl) dirtyClusters.add(cl);
  }
  function flushDirtyClusters(maxN) {
    let n = 0;
    for (const cl of dirtyClusters) {
      buildClusterMesh(cl);
      dirtyClusters.delete(cl);
      if (++n >= maxN) break;
    }
  }

  // V4.0 B2b：逐帧按相机位置切换 tile 全量 / LOD（仅主 pass；阴影 pass 由 withShadowCasters 临时恢复全量 caster）
  function updateBuildingLOD(camera) {
    if (!camera || !camera.position) return;
    const cp = camera.position;
    const on = lodEnabled();
    const lim2 = LOD_DIST * LOD_DIST;
    let active = 0;
    for (const tile of baseTiles) {
      let use = false;
      if (on && tile.lodBox && tile.lodMesh) {
        const b = tile.lodBox;
        let dx = 0, dy = 0, dz = 0;
        if (cp.x < b.min.x) dx = b.min.x - cp.x; else if (cp.x > b.max.x) dx = cp.x - b.max.x;
        if (cp.y < b.min.y) dy = b.min.y - cp.y; else if (cp.y > b.max.y) dy = cp.y - b.max.y;
        if (cp.z < b.min.z) dz = b.min.z - cp.z; else if (cp.z > b.max.z) dz = cp.z - b.max.z;
        use = dx * dx + dy * dy + dz * dz > lim2;
      }
      if (tile.lodActive !== use) {
        tile.lodActive = use;
        if (tile.facadeMesh) tile.facadeMesh.visible = !use;
        if (tile.roofMesh) tile.roofMesh.visible = !use;
        if (tile.lodMesh) tile.lodMesh.visible = use;
      }
      if (tile.lodActive) active++;
    }
    lodActiveCount = active;
  }
  // 阴影 pass 前恢复全量建筑 caster（visible=true），shadow pass 后还原主 pass 的 LOD 可见性；
  // 保证 B2b 前后阴影内容完全一致（r128 阴影与主 pass 共用 visible）。
  function withShadowCasters(fn) {
    if (!lodActiveCount) return fn();
    let restored = 0;
    for (const tile of baseTiles) {
      if (!tile.lodActive) continue;
      if (tile.facadeMesh) { tile.facadeMesh.visible = true; restored++; }
      if (tile.roofMesh) { tile.roofMesh.visible = true; restored++; }
    }
    try { return fn(); } finally {
      if (restored) {
        for (const tile of baseTiles) {
          if (!tile.lodActive) continue;
          if (tile.facadeMesh) tile.facadeMesh.visible = false;
          if (tile.roofMesh) tile.roofMesh.visible = false;
          if (tile.lodMesh) tile.lodMesh.visible = true;
        }
      }
    }
  }
  function buildingLodStats() {
    return {
      enabled: lodEnabled(), dist: LOD_DIST, tiles: baseTiles.length,
      lodMeshes: baseTiles.reduce((n, t) => n + (t.lodMesh ? 1 : 0), 0),
      active: lodActiveCount, lodTris: baseLodTris, fullTris: baseFacadeTris + baseRoofTris,
    };
  }

  function clusterStats() {
    let overlays = 0, overlayTris = 0;
    for (const cl of clusters.values()) {
      if (cl.mesh) {
        overlays++;
        const idx = cl.mesh.geometry.index;
        overlayTris += idx ? idx.count / 3 : 0;
      }
    }
    return {
      cellSize: BUILD_CELL,
      tileCells: TILE_CELLS,
      tileSize: BUILD_CELL * TILE_CELLS,
      buildingCells: clusters.size,
      baseTiles: baseTiles.length,
      baseMeshes: baseTiles.reduce((n, t) => n + (t.facadeMesh ? 1 : 0) + (t.roofMesh ? 1 : 0), 0),
      baseFacadeTris,
      baseRoofTris,
      baseTris: baseFacadeTris + baseRoofTris,
      lodTris: baseLodTris,
      lodMeshes: baseTiles.reduce((n, t) => n + (t.lodMesh ? 1 : 0), 0),
      lodActive: lodActiveCount,
      hiddenBuildings: hiddenBld.size,
      overlayMeshes: overlays,
      overlayTris,
      dirtyCells: dirtyClusters.size,
    };
  }

  return {
    buildClusterGeometry, buildAllBuildings, buildClusterMesh, resetBuildingBatches, markClusterDirty, flushDirtyClusters,
    clusterStats, updateBuildingLOD, withShadowCasters, buildingLodStats, lodEnabled,
  };
}
