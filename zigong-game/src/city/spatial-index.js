// V4.0 A4 空间索引（B1 同轮落地）：72 m cell 建筑统计 + 运行期 frustumCulled 清单（只读审计，不改渲染）。
import { BUILD_CELL } from '../core/constants.js';
export { BUILD_CELL };
export function createSpatialIndex() {
  const cells = new Map();
  let buildings = 0, tris = 0, facadeTris = 0, roofTris = 0, verts = 0;
  function reset() {
    cells.clear();
    buildings = tris = facadeTris = roofTris = verts = 0;
  }
  function addBuilding(gx, gz, rec) {
    const key = gx + ',' + gz;
    let c = cells.get(key);
    if (!c) { c = { key, gx, gz, buildings: 0, tris: 0, facadeTris: 0, roofTris: 0, verts: 0 }; cells.set(key, c); }
    c.buildings++; c.tris += rec.tris; c.facadeTris += rec.facadeTris; c.roofTris += rec.roofTris; c.verts += rec.verts || 0;
    buildings++; tris += rec.tris; facadeTris += rec.facadeTris; roofTris += rec.roofTris; verts += rec.verts || 0;
  }
  function snapshot() {
    const list = Array.from(cells.values());
    let maxCellTris = 0, maxCell = null;
    for (const c of list) if (c.tris > maxCellTris) { maxCellTris = c.tris; maxCell = c.key; }
    list.sort((a, b) => b.tris - a.tris);
    return {
      cellSize: BUILD_CELL,
      cells: list.length,
      buildings,
      tris,
      facadeTris,
      roofTris,
      verts,
      maxCellTris,
      maxCell,
      topCells: list.slice(0, 5).map((c) => ({ key: c.key, buildings: c.buildings, tris: c.tris, facadeTris: c.facadeTris, roofTris: c.roofTris })),
    };
  }
  // 运行期 frustumCulled 审计：统计受相机视锥裁剪 / 常驻渲染（false）的图元，按来源标签聚合；不改 visible/frustumCulled。
  // V4.0 B2a：detail 给出未剔除大网格的 tris/顶点/材质/父级/世界包围盒，用于确定拆块目标（只读）。
  function worldBox(o) {
    const g = o.geometry;
    if (!g.boundingBox) g.computeBoundingBox();
    const b = g.boundingBox, e = o.matrixWorld.elements;
    let minX = 1e9, minY = 1e9, minZ = 1e9, maxX = -1e9, maxY = -1e9, maxZ = -1e9;
    for (const x of [b.min.x, b.max.x]) for (const y of [b.min.y, b.max.y]) for (const z of [b.min.z, b.max.z]) {
      const wx = e[0] * x + e[4] * y + e[8] * z + e[12];
      const wy = e[1] * x + e[5] * y + e[9] * z + e[13];
      const wz = e[2] * x + e[6] * y + e[10] * z + e[14];
      if (wx < minX) minX = wx; if (wx > maxX) maxX = wx;
      if (wy < minY) minY = wy; if (wy > maxY) maxY = wy;
      if (wz < minZ) minZ = wz; if (wz > maxZ) maxZ = wz;
    }
    return { minX: Math.round(minX), maxX: Math.round(maxX), minY: Math.round(minY), maxY: Math.round(maxY), minZ: Math.round(minZ), maxZ: Math.round(maxZ) };
  }
  function auditScene(scene, detailLimit = 0) {
    let culled = 0, unculled = 0;
    const groups = new Map(), detail = [];
    scene.traverse((o) => {
      if (!o.geometry || !(o.isMesh || o.isPoints || o.isSprite)) return;
      if (o.frustumCulled !== false) { culled++; return; }
      unculled++;
      let label = o.name || '';
      if (!label) {
        if (/^InstancedMesh$/.test(o.type)) label = 'InstancedMesh(instanced-batch/scenery)';
        else if (o.isInstancedMesh) label = 'instanced';
        else if (o.isPoints) label = 'Points(halo)';
        else if (o.isSprite) label = 'Sprite';
        else {
          const pos = o.geometry.attributes && o.geometry.attributes.position;
          label = 'Mesh ' + (pos ? pos.count : 0) + 'v/' + (o.material && o.material.type || '?');
        }
      }
      let g = groups.get(label);
      if (!g) { g = { label, meshes: 0, tris: 0 }; groups.set(label, g); }
      g.meshes++;
      const idx = o.geometry.index, p = o.geometry.attributes && o.geometry.attributes.position;
      const t = idx ? idx.count / 3 : (p ? p.count / 3 : 0);
      g.tris += t;
      if (detailLimit > 0 && o.isMesh && !o.isInstancedMesh) {
        const par = o.parent;
        detail.push({
          name: o.name || '', parent: par ? (par.name || par.type) : '', mat: o.material && o.material.type || '?',
          tris: Math.round(t), verts: p ? p.count : 0, indexed: !!idx, castShadow: !!o.castShadow, receiveShadow: !!o.receiveShadow,
          renderOrder: o.renderOrder || 0, attrs: Object.keys(o.geometry.attributes).join(','),
          box: worldBox(o),
        });
      }
    });
    const unculledGroups = Array.from(groups.values()).map((g) => ({ label: g.label, meshes: g.meshes, tris: Math.round(g.tris) })).sort((a, b) => b.tris - a.tris);
    detail.sort((a, b) => b.tris - a.tris);
    const res = { culled, unculled, total: culled + unculled, unculledGroups };
    if (detailLimit > 0) res.detail = detail.slice(0, detailLimit);
    return res;
  }
  return { reset, addBuilding, snapshot, auditScene };
}
