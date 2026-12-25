// V4.0 A1 模块拆分 · core/water：水面高程规则（waterYFor ①②③，纯函数，依赖注入采样/台地快照）
import { pointInPoly } from './geom.js';

export function computeWaterY(poly, { terrSample, padClusters, waterY }) {
  const p = poly.p; let a = 1e9, b = -1e9, c = 1e9, d = -1e9, ar = 0;
  for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) {
    a = Math.min(a, p[i]); b = Math.max(b, p[i]); c = Math.min(c, p[i + 1]); d = Math.max(d, p[i + 1]);
    ar += p[j] * p[i + 1] - p[i] * p[j + 1];
  }
  const n = p.length / 2;
  if (!n) return waterY;
  const area = Math.abs(ar) / 2, small = area < 80000;   // 小水面（湖泊/池塘），大河不动
  // 采样：边界点 + 多边形内部网格点（步长 ≥20 m），避免只看边界漏掉内部高地
  const pts = [];
  for (let i = 0; i < p.length; i += 2) pts.push(p[i], p[i + 1]);
  const step = Math.max(20, Math.sqrt(area) / 8);
  for (let x = a + step / 2; x < b; x += step) for (let z = c + step / 2; z < d; z += step) if (pointInPoly(x, z, p)) pts.push(x, z);
  const ts = [];
  for (let i = 0; i < pts.length; i += 2) ts.push(terrSample(pts[i], pts[i + 1]));
  const m = ts.length;
  if (!m) return waterY;
  const sorted = [...ts].sort((x, y) => x - y);
  const tMin = sorted[0], tMax = sorted[m - 1], med = sorted[m >> 1];
  // ① 落在地标台地内（≥50% 采样点在某个簇的平区内）：水面与台地齐平（+0.15 m）。
  let best = null;
  for (const cl of padClusters) {
    let inside = 0;
    for (let i = 0; i < pts.length; i += 2) if (Math.hypot(pts[i] - cl.x, pts[i + 1] - cl.z) <= cl.r) inside++;
    const frac = inside / (pts.length / 2);
    if (frac > 0 && (!best || frac > best.frac)) best = { c: cl, frac };
  }
  if (best && best.frac >= 0.5) return best.c.base + 0.15;
  // ①-b 只有一部分落在台地内的小水面：同样抬到台地高程，但要求「悬空」可控
  //      （水面高于地面 0.5 m 以上的采样点 ≤25%），否则宁可不抬，避免出现悬空水片。
  if (best && small) {
    const y = best.c.base + 0.15;
    if (ts.filter((t) => t < y - 0.5).length / m <= 0.25) return y;
  }
  // ② 整片基本同高（极差 ≤2.0 m）且明显高于河道水位：水面贴到最高地面之上 0.12 m。
  if (tMax - tMin <= 2.0 && tMax > waterY + 0.3) return tMax + 0.12;
  // ③ 其余水域：只有 ≥85% 采样点与中位数相差 ≤1 m 才抬到中位数 + 0.12 m；否则保持河道水位。
  if (med <= waterY + 0.3) return waterY;
  const near = ts.filter((t) => Math.abs(t - med) <= 1.0).length / m;
  return near >= 0.85 ? med + 0.12 : waterY;
}
