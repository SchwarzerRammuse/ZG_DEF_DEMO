// V4.0 A1 二次返工（R11 P1）：晚绑定/可变变量不得按值传入 create* 工厂
// 检查 game.js 顶层全部 let/var（含数组等可变状态）是否在 createX({...}) 参数里以裸标识符出现；
// 必须用 getX: () => x 形式（或 const 常量/对象内嵌方法）。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { transformSync } from 'esbuild';
import esprima from 'esprima';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const file = path.join(root, 'src/game.js');
const raw = fs.readFileSync(file, 'utf8');
const code = transformSync(raw, { loader: 'js', format: 'esm', target: 'es2017' }).code;
const ast = esprima.parseModule(code, { loc: true });

const late = new Set();
function names(p, out) {
  if (!p) return;
  if (p.type === 'Identifier') out.push(p.name);
  else if (p.type === 'ArrayPattern') p.elements.forEach((e) => names(e, out));
  else if (p.type === 'ObjectPattern') p.properties.forEach((pr) => names(pr.type === 'RestElement' ? pr.argument : pr.value, out));
  else if (p.type === 'AssignmentPattern') names(p.left, out);
  else if (p.type === 'RestElement') names(p.argument, out);
}
// game.js 的全部逻辑包在顶层 IIFE `(() => { ... })()` 里
const iife = ast.body.find((st) => st.type === 'ExpressionStatement' && st.expression.type === 'CallExpression');
const body = iife && iife.expression.callee && iife.expression.callee.body && iife.expression.callee.body.body;
if (!body) { console.log('late-bind check: 未找到顶层 IIFE'); process.exit(1); }
for (const st of body) {
  if (st.type === 'VariableDeclaration' && st.kind !== 'const') {
    // V4.0 B1 首检挂账：覆盖全部顶层 let/var（不再只筛声明时未赋初值的晚绑定）
    for (const d of st.declarations) {
      const ids = []; names(d.id, ids); ids.forEach((n) => late.add(n));
    }
  }
}

const errors = [];
function walk(node) {
  if (!node || typeof node !== 'object') return;
  if (Array.isArray(node)) { node.forEach(walk); return; }
  if (node.type === 'CallExpression' && node.callee.type === 'Identifier' && /^create[A-Z]/.test(node.callee.name) && node.arguments[0] && node.arguments[0].type === 'ObjectExpression') {
    for (const pr of node.arguments[0].properties) {
      if (pr.type !== 'Property') continue;
      const val = pr.value;
      if (val.type === 'Identifier' && late.has(val.name)) {
        errors.push(`${node.callee.name} 参数 ${pr.key.name || pr.key.value} 裸传晚绑定变量 ${val.name} @ ${val.loc.start.line}:${val.loc.start.column + 1}`);
      }
    }
  }
  for (const k of Object.keys(node)) {
    if (k === 'loc' || k === 'range' || k === 'type') continue;
    const v = node[k];
    if (v && typeof v === 'object') walk(v);
  }
}
walk(ast);
if (errors.length) {
  console.log(`late-bind check FAILED: ${errors.length} violation(s)`);
  for (const e of errors) console.log('  ' + e);
  process.exit(1);
}
console.log(`late-bind check OK（game.js 顶层 let/var 共 ${late.size} 个，无裸传 create* 工厂）`);