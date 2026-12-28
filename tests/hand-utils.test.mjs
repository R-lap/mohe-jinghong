import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computePinchRatio,
  mapHandPoint,
  getPinchPoints,
  GestureGate,
  HAND_CONNECTIONS,
  LANDMARK,
} from '../js/hand-utils.js';

/** 构造一副简化手：wrist(0,0)、食指根(0.2,0)、中指根(0.4,0)，手掌尺度按 1:1 宽高比计算为 0.3 */
function makeHand({ indexTip, thumbTip, aspect = 1, scale = 1 }) {
  const landmarks = Array.from({ length: 21 }, () => ({ x: 0, y: 0 }));
  landmarks[LANDMARK.WRIST] = { x: 0, y: 0 };
  landmarks[LANDMARK.INDEX_MCP] = { x: (0.3 * scale) / aspect, y: 0 };
  landmarks[LANDMARK.MIDDLE_MCP] = { x: (0.3 * scale) / aspect, y: 0 };
  landmarks[LANDMARK.INDEX_TIP] = { x: indexTip.x / aspect, y: indexTip.y };
  landmarks[LANDMARK.THUMB_TIP] = { x: thumbTip.x / aspect, y: thumbTip.y };
  return landmarks;
}

test('骨骼连接表覆盖 MediaPipe 21 个关键点的标准连线', () => {
  assert.equal(HAND_CONNECTIONS.length, 21);
  const touched = new Set(HAND_CONNECTIONS.flat());
  for (let i = 0; i < 21; i += 1) assert.ok(touched.has(i), `关键点 ${i} 应至少出现在一条连线中`);
  const hasEdge = (x, y) => HAND_CONNECTIONS.some(([a, b]) => (a === x && b === y) || (a === y && b === x));
  assert.ok(hasEdge(4, 3));
  assert.ok(hasEdge(7, 8));
});

test('computePinchRatio：捏紧时比例小，张开时比例大，且与摄像头宽高比无关', () => {
  const pinched = makeHand({ thumbTip: { x: 0.41, y: 0 }, indexTip: { x: 0.41, y: 0.05 } });
  assert.ok(Math.abs(computePinchRatio(pinched, 1) - 1 / 6) < 1e-9);

  const pinched43 = makeHand({ thumbTip: { x: 0.41, y: 0 }, indexTip: { x: 0.41, y: 0.05 }, aspect: 4 / 3 });
  assert.ok(Math.abs(computePinchRatio(pinched43, 4 / 3) - 1 / 6) < 1e-9, '同样的实际距离在 4:3 画面下应得到同一比例');

  const open = makeHand({ thumbTip: { x: 0.1, y: 0.08 }, indexTip: { x: 0.7, y: 0.08 } });
  const openRatio = computePinchRatio(open, 1);
  assert.ok(openRatio > 1.5);
  assert.ok(openRatio > computePinchRatio(pinched, 1) * 5);

  assert.equal(computePinchRatio(null, 1), Infinity);
  assert.equal(computePinchRatio([], 1), Infinity);
  const degenerate = Array.from({ length: 21 }, () => ({ x: 0.5, y: 0.5 }));
  assert.equal(computePinchRatio(degenerate, 1), Infinity, '手掌尺度为 0 时不能产生捏合');
});

test('computePinchRatio 使用归一化坐标时，手离镜头远近不影响判定', () => {
  // 手靠近镜头：手掌尺度与指尖间距同比放大 1.5 倍，捏合比例应保持一致
  const far = makeHand({ thumbTip: { x: 0.41, y: 0 }, indexTip: { x: 0.41, y: 0.05 }, scale: 1 });
  const near = makeHand({ thumbTip: { x: 0.615, y: 0 }, indexTip: { x: 0.615, y: 0.075 }, scale: 1.5 });
  assert.ok(Math.abs(computePinchRatio(near, 1) - computePinchRatio(far, 1)) < 1e-9);
});

test('mapHandPoint 与 getPinchPoints：镜像后“手往右、画面往右”', () => {
  const p = mapHandPoint({ x: 0.2, y: 0.3 }, 1000, 500, true);
  assert.deepEqual(p, { x: 800, y: 150 });
  const raw = mapHandPoint({ x: 0.2, y: 0.3 }, 1000, 500, false);
  assert.deepEqual(raw, { x: 200, y: 150 });

  const landmarks = Array.from({ length: 21 }, () => ({ x: 0.5, y: 0.5 }));
  landmarks[LANDMARK.THUMB_TIP] = { x: 0.4, y: 0.5 };
  landmarks[LANDMARK.INDEX_TIP] = { x: 0.7, y: 0.25 };
  const pts = getPinchPoints(landmarks, 640, 480, true);
  assert.ok(Math.abs(pts.thumb.x - 384) < 1e-9 && Math.abs(pts.thumb.y - 240) < 1e-9);
  assert.ok(Math.abs(pts.index.x - 192) < 1e-9 && Math.abs(pts.index.y - 120) < 1e-9);
});

test('GestureGate：需保持 70ms 才触发一次，按住期间不连发', () => {
  const gate = new GestureGate();
  assert.deepEqual(gate.update(0.6, 0), { pinching: false, triggered: false });
  assert.deepEqual(gate.update(0.2, 100), { pinching: false, triggered: false });
  assert.deepEqual(gate.update(0.2, 160), { pinching: false, triggered: false });
  assert.deepEqual(gate.update(0.2, 169), { pinching: false, triggered: false });
  assert.deepEqual(gate.update(0.2, 170), { pinching: true, triggered: true });
  assert.deepEqual(gate.update(0.2, 200), { pinching: true, triggered: false });
  assert.deepEqual(gate.update(0.15, 300), { pinching: true, triggered: false }, '一直捏着不能重复触发');
});

test('GestureGate：滞回释放，抖动不连发，松开后才能再次触发', () => {
  const gate = new GestureGate();
  gate.update(0.2, 0);
  assert.equal(gate.update(0.2, 70).triggered, true);

  // 比例落在 enter(0.3) 与 exit(0.42) 之间：既不算松开，也不能再次触发
  assert.deepEqual(gate.update(0.36, 100), { pinching: true, triggered: false });
  assert.deepEqual(gate.update(0.36, 400), { pinching: true, triggered: false });

  // 超过 exit 但未满 releaseMs：仍在捏合状态
  assert.equal(gate.update(0.5, 500).pinching, true);
  assert.equal(gate.update(0.5, 540).pinching, true);
  const released = gate.update(0.5, 550);
  assert.deepEqual(released, { pinching: false, triggered: false });

  // 刚越过 exit 一点又捏回去：不应触发
  assert.equal(gate.update(0.2, 560).triggered, false);
  assert.equal(gate.update(0.2, 630).triggered, true);
});

test('GestureGate：手离开画面会复位；锁定状态必须先松开再捏才能触发', () => {
  const gate = new GestureGate();
  gate.update(0.2, 0);
  gate.update(0.2, 70);
  assert.equal(gate.update(Infinity, 100, false).pinching, false);
  assert.deepEqual(gate.update(0.2, 110), { pinching: false, triggered: false });
  assert.equal(gate.update(0.2, 180).triggered, true, '手回到画面后需重新保持 70ms');

  // 暂停恢复：即使手一直捏着，也不应触发
  gate.reset({ locked: true });
  for (let t = 1000; t <= 1500; t += 50) {
    assert.deepEqual(gate.update(0.2, t), { pinching: false, triggered: false }, '未松开前锁定期间不得触发');
  }
  // 松开（> exit 持续 50ms）后解锁
  gate.update(0.6, 1600);
  assert.deepEqual(gate.update(0.6, 1650), { pinching: false, triggered: false });
  assert.equal(gate.locked, false);
  // 解锁后再捏，需重新保持 70ms
  assert.equal(gate.update(0.2, 1700).triggered, false);
  assert.equal(gate.update(0.2, 1770).triggered, true);
});

test('GestureGate：锁定状态下若手离开再回来且仍捏着，仍保持锁定', () => {
  const gate = new GestureGate();
  gate.reset({ locked: true });
  gate.update(Infinity, 100, false);
  assert.equal(gate.locked, true);
  assert.equal(gate.update(0.2, 200).triggered, false);
  assert.equal(gate.update(0.2, 600).triggered, false);
  gate.update(0.8, 700);
  gate.update(0.8, 750);
  assert.equal(gate.locked, false);
});
