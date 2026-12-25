// 生成静态站点包（用于 GitHub Pages / 任意静态托管）：
//   dist/index.html + dist/style.css(压缩) + dist/three.min.js + dist/data.js + dist/app.js(压缩)
// 与原单文件离线版（../守护盐都.html）共用同一份源码，互不影响。
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { build, transform } from 'esbuild';
import { assertSources } from './build-guard.mjs';
import { bundleGame } from './bundle-game.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const dist = path.join(root, 'dist');

// R22 P2-2：dist 新鲜度 stamp（src / vendor / 数据 / 构建脚本内容 hash；perf / smoke 启动时校验）
function computeDistStamp() {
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
  for (const rel of ['tools/build-dist.mjs', 'tools/bundle-game.mjs', 'tools/build-guard.mjs']) addFile(path.join(root, rel), rel);
  addTree(path.join(root, 'src'), 'src');
  addTree(path.join(root, 'vendor'), 'vendor');
  addFile(path.join(root, 'data/game-data.json'), 'data/game-data.json');
  return h.digest('hex').slice(0, 16);
}
export const distStamp = computeDistStamp();

export const POSTFX_FILES = [
  'vendor/postfx/CopyShader.js',
  'vendor/postfx/LuminosityHighPassShader.js',
  'vendor/postfx/FXAAShader.js',
  'vendor/postfx/Pass.js',
  'vendor/postfx/ShaderPass.js',
  'vendor/postfx/MaskPass.js',
  'vendor/postfx/EffectComposer.js',
  'vendor/postfx/RenderPass.js',
  'vendor/postfx/UnrealBloomPass.js',
];

fs.rmSync(dist, { recursive: true, force: true });
fs.mkdirSync(dist, { recursive: true });

const html = fs.readFileSync(path.join(root, 'src/index.html'), 'utf8');
const data = fs.readFileSync(path.join(root, 'data/game-data.json'), 'utf8');
const game = await bundleGame(path.join(root, 'src/game.js'));
const three = fs.readFileSync(path.join(root, 'vendor/three.min.js'), 'utf8');
assertSources({ game, three, html, data });
const postfx = POSTFX_FILES.map((f) => fs.readFileSync(path.join(root, f), 'utf8')).join('\n');
JSON.parse(data); // 校验数据是合法 JSON

// 1) HTML：把内联的 CSS/数据/Three/后处理/游戏脚本替换为外链静态资源
let outHtml = html;
outHtml = outHtml.replace(/<style>\s*\/\*__CSS__\*\/\s*<\/style>/, '<link rel="stylesheet" href="style.css">');
outHtml = outHtml.replace(/<script id="map-data" type="application\/json">\/\*__DATA__\*\/<\/script>/, '<script src="data.js"></script>');
outHtml = outHtml.replace(/<script>\/\*__THREE__\*\/<\/script>/, '<script src="three.min.js"></script>');
outHtml = outHtml.replace(/<script>\/\*__POSTFX__\*\/<\/script>/, '');
outHtml = outHtml.replace(/<script>\/\*__GAME__\*\/<\/script>/, '<script src="app.js"></script>');
for (const marker of ['/*__CSS__*/', '/*__DATA__*/', '/*__THREE__*/', '/*__POSTFX__*/', '/*__GAME__*/']) {
  if (outHtml.includes(marker)) throw new Error('index.html 中仍有未替换的占位符: ' + marker);
}
if (!outHtml.includes('src="app.js"')) throw new Error('index.html 脚本占位符结构与预期不符，请检查 build-dist.mjs');
outHtml = outHtml.replace('</head>', `<meta name="zg-dist-stamp" content="${distStamp}">\n</head>`);
if (!outHtml.includes('name="zg-dist-stamp"') || !outHtml.includes(`content="${distStamp}"`)) throw new Error('dist stamp 写入失败（index.html 缺少 </head>）');
fs.writeFileSync(path.join(dist, 'index.html'), outHtml);

// 2) 数据：包装成 data.js，避免 file:// 下的 fetch/CORS 问题
fs.writeFileSync(path.join(dist, 'data.js'), 'window.__MAP_DATA_TEXT__=' + data + ';\n');

// 3) Three.js：原样拷贝（已压缩）
fs.copyFileSync(path.join(root, 'vendor/three.min.js'), path.join(dist, 'three.min.js'));

// 4) CSS 压缩
await build({ entryPoints: [path.join(root, 'src/style.css')], minify: true, outfile: path.join(dist, 'style.css'), logLevel: 'warning' });

// 5) 后处理模块 + 游戏脚本合并压缩为 app.js
const appSrc = postfx + '\n' + game;
const min = await transform(appSrc, { minify: true, target: 'es2020', legalComments: 'none', charset: 'utf8', loader: 'js' });
fs.writeFileSync(path.join(dist, 'app.js'), min.code);

const sizes = fs.readdirSync(dist).map((f) => `${f}=${(fs.statSync(path.join(dist, f)).size / 1024).toFixed(0)}KB`);
console.log('dist built:', sizes.join(', '), `stamp=${distStamp}`);