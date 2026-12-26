// V4.0 A1 模块拆分 · terrain/conformal：多边形按地形格 + 格内对角线（b–c）共形裁剪贴地
// 从 src/game.js buildConformalPolygons 迁出；裁剪工具统一复用 core/geom（原函数内局部同名实现删除）。
// 依赖注入：{ THREE, TERR, drapeCut }，与原实现逐字等价（emit 面积阈值 1e-4、三角形朝上判定不变）。
import { clipAxis, clipDiag } from '../core/geom.js';
import { forEachTerrainCell } from '../core/terrain.js';

// V3.8.2 S2：多边形按地形格裁剪 → 与地形三角网严格共形贴地（绿地/林地/公园）。
// 新实现：先把多边形三角化，再把每个三角形按地形格矩形裁剪、再按格内对角线（b–c）裁成两块，
// 每块都落在单个地形三角形内，顶点取该三角面上的精确高程 → 与地形严格平行，且三角面数反而更少。
export function buildConformalPolygons(list, y, colorFn, material, { THREE, TERR, drapeCut }) {
  const pos = [], nor = [], col = [], uv = [], idx = [];
  const tri = (a, b, c) => {
    const ny = (pos[b * 3 + 2] - pos[a * 3 + 2]) * (pos[c * 3] - pos[a * 3]) - (pos[b * 3] - pos[a * 3]) * (pos[c * 3 + 2] - pos[a * 3 + 2]);
    if (ny >= 0) idx.push(a, b, c); else idx.push(a, c, b);
  };
  const emit = (pts, X0, Z0, g, cr, cg, cb, poly) => {
    if (pts.length < 3) return;
    let area = 0;
    for (let i = 1; i + 1 < pts.length; i++) area += Math.abs((pts[i][0] - pts[0][0]) * (pts[i + 1][1] - pts[0][1]) - (pts[i][1] - pts[0][1]) * (pts[i + 1][0] - pts[0][0])) / 2;
    if (area < 1e-4) return;
    const b0 = pos.length / 3;
    const perV = colorFn.length >= 2 && poly;
    for (const [u, v] of pts) {
      const x = X0 + u * g.dx, z = Z0 + v * g.dz;
      pos.push(x, drapeCut(x, z, y), z); nor.push(0, 1, 0);
      if (perV) { const cv = colorFn(poly, x, z); col.push(cv[0] / 255, cv[1] / 255, cv[2] / 255); } else col.push(cr, cg, cb);
      uv.push(x / 7, z / 7); // R39：绿地地表周期 7 m（原 16 m 周期明显）
    }
    for (let q = 1; q + 1 < pts.length; q++) tri(b0, b0 + q, b0 + q + 1);
  };
  for (const poly of list) {
    const flat = poly.p;
    if (!flat || flat.length < 6) continue;
    const contour = [];
    for (let i = 0; i < flat.length; i += 2) contour.push(new THREE.Vector2(flat[i], flat[i + 1]));
    let faces = null;
    try { faces = THREE.ShapeUtils.triangulateShape(contour, []); } catch (e) { faces = null; }
    if (!faces || !faces.length) continue;
    const c = colorFn(poly), cr = c[0] / 255, cg = c[1] / 255, cb = c[2] / 255;
    for (const f of faces) {
      const A = [flat[f[0] * 2], flat[f[0] * 2 + 1]], B = [flat[f[1] * 2], flat[f[1] * 2 + 1]], C = [flat[f[2] * 2], flat[f[2] * 2 + 1]];
      const minX = Math.min(A[0], B[0], C[0]), maxX = Math.max(A[0], B[0], C[0]), minZ = Math.min(A[1], B[1], C[1]), maxZ = Math.max(A[1], B[1], C[1]);
      forEachTerrainCell(TERR, minX, maxX, minZ, maxZ, (g, ci, cj) => {
        const X0 = g.x0 + ci * g.dx, Z0 = g.z0 + cj * g.dz, X1 = X0 + g.dx, Z1 = Z0 + g.dz;
        let piece = clipAxis([A, B, C], 0, X0, true); if (piece.length < 3) return;
        piece = clipAxis(piece, 0, X1, false); if (piece.length < 3) return;
        piece = clipAxis(piece, 1, Z0, true); if (piece.length < 3) return;
        piece = clipAxis(piece, 1, Z1, false); if (piece.length < 3) return;
        const norm = piece.map(([x, z]) => [(x - X0) / g.dx, (z - Z0) / g.dz]);
        emit(clipDiag(norm, -1), X0, Z0, g, cr, cg, cb, poly);
        emit(clipDiag(norm, 1), X0, Z0, g, cr, cg, cb, poly);
      });
    }
  }
  if (!pos.length) return null;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  // C3-A R38：世界坐标 UV，供绿地程序化地表贴图使用（无贴图材质无副作用）
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  const mesh = new THREE.Mesh(geo, material || new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }));
  mesh.frustumCulled = false;
  return mesh;
}
