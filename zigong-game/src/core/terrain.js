// V4.0 A1 模块拆分 · core/terrain：地形高度场解码与对角线三角剖分采样（口径与 tools 同款）
export function decodeTerrain(t) {
  if (!t || !(t.h || t.hb)) return null;
  if (!t.h && t.hb) {
    const bin = atob(t.hb), n = t.nx * t.nz, buf = new ArrayBuffer(n * 2), dv = new DataView(buf);
    for (let i = 0; i < n; i++) dv.setInt16(i * 2, bin.charCodeAt(i * 2) | (bin.charCodeAt(i * 2 + 1) << 8), true);
    const q = new Int16Array(buf), h = new Float32Array(n);
    for (let i = 0; i < n; i++) h[i] = q[i] / 10;
    t.h = h;
  }
  return t;
}

export function sampleTerrain(TERR, x, z) {
  if (!TERR) return 0;
  let fx = (x - TERR.x0) / TERR.dx, fz = (z - TERR.z0) / TERR.dz;
  if (fx < 0) fx = 0; else if (fx > TERR.nx - 1.001) fx = TERR.nx - 1.001;
  if (fz < 0) fz = 0; else if (fz > TERR.nz - 1.001) fz = TERR.nz - 1.001;
  const ix = Math.floor(fx), iz = Math.floor(fz), u = fx - ix, v = fz - iz;
  const nx = TERR.nx, h = TERR.h, i0 = iz * nx + ix;
  const ha = h[i0], hb = h[i0 + nx], hc = h[i0 + 1], hd = h[i0 + nx + 1];
  // 与地形网格三角剖分保持一致（对角线 b–c）：u+v<=1 用 (a,b,c)，否则用 (b,d,c)
  if (u + v <= 1) return ha + (hc - ha) * u + (hb - ha) * v;
  return hd + (hb - hd) * (1 - u) + (hc - hd) * (1 - v);
}
