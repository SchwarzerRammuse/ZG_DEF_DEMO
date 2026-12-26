// V4.0 A1 模块拆分 · world/scenery：行道树/路灯 InstancedMesh 合批、路灯光斑与车辆头灯
// 原 game.js 的 LAMPS / lampMeshes / lampPoolMat / lampPoolMesh / headCone* / headPool* / carLights
// 与 buildScenery / attachHeadlights / updateCarLights 逐字迁出。
// V4.0 B1：车灯（锥形光束 + 地面光斑）由每车 2 Mesh 改为两支 InstancedMesh 批次。
// R16 返工：AI 车流各占专用槽，玩家车改用 1 个共享槽（按当前 player.inCar 动态写入），避免换乘不同停放车耗尽容量。
import { createInstancedBatch } from '../render/instanced-batch.js';
import { MATERIAL_IDS, tagMaterial } from '../render/material-id.js';
import { TRAFFIC_COUNT } from '../core/constants.js';
export function createScenery({ THREE, DATA, LM, TAU, terrSample, groundH, buildingAt, pointInPoly, isInWater, BR, bridgeDeckAt, TN_SEGS, inTunnel, getQuality, getScene, getState, getPlayer, TIME_MODES, makeCanvas, makeGlowTexture, makeBeamTexture, knockLamp, LAMPS }) {
  let lampGlowMat = null, lampMeshes = null, lampPoolMat = null, lampPoolMesh = null;
  let headConeGeo = null, headPoolGeo = null, headConeMat = null, headPoolMat = null;
  const carLights = [];
  let headConeBatch = null, headPoolBatch = null;
  let playerLight = null;                 // 玩家当前车共享灯槽（不随不同停放车累加）
  let playerConeSlot = -1, playerPoolSlot = -1;
  const HEADLIGHT_CAP = TRAFFIC_COUNT + 1 + 4;   // 18 AI 专用槽 + 1 玩家共享槽 + 4 余量（R18 P3-3：车流数须与 TRAFFIC_COUNT 同步改动本式）
  const _hlZero = new THREE.Matrix4().makeScale(0, 0, 0);
  const _hlM = new THREE.Matrix4();
  // =====================================================================
  //  SCENERY: 树木 + 路灯（InstancedMesh 合批）
  // =====================================================================
  // （makeGlowTexture / makeBeamTexture 已迁至 render/textures.js）

  function buildScenery() {
    let seedNum = 998244353;
    const rng = () => { seedNum = (seedNum * 1664525 + 1013904223) >>> 0; return seedNum / 4294967296; };
    const nearLM = (x, z, r) => { for (const lm of LM) if ((lm.x - x) ** 2 + (lm.z - z) ** 2 < r * r) return true; return false; };
    const trees = [];
    const addTrees = (list, density, capPer, minScale, maxScale) => {
      for (const poly of list) {
        // R39：彩灯公园多边形内植被由 city/caideng-park.js 按卫星实景统一栽植（含纪念塔/圆花园/门楼净空），不再叠撒全局行道树
        if (list === DATA.parks && pointInPoly(-3739, 529, poly.p)) continue;
        const p = poly.p;
        let a = 1e9, b = -1e9, c = 1e9, d = -1e9;
        for (let i = 0; i < p.length; i += 2) { a = Math.min(a, p[i]); b = Math.max(b, p[i]); c = Math.min(c, p[i + 1]); d = Math.max(d, p[i + 1]); }
        const area = (b - a) * (d - c);
        if (area < 140) continue;
        const want = Math.min(capPer, Math.max(2, Math.round(area / density)));
        let tries = want * 3, placed = 0;
        while (placed < want && tries-- > 0 && trees.length < 5200) {
          const x = a + rng() * (b - a), z = c + rng() * (d - c);
          if (!pointInPoly(x, z, p)) continue;
          if (buildingAt(x, z) || isInWater(x, z) || nearLM(x, z, 62)) continue;
          if (BR.count && bridgeDeckAt(x, z) > terrSample(x, z) + 0.22) continue; // 桥面投影内不种树
          if (TN_SEGS.length && inTunnel(x, z)) continue; // 隧道罩内不种树
          trees.push({ x, z, s: minScale + rng() * (maxScale - minScale), rot: rng() * TAU, hue: rng() });
          placed++;
        }
      }
    };
    addTrees(DATA.parks, 58, 95, 1.05, 1.75);
    addTrees(DATA.greens, 260, 14, 0.8, 1.35);
    addTrees(DATA.forests, 90, 220, 1.15, 1.95);

    const dummy = new THREE.Object3D(), col = new THREE.Color();
    if (trees.length) {
      const N = trees.length;
      const trunkGeo = new THREE.CylinderGeometry(0.16, 0.3, 1, 6); trunkGeo.translate(0, 0.5, 0);
      const crownGeo = new THREE.IcosahedronGeometry(1, getQuality() === 'high' ? 1 : 0);   // V3.8.1: mid/low 树冠 20 面（省 ~450k 三角）
      const trunkMesh = new THREE.InstancedMesh(trunkGeo, tagMaterial(new THREE.MeshLambertMaterial({ color: 0xffffff }), MATERIAL_IDS.SCENERY), N);
      const crownMesh = new THREE.InstancedMesh(crownGeo, tagMaterial(new THREE.MeshLambertMaterial({ color: 0xffffff }), MATERIAL_IDS.SCENERY), N);
      const crownPal = [[60, 122, 66], [74, 140, 74], [50, 106, 64], [92, 152, 80], [102, 160, 86], [126, 148, 72]];
      const trunkPal = [[92, 66, 46], [104, 76, 52], [78, 56, 42]];
      for (let i = 0; i < N; i++) {
        const t = trees[i];
        const th = (2.4 + t.hue * 1.7) * t.s;
        const ty = terrSample(t.x, t.z) - 0.15;
        dummy.position.set(t.x, ty, t.z); dummy.rotation.set(0, t.rot, 0); dummy.scale.set(t.s, th, t.s); dummy.updateMatrix();
        trunkMesh.setMatrixAt(i, dummy.matrix);
        const tp = trunkPal[i % 3]; col.setRGB(tp[0] / 255, tp[1] / 255, tp[2] / 255); trunkMesh.setColorAt(i, col);
        const cr = (2.0 + (1 - t.hue) * 1.15) * t.s;
        dummy.position.set(t.x, ty + th + cr * 0.56, t.z); dummy.rotation.set(0, t.rot, 0); dummy.scale.set(cr, cr * (0.92 + t.hue * 0.4), cr); dummy.updateMatrix();
        crownMesh.setMatrixAt(i, dummy.matrix);
        const cp = crownPal[Math.floor(t.hue * 131) % crownPal.length]; col.setRGB(cp[0] / 255, cp[1] / 255, cp[2] / 255); crownMesh.setColorAt(i, col);
      }
      trunkMesh.castShadow = false; crownMesh.castShadow = true;
      trunkMesh.userData.zgGround = 'tree';   // V3.8.2 S2：供 check-ground 复算落地高差（树干底面即实例原点）
      trunkMesh.frustumCulled = false; crownMesh.frustumCulled = false;
      trunkMesh.instanceMatrix.needsUpdate = true; crownMesh.instanceMatrix.needsUpdate = true;
      if (trunkMesh.instanceColor) trunkMesh.instanceColor.needsUpdate = true;
      if (crownMesh.instanceColor) crownMesh.instanceColor.needsUpdate = true;
      getScene().add(trunkMesh, crownMesh);
    }

    // ---- 路灯：主干道 / 次干道两侧交替 ----
    const lamps = LAMPS; lamps.length = 0;
    for (const r of DATA.roads) {
      if (r.c > 1 || r.w < 8) continue;
      const p = r.p; let acc = 0, side = 1;
      const step = 46;
      for (let i = 0; i < p.length - 2; i += 2) {
        const x1 = p[i], z1 = p[i + 1], x2 = p[i + 2], z2 = p[i + 3];
        const len = Math.hypot(x2 - x1, z2 - z1);
        if (len < 1) continue;
        const dx = (x2 - x1) / len, dz = (z2 - z1) / len;
        let d = step - acc;
        while (d < len && lamps.length < 2600) {
          const t = d / len;
          const off = r.w / 2 + 1.0;
          const x = x1 + (x2 - x1) * t - dz * side * off;
          const z = z1 + (z2 - z1) * t + dx * side * off;
          if (!buildingAt(x, z) && !isInWater(x, z) && !nearLM(x, z, 60)) {
            const ax = -dz * side, az = dx * side;
            lamps.push({ x, z, a: Math.atan2(-az, ax), hx: x + ax * 1.72, hz: z + az * 1.72 });
          }
          side = -side; d += step;
        }
        acc = (acc + len) % step;
      }
    }
    if (lamps.length) {
      const NL = lamps.length;
      const poleGeo = new THREE.CylinderGeometry(0.085, 0.15, 7.4, 6); poleGeo.translate(0, 3.7, 0);
      const armGeo = new THREE.BoxGeometry(1.75, 0.1, 0.1); armGeo.translate(0.85, 7.36, 0);
      const headGeo = new THREE.BoxGeometry(0.64, 0.16, 0.3); headGeo.translate(1.72, 7.26, 0);
      const poleMat = tagMaterial(new THREE.MeshLambertMaterial({ color: 0x2c3136 }), MATERIAL_IDS.SCENERY);
      const poleMesh = new THREE.InstancedMesh(poleGeo, poleMat, NL);
      poleMesh.userData.zgGround = 'lamp';   // V3.8.2 S2：供 check-ground 复算落地高差（灯杆底面即实例原点）
      const armMesh = new THREE.InstancedMesh(armGeo, poleMat, NL);
      const headMesh = new THREE.InstancedMesh(headGeo, tagMaterial(new THREE.MeshBasicMaterial({ color: 0xffe2a8 }), MATERIAL_IDS.SCENERY), NL);
      const haloPos = new Float32Array(NL * 3);
      for (let i = 0; i < NL; i++) {
        const L = lamps[i];
        const ly = groundH(L.x, L.z);   // V3.8.2 S2：灯杆落地（此前写死 y=0，与地形高差最大 39 m，灯杆被埋/悬空）
        dummy.position.set(L.x, ly, L.z); dummy.rotation.set(0, L.a, 0); dummy.scale.set(1, 1, 1); dummy.updateMatrix();
        L.y = ly;
        poleMesh.setMatrixAt(i, dummy.matrix); armMesh.setMatrixAt(i, dummy.matrix); headMesh.setMatrixAt(i, dummy.matrix);
        haloPos[i * 3] = L.hx; haloPos[i * 3 + 1] = ly + 7.2; haloPos[i * 3 + 2] = L.hz;
      }
      poleMesh.frustumCulled = false; armMesh.frustumCulled = false; headMesh.frustumCulled = false;
      poleMesh.instanceMatrix.needsUpdate = true; armMesh.instanceMatrix.needsUpdate = true; headMesh.instanceMatrix.needsUpdate = true;
      getScene().add(poleMesh, armMesh, headMesh);
      const haloGeo = new THREE.BufferGeometry();
      haloGeo.setAttribute('position', new THREE.BufferAttribute(haloPos, 3));
      lampGlowMat = new THREE.PointsMaterial({ map: makeGlowTexture(), size: 9.5, sizeAttenuation: true, transparent: true, opacity: 0, color: 0xffc98a, depthWrite: false, blending: THREE.AdditiveBlending, fog: false });
      const halos = new THREE.Points(haloGeo, lampGlowMat);
      halos.frustumCulled = false;
      getScene().add(halos);
      lampMeshes = { pole: poleMesh, arm: armMesh, head: headMesh, halo: haloGeo.getAttribute('position') };
      window.__zgLamps = { count: LAMPS.length, list: LAMPS, meshes: lampMeshes, knock: knockLamp };
      // 夜间地面光斑：每根路灯在灯头正下方一块贴地渐变光斑（白天 opacity=0，不产生明显开销）
      const poolGeo = new THREE.PlaneGeometry(1, 1); poolGeo.rotateX(-Math.PI / 2);
      lampPoolMat = new THREE.MeshBasicMaterial({ map: makeGlowTexture(), color: 0xffc98a, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, fog: false });
      lampPoolMesh = new THREE.InstancedMesh(poolGeo, lampPoolMat, NL);
      lampPoolMesh.frustumCulled = false;
      lampPoolMesh.renderOrder = 2;
      const pd = new THREE.Object3D();
      for (let i = 0; i < NL; i++) {
        const L = lamps[i];
        pd.position.set(L.hx, terrSample(L.hx, L.hz) + 0.16, L.hz);
        pd.rotation.set(0, 0, 0);
        pd.scale.set(11.5, 1, 11.5);
        pd.updateMatrix(); lampPoolMesh.setMatrixAt(i, pd.matrix);
      }
      lampPoolMesh.instanceMatrix.needsUpdate = true;
      getScene().add(lampPoolMesh);
    }
  }

  // 车灯光束贴图：顶点（车头，v=1）亮 → 远端（v=0）淡出
  // 车辆前照灯：锥形光束 + 车头地面光斑（Additive，夜间由 updateCarLights 点亮）
  // 方案 B1：容量契约诊断——TRAFFIC_COUNT AI 专用槽 + 1 玩家共享槽 + 4 余量，禁止按换乘次数重复 alloc
  const headlightDiagnostic = () => `TRAFFIC_COUNT=${TRAFFIC_COUNT} 玩家共享槽=1 CAP=${HEADLIGHT_CAP}；检查是否按换乘次数重复 alloc`;
  function ensureHeadlightBatches() {
    if (headConeBatch) return;
    headConeBatch = createInstancedBatch({ THREE, geometry: headConeGeo, material: headConeMat, capacity: HEADLIGHT_CAP, castShadow: false, receiveShadow: false, name: 'car:headCone', diagnostic: headlightDiagnostic });
    headPoolBatch = createInstancedBatch({ THREE, geometry: headPoolGeo, material: headPoolMat, capacity: HEADLIGHT_CAP, castShadow: false, receiveShadow: false, name: 'car:headPool', diagnostic: headlightDiagnostic });
    headConeBatch.mesh.renderOrder = 4; headPoolBatch.mesh.renderOrder = 3;
    headConeBatch.mesh.visible = false; headPoolBatch.mesh.visible = false;
    getScene().add(headConeBatch.mesh); getScene().add(headPoolBatch.mesh);
  }
  function ensurePlayerLightSlot() {
    if (playerConeSlot >= 0) return;
    playerConeSlot = headConeBatch.alloc();
    playerPoolSlot = headPoolBatch.alloc();
    headConeBatch.setMatrixAt(playerConeSlot, _hlZero);
    headPoolBatch.setMatrixAt(playerPoolSlot, _hlZero);
  }
  function attachHeadlights(g, type, shared = false) {
    if (!headConeGeo) {
      headConeGeo = new THREE.ConeGeometry(2.9, 13, 14, 1, true);
      headConeGeo.rotateX(-Math.PI / 2);
      headConeGeo.translate(0, 0, 6.5);
      headConeMat = new THREE.MeshBasicMaterial({ map: makeBeamTexture(), color: 0xfff1cf, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false, forceSinglePass: true });
      headPoolGeo = new THREE.PlaneGeometry(1, 1); headPoolGeo.rotateX(-Math.PI / 2);
      headPoolMat = new THREE.MeshBasicMaterial({ map: makeGlowTexture(), color: 0xffe2b0, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, fog: false });
    }
    ensureHeadlightBatches();
    const coneLocal = new THREE.Matrix4().makeTranslation(0, 0.74, type.len / 2 - 0.02);
    const poolLocal = new THREE.Matrix4().compose(
      new THREE.Vector3(0, 0.17, type.len / 2 + 6.2),
      new THREE.Quaternion(),
      new THREE.Vector3(7.2, 1, 11.5),
    );
    if (shared) {
      // 玩家车：固定共享 1 个槽，不随进入过的不同停放车增长；enterCar 每次都会调用本函数，
      // 以把共享槽切换到当前车（复用同一车型时 local 矩阵也可能不同）。
      ensurePlayerLightSlot();
      if (playerLight) {
        if (playerLight.shown) {
          headConeBatch.setMatrixAt(playerConeSlot, _hlZero);
          headPoolBatch.setMatrixAt(playerPoolSlot, _hlZero);
          playerLight.shown = false;
        }
        playerLight.model = g; playerLight.coneLocal = coneLocal; playerLight.poolLocal = poolLocal;
      } else {
        playerLight = { model: g, shared: true, coneLocal, poolLocal, shown: false };
      }
      // R18 P3-2：共享条目（playerLight 与 userData.lights）无 coneSlot/poolSlot/shown 字段；B2b 可见性/车灯接入不得按 lights.coneSlot 统一取
      g.userData.lights = { model: g, always: false, shared: true, coneLocal, poolLocal };
      return;
    }
    const entry = {
      model: g, always: false,
      coneSlot: headConeBatch.alloc(), poolSlot: headPoolBatch.alloc(),
      coneLocal, poolLocal, shown: false,
    };
    headConeBatch.setMatrixAt(entry.coneSlot, _hlZero);
    headPoolBatch.setMatrixAt(entry.poolSlot, _hlZero);
    carLights.push(entry);
    g.userData.lights = entry;
  }
  // 只在夜间 / 黄昏点亮：AI 车流（always）+ 玩家当前驾驶的车（共享槽）；每帧只对 on 的实例写 model.matrixWorld × 局部矩阵
  function updateCarLights() {
    if (!headConeBatch) return;
    const T = TIME_MODES[getState().timeIdx];
    const nk = T.night >= 0.5 ? 1 : (T.night > 0.15 ? 0.5 : 0);
    const pcModel = getPlayer() && getPlayer().inCar ? getPlayer().inCar.model : null;
    if (headConeMat) { headConeMat.opacity = 0.13 * nk; headPoolMat.opacity = 0.34 * nk; }
    let anyOn = false;
    for (const cl of carLights) {
      const on = nk > 0 && (cl.always || cl.model === pcModel);
      if (on) {
        anyOn = true;
        cl.model.updateMatrixWorld();
        headConeBatch.setMatrixAt(cl.coneSlot, _hlM.multiplyMatrices(cl.model.matrixWorld, cl.coneLocal));
        headPoolBatch.setMatrixAt(cl.poolSlot, _hlM.multiplyMatrices(cl.model.matrixWorld, cl.poolLocal));
        cl.shown = true;
      } else if (cl.shown) {
        headConeBatch.setMatrixAt(cl.coneSlot, _hlZero);
        headPoolBatch.setMatrixAt(cl.poolSlot, _hlZero);
        cl.shown = false;
      }
    }
    if (playerLight) {
      const on = nk > 0 && playerLight.model === pcModel;
      if (on) {
        anyOn = true;
        playerLight.model.updateMatrixWorld();
        headConeBatch.setMatrixAt(playerConeSlot, _hlM.multiplyMatrices(playerLight.model.matrixWorld, playerLight.coneLocal));
        headPoolBatch.setMatrixAt(playerPoolSlot, _hlM.multiplyMatrices(playerLight.model.matrixWorld, playerLight.poolLocal));
        playerLight.shown = true;
      } else if (playerLight.shown) {
        headConeBatch.setMatrixAt(playerConeSlot, _hlZero);
        headPoolBatch.setMatrixAt(playerPoolSlot, _hlZero);
        playerLight.shown = false;
      }
    }
    const vis = nk > 0 && anyOn;
    headConeBatch.mesh.visible = vis; headPoolBatch.mesh.visible = vis;
    if (headConeBatch.hasChanges()) headConeBatch.flush();
    if (headPoolBatch.hasChanges()) headPoolBatch.flush();
  }

  return { buildScenery, attachHeadlights, updateCarLights, getLampGlowMat: () => lampGlowMat, getLampMeshes: () => lampMeshes, getLampPoolMat: () => lampPoolMat, getLampPoolMesh: () => lampPoolMesh };
}
