// V4.0 A1 模块拆分 · terrain/water-ribbon：河道水面 ribbon（8 m 细分，跳过多边形内水面避免双层重叠）
// 从 src/game.js buildWaterRibbon 迁出；依赖 core/geom 的 pointInPoly / simplifyPolyline / pushQuad。
import { pointInPoly, simplifyPolyline, pushQuad } from '../core/geom.js';

// V4.0 A3 水面单层化：河道 ribbon 只在水域多边形之外生成，多边形内由多边形水面独占（消除两层水面重叠）
export function buildWaterRibbon(waters, y, polys, { THREE }) {
  const P = (polys || []).map((w) => {
    const p = w.p; let a = 1e9, b = -1e9, c = 1e9, d = -1e9;
    for (let i = 0; i < p.length; i += 2) { a = Math.min(a, p[i]); b = Math.max(b, p[i]); c = Math.min(c, p[i + 1]); d = Math.max(d, p[i + 1]); }
    return { p, a, b, c, d };
  });
  const inPolyAny = (x, z) => {
    for (let k = 0; k < P.length; k++) {
      const q = P[k]; if (x < q.a || x > q.b || z < q.c || z > q.d) continue;
      if (pointInPoly(x, z, q.p)) return true;
    }
    return false;
  };
  const pos = [], nor = [], col = [], uv = [], idx = [];
  const c = [46, 122, 164], cr = c[0] / 255, cg = c[1] / 255, cb = c[2] / 255;
  const STEP = 8;
  let acc = 0;
  for (const it of waters) {
    const p = simplifyPolyline(it.p, 0.12), hw = it.w / 2;
    for (let i = 0; i < p.length - 2; i += 2) {
      const x1 = p[i], z1 = p[i + 1], x2 = p[i + 2], z2 = p[i + 3];
      let dx = x2 - x1, dz = z2 - z1; const len = Math.hypot(dx, dz);
      if (len < 0.01) continue;
      dx /= len; dz /= len;
      const nx = -dz, nz = dx;
      const nSub = Math.max(1, Math.ceil(len / STEP)), subL = len / nSub;
      for (let k = 0; k < nSub; k++) {
        const t0 = k / nSub, t1 = (k + 1) / nSub;
        const xa = x1 + (x2 - x1) * t0, za = z1 + (z2 - z1) * t0, xb = x1 + (x2 - x1) * t1, zb = z1 + (z2 - z1) * t1;
        if (inPolyAny((xa + xb) / 2, (za + zb) / 2)) { acc += subL; continue; }
        const Ax = xa + nx * hw, Az = za + nz * hw, Bx = xa - nx * hw, Bz = za - nz * hw;
        const Cx = xb - nx * hw, Cz = zb - nz * hw, Ex = xb + nx * hw, Ez = zb + nz * hw;
        pushQuad(pos, nor, col, uv, idx, Ax, y, Az, Bx, y, Bz, Cx, y, Cz, Ex, y, Ez, 0, 1, 0, cr, cg, cb, acc / 8, 0, (acc + subL) / 8, 1);
        acc += subL;
      }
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
