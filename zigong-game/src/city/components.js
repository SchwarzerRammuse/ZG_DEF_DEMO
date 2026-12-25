// V4.0 A5a 构件数据模型（前置小切片，只加数据接口；默认不启用、不改渲染）
// 口径：house / piece / form 三层；4 m 空间网格；每层 counts[l] / left[l] 支撑计数；逐件可追溯 materialId / 厚度 / 承重权重。
// 本模块不 import three，不接入 game.js bundle（A5b 才做样板楼与渲染）。
export const COMPONENT_GRID_SIZE = 4; // m，A5a 固定 4 m 网格
export const PIECE_TYPES = ['floor', 'wall', 'core', 'lintel', 'trim'];
export const FORM_TYPES = ['box', 'slab', 'column', 'beam'];
export const SUPPORT_TYPES = new Set(['floor', 'wall', 'core', 'lintel']);

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const round = (v, n = 4) => Math.round(v * 10 ** n) / 10 ** n;

export function cellKeyOf(x, z, size = COMPONENT_GRID_SIZE) {
  return Math.floor(x / size) + ',' + Math.floor(z / size);
}

// 规范化厚度：墙/楼板/过梁等允许传原始厚度，统一保留 4 位小数并校验 > 0
function normPiece(p, house, index) {
  const type = String(p.type || '');
  const floor = Number(p.floor);
  const x = Number(p.x), z = Number(p.z);
  const w = Number(p.w ?? 1), d = Number(p.d ?? p.thickness ?? 0.2), h = Number(p.h ?? 1);
  // R19 P3-2①：缺省厚度取三边最小值（10×8 楼板不再得 8 m；墙 10×0.2×3 得 0.2；楼板 10×8×0.2 得 0.2）
  const thickness = Number(p.thickness ?? Math.min(w, d, h));
  return {
    id: String(p.id || `${house.id}:p${index}`),
    houseId: house.id,
    type,
    form: String(p.form || (type === 'floor' ? 'slab' : type === 'core' ? 'column' : type === 'lintel' ? 'beam' : 'box')),
    floor,
    x: round(x), z: round(z),
    w: round(w), d: round(d), h: round(h),
    thickness: round(thickness),
    materialId: String(p.materialId || ''),
    loadWeight: Number(p.loadWeight ?? (SUPPORT_TYPES.has(type) ? 1 : 0)),
    tags: Array.isArray(p.tags) ? p.tags.map(String) : [],
  };
}

export function createHouse({ id, x = -3650, z = 830, rotation = 0, floors = 1, name = '' } = {}) {
  if (!id) throw new Error('createHouse: 缺少 id');
  const n = Math.max(1, Math.floor(Number(floors) || 1));
  return { id: String(id), name: String(name), x: Number(x), z: Number(z), rotation: Number(rotation) || 0, floors: n, pieces: [], forms: [] };
}

export function createComponentModel({ gridSize = COMPONENT_GRID_SIZE, district = null } = {}) {
  const houses = new Map();
  const grid = new Map(); // 4 m cell -> Set(pieceId)
  const pieceById = new Map();
  let built = false;

  function addHouse(input) {
    const house = input instanceof Object && input.pieces ? input : createHouse(input);
    if (houses.has(house.id)) throw new Error(`addHouse: 重复 house id ${house.id}`);
    houses.set(house.id, house);
    built = false;
    return house;
  }

  function addPiece(houseId, input) {
    const house = houses.get(houseId);
    if (!house) throw new Error(`addPiece: 未知 house ${houseId}`);
    const piece = normPiece(input || {}, house, house.pieces.length);
    if (pieceById.has(piece.id)) throw new Error(`addPiece: 重复 piece id ${piece.id}`);
    house.pieces.push(piece);
    pieceById.set(piece.id, piece);
    built = false;
    return piece;
  }

  // 表单：只做形式登记（A5a 接口占位，A5b 再生成几何）
  function addForm(houseId, form) {
    const house = houses.get(houseId);
    if (!house) throw new Error(`addForm: 未知 house ${houseId}`);
    const f = {
      id: String(form.id || `${houseId}:f${house.forms.length}`),
      type: String(form.type || 'box'),
      floor: Number(form.floor ?? 0),
      pieceIds: Array.isArray(form.pieceIds) ? form.pieceIds.map(String) : [],
    };
    house.forms.push(f);
    return f;
  }

  // 重建 4 m 网格（按构件中心 cell 登记；仅用于查询/校验，不改渲染）
  function buildGrid() {
    grid.clear();
    for (const [houseId, house] of houses) {
      for (const p of house.pieces) {
        p.houseId = houseId;
        const k = cellKeyOf(p.x, p.z, gridSize);
        let set = grid.get(k);
        if (!set) { set = new Set(); grid.set(k, set); }
        set.add(p.id);
      }
    }
    built = true;
    return grid;
  }

  function ensureGrid() {
    if (!built) buildGrid();
  }

  function queryGrid(x, z) {
    ensureGrid();
    const k = cellKeyOf(x, z, gridSize);
    return Array.from(grid.get(k) || [], (id) => pieceById.get(id));
  }

  // 每层支撑计数：counts[l]=该层结构件总数，left[l]=移除 removedIds 后剩余数
  function supportCounts(houseOrId, removedIds = null) {
    const house = typeof houseOrId === 'string' ? houses.get(houseOrId) : houseOrId;
    if (!house) throw new Error('supportCounts: 未知 house');
    const removed = removedIds ? new Set(removedIds) : null;
    const counts = new Array(house.floors).fill(0);
    const left = new Array(house.floors).fill(0);
    for (const p of house.pieces) {
      if (!SUPPORT_TYPES.has(p.type) || p.loadWeight <= 0) continue;
      if (!Number.isInteger(p.floor) || p.floor < 0 || p.floor >= house.floors) continue;
      counts[p.floor]++;
      if (!removed || !removed.has(p.id)) left[p.floor]++;
    }
    return { counts, left };
  }

  function validate() {
    const errors = [];
    const seenIds = new Set();
    if (!(gridSize > 0)) errors.push(`gridSize 非法: ${gridSize}`);
    for (const house of houses.values()) {
      if (!isNum(house.x) || !isNum(house.z)) errors.push(`house ${house.id} 坐标非法`);
      if (!Number.isInteger(house.floors) || house.floors < 1) errors.push(`house ${house.id} floors 非法: ${house.floors}`);
      for (const p of house.pieces) {
        if (seenIds.has(p.id)) errors.push(`piece id 重复: ${p.id}`);
        seenIds.add(p.id);
        if (!PIECE_TYPES.includes(p.type)) errors.push(`${p.id}: 未知 type ${p.type}`);
        if (!Number.isInteger(p.floor) || p.floor < 0 || p.floor >= house.floors) errors.push(`${p.id}: floor=${p.floor} 越界（house floors=${house.floors}）`);
        if (!isNum(p.x) || !isNum(p.z)) errors.push(`${p.id}: 坐标非法`);
        if (!(p.w > 0) || !(p.d > 0) || !(p.h > 0)) errors.push(`${p.id}: 尺寸必须 > 0`);
        if (!(p.thickness > 0)) errors.push(`${p.id}: 规范化厚度必须 > 0`);
        if (!p.materialId) errors.push(`${p.id}: 缺少 materialId`);
        if (!(p.loadWeight >= 0)) errors.push(`${p.id}: loadWeight 必须 >= 0`);
      }
      // R19 P3-2②：form 只允许引用本 house 的 piece（按 house 自己的 id 集合校验，跨 house 引用一律报错）
      const houseIds = new Set(house.pieces.map((p) => p.id));
      for (const f of house.forms) {
        if (!FORM_TYPES.includes(f.type)) errors.push(`${f.id}: 未知 form.type ${f.type}`);
        for (const pid of f.pieceIds) if (!houseIds.has(pid)) errors.push(`${f.id}: 引用不存在的 piece 或不属于本 house: ${pid}`);
      }
    }
    // 网格一致性：每个 piece 都应能按中心 cell 查到
    ensureGrid();
    for (const [pid, p] of pieceById) {
      const k = cellKeyOf(p.x, p.z, gridSize);
      if (!grid.get(k) || !grid.get(k).has(pid)) errors.push(`网格未登记 ${pid} @ ${k}`);
    }
    const pieceCount = pieceById.size;
    const cellCount = grid.size;
    let supportTotal = 0;
    for (const h of houses.values()) supportTotal += supportCounts(h).counts.reduce((a, b) => a + b, 0);
    return { ok: errors.length === 0, errors, stats: { houses: houses.size, pieces: pieceCount, cells: cellCount, gridSize, supportTotal } };
  }

  // R19 P3-2③：返回深拷贝快照，调用方修改不会回写模型内部
  function snapshot() {
    ensureGrid();
    return {
      gridSize,
      district: district ? JSON.parse(JSON.stringify(district)) : district,
      houses: Array.from(houses.values(), (h) => JSON.parse(JSON.stringify(h))),
      grid: Array.from(grid.entries()).map(([key, set]) => ({ key, pieces: Array.from(set) })).sort((a, b) => a.key.localeCompare(b.key)),
    };
  }

  return { gridSize, district, addHouse, addPiece, addForm, buildGrid, queryGrid, supportCounts, validate, snapshot };
}
