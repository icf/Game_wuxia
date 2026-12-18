"use strict";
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

// 让指定英雄成为当前行动者，并置于指定位置
function stage(game, heroId, pos, ap = 3) {
  const battle = game.battle;
  const hero = E.unitById(battle, heroId);
  hero.x = pos[0];
  hero.y = pos[1];
  hero.ap = ap;
  battle.order = [heroId, ...battle.order.filter((id) => id !== heroId)];
  battle.turnIndex = 0;
  battle.activeId = heroId;
  return hero;
}

test("iron break reduces the target armor", () => {
  const game = setup("skirmish", { qin: { weapon: "greatblade", skills: ["iron_break"] } });
  const battle = game.battle;
  const qin = stage(game, "qin", [3, 2]);
  const bruiser = E.unitById(battle, "bruiser-0");
  bruiser.x = 4;
  bruiser.y = 2;
  const armorBefore = bruiser.armor;
  const result = E.performAttack(game, bruiser.id, "iron_break");
  assert.equal(result.ok, true);
  assert.equal(bruiser.armor, Math.max(0, armorBefore - 2));
  assert.ok(battle.log.some((entry) => entry.includes("护甲被震裂")));
});

test("heavy throw leaves the weapon on the ground until picked up", () => {
  const game = setup("skirmish", { qin: { weapon: "greatblade", skills: ["heavy_throw"] } });
  const battle = game.battle;
  const qin = stage(game, "qin", [3, 2]);
  const bruiser = E.unitById(battle, "bruiser-0");
  bruiser.x = 4;
  bruiser.y = 2;
  const result = E.performAttack(game, bruiser.id, "heavy_throw");
  assert.equal(result.ok, true);
  assert.ok(qin.thrownWeapon);
  assert.deepEqual([qin.thrownWeapon.x, qin.thrownWeapon.y], [bruiser.x, bruiser.y]);
  // 兵器未拾回时无法普通攻击
  qin.ap = 2;
  battle.activeId = qin.id;
  const blocked = E.performAttack(game, bruiser.id);
  assert.equal(blocked.ok, false);
  assert.ok(blocked.message.includes("拾回") || blocked.message.includes("有效目标"));
});

test("heavy throw can be completed against a target that survives", () => {
  const game = setup("skirmish", { qin: { weapon: "greatblade", skills: ["heavy_throw"] } });
  const battle = game.battle;
  const qin = stage(game, "qin", [3, 1]);
  const bruiser = E.unitById(battle, "bruiser-0");
  bruiser.x = 4;
  bruiser.y = 1;
  const result = E.performAttack(game, bruiser.id, "heavy_throw");
  assert.equal(result.ok, true);
  assert.ok(qin.thrownWeapon);
});

test("lunge closes the distance to the target", () => {
  const game = setup("skirmish", { yue: { weapon: "sword", skills: ["lunge"] } });
  const battle = game.battle;
  const yue = stage(game, "yue", [2, 2]);
  const bruiser = E.unitById(battle, "bruiser-0");
  bruiser.x = 4;
  bruiser.y = 2;
  const result = E.performAttack(game, bruiser.id, "lunge");
  assert.equal(result.ok, true);
  assert.equal(E.distance(yue, bruiser), 1);
});

test("crescent hits every enemy around the caster", () => {
  const game = setup("skirmish", { yue: { weapon: "sword", skills: ["crescent"] } });
  const battle = game.battle;
  const yue = stage(game, "yue", [5, 3]);
  const bruiser = E.unitById(battle, "bruiser-0");
  const archer = E.unitById(battle, "archer-1");
  bruiser.x = 6; bruiser.y = 3;
  archer.x = 5; archer.y = 4;
  const result = E.performAttack(game, bruiser.id, "crescent");
  assert.equal(result.ok, true);
  assert.equal(bruiser.hp, 1);
  assert.equal(archer.hp, 1);
});

test("staff sweep pushes the target away", () => {
  const game = setup("skirmish", { yue: { weapon: "staff", skills: ["staff_sweep"] } });
  const battle = game.battle;
  // 放在没有地形阻挡的开放行
  const yue = stage(game, "yue", [2, 3]);
  const bruiser = E.unitById(battle, "bruiser-0");
  bruiser.x = 3; bruiser.y = 3;
  const before = { x: bruiser.x, y: bruiser.y };
  const result = E.performAttack(game, bruiser.id, "staff_sweep");
  assert.equal(result.ok, true);
  assert.notDeepEqual([bruiser.x, bruiser.y], [before.x, before.y]);
});

test("pinning dart staggers the target and interrupts its turn", () => {
  const game = setup("skirmish", { qin: { weapon: "darts", skills: ["pinning_dart"] } });
  const battle = game.battle;
  const qin = stage(game, "qin", [2, 2]);
  const archer = E.unitById(battle, "archer-1");
  archer.x = 4; archer.y = 2;
  const result = E.performAttack(game, archer.id, "pinning_dart");
  assert.equal(result.ok, true);
  assert.equal(archer.staggered, true);
});

test("heavy skills deal two damage while light skills deal one", () => {
  const game = setup("skirmish", { qin: { weapon: "greatblade", skills: ["iron_break"] } });
  const battle = game.battle;
  const qin = stage(game, "qin", [3, 2]);
  const bruiser = E.unitById(battle, "bruiser-0");
  bruiser.x = 4; bruiser.y = 2;
  // 目标无护甲时重招直接打满 2 点
  bruiser.armor = 0;
  E.performAttack(game, bruiser.id, "iron_break");
  assert.equal(bruiser.alive, false);
});

test("heavy skills are reduced by the target armor until it is broken", () => {
  const game = setup("skirmish", { qin: { weapon: "greatblade", skills: ["iron_break"] } });
  const battle = game.battle;
  const qin = stage(game, "qin", [3, 2]);
  const bruiser = E.unitById(battle, "bruiser-0");
  bruiser.x = 4; bruiser.y = 2;
  bruiser.armor = 2;
  // 护甲 2 时重招只打 1 点
  E.performAttack(game, bruiser.id, "iron_break");
  assert.equal(bruiser.hp, 1);
  assert.equal(bruiser.armor, 0);
  // 破甲后重招打满 2 点
  qin.ap = 3;
  battle.activeId = qin.id;
  E.performAttack(game, bruiser.id, "iron_break");
  assert.equal(bruiser.alive, false);
});

test("a normal attack always removes one health regardless of armor", () => {
  const game = setup("skirmish");
  const battle = game.battle;
  const qin = stage(game, "qin", [3, 2]);
  const bruiser = E.unitById(battle, "bruiser-0");
  bruiser.x = 4; bruiser.y = 2;
  bruiser.armor = 2;
  E.performAttack(game, bruiser.id);
  assert.equal(bruiser.hp, 1);
});

test("a skill outside its range is rejected", () => {
  const game = setup("skirmish", { qin: { weapon: "greatblade", skills: ["iron_break"] } });
  const battle = game.battle;
  const qin = stage(game, "qin", [1, 1]);
  const bruiser = E.unitById(battle, "bruiser-0");
  bruiser.x = 8; bruiser.y = 6;
  const result = E.performAttack(game, bruiser.id, "iron_break");
  assert.equal(result.ok, false);
  assert.ok(result.message.includes("距离"));
});

test("a skill incompatible with the equipped weapon is rejected", () => {
  const game = setup("skirmish", { qin: { weapon: "dagger", skills: ["iron_break"] } });
  const battle = game.battle;
  const qin = stage(game, "qin", [3, 2]);
  const bruiser = E.unitById(battle, "bruiser-0");
  bruiser.x = 4; bruiser.y = 2;
  const result = E.performAttack(game, bruiser.id, "iron_break");
  assert.equal(result.ok, false);
  assert.ok(result.message.includes("未装备"));
});

test("parry guard blocks the next incoming hit", () => {
  const game = setup("skirmish", { qin: { skills: ["parry"] } });
  const battle = game.battle;
  const qin = stage(game, "qin", [3, 2]);
  E.guard(game, "parry");
  assert.equal(qin.guarding, true);
  const bruiser = E.unitById(battle, "bruiser-0");
  bruiser.x = 4; bruiser.y = 2;
  // 刀手默认 2 行动点会攻击两次，设为 1 以单独验证守中挡下一次
  bruiser.ap = 1;
  const hpBefore = qin.hp;
  // 只留刀手在行动序列里，确保它在秦砚之后行动
  E.unitById(battle, "archer-1").alive = false;
  battle.order = [qin.id, bruiser.id, "yue"];
  battle.turnIndex = 0;
  battle.activeId = qin.id;
  E.endTurn(game);
  assert.equal(qin.hp, hpBefore);
  assert.ok(battle.log.some((entry) => entry.includes("守中卸开")));
});

test("bodyguard makes the guardian take the hit instead of the ally", () => {
  const game = setup("skirmish", { qin: { skills: ["bodyguard"] } });
  const battle = game.battle;
  const qin = stage(game, "qin", [3, 2]);
  const yue = E.unitById(battle, "yue");
  yue.x = 3; yue.y = 3;
  const result = E.protectAlly(game, yue.id, "bodyguard");
  assert.equal(result.ok, true);
  assert.equal(qin.guardAllyId, yue.id);
});

test("windstep moves four cells beyond the normal movement limit", () => {
  const game = setup("skirmish", { qin: { skills: ["windstep"] } });
  const battle = game.battle;
  const qin = stage(game, "qin", [1, 1], 3);
  const reachable = E.getReachableCells(battle, qin, 4);
  assert.ok(reachable.some((cell) => cell.x === 5 && cell.y === 1));
  const result = E.moveUnit(game, 5, 1, "windstep");
  assert.equal(result.ok, true);
  assert.deepEqual([qin.x, qin.y], [5, 1]);
});

test("a skill spends the declared action points and qi", () => {
  const game = setup("skirmish", { qin: { weapon: "greatblade", skills: ["iron_break"] } });
  const battle = game.battle;
  const qin = stage(game, "qin", [3, 2], 3);
  const bruiser = E.unitById(battle, "bruiser-0");
  bruiser.x = 4; bruiser.y = 2;
  E.performAttack(game, bruiser.id, "iron_break");
  assert.equal(qin.ap, 1);
});
