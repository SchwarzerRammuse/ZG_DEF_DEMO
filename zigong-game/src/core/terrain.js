// V4.0 A1 模块拆分 · core/terrain：地形高度场解码与对角线三角剖分采样（口径与 tools 同款）
// V4.5 C5a：支持局部高密网格 overlay（DATA.terrainHi，10 m 级）叠加在 55 m 全局网格上；
//   terrainHi 只覆盖 MODEL_DISTRICT 窗口（与底图单元对齐），窗口内采样/贴地裁剪优先走高密网格。
function decodeField(t) {
  if (!t || !(t.h || t.hb)) return false;
  if (!t.h && t.hb) {
    const bin = atob(t.hb), n = t.nx * t.nz, buf = new ArrayBuffer(n * 2), dv = new DataView(buf);
    for (let i = 0; i < n; i++) dv.setInt16(i * 2, bin.charCodeAt(i * 2) | (bin.charCodeAt(i * 2 + 1) << 8), true);
    const q = new Int16Array(buf), h = new Float32Array(n);
    for (let i = 0; i < n; i++) h[i] = q[i] / 10;
    t.h = h;
  }
  return true;
}

export function decodeTerrain(t, hi) {
  if (!decodeField(t)) return null;
  if (hi && decodeField(hi)) {
    t.hi = hi;
    // 高密窗口与 55 m 底图单元对齐时记录底图单元范围（窗口内底图网格不再渲染/参与共形裁剪）
    const ci0 = Math.round((hi.x0 - t.x0) / t.dx);
    const ci1 = Math.round((hi.x0 + (hi.nx - 1) * hi.dx - t.x0) / t.dx);
    const cj0 = Math.round((hi.z0 - t.z0) / t.dz);
    const cj1 = Math.round((hi.z0 + (hi.nz - 1) * hi.dz - t.z0) / t.dz);
    if (Math.abs(t.x0 + ci0 * t.dx - hi.x0) < 0.05 && Math.abs(t.z0 + cj0 * t.dz - hi.z0) < 0.05 && ci1 > ci0 && cj1 > cj0) t.hiFoot = { ci0, ci1, cj0, cj1 };
  } else if (t) {
    delete t.hi; delete t.hiFoot;
  }
  return t;
}

export function sampleField(g, x, z) {
  let fx = (x - g.x0) / g.dx, fz = (z - g.z0) / g.dz;
  if (fx < 0) fx = 0; else if (fx > g.nx - 1.001) fx = g.nx - 1.001;
  if (fz < 0) fz = 0; else if (fz > g.nz - 1.001) fz = g.nz - 1.001;
  const ix = Math.floor(fx), iz = Math.floor(fz), u = fx - ix, v = fz - iz;
  const nx = g.nx, h = g.h, i0 = iz * nx + ix;
  const ha = h[i0], hb = h[i0 + nx], hc = h[i0 + 1], hd = h[i0 + nx + 1];
  // 与地形网格三角剖分保持一致（对角线 b–c）：u+v<=1 用 (a,b,c)，否则用 (b,d,c)
  if (u + v <= 1) return ha + (hc - ha) * u + (hb - ha) * v;
  return hd + (hb - hd) * (1 - u) + (hc - hd) * (1 - v);
}

export function inHi(TERR, x, z) {
  const hi = TERR && TERR.hi;
  if (!hi) return false;
  return x >= hi.x0 && x <= hi.x0 + (hi.nx - 1) * hi.dx && z >= hi.z0 && z <= hi.z0 + (hi.nz - 1) * hi.dz;
}

export function sampleTerrain(TERR, x, z) {
  if (!TERR) return 0;
  if (TERR.hi && inHi(TERR, x, z)) return sampleField(TERR.hi, x, z);
  return sampleField(TERR, x, z);
}

// 遍历覆盖 [minX,maxX]×[minZ,maxZ] 的地形单元：高密窗口内走 terrainHi 单元，窗口外走 55 m 底图单元（窗口内底图单元跳过）。
// 回调 (grid, ci, cj)，单元范围 X0=grid.x0+ci*grid.dx, X1=X0+grid.dx, Z0=grid.z0+cj*grid.dz, Z1=Z0+grid.dz。
export function forEachTerrainCell(TERR, minX, maxX, minZ, maxZ, cb) {
  const hi = TERR && TERR.hi;
  if (hi) {
    const i0 = Math.max(0, Math.floor((minX - hi.x0) / hi.dx)), i1 = Math.min(hi.nx - 2, Math.floor((maxX - hi.x0) / hi.dx));
    const j0 = Math.max(0, Math.floor((minZ - hi.z0) / hi.dz)), j1 = Math.min(hi.nz - 2, Math.floor((maxZ - hi.z0) / hi.dz));
    for (let cj = j0; cj <= j1; cj++) for (let ci = i0; ci <= i1; ci++) cb(hi, ci, cj);
  }
  if (!TERR || !TERR.h) return;
  const i0 = Math.max(0, Math.floor((minX - TERR.x0) / TERR.dx)), i1 = Math.min(TERR.nx - 2, Math.floor((maxX - TERR.x0) / TERR.dx));
  const j0 = Math.max(0, Math.floor((minZ - TERR.z0) / TERR.dz)), j1 = Math.min(TERR.nz - 2, Math.floor((maxZ - TERR.z0) / TERR.dz));
  const f = TERR.hiFoot;
  for (let cj = j0; cj <= j1; cj++) for (let ci = i0; ci <= i1; ci++) {
    if (f && ci >= f.ci0 && ci < f.ci1 && cj >= f.cj0 && cj < f.cj1) continue;
    cb(TERR, ci, cj);
  }
}
