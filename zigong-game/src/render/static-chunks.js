// V4.0 B2a：静态大合并 Mesh 空间拆块（保留同一材质/属性/投影标记；几何按三角形原样重排，不裁三角形）
// 目的：把永不全量剔除的超大地面/道路/桥梁/绿地合并网格拆成有限数量的“空间块”，由 Three 内置逐块视锥剔除接管；
// 不使用 visible=false 遮挡 caster，阴影 pass 仍由光源视锥对同批 chunk 独立裁剪（r128 每对象视锥测试），保持相机/阴影可见性天然分离。
// 块数由调用方给定 nx × nz（按内容 1%–99% 分位包围盒切格，边缘裙边三角形夹到边块），保证新增 Mesh 预算可控。
const quantile = (arr, p) => {
  const s = arr.slice().sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.max(0, Math.floor((s.length - 1) * p)))];
};

export function chunkStaticMesh(THREE, mesh, { nx = 3, nz = 3, minTris = 20000 } = {}) {
  const geo = mesh.geometry;
  if (!mesh.isMesh || mesh.isInstancedMesh || mesh.isSkinnedMesh || !geo || !geo.attributes || !geo.attributes.position) return null;
  const pos = geo.attributes.position;
  const index = geo.index;
  const triCount = Math.floor((index ? index.count : pos.count) / 3);
  if (triCount < minTris) return null;
  const attrNames = Object.keys(geo.attributes);
  if (attrNames.some((n) => !geo.attributes[n].array)) return null; // 仅处理普通 BufferAttribute
  mesh.updateMatrixWorld(true);
  const e = mesh.matrixWorld.elements;
  const pa = pos.array, vCount = pos.count;
  const wx = new Float32Array(vCount), wz = new Float32Array(vCount);
  for (let i = 0; i < vCount; i++) {
    const lx = pa[i * 3], ly = pa[i * 3 + 1], lz = pa[i * 3 + 2];
    wx[i] = e[0] * lx + e[4] * ly + e[8] * lz + e[12];
    wz[i] = e[2] * lx + e[6] * ly + e[10] * lz + e[14];
  }
  const ia = index ? index.array : null;
  const vi = (t, c) => (ia ? ia[t * 3 + c] : t * 3 + c);
  // 用抽样的三角面质心 1%–99% 分位作为切格范围（避免地图边缘 14 km 裙边导致主城被挤进 1 个格子）
  const stride = Math.max(1, Math.floor(triCount / 20000));
  const sx = [], sz = [];
  for (let t = 0; t < triCount; t += stride) {
    const a = vi(t, 0), b = vi(t, 1), c = vi(t, 2);
    sx.push((wx[a] + wx[b] + wx[c]) / 3); sz.push((wz[a] + wz[b] + wz[c]) / 3);
  }
  let x0 = quantile(sx, 0.01), x1 = quantile(sx, 0.99), z0 = quantile(sz, 0.01), z1 = quantile(sz, 0.99);
  if (!(x1 > x0)) { x0 = Math.min(...sx); x1 = Math.max(...sx); if (!(x1 > x0)) x1 = x0 + 1; }
  if (!(z1 > z0)) { z0 = Math.min(...sz); z1 = Math.max(...sz); if (!(z1 > z0)) z1 = z0 + 1; }

  const cells = new Map();
  for (let t = 0; t < triCount; t++) {
    const a = vi(t, 0), b = vi(t, 1), c = vi(t, 2);
    const px = (wx[a] + wx[b] + wx[c]) / 3, pz = (wz[a] + wz[b] + wz[c]) / 3;
    let gx = Math.floor(((px - x0) / (x1 - x0)) * nx); if (gx < 0) gx = 0; else if (gx >= nx) gx = nx - 1;
    let gz = Math.floor(((pz - z0) / (z1 - z0)) * nz); if (gz < 0) gz = 0; else if (gz >= nz) gz = nz - 1;
    const key = gz * nx + gx;
    let list = cells.get(key);
    if (!list) { list = []; cells.set(key, list); }
    list.push(t);
  }

  const chunks = [];
  for (const [key, tris] of cells) {
    const cg = new THREE.BufferGeometry();
    const n3 = tris.length * 3;
    for (const name of attrNames) {
      const src = geo.attributes[name], isz = src.itemSize, sa = src.array;
      const arr = new src.array.constructor(n3 * isz);
      let o = 0;
      for (let k = 0; k < tris.length; k++) {
        const t = tris[k];
        for (let c = 0; c < 3; c++) {
          const base = vi(t, c) * isz;
          for (let j = 0; j < isz; j++) arr[o + j] = sa[base + j];
          o += isz;
        }
      }
      cg.setAttribute(name, new THREE.BufferAttribute(arr, isz, !!src.normalized));
    }
    cg.computeBoundingBox();
    cg.computeBoundingSphere();
    const cm = new THREE.Mesh(cg, mesh.material);
    cm.name = `${mesh.name || 'mesh'}#${key}`;
    cm.position.copy(mesh.position); cm.quaternion.copy(mesh.quaternion); cm.scale.copy(mesh.scale);
    cm.castShadow = mesh.castShadow; cm.receiveShadow = mesh.receiveShadow; cm.renderOrder = mesh.renderOrder;
    cm.frustumCulled = true;   // 逐块由 Three 相机视锥/光源视锥分别剔除；不改 visible，不影响静态阴影 caster
    cm.userData = Object.assign({}, mesh.userData, { zgChunk: { src: mesh.name || '', grid: [nx, nz], cell: key, tris: tris.length } });
    cm.updateMatrix(); cm.updateMatrixWorld(true);
    chunks.push(cm);
  }
  return chunks;
}

// V4.0 B2a 自建相机剔除（仅用于 castShadow=false 的块）：用紧致世界 AABB 对 6 个相机视锥平面做支撑点测试，
// 比 Three 的包围球少一圈假阳性；逐帧只切 visible，不影响阴影 caster（caster 块不 register，仍走 Three 逐块球剔除）。
// 约束（R17 P2-3）：可见性分离——此开关只服务主相机；阴影 pass 的 caster 块不在此列表，不会被误隐藏。
export function createChunkCuller(THREE) {
  const items = [];
  const projScreenMatrix = new THREE.Matrix4();
  const frustum = new THREE.Frustum();
  function register(mesh, { manual = true } = {}) {
    if (!manual || !mesh || !mesh.geometry) return;
    if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
    const box = mesh.geometry.boundingBox.clone();
    box.applyMatrix4(mesh.matrixWorld);
    items.push({ mesh, box });
  }
  function update(camera) {
    if (!items.length) return;
    camera.updateMatrixWorld();
    projScreenMatrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    frustum.setFromProjectionMatrix(projScreenMatrix);
    const pl = frustum.planes;
    for (let k = 0; k < items.length; k++) {
      const it = items[k], b = it.box;
      let vis = true;
      for (let i = 0; i < 6; i++) {
        const n = pl[i].normal, c = pl[i].constant;
        const x = n.x >= 0 ? b.max.x : b.min.x, y = n.y >= 0 ? b.max.y : b.min.y, z = n.z >= 0 ? b.max.z : b.min.z;
        if (n.x * x + n.y * y + n.z * z + c < 0) { vis = false; break; }
      }
      it.mesh.visible = vis;
    }
  }
  return { register, update, count: () => items.length };
}
