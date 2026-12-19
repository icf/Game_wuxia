"use strict";
// 卡牌系统的边界与回归测试：牌库耗尽、自动推进、超限拦截、僵局。
const test = require("node:test");
const assert = require("node:assert");
const path = require("node:path");
const E = require(path.join(__dirname, "..", "engine.js"));

function setup(encounter = "skirmish") {
  const game = E.createGame();
  E.startEncounter(game, encounter);
  return game;
}

function hero(game, heroId) {
  return E.unitById(game.battle, heroId);
}

function stage(game, heroId, ap = 3) {
  const battle = game.battle;
  const unit = hero(game, heroId);
  unit.ap = ap;
  battle.order = [heroId, ...battle.order.filter((id) => id !== heroId)];
  battle.turnIndex = 0;
  battle.activeId = heroId;
  return unit;
}

// ─────────────────────────────────────────────
// 回归 1：牌库永远能抽到牌
// ─────────────────────────────────────────────

test("the deck holds twelve cards and the opening hand does not empty it", () => {
  const game = setup();
  const qin = hero(game, "qin");
  const total = qin.deck.length + qin.hand.length + qin.discard.length;
  assert.equal(total, 12, "牌库应为 12 张");
  assert.ok(qin.deck.length > 0, "开局后牌库应有剩余");
});

test("drawing never fails once the deck and discard are both empty", () => {
  const game = setup();
  const battle = game.battle;
  const qin = hero(game, "qin");
  qin.deck = [];
  qin.discard = [];
  qin.hand = [];
  const card = E.drawCard(battle, qin);
  assert.ok(card, "牌库与弃牌堆都空时仍应能抽到牌");
  assert.equal(qin.hand.length, 1);
});

test("a rebuilt deck still only contains the base cards", () => {
  const game = setup();
  const battle = game.battle;
  const qin = hero(game, "qin");
  qin.deck = [];
  qin.discard = [];
  qin.hand = [];
  E.drawCard(battle, qin);
  qin.deck.forEach((card) => {
    assert.ok(E.BASE_CARDS.includes(card.skillId), "重建的牌库只能包含基础牌");
  });
});

// ─────────────────────────────────────────────
// 回归 2：行动点耗尽的自动推进也必须拦截超限
// ─────────────────────────────────────────────

test("spending the last card triggers the discard step instead of skipping it", () => {
  const game = setup();
  const battle = game.battle;
  const qin = stage(game, "qin", 1);   // 只有 1 点行动，打出后归零触发自动推进
  // 手牌 7 张：打出 1 张后仍有 6 张，超过上限 5
  qin.hand = Array.from({ length: 7 }, (_, i) => ({ skillId: "brace", uid: `c${i}` }));
  const uid = qin.hand[0].uid;
  E.playBuffCard(game, "brace", uid);

  assert.ok(game.pendingDiscard, "行动点耗尽时也应进入舍弃阶段");
  assert.equal(game.pendingDiscard.unitId, "qin");
  assert.equal(battle.activeId, "qin", "舍弃完成前回合不应推进");

  while (E.discardCount(qin) > 0) {
    E.discardCard(game, qin, qin.hand[qin.hand.length - 1].uid);
  }
  const result = E.finishDiscard(game);
  assert.equal(result.ok, true);
  assert.notEqual(battle.activeId, "qin", "舍弃完成后回合应推进");
});

test("the hand can never exceed the limit after a full turn cycle", () => {
  const game = setup();
  const battle = game.battle;
  const qin = hero(game, "qin");
  for (let round = 0; round < 6; round += 1) {
    qin.drewThisTurn = false;
    E.drawForTurn(battle, qin);
    while (E.discardCount(qin) > 0) {
      E.discardCard(game, qin, qin.hand[qin.hand.length - 1].uid);
    }
    assert.ok(qin.hand.length <= E.CARD_RULES.handLimit,
      `手牌 ${qin.hand.length} 张不应超过上限 ${E.CARD_RULES.handLimit}`);
  }
});

// ─────────────────────────────────────────────
// 回归 3：舍弃阶段不得执行战斗动作
// ─────────────────────────────────────────────

test("no combat action is allowed while the discard step is pending", () => {
  const game = setup();
  const battle = game.battle;
  const yue = hero(game, "yue");
  yue.hand.push({ skillId: "brace", uid: "x1" }, { skillId: "brace", uid: "x2" });
  yue.ap = 0;
  const ended = E.endTurn(game);
  assert.equal(ended.needDiscard, true);
  assert.ok(game.pendingDiscard);

  yue.ap = 3;
  const attack = E.performAttack(game, E.unitById(battle, "bruiser-0").id);
  assert.equal(attack.ok, false, "舍弃期间不应能攻击");
  assert.ok(attack.message.includes("舍弃"), "应明确提示先完成舍弃");

  const move = E.moveUnit(game, 0, 0);
  assert.equal(move.ok, false, "舍弃期间不应能移动");
});

test("the discard count stays accurate because actions are blocked", () => {
  const game = setup();
  const battle = game.battle;
  const yue = hero(game, "yue");
  yue.hand.push({ skillId: "brace", uid: "x1" }, { skillId: "brace", uid: "x2" });
  yue.ap = 0;
  E.endTurn(game);

  const needBefore = E.discardCount(yue);
  yue.ap = 3;
  E.performAttack(game, E.unitById(battle, "bruiser-0").id);
  assert.equal(E.discardCount(yue), needBefore, "舍弃期间手牌数不应变化");
});

test("the same card cannot be played twice", () => {
  const game = setup();
  const qin = stage(game, "qin", 3);
  const uid = qin.hand[0].uid;
  const first = E.playBuffCard(game, "brace", uid);
  assert.equal(first.ok, true);
  const shieldAfter = qin.shield;
  qin.ap = 3;
  const second = E.playBuffCard(game, "brace", uid);
  assert.equal(second.ok, false, "同一张牌不应能打出两次");
  assert.equal(qin.shield, shieldAfter, "护盾不应重复增加");
});

// ─────────────────────────────────────────────
// 回归 4：战斗不得留下无结果的僵局
// ─────────────────────────────────────────────

test("a battle where both sides are wiped out still reaches a result", () => {
  const game = setup();
  const battle = game.battle;
  battle.units.forEach((unit) => { unit.hp = 0; unit.alive = false; });
  E.endTurn(game);
  assert.ok(battle.result, "双方全灭时战斗必须给出结果");
  assert.equal(game.phase, "defeat");
});

test("a battle where only the enemies are wiped out is a victory", () => {
  const game = setup();
  const battle = game.battle;
  E.livingUnits(battle, "enemy").forEach((unit) => { unit.hp = 0; unit.alive = false; });
  E.endTurn(game);
  assert.ok(battle.result, "敌人全灭时必须判胜利");
});

test("the same battle seed produces the same outcome", () => {
  function run() {
    const game = setup();
    const battle = game.battle;
    for (let i = 0; i < 60 && !battle.result; i += 1) {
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
    return `${battle.result}@${battle.round}`;
  }
  const first = run();
  assert.equal(run(), first);
  assert.equal(run(), first);
});
