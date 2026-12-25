// V4.0 B1 批次化：动态 InstancedMesh 批次（r128 只有单段 BufferAttribute.updateRange）
// 用途：同模板/同材质的单位图元合并为 1 次 draw call，仅刷新本帧变化的实例区间（局部上传）。
// r128→r180 返工：updateRange 在 r159 改为 addUpdateRange()/clearUpdateRanges()，升级时替换 flush() 中的赋值。
export function createInstancedBatch({ THREE, geometry, material, capacity, colored = false, castShadow = false, receiveShadow = true, name = '', diagnostic = null }) {
  const mesh = new THREE.InstancedMesh(geometry, material, capacity);
  mesh.name = name;
  mesh.count = 0;
  mesh.frustumCulled = false;          // 实例由批次统一管理；剔除留给 B2
  mesh.castShadow = castShadow;
  mesh.receiveShadow = receiveShadow;
  const matAttr = mesh.instanceMatrix;
  matAttr.setUsage(THREE.DynamicDrawUsage);
  let colAttr = null;
  if (colored) {
    mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 3), 3);
    colAttr = mesh.instanceColor;
    colAttr.setUsage(THREE.DynamicDrawUsage);
  }
  const _color = new THREE.Color();
  let dirtyLo = Infinity, dirtyHi = -1;
  let colorLo = Infinity, colorHi = -1;
  let allocated = 0;
  let uploads = 0;
  let lastRange = null;

  function alloc() {
    if (allocated >= capacity) {
      // R16 P1 / 方案 B1：耗尽时输出容量契约上下文，而非裸抛
      const hint = typeof diagnostic === 'function' ? diagnostic() : (typeof diagnostic === 'string' ? diagnostic : '');
      throw new Error(`InstancedBatch ${name} 容量耗尽 (${capacity})；已分配 ${allocated}${hint ? '；' + hint : ''}`);
    }
    return allocated++;
  }
  function markMatrix(i) {
    if (i < dirtyLo) dirtyLo = i;
    if (i > dirtyHi) dirtyHi = i;
  }
  function markColor(i) {
    if (!colAttr) return;
    if (i < colorLo) colorLo = i;
    if (i > colorHi) colorHi = i;
  }
  function setMatrixAt(i, matrix) {
    mesh.setMatrixAt(i, matrix);
    markMatrix(i);
  }
  function setColorAt(i, hex) {
    if (!colAttr) return;
    _color.setHex(hex);
    mesh.setColorAt(i, _color);
    markColor(i);
  }
  function hasChanges() {
    return dirtyHi >= dirtyLo || (!!colAttr && colorHi >= colorLo);
  }
  function flush() {
    mesh.count = allocated;
    let uploaded = false;
    if (dirtyHi >= dirtyLo) {
      const off = dirtyLo * 16, cnt = (dirtyHi - dirtyLo + 1) * 16;
      matAttr.updateRange.offset = off;
      matAttr.updateRange.count = cnt;
      matAttr.needsUpdate = true;
      uploads++;
      lastRange = { lo: dirtyLo, hi: dirtyHi, count: dirtyHi - dirtyLo + 1 };
      uploaded = true;
      dirtyLo = Infinity; dirtyHi = -1;
    }
    if (colAttr && colorHi >= colorLo) {
      const off = colorLo * 3, cnt = (colorHi - colorLo + 1) * 3;
      colAttr.updateRange.offset = off;
      colAttr.updateRange.count = cnt;
      colAttr.needsUpdate = true;
      colorLo = Infinity; colorHi = -1;
    }
    return uploaded;
  }
  function stats() {
    return { name, capacity, allocated, count: mesh.count, uploads, lastRange };
  }
  return { mesh, alloc, setMatrixAt, setColorAt, hasChanges, flush, stats };
}
