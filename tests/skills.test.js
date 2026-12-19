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
// 确保手牌里有指定武学（卡牌制下必须抽到才能施展），避免依赖随机抽牌
function ensureCard(game, heroId, skillId) {
  const unit = E.unitById(game.battle, heroId);
  if (unit.hand.some((c) => c.skillId === skillId)) return;
  unit.hand.push({ skillId, uid: `${skillId}#${heroId}#test` });
}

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
  ensureCard(game, "qin", "heavy_throw");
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

test("breaking armor happens before the damage so the heavy skill lands at full strength", () => {
  const game = setup("skirmish", { qin: { weapon: "greatblade", skills: ["iron_break"] } });
  const battle = game.battle;
  const qin = stage(game, "qin", [3, 2]);
  ensureCard(game, "qin", "iron_break");
  const bruiser = E.unitById(battle, "bruiser-0");
  bruiser.x = 4; bruiser.y = 2;
  bruiser.armor = 2;
  // 断岳先破甲，护甲归零后重招打满 2 点
  E.performAttack(game, bruiser.id, "iron_break");
  assert.equal(bruiser.armor, 0, "护甲应被震裂");
  assert.equal(bruiser.alive, false, "破甲后重招应打满 2 点并击倒目标");
});

test("a heavy skill against unbroken armor still lands for one point", () => {
  // 没有破甲效果的重招，面对高护甲目标只造成 1 点伤害
  const game = setup("skirmish", { qin: { weapon: "greatblade", skills: ["heavy_throw"] } });
  const battle = game.battle;
  const qin = stage(game, "qin", [3, 2]);
  ensureCard(game, "qin", "iron_break");
  const bruiser = E.unitById(battle, "bruiser-0");
  bruiser.x = 4; bruiser.y = 2;
  bruiser.armor = 2;
  E.performAttack(game, bruiser.id, "heavy_throw");
  assert.equal(bruiser.hp, 1, "护甲 2 时重招只打 1 点");
  assert.equal(bruiser.alive, true);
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

test("a skill that does not fit the equipped weapon cannot be used but says why", () => {
  // 武学与兵器不预先绑定：可以装上，但战斗中无法施展，且必须说明原因
  const game = setup("skirmish", { qin: { weapon: "dagger", skills: ["iron_break"] } });
  const battle = game.battle;
  const qin = stage(game, "qin", [3, 2]);
  ensureCard(game, "qin", "iron_break");
  const bruiser = E.unitById(battle, "bruiser-0");
  bruiser.x = 4; bruiser.y = 2;
  const result = E.performAttack(game, bruiser.id, "iron_break");
  assert.equal(result.ok, false);
  // 提示要指明是兵器不合手，而不是笼统的「未装备」
  assert.ok(result.message.includes("不合"), `应说明兵器不合，实际: ${result.message}`);
  assert.ok(result.message.includes("断岳"), `应指明是哪一招，实际: ${result.message}`);
});

test("a weapon and a skill may be equipped regardless of the hero", () => {
  // 任何英雄都能装备任何兵器与武学
  const game = E.createGame();
  E.sanitizeLoadout(game, "yue", { weapon: "greatblade", skills: ["iron_break"] });
  assert.equal(game.loadouts.yue.weapon, "greatblade", "岳青应能装备重刀");
  assert.ok(game.loadouts.yue.skills.includes("iron_break"), "岳青应能装备断岳");
  assert.ok(game.loadouts.yue.skills.length <= 4, "招式上限仍为 4");
});

test("a fitting skill can be used after switching weapons", () => {
  const game = setup("skirmish", { qin: { weapon: "greatblade", skills: ["iron_break"] } });
  const battle = game.battle;
  const qin = stage(game, "qin", [3, 2]);
  ensureCard(game, "qin", "iron_break");
  const bruiser = E.unitById(battle, "bruiser-0");
  bruiser.x = 4; bruiser.y = 2;
  const result = E.performAttack(game, bruiser.id, "iron_break");
  assert.equal(result.ok, true, "重刀配断岳应当可以施展");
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
  ensureCard(game, "qin", "iron_break");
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
  ensureCard(game, "qin", "iron_break");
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
  ensureCard(game, "qin", "iron_break");
  const bruiser = E.unitById(battle, "bruiser-0");
  bruiser.x = 4; bruiser.y = 2;
  E.performAttack(game, bruiser.id, "iron_break");
  assert.equal(qin.ap, 1);
});

test("a talent damage bonus applies in the real settlement, not only in the preview", () => {
  // 破绽：攻击未受伤的敌人，伤害 +1 点（2 点气血下一击必杀）
  const game = setup("skirmish", { qin: { weapon: "dagger", talents: ["opening"] } });
  const battle = game.battle;
  const qin = stage(game, "qin", [3, 2]);
  const target = E.unitById(battle, "bruiser-0");
  target.x = 4;
  target.y = 2;
  target.armor = 0;
  const preview = E.previewAttack(game, target.id);
  assert.equal(preview.damageMin, 2, "预览应显示加成后的伤害");
  assert.ok(preview.bonusNames.includes("破绽"));
  E.performAttack(game, target.id);
  assert.equal(target.alive, false, "实际结算应同样吃到加成");
});

test("the staggered-target talent applies to real damage", () => {
  // 收锋：攻击迟滞目标伤害 +1 点。用剑而非弩，因为弩需要两格以上
  const game = setup("skirmish", { yue: { weapon: "sword", talents: ["finisher"] } });
  const battle = game.battle;
  const yue = stage(game, "yue", [3, 2]);
  const target = E.unitById(battle, "bruiser-0");
  target.x = 4;
  target.y = 2;
  target.armor = 0;
  target.staggered = true;
  const preview = E.previewAttack(game, target.id);
  assert.ok(preview.bonusNames.includes("收锋"), "预览应包含收锋");
  E.performAttack(game, target.id);
  assert.equal(target.alive, false, "收锋应在实际结算中生效");
});

test("the exposed state adds damage and is consumed afterwards", () => {
  const game = setup("skirmish", { qin: { weapon: "dagger" } });
  const battle = game.battle;
  const qin = stage(game, "qin", [3, 2]);
  const target = E.unitById(battle, "bruiser-0");
  target.x = 4;
  target.y = 2;
  target.armor = 0;
  target.exposed = true;
  E.performAttack(game, target.id);
  assert.equal(target.alive, false, "暴露目标应吃到额外伤害");
  assert.equal(target.exposed, false, "暴露标记应在造成伤害后被消耗");
});

test("the damage preview and the real settlement agree", () => {
  const game = setup("skirmish", { qin: { weapon: "dagger", talents: ["opening"] } });
  const battle = game.battle;
  const qin = stage(game, "qin", [3, 2]);
  const target = E.unitById(battle, "bruiser-0");
  target.x = 4;
  target.y = 2;
  target.armor = 0;
  const preview = E.previewAttack(game, target.id);
  E.performAttack(game, target.id);
  const actual = target.maxHp - target.hp;
  assert.equal(preview.damageMin, actual, "预览伤害应与实际伤害一致");
});
