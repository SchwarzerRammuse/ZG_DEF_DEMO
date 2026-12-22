// Assemble the single-file offline game: 守护盐都.html
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const outFile = path.resolve(root, '..', '守护盐都.html');

const html = fs.readFileSync(path.join(root, 'src/index.html'), 'utf8');
const css = fs.readFileSync(path.join(root, 'src/style.css'), 'utf8');
const game = fs.readFileSync(path.join(root, 'src/game.js'), 'utf8');
const three = fs.readFileSync(path.join(root, 'vendor/three.min.js'), 'utf8');
const data = fs.readFileSync(path.join(root, 'data/game-data.json'), 'utf8');

for (const [name, src] of [['three', three], ['game', game], ['data', data]]) {
  if (src.includes('</script')) throw new Error(`${name} contains </script sequence`);
}

let out = html;
out = out.replace('/*__CSS__*/', () => css);
out = out.replace('/*__DATA__*/', () => data);
out = out.replace('/*__THREE__*/', () => three);
out = out.replace('/*__GAME__*/', () => game);
fs.writeFileSync(outFile, out);
console.log('built', outFile, (Buffer.byteLength(out) / 1048576).toFixed(2), 'MB');