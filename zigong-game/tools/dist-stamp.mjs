// R24 P3-R24-3：dist 新鲜度 stamp 单一实现（build-dist 写入，perf / smoke 校验；同源同序）
// 输入：构建相关脚本 + src/** + vendor/** + data/game-data.json 的内容 hash，取前 16 位 hex。
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

export function computeDistStamp(root) {
  const h = crypto.createHash('sha256');
  const addFile = (p, rel) => { h.update(rel + '\0'); h.update(fs.readFileSync(p)); h.update('\0'); };
  const addTree = (dir, relBase) => {
    for (const ent of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))) {
      const p = path.join(dir, ent.name);
      const rel = relBase + '/' + ent.name;
      if (ent.isDirectory()) addTree(p, rel);
      else if (ent.isFile()) addFile(p, rel);
    }
  };
  for (const rel of ['tools/build-dist.mjs', 'tools/bundle-game.mjs', 'tools/build-guard.mjs', 'tools/dist-stamp.mjs', 'tools/landmarks.mjs']) addFile(path.join(root, rel), rel);
  addTree(path.join(root, 'src'), 'src');
  addTree(path.join(root, 'vendor'), 'vendor');
  addFile(path.join(root, 'data/game-data.json'), 'data/game-data.json');
  return h.digest('hex').slice(0, 16);
}
