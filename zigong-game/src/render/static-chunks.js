// V4.0 B2a：静态大合并 Mesh 空间拆块（保留同一材质/属性/投影标记；几何按三角形原样重排，不裁三角形）
// 目的：把永不全量剔除的超大地面/道路/桥梁/绿地合并网格拆成有限数量的“空间块”，由 Three 内置逐块视锥剔除接管；
// 不使用 visible=false 遮挡 caster，阴影 pass 仍由光源视锥对同批 chunk 独立裁剪（r128 每对象视锥测试），保持相机/阴影可见性天然分离。
// 块数由调用方给定 nx × nz（按内容 1%–99% 分位包围盒切格，边缘裙边三角形夹到边块），保证新增 Mesh 预算可控。
const quantile = (arr, p) => {
  const s = arr.slice().sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.max(0, Math.floor((s.length - 1) * p)))];
};

export function chunkingEnabled() {
  if (typeof window !== 'undefined' && window.__ZG_CHUNK_OFF__ === 1) return false;
  try { if (typeof location !== 'undefined' && /[?&]chunk=0(?:&|$)/.test(String(location.search || ''))) return false; } catch (e) { /* 非浏览器环境 */ }
  return true;
}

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

// V4.0 B2b：地标合并组空间拆块（同格多材质合并为 1 个多材质 Mesh，groups 复用原材质引用）。
// 只处理 MeshLambert/MeshBasic + 标准属性（position/normal/uv/color）；顶点/法线转到 root 局部坐标，
// 组内保留 Sprite/动态对象不动；源几何销毁前三角形总数守恒；非 caster 块交给紧致 AABB 相机剔除。
export function chunkStaticGroup(THREE, root, { nx = 4, nz = 3, src = '', minTris = 1, culler = null } = {}) {
  if (!root || typeof root.traverse !== 'function') return null;
  root.updateMatrixWorld(true);
  const invRoot = new THREE.Matrix4().copy(root.matrixWorld).invert();
  const sourceMeshes = [];
  root.traverse((o) => {
    if (!o.isMesh || o.isInstancedMesh || o.isSkinnedMesh) return;
    if (Array.isArray(o.material) || !o.material || !o.geometry || !o.geometry.attributes || !o.geometry.attributes.position) return;
    if (o.visible === false || (o.userData && o.userData.zgChunk)) return;
    if (o.material.type !== 'MeshLambertMaterial' && o.material.type !== 'MeshBasicMaterial') return;
    sourceMeshes.push(o);
  });
  if (!sourceMeshes.length) return null;
  const materials = [], matIndexByUuid = new Map();
  for (const o of sourceMeshes) {
    const k = o.material.uuid;
    if (!matIndexByUuid.has(k)) { matIndexByUuid.set(k, materials.length); materials.push(o.material); }
  }
  const matIndexOf = (o) => matIndexByUuid.get(o.material.uuid);
  let totalTris = 0;
  const mats = new Map();   // mesh -> { pos, nor, uv, col, idx, triCount, matIndex, cast, recv, ro }
  for (const o of sourceMeshes) {
    const g = o.geometry, pos = g.attributes.position, idx = g.index;
    const triCount = Math.floor((idx ? idx.count : pos.count) / 3);
    if (!triCount) continue;
    const rel = new THREE.Matrix4().multiplyMatrices(invRoot, o.matrixWorld);
    const pa = new Float32Array(pos.count * 3);
    const v = new THREE.Vector3();
    for (let i = 0; i < pos.count; i++) {
      v.set(pos.array[i * 3], pos.array[i * 3 + 1], pos.array[i * 3 + 2]).applyMatrix4(rel);
      pa[i * 3] = v.x; pa[i * 3 + 1] = v.y; pa[i * 3 + 2] = v.z;
    }
    let na = null;
    if (g.attributes.normal && g.attributes.normal.array) {
      na = new Float32Array(pos.count * 3);
      const nm = new THREE.Matrix3().getNormalMatrix(rel);
      const n = new THREE.Vector3();
      const s = g.attributes.normal.array;
      for (let i = 0; i < pos.count; i++) {
        n.set(s[i * 3], s[i * 3 + 1], s[i * 3 + 2]).applyMatrix3(nm).normalize();
        na[i * 3] = n.x; na[i * 3 + 1] = n.y; na[i * 3 + 2] = n.z;
      }
    }
    mats.set(o, {
      pos: pa, nor: na,
      uv: g.attributes.uv && g.attributes.uv.array ? g.attributes.uv.array : null,
      col: g.attributes.color && g.attributes.color.array ? g.attributes.color.array : null,
      idx: idx ? idx.array : null, triCount, matIndex: matIndexOf(o),
      cast: !!o.castShadow, recv: !!o.receiveShadow, ro: o.renderOrder || 0,
    });
    totalTris += triCount;
  }
  if (totalTris < minTris) return null;
  const list = Array.from(mats.entries()).filter(([, d]) => d);
  // 三角面质心 1%–99% 分位切格（避免极少数飞点把主体挤进一格）
  const sx = [], sz = [];
  const stride = Math.max(1, Math.floor(totalTris / 20000));
  let seen = 0;
  for (const [, d] of list) {
    for (let t = 0; t < d.triCount; t++) {
      if (seen++ % stride !== 0) continue;
      const a = d.idx ? d.idx[t * 3] : t * 3, b = d.idx ? d.idx[t * 3 + 1] : t * 3 + 1, c = d.idx ? d.idx[t * 3 + 2] : t * 3 + 2;
      sx.push((d.pos[a * 3] + d.pos[b * 3] + d.pos[c * 3]) / 3);
      sz.push((d.pos[a * 3 + 2] + d.pos[b * 3 + 2] + d.pos[c * 3 + 2]) / 3);
    }
  }
  let x0 = quantile(sx, 0.01), x1 = quantile(sx, 0.99), z0 = quantile(sz, 0.01), z1 = quantile(sz, 0.99);
  if (!(x1 > x0)) { x0 = Math.min(...sx); x1 = Math.max(...sx); if (!(x1 > x0)) x1 = x0 + 1; }
  if (!(z1 > z0)) { z0 = Math.min(...sz); z1 = Math.max(...sz); if (!(z1 > z0)) z1 = z0 + 1; }
  const cells = new Map();
  for (let si = 0; si < list.length; si++) {
    const d = list[si][1];
    for (let t = 0; t < d.triCount; t++) {
      const a = d.idx ? d.idx[t * 3] : t * 3, b = d.idx ? d.idx[t * 3 + 1] : t * 3 + 1, c = d.idx ? d.idx[t * 3 + 2] : t * 3 + 2;
      const px = (d.pos[a * 3] + d.pos[b * 3] + d.pos[c * 3]) / 3;
      const pz = (d.pos[a * 3 + 2] + d.pos[b * 3 + 2] + d.pos[c * 3 + 2]) / 3;
      let gx = Math.floor(((px - x0) / (x1 - x0)) * nx); if (gx < 0) gx = 0; else if (gx >= nx) gx = nx - 1;
      let gz = Math.floor(((pz - z0) / (z1 - z0)) * nz); if (gz < 0) gz = 0; else if (gz >= nz) gz = nz - 1;
      const key = gz * nx + gx;
      let flat = cells.get(key);
      if (!flat) { flat = []; cells.set(key, flat); }
      flat.push(si, t);
    }
  }
  const tag = src || root.name || 'group';
  const chunks = [];
  for (const [key, flat] of cells) {
    const triN = flat.length / 2;
    const byMat = new Map();
    let cast = false, recv = false, ro = 0;
    for (let k = 0; k < flat.length; k += 2) {
      const d = list[flat[k]][1], mi = d.matIndex;
      let arr = byMat.get(mi);
      if (!arr) { arr = []; byMat.set(mi, arr); }
      arr.push(flat[k], flat[k + 1]);
      if (d.cast) cast = true; if (d.recv) recv = true; if (d.ro > ro) ro = d.ro;
    }
    const matKeys = Array.from(byMat.keys()).sort((a, b) => a - b);
    const needUv = matKeys.some((mi) => !!(materials[mi] && materials[mi].map));
    const needCol = matKeys.some((mi) => !!(materials[mi] && materials[mi].vertexColors));
    const anyUv = needUv || list.some(([, d]) => !!d.uv);
    const anyCol = needCol || list.some(([, d]) => !!d.col);
    const n3 = triN * 3;
    const pa = new Float32Array(n3 * 3), na = new Float32Array(n3 * 3);
    const ua = anyUv ? new Float32Array(n3 * 2) : null;
    const ca = anyCol ? new Float32Array(n3 * 3) : null;
    let o3 = 0, o2 = 0;
    const cg = new THREE.BufferGeometry();
    for (const mi of matKeys) {
      const refs = byMat.get(mi);
      const gStart = o3 / 3;
      for (let k = 0; k < refs.length; k += 2) {
        const d = list[refs[k]][1], t = refs[k + 1];
        for (let c = 0; c < 3; c++) {
          const vi = d.idx ? d.idx[t * 3 + c] : t * 3 + c;
          pa[o3] = d.pos[vi * 3]; pa[o3 + 1] = d.pos[vi * 3 + 1]; pa[o3 + 2] = d.pos[vi * 3 + 2];
          if (d.nor) { na[o3] = d.nor[vi * 3]; na[o3 + 1] = d.nor[vi * 3 + 1]; na[o3 + 2] = d.nor[vi * 3 + 2]; }
          else { na[o3 + 1] = 1; }
          if (ua) { if (d.uv) { ua[o2] = d.uv[vi * 2]; ua[o2 + 1] = d.uv[vi * 2 + 1]; } o2 += 2; }
          if (ca) { if (d.col) { ca[o3] = d.col[vi * 3]; ca[o3 + 1] = d.col[vi * 3 + 1]; ca[o3 + 2] = d.col[vi * 3 + 2]; } else { ca[o3] = 1; ca[o3 + 1] = 1; ca[o3 + 2] = 1; } }
          o3 += 3;
        }
      }
      const gCount = o3 / 3 - gStart;
      if (gCount > 0) cg.addGroup(gStart, gCount, mi);
    }
    cg.setAttribute('position', new THREE.BufferAttribute(pa, 3));
    cg.setAttribute('normal', new THREE.BufferAttribute(na, 3));
    if (ua) cg.setAttribute('uv', new THREE.BufferAttribute(ua, 2));
    if (ca) cg.setAttribute('color', new THREE.BufferAttribute(ca, 3));
    cg.computeBoundingBox();
    cg.computeBoundingSphere();
    const cm = new THREE.Mesh(cg, materials);
    cm.name = `${tag}~${key}`;
    cm.castShadow = cast; cm.receiveShadow = recv; cm.renderOrder = ro;
    cm.frustumCulled = true;
    cm.userData = { zgChunk: { src: tag, grid: [nx, nz], cell: key, tris: triN } };
    root.add(cm);
    cm.updateMatrixWorld(true);
    if (!cm.castShadow && culler && culler.register) culler.register(cm);
    chunks.push(cm);
  }
  for (const o of sourceMeshes) {
    const g = o.geometry;
    if (o.parent) o.parent.remove(o);
    if (g && g.dispose) g.dispose();
  }
  return {
    src: tag, grid: [nx, nz], materials: materials.length, sources: sourceMeshes.length,
    chunks: chunks.length, newMeshes: chunks.length - sourceMeshes.length,
    beforeTris: totalTris, afterTris: totalTris,
  };
}

// V4.0 B2b：线性地标（自流井老街）远端 LOD 代理——每栋 14 三角（4 面墙 + 双坡屋顶 + 山墙），
// 顶点色单材质合并成 1 个 Mesh；用于相机远离老街时整体替换 8 个全量 chunk，近处仍走全量分块。
export function buildHouseLodMesh(THREE, houses, { material = null, name = 'lod-houses', wall = [0.87, 0.85, 0.78], roof = [0.24, 0.26, 0.29] } = {}) {
  if (!houses || !houses.length) return null;
  const pos = [], nor = [], col = [];
  function quad(a, b, c, d, nx, ny, nz, r, g, bl) {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    const cx = uy * vz - uz * vy, cy = uz * vx - ux * vz, cz = ux * vy - uy * vx;
    const flip = cx * nx + cy * ny + cz * nz < 0;
    const tri = (p, q, s) => {
      pos.push(p[0], p[1], p[2], q[0], q[1], q[2], s[0], s[1], s[2]);
      for (let k = 0; k < 3; k++) { nor.push(nx, ny, nz); col.push(r, g, bl); }
    };
    if (flip) { tri(a, c, b); tri(a, d, c); } else { tri(a, b, c); tri(a, c, d); }
  }
  function tri3(a, b, c, nx, ny, nz, r, g, bl) {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    const cx = uy * vz - uz * vy, cy = uz * vx - ux * vz, cz = ux * vy - uy * vx;
    const flip = cx * nx + cy * ny + cz * nz < 0;
    const p = flip ? [a, c, b] : [a, b, c];
    pos.push(p[0][0], p[0][1], p[0][2], p[1][0], p[1][1], p[1][2], p[2][0], p[2][1], p[2][2]);
    for (let k = 0; k < 3; k++) { nor.push(nx, ny, nz); col.push(r, g, bl); }
  }
  const hw = 3.8, hd = 5.2, H = 7.0, ex = hw + 0.65, ez = hd + 0.75, rh = 1.75;
  for (const h of houses) {
    const c = Math.cos(h.ry || 0), s = Math.sin(h.ry || 0), hx = h.x, hz = h.z, y = h.y || 0, top = y + H, ridge = top + rh;
    const P = (lx, ly, lz) => [hx + lx * c + lz * s, ly, hz - lx * s + lz * c];
    const N = (lx, lz, ly) => [lx * c + lz * s, ly || 0, -lx * s + lz * c];
    const w0 = wall[0], w1 = wall[1], w2 = wall[2];
    const yb = h.yb !== undefined ? h.yb : y;   // C2 线性地标逐栋台基：LOD 外墙下探到基脚，避免远景悬空
    quad(P(hw, yb, -hd), P(hw, yb, hd), P(hw, top, hd), P(hw, top, -hd), ...N(1, 0), w0 * 0.98, w1 * 0.98, w2 * 0.98);
    quad(P(-hw, yb, hd), P(-hw, yb, -hd), P(-hw, top, -hd), P(-hw, top, hd), ...N(-1, 0), w0 * 0.9, w1 * 0.9, w2 * 0.9);
    quad(P(hw, yb, hd), P(-hw, yb, hd), P(-hw, top, hd), P(hw, top, hd), ...N(0, 1), w0 * 0.95, w1 * 0.95, w2 * 0.95);
    quad(P(-hw, yb, -hd), P(hw, yb, -hd), P(hw, top, -hd), P(-hw, top, -hd), ...N(0, -1), w0 * 0.92, w1 * 0.92, w2 * 0.92);
    const nl = Math.hypot(rh, ex) || 1;
    quad(P(ex, top, -ez), P(ex, top, ez), P(0, ridge, ez), P(0, ridge, -ez), ...N(rh / nl, 0, ex / nl), roof[0], roof[1], roof[2]);
    quad(P(-ex, top, ez), P(-ex, top, -ez), P(0, ridge, -ez), P(0, ridge, ez), ...N(-rh / nl, 0, ex / nl), roof[0] * 0.92, roof[1] * 0.92, roof[2] * 0.92);
    tri3(P(hw, top, hd), P(-hw, top, hd), P(0, ridge, hd), ...N(0, 1), w0 * 0.86, w1 * 0.86, w2 * 0.86);
    tri3(P(-hw, top, -hd), P(hw, top, -hd), P(0, ridge, -hd), ...N(0, -1), w0 * 0.86, w1 * 0.86, w2 * 0.86);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.computeBoundingBox();
  geo.computeBoundingSphere();
  const mesh = new THREE.Mesh(geo, material || new THREE.MeshLambertMaterial({ vertexColors: true }));
  mesh.name = name;
  mesh.castShadow = false;
  mesh.receiveShadow = true;
  mesh.frustumCulled = true;
  mesh.visible = false;
  mesh.userData.zgLod = { houses: houses.length, tris: pos.length / 9 };
  return mesh;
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
    if (mesh.castShadow) return;   // V4.0 B2 硬防护（R20 P2-3）：阴影 caster 永不进相机剔除列表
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
