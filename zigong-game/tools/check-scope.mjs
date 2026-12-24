// V4.0 A1 返工（R10 P1-5）：未声明引用静态检查
// 对 src/**/*.js 逐个用 esbuild 转译到 es2018 + esprima 解析，按作用域链查找每个标识符引用。
// 用法：node tools/check-scope.mjs   （发现问题 exit 1）
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { transformSync } from 'esbuild';
import esprima from 'esprima';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const srcDir = path.join(root, 'src');

const GLOBALS = new Set([
  'window', 'document', 'console', 'Math', 'THREE', 'Infinity', 'NaN', 'undefined', 'globalThis',
  'Array', 'Object', 'String', 'Number', 'Boolean', 'Function', 'JSON', 'Math', 'Date', 'RegExp', 'Error', 'TypeError',
  'Promise', 'Set', 'Map', 'WeakMap', 'WeakSet', 'Symbol', 'Proxy', 'Reflect', 'BigInt',
  'Float32Array', 'Float64Array', 'Int32Array', 'Uint8Array', 'Uint16Array', 'Uint32Array', 'Int16Array', 'Int8Array', 'ArrayBuffer', 'DataView', 'atob', 'btoa',
  'parseInt', 'parseFloat', 'isNaN', 'isFinite', 'encodeURIComponent', 'decodeURIComponent', 'encodeURI', 'decodeURI',
  'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'requestAnimationFrame', 'cancelAnimationFrame',
  'performance', 'navigator', 'location', 'history', 'localStorage', 'sessionStorage', 'URLSearchParams', 'URL', 'Blob', 'FileReader',
  'matchMedia', 'devicePixelRatio', 'innerWidth', 'innerHeight', 'screen', 'Image', 'Event', 'CustomEvent', 'KeyboardEvent', 'MouseEvent',
  'AudioContext', 'webkitAudioContext', 'ResizeObserver', 'MutationObserver', 'IntersectionObserver', 'DOMParser', 'XMLSerializer',
  'HTMLElement', 'HTMLCanvasElement', 'HTMLImageElement', 'HTMLInputElement', 'Node', 'NodeList', 'OffscreenCanvas',
]);

class Scope {
  constructor(parent) { this.parent = parent; this.names = new Set(); }
  has(n) { for (let s = this; s; s = s.parent) if (s.names.has(n)) return true; return false; }
}

function patternNames(p, out) {
  if (!p) return;
  switch (p.type) {
    case 'Identifier': out.push(p); break;
    case 'AssignmentPattern': patternNames(p.left, out); break;
    case 'RestElement': patternNames(p.argument, out); break;
    case 'ArrayPattern': for (const el of p.elements) patternNames(el, out); break;
    case 'ObjectPattern': for (const pr of p.properties) patternNames(pr.type === 'RestElement' ? pr.argument : pr.value, out); break;
  }
}

function analyze(file) {
  const raw = fs.readFileSync(file, 'utf8');
  const code = transformSync(raw, { loader: 'js', format: 'esm', target: 'es2017' }).code;
  const ast = esprima.parseModule(code, { loc: true });
  const fnScope = new WeakMap();
  const bindingIds = new WeakSet();
  const errors = [];
  const moduleScope = new Scope(null);
  fnScope.set(ast, moduleScope);

  const declare = (scope, ids) => { for (const id of ids) { scope.names.add(id.name); bindingIds.add(id); } };

  // 收集一个函数体（不进入嵌套函数）里的全部 var/let/const/function/class 声明
  function collect(node, scope, isFnRoot) {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) { for (const n of node) collect(n, scope, isFnRoot); return; }
    if (node.type === 'FunctionDeclaration') {
      if (node.id) declare(scope, [node.id]);
      const fs = new Scope(scope); fnScope.set(node, fs);
      const ids = []; for (const p of node.params) patternNames(p, ids); declare(fs, ids);
      collect(node.body, fs, true); return;
    }
    if (node.type === 'FunctionExpression' || node.type === 'ArrowFunctionExpression') {
      const fs = new Scope(scope); fnScope.set(node, fs);
      if (node.id) declare(fs, [node.id]);
      const ids = []; for (const p of node.params) patternNames(p, ids); declare(fs, ids);
      collect(node.body, fs, true); return;
    }
    if (node.type === 'VariableDeclaration') {
      const ids = []; for (const d of node.declarations) patternNames(d.id, ids); declare(scope, ids);
      for (const d of node.declarations) collect(d.init, scope, isFnRoot);
      return;
    }
    if (node.type === 'ClassDeclaration' || node.type === 'ClassExpression') {
      if (node.id && node.type === 'ClassDeclaration') declare(scope, [node.id]);
      collect(node.body, scope, isFnRoot); return;
    }
    if (node.type === 'CatchClause') {
      const ids = []; patternNames(node.param, ids); declare(scope, ids);
      collect(node.body, scope, isFnRoot); return;
    }
    if (node.type === 'ImportDeclaration') {
      for (const sp of node.specifiers) declare(moduleScope, [sp.local]);
      return;
    }
    if (node.type === 'ExportNamedDeclaration' || node.type === 'ExportDefaultDeclaration') {
      collect(node.declaration, scope, isFnRoot); return;
    }
    if (node.type === 'ForStatement' || node.type === 'ForInStatement' || node.type === 'ForOfStatement') {
      collect(node.init, scope, isFnRoot); collect(node.left, scope, isFnRoot);
      collect(node.right, scope, isFnRoot); collect(node.body, scope, isFnRoot); return;
    }
    for (const k of Object.keys(node)) {
      if (k === 'loc' || k === 'range' || k === 'type') continue;
      const v = node[k];
      if (v && typeof v === 'object') collect(v, scope, isFnRoot);
    }
  }
  collect(ast, moduleScope, false);

  function lookupScopeFor(node, scope) {
    return fnScope.get(node) || scope;
  }
  function visit(node, scope) {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) { for (const n of node) visit(n, scope); return; }
    if (node.type === 'Identifier') {
      if (bindingIds.has(node)) return;
      if (!scope.has(node.name) && !GLOBALS.has(node.name)) {
        errors.push(`${path.relative(root, file)}  ${node.name} @ ${node.loc.start.line}:${node.loc.start.column + 1}`);
      }
      return;
    }
    if (node.type === 'MemberExpression') {
      visit(node.object, scope);
      if (node.computed) visit(node.property, scope);
      return;
    }
    if (node.type === 'Property') {
      if (node.computed) visit(node.key, scope);
      visit(node.value, scope);
      return;
    }
    if (node.type === 'MethodDefinition' || node.type === 'PropertyDefinition') {
      if (node.computed) visit(node.key, scope);
      visit(node.value, scope);
      return;
    }
    if (node.type === 'LabeledStatement') { visit(node.body, scope); return; }
    if (node.type === 'BreakStatement' || node.type === 'ContinueStatement') return;
    if (node.type === 'ImportDeclaration') return;
    if (node.type === 'ExportSpecifier' || node.type === 'ImportSpecifier') return;
    if (node.type === 'FunctionDeclaration' || node.type === 'FunctionExpression' || node.type === 'ArrowFunctionExpression') {
      const fs = lookupScopeFor(node, scope);
      for (const p of node.params) visit(p, fs);
      visit(node.body, fs);
      return;
    }
    for (const k of Object.keys(node)) {
      if (k === 'loc' || k === 'range' || k === 'type') continue;
      const v = node[k];
      if (v && typeof v === 'object') visit(v, scope);
    }
  }
  visit(ast, moduleScope);
  return { file, errors };
}

function walk(dir, out = []) {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, ent.name);
    if (ent.isDirectory()) walk(p, out); else if (ent.name.endsWith('.js')) out.push(p);
  }
  return out;
}

const files = walk(srcDir).sort();
let n = 0;
const all = [];
for (const f of files) {
  const r = analyze(f);
  if (r.errors.length) { n += r.errors.length; all.push(...r.errors); }
}
if (all.length) {
  console.log(`scope check FAILED: ${all.length} undefined reference(s)`);
  for (const e of all) console.log('  ' + e);
  process.exit(1);
}
console.log(`scope check OK（${files.length} 个源文件，无未声明引用）`);