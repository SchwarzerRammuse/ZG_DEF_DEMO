// Assemble the single-file offline game: 守护盐都.html
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { assertSources, assertArtifact } from './build-guard.mjs';
import { bundleGame } from './bundle-game.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const outFile = path.resolve(root, '..', '守护盐都.html');

// Three.js r128 官方示例后处理模块（MIT），按依赖顺序拼接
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

const html = fs.readFileSync(path.join(root, 'src/index.html'), 'utf8');
const css = fs.readFileSync(path.join(root, 'src/style.css'), 'utf8');
const game = await bundleGame(path.join(root, 'src/game.js'));
const three = fs.readFileSync(path.join(root, 'vendor/three.min.js'), 'utf8');
const postfx = POSTFX_FILES.map((f) => fs.readFileSync(path.join(root, f), 'utf8')).join('\n');
const data = fs.readFileSync(path.join(root, 'data/game-data.json'), 'utf8');

assertSources({ game, three, html, data });
for (const [name, src] of [['three', three], ['postfx', postfx], ['game', game], ['data', data]]) {
  if (src.includes('</script')) throw new Error(`${name} contains </script sequence`);
}

let out = html;
out = out.replace('/*__CSS__*/', () => css);
out = out.replace('/*__DATA__*/', () => data);
out = out.replace('/*__THREE__*/', () => three);
out = out.replace('/*__POSTFX__*/', () => postfx);
out = out.replace('/*__GAME__*/', () => game);
const guard = assertArtifact(out);
fs.writeFileSync(outFile, out);
console.log('built', outFile, (Buffer.byteLength(out) / 1048576).toFixed(2), 'MB', `(gzip ${guard.gzipMiB} MB, A2 guard OK)`);