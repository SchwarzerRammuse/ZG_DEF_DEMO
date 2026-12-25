// V4.0 A1 模块拆分 · core/geom：纯几何工具（无全局状态 / 无 DOM 依赖）
// 从 src/game.js 抽出，供地表共形裁剪与建筑点查使用；口径与原函数逐字一致。

export function pointInPoly(x, z, p) {
  let inside = false;
  for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) {
    const xi = p[i], zi = p[i + 1], xj = p[j], zj = p[j + 1];
    if (((zi > z) !== (zj > z)) && (x < (xj - xi) * (z - zi) / (zj - zi) + xi)) inside = !inside;
  }
  return inside;
}

export function simplifyPolyline(p, tol) {
  // V3.8.1: 去掉近似共线节点（容差 tol 米），减少路面/人行道三角面
  const n = p.length / 2; if (n < 4) return p;
  const out = [p[0], p[1]]; let lx = p[0], lz = p[1];
  for (let i = 1; i < n - 1; i++) {
    const cx = p[i * 2], cz = p[i * 2 + 1], nx = p[i * 2 + 2], nz = p[i * 2 + 3];
    const dx = nx - lx, dz = nz - lz; const L = Math.hypot(dx, dz) || 1;
    const dist = Math.abs((cx - lx) * dz - (cz - lz) * dx) / L;
    if (dist < tol) continue;
    out.push(cx, cz); lx = cx; lz = cz;
  }
  out.push(p[p.length - 2], p[p.length - 1]); return out;
}

// V3.8.2 S2：凸多边形裁剪工具（Sutherland–Hodgman）。ribbon 与绿地/林地/公园共用，
// 用来把几何按「地形格矩形 + 格内对角线（b–c）」切开，使每块都落在单个地形三角形内 → 与地形严格共形。
export function clipAxis(poly, axis, val, keepGreater) {
  const out = [];
  for (let i = 0; i < poly.length; i++) {
    const A = poly[i], B = poly[(i + 1) % poly.length];
    const fa = (A[axis] - val) * (keepGreater ? 1 : -1), fb = (B[axis] - val) * (keepGreater ? 1 : -1);
    if (fa >= 0) out.push(A);
    if ((fa < 0 && fb > 0) || (fa > 0 && fb < 0)) { const t = fa / (fa - fb); out.push([A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t]); }
  }
  return out;
}

export function clipDiag(poly, sign) {   // 归一化格坐标下保留 sign*(u+v-1) <= 0 的一侧（-1 = 对角线左下，+1 = 右上）
  const out = [];
  for (let i = 0; i < poly.length; i++) {
    const A = poly[i], B = poly[(i + 1) % poly.length];
    const fa = (A[0] + A[1] - 1) * sign, fb = (B[0] + B[1] - 1) * sign;
    if (fa <= 0) out.push(A);
    if ((fa < 0 && fb > 0) || (fa > 0 && fb < 0)) { const t = fa / (fa - fb); out.push([A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t]); }
  }
  return out;
}

// 追加一个四边形到可变顶点数组（pos/nor/col/uv/idx），绕序与法线/颜色/UV 布局与原 game.js 实现一致。
export function pushQuad(pos, nor, col, uv, idx, ax, ay, az, bx, by, bz, cx, cy, cz, dx, dy, dz, nx, ny, nz, r, g, b, u0, v0, u1, v1) {
  const base = pos.length / 3;
  pos.push(ax, ay, az, bx, by, bz, cx, cy, cz, dx, dy, dz);
  nor.push(nx, ny, nz, nx, ny, nz, nx, ny, nz, nx, ny, nz);
  col.push(r, g, b, r, g, b, r, g, b, r, g, b);
  if (uv) uv.push(u0, v0, u1, v0, u1, v1, u0, v1);
  idx.push(base, base + 2, base + 1, base, base + 3, base + 2);
}
