// V4.0 A1 模块拆分 · city/buildings：建筑记录、90 m 网格索引与 cluster 分桶
// 原 game.js 的 TYPE_PALETTE / STYLE_METRICS / hash01 / buildings / bGrid / clusters / dirtyClusters / CELL / CLUSTER
// 与 prepareBuildings / buildingsNear / buildingAt 逐字迁出；依赖注入 DATA / clamp / pointInPoly。
import { BUILD_CELL } from '../core/constants.js';
export function createBuildings({ DATA, clamp, pointInPoly }) {
  const TYPE_PALETTE = [
    [[214, 205, 190], [204, 198, 188], [194, 198, 203], [224, 216, 200], [184, 176, 164], [212, 208, 196], [186, 174, 158]], // res
    [[216, 208, 192], [198, 203, 209], [188, 196, 205], [226, 216, 198], [202, 188, 168], [172, 180, 190]], // apt
    [[160, 178, 198], [138, 162, 188], [180, 194, 208], [120, 144, 172], [192, 176, 154], [150, 168, 180]], // com
    [[112, 144, 174], [94, 126, 156], [140, 166, 190], [84, 112, 138], [158, 182, 200], [100, 130, 150]], // off
    [[182, 182, 176], [162, 164, 162], [196, 190, 176], [152, 154, 152]], // ind
    [[216, 200, 168], [202, 178, 142], [224, 212, 188], [186, 158, 126], [224, 196, 120]], // pub
    [[226, 174, 106], [238, 158, 130], [150, 196, 206], [236, 210, 130]], // landmark
  ];
  const hash01 = (n) => { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };
  // 立面样式：[层高, 开间宽]，对应 res/apt/com/off/ind/pub/land
  const STYLE_METRICS = [[3.0, 3.2], [3.1, 3.6], [4.4, 4.6], [3.9, 3.0], [5.5, 6.5], [4.4, 4.2], [4.6, 4.4]];

  const buildings = [];
  const bGrid = new Map();          // 90m grid: cell -> [indices]
  const clusters = new Map();       // V4.0 B1：72 m cell（与 A4 空间索引同口径）-> {key, ids, mesh(仅损伤 overlay)}
  const dirtyClusters = new Set();
  const CELL = 90, CLUSTER = BUILD_CELL;   // V3.8.1 建造网格 90 m；V4.0 B1 建筑批次/脏重建单元与 A4 共用 BUILD_CELL（72 m）
  let minX = -8500, maxX = 7800, minZ = -11000, maxZ = 8200;

  function prepareBuildings() {
    const seen = new Set();
    DATA.buildings.forEach((raw, i) => {
      const p = raw.p;
      let cx = 0, cz = 0, n = p.length / 2;
      let sx = 0, sz = 0;
      for (let k = 0; k < p.length; k += 2) { sx += p[k]; sz += p[k + 1]; }
      cx = sx / n; cz = sz / n;
      let area = 0;
      for (let k = 0; k < p.length; k += 2) { const j = (k + 2) % p.length; area += p[k] * p[j + 1] - p[j] * p[k + 1]; }
      area = Math.abs(area) / 2;
      let radius = 0;
      for (let k = 0; k < p.length; k += 2) { const d = Math.hypot(p[k] - cx, p[k + 1] - cz); if (d > radius) radius = d; }
      if (area < 16) return;
      const h = raw.h;
      const hpMax = Math.round(clamp(220 + Math.sqrt(area) * h * 1.15 + area * 0.12, 260, 5200));
      // color
      let col;
      const nm = raw.n || '';
      if (/恐龙|恐龍|方特|王国/.test(nm)) col = [118, 164, 208];
      else if (/盐业|历史博物|桓侯|会馆/.test(nm)) col = [186, 92, 66];
      else if (/彩灯|灯会/.test(nm)) col = [235, 180, 74];
      else if (/博物/.test(nm)) col = [150, 190, 214];
      else {
        const pal = TYPE_PALETTE[raw.t] || TYPE_PALETTE[0];
        col = pal[Math.floor(hash01(raw.r) * pal.length) % pal.length];
      }
      // slight brightness variation
      const v = 0.9 + hash01(raw.r * 3.7) * 0.2;
      const color = [Math.min(255, Math.round(col[0] * v)), Math.min(255, Math.round(col[1] * v)), Math.min(255, Math.round(col[2] * v))];
      const sm = STYLE_METRICS[raw.t] || STYLE_METRICS[0];
      // 定向包围盒（沿最长边）→ 用于屋顶女儿墙 / 坡屋顶 / 屋顶设备 / 高楼收分
      let ux = 1, uz = 0, bestLen = -1;
      for (let k = 0; k < p.length; k += 2) {
        const j = (k + 2) % p.length;
        const dx = p[j] - p[k], dz = p[j + 1] - p[k + 1];
        const L = dx * dx + dz * dz;
        if (L > bestLen) { bestLen = L; ux = dx; uz = dz; }
      }
      const el = Math.hypot(ux, uz) || 1; ux /= el; uz /= el;
      const vx = -uz, vz = ux;
      let uMin = 1e9, uMax = -1e9, vMin = 1e9, vMax = -1e9;
      for (let k = 0; k < p.length; k += 2) {
        const rx = p[k] - cx, rz = p[k + 1] - cz;
        const pu = rx * ux + rz * uz, pv = rx * vx + rz * vz;
        if (pu < uMin) uMin = pu; if (pu > uMax) uMax = pu; if (pv < vMin) vMin = pv; if (pv > vMax) vMax = pv;
      }
      const hx0 = (uMax - uMin) / 2, hz0 = (vMax - vMin) / 2;
      const uc = (uMax + uMin) / 2, vc = (vMax + vMin) / 2;
      const rectFrac = area / Math.max(1, 4 * hx0 * hz0);
      const b = {
        idx: buildings.length, pts: p, cx, cz, area, radius, h, hpMax, hp: hpMax, stage: 0, alive: true,
        t: raw.t, name: nm, rid: raw.r, color, xs: cx, zs: cz, baseY: raw.y,
        style: raw.t | 0, floorH: sm[0], bayW: sm[1], seed: 0.17 + hash01(raw.r * 2.31 + 1.7) * 97.0,
        ux, uz, rcx: cx + uc * ux + vc * vx, rcz: cz + uc * uz + vc * vz, hx0, hz0,
        isRect: rectFrac > 0.72 && hx0 > 2 && hz0 > 2,
      };
      buildings.push(b);
      // 90m grid (insert into all cells overlapped by bbox)
      const x0 = Math.floor((cx - radius) / CELL), x1 = Math.floor((cx + radius) / CELL);
      const z0 = Math.floor((cz - radius) / CELL), z1 = Math.floor((cz + radius) / CELL);
      for (let gx = x0; gx <= x1; gx++) for (let gz = z0; gz <= z1; gz++) {
        const k = gx * 100003 + gz;
        let arr = bGrid.get(k); if (!arr) { arr = []; bGrid.set(k, arr); }
        arr.push(b.idx);
      }
      // cluster by centroid
      const ck = `${Math.floor(cx / CLUSTER)},${Math.floor(cz / CLUSTER)}`;
      let cl = clusters.get(ck); if (!cl) { cl = { key: ck, ids: [], mesh: null }; clusters.set(ck, cl); }
      cl.ids.push(b.idx);
    });
  }
  function buildingsNear(x, z) {
    const gx = Math.floor(x / CELL), gz = Math.floor(z / CELL);
    const arr = bGrid.get(gx * 100003 + gz);
    return arr || null;
  }
  function buildingAt(x, z) {
    const arr = buildingsNear(x, z);
    if (!arr) return null;
    for (let i = 0; i < arr.length; i++) {
      const b = buildings[arr[i]];
      if (b.alive && Math.abs(x - b.cx) < b.radius + 1 && Math.abs(z - b.cz) < b.radius + 1 && pointInPoly(x, z, b.pts)) return b;
    }
    return null;
  }

  return { buildings, bGrid, clusters, dirtyClusters, CELL, CLUSTER, hash01, prepareBuildings, buildingsNear, buildingAt };
}
