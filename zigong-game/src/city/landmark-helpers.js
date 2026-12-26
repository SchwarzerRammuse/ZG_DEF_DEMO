// V4.0 A1 模块拆分 · city/landmark-helpers：地标材质/几何缓存辅助、静态合批与落位台基
// 原 game.js 的 basicGlow / lambert / box / cyl / groundNear / mergeStaticGroup / addLandmarkBase 与 PLINTH_MAT / PLINTH_MAX_H 逐字迁出。
// glowRefs 由外部传入并保持同一引用（applyTime 夜间循环仍读取 game.js 中的 glowRefs）。
export function createLandmarkHelpers({ THREE, glowRefs, buildingAt, TAU, terrSample, PAD_INFO, LM_R, getScene, getLandmarkGroups, window }) {
  function basicGlow(hex, opacity) {
    const m = new THREE.MeshBasicMaterial({ color: hex, transparent: opacity !== undefined, opacity: opacity !== undefined ? opacity : 1 });
    glowRefs.push({ mat: m, base: new THREE.Color(hex), kind: 'glow' });
    return m;
  }
  const _lambertCache = new Map();
  function lambert(color, emissive, intensity) {
    const key = color + '|' + (emissive || 0) + '|' + (intensity || 0);
    let m = _lambertCache.get(key);
    if (m) return m;
    m = new THREE.MeshLambertMaterial({ color, emissive: emissive || 0x000000, emissiveIntensity: intensity || 0 });
    if (emissive) glowRefs.push({ mat: m, base: new THREE.Color(emissive), kind: 'lamp', baseI: intensity || 0 });
    _lambertCache.set(key, m);
    return m;
  }
  const _boxGeoCache = new Map(), _cylGeoCache = new Map();
  function box(w, h, d, mat, x, y, z) { const k = w + '|' + h + '|' + d; let g = _boxGeoCache.get(k); if (!g) { g = new THREE.BoxGeometry(w, h, d); _boxGeoCache.set(k, g); } const m = new THREE.Mesh(g, mat); m.position.set(x || 0, y || 0, z || 0); return m; }
  function cyl(rt, rb, h, seg, mat, x, y, z) { const k = rt + '|' + rb + '|' + h + '|' + seg; let g = _cylGeoCache.get(k); if (!g) { g = new THREE.CylinderGeometry(rt, rb, h, seg); _cylGeoCache.set(k, g); } const m = new THREE.Mesh(g, mat); m.position.set(x || 0, y || 0, z || 0); return m; }

  function groundNear(x, z, offR) {
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * TAU, r = offR * (0.5 + 0.5 * (i % 3) / 2);
      const px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r;
      if (!buildingAt(px, pz)) return [px, pz];
    }
    return [x, z];
  }


  // V3.8.1 静态地标合批：按材质把所有静态 Mesh 合并成一个 BufferGeometry（自流井老街 11,666 Mesh → 每材质 1 个）
  function mergeStaticGroup(root) {
    root.updateMatrixWorld(true);
    const inv = new THREE.Matrix4().copy(root.matrixWorld).invert();
    const buckets = new Map(); const remove = [];
    root.traverse((o) => {
      if (!o.isMesh || o.isInstancedMesh || o.isSkinnedMesh) return;
      if (Array.isArray(o.material) || !o.geometry || !o.geometry.attributes || !o.geometry.attributes.position) return;
      for (let p = o; p && p !== root.parent; p = p.parent) if (p.userData && p.userData.dynamic) return;
      const mat = o.material, key = mat.uuid;
      let bk = buckets.get(key);
      if (!bk) { bk = { mat, pos: [], nor: [], uv: [], col: [], needUv: !!mat.map, needCol: !!mat.vertexColors, cast: false }; buckets.set(key, bk); }
      if (o.castShadow) bk.cast = true;   // V3.8.2 C：继承源 Mesh 的投影标记
      const gm = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
      const rel = new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld);
      gm.applyMatrix4(rel);
      const pa = gm.attributes.position.array, na = gm.attributes.normal ? gm.attributes.normal.array : null;
      const ua = gm.attributes.uv ? gm.attributes.uv.array : null, ca = gm.attributes.color ? gm.attributes.color.array : null;
      const vc = pa.length / 3;
      for (let i = 0; i < pa.length; i++) { bk.pos.push(pa[i]); bk.nor.push(na ? na[i] : (i % 3 === 1 ? 1 : 0)); }
      for (let v = 0; v < vc; v++) {
        if (bk.needUv) bk.uv.push(ua ? ua[v * 2] : 0, ua ? ua[v * 2 + 1] : 0);
        if (bk.needCol) bk.col.push(ca ? ca[v * 3] : 1, ca ? ca[v * 3 + 1] : 1, ca ? ca[v * 3 + 2] : 1);
      }
      gm.dispose();
      remove.push(o);
    });
    for (const o of remove) if (o.parent) o.parent.remove(o);
    let merged = 0;
    for (const bk of buckets.values()) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(bk.pos, 3));
      geo.setAttribute('normal', new THREE.Float32BufferAttribute(bk.nor, 3));
      if (bk.needUv) geo.setAttribute('uv', new THREE.Float32BufferAttribute(bk.uv, 2));
      if (bk.needCol) geo.setAttribute('color', new THREE.Float32BufferAttribute(bk.col, 3));
      geo.computeBoundingSphere();
      const m = new THREE.Mesh(geo, bk.mat);
      // V3.8.2 C：投影与否继承源 Mesh（此前按「≥150 三角」覆盖，会把显式 castShadow=false 的发光件/小构件改成投影）
      m.castShadow = !!bk.cast; m.receiveShadow = true;
      m.userData.merged = true;
      root.add(m); merged++;
    }
    return { removed: remove.length, merged };
  }

  // V4.0 B2a（R17 P2-4 合批抵消）：把「纯色、无贴图、无顶点色、无自发光、不透明、FrontSide」的 MeshLambertMaterial 地标件
// 按 castShadow 分桶合成为 1 个顶点色 MeshLambert：颜色逐顶点烘焙，光照公式与原材质逐像素等价；发光/贴图/透明/双面件不动。
  // 实测地标组内 172 个唯一色 lambert 网格（如 caideng/gongjing 数十个）→ 每组 1–2 个 draw call，为 B2a 拆块腾出 calls 预算。
  function mergeColorLambert(root) {
    root.updateMatrixWorld(true);
    const inv = new THREE.Matrix4().copy(root.matrixWorld).invert();
    const buckets = new Map(); const remove = [];
    const white = new THREE.Color(1, 1, 1);
    root.traverse((o) => {
      if (!o.isMesh || o.isInstancedMesh || o.isSkinnedMesh) return;
      const m = o.material;
      if (!m || Array.isArray(m) || !m.isMeshLambertMaterial) return;
      if (m.map || m.vertexColors || m.transparent || m.alphaTest || m.side !== THREE.FrontSide) return;
      if (m.emissive && (m.emissive.r || m.emissive.g || m.emissive.b)) return;   // 发光件保留（glowRefs 夜间动画按原材质实例驱动）
      for (let p = o; p && p !== root.parent; p = p.parent) if (p.userData && p.userData.dynamic) return;
      if (!o.geometry || !o.geometry.attributes || !o.geometry.attributes.position) return;
      const key = o.castShadow ? 1 : 0;
      let bk = buckets.get(key);
      if (!bk) { bk = { cast: !!o.castShadow, pos: [], nor: [], col: [] }; buckets.set(key, bk); }
      const gm = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
      const rel = new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld);
      gm.applyMatrix4(rel);
      const pa = gm.attributes.position.array, na = gm.attributes.normal ? gm.attributes.normal.array : null;
      const vc = pa.length / 3, r = m.color.r, g = m.color.g, b = m.color.b;
      for (let i = 0; i < pa.length; i++) { bk.pos.push(pa[i]); bk.nor.push(na ? na[i] : (i % 3 === 1 ? 1 : 0)); }
      for (let v = 0; v < vc; v++) bk.col.push(r, g, b);
      gm.dispose();
      remove.push(o);
    });
    for (const o of remove) if (o.parent) o.parent.remove(o);
    let merged = 0;
    for (const bk of buckets.values()) {
      if (!bk.pos.length) continue;
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(bk.pos, 3));
      geo.setAttribute('normal', new THREE.Float32BufferAttribute(bk.nor, 3));
      geo.setAttribute('color', new THREE.Float32BufferAttribute(bk.col, 3));
      geo.computeBoundingSphere();
      const mm = new THREE.MeshLambertMaterial({ color: white.clone(), vertexColors: true });
      const m = new THREE.Mesh(geo, mm);
      m.castShadow = bk.cast; m.receiveShadow = true;
      m.userData.merged = true; m.userData.zgColorMerged = true;
      m.name = 'landmark-color-merged' + (bk.cast ? '-cast' : '');
      root.add(m); merged++;
    }
    return { removed: remove.length, merged };
  }

  // V4.0 A3：地标落位 + 台基（堡坎）。
  // 数据侧 landmarkPads 负责「可以便宜压平」的地标（地形在数据里就平了）；
  // 其余地标（河畔 / 水中 / 山坡）**不再削山填谷**，改由按模型落地范围生成的台基承担高差：
  //   · 台基顶面 = max(落位高程, 落地范围内地形最高点 + 0.05) → 模型不被埋；
  //   · 台基底面 = 落地范围内地形最低点 − 0.8 → 模型不悬空；
  //   · 台基平面 = 模型包围盒（XZ）+ 3 m 边，但**受 LM_R×1.2 约束**——group 里若有按世界坐标摆放的构件
  //     （实测 zilaostreet 包围盒 1374×722 m、gongjing 430×822 m、aiye 616×352 m），裸包围盒会把台基拉到上千米；
  //   · 台基高度硬上限 PLINTH_MAX_H：超过就**在生成时拒绝**（不做台基、不进产物），标记 manual 需人工处理；
  //   · 落位高程显式判断 pad 标志（`pad && pad.pad`），不依赖 `base === 0` 的 falsy 语义（R5 3.2 语义陷阱）。
  // 运行时因此完全不改地形（地形单一数据源）。
  const PLINTH_MAT = new THREE.MeshLambertMaterial({ color: 0x8b8882 });
  const PLINTH_MAX_H = 12;
  function addLandmarkBase(lm, group) {
    const scene = getScene();
    const cap = (LM_R[lm.id] || 60) * 1.2;   // 落地范围半径上限
    // 诊断：包围盒异常时，在**合并前**找出把包围盒拉大的原始构件（合并后就只剩按材质归并的网格，查不出来了）
    group.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(group);
    const rawW = Math.max(0, box.max.x - box.min.x), rawD = Math.max(0, box.max.z - box.min.z);
    const outlier = rawW > cap * 2 || rawD > cap * 2;
    let offenders = [];
    if (outlier) {
      group.traverse((o) => {
        if (!o.isMesh) return;
        const b = new THREE.Box3().setFromObject(o);
        const ext = Math.max(b.max.x - b.min.x, b.max.z - b.min.z);
        const mx = (b.min.x + b.max.x) / 2, mz = (b.min.z + b.max.z) / 2;
        if (ext > cap * 2 || Math.hypot(mx, mz) > cap) {
          offenders.push({
            name: o.name || '', type: o.type, instanced: !!o.isInstancedMesh,
            mat: o.material && o.material.type, ext: +ext.toFixed(1),
            cx: +mx.toFixed(1), cz: +mz.toFixed(1),
            pos: [+o.position.x.toFixed(1), +o.position.y.toFixed(1), +o.position.z.toFixed(1)],
            parent: o.parent ? (o.parent.name || o.parent.type) : '',
          });
        }
      });
      offenders.sort((a, b) => b.ext - a.ext);
      offenders = offenders.slice(0, 10);
    }
    const ms = mergeStaticGroup(group);
    if (ms.removed) window.__zgMergeStat = (window.__zgMergeStat || 0) + ms.removed;
    const mc = mergeColorLambert(group);
    if (mc.removed) { const s = window.__zgMergeColorStat || (window.__zgMergeColorStat = { removed: 0, merged: 0 }); s.removed += mc.removed; s.merged += mc.merged; }
    const pad = PAD_INFO[lm.id] || null;
    const baseY = (pad && pad.pad) ? pad.base : terrSample(lm.x, lm.z);
    // C2 线性地标（自流井老街等）：若 builder 已按「逐栋地形适应台基/吊脚」自落位，则不建整块大台基、
    // 也不报 manual；把逐栋采样审计结果写入 zgLandmark.selfBase，check-ground 按逐栋残差核验，不再用中心 0.6r 单点误导。
    const selfBase = group.userData.zgSelfBase || null;
    if (selfBase) {
      const placeY = group.userData.zgBaseY !== undefined ? group.userData.zgBaseY : baseY;
      group.position.set(lm.x, placeY, lm.z);
      window.__zgPlinthStat = (window.__zgPlinthStat || []).concat([{
        id: lm.id, rawW: +rawW.toFixed(1), rawD: +rawD.toFixed(1), cap: +cap.toFixed(1),
        w: +Math.min(Math.max(4, rawW), cap * 2).toFixed(1), d: +Math.min(Math.max(4, rawD), cap * 2).toFixed(1),
        bboxOutlier: outlier, terrMin: 0, terrMax: 0, top: 0, bottom: 0, hgt: 0,
        plinth: false, manual: false, placeY: +placeY.toFixed(2), fullRange: null, offenders, selfBase,
      }]);
      group.traverse((o) => {
        if (o.isMesh && !o.userData.merged) { o.castShadow = false; o.receiveShadow = true; }
      });
      scene.add(group);
      group.userData.zgLandmark = { id: lm.id, name: lm.name, x: lm.x, z: lm.z, r: LM_R[lm.id] || 60, padBase: placeY, plinth: null, manual: false, bboxOutlier: outlier, fullRange: null, selfBase };
      getLandmarkGroups().push({ lm, group });
      return;
    }
    const clampC = (v) => Math.max(-cap, Math.min(cap, v));
    const cx = clampC((box.min.x + box.max.x) / 2), cz = clampC((box.min.z + box.max.z) / 2);
    const w = Math.min(Math.max(4, rawW), cap * 2), d = Math.min(Math.max(4, rawD), cap * 2);
    const fr = Math.max(w, d) / 2;
    let tMin = 1e9, tMax = -1e9;
    for (let k = 0; k < 24; k++) {
      const a = (k / 24) * Math.PI * 2;
      for (const rr of [0, 0.35, 0.7, 1.0]) {
        const t = terrSample(lm.x + cx + Math.cos(a) * fr * rr, lm.z + cz + Math.sin(a) * fr * rr);
        if (t < tMin) tMin = t; if (t > tMax) tMax = t;
      }
    }
    const top = Math.max(baseY, tMax + 0.05);
    const bottom = tMin - 0.8, hgt = top - bottom;
    const need = (top - baseY > 0.6) || (baseY - tMin > 0.6);
    let plinth = null, manual = false;
    if (need) {
      if (hgt > PLINTH_MAX_H) {
        manual = true;   // 生成时拒绝：超过上限的台基在街景里就是一面悬崖，不进产物
      } else {
        const m = new THREE.Mesh(new THREE.BoxGeometry(w + 6, hgt, d + 6), PLINTH_MAT);
        m.position.set(lm.x + cx, (top + bottom) / 2, lm.z + cz);
        m.castShadow = true; m.receiveShadow = true; m.userData.zgPlinth = true;
        scene.add(m);
        plinth = { top: +top.toFixed(2), bottom: +bottom.toFixed(2), w: +(w + 6).toFixed(1), d: +(d + 6).toFixed(1), terrMin: +tMin.toFixed(2), terrMax: +tMax.toFixed(2) };
      }
    }
    group.position.set(lm.x, plinth ? top : baseY, lm.z);
    const placeY = plinth ? top : baseY;
    // 线性地标（沿街 / 沿河，模型范围远超台地与门禁半径）：量化「模型全范围」相对地形的悬空 / 被埋幅度。
    // 这类地标在 V3.8.2 就已存在同样错配（当时台地同样只覆盖中心一带），A3 不引入新问题，但必须量化出来。
    let fullRange = null;
    if (outlier) {
      let fMin = 1e9, fMax = -1e9;
      const NS = 12;
      for (let i = 0; i <= NS; i++) for (let j = 0; j <= NS; j++) {
        const t = terrSample(lm.x + box.min.x + rawW * i / NS, lm.z + box.min.z + rawD * j / NS);
        if (t < fMin) fMin = t; if (t > fMax) fMax = t;
      }
      fullRange = {
        terrMin: +fMin.toFixed(2), terrMax: +fMax.toFixed(2), placeY: +placeY.toFixed(2),
        floatMaxM: +Math.max(0, placeY - fMin).toFixed(2),   // 模型底面高于地形的最大幅度（悬空）
        buryMaxM: +Math.max(0, fMax - placeY).toFixed(2),    // 地形高于模型底面的最大幅度（被埋）
        outsideCapPct: +(100 * (1 - Math.min(1, (cap * 2) * (cap * 2) / Math.max(1, rawW * rawD)))).toFixed(1),
      };
    }
    window.__zgPlinthStat = (window.__zgPlinthStat || []).concat([{
      id: lm.id, rawW: +rawW.toFixed(1), rawD: +rawD.toFixed(1), cap: +cap.toFixed(1), w: +w.toFixed(1), d: +d.toFixed(1),
      bboxOutlier: outlier, terrMin: +tMin.toFixed(2), terrMax: +tMax.toFixed(2), top: +top.toFixed(2), bottom: +bottom.toFixed(2),
      hgt: +hgt.toFixed(2), plinth: !!plinth, manual, placeY: +placeY.toFixed(2), fullRange, offenders,
    }]);
    group.traverse((o) => {
      if (o.isMesh && !o.userData.merged) { o.castShadow = false; o.receiveShadow = true; }
    });
    scene.add(group);
    group.userData.zgLandmark = { id: lm.id, name: lm.name, x: lm.x, z: lm.z, r: LM_R[lm.id] || 60, padBase: baseY, plinth, manual, bboxOutlier: outlier, fullRange };
    getLandmarkGroups().push({ lm, group });
  }

  return { basicGlow, lambert, box, cyl, groundNear, mergeStaticGroup, mergeColorLambert, addLandmarkBase };
}
