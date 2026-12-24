import fs from 'node:fs';
import esprima from 'esprima';
import estraverse from 'estraverse';
const lines = fs.readFileSync('src/game.js','utf8').split('\n');
const a = Number(process.argv[2]), b = Number(process.argv[3]);
const code = lines.slice(a-1,b).join('\n');
const ast = esprima.parseScript(code, { range: true });
const declared = new Set();
const free = new Set();
// crude: collect all declared names anywhere, and identifiers not declared
estraverse.traverse(ast, {
  enter(node, parent) {
    if (node.type === 'FunctionDeclaration' && node.id) declared.add(node.id.name);
    if (node.type === 'VariableDeclarator' && node.id.type === 'Identifier') declared.add(node.id.name);
    if (node.type === 'FunctionExpression' || node.type === 'ArrowFunctionExpression') {
      for (const p of node.params) { if (p.type === 'Identifier') declared.add(p.name); else if (p.type === 'AssignmentPattern' && p.left.type==='Identifier') declared.add(p.left.name); }
    }
    if (node.type === 'CatchClause' && node.param) declared.add(node.param.name);
  }
});
estraverse.traverse(ast, {
  enter(node, parent) {
    if (node.type === 'Identifier') {
      if (parent && ((parent.type === 'MemberExpression' && parent.property === node && !parent.computed) || (parent.type === 'Property' && parent.key === node && !parent.computed && !parent.shorthand))) return;
      if (parent && parent.type === 'VariableDeclarator' && parent.id === node) return;
      if (parent && parent.type === 'FunctionDeclaration' && parent.id === node) return;
      if (!declared.has(node.name)) free.add(node.name);
    }
  }
});
console.log([...free].sort().join('\n'));