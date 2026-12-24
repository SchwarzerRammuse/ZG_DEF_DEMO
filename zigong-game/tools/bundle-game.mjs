// V4.0 A1：把 ESM 入口 src/game.js（含 src/core/* 模块）打包为单段 IIFE 脚本，供单文件与 dist 使用。
import path from 'node:path';
import { build } from 'esbuild';

export async function bundleGame(entry) {
  const r = await build({
    entryPoints: [path.resolve(entry)],
    bundle: true,
    format: 'iife',
    target: 'es2020',
    write: false,
    logLevel: 'silent',
  });
  return r.outputFiles[0].text;
}