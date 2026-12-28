/**
 * 手部关键点工具（纯函数，可独立测试）
 * 坐标约定：MediaPipe 归一化坐标，x 向右、y 向下，原点在摄像头画面左上角。
 */

export const LANDMARK = Object.freeze({
  WRIST: 0,
  THUMB_TIP: 4,
  INDEX_MCP: 5,
  INDEX_TIP: 8,
  MIDDLE_MCP: 9,
});

/** MediaPipe Hands 标准 21 点骨骼连接 */
export const HAND_CONNECTIONS = Object.freeze([
  [0, 1], [1, 2], [2, 3], [3, 4],
  [0, 5], [5, 6], [6, 7], [7, 8],
  [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16],
  [13, 17], [17, 18], [18, 19], [19, 20],
  [0, 17],
]);

function distance(a, b, aspect) {
  return Math.hypot((a.x - b.x) * aspect, a.y - b.y);
}

/**
 * 捏合比例 = 拇指尖到食指尖的距离 / 手掌尺度。
 * 与手离镜头远近无关；越小表示捏得越紧。
 * @param {Array<{x:number,y:number}>} landmarks 21 个关键点
 * @param {number} aspect 摄像头画面的宽高比（宽 / 高）
 */
export function computePinchRatio(landmarks, aspect = 4 / 3) {
  if (!Array.isArray(landmarks) || landmarks.length < 21) return Infinity;
  const safeAspect = Number.isFinite(aspect) && aspect > 0 ? aspect : 4 / 3;
  const scale = (distance(landmarks[0], landmarks[5], safeAspect) + distance(landmarks[0], landmarks[9], safeAspect)) / 2;
  if (!(scale > 1e-5)) return Infinity;
  return distance(landmarks[LANDMARK.THUMB_TIP], landmarks[LANDMARK.INDEX_TIP], safeAspect) / scale;
}

/**
 * 把归一化关键点映射到显示区域；mirror=true 时做水平镜像。
 */
export function mapHandPoint(point, width, height, mirror = true) {
  return {
    x: (mirror ? 1 - point.x : point.x) * width,
    y: point.y * height,
  };
}

/** 拇指与食指指尖在显示区域中的位置 */
export function getPinchPoints(landmarks, width, height, mirror = true) {
  return {
    thumb: mapHandPoint(landmarks[LANDMARK.THUMB_TIP], width, height, mirror),
    index: mapHandPoint(landmarks[LANDMARK.INDEX_TIP], width, height, mirror),
  };
}

/**
 * 捏合手势判定器：
 * - 比例低于 enter 且持续 holdMs 才触发一次；
 * - 比例高于 exit 且持续 releaseMs 后才允许下一次触发（滞回防抖）；
 * - 手离开画面时重置，恢复后不会误触发。
 */
export class GestureGate {
  constructor({ enter = 0.3, exit = 0.42, holdMs = 70, releaseMs = 50 } = {}) {
    this.enter = enter;
    this.exit = exit;
    this.holdMs = holdMs;
    this.releaseMs = releaseMs;
    this.reset();
  }

  /**
   * @param {{locked?: boolean}} options locked=true 时（暂停恢复后）必须先松开手指，
   *   回到 exit 阈值以上，才重新允许触发，避免暂停期间一直捏着导致恢复瞬间误放技能。
   */
  reset({ locked = false } = {}) {
    this.pinching = false;
    this.enterSince = null;
    this.releaseSince = null;
    this.locked = locked;
    this.unlockSince = null;
    this.lastRatio = Infinity;
  }

  /**
   * @param {number} ratio 当前捏合比例
   * @param {number} now 单调时间（毫秒）
   * @param {boolean} present 当前帧是否检测到手
   * @returns {{pinching: boolean, triggered: boolean}}
   */
  update(ratio, now, present = true) {
    if (!present || !Number.isFinite(ratio)) {
      // 手离开画面：清空捏合状态，但保留“需先松开”的锁定直到手回来
      const wasLocked = this.locked;
      this.pinching = false;
      this.enterSince = null;
      this.releaseSince = null;
      this.unlockSince = null;
      this.locked = wasLocked;
      return { pinching: false, triggered: false };
    }
    this.lastRatio = ratio;
    let triggered = false;

    if (this.locked) {
      if (ratio > this.exit) {
        if (this.unlockSince === null) this.unlockSince = now;
        if (now - this.unlockSince >= this.releaseMs) {
          this.locked = false;
          this.unlockSince = null;
        }
      } else {
        this.unlockSince = null;
      }
      return { pinching: false, triggered: false };
    }

    if (!this.pinching) {
      this.releaseSince = null;
      if (ratio < this.enter) {
        if (this.enterSince === null) this.enterSince = now;
        if (now - this.enterSince >= this.holdMs) {
          this.pinching = true;
          this.enterSince = null;
          triggered = true;
        }
      } else {
        this.enterSince = null;
      }
    } else {
      this.enterSince = null;
      if (ratio > this.exit) {
        if (this.releaseSince === null) this.releaseSince = now;
        if (now - this.releaseSince >= this.releaseMs) {
          this.pinching = false;
          this.releaseSince = null;
        }
      } else {
        this.releaseSince = null;
      }
    }
    return { pinching: this.pinching, triggered };
  }
}
