// V4.0 A1 模块拆分 · world/scenery：行道树/路灯 InstancedMesh 合批、路灯光斑与车辆头灯
// 原 game.js 的 LAMPS / lampMeshes / lampPoolMat / lampPoolMesh / headCone* / headPool* / carLights
// 与 buildScenery / attachHeadlights / updateCarLights 逐字迁出。
// V4.0 B1：车灯（锥形光束 + 地面光斑）由每车 2 Mesh 改为两支 InstancedMesh 批次。
// R16 返工：AI 车流各占专用槽，玩家车改用 1 个共享槽（按当前 player.inCar 动态写入），避免换乘不同停放车耗尽容量。
import { createInstancedBatch } from '../render/instanced-batch.js';
import { MATERIAL_IDS, tagMaterial } from '../render/material-id.js';
import { TRAFFIC_COUNT } from '../core/constants.js';
import { MODEL_DISTRICT } from '../../tools/landmarks.mjs';
import { ROAD_TREE_EXCLUDE, HOSPITAL_ROADS } from '../../tools/hospital-model.mjs';
export function createScenery({ THREE, DATA, LM, TAU, terrSample, groundH, buildingAt, pointInPoly, isInWater, BR, bridgeDeckAt, TN_SEGS, inTunnel, getQuality, getScene, getState, getPlayer, TIME_MODES, makeCanvas, makeGlowTexture, makeBeamTexture, signAtlas, knockLamp, LAMPS }) {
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
        while (placed < want && tries-- > 0 && trees.length < 7600) {
          const x = a + rng() * (b - a), z = c + rng() * (d - c);
          if (!pointInPoly(x, z, p)) continue;
          if (buildingAt(x, z) || isInWater(x, z) || nearLM(x, z, 62)) continue;
          if (pointInPoly(x, z, HOSPITAL_ROADS.pad)) continue;
          if (BR.count && bridgeDeckAt(x, z) > terrSample(x, z) + 0.22) continue; // 桥面投影内不种树
          if (TN_SEGS.length && inTunnel(x, z)) continue; // 隧道罩内不种树
          trees.push({ x, z, s: minScale + rng() * (maxScale - minScale), rot: rng() * TAU, hue: rng() });
          placed++;
        }
      }
    };
    // R46：树木预算按“卫星可见的成片林荫”优先：龙凤山公园 → forests → greens → 其余公园（此前全城 180 个公园先到先得，把龙凤山与林地挤成稀疏小树）
    addTrees(DATA.parks.filter((p) => p.n === '龙凤山公园'), 42, 520, 1.05, 1.80);
    addTrees(DATA.forests, 60, 300, 1.15, 1.95);
    addTrees(DATA.greens, 200, 18, 0.8, 1.35);
    addTrees(DATA.parks.filter((p) => p.n !== '龙凤山公园'), 58, 95, 1.05, 1.75);

    // R46 实景还原（对照百度全景/守卫软件园）：模范街区主次干道两侧行道树（含法桐/香樟大冠幅 + 树干刷白）
    const streetTrees = [];
    {
      const dcx = MODEL_DISTRICT.cx, dcz = MODEL_DISTRICT.cz, dr = MODEL_DISTRICT.r + 30;
      for (const r of DATA.roads) {
        if (!r.p || r.c > 2 || r.w < 6 || r.b || r.tn) continue;
        const p = r.p; let inD = false;
        for (let i = 0; i < p.length; i += 2) { if (Math.hypot(p[i] - dcx, p[i + 1] - dcz) <= dr) { inD = true; break; } }
        if (!inD) continue;
        const step = 11.5;
        let acc = 0, side = 1;
        for (let i = 0; i + 3 < p.length; i += 2) {
          const x1 = p[i], z1 = p[i + 1], x2 = p[i + 2], z2 = p[i + 3];
          const len = Math.hypot(x2 - x1, z2 - z1); if (len < 2) continue;
          const ux = (x2 - x1) / len, uz = (z2 - z1) / len, nx = -uz, nz = ux;
          let d = step - acc;
          while (d < len) {
            const t = d / len, mx = x1 + ux * d, mz = z1 + uz * d;
            for (const sg of [1, -1]) {
              const off = r.w * 0.5 + ((r.n === '自由路' || r.n === '同兴路' || r.n === '五星街') ? 1.75 : 1.05);
              const tx = mx + nx * sg * off, tz = mz + nz * sg * off;
              if (Math.hypot(tx - dcx, tz - dcz) > dr) continue;
              if (ROAD_TREE_EXCLUDE.some((c) => c.pad ? pointInPoly(tx, tz, c.pad) : ((tx - c.x) ** 2 + (tz - c.z) ** 2 < c.r * c.r))) continue;
              if (buildingAt(tx, tz) || isInWater(tx, tz) || nearLM(tx, tz, 15)) continue;
              if (buildingAt(tx + nx * sg * 2.6, tz + nz * sg * 2.6)) continue;   // 树后 2.6 m 内有建筑则让位（不遮死店面/不穿墙）
              if (BR.count && bridgeDeckAt(tx, tz) > terrSample(tx, tz) + 0.22) continue;
              if (TN_SEGS.length && inTunnel(tx, tz)) continue;
              // 相邻行道树净距 / 与既有公园树冲突检查
              let ok = true;
              for (let k = trees.length - 1; k >= Math.max(0, trees.length - 260); k--) { const q = trees[k]; if ((q.x - tx) ** 2 + (q.z - tz) ** 2 < 25) { ok = false; break; } }
              if (!ok) { continue; }
              for (const q of streetTrees) { if ((q.x - tx) ** 2 + (q.z - tz) ** 2 < 25) { ok = false; break; } }
              if (!ok) continue;
              streetTrees.push({ x: tx, z: tz, s: 0.86 + rng() * 0.3, rot: rng() * TAU, hue: rng(), street: true });
            }
            side = -side; d += step;
          }
          acc = (acc + len) % step;
        }
      }
      for (const t of streetTrees) trees.push(t);
    }

    const dummy = new THREE.Object3D(), col = new THREE.Color();
    if (trees.length) {
      const N = trees.length;
      const trunkGeo = new THREE.CylinderGeometry(0.16, 0.3, 1, 6); trunkGeo.translate(0, 0.5, 0);
      // R46：树冠改 3 球簇（主冠 + 两个偏冠），比单二十面球更接近守卫软件园的成团行道树；三角 60/株（mid/low）
      const crownDetail = getQuality() === 'high' ? 1 : 0;
      const crownGeo = (() => {
        const blobs = [[0, 0, 0, 1.0], [0.55, 0.28, 0.22, 0.72], [-0.48, 0.18, -0.34, 0.66]];
        const pos = [], nor = [];
        for (const [ox, oy, oz, rr] of blobs) {
          const gg = new THREE.IcosahedronGeometry(rr, crownDetail);
          const pa = gg.attributes.position.array, na = gg.attributes.normal.array;
          for (let i = 0; i < pa.length; i += 3) { pos.push(pa[i] + ox, pa[i + 1] + oy, pa[i + 2] + oz); nor.push(na[i], na[i + 1], na[i + 2]); }
          gg.dispose();
        }
        const bg = new THREE.BufferGeometry();
        bg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
        bg.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
        bg.computeBoundingSphere();
        return bg;
      })();
      const trunkMesh = new THREE.InstancedMesh(trunkGeo, tagMaterial(new THREE.MeshLambertMaterial({ color: 0xffffff }), MATERIAL_IDS.SCENERY), N);
      const crownMesh = new THREE.InstancedMesh(crownGeo, tagMaterial(new THREE.MeshLambertMaterial({ color: 0xffffff }), MATERIAL_IDS.SCENERY), N);
      const crownPal = [[60, 122, 66], [74, 140, 74], [50, 106, 64], [92, 152, 80], [102, 160, 86], [126, 148, 72]];
      const trunkPal = [[92, 66, 46], [104, 76, 52], [78, 56, 42]];
      // 行道树树干刷白（底部 1.2 m 石灰水）：仅街道树，独立合批
      const streetIdx = [];
      for (let i = 0; i < N; i++) if (trees[i].street) streetIdx.push(i);
      let whiteMesh = null;
      if (streetIdx.length) {
        const wGeo = new THREE.CylinderGeometry(0.23, 0.30, 1.22, 6); wGeo.translate(0, 0.61, 0);
        whiteMesh = new THREE.InstancedMesh(wGeo, tagMaterial(new THREE.MeshLambertMaterial({ color: 0xe6e2d6 }), MATERIAL_IDS.SCENERY), streetIdx.length);
        whiteMesh.frustumCulled = false; whiteMesh.castShadow = false;
      }
      let wi = 0;
      for (let i = 0; i < N; i++) {
        const t = trees[i];
        const th = (t.street ? (3.9 + t.hue * 0.9) : (2.4 + t.hue * 1.7)) * t.s;
        const ty = terrSample(t.x, t.z) - 0.15;
        dummy.position.set(t.x, ty, t.z); dummy.rotation.set(0, t.rot, 0); dummy.scale.set(t.s, th, t.s); dummy.updateMatrix();
        trunkMesh.setMatrixAt(i, dummy.matrix);
        const tp = trunkPal[i % 3]; col.setRGB(tp[0] / 255, tp[1] / 255, tp[2] / 255); trunkMesh.setColorAt(i, col);
        if (t.street && whiteMesh) {
          dummy.position.set(t.x, ty, t.z); dummy.rotation.set(0, t.rot, 0); dummy.scale.set(t.s, 1, t.s); dummy.updateMatrix();
          whiteMesh.setMatrixAt(wi++, dummy.matrix);
        }
        const cr = (t.street ? (1.85 + (1 - t.hue) * 0.7) : (2.0 + (1 - t.hue) * 1.15)) * t.s;
        const wide = t.street ? 1.1 : 1.0;
        dummy.position.set(t.x, ty + th + cr * (t.street ? 0.85 : 0.5), t.z); dummy.rotation.set(0, t.rot, 0); dummy.scale.set(cr * wide, cr * (0.92 + t.hue * 0.38), cr * wide); dummy.updateMatrix();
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
      if (whiteMesh) { whiteMesh.instanceMatrix.needsUpdate = true; getScene().add(whiteMesh); }
      window.__zgTrees = { total: N, street: streetIdx.length, canopyBlobs: 3, whiteTrunk: streetIdx.length, cap: 7600 };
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

    // =====================================================================
    //  C7：街具与街名牌（模范街区）——长椅 / 垃圾桶 / 公交站牌（真实站名）/ 街名牌 / 地标名牌
    //  合并为 3 个 Mesh：c7-furniture（顶点色）+ c7-signs（signAtlas）+ c7-street-signs（街名图集）
    // =====================================================================
    {
      const dcx = MODEL_DISTRICT.cx, dcz = MODEL_DISTRICT.cz, dr = MODEL_DISTRICT.r + 12;
      const inDist = (x, z) => (x - dcx) * (x - dcx) + (z - dcz) * (z - dcz) <= dr * dr;
      const freeSpot = (x, z, rad) => {
        if (!inDist(x, z)) return false;
        if (buildingAt(x, z) || isInWater(x, z)) return false;
        if (TN_SEGS.length && inTunnel(x, z)) return false;
        if (BR.count && bridgeDeckAt(x, z) > terrSample(x, z) + 0.25) return false;
        for (const lm of LM) if ((lm.x - x) ** 2 + (lm.z - z) ** 2 < rad * rad) return false;
        return true;
      };
      const fpos = [], fnor = [], fcol = [], fidx = [];
      const spos = [], snor = [], suv = [], sidx = [];
      const stpos = [], stnor = [], stuv = [], stidx = [];
      const emitTri = (pos, nor, col, idx, a, b, c2, nx, ny, nz, r, g, b0) => {
        const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
        const vx = c2[0] - a[0], vy = c2[1] - a[1], vz = c2[2] - a[2];
        const cx = uy * vz - uz * vy, cy = uz * vx - ux * vz, cz = ux * vy - uy * vx;
        const ps = cx * nx + cy * ny + cz * nz >= 0 ? [a, b, c2] : [a, c2, b];
        const i0 = pos.length / 3;
        for (const q of ps) { pos.push(q[0], q[1], q[2]); nor.push(nx, ny, nz); if (col) col.push(r, g, b0); }
        idx.push(i0, i0 + 1, i0 + 2);
      };
      const emitFQuad = (a, b, c2, d, nx, ny, nz, r, g, b0) => { emitTri(fpos, fnor, fcol, fidx, a, b, c2, nx, ny, nz, r, g, b0); emitTri(fpos, fnor, fcol, fidx, a, c2, d, nx, ny, nz, r, g, b0); };
      // 竖立/横放置的矩形板（UV 取自图集 tile；vTop/vBot 由调用方给）
      const emitBoard = (cx, cy, cz, rx2, rz2, wv, hv, nx, ny, nz, uL, uR, vT, vB) => {
        const hw = wv * 0.5, hh = hv * 0.5;
        const A = [cx - rx2 * hw, cy - hh, cz - rz2 * hw], B = [cx + rx2 * hw, cy - hh, cz + rz2 * hw];
        const C = [cx + rx2 * hw, cy + hh, cz + rz2 * hw], D = [cx - rx2 * hw, cy + hh, cz - rz2 * hw];
        const add = (p0, q0, p1, q1, u0, v0, u1, v1) => {
          const base = spos.length / 3;
          spos.push(p0[0], p0[1], p0[2], p1[0], p1[1], p1[2], q1[0], q1[1], q1[2], q0[0], q0[1], q0[2]);
          for (let k = 0; k < 4; k++) snor.push(nx, ny, nz);
          suv.push(u0, v0, u1, v0, u1, v1, u0, v1);
          sidx.push(base, base + 1, base + 2, base, base + 2, base + 3);
        };
        add(A, D, B, C, uL, vB, uR, vT);
      };
      // 朝向 yaw 的盒子（局部 U 沿路向，V 沿横向）
      const emitBox = (cx, y0, cz, ux, uz, hu, hy, hv, colTop, colSide) => {
        const vx = -uz, vz = ux;
        const L = (sx, dy, sv) => [cx + ux * sx * hu + vx * sv * hv, y0 + dy, cz + uz * sx * hu + vz * sv * hv];
        emitFQuad(L(-1, 2 * hy, 1), L(1, 2 * hy, 1), L(1, 2 * hy, -1), L(-1, 2 * hy, -1), 0, 1, 0, colTop[0], colTop[1], colTop[2]);
        emitFQuad(L(-1, 2 * hy, 1), L(-1, 0, 1), L(1, 0, 1), L(1, 2 * hy, 1), vx, 0, vz, colSide[0], colSide[1], colSide[2]);
        emitFQuad(L(1, 2 * hy, -1), L(1, 0, -1), L(-1, 0, -1), L(-1, 2 * hy, -1), -vx, 0, -vz, colSide[0] * 0.92, colSide[1] * 0.92, colSide[2] * 0.92);
        emitFQuad(L(1, 2 * hy, 1), L(1, 0, 1), L(1, 0, -1), L(1, 2 * hy, -1), ux, 0, uz, colSide[0] * 0.96, colSide[1] * 0.96, colSide[2] * 0.96);
        emitFQuad(L(-1, 2 * hy, -1), L(-1, 0, -1), L(-1, 0, 1), L(-1, 2 * hy, 1), -ux, 0, -uz, colSide[0] * 0.86, colSide[1] * 0.86, colSide[2] * 0.86);
      };
      // 图集 tile UV（signAtlas 4×8，flipY=true；R46 扩容后 10–15 仍位于上方行）
      const tileUV = (ti, cols, rows) => {
        const c0 = ti % cols, r0 = Math.floor(ti / cols);
        return [c0 / cols + 0.004, (c0 + 1) / cols - 0.004, 1 - r0 / rows - 0.004, 1 - (r0 + 1) / rows + 0.004];
      };
      // 街名图集（4×2 = 8 个模范街区内真实路名，蓝底白字）
      const roadNames = [];
      for (const r of DATA.roads) {
        if (!r.n || r.c > 2 || r.w < 5.5 || r.b || r.tn) continue;
        if (roadNames.includes(r.n)) continue;
        const p = r.p; let ok = false;
        for (let i = 0; i < p.length; i += 2) if (inDist(p[i], p[i + 1])) { ok = true; break; }
        if (ok) roadNames.push(r.n);
        if (roadNames.length >= 8) break;
      }
      let streetSignTex = null;
      const nameIdx = (n) => { const i = roadNames.indexOf(n); return i >= 0 ? i : -1; };
      if (roadNames.length) {
        const CW = 256, CH = 128, cv = makeCanvas(1024, 512), x = cv.getContext('2d');
        x.fillStyle = '#eef2f5'; x.fillRect(0, 0, 1024, 512);
        for (let i = 0; i < roadNames.length; i++) {
          const ox = (i % 4) * CW, oy = Math.floor(i / 4) * CH;
          x.fillStyle = '#1b4d86'; x.fillRect(ox + 4, oy + 4, CW - 8, CH - 8);
          x.strokeStyle = '#f2f6fa'; x.lineWidth = 4; x.strokeRect(ox + 10, oy + 10, CW - 20, CH - 20);
          x.fillStyle = '#ffffff'; x.textAlign = 'center'; x.textBaseline = 'middle';
          const nm = roadNames[i].length > 7 ? roadNames[i].slice(0, 7) : roadNames[i];
          x.font = (nm.length > 5 ? '800 34px ' : '800 42px ') + '"Microsoft YaHei UI","PingFang SC",sans-serif';
          x.fillText(nm, ox + CW / 2, oy + 52);
          x.fillStyle = '#d7e4f0'; x.font = '600 20px "Microsoft YaHei UI",sans-serif';
          x.fillText('MODEL DISTRICT · 模范街区', ox + CW / 2, oy + 96);
        }
        streetSignTex = new THREE.CanvasTexture(cv);
        streetSignTex.anisotropy = 8; streetSignTex.generateMipmaps = true; streetSignTex.minFilter = THREE.LinearMipmapLinearFilter;
      }
      let benches = 0, bins = 0, busStops = 0, streetSigns = 0, landmarkPlates = 0;
      let sampleBench = null, sampleBus = null, sampleStreetSign = null;
      const wood = [0.52, 0.35, 0.20], metal = [0.17, 0.19, 0.21], concrete = [0.62, 0.60, 0.56], binGreen = [0.16, 0.38, 0.27], meshDark = [0.10, 0.12, 0.14];
      for (const r of DATA.roads) {
        if (!r.n || r.c > 2 || r.w < 5.5 || r.b || r.tn) continue;
        const p = r.p, n = p.length >> 1;
        const off = r.w * 0.5 + (r.c === 0 ? 1.55 : 1.30);
        let acc = 0, side = 1, busAcc = 0, signAcc = 0, binSide = -1;
        for (let i = 0; i < n - 1; i++) {
          const x1 = p[i * 2], z1 = p[i * 2 + 1], x2 = p[i * 2 + 2], z2 = p[i * 2 + 3];
          const len = Math.hypot(x2 - x1, z2 - z1);
          if (len < 1) continue;
          const ux = (x2 - x1) / len, uz = (z2 - z1) / len, nx2 = -uz, nz2 = ux;
          const step = 34;
          let d = step - acc;
          while (d < len) {
            const t = d / len, cx = x1 + (x2 - x1) * t, cz = z1 + (z2 - z1) * t;
            // 长椅（主干道两侧交替，面向车行道）
            const bx = cx + nx2 * side * off, bz = cz + nz2 * side * off;
            if (benches < 240 && r.c <= 1 && freeSpot(bx, bz, 22)) {
              const by = groundH(bx, bz);
              const sx = nx2 * side, sz = nz2 * side; // 朝外方向（椅背在外侧）
              emitBox(bx, by, bz, ux, uz, 0.82, 0.06, 0.25, wood, wood);                       // 坐板
              emitBox(bx + sx * 0.24, by, bz + sz * 0.24, ux, uz, 0.82, 0.46, 0.05, wood, wood); // 靠背
              emitBox(bx - ux * 0.66, by, bz - uz * 0.66, ux, uz, 0.05, 0.24, 0.24, metal, metal);
              emitBox(bx + ux * 0.66, by, bz + uz * 0.66, ux, uz, 0.05, 0.24, 0.24, metal, metal);
              if (!sampleBench) sampleBench = [+bx.toFixed(1), +by.toFixed(1), +bz.toFixed(1)];
              benches++;
            }
            // 垃圾桶（步距 29 m，靠路缘侧）
            const gx = cx + nx2 * binSide * (r.w * 0.5 + 0.62), gz = cz + nz2 * binSide * (r.w * 0.5 + 0.62);
            if (bins < 320 && freeSpot(gx, gz, 16)) {
              const gy = groundH(gx, gz);
              emitBox(gx, gy, gz, ux, uz, 0.23, 0.42, 0.23, metal, binGreen);
              emitBox(gx, gy + 0.84, gz, ux, uz, 0.26, 0.05, 0.26, meshDark, meshDark);
              bins++;
            }
            d += step;
          }
          acc = (acc + len) % 34;
          // 公交站牌（主干道每 130 m 交替侧；站名取自 signAtlas #10–13）
          if (r.c <= 1 && r.w >= 8) {
            let bd = 130 - busAcc;
            while (bd < len && busStops < 64) {
              const t = bd / len, cx = x1 + (x2 - x1) * t, cz = z1 + (z2 - z1) * t;
              const ox = cx + nx2 * side * (r.w * 0.5 + 1.25), oz = cz + nz2 * side * (r.w * 0.5 + 1.25);
              if (freeSpot(ox, oz, 24)) {
                const gy = groundH(ox, oz);
                // 站台候车亭：立柱 + 顶棚 + 站牌
                emitBox(ox, gy, oz, ux, uz, 0.06, 1.40, 0.06, metal, metal);
                emitBox(ox, gy, oz, ux, uz, 1.60, 0.05, 0.72, [0.30, 0.34, 0.38], metal);
                for (const s2 of [-1, 1]) emitBox(ox + ux * s2 * 1.45, gy, oz + uz * s2 * 1.45, ux, uz, 0.05, 1.27, 0.05, metal, metal);
                emitBox(ox - nx2 * side * 0.42, gy, oz - nz2 * side * 0.42, ux, uz, 1.45, 0.05, 0.22, wood, metal);
                const ti = 10 + (busStops % 4);
                const uv4 = tileUV(ti, 4, 8);
                const pnx = -nx2 * side, pnz = -nz2 * side; // 牌面法向朝车行道（避免反面镜像文字）
                // 牌面 4:1 匹配 signAtlas 单格（512×128），站名不拉伸；右向量反向使文字从车行道侧正读
                emitBoard(ox + pnx * 0.33, gy + 2.05, oz + pnz * 0.33, -ux, -uz, 2.0, 0.5, pnx, 0, pnz, uv4[0], uv4[1], uv4[2], uv4[3]);
                if (!sampleBus) sampleBus = { at: [+ox.toFixed(1), +gy.toFixed(1), +oz.toFixed(1)], road: [+cx.toFixed(1), +groundH(cx, cz).toFixed(1), +cz.toFixed(1)], rid: r.n, sign: ['彩灯公园站', '自流井老街站', '檀木林站', '五星街站'][busStops % 4] };
                busStops++;
              }
              bd += 130;
            }
            busAcc = (busAcc + len) % 130;
          }
          // 街名牌（每 170 m，路名用街名图集；立杆 + 牌）
          if (streetSignTex && roadNames.length) {
            let sd = 170 - signAcc;
            while (sd < len && streetSigns < 72) {
              const t = sd / len, cx = x1 + (x2 - x1) * t, cz = z1 + (z2 - z1) * t;
              const sgn = -side;
              const ox = cx + nx2 * sgn * (r.w * 0.5 + 1.05), oz = cz + nz2 * sgn * (r.w * 0.5 + 1.05);
              const ni = nameIdx(r.n);
              if (ni >= 0 && freeSpot(ox, oz, 18)) {
                const gy = groundH(ox, oz);
                emitBox(ox, gy, oz, ux, uz, 0.045, 1.18, 0.045, metal, metal);
                const uvs = tileUV(ni, 4, 2);
                // 街名牌（独立街名图集网格）：牌面横向沿路法向、面向来车方向
                const hw = 0.50, hh = 0.25;   // 2:1 匹配街名图集单格（256×128）
                const P0 = [ox - nx2 * hw, gy + 2.22 - hh, oz - nz2 * hw], P1 = [ox + nx2 * hw, gy + 2.22 - hh, oz + nz2 * hw];
                const P2 = [ox + nx2 * hw, gy + 2.22 + hh, oz + nz2 * hw], P3 = [ox - nx2 * hw, gy + 2.22 + hh, oz - nz2 * hw];
                const b0 = stpos.length / 3;
                stpos.push(P0[0], P0[1], P0[2], P1[0], P1[1], P1[2], P2[0], P2[1], P2[2], P3[0], P3[1], P3[2]);
                for (let k = 0; k < 4; k++) stnor.push(-uz, 0, ux);
                stuv.push(uvs[0], uvs[3], uvs[1], uvs[3], uvs[1], uvs[2], uvs[0], uvs[2]);
                stidx.push(b0, b0 + 1, b0 + 2, b0, b0 + 2, b0 + 3);
                if (!sampleStreetSign) sampleStreetSign = { at: [+ox.toFixed(1), +gy.toFixed(1), +oz.toFixed(1)], name: r.n };
                streetSigns++;
              }
              sd += 170;
            }
            signAcc = (signAcc + len) % 170;
          }
          side = -side;
        }
      }
      // 地标名牌（#14 自流井区 / #15 彩灯公园）：摆在地标入口附近的人行道/空地
      for (const lm of LM) {
        if (landmarkPlates >= 2) break;
        let ti = -1;
        if (lm.id === 'caideng') ti = 15; else if (lm.id === 'zilaostreet') ti = 14;
        if (ti < 0) continue;
        let placed = false;
        for (const a of [0, 0.9, -0.9, 1.8, -1.8]) {
          const x = lm.x + Math.cos(a) * 32, z = lm.z + Math.sin(a) * 32;
          if (!inDist(x, z) || buildingAt(x, z) || isInWater(x, z)) continue;
          const gy = groundH(x, z);
          const ux = -Math.sin(a), uz = Math.cos(a), nx2 = -uz, nz2 = ux;
          emitBox(x, gy, z, ux, uz, 0.08, 1.55, 0.08, metal, metal);
          emitBox(x, gy, z, nx2, nz2, 1.05, 0.10, 0.30, concrete, concrete);
          const uv4 = tileUV(ti, 4, 8);
          emitBoard(x, gy + 2.42, z, ux, uz, 1.7, 0.44, nx2, 0, nz2, uv4[0], uv4[1], uv4[2], uv4[3]);
          landmarkPlates++; placed = true; break;
        }
        if (placed) continue;
      }
      const fTris = fidx.length / 3;
      if (fTris > 0) {
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(fpos, 3));
        g.setAttribute('normal', new THREE.Float32BufferAttribute(fnor, 3));
        g.setAttribute('color', new THREE.Float32BufferAttribute(fcol, 3));
        g.setIndex(fidx);
        const m = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }));
        m.name = 'c7-furniture'; m.frustumCulled = false; m.receiveShadow = true;
        getScene().add(m);
      }
      if (sidx.length && signAtlas) {
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(spos, 3));
        g.setAttribute('normal', new THREE.Float32BufferAttribute(snor, 3));
        g.setAttribute('uv', new THREE.Float32BufferAttribute(suv, 2));
        g.setIndex(sidx);
        const m = new THREE.Mesh(g, tagMaterial(new THREE.MeshLambertMaterial({ map: signAtlas, side: THREE.DoubleSide }), MATERIAL_IDS.SCENERY));
        m.name = 'c7-signs'; m.frustumCulled = false;
        getScene().add(m);
      }
      if (stidx.length && streetSignTex) {
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(stpos, 3));
        g.setAttribute('normal', new THREE.Float32BufferAttribute(stnor, 3));
        g.setAttribute('uv', new THREE.Float32BufferAttribute(stuv, 2));
        g.setIndex(stidx);
        const m = new THREE.Mesh(g, tagMaterial(new THREE.MeshLambertMaterial({ map: streetSignTex, side: THREE.DoubleSide }), MATERIAL_IDS.SCENERY));
        m.name = 'c7-street-signs'; m.frustumCulled = false;
        getScene().add(m);
      }
      window.__zgC7Street = { benches, bins, busStops, streetSigns, landmarkPlates, furnitureTris: fTris, signTris: (sidx.length + stidx.length) / 3, roadNames, drawMeshes: (fTris ? 1 : 0) + (sidx.length ? 1 : 0) + (stidx.length ? 1 : 0), samples: { bench: sampleBench, busStop: sampleBus, streetSign: sampleStreetSign } };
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
