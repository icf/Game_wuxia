"use strict";
// 招式测试：当前只有「防御」「重击」两张基础牌。
// 牌库固定为 6 张防御 + 6 张重击，所有角色相同。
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

// 把一张牌塞进手牌，保证测试确定性
function giveCard(game, heroId, skillId, tag = "test") {
  const unit = E.unitById(game.battle, heroId);
  const uid = `${skillId}#${heroId}#${tag}`;
  unit.hand.push({ skillId, uid });
  return uid;
}

// 让指定英雄成为当前行动者
function stage(game, heroId, pos, ap = 3) {
  const battle = game.battle;
  const unit = E.unitById(battle, heroId);
  unit.x = pos[0];
  unit.y = pos[1];
  unit.ap = ap;
  battle.order = [heroId, ...battle.order.filter((id) => id !== heroId)];
  battle.turnIndex = 0;
  battle.activeId = heroId;
  return unit;
}

// ═══════════════════════════════════════════════
//  牌库构成
// ═══════════════════════════════════════════════

test("the deck holds six copies of each base card", () => {
  const game = setup();
  const battle = game.battle;
  E.HEROES.forEach((hero) => {
    const unit = E.unitById(battle, hero.id);
    const all = [...unit.deck, ...unit.hand, ...unit.discard];
    assert.equal(all.length, 12, `${hero.name} 牌库应为 12 张`);
    const brace = all.filter((card) => card.skillId === "brace").length;
    const focus = all.filter((card) => card.skillId === "focus_strike").length;
    assert.equal(brace, 6, `${hero.name} 应有 6 张防御`);
    assert.equal(focus, 6, `${hero.name} 应有 6 张重击`);
  });
});

test("every hero shares the same deck", () => {
  const game = setup();
  const battle = game.battle;
  const decks = E.HEROES.map((hero) => {
    const unit = E.unitById(battle, hero.id);
    return [...unit.deck, ...unit.hand].map((card) => card.skillId).sort().join(",");
  });
  decks.forEach((deck) => {
    assert.equal(deck, decks[0], "所有角色的牌库应当完全相同");
  });
});

// ═══════════════════════════════════════════════
//  防御牌：护盾 buff
// ═══════════════════════════════════════════════

test("playing brace grants one shield", () => {
  const game = setup();
  const qin = stage(game, "qin", [3, 2], 3);
  const uid = giveCard(game, "qin", "brace");
  const result = E.playBuffCard(game, "brace", uid);
  assert.equal(result.ok, true);
  assert.equal(qin.shield, 1, "应获得 1 点护盾");
});

test("braces stack", () => {
  const game = setup();
  const qin = stage(game, "qin", [3, 2], 3);
  const first = giveCard(game, "qin", "brace", "a");
  const second = giveCard(game, "qin", "brace", "b");
  E.playBuffCard(game, "brace", first);
  qin.ap = 3;
  E.playBuffCard(game, "brace", second);
  assert.equal(qin.shield, 2, "护盾应可叠加");
});

// 推进战斗直到目标被敌人击中（护盾或血量减少），或战斗结束。
// 英雄结束回合后，引擎会自动跑完敌方行动。
function runUntilStruck(game, battle, target, maxSteps = 24) {
  for (let i = 0; i < maxSteps; i += 1) {
    if (battle.result) return;
    const actor = E.activeUnit(battle);
    if (!actor) return;
    if (game.pendingDiscard) {
      const holder = E.unitById(battle, game.pendingDiscard.unitId);
      while (holder && E.discardCount(holder) > 0) {
        E.discardCard(game, holder, holder.hand[holder.hand.length - 1].uid);
      }
      E.finishDiscard(game);
      continue;
    }
    const beforeHp = target.hp;
    const beforeShield = target.shield;
    if (actor.team === "hero") {
      E.endTurn(game);
    } else {
      // 敌人已经在行动中，等它跑完（引擎同步执行，无需等待）
      continue;
    }
    if (target.hp < beforeHp || target.shield < beforeShield) return;
  }
}

test("a shield absorbs incoming damage before health is touched", () => {
  const game = setup();
  const battle = game.battle;
  const qin = E.unitById(battle, "qin");
  const bruiser = E.unitById(battle, "bruiser-0");
  qin.shield = 1;
  bruiser.x = 2;
  bruiser.y = 2;

  // 直接结算一次伤害：护盾应先吸收，气血不变
  E.applyDamage(battle, bruiser, qin, 1, null, 1, { armorApplies: false });
  assert.equal(qin.shield, 0, "护盾应被消耗");
  assert.equal(qin.hp, qin.maxHp, "护盾应完全抵挡这一次伤害");
});

test("a shield only absorbs what it can and the rest lands", () => {
  const game = setup();
  const battle = game.battle;
  const qin = E.unitById(battle, "qin");
  const bruiser = E.unitById(battle, "bruiser-0");
  qin.shield = 1;
  // 先来一次 1 点伤害：被护盾完全吸收
  E.applyDamage(battle, bruiser, qin, 1, null, 1, { armorApplies: false });
  assert.equal(qin.shield, 0, "护盾被消耗");
  assert.equal(qin.hp, qin.maxHp, "护盾挡住了这次伤害");
  // 再来一次 2 点伤害：没有护盾了，全部落在气血上
  E.applyDamage(battle, bruiser, qin, 2, null, 2, { armorApplies: false });
  assert.equal(qin.hp, qin.maxHp - 2, "护盾之外的部分应当照常扣血");
});

// ═══════════════════════════════════════════════
//  重击牌：伤害 buff
// ═══════════════════════════════════════════════

test("playing focus strike sets a next attack bonus", () => {
  const game = setup();
  const qin = stage(game, "qin", [3, 2], 3);
  const uid = giveCard(game, "qin", "focus_strike");
  const result = E.playBuffCard(game, "focus_strike", uid);
  assert.equal(result.ok, true);
  assert.equal(qin.nextAttackBonus, 1, "应获得 1 点伤害加成");
});

test("the next attack consumes the bonus", () => {
  const game = setup();
  const battle = game.battle;
  const qin = stage(game, "qin", [7, 2], 3);
  const bruiser = E.unitById(battle, "bruiser-0");
  bruiser.x = 8;
  bruiser.y = 2;
  bruiser.hp = 2;
  bruiser.alive = true;
  bruiser.armor = 0;
  qin.nextAttackBonus = 1;

  E.performAttack(game, bruiser.id);
  assert.equal(qin.nextAttackBonus, 0, "攻击后加成应被消耗");
  assert.equal(bruiser.hp, 0, "普通攻击 1 点 + 重击 1 点应打死 2 血目标");
});

test("the focus bonus is spent only once", () => {
  const game = setup();
  const battle = game.battle;
  const qin = stage(game, "qin", [7, 2], 3);
  const bruiser = E.unitById(battle, "bruiser-0");
  bruiser.x = 8;
  bruiser.y = 2;
  bruiser.hp = 2;
  bruiser.alive = true;
  bruiser.armor = 0;
  const second = E.unitById(battle, "archer-1");
  second.x = 8;
  second.y = 2;   // 与秦砚相邻（匕首射程 1 格）
  second.hp = 2;
  second.alive = true;
  second.armor = 0;

  qin.nextAttackBonus = 1;
  E.performAttack(game, bruiser.id);
  qin.ap = 3;
  E.performAttack(game, second.id);
  assert.equal(second.hp, 1, "第二次攻击不应再吃加成");
});

test("a focus card cannot be played without action points", () => {
  const game = setup();
  const qin = stage(game, "qin", [3, 2], 0);
  const uid = giveCard(game, "qin", "focus_strike");
  const result = E.playBuffCard(game, "focus_strike", uid);
  assert.equal(result.ok, false);
  assert.equal(qin.nextAttackBonus, 0);
});

test("a focus card cannot be played when it is not in hand", () => {
  const game = setup();
  const qin = stage(game, "qin", [3, 2], 3);
  qin.hand = qin.hand.filter((card) => card.skillId !== "focus_strike");
  const result = E.playBuffCard(game, "focus_strike");
  assert.equal(result.ok, false);
  assert.ok(result.message.includes("手牌"), "应提示需要先抽到这张牌");
});

// ═══════════════════════════════════════════════
//  出牌与弃牌
// ═══════════════════════════════════════════════

test("playing a card moves it from hand to discard", () => {
  const game = setup();
  const qin = stage(game, "qin", [3, 2], 3);
  const uid = giveCard(game, "qin", "brace");
  const handBefore = qin.hand.length;
  const discardBefore = qin.discard.length;
  E.playBuffCard(game, "brace", uid);
  assert.equal(qin.hand.length, handBefore - 1, "手牌应减少一张");
  assert.equal(qin.discard.length, discardBefore + 1, "弃牌堆应增加一张");
});

test("playing a card spends one action point", () => {
  const game = setup();
  const qin = stage(game, "qin", [3, 2], 3);
  const uid = giveCard(game, "qin", "brace");
  E.playBuffCard(game, "brace", uid);
  assert.equal(qin.ap, 2, "应消耗 1 点行动点");
});

test("a card cannot be played twice", () => {
  const game = setup();
  const qin = stage(game, "qin", [3, 2], 3);
  const uid = giveCard(game, "qin", "brace");
  E.playBuffCard(game, "brace", uid);
  const shieldAfterFirst = qin.shield;
  qin.ap = 3;
  const second = E.playBuffCard(game, "brace", uid);
  assert.equal(second.ok, false, "同一张牌不应能打出两次");
  assert.equal(qin.shield, shieldAfterFirst, "护盾不应重复增加");
});
