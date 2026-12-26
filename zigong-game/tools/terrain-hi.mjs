// C2 旧口径工具对齐：统一读取 data/game-data.json 中的 55 m terrain + 10 m terrainHi 覆盖层。
// 规则与 src/core/terrain.js（运行时 sampleTerrain）一致：窗口内优先高密网格，窗口外退 55 m 底图；
// 网格内按对角线 b–c 三角剖分（不是双线性），避免门禁/诊断与玩家看到的地形差数米。
export function decodeHb(t) {
  if (!t || !t.hb) return null;
  const n = t.nx * t.nz;
  const buf = Buffer.from(t.hb, 'base64');
  const h = new Float32Array(n);
  for (let i = 0; i < n; i++) h[i] = buf.readInt16LE(i * 2) / 10;
  return h;
}

export function sampleTriGrid(g, x, z) {
  let fx = (x - g.x0) / g.dx, fz = (z - g.z0) / g.dz;
  if (fx < 0) fx = 0; else if (fx > g.nx - 1.001) fx = g.nx - 1.001;
  if (fz < 0) fz = 0; else if (fz > g.nz - 1.001) fz = g.nz - 1.001;
  const ix = Math.floor(fx), iz = Math.floor(fz), u = fx - ix, v = fz - iz;
  const i0 = iz * g.nx + ix, ha = g.h[i0], hb = g.h[i0 + g.nx], hc = g.h[i0 + 1], hd = g.h[i0 + g.nx + 1];
  if (u + v <= 1) return ha + (hc - ha) * u + (hb - ha) * v;
  return hd + (hb - hd) * (1 - u) + (hc - hd) * (1 - v);
}

export function makeTerrainSampler(T, hiRaw) {
  const base = { x0: T.x0, z0: T.z0, dx: T.dx, dz: T.dz, nx: T.nx, nz: T.nz, h: decodeHb(T) };
  let hi = null;
  if (hiRaw && hiRaw.hb) {
    hi = { x0: hiRaw.x0, z0: hiRaw.z0, dx: hiRaw.dx, dz: hiRaw.dz, nx: hiRaw.nx, nz: hiRaw.nz, h: decodeHb(hiRaw) };
  }
  const x1 = hi ? hi.x0 + (hi.nx - 1) * hi.dx : 0;
  const z1 = hi ? hi.z0 + (hi.nz - 1) * hi.dz : 0;
  const inHi = (x, z) => !!hi && x >= hi.x0 && x <= x1 && z >= hi.z0 && z <= z1;
  const sample = (x, z) => (inHi(x, z) ? sampleTriGrid(hi, x, z) : sampleTriGrid(base, x, z));
  return { base, hi, hasHi: !!hi, inHi, sample };
}
