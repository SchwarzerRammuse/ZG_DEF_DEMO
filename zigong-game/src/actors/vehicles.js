// V4.0 A1 模块拆分 · actors/vehicles：车辆模型、停放车、AI 车流、碰撞推挤与松手车辆物理
// 原 game.js 的 cars / traffic / CAR_TYPES / CAR_COLORS 与 makeCarModel / spawnCars / buildTraffic / trafficPose /
// updateTraffic / _crashFx / collidePlayerCar / updateLooseCars 逐字迁出。
// V4.0 B1 批次化：车身各材质桶 + 车轮改为共享 InstancedMesh 批次（76 辆车 ~680 Mesh → ~20 批次），
// 车辆对象退化为只承载位姿/车轮旋转/尾灯颜色的轻量代理 Group，原有 updateCar/traffic 接口不变。
import { createInstancedBatch } from '../render/instanced-batch.js';
import { PARKED_CAR_COUNT, TRAFFIC_COUNT } from '../core/constants.js';
export function createVehicles({ THREE, box, DATA, cars, traffic, getPeds, getPlayer, getScene, state, getCamShake, setCamShake, groundH, buildingAt, clamp, rand, TAU, lerp, attachHeadlights, mergeStaticGroup, spawnPuff, hitPeds, knockLamp, spawnDebrisBurst, addScore, toast, sfx, LAMPS }) {
  //  VEHICLES
  // =====================================================================
  const CAR_TYPES = [
    { name: '旅行轿车', w: 1.9, h: 1.35, len: 4.5, max: 42 },
    { name: '盐都出租车', w: 1.9, h: 1.45, len: 4.6, max: 38, taxi: true },
    { name: '面包车', w: 2.0, h: 1.9, len: 4.9, max: 32 },
    { name: '盐都巴士', w: 2.5, h: 3.0, len: 10.5, max: 26, bus: true },
    { name: '红色跑车', w: 2.0, h: 1.15, len: 4.4, max: 52, sports: true },
  ];
  const CAR_COLORS = [0x3f7fd6, 0xe9eef2, 0xd8453a, 0x6c7a89, 0xffc43a, 0x42b883, 0x8e5cd9, 0x2fa8c9];

  // V4.0 B1：先构建“原始单车”作为模板，再从中提取各材质桶 Geometry 供 InstancedMesh 复用。
  // 保留原 box/材质布局，模板只在首次遇到某车型时构建一次，随后丢弃（不加入场景）。
  function buildRawCarModel(type, color, noLights) {
    const g = new THREE.Group();
    g.rotation.order = 'YXZ';
    const bodyMat = new THREE.MeshLambertMaterial({ color }); bodyMat.userData.role = 'body';
    // V3.8.1: 合并车身材质桶（bodyDark/glass 并入主色/深色，减少每车 Mesh 桶数 10→7）
    const darkMat = new THREE.MeshLambertMaterial({ color: 0x171b20 }); darkMat.userData.role = 'dark';
    const bodyDark = bodyMat;
    const glassMat = darkMat;
    const tireMat = new THREE.MeshLambertMaterial({ color: 0x13161a });
    const hubMat = new THREE.MeshLambertMaterial({ color: 0x9aa2ab });
    const headMat = new THREE.MeshBasicMaterial({ color: 0xfff0c2 }); headMat.userData.role = 'head';
    const tailMat = new THREE.MeshBasicMaterial({ color: 0x8a1d16 }); tailMat.userData.role = 'tail';   // V3.8.2 C：尾灯独立材质（V3.8.1 曾与前灯共用，刹车时前灯被改成暗红）
    const stripeMat = new THREE.MeshLambertMaterial({ color: 0xffc43a }); stripeMat.userData.role = 'stripe';
    const taxiMat = new THREE.MeshLambertMaterial({ color: 0xfff2b0 }); taxiMat.userData.role = 'taxi';
    // C7：牌照复用 head 角色（自带白亮材质，不新增材质桶），镀铬/行李架复用车身桶 bodyDark/body（不新增批次，保持 B1 车辆批次预算 ≤26）
    const plateMat = headMat;
    const chromeMat = bodyDark;
    const len = type.len, w = type.w, h = type.h;
    const wy = 0.44;
    const wheelGeo = new THREE.CylinderGeometry(0.44, 0.44, 0.32, 14); wheelGeo.rotateZ(Math.PI / 2);
    const hubGeo = new THREE.CylinderGeometry(0.24, 0.24, 0.34, 8); hubGeo.rotateZ(Math.PI / 2);
    if (type.bus) {
      const fy = 0.42;
      g.add(box(w, h * 0.82, len, bodyMat, 0, fy + h * 0.45, 0));
      g.add(box(w * 1.01, h * 0.26, len * 0.96, glassMat, 0, fy + h * 0.62, 0));
      g.add(box(w * 0.9, h * 0.2, 0.12, glassMat, 0, fy + h * 0.58, len / 2 + 0.02));
      g.add(box(w * 0.98, 0.22, len * 0.99, stripeMat, 0, fy + h * 0.18, 0));
      g.add(box(w * 0.6, 0.22, len * 0.3, darkMat, 0, fy + h * 0.95, -len * 0.1));
      g.add(box(w * 0.9, 0.3, 0.18, darkMat, 0, fy + 0.3, len / 2 + 0.05));
      g.add(box(w * 0.9, 0.3, 0.18, darkMat, 0, fy + 0.3, -len / 2 - 0.05));
      for (const sx of [-1, 1]) {
        g.add(box(0.34, 0.22, 0.1, headMat, sx * w * 0.32, fy + 0.55, len / 2 + 0.06));
        g.add(box(0.3, 0.3, 0.1, tailMat, sx * w * 0.36, fy + 0.72, -len / 2 - 0.04));
        // C7：巴士侧窗立柱 / 车门缝 / 线路牌
        g.add(box(0.06, h * 0.24, 0.16, darkMat, sx * w * 0.505, fy + h * 0.62, len * 0.08));
        g.add(box(0.06, h * 0.24, 0.16, darkMat, sx * w * 0.505, fy + h * 0.62, -len * 0.2));
        g.add(box(0.05, h * 0.55, 0.9, darkMat, sx * w * 0.506, fy + h * 0.42, len * 0.29));
      }
      g.add(box(w * 0.74, 0.26, 0.08, stripeMat, 0, fy + h * 0.88, len / 2 + 0.07));   // 线路牌
      g.add(box(w * 0.4, 0.12, 0.04, plateMat, 0, fy + 0.3, len / 2 + 0.16));
      g.add(box(0.18, 0.12, 0.5, chromeMat, 0, 0.22, -len / 2 + 0.2));
    } else {
      const low = h * 0.34;
      const bodyY = 0.56;
      g.add(box(w, low, len, bodyMat, 0, bodyY + low / 2 - 0.05, 0));
      g.add(box(w * 0.94, 0.12, len * 0.96, bodyDark, 0, bodyY + low + 0.02, 0));
      const cabLen = len * (type.pickup ? 0.34 : type.sports ? 0.44 : type.suv ? 0.56 : 0.5);
      const cabH = h * (type.suv ? 0.64 : type.pickup ? 0.52 : 0.46);
      const cabZ = type.pickup ? len * 0.07 : type.suv ? -len * 0.04 : -len * 0.06;
      g.add(box(w * 0.84, cabH, cabLen, bodyMat, 0, bodyY + low + cabH / 2 - 0.02, cabZ));
      g.add(box(w * 0.86, cabH * 0.62, cabLen * 1.01, glassMat, 0, bodyY + low + cabH * 0.52, cabZ));
      g.add(box(w * 0.8, 0.08, cabLen * 0.84, bodyMat, 0, bodyY + low + cabH, cabZ));
      // 前后风挡斜面感：车顶略窄 + 梢部压条
      g.add(box(w * 0.78, 0.07, 0.14, darkMat, 0, bodyY + low + cabH * 0.2, cabZ + cabLen * 0.53));
      g.add(box(w * 0.78, 0.07, 0.14, darkMat, 0, bodyY + low + cabH * 0.2, cabZ - cabLen * 0.53));
      // 前后保险杠 + 进气格栅 + 牌照 + 排气管
      g.add(box(w * 1.02, 0.24, 0.3, darkMat, 0, 0.52, len / 2 - 0.08));
      g.add(box(w * 1.02, 0.24, 0.3, darkMat, 0, 0.52, -len / 2 + 0.08));
      g.add(box(w * 0.46, 0.16, 0.08, chromeMat, 0, bodyY + low * 0.5, len / 2 + 0.03));
      g.add(box(0.46, 0.11, 0.03, plateMat, 0, 0.54, len / 2 + 0.16));
      g.add(box(0.46, 0.11, 0.03, plateMat, 0, 0.56, -len / 2 - 0.16));
      g.add(box(0.12, 0.09, 0.26, chromeMat, -w * 0.28, 0.28, -len / 2 + 0.12));
      // 轮眉 + 侧裙 + 后视镜 + 天线
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) g.add(box(0.14, 0.36, 1.02, darkMat, sx * (w / 2 + 0.01), 0.56, sz * len * 0.31));
        g.add(box(0.07, 0.13, len * 0.5, darkMat, sx * (w / 2 + 0.02), 0.36, 0));
        g.add(box(w * 0.2, 0.14, 0.08, headMat, sx * w * 0.33, bodyY + low * 0.66, len / 2 + 0.04));
        g.add(box(w * 0.22, 0.13, 0.08, tailMat, sx * w * 0.32, bodyY + low * 0.72, -len / 2 - 0.04));
        g.add(box(0.18, 0.12, 0.1, bodyDark, sx * (w / 2 + 0.08), bodyY + low + cabH * 0.42, cabZ + cabLen * 0.42));
        g.add(box(0.06, 0.1, 0.5, bodyDark, sx * (w / 2 + 0.16), bodyY + low + cabH * 0.42, cabZ + cabLen * 0.42));
      }
      g.add(box(0.03, 0.34, 0.03, darkMat, w * 0.28, bodyY + low + cabH + 0.17, cabZ - cabLen * 0.35));
      if (type.taxi) {
        g.add(box(0.72, 0.2, 0.42, taxiMat, 0, bodyY + low + cabH + 0.12, cabZ));
        g.add(box(0.62, 0.14, 0.03, plateMat, 0, bodyY + low + cabH + 0.12, cabZ + 0.22));
        g.add(box(w * 0.86, 0.1, len * 0.58, stripeMat, 0, bodyY + low * 0.55, 0));
      }
      if (type.sports) {
        g.add(box(w * 0.92, 0.07, 0.34, darkMat, 0, bodyY + low + 0.34, -len / 2 + 0.18));
        for (const sx of [-1, 1]) g.add(box(0.1, 0.26, 0.1, darkMat, sx * w * 0.38, bodyY + low + 0.2, -len / 2 + 0.18));
        g.add(box(w * 1.03, 0.14, len * 0.62, darkMat, 0, 0.34, 0));
        g.add(box(w * 0.5, 0.05, 0.5, darkMat, 0, bodyY + low + 0.02, len * 0.25));   // 引擎盖散热口
        g.add(box(w * 1.0, 0.06, 0.12, darkMat, 0, 0.34, len / 2 + 0.02));             // 前唇
      }
      if (type.suv) {
        // 车顶行李架 + 后梯 + 下护板
        for (const sx of [-1, 1]) g.add(box(0.06, 0.07, cabLen * 0.78, chromeMat, sx * w * 0.3, bodyY + low + cabH + 0.14, cabZ));
        g.add(box(w * 0.6, 0.05, 0.05, chromeMat, 0, bodyY + low + cabH + 0.14, cabZ - cabLen * 0.38));
        g.add(box(0.5, 0.06, 0.04, darkMat, 0, bodyY + low + cabH + 0.14, cabZ + cabLen * 0.38));
        g.add(box(w * 0.86, 0.1, 0.3, chromeMat, 0, 0.42, len / 2 + 0.02));
        g.add(box(0.06, cabH * 0.72, 0.06, darkMat, w * 0.2, bodyY + low + cabH * 0.45, -len / 2 + 0.18));
        g.add(box(0.06, cabH * 0.72, 0.06, darkMat, -w * 0.2, bodyY + low + cabH * 0.45, -len / 2 + 0.18));
      }
      if (type.pickup) {
        // 货斗侧板 / 尾门 / 货斗底 / 龙门架
        const bedZ = -len * 0.22, bedLen = len * 0.42, bedY = bodyY + low + 0.16;
        for (const sx of [-1, 1]) g.add(box(0.1, 0.48, bedLen, bodyMat, sx * (w / 2 - 0.06), bedY + 0.08, bedZ));
        g.add(box(w * 0.94, 0.48, 0.1, bodyMat, 0, bedY + 0.08, -len / 2 + 0.04));
        g.add(box(w * 0.84, 0.05, bedLen * 0.94, darkMat, 0, bodyY + low + 0.03, bedZ));
        g.add(box(w * 0.8, 0.06, 0.06, darkMat, 0, bedY + 0.52, bedZ + bedLen * 0.45));
        for (const sx of [-1, 1]) g.add(box(0.06, 0.66, 0.06, darkMat, sx * (w / 2 - 0.12), bedY + 0.36, bedZ + bedLen * 0.45));
      }
    }
    // 车轮（前轮带转向枢轴）
    const wheels = [], frontPivots = [];
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      const pivot = new THREE.Group();
      pivot.position.set(sx * (w / 2 - 0.06), wy, sz * (len * 0.31));
      pivot.userData.dynamic = true;   // 车轮/转向枢轴不参与车身合批
      const wh = new THREE.Group();
      wh.add(new THREE.Mesh(wheelGeo, tireMat));
      pivot.add(wh); g.add(pivot); wheels.push(wh);
      if (sz > 0) frontPivots.push(pivot);
    }
    g.traverse((o) => { if (o.isMesh) { o.castShadow = false; o.receiveShadow = false; } });   // 阴影白名单：车辆不投影
    g.userData.wheels = wheels;
    g.userData.frontPivots = frontPivots;
    g.userData.tailMat = tailMat;
    if (!noLights) attachHeadlights(g, type);   // V3.8.1: 停放车辆不预建车灯（进车时再挂），省 116 Mesh
    mergeStaticGroup(g);   // V3.8.1 车身按材质合批（模板提取用）
    return g;
  }

  // ---- V4.0 B1：车辆批次共享材质/模板（按车型 × 材质桶建 InstancedMesh）----
  const carRoleMats = {
    // C9：车身漆升级 Phong（高光/清漆感，实例色仍为漆色）；其余角色保持 Lambert 控制开销
    body: new THREE.MeshStandardMaterial({ color: 0xffffff, metalness: 0.30, roughness: 0.42 }),      // 实例色 = 车身漆色（C9 PBR）
    dark: new THREE.MeshLambertMaterial({ color: 0x171b20 }),      // 玻璃/保险杠/底盘
    head: new THREE.MeshBasicMaterial({ color: 0xfff0c2 }),
    tail: new THREE.MeshBasicMaterial({ color: 0xffffff }),        // 实例色 = 尾灯（默认 0x8a1d16 / 刹车 0xff3a2c）
    taxi: new THREE.MeshLambertMaterial({ color: 0xfff2b0 }),
    stripe: new THREE.MeshLambertMaterial({ color: 0xffc43a }),
  };
  const carTemplates = new Map();
  const carBatches = new Map();
  const allCarBatches = [];
  let wheelBatch = null, hubBatch = null;
  const _IDENT = new THREE.Matrix4();

  function roleOfMaterial(mat) {
    // 模板构建时已在材质 userData.role 显式标注角色；颜色仅在外部/旧材质缺标注时兜底。
    if (mat && mat.userData && mat.userData.role) return mat.userData.role;
    const hex = mat && mat.color ? mat.color.getHex() : 0;
    if (mat && mat.isMeshBasicMaterial) return hex === 0xfff0c2 ? 'head' : 'tail';
    if (hex === 0xffffff) return 'body';
    if (hex === 0x171b20) return 'dark';
    if (hex === 0xfff2b0) return 'taxi';
    if (hex === 0xffc43a) return 'stripe';
    return null;
  }
  // 容量按车数推导并留余量（PARKED_CAR_COUNT / TRAFFIC_COUNT 与 core/constants.js 单一口径）：
  // 每车型-材质桶容量 = 停放 58 + 车流 18 + 8 预留；车轮批次 = 4 轮 × (58+18) + 64 预留（16 辆余量）。
  const CAR_BATCH_CAP = PARKED_CAR_COUNT + TRAFFIC_COUNT + 8;
  const WHEEL_BATCH_CAP = (PARKED_CAR_COUNT + TRAFFIC_COUNT) * 4 + 64;
  function getCarTemplate(type) {
    let tpl = carTemplates.get(type.name);
    if (tpl) return tpl;
    const raw = buildRawCarModel(type, 0xffffff, true);
    const buckets = {};
    for (const c of raw.children) {
      if (!c.isMesh || !c.userData.merged) continue;
      const role = roleOfMaterial(c.material);
      if (role && !buckets[role]) buckets[role] = c.geometry;
    }
    tpl = { buckets };
    carTemplates.set(type.name, tpl);
    return tpl;
  }
  function getCarBatch(type, role) {
    const key = `${type.name}:${role}`;
    let b = carBatches.get(key);
    if (b) return b;
    const tpl = getCarTemplate(type);
    const geo = tpl.buckets[role];
    const mat = carRoleMats[role];
    if (!geo || !mat) return null;
    const colored = role === 'body' || role === 'tail';
    b = createInstancedBatch({ THREE, geometry: geo, material: mat, capacity: CAR_BATCH_CAP, colored, castShadow: false, receiveShadow: false, name: `car:${key}` });
    getScene().add(b.mesh);
    carBatches.set(key, b);
    allCarBatches.push(b);
    return b;
  }
  function getWheelBatch() {
    if (wheelBatch) return wheelBatch;
    const wg = new THREE.CylinderGeometry(0.44, 0.44, 0.32, 14); wg.rotateZ(Math.PI / 2);
    const wm = new THREE.MeshLambertMaterial({ color: 0x13161a });
    wheelBatch = createInstancedBatch({ THREE, geometry: wg, material: wm, capacity: WHEEL_BATCH_CAP, colored: false, castShadow: false, receiveShadow: false, name: 'car:wheels' });
    getScene().add(wheelBatch.mesh);
    allCarBatches.push(wheelBatch);
    return wheelBatch;
  }
  // C7：轮毂批次（银色多辐圆盘，与车轮同槽位/同矩阵）
  function getHubBatch() {
    if (hubBatch) return hubBatch;
    const hg = new THREE.CylinderGeometry(0.25, 0.25, 0.35, 10); hg.rotateZ(Math.PI / 2);
    const hm = new THREE.MeshStandardMaterial({ color: 0x9aa2ab, metalness: 0.82, roughness: 0.34 });
    hubBatch = createInstancedBatch({ THREE, geometry: hg, material: hm, capacity: WHEEL_BATCH_CAP, colored: false, castShadow: false, receiveShadow: false, name: 'car:hubs' });
    getScene().add(hubBatch.mesh);
    allCarBatches.push(hubBatch);
    return hubBatch;
  }

  function makeCarModel(type, color, noLights) {
    const g = new THREE.Group();
    g.rotation.order = 'YXZ';
    const tpl = getCarTemplate(type);
    const parts = [];
    for (const role of Object.keys(tpl.buckets)) {
      const batch = getCarBatch(type, role);
      if (!batch) continue;
      const slot = batch.alloc();
      if (role === 'body') batch.setColorAt(slot, color);
      else if (role === 'tail') batch.setColorAt(slot, 0x8a1d16);
      batch.setMatrixAt(slot, _IDENT);
      parts.push({ role, batch, slot });
    }
    const wb = getWheelBatch();
    const hb = getHubBatch();
    const wheels = [], frontPivots = [], wheelSlots = [];
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      const pivot = new THREE.Group();
      pivot.position.set(sx * (type.w / 2 - 0.06), 0.44, sz * (type.len * 0.31));
      pivot.userData.dynamic = true;
      const wh = new THREE.Object3D();
      pivot.add(wh); g.add(pivot); wheels.push(wh);
      if (sz > 0) frontPivots.push(pivot);
      const slot = wb.alloc();
      wb.setMatrixAt(slot, _IDENT);
      const hubSlot = hb.alloc();
      hb.setMatrixAt(hubSlot, _IDENT);
      wheelSlots.push({ slot, hubSlot, proxy: wh });
    }
    g.userData.wheels = wheels;
    g.userData.frontPivots = frontPivots;
    const tailPart = parts.find((p) => p.role === 'tail');
    const tailState = { hex: 0x8a1d16 };
    g.userData.tailMat = { color: { setHex(h) { if (tailState.hex === h) return; tailState.hex = h; if (tailPart) tailPart.batch.setColorAt(tailPart.slot, h); } } };   // 尾灯颜色写入实例色
    g.userData.carBatch = { model: g, parts, wheels: wheelSlots, frontPivots, lastModel: null, lastWheels: new Array(wheelSlots.length).fill(null), sig: new Float64Array(6 + wheelSlots.length + frontPivots.length) };
    if (!noLights) attachHeadlights(g, type);
    return g;
  }

  function _matClose(a, b) {
    // 实例矩阵按 float32 存储；大世界坐标（工程范围约 ±8,000 m）float64→float32 量化误差约 8,000×6e-8 ≈ 5e-4，
    // 故容差取 2e-3（2 mm，约 4× 余量）避免静止车因量化噪声每帧重复上传。
    for (let i = 0; i < 16; i++) if (Math.abs(a[i] - b[i]) > 2e-3) return false;
    return true;
  }
  // 轻量姿态签名：位置/旋转 + 4 轮自转 + 前轮转向；未变化（58 辆停放车 + 静止车流）直接跳过，不做 matrixWorld 递归与矩阵比较。
  function _poseSigChanged(g, e) {
    const s = e.sig, p = g.position, r = g.rotation;
    let ch = false, k = 0;
    if (s[0] !== p.x) ch = true; s[0] = p.x;
    if (s[1] !== p.y) ch = true; s[1] = p.y;
    if (s[2] !== p.z) ch = true; s[2] = p.z;
    if (s[3] !== r.x) ch = true; s[3] = r.x;
    if (s[4] !== r.y) ch = true; s[4] = r.y;
    if (s[5] !== r.z) ch = true; s[5] = r.z;
    k = 6;
    for (let i = 0; i < e.wheels.length; i++) { const v = e.wheels[i].proxy.rotation.x; if (s[k] !== v) ch = true; s[k] = v; k++; }
    for (let i = 0; i < e.frontPivots.length; i++) { const v = e.frontPivots[i].rotation.y; if (s[k] !== v) ch = true; s[k] = v; k++; }
    return ch;
  }
  // 每帧同步：停放/静止车跳过；仅变化的车更新矩阵，且只对 dirty 批次调用 flush()（updateRange 局部上传）。
  function syncCarBatches() {
    const syncOne = (car) => {
      const g = car && car.model;
      const e = g && g.userData && g.userData.carBatch;
      if (!e) return;
      if (!_poseSigChanged(g, e)) return;
      g.updateMatrixWorld(true);
      const me = g.matrixWorld.elements;
      if (!e.lastModel || !_matClose(e.lastModel, me)) {
        e.lastModel = new Float32Array(me);
        for (const p of e.parts) p.batch.setMatrixAt(p.slot, g.matrixWorld);
      }
      for (let i = 0; i < e.wheels.length; i++) {
        const ws = e.wheels[i];
        const wm = ws.proxy.matrixWorld.elements;
        if (!e.lastWheels[i] || !_matClose(e.lastWheels[i], wm)) {
          e.lastWheels[i] = new Float32Array(wm);
          wheelBatch.setMatrixAt(ws.slot, ws.proxy.matrixWorld);
          if (hubBatch && ws.hubSlot !== undefined) hubBatch.setMatrixAt(ws.hubSlot, ws.proxy.matrixWorld);
        }
      }
    };
    if (!wheelBatch) return;
    for (const car of cars) syncOne(car);
    for (const tr of traffic) syncOne(tr);
    for (const b of allCarBatches) if (b.hasChanges()) b.flush();
  }
  function carBatchStats() {
    return { totalBatches: allCarBatches.length, batches: allCarBatches.map((b) => b.stats()) };
  }
  // ---- C7：碰撞受损 —— 3 级损伤（车漆变暗+烟灰、车身微倾、≥2 级持续冒烟），只改实例色/姿态，零新增 draw call ----
  function _damagedColor(hex, dmg) {
    const c = new THREE.Color(hex);
    const f = 1 - 0.16 * dmg;
    c.r *= f; c.g *= f; c.b *= f;
    c.r += 0.035 * dmg; c.g += 0.036 * dmg; c.b += 0.038 * dmg;
    return c.getHex();
  }
  function applyCarDamage(car, vn) {
    if (!car || !car.model || !(vn > 3.5)) return (car && car.damage) || 0;
    const before = car.damage || 0;
    const dmg = Math.min(3, before + (vn > 13 ? 2 : 1));
    if (dmg === before) return dmg;
    car.damage = dmg;
    const e = car.model.userData && car.model.userData.carBatch;
    const body = e && e.parts.find((p) => p.role === 'body');
    if (body) body.batch.setColorAt(body.slot, _damagedColor(car.color !== undefined ? car.color : (car.baseColor || 0x9aa0a6), dmg));
    car.dmgRoll = dmg >= 2 ? (dmg === 3 ? -0.032 : 0.02) : 0;
    car.dmgPitch = dmg >= 2 ? 0.015 : 0;
    return dmg;
  }
  function _damageSmoke(car, dt, x, z) {
    if ((car.damage || 0) < 2) return;
    car.dmgSmokeT = (car.dmgSmokeT || 0) + dt;
    if (car.dmgSmokeT < 0.32) return;
    car.dmgSmokeT = 0;
    const h = car.heading || 0, y = groundH(x, z);
    spawnPuff('smoke', x + Math.sin(h) * (car.type.len || 4.5) * 0.3, y + 1.05, z + Math.cos(h) * (car.type.len || 4.5) * 0.3, 0.65, 0.9, { op: 0.3, color: 0x6d6f76 });
  }
  function carStats() {
    const types = {}, levels = [0, 0, 0, 0], damagedList = [];
    let damaged = 0, total = 0;
    for (const c of [...cars, ...traffic]) {
      total++;
      const nm = c.type ? c.type.name : '?';
      types[nm] = (types[nm] || 0) + 1;
      const d = c.damage || 0;
      levels[d] = (levels[d] || 0) + 1;
      if (d > 0) { damaged++; damagedList.push({ type: nm, d, color: c.color, x: Math.round(c.x), z: Math.round(c.z) }); }
    }
    const out = { parked: cars.length, traffic: traffic.length, total, types, damaged, levels, damagedList, hubBatch: !!hubBatch };
    if (typeof window !== 'undefined') window.__zgC7Cars = out;
    return out;
  }

  function spawnCars() {
    const rng = (() => { let s = 20261222; return () => { s = (s * 1664525 + 1013904223) % 4294967296; return s / 4294967296; }; })();
    const candidates = DATA.roads.filter((r) => r.c <= 2 && r.w >= 5 && r.p.length >= 6 && /[\u4e00-\u9fa5]/.test(r.n));
    let placed = 0, guard = 0;
    const used = new Set();
    while (placed < PARKED_CAR_COUNT && guard++ < 4000) {
      const r = candidates[Math.floor(rng() * candidates.length)];
      if (!r || used.has(r)) continue;
      used.add(r);
      const segs = r.p.length / 2 - 1;
      const si = Math.floor(rng() * segs);
      const x1 = r.p[si * 2], z1 = r.p[si * 2 + 1], x2 = r.p[si * 2 + 2], z2 = r.p[si * 2 + 3];
      const len = Math.hypot(x2 - x1, z2 - z1);
      if (len < 18 || len > 400) continue;
      const t = 0.3 + rng() * 0.4;
      const dx = (x2 - x1) / len, dz = (z2 - z1) / len;
      const off = r.w / 2 - 1.6;
      const x = x1 + (x2 - x1) * t - dz * off, z = z1 + (z2 - z1) * t + dx * off;
      if (buildingAt(x, z)) continue;
      const ti = rng() < 0.22 ? 1 : Math.floor(rng() * CAR_TYPES.length);
      const type = CAR_TYPES[ti];
      const color = type.taxi ? 0xffc43a : CAR_COLORS[Math.floor(rng() * CAR_COLORS.length)];
      const model = makeCarModel(type, color, true);
      const heading = Math.atan2(dx, dz);
      model.position.set(x, groundH(x, z), z);
      model.rotation.y = heading;
      getScene().add(model);
      cars.push({ model, type, x, z, heading, speed: 0, occupied: false, color, baseColor: color, damage: 0, vx: 0, vz: 0, steer: 0, roll: 0, pitch: 0, smokeT: 0 });
      placed++;
    }
    buildTraffic();
  }

  // ---- 巡航车流：沿主干道车道匀速行驶，到路端折返 ----
  function buildTraffic() {
    let s = 777001;
    const rng = () => { s = (s * 1664525 + 1013904223) % 4294967296; return s / 4294967296; };
    const cands = DATA.roads.filter((r) => r.c <= 1 && r.w >= 9 && r.p.length >= 18);
    let guard = 0;
    while (traffic.length < TRAFFIC_COUNT && cands.length && guard++ < 400) {
      const k = Math.floor(rng() * cands.length);
      const r = cands[k];
      let L = 0;
      for (let i = 0; i < r.p.length - 2; i += 2) L += Math.hypot(r.p[i + 2] - r.p[i], r.p[i + 3] - r.p[i + 1]);
      cands.splice(k, 1);
      if (L < 280) continue;
      const ri = rng();
      const type = CAR_TYPES[ri < 0.28 ? 1 : ri < 0.42 ? 3 : ri < 0.58 ? 4 : ri < 0.76 ? 0 : 2];
      const color = type.taxi ? 0xffc43a : CAR_COLORS[Math.floor(rng() * CAR_COLORS.length)];
      const model = makeCarModel(type, color);
      if (model.userData.lights) model.userData.lights.always = true;   // AI 车流夜间常亮前照灯
      getScene().add(model);
      traffic.push({ model, type, road: r, total: L, t: 20 + rng() * (L - 40), dir: rng() < 0.5 ? 1 : -1, speed: 8.5 + rng() * 4.5, heading: 0, x: r.p[0], z: r.p[1], color, baseColor: color, damage: 0 });
    }
  }
  function trafficPose(tr, dist, out) {
    const p = tr.road.p; let acc = dist;
    for (let i = 0; i < p.length - 2; i += 2) {
      const x1 = p[i], z1 = p[i + 1], x2 = p[i + 2], z2 = p[i + 3];
      const L = Math.hypot(x2 - x1, z2 - z1);
      if (acc <= L || i === p.length - 4) {
        const t = L > 0 ? clamp(acc / L, 0, 1) : 0;
        out.x = x1 + (x2 - x1) * t; out.z = z1 + (z2 - z1) * t;
        out.tx = (x2 - x1) / (L || 1); out.tz = (z2 - z1) / (L || 1);
        return out;
      }
      acc -= L;
    }
    return out;
  }
  const _tp = { x: 0, z: 0, tx: 0, tz: 1 };
  function updateTraffic(dt) {
    const pc = getPlayer().inCar || null;
    for (const tr of traffic) {
      let spd = tr.speed;
      if (tr.stun > 0) { tr.stun -= dt; spd *= 0.1; }   // 被玩家车撞后短暂失控
      // ---- 前方感知：减速让行 + 横向避让（V2.8）----
      // 静态障碍（停放车 / 行人 / 步行玩家）：就近绕行并减速；动态障碍（车流 / 玩家车）：跟车减速，
      // 前车明显更慢或停下时借道绕行。卡死超过 4.5 s 会短暂无视静态障碍（ghost），防止永久堵死。
      if (tr.ghostT > 0) tr.ghostT -= dt;
      const ghost = tr.ghostT > 0;
      const hx = Math.sin(tr.heading), hz = Math.cos(tr.heading);
      let slow = 1, avoidT = 0;
      const scan = (ox, oz, half, dynamic, tSpd) => {
        const rx = ox - tr.x, rz = oz - tr.z;
        const along = rx * hx + rz * hz;
        if (along < 1.2 || along > 26) return;
        const lat = -rx * hz + rz * hx;               // >0：障碍在行进方向右侧
        const lim = half + 1.5;
        if (Math.abs(lat) > lim) return;
        if (!dynamic && ghost) return;
        const f = dynamic ? clamp((along - half - 5.5) / 13, 0, 1) : clamp((along - half - 2.6) / 9, 0, 1);
        if (f < slow) slow = f;
        if (!dynamic || tSpd < tr.speed * 0.65) {
          const shift = (lat > 0 ? -1 : 1) * 2.8;     // 往障碍另一侧让
          if (Math.abs(shift) > Math.abs(avoidT)) avoidT = shift;
        }
      };
      if (pc) scan(pc.x, pc.z, 1.5, true, pc.vx * hx + pc.vz * hz);
      else scan(getPlayer().pos.x, getPlayer().pos.z, 0.6, false, 0);
      for (const o of traffic) {
        if (o === tr) continue;
        const rx = o.x - tr.x, rz = o.z - tr.z;
        if (rx * rx + rz * rz > 900) continue;
        scan(o.x, o.z, 1.5, true, o.vx * hx + o.vz * hz);
      }
      for (const c of cars) {
        if (c.occupied) continue;
        const rx = c.x - tr.x, rz = c.z - tr.z;
        if (rx * rx + rz * rz > 676) continue;
        scan(c.x, c.z, 1.5, false, 0);
      }
      for (const p of getPeds()) {                          // 车让人
        const rx = p.x - tr.x, rz = p.z - tr.z;
        if (rx * rx + rz * rz > 256) continue;
        scan(p.x, p.z, 0.45, false, 0);
      }
      // 绕行保持：发现障碍后锁住避让方向 1.8 s，避免在临界线上来回抖
      if (avoidT !== 0) { tr.avoidHold = 1.8; tr.avoidDir = Math.sign(avoidT); }
      else if ((tr.avoidHold || 0) > 0) tr.avoidHold = Math.max(0, tr.avoidHold - dt);
      const maxShift = Math.max(0, tr.road.w / 2 - 1.1);
      const targetAvoid = (tr.avoidHold || 0) > 0 ? clamp((tr.avoidDir || 0) * 2.8, -maxShift, maxShift) : 0;
      tr.avoid = lerp(tr.avoid || 0, targetAvoid, Math.min(1, dt * 2.6));
      if (Math.abs(tr.avoid - targetAvoid) < 0.02) tr.avoid = targetAvoid;
      spd *= Math.max(0.03, slow);
      tr.stuckT = spd < 0.6 ? (tr.stuckT || 0) + dt : 0;
      if (tr.stuckT > 4.5) { tr.stuckT = 0; tr.ghostT = 2.5; }
      tr.curSpd = spd;
      tr.t += spd * dt * tr.dir;
      if (tr.t > tr.total - 8) { tr.t = tr.total - 8; tr.dir = -1; }
      else if (tr.t < 8) { tr.t = 8; tr.dir = 1; }
      const pose = trafficPose(tr, tr.t, _tp);
      const dx = pose.tx * tr.dir, dz = pose.tz * tr.dir;
      const off = tr.road.w / 2 - 1.9 + (tr.avoid || 0);
      // 被动偏移（车辆碰撞冲量）与偏移回正
      let ox = tr.ox || 0, oz = tr.oz || 0;
      if (tr.ovx || tr.ovz || ox || oz) {
        ox += (tr.ovx || 0) * dt; oz += (tr.ovz || 0) * dt;
        const k = Math.exp(-dt * 2.4), rec = Math.exp(-dt * 0.55);
        tr.ovx = (tr.ovx || 0) * k; tr.ovz = (tr.ovz || 0) * k;
        if (Math.abs(tr.ovx) < 0.08) tr.ovx = 0; if (Math.abs(tr.ovz) < 0.08) tr.ovz = 0;
        ox *= rec; oz *= rec;
        if (Math.abs(ox) < 0.03) ox = 0; if (Math.abs(oz) < 0.03) oz = 0;
        tr.ox = ox; tr.oz = oz;
      }
      const x = pose.x - dz * off + ox, z = pose.z + dx * off + oz;
      const want = Math.atan2(dx, dz);
      if (tr.spin) {
        tr.heading += tr.spin * dt;
        tr.spin *= Math.exp(-dt * 1.5);
        if (Math.abs(tr.spin) < 0.015) tr.spin = 0;
      } else {
        let dh = want - tr.heading;
        while (dh > Math.PI) dh -= TAU; while (dh < -Math.PI) dh += TAU;
        tr.heading += dh * Math.min(1, dt * 5);
      }
      tr.x = x; tr.z = z;
      tr.vx = dx * spd; tr.vz = dz * spd;
      tr.model.position.set(x, groundH(x, z), z);
      tr.model.rotation.set(tr.dmgPitch || 0, tr.heading, tr.dmgRoll || 0);
      const wheels = tr.model.userData.wheels || [];
      for (const w of wheels) w.rotation.x += spd * dt * 2.4;
      _damageSmoke(tr, dt, x, z);
      // 绕行失败时蹭到停放车：把停放车顶开
      for (const c of cars) {
        if (c.occupied) continue;
        const rx = c.x - x, rz = c.z - z;
        const d2 = rx * rx + rz * rz;
        const rr = (tr.type.len + c.type.len) * 0.33;
        if (d2 > rr * rr || d2 < 1e-4) continue;
        const d = Math.sqrt(d2), nx = rx / d, nz = rz / d;
        const vn = (tr.vx - (c.kvx || 0)) * nx + (tr.vz - (c.kvz || 0)) * nz;
        if (vn > 0.5) {
          const push = Math.min(14, vn * 0.7);
          c.kvx = (c.kvx || 0) + nx * push; c.kvz = (c.kvz || 0) + nz * push;
          c.kspin = (c.kspin || 0) + (rand(0, 1) < 0.5 ? -1 : 1) * Math.min(1.6, push * 0.12);
          applyCarDamage(c, vn); applyCarDamage(tr, vn);
          tr.vx *= 0.6; tr.vz *= 0.6;
          sfx('thud');
          spawnPuff('dust', (x + c.x) / 2, groundH(x, z) + 0.8, (z + c.z) / 2, 1.6, 0.7, { op: 0.35 });
        }
      }
      // 来不及避让时撞到行人（不计分，只倒地）
      if (spd > 2.5) hitPeds(x + dx * tr.type.len * 0.4, z + dz * tr.type.len * 0.4, dx * spd, dz * spd, tr.type.len * 0.85, tr.type.w, true);
    }
  }
  // 车-车碰撞：把玩家车与车流 / 停放车的接触冲量放进统一入口
  function _crashFx(x, z, vn) {
    const y = groundH(x, z);
    sfx(vn > 9 ? 'boom' : 'thud');
    setCamShake(Math.max(getCamShake(), Math.min(0.7, vn * 0.04)));
    spawnPuff('dust', x, y + 0.9, z, 1.6 + vn * 0.08, 0.8, { op: 0.4 });
    if (vn > 9) {
      spawnPuff('smoke', x, y + 0.7, z, 2.2, 1.2, { op: 0.5, color: 0x8c8c94 });
      spawnDebrisBurst(x, y + 1.0, z, 6, [190, 190, 200], 4 + vn * 0.25);
    }
    addScore(Math.round(20 + vn * 6));
    state.crashes = (state.crashes || 0) + 1;
    if (vn > 14) toast(`猛烈碰撞 · 撞车 ${state.crashes}`, 'gold');
  }
  function collidePlayerCar(car) {
    // 1) 与 AI 车流
    for (const tr of traffic) {
      const dx = tr.x - car.x, dz = tr.z - car.z;
      const rr = (car.type.len + tr.type.len) * 0.33;
      const d2 = dx * dx + dz * dz;
      if (d2 >= rr * rr || d2 < 1e-4) continue;
      const d = Math.sqrt(d2), nx = dx / d, nz = dz / d;
      const vn = car.vx * nx + car.vz * nz;
      car.x -= nx * (rr - d) * 0.55; car.z -= nz * (rr - d) * 0.55;
      if (vn > 0.6) {
        const push = Math.min(24, vn * 0.75);
        tr.ovx = (tr.ovx || 0) + nx * push; tr.ovz = (tr.ovz || 0) + nz * push;
        tr.spin = (tr.spin || 0) + (rand(0, 1) < 0.5 ? -1 : 1) * Math.min(2.4, push * 0.13);
        tr.stun = 1.8;
        car.vx -= nx * vn * 0.5; car.vz -= nz * vn * 0.5;
        applyCarDamage(car, vn); applyCarDamage(tr, vn);
        _crashFx((car.x + tr.x) / 2, (car.z + tr.z) / 2, vn);
      }
    }
    // 2) 与停放车（被撞后滑出去）
    for (const c of cars) {
      if (c === car || c.occupied) continue;
      const dx = c.x - car.x, dz = c.z - car.z;
      const rr = (car.type.len + c.type.len) * 0.33;
      const d2 = dx * dx + dz * dz;
      if (d2 >= rr * rr || d2 < 1e-4) continue;
      const d = Math.sqrt(d2), nx = dx / d, nz = dz / d;
      const vn = car.vx * nx + car.vz * nz;
      car.x -= nx * (rr - d) * 0.6; car.z -= nz * (rr - d) * 0.6;
      if (vn > 0.6) {
        const push = Math.min(24, vn * 0.82);
        c.kvx = (c.kvx || 0) + nx * push; c.kvz = (c.kvz || 0) + nz * push;
        c.kspin = (c.kspin || 0) + (rand(0, 1) < 0.5 ? -1 : 1) * Math.min(2.4, push * 0.14);
        car.vx -= nx * vn * 0.55; car.vz -= nz * vn * 0.55;
        applyCarDamage(car, vn); applyCarDamage(c, vn);
        _crashFx((car.x + c.x) / 2, (car.z + c.z) / 2, vn);
      }
    }
    // 3) 撞到行人
    const fx = Math.sin(car.heading), fz = Math.cos(car.heading);
    hitPeds(car.x + fx * car.type.len * 0.4, car.z + fz * car.type.len * 0.4, car.vx, car.vz, car.type.len * 0.85, car.type.w);
    // 4) 撞倒路灯（车头 / 车身中 / 车尾三点检测）
    const spd4 = Math.hypot(car.vx, car.vz);
    if (spd4 > 4 && LAMPS.length) {
      const r = car.type.w * 0.5 + 0.5;
      let hitLamp = false;
      for (const s of [-0.32, 0, 0.32]) {
        if (knockLamp(car.x + fx * car.type.len * s, car.z + fz * car.type.len * s, r, car.vx, car.vz, spd4)) { hitLamp = true; break; }
      }
      if (hitLamp) { car.vx *= 0.86; car.vz *= 0.86; }
    }
  }
  function updateLooseCars(dt) {
    for (const c of cars) {
      if (c.occupied) continue;
      if (!c.kvx && !c.kvz && !c.kspin) continue;
      const nx = c.x + (c.kvx || 0) * dt, nz = c.z + (c.kvz || 0) * dt;
      if (buildingAt(nx, nz)) {
        c.kvx = (c.kvx || 0) * -0.25; c.kvz = (c.kvz || 0) * -0.25; c.kspin = (c.kspin || 0) * -0.3;
      } else { c.x = nx; c.z = nz; }
      const k = Math.exp(-dt * 3.0);
      c.kvx = (c.kvx || 0) * k; c.kvz = (c.kvz || 0) * k;
      c.kspin = (c.kspin || 0) * Math.exp(-dt * 2.4);
      if (Math.abs(c.kvx) < 0.06) c.kvx = 0; if (Math.abs(c.kvz) < 0.06) c.kvz = 0;
      if (Math.abs(c.kspin) < 0.02) c.kspin = 0;
      c.heading += (c.kspin || 0) * dt;
      c.model.position.set(c.x, groundH(c.x, c.z), c.z);
      c.model.rotation.set(c.dmgPitch || 0, c.heading, c.dmgRoll || 0);
      _damageSmoke(c, dt, c.x, c.z);
      // 撞到停放的其它车 / 行人 / 路灯
      const kv = Math.hypot(c.kvx || 0, c.kvz || 0);
      if (kv > 3.5 && !c.dmgHitCd) { c.dmgHitCd = 0.4; applyCarDamage(c, kv); }
      if (c.dmgHitCd) c.dmgHitCd = Math.max(0, c.dmgHitCd - dt);
      hitPeds(c.x, c.z, c.kvx || 0, c.kvz || 0, c.type.len, c.type.w);
      if (kv > 4) knockLamp(c.x, c.z, c.type.w * 0.5 + 0.5, c.kvx, c.kvz, kv);
    }
  }

  return { makeCarModel, spawnCars, buildTraffic, trafficPose, updateTraffic, _crashFx, collidePlayerCar, updateLooseCars, syncCarBatches, carBatchStats, applyCarDamage, carStats };
}
