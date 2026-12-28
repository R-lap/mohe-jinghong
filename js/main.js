/**
 * 墨荷·惊鸿 —— 页面流程、摄像头、手势判定与界面联动
 */
import { InkLotusGame, rankForScore, END_REASONS, CONFIG, clamp } from './game-core.js';
import { HandTracker } from './hand-tracker.js';
import {
  computePinchRatio,
  getPinchPoints,
  mapHandPoint,
  GestureGate,
  HAND_CONNECTIONS,
  LANDMARK,
} from './hand-utils.js';
import { CoverScene, GameRenderer, InkScene } from './renderer.js';
import { SoundEngine } from './audio.js';

const $ = (id) => document.getElementById(id);

const els = {
  app: $('app'),
  coverScreen: $('cover-screen'),
  gameScreen: $('game-screen'),
  resultScreen: $('result-screen'),
  coverCanvas: $('cover-canvas'),
  coverBest: $('cover-best'),
  startBtn: $('start-btn'),
  startLabel: $('start-label'),
  bootRetryBtn: $('boot-retry-btn'),
  coverSoundBtn: $('cover-sound-btn'),
  bootProgress: $('boot-progress'),
  bootFill: $('boot-fill'),
  bootText: $('boot-text'),
  bootPercent: $('boot-percent'),
  startError: $('start-error'),
  startErrorText: $('start-error-text'),
  retryCameraBtn: $('retry-camera-btn'),

  gameCanvas: $('game-canvas'),
  hud: document.querySelector('.hud'),
  hudScore: $('hud-score'),
  hudCombo: $('hud-combo'),
  comboStat: $('combo-stat'),
  comboTimer: $('combo-timer'),
  timeStat: $('time-stat'),
  hudTime: $('hud-time'),
  hudTimeFill: $('hud-time-fill'),
  hudDew: $('hud-dew'),
  skillGauge: $('skill-gauge'),
  skillState: $('skill-state'),
  gameSoundBtn: $('game-sound-btn'),
  fullscreenBtn: $('fullscreen-btn'),
  pauseBtn: $('pause-btn'),
  cameraPanel: $('camera-panel'),
  video: $('camera-video'),
  handOverlay: $('hand-overlay'),
  handChip: $('hand-chip'),
  handChipText: $('hand-chip-text'),
  overlayGuide: $('overlay-guide'),
  guideSeal: document.querySelector('#overlay-guide .guide-seal'),
  guideTitle: $('guide-title'),
  guideText: $('guide-text'),
  overlayCountdown: $('overlay-countdown'),
  countdownNum: $('countdown-num'),
  countdownLabel: $('countdown-label'),
  overlayPause: $('overlay-pause'),
  pauseTitle: $('pause-title'),
  pauseReason: $('pause-reason'),
  pauseScore: $('pause-score'),
  pauseTime: $('pause-time'),
  resumeBtn: $('resume-btn'),
  restartBtn: $('restart-btn'),
  quitBtn: $('quit-btn'),
  pauseHomeBtn: $('pause-home-btn'),

  resultCanvas: $('result-canvas'),
  resultScroll: document.querySelector('.result-scroll'),
  resultReason: $('result-reason'),
  resultSub: $('result-sub'),
  resultScore: $('result-score'),
  resultBest: $('result-best'),
  resultRank: $('result-rank'),
  resultVerse: $('result-verse'),
  resultBloomed: $('result-bloomed'),
  resultCombo: $('result-combo'),
  resultSkills: $('result-skills'),
  resultDew: $('result-dew'),
  againBtn: $('again-btn'),
  homeBtn: $('home-btn'),
  resultNote: $('result-note'),
  toast: $('toast'),
};

const BEST_KEY = 'mhjh_best_v1';
const SOUND_KEY = 'mhjh_sound_v1';
const COUNTDOWN_STEP = 0.8;
const COUNTDOWN_NUMBERS = ['三', '二', '一'];
const COUNTDOWN_LABELS = ['凝神 · 食指入画', '轻移食指 · 蜻蜓随行', '悬停催花 · 捏合点水'];
const GAME_PHASES = ['await-hand', 'countdown', 'playing', 'paused', 'dying'];
const debugMode = new URLSearchParams(location.search).has('debug');

const audio = new SoundEngine();
const coverScene = new CoverScene(els.coverCanvas);
const gameRenderer = new GameRenderer(els.gameCanvas);
const resultScene = new InkScene(els.resultCanvas, { mode: 'game' });
const game = new InkLotusGame();
const gate = new GestureGate();

/** 页面阶段：boot / loading / ready / connecting / await-hand / countdown / playing / paused / dying / result / error */
let phase = 'boot';
let pauseKind = null;
let busy = false;
let tracker = null;
let bootToken = 0;
let lastFrame = performance.now();

let stream = null;
let handPresent = false;
let lastLandmarks = null;
let pinching = false;
let pointerX = 0;
let pointerY = 0;
let lastHandSeen = -Infinity;
let handLostFor = 0;
let handRegainFor = 0;

let countdownElapsed = 0;
let countdownStep = -1;
let dyingElapsed = 0;

let hudCache = {};
let toastTimer = null;
let chipCache = { kind: '', text: '' };
let resizeQueued = false;
let handOverlayW = 0;
let handOverlayH = 0;
let handOverlayDpr = 1;
let handOverlayCtx = els.handOverlay.getContext('2d');

/** 仅 ?debug=1 时启用的模拟手势，用于自动化验收 */
let simulated = null;

/* ------------------------------------------------------------------ */
/*  工具                                                               */
/* ------------------------------------------------------------------ */

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function nextPaint() {
  return new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
}

function readBest() {
  try {
    const value = parseInt(localStorage.getItem(BEST_KEY) || '0', 10);
    return Number.isFinite(value) && value > 0 ? value : 0;
  } catch (error) {
    return 0;
  }
}

function writeBest(value) {
  try {
    localStorage.setItem(BEST_KEY, String(value));
  } catch (error) {
    /* 隐私模式下 localStorage 不可用时忽略 */
  }
}

function readSoundPref() {
  try {
    return localStorage.getItem(SOUND_KEY) !== 'off';
  } catch (error) {
    return true;
  }
}

function saveSoundPref(enabled) {
  try {
    localStorage.setItem(SOUND_KEY, enabled ? 'on' : 'off');
  } catch (error) {
    /* noop */
  }
}

function showToast(text, duration = 2200) {
  els.toast.textContent = text;
  els.toast.classList.remove('hidden');
  els.toast.style.animation = 'none';
  void els.toast.offsetWidth;
  els.toast.style.animation = '';
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => els.toast.classList.add('hidden'), duration);
}

function showScreen(name) {
  els.coverScreen.classList.toggle('hidden', name !== 'cover');
  els.gameScreen.classList.toggle('hidden', name !== 'game');
  els.resultScreen.classList.toggle('hidden', name !== 'result');
  els.app.dataset.screen = name;
}

function hideAllOverlays() {
  els.overlayGuide.classList.add('hidden');
  els.overlayCountdown.classList.add('hidden');
  els.overlayPause.classList.add('hidden');
}

function showGuide(kind) {
  els.overlayPause.classList.add('hidden');
  els.overlayCountdown.classList.add('hidden');
  els.overlayGuide.classList.remove('hidden');
  if (kind === 'hand') {
    els.guideSeal.textContent = '离画';
    els.guideTitle.textContent = '食指离画';
    els.guideText.textContent = '请将一只手掌完整伸回左侧取景框，游戏会自动继续。';
  } else {
    els.guideSeal.textContent = '入画';
    els.guideTitle.textContent = '请将手掌伸入镜头';
    els.guideText.textContent = '让整只手掌出现在左侧取景框中，食指指尖便是蜻蜓的方向。';
  }
}

function hideGuide() {
  els.overlayGuide.classList.add('hidden');
}

function hidePause() {
  els.overlayPause.classList.add('hidden');
}

/* ------------------------------------------------------------------ */
/*  开始页：预加载                                                     */
/* ------------------------------------------------------------------ */

function setBootProgress(percent, text, { error = false, done = false } = {}) {
  const p = clamp(Math.round(percent), 0, 100);
  els.bootFill.style.width = `${p}%`;
  els.bootPercent.textContent = `${p}%`;
  els.bootText.textContent = text;
  els.bootProgress.classList.toggle('is-error', Boolean(error));
  els.bootProgress.classList.toggle('is-done', Boolean(done) && !error);
}

async function boot() {
  const token = ++bootToken;
  phase = 'loading';
  els.bootProgress.classList.remove('hidden', 'is-error', 'is-done');
  els.bootRetryBtn.classList.add('hidden');
  hideStartError();
  els.startBtn.disabled = true;
  els.startLabel.textContent = '研墨中…';
  setBootProgress(1, '研墨 · 铺纸理砚');

  try {
    const fontPromise =
      document.fonts && document.fonts.load
        ? document.fonts.load("48px 'Ma Shan Zheng'", '墨荷惊鸿指尖拂荷').catch(() => {})
        : Promise.resolve();
    await Promise.race([fontPromise, wait(2200)]);
    if (token !== bootToken) return;

    setBootProgress(4, '研墨 · 铺纸理砚');
    if (tracker) {
      tracker.close();
      tracker = null;
    }
    const nextTracker = new HandTracker({
      onProgress: ({ percent, text }) => {
        if (token === bootToken) setBootProgress(percent, text);
      },
    });
    await nextTracker.preload();
    if (token !== bootToken) {
      nextTracker.close();
      return;
    }
    tracker = nextTracker;

    setBootProgress(96, '研墨 · 晾干最后一笔');
    await nextPaint();
    if (token !== bootToken) return;

    setBootProgress(100, '研墨已成 · 可以开始', { done: true });
    phase = 'ready';
    els.startBtn.disabled = false;
    els.startLabel.textContent = '开始游戏';
  } catch (error) {
    if (token !== bootToken) return;
    console.error('[墨荷] 资源预加载失败：', error);
    if (tracker) {
      tracker.close();
      tracker = null;
    }
    phase = 'error';
    setBootProgress(100, '研墨未成 · 资源加载失败', { error: true });
    els.startBtn.disabled = true;
    els.startLabel.textContent = '暂不可用';
    els.bootRetryBtn.classList.remove('hidden');
    showToast('模型或运行库加载失败，请确认通过本地服务器打开后点击「重新加载」。', 4200);
  }
}

/* ------------------------------------------------------------------ */
/*  摄像头                                                             */
/* ------------------------------------------------------------------ */

function cameraErrorMessage(error) {
  const name = error?.name || '';
  if (name === 'InsecureContext') {
    return '当前页面不是安全上下文。请通过 http://localhost 或 https 地址打开游戏，例如运行 python start.py。';
  }
  if (name === 'NotAllowedError' || name === 'PermissionDeniedError' || name === 'SecurityError') {
    return '摄像头权限未授予。请点击浏览器地址栏左侧的网站权限图标，允许使用摄像头，然后点击「重新授权」。';
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
    return '未检测到可用的摄像头。请连接摄像头或检查系统相机权限后重试。';
  }
  if (name === 'NotReadableError' || name === 'TrackStartError') {
    return '摄像头正被其他程序占用或硬件读取失败。请关闭占用摄像头的程序后重试。';
  }
  if (name === 'OverconstrainedError' || name === 'ConstraintNotSatisfiedError') {
    return '当前摄像头不支持游戏所需的画面规格。请更换摄像头或调整系统相机设置后重试。';
  }
  if (name === 'TimeoutError') {
    return '摄像头已授权，但迟迟没有画面。请检查摄像头是否被遮挡或休眠，然后重试。';
  }
  if (name === 'AbortError') {
    return '摄像头启动被中断，请点击「重新授权」再试一次。';
  }
  return `摄像头启动失败${name ? `（${name}）` : ''}：${error?.message || '请检查设备后重试'}。`;
}

function showStartError(message) {
  els.startErrorText.textContent = message;
  els.startError.classList.remove('hidden');
  els.coverScreen.classList.add('has-error');
}

function hideStartError() {
  els.startError.classList.add('hidden');
  els.coverScreen.classList.remove('has-error');
}

async function waitForVideoReady(timeout = 8000) {
  if (els.video.readyState >= 2 && els.video.videoWidth) {
    await els.video.play();
    return;
  }
  await new Promise((resolve, reject) => {
    let settled = false;
    const finish = (fn, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      els.video.onloadedmetadata = null;
      els.video.oncanplay = null;
      fn(value);
    };
    const timer = setTimeout(() => {
      const error = new Error('摄像头画面加载超时');
      error.name = 'TimeoutError';
      finish(reject, error);
    }, timeout);
    const ready = () => {
      els.video
        .play()
        .then(() => finish(resolve))
        .catch((error) => finish(reject, error));
    };
    els.video.onloadedmetadata = ready;
    els.video.oncanplay = ready;
  });
}

async function openCamera() {
  if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function') {
    const error = new Error('当前页面不是安全上下文');
    error.name = 'InsecureContext';
    throw error;
  }
  if (stream && stream.active) {
    if (els.video.srcObject !== stream) els.video.srcObject = stream;
    if (els.video.paused) await els.video.play().catch(() => {});
    return stream;
  }
  if (stream) stopCamera();

  const media = await navigator.mediaDevices.getUserMedia({
    audio: false,
    video: {
      width: { ideal: 640 },
      height: { ideal: 480 },
      facingMode: 'user',
    },
  });
  stream = media;
  els.video.srcObject = media;
  try {
    await waitForVideoReady();
  } catch (error) {
    stopCamera();
    throw error;
  }
  return media;
}

function stopCamera() {
  if (stream) {
    for (const track of stream.getTracks()) {
      try {
        track.stop();
      } catch (error) {
        /* noop */
      }
    }
    stream = null;
  }
  try {
    els.video.pause();
  } catch (error) {
    /* noop */
  }
  els.video.onloadedmetadata = null;
  els.video.oncanplay = null;
  els.video.srcObject = null;
  lastLandmarks = null;
  handPresent = false;
  pinching = false;
  clearHandOverlay();
  setHandChip('none', '寻手中');
}

/* ------------------------------------------------------------------ */
/*  全屏、音效、提示                                                   */
/* ------------------------------------------------------------------ */

function isFullscreen() {
  return Boolean(document.fullscreenElement || document.webkitFullscreenElement);
}

function updateFullscreenUI() {
  const on = isFullscreen();
  els.fullscreenBtn.textContent = on ? '窗' : '全';
  els.fullscreenBtn.title = on ? '退出全屏' : '进入全屏';
  els.fullscreenBtn.setAttribute('aria-label', on ? '退出全屏' : '进入全屏');
}

function requestFullscreenSoft() {
  if (isFullscreen()) return;
  try {
    const fn = document.documentElement.requestFullscreen || document.documentElement.webkitRequestFullscreen;
    if (!fn) return;
    const result = fn.call(document.documentElement);
    if (result && typeof result.catch === 'function') result.catch(() => {});
  } catch (error) {
    /* 开始游戏时不因全屏失败打断流程 */
  }
}

async function toggleFullscreen(showTip = true) {
  try {
    if (isFullscreen()) {
      const fn = document.exitFullscreen || document.webkitExitFullscreen;
      if (fn) await fn.call(document);
    } else {
      const fn = document.documentElement.requestFullscreen || document.documentElement.webkitRequestFullscreen;
      if (!fn) {
        if (showTip) showToast('当前浏览器不支持全屏，已保持窗口模式。');
        return;
      }
      await fn.call(document.documentElement);
    }
  } catch (error) {
    if (showTip) showToast('当前环境暂不支持全屏，已保持窗口模式。');
  }
  updateFullscreenUI();
}

function applySoundUI() {
  for (const btn of [els.coverSoundBtn, els.gameSoundBtn]) {
    btn.textContent = audio.enabled ? '音' : '静';
    btn.classList.toggle('is-off', !audio.enabled);
    btn.setAttribute('aria-pressed', String(audio.enabled));
    btn.setAttribute('aria-label', audio.enabled ? '关闭音效' : '开启音效');
    btn.title = audio.enabled ? '音效：开' : '音效：关';
  }
}

function toggleSound() {
  audio.unlock();
  const next = !audio.enabled;
  audio.setEnabled(next);
  if (next) audio.click();
  saveSoundPref(next);
  applySoundUI();
  if (!audio.supported) showToast('当前浏览器不支持 Web Audio，游戏仍可正常进行。');
}

/* ------------------------------------------------------------------ */
/*  视口与游戏场地                                                     */
/* ------------------------------------------------------------------ */

function computePlayfield() {
  const w = window.innerWidth;
  const h = window.innerHeight;
  const hudRect = els.hud.getBoundingClientRect();
  const narrow = w <= 760;
  // 花苞绽放后的荷花半径约 60px，因此场地四周留出足够边距，避免花朵被屏幕边缘裁切
  const marginX = narrow ? clamp(w * 0.16, 50, 62) : clamp(w * 0.052, 70, 96);
  const top = Math.max(70, hudRect.bottom + (narrow ? 50 : 54));
  let bottom = h - Math.max(84, h * 0.1);
  let safeTop = top;
  if (bottom - safeTop < 170) {
    safeTop = Math.max(58, h * 0.18);
    bottom = Math.max(safeTop + 170, h - 38);
  }
  const blockedRects = [];
  const cr = els.cameraPanel.getBoundingClientRect();
  if (cr.width > 0 && cr.height > 0) {
    blockedRects.push({ left: cr.left - 4, top: cr.top - 4, right: cr.right + 4, bottom: cr.bottom + 4 });
  }
  return {
    bounds: { left: marginX, top: safeTop, right: w - marginX, bottom: Math.min(h - 10, bottom) },
    blockedRects,
  };
}

function applyResize() {
  const w = Math.max(320, window.innerWidth);
  const h = Math.max(320, window.innerHeight);
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  coverScene.resize(w, h, dpr);
  gameRenderer.resize(w, h, dpr);
  resultScene.resize(w, h, dpr);
  if (!els.gameScreen.classList.contains('hidden') && GAME_PHASES.includes(phase)) {
    game.resize(w, h, computePlayfield());
  }
  if (!els.resultScreen.classList.contains('hidden')) {
    resultScene.drawStaticTo(resultScene.ctx);
  }
  resizeHandOverlay();
}

function onWindowResize() {
  if (resizeQueued) return;
  resizeQueued = true;
  requestAnimationFrame(() => {
    resizeQueued = false;
    applyResize();
  });
}

function resizeHandOverlay() {
  const rect = els.handOverlay.getBoundingClientRect();
  if (rect.width < 2 || rect.height < 2) return;
  handOverlayW = rect.width;
  handOverlayH = rect.height;
  handOverlayDpr = Math.min(2, window.devicePixelRatio || 1);
  els.handOverlay.width = Math.round(rect.width * handOverlayDpr);
  els.handOverlay.height = Math.round(rect.height * handOverlayDpr);
  handOverlayCtx = els.handOverlay.getContext('2d');
}

/* ------------------------------------------------------------------ */
/*  摄像头预览上的手部标注                                             */
/* ------------------------------------------------------------------ */

function setHandChip(kind, text) {
  if (chipCache.kind === kind && chipCache.text === text) return;
  chipCache = { kind, text };
  els.handChipText.textContent = text;
  els.handChip.classList.toggle('on', kind === 'on');
  els.handChip.classList.toggle('pinch', kind === 'pinch');
}

function clearHandOverlay() {
  if (!handOverlayCtx) return;
  handOverlayCtx.setTransform(1, 0, 0, 1, 0, 0);
  handOverlayCtx.clearRect(0, 0, els.handOverlay.width, els.handOverlay.height);
}

function drawHandOverlay(landmarks, present, now, ratio, isPinching, synthetic) {
  if (!handOverlayCtx) handOverlayCtx = els.handOverlay.getContext('2d');
  if (!handOverlayW || !handOverlayH) resizeHandOverlay();
  const ctx = handOverlayCtx;
  if (!ctx) return;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, els.handOverlay.width, els.handOverlay.height);

  if (!present) {
    setHandChip('none', '寻手中');
    return;
  }

  if (!synthetic && landmarks) {
    const w = handOverlayW;
    const h = handOverlayH;
    const pts = landmarks.map((lm) => mapHandPoint(lm, w, h, true));
    ctx.setTransform(handOverlayDpr, 0, 0, handOverlayDpr, 0, 0);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    ctx.beginPath();
    for (const [a, b] of HAND_CONNECTIONS) {
      ctx.moveTo(pts[a].x, pts[a].y);
      ctx.lineTo(pts[b].x, pts[b].y);
    }
    ctx.strokeStyle = 'rgba(18, 28, 25, 0.6)';
    ctx.lineWidth = 4.4;
    ctx.stroke();
    ctx.strokeStyle = 'rgba(250, 241, 221, 0.88)';
    ctx.lineWidth = 1.9;
    ctx.stroke();

    for (let i = 0; i < pts.length; i += 1) {
      const p = pts[i];
      const isTip = i === 4 || i === 8 || i === 12 || i === 16 || i === 20;
      ctx.beginPath();
      ctx.arc(p.x, p.y, isTip ? 3.1 : 2.2, 0, Math.PI * 2);
      ctx.fillStyle = isTip ? '#d9a653' : '#f3e6ca';
      ctx.fill();
      ctx.strokeStyle = 'rgba(30, 42, 37, 0.55)';
      ctx.lineWidth = 1;
      ctx.stroke();
    }

    const { thumb, index } = getPinchPoints(landmarks, w, h, true);
    const pulse = 0.5 + 0.5 * Math.sin(now / 150);
    if (isPinching) {
      ctx.beginPath();
      ctx.moveTo(thumb.x, thumb.y);
      ctx.lineTo(index.x, index.y);
      ctx.strokeStyle = 'rgba(178, 58, 42, 0.85)';
      ctx.lineWidth = 2.4;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(thumb.x, thumb.y, 7 + pulse * 3, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(214, 164, 83, 0.95)';
      ctx.lineWidth = 2;
      ctx.stroke();
    } else {
      ctx.beginPath();
      ctx.arc(thumb.x, thumb.y, 4.6, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(214, 164, 83, 0.9)';
      ctx.lineWidth = 1.7;
      ctx.stroke();
    }

    // 食指指尖：高亮点 + “十”字准星
    const r = (isPinching ? 8 : 11) + pulse * 2;
    ctx.beginPath();
    ctx.arc(index.x, index.y, r, 0, Math.PI * 2);
    ctx.strokeStyle = isPinching ? 'rgba(255, 224, 200, 0.95)' : 'rgba(250, 239, 218, 0.92)';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.beginPath();
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      ctx.moveTo(index.x + dx * (r + 3), index.y + dy * (r + 3));
      ctx.lineTo(index.x + dx * (r + 9), index.y + dy * (r + 9));
    }
    ctx.strokeStyle = '#b23a2a';
    ctx.lineWidth = 2.2;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(index.x, index.y, isPinching ? 5.2 : 4, 0, Math.PI * 2);
    ctx.fillStyle = '#b23a2a';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 244, 226, 0.95)';
    ctx.lineWidth = 1.4;
    ctx.stroke();
  }

  if (isPinching) {
    setHandChip('pinch', '点水');
  } else {
    setHandChip('on', '食指已入画');
  }
}

/* ------------------------------------------------------------------ */
/*  HUD 与结算                                                         */
/* ------------------------------------------------------------------ */

function buildDewDrops() {
  els.hudDew.textContent = '';
  for (let i = 0; i < CONFIG.maxDew; i += 1) {
    const drop = document.createElement('span');
    drop.className = 'dew-drop';
    els.hudDew.appendChild(drop);
  }
}

function updateHud(force = false) {
  const timeShown = Math.max(0, Math.ceil(game.timeLeft - 0.0001));
  if (force || hudCache.time !== timeShown) {
    els.hudTime.textContent = String(timeShown);
    hudCache.time = timeShown;
  }

  const fill = clamp((game.timeLeft / game.cfg.duration) * 100, 0, 100);
  if (force || hudCache.fill === undefined || Math.abs(hudCache.fill - fill) > 0.04) {
    els.hudTimeFill.style.width = `${fill.toFixed(2)}%`;
    hudCache.fill = fill;
  }

  const low = game.timeLeft <= 10;
  if (force || hudCache.low !== low) {
    els.timeStat.classList.toggle('low', low);
    hudCache.low = low;
  }

  if (force || hudCache.score !== game.score) {
    els.hudScore.textContent = String(game.score);
    hudCache.score = game.score;
  }

  if (force || hudCache.combo !== game.combo) {
    els.hudCombo.textContent = `×${game.combo}`;
    els.comboStat.classList.toggle('hot', game.combo >= 2);
    hudCache.combo = game.combo;
  }

  const comboP = clamp(game.combo > 0 ? game.comboTimer / game.cfg.comboGrace : 0, 0, 1) * 100;
  if (force || hudCache.comboP === undefined || Math.abs(hudCache.comboP - comboP) > 0.8) {
    els.comboTimer.style.setProperty('--p', comboP.toFixed(1));
    hudCache.comboP = comboP;
  }

  if (force || hudCache.dew !== game.dew) {
    const prev = hudCache.dew;
    const drops = Array.from(els.hudDew.children);
    drops.forEach((drop, index) => {
      const lost = index >= game.dew;
      drop.classList.toggle('lost', lost);
      if (!lost) {
        drop.classList.remove('just-lost');
      } else if (prev !== undefined && index >= game.dew && index < prev) {
        drop.classList.remove('just-lost');
        void drop.offsetWidth;
        drop.classList.add('just-lost');
        setTimeout(() => drop.classList.remove('just-lost'), 560);
      }
    });
    els.hudDew.setAttribute('aria-label', `剩余清露 ${game.dew} 滴`);
    hudCache.dew = game.dew;
  }

  const readyRatio = game.skillCooldown > 0 ? 1 - clamp(game.skillCooldown / game.cfg.skillCooldown, 0, 1) : 1;
  const cooling = readyRatio < 0.9995;
  const readyKey = Math.round(readyRatio * 240);
  if (force || hudCache.skillReady !== readyKey) {
    els.skillGauge.style.setProperty('--ready', readyRatio.toFixed(3));
    hudCache.skillReady = readyKey;
  }
  if (force || hudCache.cooling !== cooling) {
    els.skillGauge.classList.toggle('ready', !cooling);
    els.skillGauge.classList.toggle('cooling', cooling);
    hudCache.cooling = cooling;
  }
  const skillText = cooling ? `${Math.max(0.1, game.skillCooldown).toFixed(1)}s` : '可点';
  if (force || hudCache.skillText !== skillText) {
    els.skillState.textContent = skillText;
    hudCache.skillText = skillText;
  }
}

function updateCoverBest() {
  els.coverBest.textContent = String(readBest());
}

function renderResult(result, best, isNewRecord, tiedRecord) {
  const info = END_REASONS[result.reason] || END_REASONS.time;
  const rank = rankForScore(result.score);
  els.resultReason.textContent = info.title;
  els.resultSub.textContent = info.subtitle;
  els.resultScore.textContent = String(result.score);
  els.resultRank.textContent = rank.title;
  els.resultVerse.textContent = rank.verse;
  els.resultBloomed.textContent = String(result.bloomed);
  els.resultCombo.textContent = String(result.maxCombo);
  els.resultSkills.textContent = String(result.skillsUsed);
  els.resultDew.textContent = String(result.dew);
  els.resultBest.classList.toggle('new-record', isNewRecord);
  if (isNewRecord) {
    els.resultBest.textContent = `新纪录 · 本机最高 ${best} 分`;
  } else if (tiedRecord) {
    els.resultBest.textContent = `追平本机最高 ${best} 分`;
  } else {
    els.resultBest.textContent = `本机最高 ${best} 分`;
  }
  if (result.reason === 'time') {
    els.resultNote.textContent = '六十秒正好，一池荷香已入卷。摄像头将直接复用，无需再次授权。';
  } else if (result.reason === 'dew') {
    els.resultNote.textContent = '墨蜂虽扰人，荷香已留衣。摄像头将直接复用，无需再次授权。';
  } else {
    els.resultNote.textContent = '兴尽即可收卷。摄像头将直接复用，无需再次授权。';
  }
}

function finishRound() {
  if (phase === 'result') return;
  hideAllOverlays();
  hidePause();
  pinching = false;
  const result = game.getResult();
  const prevBest = readBest();
  const isNewRecord = result.score > prevBest;
  const best = Math.max(prevBest, result.score);
  if (isNewRecord) writeBest(best);
  const tiedRecord = !isNewRecord && result.score > 0 && result.score === best;
  renderResult(result, best, isNewRecord, tiedRecord);
  showScreen('result');
  // 结算页使用静态底图：把预生成的离屏荷塘贴到可见画布上
  resultScene.drawStaticTo(resultScene.ctx);
  els.resultScroll.scrollTop = 0;
  phase = 'result';
  audio.finish(result.reason);
}

/* ------------------------------------------------------------------ */
/*  对局流程                                                           */
/* ------------------------------------------------------------------ */

function resetRuntimeInput() {
  simulated = null;
  lastLandmarks = null;
  handPresent = false;
  pinching = false;
  handLostFor = 0;
  handRegainFor = 0;
  lastHandSeen = -Infinity;
  pointerX = window.innerWidth / 2;
  pointerY = window.innerHeight / 2;
  countdownElapsed = 0;
  countdownStep = -1;
  dyingElapsed = 0;
  chipCache = { kind: '', text: '' };
}

/** 开始/重开一轮（摄像头已就绪） */
function beginRound() {
  resetRuntimeInput();
  els.overlayCountdown.classList.add('hidden');
  els.overlayPause.classList.add('hidden');
  showScreen('game');
  const w = Math.max(320, window.innerWidth);
  const h = Math.max(320, window.innerHeight);
  game.resize(w, h, computePlayfield());
  game.reset();
  gameRenderer.resetEffects();
  buildDewDrops();
  hudCache = {};
  gate.reset({ locked: true });
  resizeHandOverlay();
  updateHud(true);
  showGuide('await');
  phase = 'await-hand';
}

function startCountdown() {
  phase = 'countdown';
  countdownElapsed = 0;
  countdownStep = -1;
  handRegainFor = 0;
  hideGuide();
  hidePause();
  els.overlayCountdown.classList.remove('hidden');
  updateCountdownDisplay(0);
}

function updateCountdownDisplay(step) {
  countdownStep = step;
  els.countdownNum.textContent = COUNTDOWN_NUMBERS[step];
  els.countdownLabel.textContent = COUNTDOWN_LABELS[step];
  els.countdownNum.style.animation = 'none';
  void els.countdownNum.offsetWidth;
  els.countdownNum.style.animation = '';
  audio.countdown(step === 2);
}

function finishCountdown() {
  els.overlayCountdown.classList.add('hidden');
  phase = 'playing';
  handLostFor = 0;
  gate.reset({ locked: false });
  audio.start();
}

function pauseGame(kind = 'user', customReason = '') {
  if (phase !== 'playing') return;
  pauseKind = kind;
  phase = 'paused';
  handLostFor = 0;
  handRegainFor = 0;
  pinching = false;
  gate.reset({ locked: true });
  if (kind === 'user') {
    hideGuide();
    els.pauseTitle.textContent = '且停一停';
    els.pauseReason.textContent = customReason || '倒计时、花苞与墨蜂都已停驻。';
    els.pauseScore.textContent = String(game.score);
    els.pauseTime.textContent = String(Math.max(0, Math.ceil(game.timeLeft)));
    els.overlayPause.classList.remove('hidden');
    audio.click();
  } else {
    hidePause();
    showGuide('hand');
  }
}

function resumeGame() {
  if (phase !== 'paused') return;
  hideAllOverlays();
  phase = 'playing';
  handLostFor = 0;
  handRegainFor = 0;
  pinching = false;
  gate.reset({ locked: true });
  audio.click();
}

function restartFromPause() {
  if (phase !== 'paused') return;
  audio.unlock();
  audio.click();
  beginRound();
}

function quitToResult() {
  if (phase !== 'paused') return;
  audio.click();
  game.endByUser();
  finishRound();
}

function returnHome() {
  stopCamera();
  resetRuntimeInput();
  gate.reset({ locked: true });
  hideAllOverlays();
  updateCoverBest();
  hideStartError();
  showScreen('cover');
  if (tracker && tracker.landmarker) {
    phase = 'ready';
    els.startBtn.disabled = false;
    els.startLabel.textContent = '开始游戏';
    setBootProgress(100, '研墨已成 · 可以开始', { done: true });
  } else {
    phase = 'error';
  }
  audio.click();
}

async function handleStartClick() {
  if (busy) return;
  if (phase !== 'ready') return;
  if (!tracker || !tracker.landmarker) {
    showStartError('手势模型尚未就绪，请点击「重新加载」后再试。');
    return;
  }
  busy = true;
  audio.unlock();
  if (audio.enabled) audio.click();
  hideStartError();
  els.startBtn.disabled = true;
  els.startLabel.textContent = '取景中…';
  phase = 'connecting';
  requestFullscreenSoft();

  try {
    await openCamera();
    beginRound();
  } catch (error) {
    console.warn('[墨荷] 摄像头启动失败：', error);
    stopCamera();
    phase = tracker && tracker.landmarker ? 'ready' : 'error';
    showScreen('cover');
    els.startBtn.disabled = !(tracker && tracker.landmarker);
    els.startLabel.textContent = '重新授权';
    showStartError(cameraErrorMessage(error));
  } finally {
    busy = false;
  }
}

async function againFromResult() {
  if (busy || phase !== 'result') return;
  busy = true;
  audio.unlock();
  audio.click();
  try {
    if (!stream || !stream.active) {
      await openCamera();
    } else if (els.video.paused) {
      await els.video.play().catch(() => {});
    }
    beginRound();
  } catch (error) {
    console.warn('[墨荷] 重开时摄像头不可用：', error);
    stopCamera();
    phase = 'ready';
    showScreen('cover');
    updateCoverBest();
    els.startBtn.disabled = false;
    els.startLabel.textContent = '重新授权';
    showStartError(cameraErrorMessage(error));
  } finally {
    busy = false;
  }
}

/* ------------------------------------------------------------------ */
/*  对局事件                                                           */
/* ------------------------------------------------------------------ */

function retriggerClass(el, className, duration) {
  el.classList.remove(className);
  void el.offsetWidth;
  el.classList.add(className);
  setTimeout(() => el.classList.remove(className), duration);
}

function processEvents(events) {
  if (!events || !events.length) return;
  gameRenderer.handleEvents(events);
  for (const ev of events) {
    if (ev.type === 'bloom') {
      audio.bloom(ev.combo, ev.source);
      retriggerClass(els.comboStat, 'bump', 360);
    } else if (ev.type === 'skill') {
      audio.skill();
      retriggerClass(els.skillGauge, 'just-fired', 540);
    } else if (ev.type === 'hit') {
      audio.hit();
      retriggerClass(els.gameCanvas, 'shake', 380);
    } else if (ev.type === 'combo-break') {
      retriggerClass(els.comboStat, 'breaking', 440);
    }
  }
}

/* ------------------------------------------------------------------ */
/*  主循环                                                             */
/* ------------------------------------------------------------------ */

function updateGame(dt, now, time) {
  let landmarks = null;
  let present = false;
  let synthetic = false;
  let ratio = Infinity;

  if (simulated) {
    present = true;
    synthetic = true;
    ratio = simulated.ratio;
    pointerX = clamp(simulated.x, 0, window.innerWidth);
    pointerY = clamp(simulated.y, 0, window.innerHeight);
  } else if (tracker && els.video.readyState >= 2) {
    landmarks = tracker.detect(els.video, now);
    if (landmarks) {
      present = true;
      const aspect = (els.video.videoWidth || 4) / (els.video.videoHeight || 3);
      ratio = computePinchRatio(landmarks, aspect);
      const pt = mapHandPoint(landmarks[LANDMARK.INDEX_TIP], window.innerWidth, window.innerHeight, true);
      pointerX = pt.x;
      pointerY = pt.y;
    }
  }

  lastLandmarks = landmarks;
  handPresent = present;
  if (present) lastHandSeen = now;

  let isPinchingNow = false;

  switch (phase) {
    case 'await-hand': {
      if (present) {
        handRegainFor += dt;
        if (handRegainFor >= 0.35) startCountdown();
      } else {
        handRegainFor = 0;
      }
      break;
    }
    case 'countdown': {
      countdownElapsed += dt;
      const step = Math.min(2, Math.floor(countdownElapsed / COUNTDOWN_STEP));
      if (step !== countdownStep) updateCountdownDisplay(step);
      if (countdownElapsed >= COUNTDOWN_STEP * 3) finishCountdown();
      break;
    }
    case 'playing': {
      if (present) {
        handLostFor = 0;
        const g = gate.update(ratio, now, true);
        isPinchingNow = g.pinching;
        const events = game.update(dt, {
          pointerActive: true,
          x: pointerX,
          y: pointerY,
          pinchEdge: g.triggered,
        });
        processEvents(events);
      } else {
        handLostFor += dt;
        gate.update(Infinity, now, false);
        const events = game.update(dt, { pointerActive: false, pinchEdge: false });
        processEvents(events);
        if (game.state === 'playing' && handLostFor >= game.cfg.handLostPause) {
          pauseGame('hand');
          break;
        }
      }
      gameRenderer.update(dt);
      if (game.state === 'dying') {
        phase = 'dying';
        dyingElapsed = 0;
        isPinchingNow = false;
        hideGuide();
        hidePause();
      } else if (game.state === 'over') {
        finishRound();
        return;
      }
      break;
    }
    case 'paused': {
      isPinchingNow = false;
      if (pauseKind === 'hand') {
        if (present) {
          handRegainFor += dt;
          if (handRegainFor >= 0.3) resumeGame();
        } else {
          handRegainFor = 0;
        }
      }
      break;
    }
    case 'dying': {
      dyingElapsed += dt;
      const events = game.update(dt, { pointerActive: false, pinchEdge: false });
      processEvents(events);
      gameRenderer.update(dt);
      if (game.state === 'over') {
        finishRound();
        return;
      }
      break;
    }
    default:
      break;
  }

  drawHandOverlay(lastLandmarks, present, now, ratio, isPinchingNow, synthetic);
  gameRenderer.render(game, time, { dt: phase === 'paused' ? 0 : dt, pinching: isPinchingNow });
  updateHud();
}

function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, Math.max(0, (now - lastFrame) / 1000));
  lastFrame = now;
  const time = now / 1000;

  if (GAME_PHASES.includes(phase)) {
    updateGame(dt, now, time);
    return;
  }
  if (phase !== 'result') coverScene.render(dt, time);
}

/* ------------------------------------------------------------------ */
/*  键盘与页面可见性                                                   */
/* ------------------------------------------------------------------ */

function handleKeydown(event) {
  const target = event.target;
  const isButton = target && (target.tagName === 'BUTTON' || target.tagName === 'INPUT' || target.tagName === 'TEXTAREA');
  if (event.code === 'Space' && !isButton) {
    if (phase === 'playing') {
      event.preventDefault();
      pauseGame('user');
    } else if (phase === 'paused' && pauseKind === 'user') {
      event.preventDefault();
      resumeGame();
    }
  } else if (event.code === 'Escape' && phase === 'paused' && pauseKind === 'user') {
    event.preventDefault();
    resumeGame();
  }
}

function handleVisibility() {
  if (document.hidden && phase === 'playing') {
    pauseGame('user', '页面切到后台，已为你暂停。');
  }
}

/* ------------------------------------------------------------------ */
/*  调试接口（仅 ?debug=1，自动化验收用）                              */
/* ------------------------------------------------------------------ */

function installDebugApi() {
  if (!debugMode) return;
  window.__inkLotusDebug = {
    getPhase: () => phase,
    setHand(x, y, pinch = false) {
      simulated = { x: Number(x), y: Number(y), ratio: pinch ? 0.2 : 0.8 };
    },
    clearHand() {
      simulated = null;
    },
    state() {
      return {
        phase,
        busy,
        simulated: Boolean(simulated),
        handPresent,
        pinching,
        delegate: tracker?.delegate || null,
        cameraActive: Boolean(stream && stream.active),
        score: game.score,
        combo: game.combo,
        maxCombo: game.maxCombo,
        timeLeft: game.timeLeft,
        dew: game.dew,
        bloomed: game.bloomed,
        skillsUsed: game.skillsUsed,
        skillCooldown: game.skillCooldown,
        buds: game.buds.map((b) => ({ x: b.x, y: b.y, progress: b.progress, hoverRadius: game.hoverRadius })),
        blooms: game.blooms.map((b) => ({ x: b.x, y: b.y, age: b.age })),
        wasps: game.wasps.map((w) => ({ x: w.x, y: w.y, emerge: w.emerge, stun: w.stun })),
        dragonfly: { x: game.dragonfly.x, y: game.dragonfly.y, vx: game.dragonfly.vx, vy: game.dragonfly.vy },
        pointer: { x: game.pointer.x, y: game.pointer.y, active: game.pointer.active },
        bounds: { ...game.bounds },
        best: readBest(),
      };
    },
    spawnWasp(x, y, emerge = 0) {
      const w = game.addWaspAt(Number(x), Number(y), { emerge: Number(emerge) || 0, stun: 0 });
      return { x: w.x, y: w.y };
    },
    setTimeLeft(seconds) {
      game.timeLeft = clamp(Number(seconds) || 0, 0, game.cfg.duration);
      // 调试接口同步已进行时间，保证墨蜂阶段、生成节奏与剩余时间一致
      game.elapsed = game.cfg.duration - game.timeLeft;
      return game.timeLeft;
    },
  };
}

/* ------------------------------------------------------------------ */
/*  初始化与事件绑定                                                   */
/* ------------------------------------------------------------------ */

function bindEvents() {
  els.startBtn.addEventListener('click', handleStartClick);
  els.retryCameraBtn.addEventListener('click', handleStartClick);
  els.bootRetryBtn.addEventListener('click', () => boot());
  els.coverSoundBtn.addEventListener('click', toggleSound);
  els.gameSoundBtn.addEventListener('click', toggleSound);
  els.fullscreenBtn.addEventListener('click', () => toggleFullscreen(true));

  els.pauseBtn.addEventListener('click', () => {
    if (phase === 'playing') pauseGame('user');
    else if (phase === 'paused' && pauseKind === 'user') resumeGame();
  });
  els.resumeBtn.addEventListener('click', resumeGame);
  els.restartBtn.addEventListener('click', restartFromPause);
  els.quitBtn.addEventListener('click', quitToResult);
  els.pauseHomeBtn.addEventListener('click', returnHome);
  els.againBtn.addEventListener('click', againFromResult);
  els.homeBtn.addEventListener('click', returnHome);

  window.addEventListener('resize', onWindowResize);
  window.addEventListener('orientationchange', onWindowResize);
  document.addEventListener('fullscreenchange', updateFullscreenUI);
  document.addEventListener('webkitfullscreenchange', updateFullscreenUI);
  document.addEventListener('visibilitychange', handleVisibility);
  window.addEventListener('keydown', handleKeydown);
}

function init() {
  audio.enabled = readSoundPref();
  applySoundUI();
  updateFullscreenUI();
  updateCoverBest();
  buildDewDrops();
  bindEvents();
  applyResize();
  installDebugApi();
  requestAnimationFrame(frame);
  boot();
}

init();
