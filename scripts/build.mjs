#!/usr/bin/env node
/**
 * 零依赖构建脚本：把静态站点文件复制到 dist/，供 Netlify / Bolt Deploy 发布。
 * 不压缩、不转译，保证 MediaPipe 模型、WASM 与字体原样进入产物。
 * 递归复制使用 readdirSync + copyFileSync 手动实现，兼容各平台与较老 Node。
 */
import { copyFileSync, existsSync, mkdirSync, readdirSync, rmSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(ROOT, 'dist');
const ITEMS = ['index.html', 'css', 'js', 'vendor', 'request.txt'];

function copyRecursive(src, dest) {
  const stat = statSync(src);
  if (stat.isDirectory()) {
    mkdirSync(dest, { recursive: true });
    for (const entry of readdirSync(src)) {
      if (entry === '.DS_Store' || entry === 'Thumbs.db') continue;
      copyRecursive(path.join(src, entry), path.join(dest, entry));
    }
  } else if (stat.isFile()) {
    mkdirSync(path.dirname(dest), { recursive: true });
    copyFileSync(src, dest);
  }
}

rmSync(DIST, { recursive: true, force: true });
mkdirSync(DIST, { recursive: true });

let total = 0;
let files = 0;
for (const item of ITEMS) {
  const src = path.join(ROOT, item);
  if (!existsSync(src)) {
    console.error(`[build] 缺少必要文件或目录：${item}`);
    process.exit(1);
  }
  copyRecursive(src, path.join(DIST, item));
  if (statSync(src).isFile()) total += statSync(src).size;
  files += 1;
  console.log(`[build] 已复制 ${item}`);
}

for (const required of [
  'index.html',
  'css/style.css',
  'js/main.js',
  'js/game-core.js',
  'vendor/models/hand_landmarker.task',
  'vendor/mediapipe/vision_bundle.mjs',
  'vendor/mediapipe/wasm/vision_wasm_internal.wasm',
  'vendor/mediapipe/wasm/vision_wasm_internal.js',
  'vendor/fonts/MaShanZheng-Regular.ttf',
]) {
  if (!existsSync(path.join(DIST, required))) {
    console.error(`[build] 构建产物缺少：${required}`);
    process.exit(1);
  }
}

console.log(`[build] 完成：${files} 个顶层条目已写入 ${DIST}`);
