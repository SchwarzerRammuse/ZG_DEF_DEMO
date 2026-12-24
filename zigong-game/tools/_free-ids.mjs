// 临时分析：给定起止行，列出自由标识符（用完删除）
import fs from 'node:fs';
import esprima from 'esprima';
import estraverse from 'estraverse';
const [a, b] = process.argv.slice(2).map(Number);
const lines = fs.readFileSync(new URL('../src/game.js', import.meta.url), 'utf8').split('\n');
const block = lines.slice(a - 1, b);
const code = 'function __wrap(){\n' + block.join('\n') + '\n}';
let ast;
try { ast = esprima.parseScript(code, { tolerant: false }); } catch (e) { console.error('parse error', e.message); process.exit(1); }
const declared = new Set();
const refs = new Map();
const addDecl = (name) => declared.add(name);
function collectPattern(p, f) {
  if (!p) return;
  if (p.type === 'Identifier') f(p.name);
  else if (p.type === 'ObjectPattern') for (const q of p.properties) collectPattern(q.value || q.argument, f);
  else if (p.type === 'ArrayPattern') for (const q of p.elements) collectPattern(q, f);
  else if (p.type === 'AssignmentPattern') collectPattern(p.left, f);
  else if (p.type === 'RestElement') collectPattern(p.argument, f);
}
function isRef(node, parent, key) {
  if (!parent) return true;
  if (parent.type === 'MemberExpression' && key === 'property' && !parent.computed) return false;
  if (parent.type === 'Property' && key === 'key' && !parent.computed && parent.shorthand === false) return false;
  if (parent.type === 'MethodDefinition' && key === 'key' && !parent.computed) return false;
  if (parent.type === 'LabeledStatement' || parent.type === 'BreakStatement' || parent.type === 'ContinueStatement') return false;
  return true;
}
const parents = [];
estraverse.traverse(ast, {
  enter(node, parent) {
    if (node.type === 'FunctionDeclaration' || node.type === 'FunctionExpression' || node.type === 'ArrowFunctionExpression') {
      if (node.id) addDecl(node.id.name);
      for (const p of node.params) collectPattern(p, addDecl);
    }
    if (node.type === 'VariableDeclarator') collectPattern(node.id, addDecl);
    if (node.type === 'CatchClause' && node.param) collectPattern(node.param, addDecl);
    if (node.type === 'ClassDeclaration' && node.id) addDecl(node.id.name);
  },
});
// second pass needs parent context; use this.parents via leave? estraverse replace pattern manual
function walk(node, parent, key) {
  if (!node || typeof node.type !== 'string') return;
  if (node.type === 'Identifier') {
    if (isRef(node, parent, key)) refs.set(node.name, (refs.get(node.name) || 0) + 1);
  }
  for (const k of Object.keys(node)) {
    if (k === 'type' || k === 'loc' || k === 'range') continue;
    const v = node[k];
    if (Array.isArray(v)) v.forEach((c, i) => walk(c, node, k, i));
    else if (v && typeof v.type === 'string') walk(v, node, k);
  }
}
walk(ast, null, null);
const free = [...refs.entries()].filter(([n]) => !declared.has(n) && !['Math', 'window', 'document', 'console', 'undefined', 'Object', 'Array', 'JSON', 'Number', 'String', 'Boolean', 'Set', 'Map', 'Float32Array', 'Uint8Array', 'Uint16Array', 'Uint32Array', 'Int16Array', 'Infinity', 'NaN', 'Promise', 'Date', 'performance', 'localStorage', 'navigator', 'location', 'requestAnimationFrame', 'setTimeout', 'clearTimeout', 'AudioContext', 'URLSearchParams'].includes(n)).sort((a, b) => b[1] - a[1]);
console.log('lines', a, '-', b, 'block lines', block.length);
console.log('FREE:', free.map(([n, c]) => n + ':' + c).join(', '));
console.log('DECL:', [...declared].sort().join(', '));