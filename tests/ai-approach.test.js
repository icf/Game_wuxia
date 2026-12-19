"use strict";
// 敌方 AI 走位回归测试
// 曾经的 bug：评分函数用「减去惩罚」但按升序排序，导致敌人系统性地远离目标，
// 永远靠不上玩家，战斗陷入僵局（76 回合零伤害）。
const test = require("node:test");
const assert = require("node:assert");
const path = require("node:path");
const E = require(path.join(__dirname, "..", "engine.js"));

function setup(encounter = "skirmish") {
  const game = E.createGame();
  E.startEncounter(game, encounter);
  return game;
}

// 推进若干步，让敌人获得行动机会
function advance(game, steps) {
  const battle = game.battle;
  for (let i = 0; i < steps; i += 1) {
    if (battle.result) break;
    const actor = E.activeUnit(battle);
    if (!actor) break;
    if (game.pendingDiscard) {
      const holder = E.unitById(battle, game.pendingDiscard.unitId);
      while (holder && E.discardCount(holder) > 0) {
        E.discardCard(game, holder, holder.hand[holder.hand.length - 1].uid);
      }
      E.finishDiscard(game);
      continue;
    }
    if (actor.team === "hero") E.endTurn(game);
  }
}

test("a melee enemy closes the distance to its target", () => {
  const game = setup();
  const battle = game.battle;
  const bruiser = E.unitById(battle, "bruiser-0");
  const qin = E.unitById(battle, "qin");
  const before = E.distance(bruiser, qin);
  advance(game, 12);
  const after = E.distance(bruiser, qin);
  assert.ok(after < before, `刀手应逼近秦砚，距离 ${before} → ${after}`);
  assert.ok(after <= 2, `刀手应贴到攻击距离内，实际距离 ${after}`);
});

test("a melee enemy reaches its target and lands an attack", () => {
  const game = setup();
  const battle = game.battle;
  advance(game, 20);
  const qin = E.unitById(battle, "qin");
  assert.ok(qin.hp < qin.maxHp || !qin.alive,
    "敌人贴近后应当能造成伤害（之前 76 回合零伤害）");
});

test("a ranged enemy keeps its distance while still approaching", () => {
  const game = setup();
  const battle = game.battle;
  const archer = E.unitById(battle, "archer-1");
  const qin = E.unitById(battle, "qin");
  const before = E.distance(archer, qin);
  advance(game, 16);
  const after = E.distance(archer, qin);
  assert.ok(after < before, `弩手应向目标靠拢以获得射界，距离 ${before} → ${after}`);
  assert.ok(after >= 2, `弩手不应贴脸，实际距离 ${after}`);
});

test("enemies make progress instead of stalling in an endless loop", () => {
  // 修复前的回归：敌人原地不动，战斗 76 回合仍未分胜负
  const game = setup();
  const battle = game.battle;
  const before = battle.round;
  advance(game, 40);
  assert.ok(battle.result, "推进 40 步后战斗应当分出结果，而不是僵持");
  assert.ok(battle.round - before < 40, "回合数不应异常膨胀");
});

test("every encounter can reach a conclusion", () => {
  ["skirmish", "ambush", "captain", "boss"].forEach((encounter) => {
    const game = setup(encounter);
    const battle = game.battle;
    advance(game, 120);
    assert.ok(battle.result, `${encounter} 关卡应当能分出结果，实际回合 ${battle.round}`);
    assert.ok(battle.round <= 40, `${encounter} 关卡回合数 ${battle.round} 过多，可能仍在僵持`);
  });
});

test("enemies do not walk away from the hero they are chasing", () => {
  const game = setup();
  const battle = game.battle;
  const bruiser = E.unitById(battle, "bruiser-0");
  const qin = E.unitById(battle, "qin");
  let previous = E.distance(bruiser, qin);
  for (let i = 0; i < 10; i += 1) {
    advance(game, 3);
    const current = E.distance(bruiser, qin);
    assert.ok(current <= previous + 1,
      `刀手不应明显远离目标，距离 ${previous} → ${current}`);
    previous = current;
  }
});
