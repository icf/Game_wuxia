"use strict";
// 端到端流程测试：整备 → 战斗 → 出牌 → 舍弃 → 胜利。
const test = require("node:test");
const assert = require("node:assert");
const path = require("node:path");
const E = require(path.join(__dirname, "..", "engine.js"));

function stage(game, heroId, ap = 3, pos = null) {
  const battle = game.battle;
  const unit = E.unitById(battle, heroId);
  if (pos) { unit.x = pos[0]; unit.y = pos[1]; }
  unit.ap = ap;
  battle.order = [heroId, ...battle.order.filter((id) => id !== heroId)];
  battle.turnIndex = 0;
  battle.activeId = heroId;
  return unit;
}

test("a full battle loop lets a hero equip a weapon and use a card", () => {
  const game = E.createGame();
  E.sanitizeLoadout(game, "qin", { weapon: "greatblade" });
  E.startEncounter(game, "skirmish");
  const battle = game.battle;
  const qin = stage(game, "qin", 3, [7, 2]);
  const bruiser = E.unitById(battle, "bruiser-0");
  bruiser.x = 8;
  bruiser.y = 2;
  bruiser.armor = 0;
  bruiser.hp = 2;
  bruiser.alive = true;

  const brace = qin.hand.find((card) => card.skillId === "brace");
  const played = E.playBuffCard(game, "brace", brace.uid);
  assert.equal(played.ok, true);
  assert.equal(qin.shield, 1, "打出防御后应有 1 点护盾");

  const attack = E.performAttack(game, bruiser.id);
  assert.equal(attack.ok, true, "普通攻击应成功");
  assert.equal(bruiser.hp, 1, "普通攻击造成 1 点伤害");
});

test("the focus card sets up a stronger attack", () => {
  const game = E.createGame();
  E.startEncounter(game, "skirmish");
  const battle = game.battle;
  const qin = stage(game, "qin", 3, [7, 2]);
  const bruiser = E.unitById(battle, "bruiser-0");
  bruiser.x = 8;
  bruiser.y = 2;
  bruiser.armor = 0;
  bruiser.hp = 2;
  bruiser.alive = true;

  const focus = qin.hand.find((card) => card.skillId === "focus_strike");
  E.playBuffCard(game, "focus_strike", focus.uid);
  assert.equal(qin.nextAttackBonus, 1);

  E.performAttack(game, bruiser.id);
  assert.equal(bruiser.hp, 0, "重击加持下应一击打倒 2 血目标");
  assert.equal(qin.nextAttackBonus, 0, "加成应被消耗");
});

test("every base card has a runnable effect", () => {
  E.BASE_CARDS.forEach((skillId) => {
    const skill = E.SKILLS[skillId];
    assert.ok(skill, `${skillId} 应当存在`);
    assert.equal(skill.type, "buff");
    assert.ok(["shield", "damageBuff"].includes(skill.effect),
      `${skillId} 的效果应当是 shield 或 damageBuff`);
    assert.ok(skill.description, `${skillId} 应当有说明文字`);
  });
});

test("the battle reaches a result when every enemy is defeated", () => {
  const game = E.createGame();
  E.startEncounter(game, "skirmish");
  const battle = game.battle;
  E.livingUnits(battle, "enemy").forEach((unit) => { unit.hp = 0; unit.alive = false; });
  const result = E.endTurn(game);
  assert.equal(result.ok, true);
  assert.equal(battle.result, "victory");
  assert.equal(game.phase, "intermission");
});

test("the hand limit forces a discard at the end of the turn", () => {
  const game = E.createGame();
  E.startEncounter(game, "skirmish");
  const battle = game.battle;
  const yue = E.unitById(battle, "yue");
  yue.ap = 0;
  const result = E.endTurn(game);
  assert.equal(result.needDiscard, true, "首回合抽牌后手牌超限，应要求舍弃");
  assert.ok(game.pendingDiscard);
  assert.equal(battle.activeId, "yue");
});

test("the whole turn cycle runs without stalling", () => {
  const game = E.createGame();
  E.startEncounter(game, "skirmish");
  const battle = game.battle;
  let steps = 0;
  while (!battle.result && steps < 120) {
    steps += 1;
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
    if (actor.team !== "hero") continue;
    // 随机打一张牌
    const card = actor.hand[0];
    let acted = false;
    if (card) {
      const result = E.playBuffCard(game, card.skillId, card.uid);
      acted = result.ok;
    }
    if (!acted) E.endTurn(game);
  }
  assert.ok(battle.result, "战斗应当分出结果");
});
