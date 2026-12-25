// V4.5 A7-2：CMAB v2 / CBMF v2 高度源接入（自贡全图 game-data.json）。
// 输入：data/raw_height_matches.json（gitignored；由 tools/extract-height-sources.py 从 CMAB/CBMF 四川包匹配生成）。
// 规则：
//   ① 只改高度字段 h / hsrc / conf（及 hsrc2/conf2 溯源），不新增轮廓、不改 p/t/n/r；
//   ② OSM 显式 height/levels（hsrc=osm 且 conf≥0.75）保留原值；（extract 阶段已排除，脚本再兜底跳过）
//   ③ 单源命中：CBMF → hsrc='cbmf' conf=0.62；CMAB → hsrc='cmab' conf=0.58；
//   ④ 双源命中且高度接近（比值 ≤1.25 或绝对差 ≤2 m）：几何平均，hsrc='cbmf' conf=0.66，hsrc2='cmab' conf2=0.58；
//   ⑤ 双源命中但明显冲突：按面匹配程度 (IoU, 交叠面积) 选胜者，hsrc/conf 取胜者，hsrc2/conf2 记另一源；
//   ⑥ 高度限制在 [4.5, 125] m 并量化到 0.1 m（schema 要求 h≥4.5）；t 不随高度改写。
// 幂等：同一份 raw_height_matches.json 重跑结果一致；若重跑 merge-overture-buildings --write 重置了 Overture 高度，
//       再跑本脚本即可恢复高度（顺序：merge-overture → merge-height）。
// 用法：node tools/merge-height-sources.mjs          # 只读统计
//       node tools/merge-height-sources.mjs --write  # 写回 data/game-data.json
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MODEL_DISTRICT } from './landmarks.mjs';
import { ensureFullAttr } from './attribution.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const dataPath = path.join(root, 'data', 'game-data.json');
const matchPath = path.join(root, 'data', 'raw_height_matches.json');
const WRITE = process.argv.includes('--write');

const CONF = { cbmf: 0.62, cmab: 0.58, combined: 0.66 };
const CLOSE_RATIO = 1.25;
const CLOSE_ABS = 2.0;
const H_MIN = 4.5, H_MAX = 125;
const HEIGHT_ATTR = 'CMAB v2 building heights (Zhang, Zhao & Long, 2025; CC BY 4.0; figshare.com/articles/dataset/27992417); CBMF v2 building heights (Zheng et al., 2026; CC BY 4.0; zenodo.org/records/18595960)';

const data = JSON.parse(fs.readFileSync(dataPath, 'utf8'));
if (!fs.existsSync(matchPath)) { console.error(`缺少 ${matchPath}，请先运行 tools/extract-height-sources.py`); process.exit(1); }
const raw = JSON.parse(fs.readFileSync(matchPath, 'utf8'));
const matches = raw.matches || {};

const clampH = (h) => Math.round(Math.max(H_MIN, Math.min(H_MAX, h)) * 10) / 10;
const byR = new Map();
for (const b of data.buildings) byR.set(String(b.r), b);
const countHsrc = (arr) => { const c = {}; for (const b of arr) c[b.hsrc] = (c[b.hsrc] || 0) + 1; return c; };
const beforeSrc = countHsrc(data.buildings);
const beforeH = new Map(data.buildings.map((b) => [b, b.h]));

const stat = { entries: 0, missing: 0, skippedExplicitOsm: 0, applied: 0, changedH: 0, clampedLow: 0, clampedHigh: 0,
  singleCbmf: 0, singleCmab: 0, combined: 0, conflict: 0, conflictCbmf: 0, conflictCmab: 0, sameSource: 0 };
const score = (m) => [m.iou, m.inter];

for (const [key, ent] of Object.entries(matches)) {
  stat.entries++;
  const b = byR.get(key);
  if (!b) { stat.missing++; continue; }
  if (b.hsrc === 'osm' && Number(b.conf) >= 0.75) { stat.skippedExplicitOsm++; continue; }
  const c = ent.cbmf, m = ent.cmab;
  if (!c && !m) continue;
  let h, primary, secondary = null, conf, mode;
  if (c && m) {
    const h1 = clampH(c.h), h2 = clampH(m.h);
    const ratio = Math.max(h1, h2) / Math.min(h1, h2);
    if (ratio <= CLOSE_RATIO || Math.abs(h1 - h2) <= CLOSE_ABS) {
      h = clampH(Math.sqrt(h1 * h2));
      primary = 'cbmf'; secondary = 'cmab'; conf = CONF.combined; mode = 'combined'; stat.combined++;
    } else {
      const sc = score(c), sm = score(m);
      const cWin = sc[0] > sm[0] + 1e-9 || (Math.abs(sc[0] - sm[0]) <= 1e-9 && sc[1] >= sm[1]);
      primary = cWin ? 'cbmf' : 'cmab'; secondary = cWin ? 'cmab' : 'cbmf';
      h = cWin ? h1 : h2; conf = CONF[primary]; mode = 'conflict';
      stat.conflict++; if (cWin) stat.conflictCbmf++; else stat.conflictCmab++;
    }
  } else if (c) {
    h = clampH(c.h); primary = 'cbmf'; conf = CONF.cbmf; mode = 'single-cbmf'; stat.singleCbmf++;
  } else {
    h = clampH(m.h); primary = 'cmab'; conf = CONF.cmab; mode = 'single-cmab'; stat.singleCmab++;
  }
  const rawWinnerH = c && m ? (mode === 'combined' ? Math.sqrt(clampH(c.h) * clampH(m.h)) : (primary === 'cbmf' ? c.h : m.h)) : (c ? c.h : m.h);
  if (rawWinnerH < H_MIN) stat.clampedLow++;
  if (rawWinnerH > H_MAX) stat.clampedHigh++;
  if (b.h !== h) { b.h = h; stat.changedH++; } else stat.sameSource++;
  b.hsrc = primary; b.conf = conf;
  if (secondary) { b.hsrc2 = secondary; b.conf2 = CONF[secondary]; }
  else if (b.hsrc2 !== undefined || b.conf2 !== undefined) { delete b.hsrc2; delete b.conf2; }
  stat.applied++;
}

if (!data.meta.attribution || !data.meta.attribution.includes('CMAB v2')) {
  data.meta.attribution = (data.meta.attribution ? data.meta.attribution + '; ' : '') + HEIGHT_ATTR;
}
ensureFullAttr(data.meta);
data.meta.counts.buildings = data.buildings.length;

const afterSrc = countHsrc(data.buildings);
const { cx, cz, r } = MODEL_DISTRICT;
const inDistrict = data.buildings.filter((b) => {
  let sx = 0, sz = 0; const n = b.p.length / 2;
  for (let i = 0; i < b.p.length; i += 2) { sx += b.p[i]; sz += b.p[i + 1]; }
  return Math.hypot(sx / n - cx, sz / n - cz) <= r;
});
const districtAvg = inDistrict.reduce((s, b) => s + b.h, 0) / Math.max(1, inDistrict.length);

console.log(`merge-height-sources: ${WRITE ? 'WRITE' : 'DRY-RUN'} matches=${Object.keys(matches).length} applied=${stat.applied}`);
console.log('  modes:', { singleCbmf: stat.singleCbmf, singleCmab: stat.singleCmab, combined: stat.combined, conflict: stat.conflict, conflictCbmf: stat.conflictCbmf, conflictCmab: stat.conflictCmab });
console.log('  skippedExplicitOsm=' + stat.skippedExplicitOsm + ' missing=' + stat.missing + ' changedH=' + stat.changedH + ' clampedLow=' + stat.clampedLow + ' clampedHigh=' + stat.clampedHigh);
console.log('  hsrc before:', beforeSrc);
console.log('  hsrc after :', afterSrc);
console.log(`  MODEL_DISTRICT: ${inDistrict.length} 栋 / 均高 ${districtAvg.toFixed(2)} m / ≥30m ${inDistrict.filter((b) => b.h >= 30).length}`);

if (WRITE) {
  fs.writeFileSync(dataPath, JSON.stringify(data));
  console.log(`写入 data/game-data.json（${(fs.statSync(dataPath).size / 1048576).toFixed(2)} MB）`);
}