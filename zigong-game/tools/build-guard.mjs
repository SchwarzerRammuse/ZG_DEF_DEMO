// V4.0 A2 构建安全网（R8 P1-3）：源码 / 产物级自检
// 用法：node tools/build-guard.mjs            # 自检源码 + 已有产物（无产物则跳过产物段）
// 导出：assertSources({game,three,html,data})、assertArtifact(out)
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { transformSync } from 'esbuild';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
export const LIMIT_20MIB = 20 * 1048576;
export const WARN_12MIB = 12 * 1048576;
export const THREE_REVISION = '180';

// R9 P2：不依赖压缩产物字面串，直接读 THREE.REVISION；兼容 classic 全局与 esbuild IIFE（window.THREE）
// 沙箱执行失败时退回源码特征匹配（R23 P3-3：IIFE 写 window.THREE，必须检查 ctx.window / ctx.self）
export function detectThreeRevision(three) {
  try {
    const ctx = {
      console, self: {}, window: {},
      AbortController, URL, URLSearchParams, TextDecoder, TextEncoder, Blob, performance,
      setTimeout, clearTimeout, setInterval, clearInterval, atob, btoa,
    };
    vm.createContext(ctx);
    vm.runInContext(three, ctx, { timeout: 3000 });
    const r = (ctx.THREE && ctx.THREE.REVISION)
      || (ctx.window && ctx.window.THREE && ctx.window.THREE.REVISION)
      || (ctx.self && ctx.self.THREE && ctx.self.THREE.REVISION);
    if (r !== undefined) return String(r);
  } catch (e) { /* fall through */ }
  const m = three.match(/REVISION[=:]\s*["']?(\d+)/) || three.match(/\be\s*=\s*["'](\d{3})["']/);
  return m ? m[1] : null;
}

function checkSourceText(name, code) {
  // 1) 语法校验（A1 起为 ESM 源码，用 esbuild 解析而非 vm.Script；不执行）
  if (/^\s*(import|export)\s/m.test(code)) transformSync(code, { loader: 'js', format: 'esm', target: 'es2020' });
  else new vm.Script(code, { filename: name });
  // 2) 禁令：eval / fetch / sourceMappingURL / 外部存储（localStorage 仅允许 zg_quality）
  if (/\bsourceMappingURL\b/.test(code)) throw new Error(`A2 guard: ${name} 含 sourceMappingURL`);
  if (/\beval\s*\(/.test(code)) throw new Error(`A2 guard: ${name} 含 eval(`);
  if (/\bfetch\s*\(/.test(code)) throw new Error(`A2 guard: ${name} 含 fetch(`);
  if (/new\s+XMLHttpRequest\b/.test(code)) throw new Error(`A2 guard: ${name} 含 XMLHttpRequest`);
  code.split('\n').forEach((ln, i) => {
    if (ln.includes('localStorage') && !ln.includes('zg_quality')) {
      throw new Error(`A2 guard: ${name}:${i + 1} localStorage 仅允许 zg_quality 键`);
    }
  });
}

// R10 P1-2：源码安全网覆盖 src/**/*.js 全部模块（不再只扫 game.js）
export function assertSourceTree(srcDir) {
  const out = [];
  const walk = (dir) => {
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, ent.name);
      if (ent.isDirectory()) walk(p);
      else if (ent.name.endsWith('.js')) out.push(p);
    }
  };
  walk(srcDir);
  for (const file of out.sort()) {
    const rel = path.relative(path.resolve(srcDir, '..'), file).replace(/\\/g, '/');
    const code = fs.readFileSync(file, 'utf8');
    if (!code.endsWith('\n')) throw new Error(`A2 guard: ${rel} 末尾缺少换行符（POSIX 行尾约定）`);
    checkSourceText(rel, code);
  }
  return out.length;
}

export function assertSources({ game, three, html, data }) {
  if (typeof game === 'string') checkSourceText('game.js', game);
  if (typeof three === 'string') {
    const rev = detectThreeRevision(three);
    if (rev !== THREE_REVISION) throw new Error(`A2 guard: three.js 主版本号 r${rev ?? '未知'} 不是 r${THREE_REVISION}（V4.5 序 2.5b 锁定）`);
  }
  if (typeof html === 'string') {
    for (const re of [/<script[^>]+\bsrc\s*=/i, /<link[^>]+\bhref\s*=\s*["']https?:/i, /@import\s+/i, /url\(\s*["']?https?:/i]) {
      if (re.test(html)) throw new Error(`A2 guard: HTML 含外部资源引用 ${re}`);
    }
  }
  if (typeof data === 'string') JSON.parse(data);
}

export function assertArtifact(out) {
  const buf = Buffer.from(out, 'utf8');
  const size = buf.length;
  // 1) 产物大小上限 20 MiB（12 MiB 预警）
  if (size > LIMIT_20MIB) throw new Error(`A2 guard: 产物 ${(size / 1048576).toFixed(2)} MiB 超 20 MiB 上限`);
  if (size > WARN_12MIB) console.warn(`A2 guard: 警告 产物 ${(size / 1048576).toFixed(2)} MiB 超 12 MiB 预警线`);
  // 2) gzip 往返一致
  const gz = zlib.gzipSync(buf);
  const round = zlib.gunzipSync(gz);
  if (!round.equals(buf)) throw new Error('A2 guard: gzip 往返不一致');
  // 3) 外部资源禁令（单文件离线）
  const html = out;
  for (const [name, re] of [
    ['script src', /<script[^>]+\bsrc\s*=/i],
    ['link href http', /<link[^>]+\bhref\s*=\s*["']https?:/i],
    ['@import', /@import\s+/i],
    ['url(http', /url\(\s*["']?https?:/i],
  ]) {
    if (re.test(html)) throw new Error(`A2 guard: 产物含外部资源引用（${name}）`);
  }
  // 4) 所有内联 JS 脚本语法校验（R9：不只校验最后一块）
  const blocks = [...html.matchAll(/<script(?![^>]*type="application\/json")[^>]*>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
  if (!blocks.length) throw new Error('A2 guard: 产物未找到内联脚本');
  blocks.forEach((src, i) => new vm.Script(src, { filename: `artifact:script-${i + 1}` }));
  return { sizeMiB: +(size / 1048576).toFixed(2), gzipMiB: +(gz.length / 1048576).toFixed(2), scripts: blocks.length };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const src = (f) => fs.readFileSync(path.join(root, f), 'utf8');
  const nFiles = assertSourceTree(path.join(root, 'src'));
  assertSources({ three: src('vendor/three.min.js'), html: src('src/index.html'), data: src('data/game-data.json') });
  console.log(`A2 guard: 源码自检 OK（${nFiles} 个模块，语法 / 禁令 / three r${THREE_REVISION}）`);
  const outFile = path.resolve(root, '..', '守护盐都.html');
  if (fs.existsSync(outFile)) {
    const r = assertArtifact(fs.readFileSync(outFile, 'utf8'));
    console.log(`A2 guard: 产物自检 OK（${r.sizeMiB} MiB，gzip ${r.gzipMiB} MiB，内联脚本 ${r.scripts} 段）`);
  } else {
    console.log('A2 guard: 未发现 ../守护盐都.html，跳过产物自检（先 npm run build）');
  }
}