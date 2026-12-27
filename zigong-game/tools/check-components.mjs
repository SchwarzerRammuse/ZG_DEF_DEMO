// V4.0 A5a：构件数据模型静态/单测校验（不进 bundle，不改渲染）
// 用法：node tools/check-components.mjs [--json]
import { createComponentModel, createHouse, PIECE_TYPES, COMPONENT_GRID_SIZE } from '../src/city/components.js';
import { buildSampleHouseModel, createSampleHouse } from '../src/city/sample-house.js';
import { MODEL_DISTRICT } from './landmarks.mjs';

const JSON_OUT = process.argv.includes('--json');
let fails = 0;
const ok = (cond, msg) => { if (!cond) { fails++; console.log('FAIL ' + msg); } else if (!JSON_OUT) console.log('ok   ' + msg); };

function buildSample() {
  const m = createComponentModel({ district: MODEL_DISTRICT });
  m.addHouse(createHouse({ id: 'sample-old-house', name: 'A5a 样板数据（非渲染）', x: -3560, z: 800, floors: 3 }));
  for (let l = 0; l < 3; l++) {
    m.addPiece('sample-old-house', { id: `f${l}-floor`, type: 'floor', floor: l, x: -3560, z: 800, w: 10, d: 8, h: 0.2, thickness: 0.2, materialId: 'wood-floor', loadWeight: 1 });
    m.addPiece('sample-old-house', { id: `f${l}-core`, type: 'core', floor: l, x: -3564, z: 800, w: 1.2, d: 1.2, h: 3.2, thickness: 0.2, materialId: 'brick-core', loadWeight: 2 });
    m.addPiece('sample-old-house', { id: `f${l}-wall-e`, type: 'wall', floor: l, x: -3555, z: 800, w: 0.4, d: 8, h: 3.2, thickness: 0.4, materialId: 'timber-wall', loadWeight: 1 });
    m.addPiece('sample-old-house', { id: `f${l}-trim`, type: 'trim', floor: l, x: -3554.6, z: 800, w: 0.3, d: 8.2, h: 0.4, thickness: 0.3, materialId: 'wood-trim', loadWeight: 0 });
  }
  m.addPiece('sample-old-house', { id: 'f2-lintel', type: 'lintel', floor: 2, x: -3555, z: 800, w: 0.5, d: 8, h: 0.5, thickness: 0.5, materialId: 'timber-lintel', loadWeight: 1 });
  m.addForm('sample-old-house', { id: 'f0-box', type: 'box', floor: 0, pieceIds: ['f0-floor', 'f0-core', 'f0-wall-e'] });
  return m;
}

const m = buildSample();
m.buildGrid();
const v = m.validate();
ok(v.ok, `样例模型校验通过（houses=${v.stats.houses} pieces=${v.stats.pieces} cells=${v.stats.cells} grid=${v.stats.gridSize}m）`);
ok(v.stats.houses === 1 && v.stats.pieces === 13 && v.stats.cells > 0, '样例统计字段正确');
ok(COMPONENT_GRID_SIZE === 4, '4 m 网格常量 = 4');
ok(m.district === MODEL_DISTRICT && MODEL_DISTRICT.cx === -3650 && MODEL_DISTRICT.cz === 830 && MODEL_DISTRICT.r === 760, '街区边界取自 landmarks MODEL_DISTRICT 单源（R47 批准 R=760）');

const s0 = m.supportCounts('sample-old-house');
ok(s0.counts.join(',') === '3,3,4' && s0.left.join(',') === '3,3,4', '每层支撑 counts/left 初始 = 3,3,4（顶层含 1 过梁）');
const s1 = m.supportCounts('sample-old-house', ['f1-wall-e']);
ok(s1.counts[1] === 3 && s1.left[1] === 2, '移除 1 个墙件后 left[1] = 2，counts 保持 3');
const q = m.queryGrid(-3564, 800);
ok(q.length >= 3 && q.every((p) => p.houseId === 'sample-old-house'), '4 m 网格按中心 cell 可查');

// R19 P3-2①：缺省厚度取三边最小值，不再把 10×8 楼板默认成 8 m
const tm = createComponentModel();
tm.addHouse(createHouse({ id: 't', floors: 1 }));
const tp = tm.addPiece('t', { id: 'slab', type: 'floor', floor: 0, x: 0, z: 0, w: 10, d: 8, h: 0.2, materialId: 'concrete' });
ok(tp.thickness === 0.2, `缺省厚度 = min(w,d,h) = ${tp.thickness} m（10×8×0.2 楼板）`);

// R19 P3-2②：form 引用其它 house 的 piece（即使被引用 house 先加入）必须检出
const cm = createComponentModel();
cm.addHouse(createHouse({ id: 'A', floors: 1 }));
cm.addHouse(createHouse({ id: 'B', floors: 1 }));
cm.addPiece('A', { id: 'a1', type: 'wall', floor: 0, x: 0, z: 0, w: 1, d: 1, h: 1, thickness: 0.2, materialId: 'x' });
cm.addPiece('B', { id: 'b1', type: 'wall', floor: 0, x: 4, z: 0, w: 1, d: 1, h: 1, thickness: 0.2, materialId: 'x' });
cm.addForm('B', { id: 'b-form', type: 'box', floor: 0, pieceIds: ['a1'] });
const cv = cm.validate();
ok(!cv.ok && cv.errors.some((e) => e.includes('不属于本 house')), '跨 house 的 form.pieceIds 引用被检出（被引用 house 先加入也不漏检）');
const om = createComponentModel();
om.addHouse(createHouse({ id: 'O', floors: 1 }));
om.addPiece('O', { id: 'o1', type: 'wall', floor: 0, x: 0, z: 0, w: 1, d: 1, h: 1, thickness: 0.2, materialId: 'x' });
om.addForm('O', { id: 'o-form', type: 'box', floor: 0, pieceIds: ['missing'] });
ok(!om.validate().ok, 'form 引用不存在的 piece 被检出');

// R19 P3-2③：snapshot 为深拷贝，外部改动不回写内部
const snap = m.snapshot();
snap.houses[0].x = 999;
snap.houses[0].pieces[0].w = 777;
const after = m.validate();
const snap2 = m.snapshot();
ok(after.ok && snap2.houses[0].x === -3560 && snap2.houses[0].pieces[0].w === 10, 'snapshot 深拷贝：改快照不回写模型');

// 负向：缺 materialId / floor 越界 / 零厚度 / 未知类型 / 重复 id
const bad = createComponentModel();
bad.addHouse(createHouse({ id: 'bad', floors: 2 }));
bad.addPiece('bad', { id: 'b1', type: 'wall', floor: 0, x: 0, z: 0, w: 1, d: 1, h: 1, thickness: 0.2, materialId: 'x' });
bad.addPiece('bad', { id: 'b2', type: 'trim', floor: 5, x: 0, z: 0, w: 1, d: 1, h: 1, thickness: 0.2, materialId: 'x' });
bad.addPiece('bad', { id: 'b3', type: 'wall', floor: 0, x: 0, z: 0, w: 1, d: 1, h: 1, thickness: 0, materialId: 'x' });
bad.addPiece('bad', { id: 'b4', type: 'unknown', floor: 0, x: 0, z: 0, w: 1, d: 1, h: 1, thickness: 0.2, materialId: '' });
const bv = bad.validate();
ok(!bv.ok && bv.errors.length >= 4, `负向样例被检出（errors=${bv.errors.length}）`);
ok(bv.errors.some((e) => e.includes('floor=5')), '负向：floor 越界被检出');
ok(bv.errors.some((e) => e.includes('厚度')), '负向：零厚度被检出');
ok(bv.errors.some((e) => e.includes('materialId')), '负向：缺 materialId 被检出');
ok(bv.errors.some((e) => e.includes('未知 type')), '负向：未知 type 被检出');
ok(PIECE_TYPES.join(',') === 'floor,wall,core,lintel,trim', 'piece 类型字段 = floor/wall/core/lintel/trim');

// V4.0 A5b：1 栋样板楼数据模型（A5a 接口生成；3 层 38 件；每层支撑计数 9,8,8；落点在 MODEL_DISTRICT 内）
const a5b = buildSampleHouseModel(MODEL_DISTRICT);
const bi = a5b.info;
ok(a5b.validation.ok && bi.modelOk, `A5b 样板楼模型校验通过（errors=${bi.errors.join(';') || 0}）`);
ok(bi.floors === 3 && bi.pieces === 38, `A5b 层数/构件数 = ${bi.floors} 层 / ${bi.pieces} 件`);
ok(bi.typeCounts.floor === 4 && bi.typeCounts.wall === 12 && bi.typeCounts.core === 3 && bi.typeCounts.lintel === 6 && bi.typeCounts.trim === 13, 'A5b 构件分类计数正确（floor 4 / wall 12 / core 3 / lintel 6 / trim 13）');
ok(bi.supportCounts.join(',') === '9,8,8' && bi.supportLeft.join(',') === '9,8,8' && bi.supportTotal === 25, `A5b 支撑计数 counts/left = ${bi.supportCounts.join(',')} / ${bi.supportLeft.join(',')}（总 ${bi.supportTotal}）`);
ok(bi.forms === 4 && bi.cells > 0, `A5b forms=${bi.forms} / 4m 网格 cells=${bi.cells}`);
ok(bi.site.x === MODEL_DISTRICT.cx && bi.site.z === MODEL_DISTRICT.cz + 20 && bi.districtOk, 'A5b 落点在 MODEL_DISTRICT 冻结圈内（中心北 20 m）');
// R26 P3-R26-3 负向：落点随传入 district 相对计算；district 圈过小时 districtOk=false
const a5bAlt = buildSampleHouseModel({ ...MODEL_DISTRICT, id: 'alt', name: 'alt', cx: 100, cz: -200, r: 520 });
ok(a5bAlt.info.site.x === 100 && a5bAlt.info.site.z === -180 && a5bAlt.info.districtOk, 'A5b 落点相对传入 district 计算（非写死 SAMPLE_HOUSE_SITE）');
const a5bTiny = buildSampleHouseModel({ ...MODEL_DISTRICT, id: 'tiny', name: 'tiny', cx: 0, cz: 0, r: 10 });
ok(a5bTiny.info.site.x === 0 && a5bTiny.info.site.z === 20 && a5bTiny.info.districtOk === false, 'A5b 负向：district 半径不足时 districtOk=false');
// R26 P3-R26-2：checksum 覆盖 index/position/normal；position 损坏负向测试 + 拆建恢复（用最小 THREE 替身，不依赖浏览器）
const fakeScene = { add(g) { g.parent = this; }, remove(g) { if (g.parent === this) g.parent = null; } };
class FakeAttr { constructor(arr) { this.array = Float32Array.from(arr); this.count = this.array.length; } }
class FakeGeo {
  constructor() { this.attributes = {}; this.index = null; }
  setAttribute(n, a) { this.attributes[n] = a; }
  setIndex(a) { this.index = { array: new Uint32Array(a) }; }
  computeBoundingSphere() {} computeBoundingBox() {}
}
class FakeMesh { constructor(geo, mat) { this.geometry = geo; this.material = mat; this.parent = null; } }
const fakeTHREE = {
  Group: class { constructor() { this.children = []; this.userData = {}; this.parent = null; this.visible = true; } add(m) { this.children.push(m); } },
  BufferGeometry: FakeGeo,
  Float32BufferAttribute: class extends FakeAttr {},
  MeshLambertMaterial: class { constructor(o) { this.color = o.color; this.name = ''; } },
  Mesh: FakeMesh,
};
const sh = createSampleHouse({ THREE: fakeTHREE, getScene: () => fakeScene, groundH: () => 10 });
const sh0 = sh.stats();
const posArr = sh.meshes[0].geometry.attributes.position.array;
const posOld = posArr[0];
posArr[0] = posOld + 0.01;
const shPos = sh.stats();
ok(/^[0-9a-f]{8}$/.test(sh0.checksum) && shPos.checksum !== sh0.checksum && shPos.checksumOk === false, `A5b checksum 覆盖 position（负向：改 position[0] → ${sh0.checksum} → ${shPos.checksum}）`);
posArr[0] = posOld;
const shRestored = sh.stats();
ok(shRestored.checksum === sh0.checksum && shRestored.checksumOk, 'A5b checksum position 恢复后回到初值');
const shEn = sh.setEnabled(true), shDm = sh.demolish(), shRb = sh.rebuild();
ok(shEn.enabled && shDm.demolished && shDm.checksumOk === false && shRb.checksum === sh0.checksum && shRb.checksumOk, `A5b 拆建 checksum 恢复（${sh0.checksum} → ${shDm.checksum} → ${shRb.checksum}）`);

if (JSON_OUT) console.log(JSON.stringify({ ok: fails === 0, fails, stats: v.stats, negativeErrors: bv.errors.length }, null, 2));
else console.log(fails ? `check-components FAILED (${fails})` : 'check-components PASSED');
process.exit(fails ? 1 : 0);
