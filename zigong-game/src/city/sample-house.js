// V4.0 A5b：1 栋构件样板楼（A5a 构件模型 → 独立 Group / 调试开关；不接 buildings[] 与玩法破坏系统）
// 落点：C1 冻结的模范街区 MODEL_DISTRICT（单源 tools/landmarks.mjs）中心北侧 20 m（-3650, 850）；实测距最近道路 57.30 m、距最近建筑边界 46.00 m（57 m 内无道路、46 m 内无建筑占地）。
// 默认关闭（不加入 scene）；?a5b=1 或 __zgCtl.sampleHouse.enable() 才渲染；关闭时对现有画面 0 影响。
// 拆楼/重建：demolish 将各 mesh 的 index 清零并隐藏 Group，rebuild 按备份恢复 index；checksum 覆盖 7 个 mesh 的 index/position/normal 全量字节，不限于 index。
import { createComponentModel, createHouse } from './components.js';
import { MODEL_DISTRICT } from '../../tools/landmarks.mjs';

export const SAMPLE_HOUSE_ID = 'sample-a5b';
export const SAMPLE_HOUSE_FLOORS = 3;
export function sampleHouseSite(district = MODEL_DISTRICT) {
  return Object.freeze({ x: district.cx, z: district.cz + 20, rotation: 0 });
}
export const SAMPLE_HOUSE_SITE = sampleHouseSite(MODEL_DISTRICT);
const W = 10, D = 8, FLOOR_H = 3.2, SLAB_H = 0.22, WALL_H = FLOOR_H - SLAB_H, WALL_T = 0.3, CORE = 1.4, BASE_H = 0.6;
const MATERIAL_COLORS = {
  'concrete-base': 0x7f7f7a,
  'concrete-slab': 0x9c9c98,
  'timber-wall': 0xd9c9ae,
  'brick-core': 0xb06a4f,
  'timber-lintel': 0x7a5636,
  'wood-trim': 0x8f6b45,
  'roof-tile': 0x5f4a3e,
};
// 单位盒 6 面（每面 4 顶点，逆时针朝外）；appendBox 以 24 顶点 + 36 index 写入 BufferGeometry 数组
const BOX_FACES = [
  { n: [1, 0, 0], v: [[1, -1, 1], [1, -1, -1], [1, 1, -1], [1, 1, 1]] },
  { n: [-1, 0, 0], v: [[-1, -1, -1], [-1, -1, 1], [-1, 1, 1], [-1, 1, -1]] },
  { n: [0, 1, 0], v: [[-1, 1, 1], [1, 1, 1], [1, 1, -1], [-1, 1, -1]] },
  { n: [0, -1, 0], v: [[-1, -1, -1], [1, -1, -1], [1, -1, 1], [-1, -1, 1]] },
  { n: [0, 0, 1], v: [[-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1]] },
  { n: [0, 0, -1], v: [[1, -1, -1], [-1, -1, -1], [-1, 1, -1], [1, 1, -1]] },
];

function appendBox(out, cx, cy, cz, w, h, d) {
  const base = out.positions.length / 3;
  for (const face of BOX_FACES) {
    const first = out.positions.length / 3;
    for (const [sx, sy, sz] of face.v) {
      out.positions.push(cx + sx * w / 2, cy + sy * h / 2, cz + sz * d / 2);
      out.normals.push(face.n[0], face.n[1], face.n[2]);
    }
    out.indices.push(first, first + 1, first + 2, first, first + 2, first + 3);
  }
  return base;
}

// 纯数据层：只用 A5a 接口生成 1 栋 3 层 10×8 m 样板楼模型（可被 Node 单测直接调用，不依赖 THREE）
export function buildSampleHouseModel(district = MODEL_DISTRICT) {
  const site = sampleHouseSite(district);
  const { x: x0, z: z0 } = site;
  const model = createComponentModel({ gridSize: 4, district });
  const house = model.addHouse(createHouse({
    id: SAMPLE_HOUSE_ID, name: 'A5b 构件样板楼', x: x0, z: z0, rotation: site.rotation, floors: SAMPLE_HOUSE_FLOORS,
  }));
  // 基础承台（floor=0 承重件，保证坡地上不悬空）
  model.addPiece(SAMPLE_HOUSE_ID, {
    id: 'base-plinth', type: 'floor', floor: 0, x: x0, z: z0, w: W + 0.6, d: D + 0.6, h: BASE_H, thickness: BASE_H,
    materialId: 'concrete-base', loadWeight: 1, tags: ['foundation'],
  });
  for (let l = 0; l < SAMPLE_HOUSE_FLOORS; l++) {
    const boxPieces = [];
    // 楼板
    boxPieces.push(model.addPiece(SAMPLE_HOUSE_ID, {
      id: `f${l}-slab`, type: 'floor', floor: l, x: x0, z: z0, w: W, d: D, h: SLAB_H, thickness: SLAB_H,
      materialId: 'concrete-slab', loadWeight: 1, tags: ['slab'],
    }).id);
    // 四面外墙
    const walls = [
      ['n', x0, z0 + D / 2 - WALL_T / 2, W, WALL_T],
      ['s', x0, z0 - D / 2 + WALL_T / 2, W, WALL_T],
      ['e', x0 + W / 2 - WALL_T / 2, z0, WALL_T, D - 2 * WALL_T],
      ['w', x0 - W / 2 + WALL_T / 2, z0, WALL_T, D - 2 * WALL_T],
    ];
    for (const [tag, x, z, w, d] of walls) {
      boxPieces.push(model.addPiece(SAMPLE_HOUSE_ID, {
        id: `f${l}-wall-${tag}`, type: 'wall', floor: l, x, z, w, d, h: WALL_H, thickness: WALL_T,
        materialId: 'timber-wall', loadWeight: 1, tags: ['wall'],
      }).id);
    }
    // 核心筒柱
    boxPieces.push(model.addPiece(SAMPLE_HOUSE_ID, {
      id: `f${l}-core`, type: 'core', floor: l, x: x0 - 2.2, z: z0 + 1.0, w: CORE, d: CORE, h: WALL_H, thickness: CORE,
      materialId: 'brick-core', loadWeight: 2, tags: ['core'],
    }).id);
    // 过梁（前门/后窗各 1）
    for (const [tag, lx] of [['front', x0 - 1.8], ['rear', x0 + 1.8]]) {
      boxPieces.push(model.addPiece(SAMPLE_HOUSE_ID, {
        id: `f${l}-lintel-${tag}`, type: 'lintel', floor: l, x: lx, z: z0 - D / 2 + WALL_T / 2, w: 1.8, d: 0.45, h: 0.4,
        thickness: 0.45, materialId: 'timber-lintel', loadWeight: 1, tags: ['lintel'],
      }).id);
    }
    // 檐口线条（四面各 1 条，非承重）
    const trims = [
      ['n', x0, z0 + D / 2 + 0.05, W + 0.4, 0.3],
      ['s', x0, z0 - D / 2 - 0.05, W + 0.4, 0.3],
      ['e', x0 + W / 2 + 0.05, z0, 0.3, D - 0.2],
      ['w', x0 - W / 2 - 0.05, z0, 0.3, D - 0.2],
    ];
    for (const [tag, x, z, w, d] of trims) {
      boxPieces.push(model.addPiece(SAMPLE_HOUSE_ID, {
        id: `f${l}-trim-${tag}`, type: 'trim', floor: l, x, z, w, d, h: 0.24, thickness: 0.24,
        materialId: 'wood-trim', loadWeight: 0, tags: ['cornice'],
      }).id);
    }
    model.addForm(SAMPLE_HOUSE_ID, { id: `f${l}-box`, type: 'box', floor: l, pieceIds: boxPieces });
  }
  // 屋顶板（trim，归顶层；不参与承重计数）
  model.addPiece(SAMPLE_HOUSE_ID, {
    id: 'roof-slab', type: 'trim', floor: SAMPLE_HOUSE_FLOORS - 1, x: x0, z: z0, w: W + 0.5, d: D + 0.5, h: 0.3, thickness: 0.3,
    materialId: 'roof-tile', loadWeight: 0, tags: ['roof'],
  });
  model.addForm(SAMPLE_HOUSE_ID, { id: 'roof-slab', type: 'slab', floor: SAMPLE_HOUSE_FLOORS - 1, pieceIds: ['roof-slab'] });

  model.buildGrid();
  const validation = model.validate();
  const snapshot = model.snapshot();
  const modelHouse = snapshot.houses[0];
  const support = model.supportCounts(SAMPLE_HOUSE_ID);
  const typeCounts = {};
  for (const p of modelHouse.pieces) typeCounts[p.type] = (typeCounts[p.type] || 0) + 1;
  const districtOk = Math.hypot(site.x - district.cx, site.z - district.cz) <= district.r;
  return {
    model, house: modelHouse, validation,
    info: {
      id: SAMPLE_HOUSE_ID, floors: modelHouse.floors, pieces: modelHouse.pieces.length, typeCounts,
      supportCounts: support.counts, supportLeft: support.left, supportTotal: support.counts.reduce((a, b) => a + b, 0),
      forms: modelHouse.forms.length, cells: validation.stats.cells, modelOk: validation.ok, errors: validation.errors,
      site, district: { id: district.id, name: district.name, cx: district.cx, cz: district.cz, r: district.r }, districtOk,
    },
  };
}

// 渲染层：独立 Group，默认不入 scene；开启后才 add。几何按 materialId 分 5–7 个批次 Mesh，index 可备份/清零/恢复。
export function createSampleHouse({ THREE, getScene, groundH }) {
  const built = buildSampleHouseModel();
  const getSc = () => (typeof getScene === 'function' ? getScene() : null);
  const house = built.house;
  const x0 = built.info.site.x, z0 = built.info.site.z;
  const gs = [groundH(x0, z0)];
  for (const [ox, oz] of [[W / 2 + 0.3, D / 2 + 0.3], [-W / 2 - 0.3, D / 2 + 0.3], [W / 2 + 0.3, -D / 2 - 0.3], [-W / 2 - 0.3, -D / 2 - 0.3]]) gs.push(groundH(x0 + ox, z0 + oz));
  const baseY = Math.min(...gs) - 0.05;
  const baseTop = baseY + BASE_H;
  const topY = baseTop + SAMPLE_HOUSE_FLOORS * FLOOR_H;
  const buckets = new Map();
  for (const p of house.pieces) {
    const tags = p.tags || [];
    let cy;
    if (tags.includes('foundation')) cy = baseY + p.h / 2;
    else if (tags.includes('roof')) cy = topY + p.h / 2;
    else if (p.type === 'floor') cy = baseTop + p.floor * FLOOR_H + p.h / 2;
    else if (p.type === 'wall' || p.type === 'core') cy = baseTop + p.floor * FLOOR_H + SLAB_H + p.h / 2;
    else if (p.type === 'lintel') cy = baseTop + (p.floor + 1) * FLOOR_H - 0.6 + p.h / 2;
    else cy = baseTop + (p.floor + 1) * FLOOR_H - 0.12; // cornice 檐口
    let b = buckets.get(p.materialId);
    if (!b) { b = { positions: [], normals: [], indices: [] }; buckets.set(p.materialId, b); }
    appendBox(b, p.x, cy, p.z, p.w, p.h, p.d);
  }
  const group = new THREE.Group();
  group.name = 'A5B:' + SAMPLE_HOUSE_ID;
  group.userData.zgSampleHouse = { id: SAMPLE_HOUSE_ID, site: built.info.site, floors: built.info.floors, pieces: built.info.pieces };
  const meshes = [], backups = [];
  let tris = 0;
  for (const [materialId, b] of buckets) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(b.positions, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(b.normals, 3));
    geo.setIndex(b.indices);
    geo.computeBoundingSphere();
    geo.computeBoundingBox();
    const mat = new THREE.MeshLambertMaterial({ color: MATERIAL_COLORS[materialId] || 0xcccccc });
    mat.name = 'a5b:' + materialId;
    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = 'A5B:' + SAMPLE_HOUSE_ID + ':' + materialId;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
    meshes.push(mesh);
    backups.push(geo.index.array.slice());
    tris += geo.index.count / 3;
  }
  let demolished = false;
  function hashArray(h, a) {
    h ^= a.length & 0xffff; h = Math.imul(h, 16777619) >>> 0;
    const u8 = new Uint8Array(a.buffer, a.byteOffset, a.byteLength);
    for (let i = 0; i < u8.length; i++) {
      h ^= u8[i]; h = Math.imul(h, 16777619) >>> 0;
    }
    return h;
  }
  function checksum() {
    let h = 2166136261 >>> 0;
    for (const m of meshes) {
      const g = m.geometry;
      h = hashArray(h, g.index.array);
      h = hashArray(h, g.attributes.position.array);
      h = hashArray(h, g.attributes.normal.array);
    }
    return ('00000000' + (h >>> 0).toString(16)).slice(-8);
  }
  const initialChecksum = checksum();
  function stats() {
    const cs = checksum();
    const sc = getSc();
    const enabled = !!(sc && group.parent === sc);
    return {
      ...built.info,
      enabled, demolished, built: true,
      state: demolished ? 'demolished' : enabled ? 'visible' : 'off',
      meshes: meshes.length, tris: Math.round(tris * 100) / 100, materials: meshes.map((m) => m.material.name),
      baseY: Math.round(baseY * 1000) / 1000, baseTop: Math.round(baseTop * 1000) / 1000, topY: Math.round(topY * 1000) / 1000,
      checksum: cs, initialChecksum, checksumOk: cs === initialChecksum,
    };
  }
  function setEnabled(on) {
    const sc = getSc();
    if (on) { if (sc && group.parent !== sc) sc.add(group); }
    else if (sc && group.parent === sc) sc.remove(group);
    return stats();
  }
  function demolish() {
    if (!demolished) {
      for (const m of meshes) {
        const attr = m.geometry.index;
        attr.array.fill(0);
        attr.needsUpdate = true;
      }
      group.visible = false;
      demolished = true;
    }
    return stats();
  }
  function rebuild() {
    if (demolished) {
      for (let i = 0; i < meshes.length; i++) {
        const attr = meshes[i].geometry.index;
        attr.array.set(backups[i]);
        attr.needsUpdate = true;
      }
      group.visible = true;
      demolished = false;
    }
    return stats();
  }
  return { group, meshes, setEnabled, demolish, rebuild, stats, checksum };
}
