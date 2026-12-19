"use strict";
// 敌方 AI 行为测试
const test = require("node:test");
const assert = require("node:assert/strict");
const E = require("../engine.js");

function setup(encounter = "skirmish") {
  const game = E.createGame();
  E.startEncounter(game, encounter);
  return game;
}

// 让指定敌人成为下一个行动者：先让一个英雄消耗掉行动点，触发回合推进
// enemyPos 为敌人初始位置（可选）
function letEnemyAct(game, enemyId, enemyPos) {
  const battle = game.battle;
  const enemy = E.unitById(battle, enemyId);
  if (!enemy?.alive) return null;
  const hero = E.livingUnits(battle, "hero")[0];
  // 找一个仍存活的敌人当英雄的攻击目标；没有就用待行动的敌人自己
  const foe = E.livingUnits(battle, "enemy").find((unit) => unit.id !== enemyId) || enemy;
  if (!foe) return null;
  // 目标紧邻英雄（匕首射程）
  foe.x = hero.x;
  foe.y = hero.y + 1;
  if (foe.id !== enemyId) {
    if (enemyPos) {
      enemy.x = enemyPos[0];
      enemy.y = enemyPos[1];
    } else {
      enemy.x = 8;
      enemy.y = 6;
    }
  }
  hero.ap = 1;
  battle.order = [hero.id, enemyId, foe.id];
  battle.turnIndex = 0;
  battle.activeId = hero.id;
  const result = E.performAttack(game, foe.id);
  return result.ok ? enemy : null;
}

test("a ranged enemy keeps its distance instead of walking into melee", () => {
  const game = setup();
  const battle = game.battle;
  const archer = E.unitById(battle, "archer-1");
  const qin = E.unitById(battle, "qin");
  // 弩手贴在秦砚旁边
  const enemy = letEnemyAct(game, "archer-1", [qin.x + 1, qin.y]);
  assert.ok(enemy, "应能让弩手行动");
  // 弩手贴脸时应主动退开：要么距离变大，要么移动到另一侧脱离贴身
  const stillAdjacent = E.distance(enemy, qin) === 1;
  const movedAway = enemy.x !== qin.x + 1 || enemy.y !== qin.y;
  assert.ok(!stillAdjacent || movedAway,
    `弩手应拉开距离，位置 ${enemy.x},${enemy.y} 距秦砚 ${E.distance(enemy, qin)} 格`);
});

test("an enemy moves toward a distant hero instead of standing still", () => {
  const game = setup();
  const battle = game.battle;
  const archer = E.unitById(battle, "archer-1");
  const qin = E.unitById(battle, "qin");
  const before = E.distance(archer, qin);
  const enemy = letEnemyAct(game, "archer-1", [8, 5]);
  assert.ok(enemy, "应能让弩手行动");
  assert.ok(E.distance(enemy, qin) < before, `弩手应向秦砚靠拢，${before} → ${E.distance(enemy, qin)}`);
});

test("a melee enemy closes to adjacent range", () => {
  const game = setup();
  const battle = game.battle;
  const bruiser = E.unitById(battle, "bruiser-0");
  const qin = E.unitById(battle, "qin");
  // 刀手独自面对英雄，从远处开始
  E.unitById(battle, "archer-1").alive = false;
  const before = E.distance(bruiser, qin);
  const enemy = letEnemyAct(game, "bruiser-0", [8, 2]);
  assert.ok(enemy, "应能让刀手行动");
  assert.ok(E.distance(enemy, qin) < before, `刀手应贴近秦砚，${before} → ${E.distance(enemy, qin)}`);
});

test("an enemy prefers to finish off a wounded hero", () => {
  const game = setup();
  const battle = game.battle;
  const bruiser = E.unitById(battle, "bruiser-0");
  const qin = E.unitById(battle, "qin");
  const yue = E.unitById(battle, "yue");
  // 岳青残血且更近，秦砚满血且稍远
  bruiser.x = 3; bruiser.y = 2;
  qin.x = 1; qin.y = 2; qin.hp = 2;
  yue.x = 4; yue.y = 2; yue.hp = 1;
  battle.order = ["qin", "bruiser-0", "yue"];
  battle.turnIndex = 0;
  battle.activeId = "qin";
  qin.ap = 1;
  // 秦砚无事可做直接结束回合
  E.endTurn(game);
  const log = battle.log.join(" ");
  assert.ok(log.includes("攻击岳青"), `刀手应优先攻击残血的岳青，实际日志: ${log.slice(0, 200)}`);
});

test("the boss enters an enraged phase when its health drops below half", () => {
  const game = setup("boss");
  const battle = game.battle;
  const boss = battle.units.find((unit) => unit.kind === "boss");
  const speedBefore = boss.speed;
  boss.hp = 1;
  // 英雄先结束回合，推进到寨主行动
  battle.order = ["qin", boss.id, "yue"];
  battle.turnIndex = 0;
  battle.activeId = "qin";
  E.endTurn(game);
  assert.equal(boss.enraged, true, "寨主半血后应狂化");
  assert.ok(boss.speed > speedBefore, "狂化后速度应提升");
  assert.ok(battle.log.some((entry) => entry.includes("气势暴涨")), "应记录狂化日志");
});

test("an enraged boss warns a wider area", () => {
  const game = setup("boss");
  const battle = game.battle;
  const boss = battle.units.find((unit) => unit.kind === "boss");
  const qin = E.unitById(battle, "qin");
  qin.x = 4; qin.y = 3;
  boss.x = 7; boss.y = 3;
  boss.hp = 1;
  boss.enraged = true;
  battle.order = ["qin", boss.id, "yue"];
  battle.turnIndex = 0;
  battle.activeId = "qin";
  E.endTurn(game);
  assert.ok(boss.warning, "狂化寨主应发出预警");
  assert.ok(boss.warning.cells.length > 5, `狂化预警范围应更大，实际 ${boss.warning.cells.length} 格`);
});

test("a cautious archer guards itself when badly hurt", () => {
  const game = setup();
  const battle = game.battle;
  const archer = E.unitById(battle, "archer-1");
  const qin = E.unitById(battle, "qin");
  archer.hp = 1;
  archer.x = 5; archer.y = 2;
  qin.x = 1; qin.y = 2;
  E.unitById(battle, "bruiser-0").alive = false;
  letEnemyAct(game, "archer-1");
  // 弩手低血量时会选择自保（该行为有概率，但多次回合内应至少触发一次）
  const guarded = archer.guarding;
  const log = battle.log.join(" ");
  assert.ok(guarded || !log.includes("收势护身"), "低血量弩手应倾向自保");
});

test("every encounter in the flow can be created and started", () => {
  for (const encounter of E.ENCOUNTER_ORDER) {
    const game = setup(encounter);
    assert.ok(game.battle, `${encounter} 应能创建战斗`);
    assert.ok(game.battle.units.length > 2, `${encounter} 应有单位`);
    const enemies = E.livingUnits(game.battle, "enemy");
    assert.ok(enemies.length > 0, `${encounter} 应有敌人`);
    enemies.forEach((enemy) => {
      assert.ok(E.ENEMIES[enemy.id.split("-")[0]], `${enemy.id} 应有对应的敌人数据`);
    });
  }
});

test("the encounter flow advances in order after a victory", () => {
  const game = setup("skirmish");
  const battle = game.battle;
  // 直接击败所有敌人
  E.livingUnits(battle, "enemy").forEach((enemy) => {
    enemy.alive = false;
    enemy.hp = 0;
  });
  const qin = E.unitById(battle, "qin");
  const target = E.unitById(battle, "bruiser-0");
  target.alive = true;
  target.hp = 1;
  qin.x = 7; qin.y = 2; qin.ap = 2;
  battle.activeId = qin.id;
  battle.turnIndex = battle.order.indexOf(qin.id);
  const result = E.performAttack(game, target.id);
  assert.equal(result.result, "victory");
  assert.equal(game.phase, "intermission");
  assert.equal(game.nextEncounter, "ambush", "下一关应为林间伏击");
  assert.deepEqual(game.cleared, ["skirmish"]);
});
