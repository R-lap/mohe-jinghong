/**
 * 墨荷·惊鸿 —— 纯逻辑核心
 * 不依赖 DOM / Canvas，可在浏览器与 Node.js 中直接运行与测试。
 */

export const CONFIG = Object.freeze({
  duration: 60,
  maxDew: 3,
  maxBuds: 3,
  initialBuds: 3,
  chargeSeconds: 0.9,
  chargeDecay: 0.8,
  bloomAnim: 0.55,
  bloomLife: 3.4,
  bloomFade: 1.0,
  comboGrace: 6,
  baseScore: 10,
  comboBonus: 2,
  comboBonusCap: 9,
  skillCooldown: 6,
  skillRadius: 150,
  hazardStartAt: 8,
  hazardWarn: 1.1,
  maxWasps: 3,
  waspSpeedMin: 78,
  waspSpeedMax: 122,
  waspRadius: 15,
  waspStun: 2.0,
  invulnSeconds: 1.6,
  handLostPause: 2.5,
  dragonflyRadius: 17,
  deathDelay: 0.9,
  spawnGapMin: 0.35,
  spawnGapMax: 0.75,
});

export const RANKS = Object.freeze([
  { key: 'chujing', min: 600, title: '惊鸿', verse: '一池墨色因君动，满塘荷香入画来。' },
  { key: 'miaobi', min: 350, title: '妙笔', verse: '笔底生花皆有韵，指尖点水自成诗。' },
  { key: 'shenghua', min: 150, title: '生花', verse: '蜻蜓已知春意好，殷勤频上小荷尖。' },
  { key: 'churan', min: 0, title: '初染', verse: '墨未浓时花已醒，再来一局写清风。' },
]);

export const END_REASONS = Object.freeze({
  time: { title: '时辰已到', subtitle: '一池花开', seal: '收卷' },
  dew: { title: '清露散尽', subtitle: '墨蜂扰池', seal: '惜败' },
  quit: { title: '拂袖收笔', subtitle: '提前收卷', seal: '小憩' },
});

export function rankForScore(score) {
  return RANKS.find((rank) => score >= rank.min) || RANKS[RANKS.length - 1];
}

export function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

export function lerp(a, b, t) {
  return a + (b - a) * t;
}

export function dist(ax, ay, bx, by) {
  return Math.hypot(ax - bx, ay - by);
}

/** 可复现的伪随机数生成器（测试与背景纹理共用） */
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function random() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function normalizeRect(rect) {
  if (!rect) return null;
  const left = Math.min(rect.left, rect.right);
  const right = Math.max(rect.left, rect.right);
  const top = Math.min(rect.top, rect.bottom);
  const bottom = Math.max(rect.top, rect.bottom);
  if (![left, right, top, bottom].every(Number.isFinite)) return null;
  return { left, top, right, bottom };
}

const HUE_WEIGHTS = [0, 0, 0, 0, 0, 0, 1, 1, 1, 2]; // 朱砂为主，粉荷次之，月白点缀

export class InkLotusGame {
  constructor({ rng = Math.random, config = {} } = {}) {
    this.rng = rng;
    this.cfg = { ...CONFIG, ...config };
    this.width = 1280;
    this.height = 720;
    this.bounds = { left: 40, top: 110, right: 1240, bottom: 660 };
    this.blockedRects = [];
    this.hoverRadius = 56;
    this.skillRadius = this.cfg.skillRadius;
    this.events = [];
    this.state = 'idle';
    this._nextId = 1;
    this._resetState();
  }

  _resetState() {
    this.timeLeft = this.cfg.duration;
    this.elapsed = 0;
    this.score = 0;
    this.combo = 0;
    this.maxCombo = 0;
    this.comboTimer = 0;
    this.bloomed = 0;
    this.skillsUsed = 0;
    this.dew = this.cfg.maxDew;
    this.skillCooldown = 0;
    this.invuln = 0;
    this.dyingTimer = 0;
    this.ended = false;
    this.endReason = null;
    this.dragonfly = { x: this.width / 2, y: this.height / 2, vx: 0, vy: 0 };
    this.pointer = { x: this.width / 2, y: this.height / 2, active: false };
    this.buds = [];
    this.blooms = [];
    this.wasps = [];
    this.ripples = [];
    this.waspTimer = 0.5;
    this.spawnTimer = this._nextSpawnDelay();
    this.events = [];
    this._nextId = 1;
  }

  setViewport(width, height, { bounds, blockedRects } = {}) {
    const oldW = this.width;
    const oldH = this.height;
    const w = Math.max(320, Number(width) || 320);
    const h = Math.max(320, Number(height) || 320);
    const sx = oldW > 0 ? w / oldW : 1;
    const sy = oldH > 0 ? h / oldH : 1;
    this.width = w;
    this.height = h;

    const short = Math.min(w, h);
    this.hoverRadius = Math.round(clamp(short * 0.078, 46, 68));
    this.skillRadius = Math.round(clamp(short * 0.208, 132, 190));

    const pad = 28;
    const fallback = {
      left: pad + 10,
      top: Math.min(h * 0.28, 150),
      right: w - pad - 10,
      bottom: h - Math.max(64, h * 0.1),
    };
    if (fallback.bottom - fallback.top < 180) {
      fallback.top = Math.max(80, h * 0.2);
      fallback.bottom = h - 48;
    }
    this.bounds = bounds
      ? {
          left: Math.max(12, bounds.left),
          top: Math.max(40, bounds.top),
          right: Math.min(w - 12, bounds.right),
          bottom: Math.min(h - 12, bounds.bottom),
        }
      : fallback;
    if (this.bounds.right - this.bounds.left < 120) {
      this.bounds.left = Math.min(this.bounds.left, w * 0.18);
      this.bounds.right = Math.max(this.bounds.right, w * 0.82);
    }
    if (this.bounds.bottom - this.bounds.top < 140) {
      this.bounds.top = Math.min(this.bounds.top, h * 0.32);
      this.bounds.bottom = Math.max(this.bounds.bottom, h - 64);
    }
    this.blockedRects = Array.isArray(blockedRects)
      ? blockedRects.map(normalizeRect).filter(Boolean)
      : [];

    const old = { oldW, oldH };
    if (old.oldW > 0 && old.oldH > 0 && this.state !== 'idle') {
      const scalePoint = (p) => {
        p.x = clamp(p.x * sx, 16, w - 16);
        p.y = clamp(p.y * sy, 16, h - 16);
      };
      for (const bud of this.buds) scalePoint(bud);
      for (const bloom of this.blooms) scalePoint(bloom);
      for (const wasp of this.wasps) scalePoint(wasp);
      for (const ripple of this.ripples) scalePoint(ripple);
      scalePoint(this.dragonfly);
      scalePoint(this.pointer);
      this.dragonfly.vx = 0;
      this.dragonfly.vy = 0;
    } else {
      this.dragonfly.x = w / 2;
      this.dragonfly.y = h / 2;
      this.pointer.x = w / 2;
      this.pointer.y = h / 2;
    }
  }

  resize(width, height, options = {}) {
    this.setViewport(width, height, options);
    this._clampEntitiesToPlayfield();
  }

  _clampEntitiesToPlayfield() {
    const { left, top, right, bottom } = this.bounds;
    const clampBud = (b) => {
      b.x = clamp(b.x, left, right);
      b.y = clamp(b.y, top, bottom);
    };
    this.buds.forEach(clampBud);
    this.blooms.forEach(clampBud);
    for (const wasp of this.wasps) {
      wasp.x = clamp(wasp.x, 16, this.width - 16);
      wasp.y = clamp(wasp.y, 60, this.height - 16);
    }
    this.dragonfly.x = clamp(this.dragonfly.x, 18, this.width - 18);
    this.dragonfly.y = clamp(this.dragonfly.y, 18, this.height - 18);
    this.pointer.x = clamp(this.pointer.x, 0, this.width);
    this.pointer.y = clamp(this.pointer.y, 0, this.height);
  }

  /** 开始新的一局（保留视口、禁入区与随机源） */
  reset() {
    this.skillRadius = Math.round(clamp(Math.min(this.width, this.height) * 0.208, 132, 190));
    this.hoverRadius = Math.round(clamp(Math.min(this.width, this.height) * 0.078, 46, 68));
    this._resetState();
    this.state = 'playing';
    for (let i = 0; i < this.cfg.initialBuds; i += 1) this._spawnBud();
    this.spawnTimer = this._fieldSpawnGap();
    return this;
  }

  _fieldSpawnGap() {
    const r = this.rng;
    return lerp(this.cfg.spawnGapMin, this.cfg.spawnGapMax, r());
  }

  _nextSpawnDelay() {
    const progress = clamp(this.elapsed / this.cfg.duration, 0, 1);
    return lerp(1.55, 0.95, progress) + this.rng() * 0.3 + 0.55;
  }

  _waspCap() {
    if (this.elapsed < this.cfg.hazardStartAt) return 0;
    return Math.min(this.cfg.maxWasps, 1 + Math.floor((this.elapsed - this.cfg.hazardStartAt) / 14));
  }

  _waspSpeed() {
    const t = clamp((this.elapsed - this.cfg.hazardStartAt) / (this.cfg.duration - this.cfg.hazardStartAt), 0, 1);
    return lerp(this.cfg.waspSpeedMin, this.cfg.waspSpeedMax, t);
  }

  _spawnBud() {
    const { left, top, right, bottom } = this.bounds;
    const sep = this.hoverRadius * 2 + 8;
    const avoidR = Math.max(128, this.hoverRadius + 78);
    const pad = this.hoverRadius * 0.8;
    let chosen = null;
    for (let attempt = 0; attempt < 48; attempt += 1) {
      const x = left + this.rng() * Math.max(1, right - left);
      const y = top + this.rng() * Math.max(1, bottom - top);
      if (dist(x, y, this.dragonfly.x, this.dragonfly.y) < avoidR) continue;
      if (this.buds.some((b) => dist(x, y, b.x, b.y) < sep)) continue;
      if (this.wasps.some((w) => w.emerge <= 0 && dist(x, y, w.x, w.y) < 96)) continue;
      const covered = this.blockedRects.some(
        (r) => x > r.left - pad && x < r.right + pad && y > r.top - pad && y < r.bottom + pad,
      );
      if (covered) continue;
      chosen = { x, y };
      break;
    }
    if (!chosen) {
      chosen = {
        x: left + this.rng() * Math.max(1, right - left),
        y: top + this.rng() * Math.max(1, bottom - top),
      };
    }
    const bud = {
      id: this._nextId++,
      x: chosen.x,
      y: chosen.y,
      radius: 27 + this.rng() * 6,
      progress: 0,
      hover: false,
      seed: this.rng(),
      hue: HUE_WEIGHTS[Math.floor(this.rng() * HUE_WEIGHTS.length) % HUE_WEIGHTS.length],
      sway: this.rng() * Math.PI * 2,
    };
    this.buds.push(bud);
    return bud;
  }

  _spawnWasp() {
    const m = 30;
    const topMin = Math.max(64, this.bounds.top - 36);
    let chosen = null;
    for (let attempt = 0; attempt < 30; attempt += 1) {
      const side = Math.floor(this.rng() * 4) % 4;
      let x;
      let y;
      if (side === 0) {
        x = m;
        y = topMin + this.rng() * Math.max(1, this.height - topMin - m);
      } else if (side === 1) {
        x = this.width - m;
        y = topMin + this.rng() * Math.max(1, this.height - topMin - m);
      } else if (side === 2) {
        x = m + this.rng() * Math.max(1, this.width - 2 * m);
        y = topMin;
      } else {
        x = m + this.rng() * Math.max(1, this.width - 2 * m);
        y = this.height - m;
      }
      if (dist(x, y, this.dragonfly.x, this.dragonfly.y) < Math.max(250, Math.min(this.width, this.height) * 0.36)) continue;
      chosen = { x, y };
      break;
    }
    if (!chosen) chosen = { x: m, y: topMin };
    return this.addWaspAt(chosen.x, chosen.y);
  }

  /** 在指定位置生成墨蜂（生成预警/眩晕时间可配置，供测试与内部生成使用） */
  addWaspAt(x, y, { emerge = this.cfg.hazardWarn, stun = 0 } = {}) {
    const wasp = {
      id: this._nextId++,
      x,
      y,
      vx: 0,
      vy: 0,
      emerge,
      stun,
      seed: this.rng(),
      radius: this.cfg.waspRadius,
    };
    this.wasps.push(wasp);
    return wasp;
  }

  _bloomBud(bud, source, order = 0) {
    this.combo += 1;
    if (this.combo > this.maxCombo) this.maxCombo = this.combo;
    this.comboTimer = this.cfg.comboGrace;
    const bonusSteps = Math.min(this.combo - 1, this.cfg.comboBonusCap);
    const points = this.cfg.baseScore + this.cfg.comboBonus * bonusSteps;
    this.score += points;
    this.bloomed += 1;
    this.blooms.push({
      id: bud.id,
      x: bud.x,
      y: bud.y,
      radius: bud.radius,
      hue: bud.hue,
      seed: bud.seed,
      age: order > 0 ? -order * 0.09 : 0,
      life: this.cfg.bloomLife,
      points,
      combo: this.combo,
      source,
    });
    this.ripples.push({
      x: bud.x,
      y: bud.y,
      radius: this.hoverRadius * 1.55,
      age: 0,
      duration: 0.85,
      kind: 'bloom',
    });
    this.events.push({
      type: 'bloom',
      x: bud.x,
      y: bud.y,
      points,
      combo: this.combo,
      source,
      hue: bud.hue,
    });
    return points;
  }

  /** 触发“点水”。冷却中或不在进行中返回 false。 */
  triggerSkill() {
    if (this.state !== 'playing' || this.skillCooldown > 0) return false;
    const { x, y } = this.dragonfly;
    this.skillCooldown = this.cfg.skillCooldown;
    this.skillsUsed += 1;
    this.ripples.push({
      x,
      y,
      radius: this.skillRadius,
      age: 0,
      duration: 0.95,
      kind: 'skill',
    });
    this.events.push({ type: 'skill', x, y, radius: this.skillRadius });

    const targets = this.buds
      .map((bud) => ({ bud, d: dist(bud.x, bud.y, x, y) }))
      .filter((item) => item.d <= this.skillRadius)
      .sort((a, b) => a.d - b.d);
    targets.forEach((item, index) => {
      const idx = this.buds.indexOf(item.bud);
      if (idx === -1) return;
      this.buds.splice(idx, 1);
      this._bloomBud(item.bud, 'skill', index);
    });
    return true;
  }

  endByUser() {
    if (this.state !== 'playing') return false;
    this._finish('quit');
    return true;
  }

  _finish(reason) {
    if (this.state === 'over') return;
    this.state = 'over';
    this.ended = true;
    this.endReason = reason;
    this.events.push({ type: 'end', reason });
  }

  _updatePointer(dt, input) {
    const d = this.dragonfly;
    const p = this.pointer;
    const margin = 18;
    const active = Boolean(input && input.pointerActive && Number.isFinite(input.x) && Number.isFinite(input.y));
    if (active) {
      const tx = clamp(input.x, margin, this.width - margin);
      const ty = clamp(input.y, margin, this.height - margin);
      p.active = true;
      p.x = tx;
      p.y = ty;
      if (dt > 0) {
        const k = 1 - Math.exp(-13 * dt);
        const nx = d.x + (tx - d.x) * k;
        const ny = d.y + (ty - d.y) * k;
        d.vx = (nx - d.x) / dt;
        d.vy = (ny - d.y) / dt;
        d.x = nx;
        d.y = ny;
      }
    } else {
      p.active = false;
      if (dt > 0) {
        const damp = Math.exp(-3.2 * dt);
        d.vx *= damp;
        d.vy *= damp;
        d.x += d.vx * dt;
        d.y += d.vy * dt;
      }
    }
    d.x = clamp(d.x, margin, this.width - margin);
    d.y = clamp(d.y, margin, this.height - margin);
  }

  _updateBuds(dt) {
    const decaying = this.pointer.active;
    for (let i = this.buds.length - 1; i >= 0; i -= 1) {
      const bud = this.buds[i];
      bud.sway += dt * 1.4;
      const near = this.pointer.active && dist(bud.x, bud.y, this.dragonfly.x, this.dragonfly.y) <= this.hoverRadius;
      bud.hover = near;
      if (near) {
        bud.progress = Math.min(1, bud.progress + dt / this.cfg.chargeSeconds);
      } else if (decaying) {
        bud.progress = Math.max(0, bud.progress - dt * this.cfg.chargeDecay);
      }
      if (bud.progress >= 1) {
        this.buds.splice(i, 1);
        this._bloomBud(bud, 'hover');
      }
    }
  }

  _updateBlooms(dt) {
    for (let i = this.blooms.length - 1; i >= 0; i -= 1) {
      this.blooms[i].age += dt;
      if (this.blooms[i].age > this.blooms[i].life) this.blooms.splice(i, 1);
    }
    for (let i = this.ripples.length - 1; i >= 0; i -= 1) {
      const ripple = this.ripples[i];
      ripple.age += dt;
      if (ripple.age >= ripple.duration) this.ripples.splice(i, 1);
    }
  }

  _updateCombo(dt) {
    if (this.combo <= 0) return;
    this.comboTimer -= dt;
    if (this.comboTimer <= 0) {
      this.combo = 0;
      this.comboTimer = 0;
      this.events.push({ type: 'combo-break', reason: 'timeout' });
    }
  }

  _updateWasps(dt) {
    if (this.elapsed < this.cfg.hazardStartAt) return;
    const cap = this._waspCap();
    if (this.wasps.length < cap) {
      this.waspTimer -= dt;
      if (this.waspTimer <= 0) {
        this._spawnWasp();
        this.waspTimer = lerp(7.2, 4.8, clamp(this.elapsed / this.cfg.duration, 0, 1));
      }
    }

    const d = this.dragonfly;
    const speed = this._waspSpeed();
    const topLimit = Math.max(60, this.bounds.top - 36);
    for (const wasp of this.wasps) {
      if (wasp.emerge > 0) {
        wasp.emerge = Math.max(0, wasp.emerge - dt);
        continue;
      }
      if (wasp.stun > 0) {
        wasp.stun = Math.max(0, wasp.stun - dt);
        wasp.x += wasp.vx * dt;
        wasp.y += wasp.vy * dt;
        const damp = Math.exp(-2.4 * dt);
        wasp.vx *= damp;
        wasp.vy *= damp;
        wasp.x = clamp(wasp.x, 14, this.width - 14);
        wasp.y = clamp(wasp.y, topLimit, this.height - 14);
        continue;
      }
      let dx = d.x - wasp.x;
      let dy = d.y - wasp.y;
      let len = Math.hypot(dx, dy);
      if (len < 0.001) {
        dx = 1;
        dy = 0;
        len = 1;
      }
      const nx = dx / len;
      const ny = dy / len;
      const weave = Math.sin(this.elapsed * 3.1 + wasp.seed * 9.7) * 22;
      const desiredVx = nx * speed - ny * weave;
      const desiredVy = ny * speed + nx * weave;
      const turn = 1 - Math.exp(-2.1 * dt);
      wasp.vx += (desiredVx - wasp.vx) * turn;
      wasp.vy += (desiredVy - wasp.vy) * turn;
      wasp.x += wasp.vx * dt;
      wasp.y += wasp.vy * dt;
      wasp.x = clamp(wasp.x, 14, this.width - 14);
      wasp.y = clamp(wasp.y, topLimit, this.height - 14);

      if (this.invuln <= 0 && dist(wasp.x, wasp.y, d.x, d.y) < wasp.radius + this.cfg.dragonflyRadius) {
        wasp.stun = this.cfg.waspStun;
        wasp.vx = -nx * 230;
        wasp.vy = -ny * 230;
        wasp.x = clamp(wasp.x - nx * 8, 14, this.width - 14);
        wasp.y = clamp(wasp.y - ny * 8, topLimit, this.height - 14);
        this.dew = Math.max(0, this.dew - 1);
        this.combo = 0;
        this.comboTimer = 0;
        this.invuln = this.cfg.invulnSeconds;
        this.ripples.push({ x: d.x, y: d.y, radius: 96, age: 0, duration: 0.6, kind: 'hit' });
        this.events.push({ type: 'hit', x: d.x, y: d.y, dew: this.dew });
        if (this.dew <= 0) {
          this.state = 'dying';
          this.dyingTimer = this.cfg.deathDelay;
          this.events.push({ type: 'dying' });
          break;
        }
      }
    }
  }

  /**
   * 推进一帧。
   * @param {number} dt 秒
   * @param {{pointerActive?: boolean, x?: number, y?: number, pinchEdge?: boolean}} input
   * @returns {Array<object>} 本帧产生的事件
   */
  update(dt, input = {}) {
    this.events = [];
    if (!Number.isFinite(dt) || dt <= 0) return this.events;

    if (this.state === 'dying') {
      this.dyingTimer -= dt;
      this._updateBlooms(dt);
      if (this.invuln > 0) this.invuln = Math.max(0, this.invuln - dt);
      if (this.dyingTimer <= 0) this._finish('dew');
      return this.events;
    }
    if (this.state !== 'playing') return this.events;

    this.elapsed += dt;
    this.timeLeft = Math.max(0, this.timeLeft - dt);
    if (this.invuln > 0) this.invuln = Math.max(0, this.invuln - dt);
    if (this.skillCooldown > 0) this.skillCooldown = Math.max(0, this.skillCooldown - dt);

    this._updatePointer(dt, input);
    if (input && input.pinchEdge) this.triggerSkill();
    this._updateBuds(dt);
    this._updateBlooms(dt);
    this._updateCombo(dt);
    this._updateWasps(dt);

    if (this.state === 'playing') {
      if (this.buds.length < this.cfg.maxBuds) {
        this.spawnTimer -= dt;
        if (this.spawnTimer <= 0) {
          this._spawnBud();
          this.spawnTimer = this._nextSpawnDelay();
        }
      } else {
        this.spawnTimer = Math.max(this.spawnTimer, this.cfg.spawnGapMin + this.rng() * (this.cfg.spawnGapMax - this.cfg.spawnGapMin));
      }
      if (this.timeLeft <= 0) this._finish('time');
    }
    return this.events;
  }

  getResult() {
    return {
      reason: this.endReason,
      score: this.score,
      bloomed: this.bloomed,
      maxCombo: this.maxCombo,
      skillsUsed: this.skillsUsed,
      dew: this.dew,
      timeLeft: this.timeLeft,
    };
  }

  get skillCooldownRatio() {
    return clamp(this.skillCooldown / this.cfg.skillCooldown, 0, 1);
  }
}
