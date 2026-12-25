// V4.0 A1 模块拆分 · core/bridge：桥面段 64 m 网格空间索引与桥面高程查询
// 索引结构：{ segs: [{ x1, z1, y1, x2, z2, y2, hw }] }；y 为桥面顶标高（不含 +0.1 铺装）。
// 行为与原 game.js 内联实现一致：add() 只登记分段，查询前由 setCount() 启用（buildBridges 末尾统一设置）。

export function createBridgeIndex(cell = 64) {
  const segs = [];
  const grid = new Map();
  let count = 0;

  function reset() {
    segs.length = 0;
    grid.clear();
    count = 0;
  }

  function setCount(n) { count = n; }

  function add(seg) {
    const pad = seg.hw + 0.6;
    const x0 = Math.floor((Math.min(seg.x1, seg.x2) - pad) / cell), x1 = Math.floor((Math.max(seg.x1, seg.x2) + pad) / cell);
    const z0 = Math.floor((Math.min(seg.z1, seg.z2) - pad) / cell), z1 = Math.floor((Math.max(seg.z1, seg.z2) + pad) / cell);
    for (let cx = x0; cx <= x1; cx++) for (let cz = z0; cz <= z1; cz++) {
      const k = cx * 100003 + cz;
      let a = grid.get(k); if (!a) { a = []; grid.set(k, a); }
      a.push(seg);
    }
    segs.push(seg);
  }

  function deckAt(x, z) {
    if (!count) return -1e9;
    let best = -1e9;
    const cx = Math.floor(x / cell), cz = Math.floor(z / cell);
    for (let ox = -1; ox <= 1; ox++) for (let oz = -1; oz <= 1; oz++) {
      const arr = grid.get((cx + ox) * 100003 + cz + oz);
      if (!arr) continue;
      for (let i = 0; i < arr.length; i++) {
        const s = arr[i];
        const dx = s.x2 - s.x1, dz = s.z2 - s.z1, L2 = dx * dx + dz * dz;
        let t = L2 > 0 ? ((x - s.x1) * dx + (z - s.z1) * dz) / L2 : 0;
        if (t < 0 || t > 1) continue;
        const px = s.x1 + dx * t, pz = s.z1 + dz * t;
        if ((x - px) * (x - px) + (z - pz) * (z - pz) <= s.hw * s.hw) { const y = s.y1 + (s.y2 - s.y1) * t + 0.1; if (y > best) best = y; }
      }
    }
    return best;
  }

  return { segs, reset, setCount, add, deckAt, get count() { return count; } };
}
