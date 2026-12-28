/**
 * 墨荷·惊鸿 —— Canvas 水墨渲染器
 * 静态宣纸荷塘在启动时预生成并缓存；对局中只绘制动态元素。
 */
import { clamp, lerp, mulberry32 } from './game-core.js';

const TAU = Math.PI * 2;

const HUES = [
  { pale: '#f8e8dc', mid: '#e8aa9d', deep: '#bd5245', dark: '#8f352d', vein: '#9d473c' }, // 朱砂
  { pale: '#fcf3ec', mid: '#f0c9cb', deep: '#d38b97', dark: '#a45f6c', vein: '#b06a76' }, // 粉荷
  { pale: '#fffdf4', mid: '#eee7d4', deep: '#d7c8a5', dark: '#a89a78', vein: '#a59a7e' }, // 月白
];

const INK = {
  text: '#26332f',
  soft: '#50635a',
  cinnabar: '#b23a2a',
  gold: '#b9893f',
  wingFill: 'rgba(245, 242, 228, 0.62)',
  wingLine: 'rgba(38, 52, 48, 0.62)',
};

function hexToRgb(hex) {
  const value = hex.replace('#', '');
  const full = value.length === 3 ? value.split('').map((c) => c + c).join('') : value;
  const num = parseInt(full, 16);
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

function rgba(hex, alpha) {
  const [r, g, b] = hexToRgb(hex);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function easeOutCubic(t) {
  const p = clamp(t, 0, 1);
  return 1 - (1 - p) ** 3;
}

function easeInOut(t) {
  const p = clamp(t, 0, 1);
  return p * p * (3 - 2 * p);
}

function lerpAngle(a, b, t) {
  let diff = (b - a + Math.PI) % TAU;
  if (diff < 0) diff += TAU;
  diff -= Math.PI;
  return a + diff * t;
}

function blobPath(ctx, radius, seed = 0, lobes = 11, irregular = 0.12) {
  const pts = [];
  for (let i = 0; i < lobes; i += 1) {
    const angle = (i / lobes) * TAU;
    const wobble = Math.sin(seed * 12.9898 + i * 4.1414) * 0.55 + Math.sin(seed * 5.233 + i * 7.13) * 0.45;
    const r = radius * (1 + irregular * wobble);
    pts.push([Math.cos(angle) * r, Math.sin(angle) * r * 0.93]);
  }
  const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  const start = mid(pts[lobes - 1], pts[0]);
  ctx.beginPath();
  ctx.moveTo(start[0], start[1]);
  for (let i = 0; i < lobes; i += 1) {
    const p = pts[i];
    const m = mid(p, pts[(i + 1) % lobes]);
    ctx.quadraticCurveTo(p[0], p[1], m[0], m[1]);
  }
  ctx.closePath();
}

function petalPath(ctx, len, width) {
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.bezierCurveTo(len * 0.16, -width * 0.92, len * 0.55, -width, len * 0.86, -width * 0.42);
  ctx.quadraticCurveTo(len * 0.97, -width * 0.16, len, 0);
  ctx.quadraticCurveTo(len * 0.97, width * 0.16, len * 0.86, width * 0.42);
  ctx.bezierCurveTo(len * 0.55, width, len * 0.16, width * 0.92, 0, 0);
  ctx.closePath();
}

function createGrainCanvas() {
  const size = 144;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const image = ctx.createImageData(size, size);
  const rng = mulberry32(9127);
  for (let i = 0; i < image.data.length; i += 4) {
    const tone = 68 + rng() * 118;
    image.data[i] = tone;
    image.data[i + 1] = tone * 0.97;
    image.data[i + 2] = tone * 0.88;
    image.data[i + 3] = 8 + rng() * 30;
  }
  ctx.putImageData(image, 0, 0);
  return canvas;
}

/* ------------------------------------------------------------------ */
/*  共用：蜻蜓、荷花、花苞、墨蜂                                        */
/* ------------------------------------------------------------------ */

function drawDragonfly(ctx, x, y, angle, time, alpha = 1, scale = 1, combo = 0) {
  if (alpha <= 0.01) return;
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(x, y);

  if (combo >= 3) {
    ctx.save();
    ctx.rotate(time * 0.7);
    ctx.strokeStyle = rgba(INK.cinnabar, 0.3);
    ctx.lineWidth = 1.4;
    ctx.setLineDash([3, 9]);
    ctx.beginPath();
    ctx.arc(0, 0, 36 * scale, 0, TAU);
    ctx.stroke();
    ctx.setLineDash([]);
    for (let i = 0; i < 3; i += 1) {
      const a = (i / 3) * TAU;
      ctx.fillStyle = rgba('#d9a55a', 0.6);
      ctx.beginPath();
      ctx.arc(Math.cos(a) * 36 * scale, Math.sin(a) * 36 * scale, 2.3, 0, TAU);
      ctx.fill();
    }
    ctx.restore();
  }

  ctx.scale(scale, scale);

  // 落在水面上的淡墨影
  ctx.save();
  ctx.rotate(angle);
  ctx.fillStyle = 'rgba(28, 42, 36, 0.13)';
  ctx.beginPath();
  ctx.ellipse(-4, 9, 28, 10, 0, 0, TAU);
  ctx.fill();
  ctx.restore();

  ctx.rotate(angle);

  // 四片薄翅（先画后翅，再画前翅）
  const drawWings = (fore) => {
    for (const side of [-1, 1]) {
      const flutter = 0.11 * Math.sin(time * 31 + (fore ? 0 : 0.9) + side * 0.4);
      const wingAngle = (fore ? 0.98 : 1.9) + flutter;
      const len = fore ? 34 : 29;
      const width = fore ? 8.2 : 8.8;
      ctx.save();
      ctx.translate(2, side * 2.6);
      ctx.scale(1, side);
      ctx.rotate(wingAngle);
      const grad = ctx.createLinearGradient(0, 0, len, 0);
      grad.addColorStop(0, 'rgba(250, 247, 234, 0.78)');
      grad.addColorStop(0.55, 'rgba(235, 240, 228, 0.6)');
      grad.addColorStop(1, 'rgba(202, 218, 208, 0.42)');
      petalPath(ctx, len, width);
      ctx.fillStyle = grad;
      ctx.fill();
      ctx.strokeStyle = INK.wingLine;
      ctx.lineWidth = 1.05;
      ctx.stroke();
      // 翅脉
      ctx.strokeStyle = 'rgba(52, 72, 66, 0.32)';
      ctx.lineWidth = 0.75;
      ctx.beginPath();
      ctx.moveTo(2, 0);
      ctx.quadraticCurveTo(len * 0.45, -width * 0.35, len * 0.9, -width * 0.08);
      ctx.moveTo(2, 0);
      ctx.quadraticCurveTo(len * 0.48, width * 0.36, len * 0.9, width * 0.1);
      ctx.moveTo(len * 0.42, 0);
      ctx.lineTo(len * 0.62, -width * 0.55);
      ctx.stroke();
      // 翅尖一点朱砂
      ctx.fillStyle = rgba(INK.cinnabar, 0.3);
      ctx.beginPath();
      ctx.arc(len * 0.86, -width * 0.18, 1.5, 0, TAU);
      ctx.fill();
      ctx.restore();
    }
  };
  drawWings(false);
  drawWings(true);

  // 细长腹部（尾部在左，头在右）
  const abdomen = ctx.createLinearGradient(-30, 0, 0, 0);
  abdomen.addColorStop(0, '#163b38');
  abdomen.addColorStop(0.45, '#2b625b');
  abdomen.addColorStop(0.8, '#3a7d70');
  abdomen.addColorStop(1, '#1d4440');
  ctx.beginPath();
  ctx.moveTo(-4, -4.2);
  ctx.bezierCurveTo(-12, -4.6, -22, -3.2, -32, -0.9);
  ctx.quadraticCurveTo(-34.5, 0, -32, 0.9);
  ctx.bezierCurveTo(-22, 3.2, -12, 4.6, -4, 4.2);
  ctx.closePath();
  ctx.fillStyle = abdomen;
  ctx.fill();
  ctx.strokeStyle = 'rgba(14, 32, 31, 0.72)';
  ctx.lineWidth = 1.1;
  ctx.stroke();

  // 腹节与朱砂环纹
  for (let i = 0; i < 6; i += 1) {
    const sx = -20 + i * 3.1;
    const half = 2.3 + i * 0.28;
    ctx.beginPath();
    ctx.moveTo(sx, -half);
    ctx.quadraticCurveTo(sx + 1, 0, sx, half);
    ctx.strokeStyle = i === 1 || i === 2 ? rgba('#c25a42', 0.85) : 'rgba(8, 28, 27, 0.6)';
    ctx.lineWidth = i === 1 || i === 2 ? 1.8 : 1.1;
    ctx.stroke();
  }

  // 胸部
  const thorax = ctx.createRadialGradient(2, -2, 0.5, 1, 0, 7.5);
  thorax.addColorStop(0, '#5a9a89');
  thorax.addColorStop(0.55, '#2f6b61');
  thorax.addColorStop(1, '#183c38');
  ctx.beginPath();
  ctx.ellipse(1, 0, 7, 5.4, 0, 0, TAU);
  ctx.fillStyle = thorax;
  ctx.fill();
  ctx.strokeStyle = 'rgba(14, 32, 31, 0.7)';
  ctx.lineWidth = 1;
  ctx.stroke();

  // 头部与复眼
  ctx.beginPath();
  ctx.ellipse(9.6, 0, 5, 4.8, 0, 0, TAU);
  ctx.fillStyle = '#1c3a37';
  ctx.fill();
  for (const side of [-1, 1]) {
    const eye = ctx.createRadialGradient(10.4, side * 2.9 - 0.8, 0.3, 10.4, side * 2.9, 3.1);
    eye.addColorStop(0, '#8ec3b2');
    eye.addColorStop(0.5, '#3d7f72');
    eye.addColorStop(1, '#163a36');
    ctx.beginPath();
    ctx.arc(10.3, side * 2.9, 2.9, 0, TAU);
    ctx.fillStyle = eye;
    ctx.fill();
    ctx.fillStyle = 'rgba(255, 253, 240, 0.85)';
    ctx.beginPath();
    ctx.arc(11.2, side * 2.9 - 0.8, 0.75, 0, TAU);
    ctx.fill();
  }
  ctx.restore();
}

function drawLotusBloom(ctx, x, y, R, hueIndex, rotation, alpha, open, glow = 0) {
  if (alpha <= 0.01) return;
  const hue = HUES[hueIndex] || HUES[0];
  const layers = [
    { count: 8, len: R, width: R * 0.35, phase: 0, tip: hue.deep, base: hue.pale, openPow: 0.9 },
    { count: 7, len: R * 0.8, width: R * 0.33, phase: 0.38, tip: hue.mid, base: hue.pale, openPow: 1.1 },
    { count: 5, len: R * 0.58, width: R * 0.3, phase: 0.15, tip: hue.pale, base: '#fffaf0', openPow: 1.3 },
  ];
  ctx.save();
  ctx.translate(x, y);
  ctx.globalAlpha = alpha;

  if (glow > 0.01) {
    const halo = ctx.createRadialGradient(0, 0, R * 0.2, 0, 0, R * 1.85);
    halo.addColorStop(0, rgba('#f2cf9d', 0.35 * glow));
    halo.addColorStop(0.55, rgba('#e9b6a2', 0.16 * glow));
    halo.addColorStop(1, 'rgba(255, 248, 235, 0)');
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(0, 0, R * 1.85, 0, TAU);
    ctx.fill();
  }

  ctx.rotate(rotation);
  for (const layer of layers) {
    const scaleOpen = Math.max(0.12, open ** layer.openPow);
    for (let i = 0; i < layer.count; i += 1) {
      const angle = layer.phase + (i / layer.count) * TAU + Math.sin(i * 3.7 + layer.count) * 0.035;
      ctx.save();
      ctx.rotate(angle);
      ctx.scale(scaleOpen, scaleOpen);
      petalPath(ctx, layer.len, layer.width);
      const grad = ctx.createLinearGradient(0, 0, layer.len, 0);
      grad.addColorStop(0, rgba(layer.base, 0.97));
      grad.addColorStop(0.45, rgba(hue.mid, 0.9));
      grad.addColorStop(0.86, rgba(layer.tip, 0.92));
      grad.addColorStop(1, rgba(hue.dark, 0.95));
      ctx.fillStyle = grad;
      ctx.fill();
      ctx.strokeStyle = rgba('#4a302b', 0.34);
      ctx.lineWidth = 1.15;
      ctx.stroke();
      // 花瓣中脉
      ctx.beginPath();
      ctx.moveTo(layer.len * 0.12, 0);
      ctx.quadraticCurveTo(layer.len * 0.5, layer.width * 0.08, layer.len * 0.9, 0);
      ctx.strokeStyle = rgba(hue.vein, 0.28);
      ctx.lineWidth = 0.9;
      ctx.stroke();
      // 花瓣根部晕染
      const root = ctx.createRadialGradient(0, 0, 0, 0, 0, layer.len * 0.42);
      root.addColorStop(0, 'rgba(255, 248, 224, 0.48)');
      root.addColorStop(1, 'rgba(255, 248, 224, 0)');
      ctx.fillStyle = root;
      ctx.fill();
      ctx.restore();
    }
  }

  if (open > 0.5) {
    const sa = clamp((open - 0.5) / 0.4, 0, 1);
    ctx.globalAlpha = alpha * sa;
    const centerR = R * 0.2;
    const centerGrad = ctx.createRadialGradient(0, 0, 0, 0, 0, centerR * 1.2);
    centerGrad.addColorStop(0, '#f0d37e');
    centerGrad.addColorStop(0.55, '#d9ad52');
    centerGrad.addColorStop(1, 'rgba(168, 119, 48, 0.55)');
    ctx.beginPath();
    ctx.arc(0, 0, centerR, 0, TAU);
    ctx.fillStyle = centerGrad;
    ctx.fill();
    for (let i = 0; i < 14; i += 1) {
      const a = (i / 14) * TAU + 0.2;
      const rr = centerR * (1.35 + (i % 2) * 0.28);
      ctx.fillStyle = i % 2 ? 'rgba(170, 115, 42, 0.85)' : 'rgba(244, 208, 116, 0.95)';
      ctx.beginPath();
      ctx.arc(Math.cos(a) * rr, Math.sin(a) * rr, Math.max(1.3, R * 0.028), 0, TAU);
      ctx.fill();
    }
  }
  ctx.restore();
}

function drawPad(ctx, x, y, R, seed, alpha = 1) {
  ctx.save();
  ctx.translate(x, y);
  ctx.globalAlpha = alpha;
  ctx.fillStyle = 'rgba(24, 44, 36, 0.16)';
  ctx.beginPath();
  ctx.ellipse(R * 0.08, R * 0.12, R * 0.98, R * 0.88, 0, 0, TAU);
  ctx.fill();
  ctx.rotate(seed * 1.7);
  const grad = ctx.createRadialGradient(-R * 0.25, -R * 0.28, R * 0.05, 0, 0, R * 1.05);
  grad.addColorStop(0, 'rgba(128, 156, 126, 0.68)');
  grad.addColorStop(0.55, 'rgba(74, 108, 86, 0.72)');
  grad.addColorStop(1, 'rgba(34, 63, 50, 0.82)');
  blobPath(ctx, R, seed, 11, 0.09);
  ctx.fillStyle = grad;
  ctx.fill();
  ctx.strokeStyle = 'rgba(22, 43, 35, 0.55)';
  ctx.lineWidth = Math.max(1.1, R * 0.028);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(225, 234, 213, 0.24)';
  ctx.lineWidth = Math.max(0.8, R * 0.018);
  for (let i = 0; i < 9; i += 1) {
    const a = (i / 9) * TAU + seed;
    ctx.beginPath();
    ctx.moveTo(Math.cos(a) * R * 0.1, Math.sin(a) * R * 0.09);
    ctx.quadraticCurveTo(
      Math.cos(a + 0.22) * R * 0.48,
      Math.sin(a + 0.22) * R * 0.44,
      Math.cos(a) * R * 0.82,
      Math.sin(a) * R * 0.76,
    );
    ctx.stroke();
  }
  ctx.fillStyle = 'rgba(24, 42, 35, 0.5)';
  ctx.beginPath();
  ctx.arc(0, 0, Math.max(1.6, R * 0.055), 0, TAU);
  ctx.fill();
  ctx.restore();
}

function drawBud(ctx, bud, hoverRadius, time, pointerActive) {
  const hue = HUES[bud.hue] || HUES[0];
  const sway = Math.sin(bud.sway) * 0.055;
  const radius = bud.radius;

  // 荷叶托底
  drawPad(ctx, bud.x + radius * 0.12, bud.y + radius * 0.3, radius * 1.85, bud.seed + 0.3, 0.92);

  // 蓄势光晕
  if (bud.progress > 0.01 || bud.hover) {
    ctx.save();
    const pulse = 0.5 + 0.5 * Math.sin(time * 5 + bud.seed * 4);
    const halo = ctx.createRadialGradient(bud.x, bud.y - radius * 0.3, 2, bud.x, bud.y - radius * 0.3, hoverRadius * 1.15);
    halo.addColorStop(0, rgba('#f6d49a', 0.34 + 0.2 * bud.progress));
    halo.addColorStop(0.55, rgba('#ecb59f', 0.12 + 0.1 * bud.progress));
    halo.addColorStop(1, 'rgba(255, 248, 235, 0)');
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(bud.x, bud.y - radius * 0.3, hoverRadius * 1.15, 0, TAU);
    ctx.fill();
    // 悬停提示环（未蓄势时淡淡出现）
    if (bud.hover) {
      ctx.strokeStyle = rgba(INK.cinnabar, 0.2 + 0.12 * pulse);
      ctx.lineWidth = 1.3;
      ctx.setLineDash([2, 8]);
      ctx.beginPath();
      ctx.arc(bud.x, bud.y, hoverRadius * 0.72, 0, TAU);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    ctx.restore();
  }

  // 花苞本体（自下而上合拢的水滴形）
  ctx.save();
  ctx.translate(bud.x, bud.y + radius * 0.35);
  ctx.rotate(sway);
  const breathe = 1 + 0.025 * Math.sin(time * 2.2 + bud.seed * 9) + 0.06 * bud.progress;

  // 后层花瓣
  for (const side of [-1, 1]) {
    ctx.save();
    ctx.scale(1, side);
    ctx.rotate(0.2 + 0.05 * Math.sin(time * 2 + bud.seed * 5));
    const len = radius * 1.9 * breathe;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.bezierCurveTo(len * 0.2, -radius * 0.62, len * 0.62, -radius * 0.62, len * 0.92, -radius * 0.18);
    ctx.quadraticCurveTo(len * 0.74, -radius * 0.05, len * 0.62, 0);
    ctx.closePath();
    const g = ctx.createLinearGradient(0, 0, len, 0);
    g.addColorStop(0, rgba(hue.pale, 0.98));
    g.addColorStop(0.66, rgba(hue.mid, 0.95));
    g.addColorStop(1, rgba(hue.deep, 0.96));
    ctx.fillStyle = g;
    ctx.fill();
    ctx.strokeStyle = rgba('#4b322c', 0.38);
    ctx.lineWidth = 1.1;
    ctx.stroke();
    ctx.restore();
  }

  // 中央花瓣
  const len = radius * 2.05 * breathe;
  ctx.beginPath();
  ctx.moveTo(-radius * 0.16, 0);
  ctx.bezierCurveTo(-radius * 0.72, -radius * 0.42, -radius * 0.46, -radius * 1.22, 0, -len);
  ctx.bezierCurveTo(radius * 0.46, -radius * 1.22, radius * 0.72, -radius * 0.42, radius * 0.16, 0);
  ctx.closePath();
  const cg = ctx.createLinearGradient(0, 0, 0, -len);
  cg.addColorStop(0, rgba('#fff9ec', 0.98));
  cg.addColorStop(0.48, rgba(hue.pale, 0.98));
  cg.addColorStop(0.82, rgba(hue.mid, 0.97));
  cg.addColorStop(1, rgba(hue.deep, 0.98));
  ctx.fillStyle = cg;
  ctx.fill();
  ctx.strokeStyle = rgba('#4b322c', 0.42);
  ctx.lineWidth = 1.2;
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(0, -radius * 0.2);
  ctx.quadraticCurveTo(-radius * 0.1, -radius * 0.95, 0, -len * 0.9);
  ctx.strokeStyle = rgba(hue.vein, 0.4);
  ctx.lineWidth = 0.9;
  ctx.stroke();

  // 花萼
  for (const side of [-1, 1]) {
    ctx.save();
    ctx.scale(1, side);
    ctx.rotate(0.12);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.quadraticCurveTo(radius * 0.62, -radius * 0.12, radius * 1.12, -radius * 0.42);
    ctx.quadraticCurveTo(radius * 0.56, -radius * 0.02, 0, radius * 0.22);
    ctx.closePath();
    ctx.fillStyle = 'rgba(66, 98, 78, 0.9)';
    ctx.fill();
    ctx.restore();
  }
  ctx.restore();

  // 蓄势进度环
  if (bud.progress > 0.005) {
    const ringR = radius * 1.78 + 8;
    const start = -Math.PI / 2;
    ctx.save();
    ctx.lineCap = 'round';
    ctx.strokeStyle = 'rgba(42, 58, 50, 0.13)';
    ctx.lineWidth = 4.2;
    ctx.beginPath();
    ctx.arc(bud.x, bud.y, ringR, 0, TAU);
    ctx.stroke();
    const grad = ctx.createLinearGradient(bud.x - ringR, bud.y - ringR, bud.x + ringR, bud.y + ringR);
    grad.addColorStop(0, '#c8553e');
    grad.addColorStop(1, '#d2a04d');
    ctx.strokeStyle = grad;
    ctx.lineWidth = 4.6;
    ctx.beginPath();
    ctx.arc(bud.x, bud.y, ringR, start, start + TAU * clamp(bud.progress, 0, 1));
    ctx.stroke();
    const tipA = start + TAU * bud.progress;
    ctx.fillStyle = '#fff4dd';
    ctx.beginPath();
    ctx.arc(bud.x + Math.cos(tipA) * ringR, bud.y + Math.sin(tipA) * ringR, 3.2, 0, TAU);
    ctx.fill();
    ctx.restore();
  }
}

function drawWasp(ctx, wasp, time) {
  if (wasp.emerge > 0) {
    const total = 1.1;
    const t = 1 - clamp(wasp.emerge / total, 0, 1);
    const r = 8 + easeOutCubic(t) * 18;
    ctx.save();
    const g = ctx.createRadialGradient(wasp.x, wasp.y, 2, wasp.x, wasp.y, r * 1.6);
    g.addColorStop(0, `rgba(22, 30, 28, ${0.68 * t + 0.15})`);
    g.addColorStop(0.55, `rgba(31, 42, 39, ${0.34 * t + 0.08})`);
    g.addColorStop(1, 'rgba(31, 42, 39, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(wasp.x, wasp.y, r * 1.6, 0, TAU);
    ctx.fill();
    ctx.strokeStyle = rgba(INK.cinnabar, 0.32 + 0.4 * t);
    ctx.lineWidth = 1.5;
    ctx.setLineDash([4, 5]);
    ctx.lineDashOffset = -time * 18;
    ctx.beginPath();
    ctx.arc(wasp.x, wasp.y, 25 + Math.sin(time * 12) * 2, 0, TAU);
    ctx.stroke();
    ctx.setLineDash([]);
    // 预警小字
    ctx.font = "16px 'Ma Shan Zheng', 'STKaiti', 'KaiTi', serif";
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = rgba('#5b2820', 0.5 + 0.4 * t);
    ctx.fillText('墨蜂将至', wasp.x, wasp.y - 34);
    ctx.restore();
    return;
  }

  const angle = Math.atan2(wasp.vy, wasp.vx);
  const stunned = wasp.stun > 0;
  const flicker = stunned ? 0.62 + 0.25 * Math.sin(time * 28) : 1;
  ctx.save();
  ctx.translate(wasp.x, wasp.y);
  ctx.rotate(angle + (stunned ? Math.sin(time * 30) * 0.18 : Math.sin(time * 4 + wasp.seed * 8) * 0.06));
  ctx.globalAlpha = flicker;

  // 淡墨拖尾
  ctx.fillStyle = 'rgba(28, 38, 35, 0.1)';
  for (let i = 1; i <= 3; i += 1) {
    ctx.beginPath();
    ctx.arc(-16 - i * 8, Math.sin(time * 7 + i) * 3, 7 - i * 1.6, 0, TAU);
    ctx.fill();
  }

  // 双翅
  for (const side of [-1, 1]) {
    const flap = 0.72 + 0.28 * Math.sin(time * 46 + wasp.seed * 3 + side);
    ctx.save();
    ctx.translate(-1, side * 2);
    ctx.scale(1, side);
    ctx.rotate(2.32 + 0.2 * Math.sin(time * 38 + side));
    ctx.scale(1, 0.7 + 0.3 * flap);
    petalPath(ctx, 21, 6.2);
    ctx.fillStyle = 'rgba(214, 220, 208, 0.48)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(34, 44, 40, 0.5)';
    ctx.lineWidth = 0.9;
    ctx.stroke();
    ctx.restore();
  }

  // 腹部
  const bodyGrad = ctx.createLinearGradient(-20, 0, 4, 0);
  bodyGrad.addColorStop(0, '#161c1b');
  bodyGrad.addColorStop(0.5, '#2a302d');
  bodyGrad.addColorStop(1, '#111716');
  ctx.beginPath();
  ctx.ellipse(-8, 0, 12.5, 8.2, 0, 0, TAU);
  ctx.fillStyle = bodyGrad;
  ctx.fill();
  // 金色环纹
  ctx.strokeStyle = 'rgba(196, 152, 76, 0.75)';
  ctx.lineWidth = 1.7;
  for (const sx of [-4, -10, -15.5]) {
    ctx.beginPath();
    ctx.moveTo(sx, -6.7);
    ctx.quadraticCurveTo(sx - 1.5, 0, sx, 6.7);
    ctx.stroke();
  }
  // 尾针
  ctx.beginPath();
  ctx.moveTo(-19, -2);
  ctx.lineTo(-28, 0);
  ctx.lineTo(-19, 2);
  ctx.closePath();
  ctx.fillStyle = '#1b2220';
  ctx.fill();

  // 胸节与头
  ctx.beginPath();
  ctx.arc(3, 0, 6.4, 0, TAU);
  ctx.fillStyle = '#202725';
  ctx.fill();
  ctx.beginPath();
  ctx.arc(12, 0, 5.2, 0, TAU);
  ctx.fillStyle = '#161d1c';
  ctx.fill();
  // 赤目
  for (const side of [-1, 1]) {
    ctx.beginPath();
    ctx.ellipse(13.8, side * 2.8, 2.2, 2.7, 0, 0, TAU);
    ctx.fillStyle = '#c64a36';
    ctx.fill();
    ctx.fillStyle = 'rgba(255, 236, 205, 0.85)';
    ctx.beginPath();
    ctx.arc(14.4, side * 2.8 - 0.7, 0.65, 0, TAU);
    ctx.fill();
  }
  // 触角与足
  ctx.strokeStyle = 'rgba(18, 24, 23, 0.8)';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(16, -2.4);
  ctx.quadraticCurveTo(23, -7, 26, -4);
  ctx.moveTo(16, 2.4);
  ctx.quadraticCurveTo(23, 7, 26, 4);
  ctx.stroke();
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(2, -5);
  ctx.lineTo(-2, -11);
  ctx.moveTo(4, 5);
  ctx.lineTo(0, 11);
  ctx.stroke();
  ctx.restore();

  if (stunned) {
    ctx.save();
    ctx.translate(wasp.x, wasp.y - 30);
    ctx.rotate(Math.sin(time * 6) * 0.2);
    ctx.fillStyle = rgba('#c29143', 0.85);
    ctx.font = "18px 'Ma Shan Zheng', serif";
    ctx.textAlign = 'center';
    ctx.fillText('晕', 0, 0);
    ctx.restore();
  }
}

/* ------------------------------------------------------------------ */
/*  静态背景渲染器（开始页封面 & 游戏页共用）                             */
/* ------------------------------------------------------------------ */

export class InkScene {
  constructor(canvas, { mode = 'game' } = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.mode = mode;
    this.width = 0;
    this.height = 0;
    this.dpr = 1;
    this.staticCanvas = document.createElement('canvas');
    this.staticCtx = this.staticCanvas.getContext('2d');
    this.grainCanvas = createGrainCanvas();
    this.hero = { x: 0, y: 0, R: 60 };
  }

  resize(width, height, dpr = 1) {
    const w = Math.max(1, Math.floor(width));
    const h = Math.max(1, Math.floor(height));
    const ratio = clamp(dpr || 1, 1, 2);
    this.width = w;
    this.height = h;
    this.dpr = ratio;
    for (const target of [this.canvas, this.staticCanvas]) {
      target.width = Math.round(w * ratio);
      target.height = Math.round(h * ratio);
    }
    this._buildStatic();
  }

  _buildStatic() {
    const ctx = this.staticCtx;
    const w = this.width;
    const h = this.height;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.staticCanvas.width, this.staticCanvas.height);
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    const cover = this.mode === 'cover';
    this._paintPaper(ctx, w, h);
    this._paintMountains(ctx, w, h, cover);
    this._paintWater(ctx, w, h, cover);
    this._paintLeaves(ctx, w, h, cover);
    this._paintReeds(ctx, w, h, cover);
    if (cover) this._paintHero(ctx, w, h);
    else this._paintPoem(ctx, w, h);
    this._paintGrain(ctx, w, h);
    this._paintVignette(ctx, w, h, cover);
  }

  _paintPaper(ctx, w, h) {
    const rng = mulberry32(1337);
    const grad = ctx.createLinearGradient(0, 0, w * 0.25, h);
    grad.addColorStop(0, '#f4eddf');
    grad.addColorStop(0.45, '#efe6d4');
    grad.addColorStop(1, '#e6dcc7');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    // 纸面暖光与淡墨渍
    const light = ctx.createRadialGradient(w * 0.28, h * 0.2, 0, w * 0.28, h * 0.2, Math.max(w, h) * 0.85);
    light.addColorStop(0, 'rgba(255, 250, 236, 0.58)');
    light.addColorStop(0.55, 'rgba(255, 248, 232, 0.12)');
    light.addColorStop(1, 'rgba(190, 168, 130, 0.1)');
    ctx.fillStyle = light;
    ctx.fillRect(0, 0, w, h);

    for (let i = 0; i < 16; i += 1) {
      const x = rng() * w;
      const y = rng() * h;
      const r = Math.min(w, h) * (0.08 + rng() * 0.2);
      const stain = ctx.createRadialGradient(x, y, 0, x, y, r);
      const tone = rng() > 0.45 ? '176, 150, 106' : '120, 132, 112';
      stain.addColorStop(0, `rgba(${tone}, ${0.035 + rng() * 0.045})`);
      stain.addColorStop(1, `rgba(${tone}, 0)`);
      ctx.fillStyle = stain;
      ctx.fillRect(x - r, y - r, r * 2, r * 2);
    }

    // 纸纤维
    ctx.save();
    ctx.lineWidth = 0.7;
    for (let i = 0; i < 120; i += 1) {
      const x = rng() * w;
      const y = rng() * h;
      const len = 6 + rng() * 26;
      const a = rng() * Math.PI;
      ctx.strokeStyle = rng() > 0.5 ? 'rgba(104, 88, 61, 0.055)' : 'rgba(255, 251, 240, 0.22)';
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.quadraticCurveTo(x + Math.cos(a) * len * 0.5 + 3, y + Math.sin(a) * len * 0.5 - 2, x + Math.cos(a) * len, y + Math.sin(a) * len);
      ctx.stroke();
    }
    ctx.restore();
  }

  _paintMountains(ctx, w, h, cover) {
    const ridges = cover
      ? [
          { base: h * 0.42, amp: h * 0.2, seed: 41, color: '#5c6b64', alpha: 0.2, freq: 1.2 },
          { base: h * 0.5, amp: h * 0.14, seed: 42, color: '#3f514a', alpha: 0.22, freq: 1.9 },
          { base: h * 0.6, amp: h * 0.08, seed: 43, color: '#2c4139', alpha: 0.16, freq: 2.7 },
        ]
      : [
          { base: h * 0.24, amp: h * 0.13, seed: 51, color: '#5b6d65', alpha: 0.16, freq: 1.3 },
          { base: h * 0.32, amp: h * 0.09, seed: 52, color: '#3c5149', alpha: 0.14, freq: 2.1 },
          { base: h * 0.4, amp: h * 0.055, seed: 53, color: '#2e443b', alpha: 0.1, freq: 3.1 },
        ];
    for (const ridge of ridges) {
      const rng = mulberry32(ridge.seed);
      const p1 = rng() * TAU;
      const p2 = rng() * TAU;
      const p3 = rng() * TAU;
      const peak = 0.62 + rng() * 0.3;
      const points = [];
      const steps = Math.ceil(w / 7);
      for (let i = 0; i <= steps; i += 1) {
        const nx = i / steps;
        const wave =
          0.5 * Math.sin(nx * Math.PI * ridge.freq * 2 + p1) +
          0.28 * Math.sin(nx * Math.PI * ridge.freq * 4.3 + p2) +
          0.14 * Math.sin(nx * Math.PI * ridge.freq * 8.7 + p3) +
          0.08 * Math.sin(nx * Math.PI * ridge.freq * 17.1 + p1 * 2);
        const envelope = Math.sin(Math.pow(nx, peak) * Math.PI) ** 0.75;
        const y = ridge.base - ridge.amp * (0.55 + wave * 0.55) * envelope;
        points.push([nx * w, y]);
      }
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(0, ridge.base + ridge.amp);
      for (const [x, y] of points) ctx.lineTo(x, y);
      ctx.lineTo(w, ridge.base + ridge.amp);
      ctx.closePath();
      const grad = ctx.createLinearGradient(0, ridge.base - ridge.amp, 0, ridge.base + ridge.amp);
      grad.addColorStop(0, rgba(ridge.color, ridge.alpha));
      grad.addColorStop(0.55, rgba(ridge.color, ridge.alpha * 0.5));
      grad.addColorStop(1, rgba(ridge.color, 0));
      ctx.fillStyle = grad;
      ctx.fill();
      // 山脊墨线
      ctx.beginPath();
      points.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
      ctx.strokeStyle = rgba(ridge.color, ridge.alpha * 0.55);
      ctx.lineWidth = 1.1;
      ctx.stroke();
      ctx.restore();
    }

    // 山间云雾
    ctx.save();
    for (let i = 0; i < 5; i += 1) {
      const y = h * (cover ? 0.34 + i * 0.055 : 0.2 + i * 0.04);
      const x = w * (0.15 + i * 0.19);
      const rx = w * (0.28 + (i % 2) * 0.12);
      const ry = h * 0.035;
      const mist = ctx.createRadialGradient(x, y, 0, x, y, rx);
      mist.addColorStop(0, 'rgba(247, 240, 226, 0.52)');
      mist.addColorStop(0.5, 'rgba(247, 240, 226, 0.22)');
      mist.addColorStop(1, 'rgba(247, 240, 226, 0)');
      ctx.fillStyle = mist;
      ctx.save();
      ctx.translate(x, y);
      ctx.scale(1, ry / rx);
      ctx.beginPath();
      ctx.arc(0, 0, rx, 0, TAU);
      ctx.fill();
      ctx.restore();
    }
    ctx.restore();
  }

  _paintWater(ctx, w, h, cover) {
    const top = h * (cover ? 0.48 : 0.38);
    const wash = ctx.createLinearGradient(0, top, 0, h);
    wash.addColorStop(0, 'rgba(150, 168, 152, 0)');
    wash.addColorStop(0.38, 'rgba(132, 153, 139, 0.2)');
    wash.addColorStop(0.78, 'rgba(112, 137, 124, 0.26)');
    wash.addColorStop(1, 'rgba(104, 126, 116, 0.32)');
    ctx.fillStyle = wash;
    ctx.fillRect(0, top, w, h - top);

    const rng = mulberry32(2024);
    const count = cover ? 46 : 60;
    for (let i = 0; i < count; i += 1) {
      const y = top + rng() * (h - top);
      const depth = (y - top) / (h - top);
      const x = rng() * w;
      const len = (40 + rng() * 220) * (0.5 + depth * 0.9);
      const bend = (rng() - 0.5) * 14;
      const lightStroke = rng() > 0.62;
      ctx.strokeStyle = lightStroke
        ? `rgba(250, 247, 236, ${0.16 + rng() * 0.18})`
        : `rgba(52, 80, 69, ${0.06 + rng() * 0.09})`;
      ctx.lineWidth = 0.8 + rng() * 1.6;
      ctx.beginPath();
      ctx.moveTo(x - len / 2, y);
      ctx.quadraticCurveTo(x, y + bend, x + len / 2, y + (rng() - 0.5) * 5);
      ctx.stroke();
    }
  }

  _paintLeaves(ctx, w, h, cover) {
    const S = Math.min(w, h);
    const list = cover
      ? [
          { x: w * 0.84, y: h * 0.95, r: S * 0.33, seed: 21, a: 0.94 },
          { x: w * 0.61, y: h * 1.035, r: S * 0.25, seed: 22, a: 0.9 },
          { x: w * 0.985, y: h * 0.75, r: S * 0.2, seed: 23, a: 0.82 },
          { x: w * 0.43, y: h * 0.99, r: S * 0.15, seed: 24, a: 0.56 },
          { x: w * 0.035, y: h * 0.95, r: S * 0.14, seed: 25, a: 0.5 },
          { x: w * 0.7, y: h * 0.29, r: S * 0.095, seed: 26, a: 0.32 },
        ]
      : [
          { x: w * 0.055, y: h * 0.93, r: S * 0.21, seed: 11, a: 0.88 },
          { x: w * 0.19, y: h * 1.0, r: S * 0.17, seed: 12, a: 0.84 },
          { x: w * 0.47, y: h * 1.03, r: S * 0.16, seed: 13, a: 0.8 },
          { x: w * 0.89, y: h * 0.88, r: S * 0.22, seed: 14, a: 0.88 },
          { x: w * 0.985, y: h * 0.69, r: S * 0.15, seed: 15, a: 0.8 },
          { x: w * 0.92, y: h * 0.995, r: S * 0.16, seed: 16, a: 0.85 },
          { x: w * 0.03, y: h * 0.59, r: S * 0.105, seed: 17, a: 0.5 },
          { x: w * 0.8, y: h * 0.13, r: S * 0.08, seed: 18, a: 0.38 },
          { x: w * 0.57, y: h * 0.075, r: S * 0.055, seed: 19, a: 0.3 },
          { x: w * 0.3, y: h * 0.085, r: S * 0.05, seed: 20, a: 0.26 },
        ];
    for (const leaf of list) this._drawBigLeaf(ctx, leaf.x, leaf.y, leaf.r, leaf.seed, leaf.a);

    // 零散墨点与浮萍
    const rng = mulberry32(cover ? 8801 : 8802);
    for (let i = 0; i < 46; i += 1) {
      const x = rng() * w;
      const y = h * 0.55 + rng() * h * 0.45;
      const r = 1 + rng() * 3.2;
      ctx.fillStyle = `rgba(44, 66, 55, ${0.06 + rng() * 0.14})`;
      ctx.beginPath();
      ctx.ellipse(x, y, r * 1.3, r, 0, 0, TAU);
      ctx.fill();
    }
  }

  _drawBigLeaf(ctx, x, y, R, seed, alpha) {
    ctx.save();
    ctx.globalAlpha = alpha;
    // 水面倒影
    ctx.fillStyle = 'rgba(28, 44, 37, 0.11)';
    ctx.beginPath();
    ctx.ellipse(x + R * 0.06, y + R * 0.16, R * 1.05, R * 0.82, 0.1, 0, TAU);
    ctx.fill();

    ctx.translate(x, y);
    ctx.rotate(seed * 0.73 + 0.2);
    const grad = ctx.createRadialGradient(-R * 0.28, -R * 0.32, R * 0.06, 0, 0, R * 1.08);
    grad.addColorStop(0, 'rgba(138, 164, 134, 0.8)');
    grad.addColorStop(0.45, 'rgba(82, 116, 94, 0.84)');
    grad.addColorStop(0.82, 'rgba(44, 78, 62, 0.9)');
    grad.addColorStop(1, 'rgba(27, 52, 42, 0.93)');
    blobPath(ctx, R, seed, 13, 0.12);
    ctx.fillStyle = grad;
    ctx.fill();

    // 受光面的淡墨
    ctx.save();
    ctx.globalAlpha = alpha * 0.34;
    ctx.translate(-R * 0.1, -R * 0.13);
    blobPath(ctx, R * 0.68, seed + 2.2, 9, 0.15);
    const sheen = ctx.createRadialGradient(-R * 0.18, -R * 0.2, 1, 0, 0, R * 0.7);
    sheen.addColorStop(0, 'rgba(226, 234, 210, 0.8)');
    sheen.addColorStop(1, 'rgba(226, 234, 210, 0)');
    ctx.fillStyle = sheen;
    ctx.fill();
    ctx.restore();

    // 叶脉
    for (let i = 0; i < 13; i += 1) {
      const a = (i / 13) * TAU + seed * 2.1;
      const endR = R * (0.78 + 0.1 * Math.sin(seed * 9 + i * 3.1));
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * R * 0.07, Math.sin(a) * R * 0.065);
      ctx.quadraticCurveTo(
        Math.cos(a + 0.18) * R * 0.46,
        Math.sin(a + 0.18) * R * 0.42,
        Math.cos(a) * endR,
        Math.sin(a) * endR * 0.9,
      );
      ctx.strokeStyle = `rgba(226, 234, 214, ${0.16 + (i % 3) * 0.045})`;
      ctx.lineWidth = Math.max(0.9, R * 0.014);
      ctx.stroke();
    }
    // 墨边
    blobPath(ctx, R, seed, 13, 0.12);
    ctx.strokeStyle = 'rgba(20, 39, 32, 0.52)';
    ctx.lineWidth = Math.max(1.3, R * 0.016);
    ctx.stroke();
    // 叶心
    ctx.fillStyle = 'rgba(22, 42, 34, 0.55)';
    ctx.beginPath();
    ctx.arc(0, 0, Math.max(2, R * 0.045), 0, TAU);
    ctx.fill();
    ctx.restore();
  }

  _paintReeds(ctx, w, h, cover) {
    const S = Math.min(w, h);
    const clusters = cover
      ? [
          { x: w * 0.57, y: h * 1.02, count: 9, spread: w * 0.075, height: S * 0.34, seed: 33 },
          { x: w * 0.99, y: h * 0.99, count: 6, spread: w * 0.04, height: S * 0.26, seed: 34 },
          { x: w * 0.03, y: h * 1.02, count: 5, spread: w * 0.035, height: S * 0.2, seed: 35 },
        ]
      : [
          { x: w * 0.015, y: h * 1.02, count: 8, spread: w * 0.055, height: S * 0.21, seed: 31 },
          { x: w * 0.985, y: h * 1.0, count: 7, spread: w * 0.05, height: S * 0.18, seed: 32 },
          { x: w * 0.3, y: h * 1.03, count: 3, spread: w * 0.03, height: S * 0.13, seed: 36 },
        ];
    for (const cluster of clusters) {
      const rng = mulberry32(cluster.seed);
      for (let i = 0; i < cluster.count; i += 1) {
        const baseX = cluster.x + (rng() - 0.5) * cluster.spread * 2;
        const baseY = cluster.y + (rng() - 0.5) * 8;
        const len = cluster.height * (0.55 + rng() * 0.6);
        const lean = (rng() - 0.5) * cluster.spread * 2.4;
        const tipX = baseX + lean;
        const tipY = baseY - len;
        const ctrlX = baseX + lean * 0.22;
        const ctrlY = baseY - len * 0.56;
        const tone = 0.24 + rng() * 0.34;
        ctx.strokeStyle = rgba('#30483d', tone);
        ctx.lineWidth = 1.2 + rng() * 2;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(baseX, baseY);
        ctx.quadraticCurveTo(ctrlX, ctrlY, tipX, tipY);
        ctx.stroke();

        // 苇叶
        const blades = 2 + Math.floor(rng() * 2);
        for (let b = 0; b < blades; b += 1) {
          const t = 0.28 + b * 0.2 + rng() * 0.08;
          const px = (1 - t) * (1 - t) * baseX + 2 * (1 - t) * t * ctrlX + t * t * tipX;
          const py = (1 - t) * (1 - t) * baseY + 2 * (1 - t) * t * ctrlY + t * t * tipY;
          const dir = rng() > 0.5 ? 1 : -1;
          const bl = len * (0.18 + rng() * 0.14);
          ctx.beginPath();
          ctx.moveTo(px, py);
          ctx.quadraticCurveTo(px + dir * bl * 0.5, py - bl * 0.55, px + dir * bl, py - bl * 0.15);
          ctx.quadraticCurveTo(px + dir * bl * 0.4, py - bl * 0.26, px, py);
          ctx.closePath();
          ctx.fillStyle = rgba('#385346', 0.16 + rng() * 0.22);
          ctx.fill();
        }

        // 蒲棒
        if (i % 3 === 0) {
          const t = 0.82;
          const px = (1 - t) * (1 - t) * baseX + 2 * (1 - t) * t * ctrlX + t * t * tipX;
          const py = (1 - t) * (1 - t) * baseY + 2 * (1 - t) * t * ctrlY + t * t * tipY;
          const ang = Math.atan2(tipY - ctrlY, tipX - ctrlX);
          ctx.save();
          ctx.translate(px, py);
          ctx.rotate(ang);
          const headLen = len * (0.13 + rng() * 0.05);
          const headW = 4.2 + rng() * 1.8;
          const hg = ctx.createLinearGradient(0, -headW, 0, headW);
          hg.addColorStop(0, 'rgba(112, 82, 54, 0.66)');
          hg.addColorStop(1, 'rgba(66, 46, 30, 0.72)');
          ctx.fillStyle = hg;
          ctx.beginPath();
          ctx.ellipse(headLen * 0.5, 0, headLen * 0.5, headW, 0, 0, TAU);
          ctx.fill();
          ctx.restore();
        }
      }
    }
  }

  _paintHero(ctx, w, h) {
    const S = Math.min(w, h);
    const narrow = w < 760;
    const R = narrow ? S * 0.135 : S * 0.175;
    const x = narrow ? w * 0.76 : w * 0.75;
    const y = narrow ? h * 0.72 : h * 0.6;
    this.hero = { x, y, R };

    // 主荷叶与花
    drawPad(ctx, x + R * 0.22, y + R * 0.38, R * 2.25, 0.42, 0.96);
    drawPad(ctx, x - R * 1.15, y + R * 0.85, R * 1.2, 0.77, 0.8);
    const halo = ctx.createRadialGradient(x, y, R * 0.3, x, y, R * 2.3);
    halo.addColorStop(0, 'rgba(255, 243, 218, 0.42)');
    halo.addColorStop(0.55, 'rgba(246, 218, 189, 0.16)');
    halo.addColorStop(1, 'rgba(255, 244, 224, 0)');
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(x, y, R * 2.3, 0, TAU);
    ctx.fill();
    drawLotusBloom(ctx, x, y, R, 0, -0.24, 1, 1, 0.35);
    drawPad(ctx, x - R * 1.35, y - R * 0.4, R * 0.92, 0.13, 0.72);
    drawLotusBloom(ctx, x - R * 1.35, y - R * 0.4, R * 0.48, 1, 0.52, 0.96, 1, 0.2);

    // 右侧花苞
    ctx.save();
    const bud = { x: x + R * 1.48, y: y + R * 0.72, radius: R * 0.24, seed: 0.33, hue: 1, sway: 0.5, progress: 0, hover: false };
    drawBud(ctx, bud, 50, 0, false);
    ctx.restore();
  }

  _paintPoem(ctx, w, h) {
    if (w < 780) return;
    const chars = '小荷才露尖尖角';
    ctx.save();
    ctx.font = "24px 'Ma Shan Zheng', 'STKaiti', 'KaiTi', serif";
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = 'rgba(42, 54, 48, 0.19)';
    const x = w - 44;
    const startY = h * 0.37;
    for (let i = 0; i < chars.length; i += 1) {
      ctx.fillText(chars[i], x, startY + i * 34);
    }
    // 小印
    ctx.fillStyle = 'rgba(169, 55, 40, 0.35)';
    ctx.fillRect(x - 11, startY + chars.length * 34 + 4, 22, 22);
    ctx.fillStyle = 'rgba(245, 235, 218, 0.9)';
    ctx.font = "15px 'Ma Shan Zheng', serif";
    ctx.fillText('荷', x, startY + chars.length * 34 + 15);
    ctx.restore();
  }

  _paintGrain(ctx, w, h) {
    ctx.save();
    const pattern = ctx.createPattern(this.grainCanvas, 'repeat');
    if (pattern) {
      ctx.globalCompositeOperation = 'multiply';
      ctx.fillStyle = pattern;
      ctx.fillRect(0, 0, w, h);
    }
    ctx.restore();
  }

  _paintVignette(ctx, w, h, cover) {
    ctx.save();
    const cx = cover ? w * 0.62 : w * 0.5;
    const inner = Math.min(w, h) * (cover ? 0.36 : 0.42);
    const outer = Math.hypot(w, h) * 0.62;
    const grad = ctx.createRadialGradient(cx, h * 0.5, inner, cx, h * 0.5, outer);
    grad.addColorStop(0, 'rgba(92, 68, 38, 0)');
    grad.addColorStop(1, cover ? 'rgba(82, 60, 34, 0.32)' : 'rgba(82, 60, 34, 0.24)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);
    const top = ctx.createLinearGradient(0, 0, 0, h * 0.2);
    top.addColorStop(0, 'rgba(246, 238, 220, 0.28)');
    top.addColorStop(1, 'rgba(246, 238, 220, 0)');
    ctx.fillStyle = top;
    ctx.fillRect(0, 0, w, h * 0.2);
    ctx.restore();
  }

  drawStaticTo(targetCtx) {
    targetCtx.save();
    targetCtx.setTransform(1, 0, 0, 1, 0, 0);
    targetCtx.drawImage(this.staticCanvas, 0, 0);
    targetCtx.restore();
  }
}

/* ------------------------------------------------------------------ */
/*  开始页动态封面                                                     */
/* ------------------------------------------------------------------ */

export class CoverScene extends InkScene {
  constructor(canvas) {
    super(canvas, { mode: 'cover' });
    this.rng = mulberry32(5150);
    this.petals = Array.from({ length: 9 }, () => ({
      x: this.rng(),
      y: this.rng(),
      speed: 0.022 + this.rng() * 0.03,
      drift: 0.008 + this.rng() * 0.018,
      size: 7 + this.rng() * 7,
      rot: this.rng() * TAU,
      vr: (this.rng() - 0.5) * 0.8,
      hue: this.rng() > 0.5 ? 0 : 1,
      alpha: 0.35 + this.rng() * 0.3,
    }));
  }

  render(dt, time) {
    if (!this.width) return;
    const ctx = this.ctx;
    this.drawStaticTo(ctx);
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    const w = this.width;
    const h = this.height;
    const { x: hx, y: hy, R } = this.hero;

    // 主荷花周围的水纹
    ctx.save();
    for (let i = 0; i < 3; i += 1) {
      const p = ((time * 0.14 + i / 3) % 1);
      const rx = R * (1.55 + p * 1.25);
      const ry = rx * 0.36;
      ctx.strokeStyle = `rgba(52, 82, 70, ${0.18 * (1 - p)})`;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.ellipse(hx + R * 0.15, hy + R * 0.82, rx, ry, 0, 0, TAU);
      ctx.stroke();
    }
    ctx.restore();

    // 飘落的花瓣
    for (const petal of this.petals) {
      petal.y += petal.speed * dt;
      petal.x += (petal.drift + Math.sin(time * 0.6 + petal.rot) * 0.006) * dt;
      petal.rot += petal.vr * dt;
      if (petal.y > 1.08) {
        petal.y = -0.08;
        petal.x = Math.random() * 0.9;
      }
      if (petal.x > 1.08) petal.x = -0.06;
      const px = petal.x * w;
      const py = petal.y * h;
      const hue = HUES[petal.hue];
      ctx.save();
      ctx.translate(px, py);
      ctx.rotate(petal.rot + Math.sin(time + petal.rot) * 0.4);
      ctx.globalAlpha = petal.alpha;
      petalPath(ctx, petal.size, petal.size * 0.52);
      const grad = ctx.createLinearGradient(0, 0, petal.size, 0);
      grad.addColorStop(0, rgba(hue.pale, 0.9));
      grad.addColorStop(1, rgba(hue.deep, 0.9));
      ctx.fillStyle = grad;
      ctx.fill();
      ctx.restore();
    }

    // 绕荷而舞的蜻蜓
    const phase = time * 0.42;
    const cx = hx - R * 1.3;
    const cy = hy - R * 1.42;
    const rx = R * 1.55;
    const ry = R * 0.5;
    const dx = cx + Math.cos(phase) * rx;
    const dy = cy + Math.sin(phase * 2) * ry;
    const vx = -Math.sin(phase) * rx * 0.42;
    const vy = Math.cos(phase * 2) * ry * 2 * 0.42;
    const angle = Math.atan2(vy, vx);
    drawDragonfly(ctx, dx, dy, angle, time, 0.96, Math.max(1.0, Math.min(1.5, R / 105)), 0);

    // 几缕浮光
    for (let i = 0; i < 5; i += 1) {
      const fx = (0.58 + 0.07 * i) * w + Math.sin(time * 0.3 + i) * 18;
      const fy = (0.28 + i * 0.11) * h + Math.cos(time * 0.4 + i * 2) * 10;
      const glow = ctx.createRadialGradient(fx, fy, 0, fx, fy, 46);
      glow.addColorStop(0, 'rgba(255, 248, 222, 0.35)');
      glow.addColorStop(1, 'rgba(255, 248, 222, 0)');
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(fx, fy, 46, 0, TAU);
      ctx.fill();
    }
  }
}

/* ------------------------------------------------------------------ */
/*  对局渲染器                                                         */
/* ------------------------------------------------------------------ */

export class GameRenderer extends InkScene {
  constructor(canvas) {
    super(canvas, { mode: 'game' });
    this.particles = [];
    this.floats = [];
    this.flash = null;
    this.facingAngle = -0.4;
    this.comboPulse = 0;
    this.time = 0;
  }

  resetEffects() {
    this.particles = [];
    this.floats = [];
    this.flash = null;
    this.facingAngle = -0.4;
    this.comboPulse = 0;
  }

  _spawnPetals(x, y, hueIndex, count, energy = 1) {
    const hue = HUES[hueIndex] || HUES[0];
    for (let i = 0; i < count; i += 1) {
      const a = Math.random() * TAU;
      const speed = (40 + Math.random() * 105) * energy;
      this.particles.push({
        type: 'petal',
        x: x + Math.cos(a) * 8,
        y: y + Math.sin(a) * 8,
        vx: Math.cos(a) * speed,
        vy: Math.sin(a) * speed - 26,
        rot: Math.random() * TAU,
        vr: (Math.random() - 0.5) * 5,
        size: 7 + Math.random() * 7,
        color: Math.random() > 0.45 ? hue.deep : hue.mid,
        light: hue.pale,
        age: 0,
        life: 0.9 + Math.random() * 0.7,
      });
    }
    this._trimParticles();
  }

  _spawnDrops(x, y, count, colors = ['rgba(240, 244, 230, 0.9)', 'rgba(154, 181, 162, 0.85)', 'rgba(210, 160, 77, 0.85)']) {
    for (let i = 0; i < count; i += 1) {
      const a = Math.random() * TAU;
      const speed = 70 + Math.random() * 160;
      this.particles.push({
        type: 'drop',
        x,
        y,
        vx: Math.cos(a) * speed,
        vy: Math.sin(a) * speed - 40,
        size: 1.6 + Math.random() * 2.6,
        color: colors[Math.floor(Math.random() * colors.length)],
        age: 0,
        life: 0.55 + Math.random() * 0.45,
      });
    }
    this._trimParticles();
  }

  _spawnInk(x, y, count) {
    for (let i = 0; i < count; i += 1) {
      const a = Math.random() * TAU;
      const speed = 50 + Math.random() * 170;
      this.particles.push({
        type: 'ink',
        x,
        y,
        vx: Math.cos(a) * speed,
        vy: Math.sin(a) * speed - 20,
        size: 4 + Math.random() * 9,
        color: Math.random() > 0.3 ? 'rgba(24, 34, 31, 0.72)' : 'rgba(178, 58, 42, 0.75)',
        age: 0,
        life: 0.5 + Math.random() * 0.5,
      });
    }
    this._trimParticles();
  }

  _trimParticles() {
    if (this.particles.length > 320) this.particles.splice(0, this.particles.length - 320);
  }

  handleEvents(events = []) {
    for (const ev of events) {
      if (ev.type === 'bloom') {
        this._spawnPetals(ev.x, ev.y, ev.hue, ev.source === 'skill' ? 12 : 8, ev.source === 'skill' ? 1.15 : 1);
        this._spawnDrops(ev.x, ev.y, ev.combo >= 3 ? 7 : 4);
        // 同一位置连续绽放时，把飘字错开，避免“点水”与多组得分文字叠在一起
        const nearby = this.floats.filter(
          (f) => f.age < f.life * 0.8 && Math.abs(f.x - ev.x) < 190 && Math.abs(f.y - ev.y) < 190,
        ).length;
        const side = nearby % 2 === 0 ? 1 : -1;
        this.floats.push({
          x: ev.x + (nearby === 0 ? 0 : side * 36 * Math.ceil(nearby / 2)),
          y: ev.y - 48 - nearby * 40,
          text: `+${ev.points}`,
          sub: ev.combo >= 2 ? `连击 ×${ev.combo}` : '',
          age: 0,
          life: 1.15,
          strong: ev.combo >= 3,
        });
        if (ev.combo >= 3) this.comboPulse = 1;
      } else if (ev.type === 'skill') {
        this._spawnDrops(ev.x, ev.y, 16);
        this.particles.push({
          type: 'ring',
          x: ev.x,
          y: ev.y,
          size: ev.radius,
          color: 'rgba(178, 58, 42, 0.45)',
          age: 0,
          life: 0.65,
        });
      } else if (ev.type === 'hit') {
        this._spawnInk(ev.x, ev.y, 16);
        this.flash = { age: 0, life: 0.45 };
        this.floats.push({ x: ev.x, y: ev.y - 42, text: '墨蜂侵袭', sub: '清露 -1', age: 0, life: 1.2, bad: true });
      } else if (ev.type === 'combo-break') {
        // 连击终了，不额外打扰画面
      }
    }
  }

  update(dt) {
    this.time += dt;
    this.updateEffects(dt);
  }

  updateEffects(dt) {
    if (!(dt > 0)) return;
    for (let i = this.particles.length - 1; i >= 0; i -= 1) {
      const p = this.particles[i];
      p.age += dt;
      if (p.type === 'petal') {
        p.vy += 75 * dt;
        p.vx *= Math.exp(-1.4 * dt);
        p.vy *= Math.exp(-0.8 * dt);
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.rot += p.vr * dt;
      } else if (p.type === 'drop' || p.type === 'ink') {
        p.vy += 260 * dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
      }
      if (p.age >= p.life) this.particles.splice(i, 1);
    }
    for (let i = this.floats.length - 1; i >= 0; i -= 1) {
      const f = this.floats[i];
      f.age += dt;
      if (f.age >= f.life) this.floats.splice(i, 1);
    }
    if (this.flash) {
      this.flash.age += dt;
      if (this.flash.age >= this.flash.life) this.flash = null;
    }
    this.comboPulse = Math.max(0, this.comboPulse - dt * 2.2);
  }

  _drawRipples(ctx, game) {
    for (const ripple of game.ripples) {
      const t = clamp(ripple.age / ripple.duration, 0, 1);
      const e = easeOutCubic(t);
      const fade = (1 - t) ** 1.4;
      ctx.save();
      if (ripple.kind === 'skill') {
        for (let k = 0; k < 3; k += 1) {
          const rr = ripple.radius * Math.max(0.06, e * (1 - k * 0.16));
          ctx.strokeStyle = k === 0 ? rgba(INK.cinnabar, 0.48 * fade) : `rgba(47, 75, 64, ${0.42 * fade * (1 - k * 0.2)})`;
          ctx.lineWidth = k === 0 ? 3.2 : 2.1;
          ctx.beginPath();
          ctx.ellipse(ripple.x, ripple.y, rr, rr * 0.88, 0, 0, TAU);
          ctx.stroke();
        }
        ctx.strokeStyle = `rgba(212, 168, 88, ${0.62 * fade})`;
        ctx.lineWidth = 1.3;
        ctx.setLineDash([9, 10]);
        ctx.lineDashOffset = t * 50;
        ctx.beginPath();
        ctx.arc(ripple.x, ripple.y, ripple.radius * (0.35 + 0.65 * e), 0, TAU);
        ctx.stroke();
        ctx.setLineDash([]);
      } else if (ripple.kind === 'bloom') {
        const rr = ripple.radius * e;
        ctx.strokeStyle = rgba('#b7523c', 0.34 * fade);
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.ellipse(ripple.x, ripple.y + 6, rr, rr * 0.62, 0, 0, TAU);
        ctx.stroke();
        ctx.strokeStyle = `rgba(255, 250, 236, ${0.55 * fade})`;
        ctx.lineWidth = 1.1;
        ctx.beginPath();
        ctx.ellipse(ripple.x, ripple.y + 6, rr * 0.72, rr * 0.44, 0, 0, TAU);
        ctx.stroke();
      } else {
        ctx.fillStyle = `rgba(30, 40, 36, ${0.3 * fade})`;
        ctx.beginPath();
        ctx.arc(ripple.x, ripple.y, ripple.radius * (0.2 + 0.8 * e), 0, TAU);
        ctx.fill();
        ctx.strokeStyle = rgba(INK.cinnabar, 0.5 * fade);
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.arc(ripple.x, ripple.y, ripple.radius * e, 0, TAU);
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  _drawEffects(ctx) {
    for (const p of this.particles) {
      const t = clamp(p.age / p.life, 0, 1);
      const alpha = 1 - t;
      ctx.save();
      if (p.type === 'petal') {
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.globalAlpha = alpha;
        petalPath(ctx, p.size, p.size * 0.5);
        const grad = ctx.createLinearGradient(0, 0, p.size, 0);
        grad.addColorStop(0, rgba(p.light, 0.92));
        grad.addColorStop(1, rgba(p.color, 0.92));
        ctx.fillStyle = grad;
        ctx.fill();
      } else if (p.type === 'drop') {
        ctx.globalAlpha = alpha;
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.ellipse(p.x, p.y, p.size, p.size * 1.45, 0, 0, TAU);
        ctx.fill();
      } else if (p.type === 'ink') {
        ctx.globalAlpha = alpha * 0.85;
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size * (1 - t * 0.4), 0, TAU);
        ctx.fill();
      } else if (p.type === 'ring') {
        ctx.globalAlpha = alpha;
        ctx.strokeStyle = p.color;
        ctx.lineWidth = 2.4;
        ctx.setLineDash([12, 9]);
        ctx.lineDashOffset = -t * 30;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size * (0.25 + 0.55 * easeOutCubic(t)), 0, TAU);
        ctx.stroke();
        ctx.setLineDash([]);
      } else if (p.type === 'glyph') {
        ctx.globalAlpha = Math.min(1, alpha * 1.6);
        ctx.font = "30px 'Ma Shan Zheng', 'STKaiti', 'KaiTi', serif";
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = rgba(INK.cinnabar, 0.8);
        ctx.fillText(p.text, p.x, p.y - easeOutCubic(t) * 28);
      }
      ctx.restore();
    }

    for (const f of this.floats) {
      const t = clamp(f.age / f.life, 0, 1);
      const rise = easeOutCubic(t) * 46;
      const alpha = t < 0.7 ? 1 : 1 - (t - 0.7) / 0.3;
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const big = f.strong ? 33 : 28;
      ctx.font = `${big}px 'Ma Shan Zheng', 'STKaiti', 'KaiTi', serif`;
      ctx.lineWidth = 3.5;
      ctx.strokeStyle = 'rgba(246, 239, 224, 0.82)';
      ctx.strokeText(f.text, f.x, f.y - rise);
      ctx.fillStyle = f.bad ? '#7c2a22' : f.strong ? '#a83426' : '#2f3d38';
      ctx.fillText(f.text, f.x, f.y - rise);
      if (f.sub) {
        ctx.font = "17px 'Ma Shan Zheng', 'STKaiti', 'KaiTi', serif";
        ctx.lineWidth = 3;
        ctx.strokeText(f.sub, f.x, f.y - rise + 25);
        ctx.fillStyle = f.bad ? '#7c2a22' : '#9b6d2e';
        ctx.fillText(f.sub, f.x, f.y - rise + 25);
      }
      ctx.restore();
    }
  }

  _drawPointerGuide(ctx, game, time, pinching) {
    const p = game.pointer;
    if (!p.active) return;
    const d = game.dragonfly;
    const distance = Math.hypot(p.x - d.x, p.y - d.y);

    if (distance > 42) {
      ctx.save();
      ctx.strokeStyle = 'rgba(50, 68, 60, 0.22)';
      ctx.lineWidth = 1.2;
      ctx.setLineDash([2, 9]);
      ctx.lineDashOffset = -time * 22;
      ctx.beginPath();
      ctx.moveTo(p.x, p.y);
      ctx.lineTo(d.x, d.y);
      ctx.stroke();
      ctx.restore();
    }

    ctx.save();
    ctx.translate(p.x, p.y);
    const ringR = pinching ? 7 : 13;
    const pulse = 0.5 + 0.5 * Math.sin(time * (pinching ? 12 : 4));
    ctx.strokeStyle = rgba(INK.cinnabar, pinching ? 0.95 : 0.72);
    ctx.lineWidth = pinching ? 2.4 : 1.7;
    ctx.beginPath();
    ctx.arc(0, 0, ringR, 0, TAU);
    ctx.stroke();
    if (!pinching) {
      // “十”字准星
      ctx.beginPath();
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        ctx.moveTo(dx * (ringR + 3), dy * (ringR + 3));
        ctx.lineTo(dx * (ringR + 3 + 5 + pulse * 1.5), dy * (ringR + 3 + 5 + pulse * 1.5));
      }
      ctx.stroke();
    }
    ctx.fillStyle = rgba(INK.cinnabar, 0.92);
    ctx.beginPath();
    ctx.arc(0, 0, pinching ? 3.4 : 2.6, 0, TAU);
    ctx.fill();
    if (pinching) {
      ctx.strokeStyle = rgba('#d5a14f', 0.7);
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(0, 0, ringR + 6 + pulse * 4, 0, TAU);
      ctx.stroke();
    }
    ctx.restore();
  }

  render(game, time, { dt = 0, pinching = false } = {}) {
    if (!this.width) return;
    const ctx = this.ctx;
    this.drawStaticTo(ctx);
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    this.time = time;

    this._drawRipples(ctx, game);

    // 已绽放的荷花（先画，避免盖住花苞）
    for (const bloom of game.blooms) {
      if (bloom.age < 0) continue;
      const fade = clamp((bloom.life - bloom.age) / 1.0, 0, 1);
      const alpha = easeInOut(fade);
      const open = easeOutCubic(clamp(bloom.age / game.cfg.bloomAnim, 0, 1));
      const glow = clamp(1 - bloom.age / 1.3, 0, 1);
      const settle = 1 + 0.05 * Math.sin(clamp(bloom.age / 0.9, 0, 1) * Math.PI);
      drawPad(ctx, bloom.x + bloom.radius * 0.15, bloom.y + bloom.radius * 0.42, bloom.radius * 2.1 * settle, bloom.seed + 0.4, alpha * 0.9);
      drawLotusBloom(
        ctx,
        bloom.x,
        bloom.y,
        bloom.radius * 2.05 * settle,
        bloom.hue,
        bloom.seed * TAU + (1 - open) * 0.4,
        alpha,
        open,
        glow,
      );
    }

    // 花苞
    for (const bud of game.buds) drawBud(ctx, bud, game.hoverRadius, time, game.pointer.active);

    // 墨蜂
    for (const wasp of game.wasps) drawWasp(ctx, wasp, time);

    // 指尖准星与牵引线
    this._drawPointerGuide(ctx, game, time, pinching);

    // 蜻蜓
    const d = game.dragonfly;
    const speed = Math.hypot(d.vx, d.vy);
    if (speed > 24) {
      const target = Math.atan2(d.vy, d.vx);
      this.facingAngle = lerpAngle(this.facingAngle, target, 1 - Math.exp(-10 * Math.max(0.001, dt || 0.016)));
    }
    const invulnBlink = game.invuln > 0 ? 0.45 + 0.55 * Math.abs(Math.sin(time * 18)) : 1;
    const dragonflyScale = clamp(Math.min(this.width, this.height) / 760, 0.95, 1.22);
    drawDragonfly(ctx, d.x, d.y, this.facingAngle, time, invulnBlink, dragonflyScale, game.combo);

    this._drawEffects(ctx);

    if (this.flash) {
      const ft = clamp(this.flash.age / this.flash.life, 0, 1);
      const g = ctx.createRadialGradient(this.width / 2, this.height / 2, Math.min(this.width, this.height) * 0.25, this.width / 2, this.height / 2, Math.hypot(this.width, this.height) * 0.58);
      g.addColorStop(0, 'rgba(124, 34, 26, 0)');
      g.addColorStop(1, `rgba(124, 34, 26, ${0.34 * (1 - ft)})`);
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, this.width, this.height);
    }
  }
}
