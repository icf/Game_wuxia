"use strict";
// 卡牌系统测试：牌库固定 12 张（6 防御 + 6 重击），抽牌、手牌上限、舍弃流程。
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

// 让指定英雄成为当前行动者
function stage(game, heroId, ap = 3) {
  const battle = game.battle;
  const unit = hero(game, heroId);
  unit.ap = ap;
  battle.order = [heroId, ...battle.order.filter((id) => id !== heroId)];
  battle.turnIndex = 0;
  battle.activeId = heroId;
  return unit;
}

// ═══════════════════════════════════════════════
//  牌库与开局
// ═══════════════════════════════════════════════

test("each hero draws five cards at the start", () => {
  const game = setup();
  E.HEROES.forEach((heroDef) => {
    const unit = hero(game, heroDef.id);
    const expected = unit.drewThisTurn
      ? E.CARD_RULES.openingHand + E.CARD_RULES.drawPerTurn
      : E.CARD_RULES.openingHand;
    assert.equal(unit.hand.length, expected,
      `${heroDef.name} 开局应抽 ${expected} 张`);
  });
});

test("the deck contains only the two base cards", () => {
  const game = setup();
  const unit = hero(game, "qin");
  const all = [...unit.deck, ...unit.hand, ...unit.discard];
  all.forEach((card) => {
    assert.ok(E.BASE_CARDS.includes(card.skillId),
      `牌库不应含有 ${card.skillId}`);
  });
});

test("the card rules match the agreed numbers", () => {
  assert.equal(E.CARD_RULES.openingHand, 5, "开局抽 5 张");
  assert.equal(E.CARD_RULES.drawPerTurn, 1, "每回合抽 1 张");
  assert.equal(E.CARD_RULES.handLimit, 5, "手牌上限 5 张");
  assert.equal(E.CARD_RULES.copiesPerBaseCard, 6, "每种基础牌 6 张");
  assert.equal(E.BASE_CARDS.length * E.CARD_RULES.copiesPerBaseCard, 12, "牌库共 12 张");
});

test("each base card costs one action point", () => {
  E.BASE_CARDS.forEach((id) => {
    assert.equal(E.SKILLS[id].cost, 1, `${E.SKILLS[id].name} 应消耗 1 点行动点`);
  });
});

// ═══════════════════════════════════════════════
//  回合抽牌
// ═══════════════════════════════════════════════

test("a hero draws one card at the start of their turn", () => {
  const game = setup();
  const unit = hero(game, "qin");
  unit.drewThisTurn = false;
  const before = unit.hand.length;
  const card = E.drawForTurn(game.battle, unit);
  assert.ok(card, "应抽到一张牌");
  assert.equal(unit.hand.length, before + 1);
});

test("a hero only draws once per turn", () => {
  const game = setup();
  const unit = hero(game, "qin");
  unit.drewThisTurn = false;
  E.drawForTurn(game.battle, unit);
  const after = unit.hand.length;
  const second = E.drawForTurn(game.battle, unit);
  assert.equal(second, null, "同一回合不应再抽");
  assert.equal(unit.hand.length, after);
});

// ═══════════════════════════════════════════════
//  手牌上限与舍弃
// ═══════════════════════════════════════════════

test("the hand limit is five cards", () => {
  const game = setup();
  const unit = hero(game, "qin");
  assert.equal(E.handOverLimit(unit), false);
  unit.hand.push({ skillId: "brace", uid: "x" }, { skillId: "brace", uid: "y" });
  assert.equal(E.handOverLimit(unit), true, "超过 5 张应超限");
  assert.equal(E.discardCount(unit), unit.hand.length - E.CARD_RULES.handLimit);
});

test("ending a turn with too many cards asks the player to discard", () => {
  const game = setup();
  const battle = game.battle;
  const yue = hero(game, "yue");
  yue.hand.push({ skillId: "brace", uid: "x1" }, { skillId: "brace", uid: "x2" });
  yue.ap = 0;
  const result = E.endTurn(game);
  assert.equal(result.needDiscard, true);
  assert.ok(game.pendingDiscard);
  assert.equal(game.pendingDiscard.unitId, "yue");
  assert.equal(battle.activeId, "yue", "舍弃完成前回合不应推进");
});

test("discarding the extra cards advances the turn", () => {
  const game = setup();
  const battle = game.battle;
  const yue = hero(game, "yue");
  yue.hand.push({ skillId: "brace", uid: "x1" }, { skillId: "brace", uid: "x2" });
  yue.ap = 0;
  E.endTurn(game);
  const need = E.discardCount(yue);
  for (let i = 0; i < need; i += 1) {
    E.discardCard(game, yue, yue.hand[yue.hand.length - 1].uid);
  }
  assert.equal(E.handOverLimit(yue), false);
  const result = E.finishDiscard(game);
  assert.equal(result.ok, true);
  assert.notEqual(battle.activeId, "yue", "回合应已推进");
});

test("discarding moves the card to the discard pile", () => {
  const game = setup();
  const unit = hero(game, "qin");
  const before = unit.discard.length;
  const uid = unit.hand[0].uid;
  E.discardCard(game, unit, uid);
  assert.equal(unit.discard.length, before + 1);
  assert.equal(unit.hand.some((card) => card.uid === uid), false);
});

test("finishDiscard refuses while the hand is still over the limit", () => {
  const game = setup();
  const yue = hero(game, "yue");
  yue.hand.push({ skillId: "brace", uid: "x1" }, { skillId: "brace", uid: "x2" });
  yue.ap = 0;
  E.endTurn(game);
  const result = E.finishDiscard(game);
  assert.equal(result.ok, false);
  assert.ok(result.message.includes("舍弃"));
});

// ═══════════════════════════════════════════════
//  出牌
// ═══════════════════════════════════════════════

test("a base card can only be played when it is in hand", () => {
  const game = setup();
  const unit = stage(game, "qin");
  unit.hand = unit.hand.filter((card) => card.skillId !== "brace");
  assert.equal(E.hasCardInHand(unit, "brace"), false);
  assert.equal(E.skillAllowed(game, unit, "brace"), false);
});

test("a base card in hand can be played", () => {
  const game = setup();
  const unit = stage(game, "qin");
  const target = unit.hand.find((card) => card.skillId === "brace");
  const result = E.playBuffCard(game, "brace", target.uid);
  assert.equal(result.ok, true);
  assert.equal(unit.shield, 1);
});

test("playing a card removes exactly that card from the hand", () => {
  const game = setup();
  const unit = stage(game, "qin");
  const target = unit.hand.find((card) => card.skillId === "focus_strike");
  const handBefore = unit.hand.length;
  const discardBefore = unit.discard.length;
  E.playBuffCard(game, "focus_strike", target.uid);
  assert.equal(unit.hand.length, handBefore - 1);
  assert.equal(unit.discard.length, discardBefore + 1);
  assert.equal(unit.hand.some((card) => card.uid === target.uid), false);
});

// ═══════════════════════════════════════════════
//  牌库洗回
// ═══════════════════════════════════════════════

test("an empty deck is rebuilt from the base cards", () => {
  const game = setup();
  const battle = game.battle;
  const unit = hero(game, "qin");
  unit.deck = [];
  unit.discard = [];
  unit.hand = [];
  const card = E.drawCard(battle, unit);
  assert.ok(card, "牌库空了仍应能抽到牌");
  assert.ok(E.BASE_CARDS.includes(card.skillId));
});

test("the discard pile reshuffles back into the deck", () => {
  const game = setup();
  const battle = game.battle;
  const unit = hero(game, "qin");
  unit.deck = [];
  unit.discard = [{ skillId: "brace", uid: "d1" }];
  unit.hand = [];
  const card = E.drawCard(battle, unit);
  assert.ok(card);
  assert.equal(unit.discard.length, 0, "弃牌堆应已洗回");
  assert.ok(battle.log.some((entry) => entry.includes("洗回")));
});
