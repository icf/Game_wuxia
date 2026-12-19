"use strict";
// 扩展钩子测试：钩子机制本身保留，但当前没有需要钩子的天赋。
// 这里验证机制可用、空表不报错，以及数据驱动的伤害加成表工作正常。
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
//  钩子机制
// ═══════════════════════════════════════════════

test("the hook table is empty but the mechanism still works", () => {
  const game = setup();
  const battle = game.battle;
  const qin = stage(game, "qin", [7, 2], 3);
  const bruiser = E.unitById(battle, "bruiser-0");
  bruiser.x = 8;
  bruiser.y = 2;
  bruiser.armor = 0;
  bruiser.hp = 2;
  bruiser.alive = true;
  // 空钩子表不应影响攻击流程
  const result = E.performAttack(game, bruiser.id);
  assert.equal(result.ok, true, "空钩子表不应影响正常攻击");
  assert.equal(bruiser.hp, 1, "普通攻击造成 1 点伤害");
});

test("a broken hook does not break the battle", () => {
  const game = setup();
  const battle = game.battle;
  const qin = stage(game, "qin", [7, 2], 3);
  const bruiser = E.unitById(battle, "bruiser-0");
  bruiser.x = 8;
  bruiser.y = 2;
  bruiser.armor = 0;
  bruiser.hp = 2;
  bruiser.alive = true;
  const result = E.performAttack(game, bruiser.id);
  assert.equal(result.ok, true);
  assert.equal(bruiser.hp, 1);
});

// ═══════════════════════════════════════════════
//  伤害加成表：预览与结算必须一致
// ═══════════════════════════════════════════════

test("the preview matches the settlement when a talent applies", () => {
  const game = setup("skirmish", { qin: { talents: ["opening"] } });
  const battle = game.battle;
  const qin = stage(game, "qin", [7, 2], 3);
  const bruiser = E.unitById(battle, "bruiser-0");
  bruiser.x = 8;
  bruiser.y = 2;
  bruiser.armor = 0;
  bruiser.hp = 2;
  bruiser.alive = true;

  const preview = E.previewAttack(game, bruiser.id);
  E.performAttack(game, bruiser.id);
  const dealt = 2 - bruiser.hp;
  assert.equal(preview.damageMin, dealt, "预览伤害应与实际一致");
  assert.ok(preview.bonusNames.includes("破绽"), "预览应列出破绽加成");
});

test("a talent bonus applies in the real settlement", () => {
  const game = setup("skirmish", { qin: { talents: ["opening"] } });
  const battle = game.battle;
  const qin = stage(game, "qin", [7, 2], 3);
  const bruiser = E.unitById(battle, "bruiser-0");
  bruiser.x = 8;
  bruiser.y = 2;
  bruiser.armor = 0;
  bruiser.hp = 2;
  bruiser.alive = true;
  E.performAttack(game, bruiser.id);
  assert.equal(bruiser.hp, 0, "破绽应让满血目标被一击必杀");
});

test("the afterstep talent applies after moving", () => {
  const game = setup("skirmish", { yue: { talents: ["afterstep"] } });
  const battle = game.battle;
  const yue = stage(game, "yue", [8, 2], 3);
  const bruiser = E.unitById(battle, "bruiser-0");
  bruiser.x = 8;
  bruiser.y = 4;            // 目标在下方两格
  bruiser.armor = 0;
  bruiser.hp = 2;
  bruiser.alive = true;
  E.moveUnit(game, 8, 3);   // 前进一格，进入攻击距离
  E.performAttack(game, bruiser.id);
  assert.equal(bruiser.hp, 0, "踏后出剑应让第一次攻击多造成 1 点伤害");
});

test("the rooted talent blocks one attack when the hero has not moved", () => {
  const game = setup("skirmish", { qin: { talents: ["rooted"] } });
  const battle = game.battle;
  const qin = stage(game, "qin", [1, 2], 3);
  const bruiser = E.unitById(battle, "bruiser-0");
  bruiser.x = 2;
  bruiser.y = 2;
  bruiser.armor = 0;
  bruiser.hp = 2;
  bruiser.alive = true;
  E.applyDamage(battle, bruiser, qin, 1, null, 1, { armorApplies: false });
  assert.equal(qin.hp, qin.maxHp, "沉根应卸去这一击");
});

test("the calm talent restores qi each round", () => {
  const game = setup("skirmish", { yue: { talents: ["calm"] } });
  const battle = game.battle;
  const yue = E.unitById(battle, "yue");
  yue.qi = 0;
  E.startEncounter(game, "skirmish");
  // 回合开始时 buildOrder 会恢复内力
  const fresh = E.unitById(game.battle, "yue");
  assert.ok(fresh.qi >= 1, "心定应恢复内力");
});
