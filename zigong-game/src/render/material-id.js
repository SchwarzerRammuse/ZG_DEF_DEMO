// V4.5 B4 · render/material-id：材质 ID 分派骨架（表 + 材质打标 + 离屏 ID pass / 精确回读）
// 定位：
//   1) 所有核心表面材质在创建时打上稳定数字 ID（userData.zgMatId / zgPartId），供拾取、拆楼部件识别与回归探针复用；
//   2) createMaterialIdPass 只做调试验证用：把已打标/可见的不透明表面按 ID 直接写入 UnsignedByte RenderTarget，
//      支持 readAt / readNdc 精确回读与 histogram 统计；不改变正常渲染管线，也不参与逐帧渲染。
// 适用范围（R29 P3-1 注明）：显式打标覆盖地形/铺装/绿地/人行道/铁轨/桥/水/道路/立面/屋顶/地标/街景；
//   其余未打标的不透明 Mesh（车辆/行人/角色等动态对象、少量辅助件）在 ID pass 记为 UNCLASSIFIED(254)，
//   因此 UNCLASSIFIED 不是“丢失”，只表示未细分，不能把 254 当作单一地物。
// 与 B7 的关系：B7 的 clip-space 深度偏移只需要在地表材质的顶点着色器中按图层写入 gl_Position.z；
//   它不依赖 material-id（本 pass 只读最终场景材质，不驱动任何顶点偏移/深度策略）；
//   B4 建立 material-id 后，B7 回归可用 ID pass 验证各地表层归属与覆盖，属验证辅助而非前置依赖。
export const MATERIAL_IDS = Object.freeze({
  NONE: 0,
  GROUND: 1,          // 地形底面
  URBAN_PAVE: 2,      // 建成区铺装
  GREEN: 3,           // 绿地/林地/公园
  WALK: 4,            // 人行道
  RAIL: 5,            // 铁轨
  BRIDGE_CONCRETE: 6, // 桥梁混凝土
  WATER: 7,           // 水面（含河道 ribbon）
  ROAD_MAJOR: 11,
  ROAD_SECONDARY: 12,
  ROAD_LOCAL: 13,
  ROAD_PATH: 14,
  ROAD_BRIDGE_DECK: 15,
  FACADE: 21,
  ROOF: 22,
  LANDMARK: 23,
  SCENERY: 24,
  UNCLASSIFIED: 254,
});
export const ROAD_MATERIAL_IDS = Object.freeze([MATERIAL_IDS.ROAD_MAJOR, MATERIAL_IDS.ROAD_SECONDARY, MATERIAL_IDS.ROAD_LOCAL, MATERIAL_IDS.ROAD_PATH]);

export function tagMaterial(mat, id, partId = 0) {
  if (!mat) return mat;
  const n = Number(id) | 0;
  if (n > 0 && n < 255) {
    mat.userData = mat.userData || {};
    mat.userData.zgMatId = n;
    mat.userData.zgPartId = Math.max(0, Math.min(65535, Number(partId) | 0));
  }
  return mat;
}

export function encodeMaterialId(id, partId = 0) {
  const a = Math.max(0, Math.min(255, Number(id) | 0));
  const p = Math.max(0, Math.min(65535, Number(partId) | 0));
  return [a, (p >> 8) & 255, p & 255];
}

export function decodeMaterialId(r, g, b) {
  return { id: r | 0, partId: ((g | 0) << 8) | (b | 0) };
}

export function createMaterialIdPass({ THREE }) {
  let rt = null, rw = 0, rh = 0, rendered = false;
  let lastMs = 0, lastSwapped = 0, lastObjects = 0, lastRenderer = null;

  function makeIdMaterial(src, id, partId) {
    const [r, g, b] = encodeMaterialId(id, partId);
    const side = (src && src.side !== undefined) ? src.side : THREE.FrontSide;
    return new THREE.ShaderMaterial({
      uniforms: { uId: { value: new THREE.Vector3(r / 255, g / 255, b / 255) } },
      vertexShader: `
        #include <common>
        void main() {
          vec3 p = position;
          #ifdef USE_INSTANCING
            p = (instanceMatrix * vec4(p, 1.0)).xyz;
          #endif
          gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
        }`,
      fragmentShader: `
        uniform vec3 uId;
        void main() {
          gl_FragColor = vec4(uId, 1.0);
        }`,
      depthTest: true,
      depthWrite: true,
      side,
      transparent: false,
      blending: THREE.NormalBlending,
      fog: false,
    });
  }

  function ensureTarget(renderer) {
    const size = renderer.getDrawingBufferSize(new THREE.Vector2());
    const w = Math.max(1, size.x | 0), h = Math.max(1, size.y | 0);
    if (!rt || rw !== w || rh !== h) {
      if (rt) rt.dispose();
      rt = new THREE.WebGLRenderTarget(w, h, {
        minFilter: THREE.NearestFilter,
        magFilter: THREE.NearestFilter,
        format: THREE.RGBAFormat,
        type: THREE.UnsignedByteType,
        depthBuffer: true,
        stencilBuffer: false,
      });
      rt.texture.generateMipmaps = false;
      rw = w; rh = h;
    }
    return rt;
  }

  function render(renderer, scene, camera) {
    const t0 = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
    const target = ensureTarget(renderer);
    const prevTarget = renderer.getRenderTarget();
    const prevAutoClear = renderer.autoClear;
    const prevClear = renderer.getClearColor(new THREE.Color());
    const prevAlpha = renderer.getClearAlpha();
    const prevShadowAuto = renderer.shadowMap ? renderer.shadowMap.autoUpdate : false;
    const prevXr = renderer.xr ? renderer.xr.enabled : false;
    const swaps = [];
    const idMats = new Map();
    let swapped = 0, objects = 0;

    const idMatFor = (src, id, partId) => {
      const key = id + ':' + partId + ':' + ((src && src.side !== undefined) ? src.side : 0);
      let m = idMats.get(key);
      if (!m) { m = makeIdMaterial(src, id, partId); idMats.set(key, m); }
      return m;
    };

    scene.updateMatrixWorld(true);
    camera.updateMatrixWorld(true);
    scene.traverse((o) => {
      if (o === scene) return;
      const renderable = o.isMesh || o.isPoints || o.isLine || o.isSprite;
      if (!renderable) return;
      const vis0 = o.visible;
      swaps.push({ o, vis: vis0, mat: null });
      if (!vis0) return;
      objects++;
      // 只对不透明 Mesh 输出 ID：点/线/精灵、透明叠加特效、蒙皮网格不参与（水面已显式打标，仍参与）
      if (!o.isMesh || o.isSkinnedMesh) { o.visible = false; return; }
      const m0 = o.material;
      if (!m0 || (Array.isArray(m0) && !m0.length)) { o.visible = false; return; }
      const first = Array.isArray(m0) ? m0[0] : m0;
      const tagged = first && first.userData && first.userData.zgMatId;
      if (o.userData && o.userData.zgExcludeMatId) { o.visible = false; return; }
      if (!tagged) {
        const matStd = first || {};
        // 天空/特效/透明叠加层不打标时跳过，避免遮住实体或非标准混合被写成不透明 ID
        if (matStd.transparent || matStd.depthTest === false || matStd.depthWrite === false || (matStd.blending !== undefined && matStd.blending !== THREE.NormalBlending)) { o.visible = false; return; }
        if (o.name && /sky|glow|beam|smoke|spark|puff/i.test(o.name)) { o.visible = false; return; }
      }
      const mapOne = (m) => {
        if (!m) return m;
        const id = (m.userData && m.userData.zgMatId) || MATERIAL_IDS.UNCLASSIFIED;
        const part = (m.userData && m.userData.zgPartId) || 0;
        return idMatFor(m, id, part);
      };
      swaps[swaps.length - 1].mat = m0;
      o.material = Array.isArray(m0) ? m0.map(mapOne) : mapOne(m0);
      swapped++;
    });

    try {
      renderer.setRenderTarget(target);
      renderer.autoClear = true;
      renderer.setClearColor(0x000000, 0);
      if (renderer.shadowMap) renderer.shadowMap.autoUpdate = false;
      if (renderer.xr) renderer.xr.enabled = false;
      renderer.clear(true, true, true);
      renderer.render(scene, camera);
      rendered = true;
      lastRenderer = renderer;
      lastSwapped = swapped;
      lastObjects = objects;
    } finally {
      for (const s of swaps) {
        s.o.visible = s.vis;
        if (s.mat) s.o.material = s.mat;
      }
      for (const m of idMats.values()) m.dispose();
      renderer.setRenderTarget(prevTarget);
      renderer.autoClear = prevAutoClear;
      renderer.setClearColor(prevClear, prevAlpha);
      if (renderer.shadowMap) renderer.shadowMap.autoUpdate = prevShadowAuto;
      if (renderer.xr) renderer.xr.enabled = prevXr;
    }
    const t1 = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
    lastMs = +(t1 - t0).toFixed(1);
    return info();
  }

  function info() {
    return { rendered, w: rw, h: rh, ms: lastMs, swapped: lastSwapped, objects: lastObjects };
  }

  // 坐标口径（R29 P3-2）：与 WebGL readRenderTargetPixels 一致，原点在渲染目标左下角、y 向上。
  //   若来自页面/截图坐标（左上原点、y 向下），传 (x, rh - 1 - y)，rh 可用 info().h。
  function readAt(x, y) {
    if (!rt || !rendered || !lastRenderer) throw new Error('material-id pass 尚未渲染');
    const px = Math.max(0, Math.min(rw - 1, x | 0));
    const py = Math.max(0, Math.min(rh - 1, y | 0));
    const buf = new Uint8Array(4);
    lastRenderer.readRenderTargetPixels(rt, px, py, 1, 1, buf);
    const d = decodeMaterialId(buf[0], buf[1], buf[2]);
    return { x: px, y: py, id: buf[3] > 0 ? d.id : 0, partId: d.partId, raw: [buf[0], buf[1], buf[2], buf[3]] };
  }

  function readNdc(nx, ny) {
    if (!rt || !rendered) throw new Error('material-id pass 尚未渲染');
    const px = Math.max(0, Math.min(rw - 1, Math.floor((nx * 0.5 + 0.5) * rw)));
    const py = Math.max(0, Math.min(rh - 1, Math.floor((ny * 0.5 + 0.5) * rh)));
    return readAt(px, py);
  }

  function histogram() {
    if (!rt || !rendered || !lastRenderer) throw new Error('material-id pass 尚未渲染');
    const buf = new Uint8Array(rw * rh * 4);
    lastRenderer.readRenderTargetPixels(rt, 0, 0, rw, rh, buf);
    const ids = {};
    let total = 0;
    for (let i = 0; i < buf.length; i += 4) {
      const id = buf[i];
      if (id > 0) { ids[id] = (ids[id] || 0) + 1; total++; }
    }
    return { w: rw, h: rh, total, ids };
  }

  return { render, info, readAt, readNdc, histogram };
}
