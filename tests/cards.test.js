"use strict";
// 卡牌系统测试：抽牌、手牌上限、舍弃、牌库洗回
const test = require("node:test");
const assert = require("node:assert/strict");
const E = require("../engine.js");

function setup(encounter = "skirmish", patch = {}) {
  const game = E.createGame();
  Object.assign(game.loadouts.qin, patch.qin || {});
  Object.assign(game.loadouts.yue, patch.yue || {});
  E.startEncounter(game, encounter);
  return game;
}

function hero(game, id) {
  return E.unitById(game.battle, id);
}

test("each hero draws five skill cards at the start", () => {
  const game = setup();
  E.HEROES.forEach((heroDef) => {
    const unit = hero(game, heroDef.id);
    // 首个行动者已经抽过回合牌，所以是 6 张；其余是 5 张
    const expected = unit.drewThisTurn
      ? E.CARD_RULES.openingHand + E.CARD_RULES.drawPerTurn
      : E.CARD_RULES.openingHand;
    assert.equal(unit.hand.length, expected,
      `${heroDef.name} 开局应抽 ${expected} 张`);
  });
});

test("the deck holds three copies of each equipped skill", () => {
  const game = setup();
  const unit = hero(game, "qin");
  const total = unit.hand.length + unit.deck.length + unit.discard.length;
  const expected = game.loadouts.qin.skills.length * E.CARD_RULES.copiesPerSkill;
  assert.equal(total, expected, `牌库应有 ${expected} 张`);
});

test("the first hero of the turn draws one extra card", () => {
  const game = setup();
  const first = E.activeUnit(game.battle);
  assert.equal(first.team, "hero");
  assert.equal(first.drewThisTurn, true, "首个行动者应已抽牌");
  assert.equal(first.hand.length, E.CARD_RULES.openingHand + 1,
    "开局 5 张 + 回合抽 1 张 = 6 张");
});

test("drawing moves a card from the deck to the hand", () => {
  const game = setup();
  const unit = hero(game, "qin");
  const deckBefore = unit.deck.length;
  const handBefore = unit.hand.length;
  unit.drewThisTurn = false;
  E.drawForTurn(game.battle, unit);
  assert.equal(unit.hand.length, handBefore + 1);
  assert.equal(unit.deck.length, deckBefore - 1);
});

test("the hand limit counts only skill cards", () => {
  const game = setup();
  const unit = hero(game, "qin");
  assert.equal(E.handOverLimit(unit), false);
  unit.hand.push({ skillId: "parry", uid: "x1" });
  unit.hand.push({ skillId: "parry", uid: "x2" });
  assert.equal(E.handOverLimit(unit), true, "超过 5 张应超限");
  assert.equal(E.discardCount(unit), unit.hand.length - E.CARD_RULES.handLimit);
});

test("ending a turn with too many cards asks for a discard", () => {
  const game = setup();
  const unit = hero(game, "yue");
  // 岳青是首个行动者，开局 5 张 + 回合抽 1 张 = 6 张，必然超限
  assert.equal(unit.hand.length, 6);
  unit.ap = 0;
  const result = E.endTurn(game);
  assert.equal(result.needDiscard, true, "应进入舍弃阶段");
  assert.ok(game.pendingDiscard, "应记录待舍弃状态");
  assert.equal(game.pendingDiscard.count, 1, "需舍弃 1 张");
});

test("discarding a card moves it to the discard pile", () => {
  const game = setup();
  const unit = hero(game, "yue");
  unit.ap = 0;
  E.endTurn(game);
  const handBefore = unit.hand.length;
  const discardBefore = unit.discard.length;
  const target = unit.hand[0];
  const result = E.discardCard(game, unit, target.uid);
  assert.equal(result.ok, true);
  assert.equal(unit.hand.length, handBefore - 1);
  assert.equal(unit.discard.length, discardBefore + 1);
  assert.ok(game.battle.log.some((entry) => entry.includes("舍弃了")));
});

test("the turn only advances once the hand is within the limit", () => {
  const game = setup();
  const unit = hero(game, "yue");
  const activeBefore = game.battle.activeId;
  unit.ap = 0;
  E.endTurn(game);
  // 还没舍弃，回合不应推进
  assert.equal(game.battle.activeId, activeBefore, "未舍弃时回合不应推进");
  assert.ok(E.handOverLimit(unit));
  // 舍弃到满足上限
  while (E.discardCount(unit) > 0) {
    E.discardCard(game, unit, unit.hand[unit.hand.length - 1].uid);
  }
  E.finishDiscard(game);
  assert.notEqual(game.battle.activeId, activeBefore, "舍弃完成后回合应推进");
});

test("a skill can only be played when the card is in hand", () => {
  const game = setup();
  const unit = hero(game, "qin");
  const target = E.unitById(game.battle, "bruiser-0");
  unit.x = 7; unit.y = 2; unit.ap = 3;
  target.x = 8; target.y = 2; target.armor = 0;
  game.battle.activeId = unit.id;
  game.battle.turnIndex = game.battle.order.indexOf(unit.id);
  // 手牌里没有断岳
  unit.hand = unit.hand.filter((c) => c.skillId !== "iron_break");
  const blocked = E.performAttack(game, target.id, "iron_break");
  assert.equal(blocked.ok, false, "手牌里没有就不该能施展");
  assert.ok(blocked.message.includes("不在手牌"), `提示应说明原因，实际: ${blocked.message}`);
  // 补一张就能施展
  unit.hand.push({ skillId: "iron_break", uid: "iron_break#qin#test" });
  const played = E.performAttack(game, target.id, "iron_break");
  assert.equal(played.ok, true, "手牌里有就该能施展");
});

test("playing a skill card moves it from hand to discard", () => {
  const game = setup();
  const unit = hero(game, "qin");
  const target = E.unitById(game.battle, "bruiser-0");
  unit.x = 7; unit.y = 2; unit.ap = 3;
  target.x = 8; target.y = 2; target.armor = 0;
  game.battle.activeId = unit.id;
  game.battle.turnIndex = game.battle.order.indexOf(unit.id);
  unit.hand = unit.hand.filter((c) => c.skillId !== "iron_break");
  const uid = "iron_break#qin#test";
  unit.hand.push({ skillId: "iron_break", uid });
  const handBefore = unit.hand.length;
  const discardBefore = unit.discard.length;
  E.performAttack(game, target.id, "iron_break", uid);
  assert.equal(unit.hand.length, handBefore - 1, "牌应从手牌移除");
  assert.equal(unit.discard.length, discardBefore + 1, "牌应进入弃牌堆");
  assert.ok(!unit.hand.some((c) => c.uid === uid), "该牌不应留在手牌");
});

test("the deck reshuffles when it runs out", () => {
  const game = setup();
  const unit = hero(game, "qin");
  // 清空牌库，弃牌堆里有牌
  unit.deck = [];
  unit.discard = [{ skillId: "parry", uid: "p1" }, { skillId: "parry", uid: "p2" }];
  const before = unit.hand.length;
  const card = E.drawCard(game.battle, unit);
  assert.ok(card, "应从弃牌堆洗回并抽到牌");
  assert.equal(unit.hand.length, before + 1, "手牌应多一张");
  // 洗回时整堆进牌库再抽走一张，所以弃牌堆清空、牌库剩 1 张
  assert.equal(unit.discard.length, 0, "弃牌堆应已洗回");
  assert.equal(unit.deck.length, 1, "牌库应有洗回后剩下的牌");
  assert.ok(game.battle.log.some((entry) => entry.includes("洗回")));
});

test("the card rules match the agreed numbers", () => {
  assert.equal(E.CARD_RULES.openingHand, 5);
  assert.equal(E.CARD_RULES.drawPerTurn, 1);
  assert.equal(E.CARD_RULES.handLimit, 5);
  assert.equal(E.CARD_RULES.copiesPerSkill, 3);
});
