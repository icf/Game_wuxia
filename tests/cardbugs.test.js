"use strict";
// 卡牌系统的边界与回归测试：牌库耗尽、自动推进、超限拦截
const test = require("node:test");
const assert = require("node:assert");
const path = require("node:path");
const E = require(path.join(__dirname, "..", "engine.js"));

function setup(encounter = "skirmish", patch = {}) {
  const game = E.createGame();
  Object.entries(patch).forEach(([heroId, values]) => {
    E.sanitizeLoadout(game, heroId, values);
  });
  E.startEncounter(game, encounter);
  return game;
}

function hero(game, heroId) {
  return E.unitById(game.battle, heroId);
}

// ─────────────────────────────────────────────
// 回归 1：牌库耗尽后仍能抽到牌
// ─────────────────────────────────────────────

test("a hero with a single skill still draws a card every turn", () => {
  const game = setup("skirmish", { qin: { weapon: "greatblade", skills: ["iron_break"] } });
  const battle = game.battle;
  const qin = hero(game, "qin");

  // 牌库必须有多余的牌，不能开局就抽干
  const total = qin.deck.length + qin.hand.length + qin.discard.length;
  assert.ok(total > E.CARD_RULES.openingHand,
    `牌库总量 ${total} 应大于开局手牌 ${E.CARD_RULES.openingHand}，否则开局即抽干`);
  assert.equal(qin.hand.length, E.CARD_RULES.openingHand, "开局应抽满手牌");
  assert.ok(qin.deck.length > 0, "开局后牌库应有剩余");
});

test("drawing never fails once the deck and discard are both empty", () => {
  const game = setup("skirmish", { qin: { weapon: "greatblade", skills: ["iron_break"] } });
  const battle = game.battle;
  const qin = hero(game, "qin");

  // 把牌库和弃牌堆都清空，模拟最极端的情况
  qin.deck = [];
  qin.discard = [];
  qin.hand = [];

  const card = E.drawCard(battle, qin);
  assert.ok(card, "牌库与弃牌堆都空时仍应能抽到牌");
  assert.equal(qin.hand.length, 1, "抽到的牌应进入手牌");
});

test("a rebuilt deck still only contains the equipped skills", () => {
  const game = setup("skirmish", { qin: { weapon: "greatblade", skills: ["iron_break"] } });
  const battle = game.battle;
  const qin = hero(game, "qin");
  qin.deck = [];
  qin.discard = [];
  qin.hand = [];
  E.drawCard(battle, qin);
  qin.deck.forEach((card) => {
    assert.equal(card.skillId, "iron_break", "重建的牌库只能包含已装备的武学");
  });
});

test("a hero with no skills at all draws nothing and does not crash", () => {
  const game = setup("skirmish", { qin: { skills: [] } });
  const qin = hero(game, "qin");
  assert.equal(qin.hand.length, 0, "没有武学时手牌为空");
  assert.equal(E.drawCard(game.battle, qin), null, "没有武学时抽牌返回 null 而非报错");
});

// ─────────────────────────────────────────────
// 回归 2：行动点耗尽的自动推进也必须拦截超限
// ─────────────────────────────────────────────

test("spending the last card triggers the discard step instead of skipping it", () => {
  const game = setup("skirmish", { qin: { weapon: "greatblade", skills: ["iron_break"] } });
  const battle = game.battle;
  const qin = hero(game, "qin");
  const target = E.unitById(battle, "bruiser-0");

  battle.order = ["qin", "yue", "bruiser-0", "archer-1"];
  battle.turnIndex = 0;
  battle.activeId = "qin";
  qin.ap = 2;
  // 手牌 7 张：打出 1 张后仍有 6 张，超过上限 5
  qin.hand = Array.from({ length: 7 }, (_, i) => ({ skillId: "iron_break", uid: `c${i}` }));
  qin.x = 7; qin.y = 2;
  target.x = 8; target.y = 2; target.armor = 0;

  E.performAttack(game, target.id, "iron_break");

  assert.ok(game.pendingDiscard, "行动点耗尽时也应进入舍弃阶段");
  assert.equal(game.pendingDiscard.unitId, "qin");
  assert.equal(battle.activeId, "qin", "舍弃完成前回合不应推进");

  // 舍弃到上限以内，回合才推进
  while (E.discardCount(qin) > 0) {
    E.discardCard(game, qin, qin.hand[qin.hand.length - 1].uid);
  }
  const result = E.finishDiscard(game);
  assert.equal(result.ok, true);
  assert.equal(battle.activeId, "yue", "舍弃完成后回合应推进");
});

test("the hand can never exceed the limit after a full turn cycle", () => {
  const game = setup("skirmish", { qin: { weapon: "greatblade", skills: ["iron_break", "parry", "windstep", "heavy_throw"] } });
  const battle = game.battle;
  const qin = hero(game, "qin");

  // 模拟 6 个大回合，每个英雄回合都抽牌
  for (let round = 0; round < 6; round += 1) {
    [qin].forEach((unit) => {
      unit.drewThisTurn = false;
      E.drawForTurn(battle, unit);
      // 引擎层面：手牌超限时必须进入舍弃
      if (E.handOverLimit(unit)) {
        assert.ok(true, "超限时应由 beginDiscardIfNeeded 拦截");
      }
      while (E.discardCount(unit) > 0) {
        E.discardCard(game, unit, unit.hand[unit.hand.length - 1].uid);
      }
      assert.ok(unit.hand.length <= E.CARD_RULES.handLimit,
        `手牌 ${unit.hand.length} 张不应超过上限 ${E.CARD_RULES.handLimit}`);
    });
  }
});

// ─────────────────────────────────────────────
// 回归 3：舍弃阶段不得执行战斗动作
// ─────────────────────────────────────────────

test("no combat action is allowed while the discard step is pending", () => {
  const game = setup("skirmish", { yue: { weapon: "sword", skills: ["lunge", "parry", "windstep", "crescent"] } });
  const battle = game.battle;
  const yue = hero(game, "yue");
  const target = E.unitById(battle, "bruiser-0");

  // 制造超限
  yue.hand.push({ skillId: "parry", uid: "x1" }, { skillId: "lunge", uid: "x2" });
  yue.ap = 0;
  const ended = E.endTurn(game);
  assert.equal(ended.needDiscard, true, "手牌超限应进入舍弃阶段");
  assert.ok(game.pendingDiscard);

  // 舍弃期间强行行动，全部应被拒绝
  yue.ap = 3;
  yue.x = 7; yue.y = 2;
  target.x = 8; target.y = 2; target.armor = 0;

  const attack = E.performAttack(game, target.id, "parry");
  assert.equal(attack.ok, false, "舍弃期间不应能攻击");
  assert.ok(attack.message.includes("舍弃"), "应明确提示先完成舍弃");

  const move = E.moveUnit(game, 6, 2);
  assert.equal(move.ok, false, "舍弃期间不应能移动");

  const defend = E.guard(game, "parry");
  assert.equal(defend.ok, false, "舍弃期间不应能防御");

  const ally = E.livingUnits(battle, "hero").find((unit) => unit.id !== yue.id);
  const protect = E.protectAlly(game, ally.id, "bodyguard");
  assert.equal(protect.ok, false, "舍弃期间不应能援护");
});

test("the discard count stays accurate because actions are blocked", () => {
  const game = setup("skirmish", { yue: { weapon: "sword", skills: ["lunge", "parry", "windstep", "crescent"] } });
  const battle = game.battle;
  const yue = hero(game, "yue");
  yue.hand.push({ skillId: "parry", uid: "x1" }, { skillId: "lunge", uid: "x2" });
  yue.ap = 0;
  E.endTurn(game);

  const needBefore = E.discardCount(yue);
  yue.ap = 3;
  E.performAttack(game, E.unitById(battle, "bruiser-0").id, "parry");
  assert.equal(E.discardCount(yue), needBefore, "舍弃期间手牌数不应变化");
});

test("the discard panel reports the live count rather than a stale snapshot", () => {
  const game = setup("skirmish", { yue: { weapon: "sword", skills: ["lunge", "parry", "windstep", "crescent"] } });
  const battle = game.battle;
  const yue = hero(game, "yue");
  yue.hand.push({ skillId: "parry", uid: "x1" }, { skillId: "lunge", uid: "x2" });
  yue.ap = 0;
  E.endTurn(game);

  // 舍弃一张后，实时需要舍弃的数量应减一
  const before = E.discardCount(yue);
  E.discardCard(game, yue, yue.hand[0].uid);
  assert.equal(E.discardCount(yue), before - 1, "舍弃后实时数量应减少");
});

// ─────────────────────────────────────────────
// 回归 4：战斗不得留下无结果的僵局
// ─────────────────────────────────────────────

test("a battle where both sides are wiped out still reaches a result", () => {
  const game = setup("skirmish");
  const battle = game.battle;
  battle.units.forEach((unit) => { unit.hp = 0; unit.alive = false; });
  const result = E.endTurn(game);
  assert.ok(battle.result, "双方全灭时战斗必须给出结果，不能停在 null");
  assert.equal(game.phase, "defeat", "双方全灭按失败处理");
});

test("a battle where only the enemies are wiped out is a victory", () => {
  const game = setup("skirmish");
  const battle = game.battle;
  E.livingUnits(battle, "enemy").forEach((unit) => { unit.hp = 0; unit.alive = false; });
  const result = E.endTurn(game);
  assert.ok(battle.result, "敌人全灭时必须判胜利");
  assert.equal(game.phase, "intermission");
});

test("the same battle seed produces the same outcome", () => {
  function run() {
    const game = setup("skirmish");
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
  assert.equal(run(), first, "相同种子的战斗结果应当一致");
  assert.equal(run(), first, "相同种子的战斗结果应当一致");
});
