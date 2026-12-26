// V4.0 A1 模块拆分 · terrain/surface：地表基础几何构建器（ribbon / 非共形贴地多边形）
// 从 src/game.js 迁出；裁剪工具与 pushQuad 统一复用 core/geom，运行期依赖通过 deps 注入（THREE/TERR/QUALITY 等）。
import { simplifyPolyline, clipAxis, clipDiag, pushQuad } from '../core/geom.js';
import { forEachTerrainCell } from '../core/terrain.js';

  // C5：道路纵断面约束传播（输入真实高程场）：沿程中心线高程先移动平均，再按最大纵坡限幅，
  // 回写为相对原始地形的纵向偏移（限幅 ±0.35 m，保持横向贴地共形，不破坏路口/桥头衔接）。
  function buildProfileDelta(p, terrSample) {
    const nv = p.length >> 1;
    if (nv < 3) return null;
    const cum = new Float32Array(nv), raw = new Float32Array(nv), sm = new Float32Array(nv);
    for (let i = 0; i < nv; i++) {
      raw[i] = terrSample(p[i * 2], p[i * 2 + 1]);
      cum[i] = i ? cum[i - 1] + Math.hypot(p[i * 2] - p[i * 2 - 2], p[i * 2 + 1] - p[i * 2 - 1]) : 0;
    }
    sm.set(raw);
    for (let pass = 0; pass < 2; pass++) {
      const tmp = new Float32Array(sm);
      for (let i = 1; i < nv - 1; i++) tmp[i] = sm[i] * 0.5 + (sm[i - 1] + sm[i + 1]) * 0.25;
      sm.set(tmp);
    }
    for (let i = 1; i < nv; i++) {
      const lim = Math.max(0.10, 0.13 * (cum[i] - cum[i - 1]));
      sm[i] = Math.max(sm[i - 1] - lim, Math.min(sm[i - 1] + lim, sm[i]));
    }
    for (let i = nv - 2; i >= 0; i--) {
      const lim = Math.max(0.10, 0.13 * (cum[i + 1] - cum[i]));
      sm[i] = Math.max(sm[i + 1] - lim, Math.min(sm[i + 1] + lim, sm[i]));
    }
    const delta = new Float32Array(nv);
    let maxAbs = 0, changed = 0;
    for (let i = 0; i < nv; i++) {
      const d = Math.max(-0.35, Math.min(0.35, sm[i] - raw[i]));
      delta[i] = d;
      if (Math.abs(d) > maxAbs) maxAbs = Math.abs(d);
      if (Math.abs(d) > 0.01) changed++;
    }
    return { delta, nv, maxAbs, changed };
  }

export function buildRibbonGeometry(items, yBase, useUv, drape, { THREE, TERR, CONFORM_ON, terrSample }) {
  // items: [{p:[x,z,...], w, col:[r,g,b], y?, profile?}]；drape=true 时逐顶点贴合地形高度
  const pos = [], nor = [], col = [], uv = [], idx = [];
  for (const it of items) {
    const p = simplifyPolyline(it.p, 0.12), w = it.w, y = it.y !== undefined ? it.y : yBase;
    const c = it.col;
    const prof = it.profile && drape && TERR ? buildProfileDelta(p, terrSample) : null;
    if (prof && typeof window !== 'undefined') {
      const st = window.__zgC5Profile || (window.__zgC5Profile = { items: 0, vertices: 0, changedVertices: 0, maxDelta: 0 });
      st.items++; st.vertices += prof.nv; st.changedVertices += prof.changed;
      if (prof.maxAbs > st.maxDelta) st.maxDelta = +prof.maxAbs.toFixed(4);
    }
    const profAt = (vi, t) => prof ? prof.delta[vi] + (prof.delta[vi + 1] - prof.delta[vi]) * Math.max(0, Math.min(1, t)) : 0;
    let acc = 0;
    for (let i = 0; i < p.length - 2; i += 2) {
      const vi = i >> 1;
      const x1 = p[i], z1 = p[i + 1], x2 = p[i + 2], z2 = p[i + 3];
      let dx = x2 - x1, dz = z2 - z1;
      const len = Math.hypot(dx, dz);
      if (len < 0.01) continue;
      dx /= len; dz /= len;
      const hw = w / 2;
      const nx = -dz, nz = dx; // right normal
      const Ax = x1 + nx * hw, Az = z1 + nz * hw, Bx = x1 - nx * hw, Bz = z1 - nz * hw;
      const Cx = x2 - nx * hw, Cz = z2 - nz * hw, Ex = x2 + nx * hw, Ez = z2 + nz * hw;
      // V3.8.2 S2：贴地 ribbon 按地形格矩形 + 格内对角线裁剪，逐块取地形三角面精确高程（严格共形）
      if (drape && TERR && CONFORM_ON) {
        const quad = [[Ax, Az], [Bx, Bz], [Cx, Cz], [Ex, Ez]];
        const minX = Math.min(Ax, Bx, Cx, Ex), maxX = Math.max(Ax, Bx, Cx, Ex), minZ = Math.min(Az, Bz, Cz, Ez), maxZ = Math.max(Az, Bz, Cz, Ez);
        const cr = c[0] / 255, cg = c[1] / 255, cb = c[2] / 255;
        forEachTerrainCell(TERR, minX, maxX, minZ, maxZ, (g, ci, cj) => {
          const X0 = g.x0 + ci * g.dx, Z0 = g.z0 + cj * g.dz;
          let piece = clipAxis(quad, 0, X0, true); if (piece.length < 3) return;
          piece = clipAxis(piece, 0, X0 + g.dx, false); if (piece.length < 3) return;
          piece = clipAxis(piece, 1, Z0, true); if (piece.length < 3) return;
          piece = clipAxis(piece, 1, Z0 + g.dz, false); if (piece.length < 3) return;
          const norm = piece.map(([x, z]) => [(x - X0) / g.dx, (z - Z0) / g.dz]);
          for (const side of [-1, 1]) {
            const pts = clipDiag(norm, side);
            if (pts.length < 3) continue;
            let area = 0;
            for (let q = 1; q + 1 < pts.length; q++) area += Math.abs((pts[q][0] - pts[0][0]) * (pts[q + 1][1] - pts[0][1]) - (pts[q][1] - pts[0][1]) * (pts[q + 1][0] - pts[0][0])) / 2;
            if (area < 1e-7) continue;
            const b0 = pos.length / 3;
            for (const [u, v] of pts) {
              const x = X0 + u * g.dx, z = Z0 + v * g.dz;
              const t = ((x - x1) * dx + (z - z1) * dz) / len;                       // 沿路方向 0..1
              const wv = ((x - x1) * nx + (z - z1) * nz) / hw;                       // 横向 -1..1（+n 侧为 +1）
              pos.push(x, terrSample(x, z) + y + profAt(vi, t), z); nor.push(0, 1, 0); col.push(cr, cg, cb);
              if (useUv) uv.push((acc + len * t) / 8, 0.5 - wv * 0.5);
            }
            for (let q = 1; q + 1 < pts.length; q++) {
              const a = b0, b2 = b0 + q, c2 = b0 + q + 1;
              const ny = (pos[b2 * 3 + 2] - pos[a * 3 + 2]) * (pos[c2 * 3] - pos[a * 3]) - (pos[b2 * 3] - pos[a * 3]) * (pos[c2 * 3 + 2] - pos[a * 3 + 2]);
              if (ny >= 0) idx.push(a, b2, c2); else idx.push(a, c2, b2);
            }
          }
        });
      } else {
        const pd = prof ? (prof.delta[vi] + prof.delta[vi + 1]) * 0.5 : 0;
        const ay = drape ? terrSample(Ax, Az) + y + pd : y, by = drape ? terrSample(Bx, Bz) + y + pd : y;
        const cy = drape ? terrSample(Cx, Cz) + y + pd : y, ey = drape ? terrSample(Ex, Ez) + y + pd : y;
        if (useUv) {
          const base = pos.length / 3;
          pos.push(Ax, ay, Az, Bx, by, Bz, Cx, cy, Cz, Ex, ey, Ez);
          nor.push(0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0);
          col.push(c[0] / 255, c[1] / 255, c[2] / 255, c[0] / 255, c[1] / 255, c[2] / 255, c[0] / 255, c[1] / 255, c[2] / 255, c[0] / 255, c[1] / 255, c[2] / 255);
          uv.push(acc / 8, 0, acc / 8, 1, (acc + len) / 8, 1, (acc + len) / 8, 0);
          idx.push(base, base + 2, base + 1, base, base + 3, base + 2);
        } else {
          pushQuad(pos, nor, col, uv, idx, Ax, ay, Az, Bx, by, Bz, Cx, cy, Cz, Ex, ey, Ez, 0, 1, 0, c[0] / 255, c[1] / 255, c[2] / 255, acc / 8, 0, (acc + len) / 8, 1);
        }
      }
      acc += len;
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  if (uv.length) g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}

export function buildPolygons(list, y, colorFn, opacity, material, drape, { THREE, QUALITY, drapeCut }) {
  // V3.8.2 S1：细分改由「高差」驱动（DRAPE_TOL），边长阈值恢复按画质分档。
  // V3.8.1 曾把 mid/low 放宽到 85/120 且无高差判定 → 坡地穿插；现保留分档但加高差门控，坡地照样细分。
  const DRAPE_MIN = QUALITY === 'high' ? 55 : (QUALITY === 'mid' ? 85 : 120);
  const DRAPE_TOL = 0.12;  // V3.8.2 S1：三角形内高差 ≤ 12 cm（角点+重心采样）视为平地，不再细分（省三角面）
  const DRAPE_MAX = 140;   // 兜底：边长 > 140 m 仍强制细分，避免超大三角形
  // merge all polygons into one geometry to keep draw calls low
  const pos = [], nor = [], col = [], idx = [];
  for (const poly of list) {
    const flat = poly.p;
    const contour = [];
    for (let i = 0; i < flat.length; i += 2) contour.push(new THREE.Vector2(flat[i], flat[i + 1]));
    let faces;
    try { faces = THREE.ShapeUtils.triangulateShape(contour, []); } catch (e) { faces = null; }
    const c = colorFn(poly);
    const yy = typeof y === 'function' ? y(poly) : y;   // V3.8.2 S2：允许逐多边形高程（水域随台地抬升）
    const base = pos.length / 3;
    for (let i = 0; i < flat.length; i += 2) { if (!drape) { pos.push(flat[i], yy, flat[i + 1]); nor.push(0, 1, 0); col.push(c[0] / 255, c[1] / 255, c[2] / 255); } }
    if (faces && faces.length) {
      if (drape) {
        // 贴地细分：对边长 > 55 m 的三角形递归细分（最多 5 层），让大片林地在山坡上贴合地形而不被山体“吞掉”
        const cr = c[0] / 255, cg = c[1] / 255, cb = c[2] / 255;
        const emit = (ax, az, bx, bz, cx, cz) => {
          const b0 = pos.length / 3;
          pos.push(ax, drapeCut(ax, az, y), az, bx, drapeCut(bx, bz, y), bz, cx, drapeCut(cx, cz, y), cz);
          nor.push(0, 1, 0, 0, 1, 0, 0, 1, 0);
          col.push(cr, cg, cb, cr, cg, cb, cr, cg, cb);
          idx.push(b0, b0 + 1, b0 + 2);
        };
        const sub = (ax, az, bx, bz, cx, cz, depth) => {
          const mx = Math.max(Math.hypot(ax - bx, az - bz), Math.hypot(bx - cx, bz - cz), Math.hypot(cx - ax, cz - az));
          if (depth >= 5 || mx <= DRAPE_MIN) { emit(ax, az, bx, bz, cx, cz); return; }
          if (mx <= DRAPE_MAX) {
            const ha = drapeCut(ax, az, 0), hb = drapeCut(bx, bz, 0), hc = drapeCut(cx, cz, 0), hm = drapeCut((ax + bx + cx) / 3, (az + bz + cz) / 3, 0);
            if (Math.max(ha, hb, hc, hm) - Math.min(ha, hb, hc, hm) <= DRAPE_TOL) { emit(ax, az, bx, bz, cx, cz); return; }
          }
          const abx = (ax + bx) / 2, abz = (az + bz) / 2, bcx = (bx + cx) / 2, bcz = (bz + cz) / 2, cax = (cx + ax) / 2, caz = (cz + az) / 2;
          sub(ax, az, abx, abz, cax, caz, depth + 1);
          sub(abx, abz, bx, bz, bcx, bcz, depth + 1);
          sub(cax, caz, bcx, bcz, cx, cz, depth + 1);
          sub(abx, abz, bcx, bcz, cax, caz, depth + 1);
        };
        for (const f of faces) {
          const a = f[0], b = f[1], d = f[2];
          sub(flat[a * 2], flat[a * 2 + 1], flat[b * 2], flat[b * 2 + 1], flat[d * 2], flat[d * 2 + 1], 0);
        }
      } else {
        for (const f of faces) {
          const a = f[0], b = f[1], d = f[2];
          const ax = flat[a * 2], az = flat[a * 2 + 1], bx = flat[b * 2], bz = flat[b * 2 + 1], cx = flat[d * 2], cz = flat[d * 2 + 1];
          const cross = (bx - ax) * (cz - az) - (bz - az) * (cx - ax);
          if (cross > 0) idx.push(base + a, base + b, base + d); else idx.push(base + a, base + d, base + b);
        }
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.setIndex(idx);
  const mat = material || new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide, transparent: opacity !== undefined, opacity: opacity !== undefined ? opacity : 1, depthWrite: opacity === undefined, forceSinglePass: true });   // r180 透明双面默认分两 pass；锁定 r128 单 pass 口径
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  return mesh;
}
