import test from 'node:test';
import assert from 'node:assert/strict';
import {
  InkLotusGame,
  CONFIG,
  rankForScore,
  END_REASONS,
  mulberry32,
  clamp,
  lerp,
  dist,
} from '../js/game-core.js';

const BOUNDS = { left: 40, top: 130, right: 1160, bottom: 700 };
const BLOCKED = [{ left: 20, top: 90, right: 270, bottom: 300 }];

function makeGame(seed = 12345) {
  const rng = mulberry32(seed);
  const game = new InkLotusGame({ rng });
  game.resize(1200, 760, { bounds: BOUNDS, blockedRects: BLOCKED });
  game.reset();
  return game;
}

function board(game, x = 600, y = 400) {
  game.buds.length = 0;
  game.blooms.length = 0;
  game.wasps.length = 0;
  game.spawnTimer = 9999;
  game.dragonfly.x = x;
  game.dragonfly.y = y;
  game.dragonfly.vx = 0;
  game.dragonfly.vy = 0;
  game.pointer.active = false;
}

function addBud(game, x, y, extra = {}) {
  const bud = { id: 9000 + game.buds.length, x, y, radius: 30, progress: 0, hover: false, seed: 0.2, hue: 0, sway: 0, ...extra };
  game.buds.push(bud);
  return bud;
}

function runFor(game, seconds, input, step = 0.016) {
  const events = [];
  let left = seconds;
  while (left > 1e-9) {
    const dt = Math.min(step, left);
    events.push(...game.update(dt, input));
    left -= dt;
  }
  return events;
}

test('工具函数与评级阈值符合需求文档', () => {
  assert.equal(clamp(5, 0, 3), 3);
  assert.equal(lerp(10, 20, 0.25), 12.5);
  assert.equal(dist(0, 0, 3, 4), 5);
  assert.equal(CONFIG.duration, 60);
  assert.equal(CONFIG.skillCooldown, 6);
  assert.equal(CONFIG.maxDew, 3);

  assert.equal(rankForScore(0).title, '初染');
  assert.equal(rankForScore(149).title, '初染');
  assert.equal(rankForScore(150).title, '生花');
  assert.equal(rankForScore(349).title, '生花');
  assert.equal(rankForScore(350).title, '妙笔');
  assert.equal(rankForScore(599).title, '妙笔');
  assert.equal(rankForScore(600).title, '惊鸿');
  assert.equal(rankForScore(9999).title, '惊鸿');
  assert.deepEqual(Object.keys(END_REASONS).sort(), ['dew', 'quit', 'time']);
});

test('reset 生成 60 秒对局、三滴清露与三个不越界不遮挡的花苞', () => {
  const game = makeGame(42);
  assert.equal(game.state, 'playing');
  assert.equal(game.timeLeft, 60);
  assert.equal(game.score, 0);
  assert.equal(game.combo, 0);
  assert.equal(game.dew, 3);
  assert.equal(game.skillCooldown, 0);
  assert.equal(game.buds.length, 3);
  assert.equal(game.wasps.length, 0);

  const pad = game.hoverRadius * 0.8;
  for (const bud of game.buds) {
    assert.ok(bud.x >= BOUNDS.left && bud.x <= BOUNDS.right);
    assert.ok(bud.y >= BOUNDS.top && bud.y <= BOUNDS.bottom);
    assert.ok(bud.x > BLOCKED[0].right + pad || bud.y > BLOCKED[0].bottom + pad, '花苞不能落在摄像头预览遮挡区');
    assert.ok(dist(bud.x, bud.y, game.dragonfly.x, game.dragonfly.y) >= 128, '花苞不能生成在蜻蜓脚下');
  }
  for (let i = 0; i < game.buds.length; i += 1) {
    for (let j = i + 1; j < game.buds.length; j += 1) {
      assert.ok(dist(game.buds[i].x, game.buds[i].y, game.buds[j].x, game.buds[j].y) >= game.hoverRadius * 2 + 8);
    }
  }
});

test('悬停 0.9 秒催开花苞：+10 分、连击累加，移开后蓄势回落', () => {
  const game = makeGame();
  board(game, 500, 400);
  const bud = addBud(game, 500, 400);
  const events = runFor(game, 0.8, { pointerActive: true, x: 500, y: 400 });
  assert.equal(events.filter((e) => e.type === 'bloom').length, 0, '不足 0.9 秒不应绽放');
  assert.ok(bud.progress > 0.8 && bud.progress < 1);

  // 先移开，蓄势应回落
  runFor(game, 0.25, { pointerActive: true, x: 100, y: 600 });
  assert.ok(bud.progress < 0.85, `移开后蓄势应回落，实际 ${bud.progress}`);
  assert.equal(game.bloomed, 0);

  // 回到花苞上补足蓄势
  game.dragonfly.x = 500;
  game.dragonfly.y = 400;
  game.dragonfly.vx = 0;
  game.dragonfly.vy = 0;
  const complete = runFor(game, 0.6, { pointerActive: true, x: 500, y: 400 });
  const bloom = complete.find((e) => e.type === 'bloom');
  assert.ok(bloom, '应产生 bloom 事件');
  assert.equal(bloom.points, 10);
  assert.equal(bloom.combo, 1);
  assert.equal(bloom.source, 'hover');
  assert.equal(game.score, 10);
  assert.equal(game.combo, 1);
  assert.equal(game.bloomed, 1);
  assert.equal(game.maxCombo, 1);
  assert.equal(game.buds.length, 0);
  assert.equal(game.blooms.length, 1);
  assert.equal(game.blooms[0].age >= 0, true);
});

test('连击计分逐次递增并在 +28 封顶，6 秒未续则清零', () => {
  const game = makeGame();
  board(game, 600, 400);
  game.invuln = 999; // 避免后面的墨蜂测试干扰连击
  const gains = [];
  for (let i = 0; i < 12; i += 1) {
    game.spawnTimer = 9999;
    addBud(game, 600, 400);
    const events = runFor(game, 0.99, { pointerActive: true, x: 600, y: 400 });
    const bloom = events.find((e) => e.type === 'bloom');
    assert.ok(bloom, `第 ${i + 1} 朵应绽放`);
    gains.push({ points: bloom.points, combo: bloom.combo });
  }
  assert.deepEqual(
    gains.map((g) => g.points),
    [10, 12, 14, 16, 18, 20, 22, 24, 26, 28, 28, 28],
  );
  assert.equal(gains[11].combo, 12);
  assert.equal(game.combo, 12);
  assert.equal(game.maxCombo, 12);
  assert.equal(game.score, 246);
  assert.equal(game.bloomed, 12);

  // 连击超时
  game.comboTimer = 0.1;
  const events = runFor(game, 0.2, { pointerActive: true, x: 100, y: 650 });
  assert.ok(events.some((e) => e.type === 'combo-break' && e.reason === 'timeout'));
  assert.equal(game.combo, 0);
  assert.equal(game.maxCombo, 12, '最高连击不应被清零');
});

test('点水只催开半径内的花苞，冷却 6 秒期间无法再次触发', () => {
  const game = makeGame();
  board(game, 600, 400);
  game.invuln = 999;
  addBud(game, 650, 400); // 距 50
  addBud(game, 545, 450); // 距约 74
  addBud(game, 980, 400); // 距 380，在半径外

  assert.equal(game.skillRadius, 158);
  assert.equal(game.triggerSkill(), true);
  assert.equal(game.skillCooldown, 6);
  assert.equal(game.skillsUsed, 1);
  assert.equal(game.bloomed, 2);
  assert.equal(game.buds.length, 1, '半径外的花苞应保留');
  assert.equal(game.buds[0].x, 980);
  assert.equal(game.combo, 2);
  assert.equal(game.score, 22);
  assert.equal(game.skillCooldownRatio, 1);
  assert.equal(game.blooms[0].source, 'skill');
  assert.equal(game.blooms[0].age, 0);
  assert.ok(game.blooms[1].age < 0, '多个花苞依次错峰绽放');
  assert.equal(game.triggerSkill(), false, '冷却中再次触发应无效');
  assert.equal(game.skillsUsed, 1);
  assert.equal(game.skillCooldown, 6);

  // 冷却还剩 0.2 秒时仍不可用
  runFor(game, 5.8, { pointerActive: true, x: 600, y: 400 });
  assert.ok(game.skillCooldown > 0.19 && game.skillCooldown < 0.21);
  assert.equal(game.triggerSkill(), false);

  // 冷却结束后可再次触发；远处的花苞仍在半径外，因此本次不会新增绽放
  runFor(game, 0.25, { pointerActive: true, x: 600, y: 400 });
  assert.equal(game.skillCooldown, 0);
  assert.equal(game.triggerSkill(), true);
  assert.equal(game.skillsUsed, 2);
  assert.equal(game.bloomed, 2);
  assert.equal(game.buds.length, 1);
  assert.equal(game.score, 22);
  assert.equal(game.skillCooldown, 6);
});

test('点水在范围内没有花苞时也会进入冷却，并产生涟漪与事件', () => {
  const game = makeGame();
  board(game, 600, 400);
  const events = game.update(0.016, { pointerActive: true, x: 600, y: 400, pinchEdge: true });
  assert.ok(events.some((e) => e.type === 'skill'));
  assert.equal(game.skillsUsed, 1);
  assert.equal(game.skillCooldown > 5.9, true);
  assert.equal(game.bloomed, 0);
  assert.equal(game.triggerSkill(), false);
  // 非 playing 状态不可触发
  game.skillCooldown = 0;
  game.state = 'over';
  assert.equal(game.triggerSkill(), false);
});

test('墨蜂触碰：扣清露、断连击、进入无敌；墨蜂被震退眩晕', () => {
  const game = makeGame();
  board(game, 600, 400);
  game.elapsed = 20;
  game.combo = 5;
  game.comboTimer = 4;
  game.maxCombo = 5;
  const wasp = game.addWaspAt(600, 400, { emerge: 0 });

  const first = game.update(0.016, { pointerActive: true, x: 600, y: 400 });
  assert.ok(first.some((e) => e.type === 'hit'));
  assert.equal(game.dew, 2);
  assert.equal(game.combo, 0);
  assert.equal(game.maxCombo, 5);
  assert.ok(game.invuln > 1.5);
  assert.ok(wasp.stun > 1.9, '墨蜂应被震退并眩晕');
  assert.ok(dist(wasp.x, wasp.y, 600, 400) > 0);

  // 无敌期间即使墨蜂再次贴上也不扣清露
  wasp.x = 600;
  wasp.y = 400;
  wasp.stun = 0;
  wasp.emerge = 0;
  game.update(0.016, { pointerActive: true, x: 600, y: 400 });
  assert.equal(game.dew, 2);
  assert.equal(game.state, 'playing');

  // 无敌结束后第三次受击：清露 2 → 1，游戏继续
  game.invuln = 0;
  wasp.x = 600;
  wasp.y = 400;
  wasp.stun = 0;
  wasp.vx = 0;
  wasp.vy = 0;
  const third = game.update(0.016, { pointerActive: true, x: 600, y: 400 });
  assert.ok(third.some((e) => e.type === 'hit' && e.dew === 1));
  assert.equal(game.dew, 1);
  assert.equal(game.state, 'playing');

  // 第四次受击：清露归零进入 dying
  game.invuln = 0;
  wasp.x = 600;
  wasp.y = 400;
  wasp.stun = 0;
  wasp.vx = 0;
  wasp.vy = 0;
  const fourth = game.update(0.016, { pointerActive: true, x: 600, y: 400 });
  assert.ok(fourth.some((e) => e.type === 'hit' && e.dew === 0));
  assert.ok(fourth.some((e) => e.type === 'dying'));
  assert.equal(game.dew, 0);
  assert.equal(game.state, 'dying');

  const during = game.update(0.5, {});
  assert.equal(game.state, 'dying');
  assert.equal(during.some((e) => e.type === 'end'), false);
  const after = game.update(0.5, {});
  assert.ok(after.some((e) => e.type === 'end' && e.reason === 'dew'));
  assert.equal(game.state, 'over');
  assert.equal(game.getResult().reason, 'dew');
  assert.equal(game.getResult().dew, 0);
});

test('墨蜂在第 8 秒后才生成，出现前有墨晕预警，场上数量不超过上限', () => {
  const game = makeGame();
  board(game, 600, 400);
  game.elapsed = 7.8;
  for (let i = 0; i < 10; i += 1) game.update(0.016, { pointerActive: true, x: 600, y: 400 });
  assert.equal(game.wasps.length, 0, '第 8 秒之前不应有墨蜂');

  runFor(game, 1.2, { pointerActive: true, x: 600, y: 400 });
  assert.equal(game.wasps.length, 1);
  assert.ok(game.wasps[0].emerge > 0, '新生成的墨蜂应处于墨晕预警阶段');

  // 生成预警期间不应移动
  const fresh = makeGame(99);
  board(fresh, 600, 400);
  fresh.elapsed = 8.1;
  const wasp = fresh.addWaspAt(350, 400, { emerge: 1.1 });
  for (let i = 0; i < 30; i += 1) fresh.update(0.016, { pointerActive: true, x: 600, y: 400 });
  assert.equal(fresh.wasps.length, 1);
  assert.equal(wasp.x, 350);
  assert.equal(wasp.y, 400);
  assert.ok(wasp.emerge > 0.5 && wasp.emerge < 0.7);
  assert.equal(fresh.dew, 3);

  // 墨蜂在预警结束后会追击并最终触碰静止的蜻蜓
  wasp.emerge = 0;
  fresh.invuln = 0;
  runFor(fresh, 6, { pointerActive: true, x: 600, y: 400 });
  assert.ok(fresh.dew < 3, '墨蜂预警结束后应能追上静止的蜻蜓');
});

test('时间归零以“时辰已到”结束；主动收卷以“提前收卷”结束；结束后不再更新', () => {
  const game = makeGame();
  board(game, 600, 400);
  const events = game.update(60.01, { pointerActive: false });
  assert.ok(events.some((e) => e.type === 'end' && e.reason === 'time'));
  assert.equal(game.state, 'over');
  assert.equal(game.timeLeft, 0);
  assert.equal(game.getResult().reason, 'time');
  const frozen = game.update(1, { pointerActive: true, x: 600, y: 400 });
  assert.equal(frozen.length, 0);
  assert.equal(game.score, 0);

  const other = makeGame();
  board(other, 600, 400);
  assert.equal(other.endByUser(), true);
  assert.equal(other.state, 'over');
  assert.equal(other.getResult().reason, 'quit');
  assert.equal(other.endByUser(), false);
});

test('对局中自动补充花苞：数量不超过 3，始终位于场地内且避开遮挡与蜻蜓', () => {
  const game = makeGame(7);
  board(game, 40, 130);
  game.spawnTimer = 0.2;
  for (let i = 0; i < 260; i += 1) {
    game.update(0.05, { pointerActive: true, x: 40, y: 130 });
    game.invuln = 5; // 隔离墨蜂碰撞，只验证花苞生成规则
  }
  assert.equal(game.buds.length, CONFIG.maxBuds);
  const pad = game.hoverRadius * 0.8;
  for (const bud of game.buds) {
    assert.ok(bud.x >= BOUNDS.left - 1e-6 && bud.x <= BOUNDS.right + 1e-6);
    assert.ok(bud.y >= BOUNDS.top - 1e-6 && bud.y <= BOUNDS.bottom + 1e-6);
    assert.ok(bud.x > BLOCKED[0].right + pad || bud.y > BLOCKED[0].bottom + pad);
    assert.ok(dist(bud.x, bud.y, 40, 130) >= 127, '新花苞不能贴着蜻蜓生成');
  }
  assert.ok(game.elapsed > 12.9);
  assert.ok(game.wasps.length >= 1, '第 8 秒后场上有墨蜂');
  assert.ok(game.wasps.length <= CONFIG.maxWasps);
});

test('视口变化时按比例缩放并夹紧实体，不重置分数与状态', () => {
  const game = makeGame();
  board(game, 600, 400);
  addBud(game, 1100, 680);
  addBud(game, 400, 300);
  game.score = 77;
  game.combo = 3;
  game.timeLeft = 33;
  game.elapsed = 20;
  game.blooms.push({ id: 1, x: 1150, y: 690, radius: 30, hue: 0, seed: 0.1, age: 0.5, life: 3.4, points: 10, combo: 1, source: 'hover' });
  game.addWaspAt(1000, 600, { emerge: 0 });

  game.resize(700, 520, { bounds: { left: 20, top: 120, right: 680, bottom: 470 }, blockedRects: [] });
  assert.equal(game.width, 700);
  assert.equal(game.height, 520);
  assert.equal(game.score, 77);
  assert.equal(game.combo, 3);
  assert.equal(game.timeLeft, 33);
  for (const entity of [...game.buds, ...game.blooms]) {
    assert.ok(entity.x >= 20 && entity.x <= 680);
    assert.ok(entity.y >= 120 && entity.y <= 470);
  }
  assert.ok(game.wasps[0].x <= 686 && game.wasps[0].y <= 506);
  assert.ok(game.dragonfly.x >= 18 && game.dragonfly.x <= 682);
  assert.equal(game.hoverRadius, Math.round(clamp(520 * 0.078, 46, 68)));
  assert.equal(game.skillRadius, Math.round(clamp(520 * 0.208, 132, 190)));
});
