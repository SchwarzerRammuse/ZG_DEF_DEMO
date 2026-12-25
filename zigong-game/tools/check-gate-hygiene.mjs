// 方案 B2 + B4：门禁工具写盘卫生 + 挂账账本交叉校验（挂进 verify:build）
// 用法：node tools/check-gate-hygiene.mjs
// 规则：自身解析 --gate 且调用 writeFileSync 的工具，必须在 --gate 无显式 --out 时只读；
//       可用 `// gate-hygiene-ok: <原因>` 显式豁免，但原因须在 tools/hang-list.json 登记；
//       同时校验 tools/bridge-whitelist.json 的每条豁免都在 hang-list.json 有对应登记。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const toolsDir = __dirname;
const files = fs.readdirSync(toolsDir).filter((f) => f.endsWith('.mjs')).sort();

const hangPath = path.join(toolsDir, 'hang-list.json');
const wlPath = path.join(toolsDir, 'bridge-whitelist.json');
const hang = JSON.parse(fs.readFileSync(hangPath, 'utf8'));
const wl = JSON.parse(fs.readFileSync(wlPath, 'utf8'));
const openItems = (hang.items || []).filter((i) => i.status === 'open');
const hangText = (hang.items || []).map((i) => `${i.id} ${i.title} ${i.reason}`).join('\n');

const errors = [];
let gateTools = 0;
let checked = 0;

for (const file of files) {
  const code = fs.readFileSync(path.join(toolsDir, file), 'utf8');
  const lines = code.split('\n');
  const codeLines = lines.filter((ln) => !/^\s*\/\//.test(ln)); // 去注释行，避免注释提及 --gate 误报
  const body = codeLines.join('\n');
  const parsesGate = /argv\.includes\(\s*['"]--gate['"]\s*\)/.test(body);
  if (!parsesGate) continue;
  gateTools++;
  if (!/\bwriteFileSync\s*\(/.test(body)) continue;
  checked++;

  // 只读保护：const WRITE = !(GATE && !argv.includes('--out')) / GATE && !HAS_OUT 等显式分支
  const readOnlyOnGate = /\bWRITE\s*=\s*!\s*\(\s*GATE\s*&&/.test(body)
    || /\bif\s*\(\s*WRITE\s*\)\s*fs\.writeFileSync/.test(body)
    || /\bif\s*\(\s*!GATE\s*\|\|.*--out/.test(body);
  if (readOnlyOnGate) continue;

  // 显式豁免：注释 + 挂账账本登记
  const ok = lines.find((ln) => /gate-hygiene-ok:\s*(\S+)/.test(ln));
  const tag = ok && ok.match(/gate-hygiene-ok:\s*(\S+)/)[1];
  if (tag && hangText.includes(tag)) continue;

  errors.push(`gate hygiene: ${file} 在 --gate 路径可能写入 tracked 文件（改用 --gate 无 --out 只读分支，或以 // gate-hygiene-ok: <账本标签> 登记挂账）`);
}

// B4：白名单条目不得静默豁免，必须能在 hang-list 找到对应登记
const allow = Array.isArray(wl.allow) ? wl.allow : [];
for (const entry of allow) {
  const key = typeof entry === 'string' ? entry : (entry.id || `${entry.x},${entry.z}` || JSON.stringify(entry));
  if (!hangText.includes(String(key))) {
    errors.push(`gate hygiene: bridge-whitelist 条目 ${key} 未在 tools/hang-list.json 登记原因/责任人/销账条件`);
  }
}

if (errors.length) {
  for (const e of errors) console.error(e);
  process.exit(1);
}
console.log(`gate hygiene: OK（扫描 ${files.length} 个工具，--gate 工具 ${gateTools} 个，含写盘 ${checked} 个；活挂账 ${openItems.length} 条，白名单豁免 ${allow.length} 条）`);
