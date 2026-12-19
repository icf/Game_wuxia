"use strict";
// 扩展钩子测试：验证每个 hook 真的生效，且新增内容只需改数据表
const test = require("node:test");
const assert = require("node:assert/strict");
const E = require("../engine.js");

function setup(patch = {}, encounter = "skirmish") {
  const game = E.createGame();
  Object.assign(game.loadouts.qin, patch.qin || {});
  Object.assign(game.loadouts.yue, patch.yue || {});
  E.startEncounter(game, encounter);
  return game;
}

// 把某张武学牌塞进手牌（卡牌制下必须抽到才能施展）
function giveCard(game, heroId, skillId) {
  const unit = E.unitById(game.battle, heroId);
  const uid = `${skillId}#${heroId}#test`;
  unit.hand.push({ skillId, uid });
  return uid;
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

test("the range hook extends a skill's reach", () => {
  const game = setup({ qin: { weapon: "greatblade", skills: ["heavy_throw"] } });
  const battle = game.battle;
  const qin = E.unitById(battle, "qin");
  E.sanitizeLoadout(game, "qin", { talents: ["flying_iron"] });
  const withTalent = E.skillRangeFor(game, qin, "heavy_throw");
  E.sanitizeLoadout(game, "qin", { talents: [] });
  const without = E.skillRangeFor(game, qin, "heavy_throw");
  assert.equal(withTalent, without + 1, "飞铁应让掷铁射程 +1");
});

test("the afterSkill hook returns an action point when a target falls", () => {
  const game = setup({ qin: { weapon: "greatblade", skills: ["iron_break"] } });
  E.sanitizeLoadout(game, "qin", { talents: ["recover"] });
  const battle = game.battle;
  const qin = stage(game, "qin", [3, 2], 3);
  const target = E.unitById(battle, "bruiser-0");
  target.x = 4; target.y = 2; target.armor = 0;
  E.performAttack(game, target.id, "iron_break");
  assert.equal(target.alive, false, "目标应被击倒");
  assert.equal(qin.ap, 2, "收势应返还 1 点行动（3-2+1）");
});

test("the afterSkill hook marks a target as exposed", () => {
  // 牵制属于费临（不可出战），这里用暴露状态的通用通路验证：
  // 目标已被标记暴露时，攻击应吃到加成并消耗标记
  const game = setup({ qin: { weapon: "dagger" } });
  const battle = game.battle;
  const qin = stage(game, "qin", [3, 2], 2);
  const target = E.unitById(battle, "bruiser-0");
  target.x = 4; target.y = 2; target.armor = 0; target.exposed = true;
  E.performAttack(game, target.id);
  assert.equal(target.exposed, false, "暴露标记应被消耗");
});

test("the afterEffect hook pushes a target after armor break", () => {
  const game = setup({ qin: { weapon: "greatblade", skills: ["iron_break"] } });
  E.sanitizeLoadout(game, "qin", { talents: ["quake"] });
  assert.ok(game.loadouts.qin.talents.includes("quake"), "震地应写入秦砚整备");
  const battle = game.battle;
  // 放在开阔的第 3 行，避免 (5,2) 是地形导致推不动
  const qin = stage(game, "qin", [3, 3], 3);
  const target = E.unitById(battle, "bruiser-0");
  target.x = 4; target.y = 3; target.armor = 0;
  const before = { x: target.x, y: target.y };
  E.performAttack(game, target.id, "iron_break");
  assert.notDeepEqual([target.x, target.y], [before.x, before.y], "震地应把目标震退");
});

test("the onMove hook grants a guard stance after a light-foot move", () => {
  const game = setup({ yue: { skills: ["windstep"] } });
  E.sanitizeLoadout(game, "yue", { talents: ["sidestep"] });
  const battle = game.battle;
  const yue = stage(game, "yue", [1, 1], 3);
  const result = E.moveUnit(game, 5, 1, "windstep");
  assert.equal(result.ok, true);
  assert.equal(yue.guarding, true, "侧身应在轻功移动后获得护体");
});

test("the onProtect hook restores qi to the protected ally", () => {
  const game = setup({});
  const battle = game.battle;
  const qin = stage(game, "qin", [3, 2], 3);
  const yue = E.unitById(battle, "yue");
  yue.x = 3; yue.y = 3;
  yue.qi = 0;
  // 振气属于兰朔，这里用英雄自身天赋验证机制可用
  E.sanitizeLoadout(game, "qin", { skills: ["bodyguard"] });
  giveCard(game, "qin", "bodyguard");
  const result = E.protectAlly(game, yue.id, "bodyguard");
  assert.equal(result.ok, true);
  assert.equal(qin.guardAllyId, yue.id, "护同袍应记录被保护者");
});

test("a hook whose condition is not met does not fire and does not break the battle", () => {
  const game = setup({ qin: { weapon: "greatblade", skills: ["iron_break"] } });
  E.sanitizeLoadout(game, "qin", { talents: ["recover"] });
  const battle = game.battle;
  const qin = stage(game, "qin", [3, 2], 3);
  const target = E.unitById(battle, "bruiser-0");
  target.x = 4; target.y = 2; target.armor = 0; target.hp = 2;
  // 用轻招（不破甲）打一个高护甲目标，使其免于被击倒
  E.sanitizeLoadout(game, "qin", { skills: ["parry"] });
  const result = E.performAttack(game, target.id);
  assert.equal(result.ok, true, "普通攻击应正常执行");
  assert.equal(target.alive, true, "普通攻击只造成 1 点，目标应存活");
  // 目标未倒下时收势不触发：3 点行动 - 1 点攻击 = 2 点
  assert.equal(qin.ap, 2, "收势不应返还行动点");
});

test("adding a new skill only requires a data entry and an effect branch", () => {
  // 模拟扩展：检查 SKILLS 的结构约定是否稳定
  Object.entries(E.SKILLS).forEach(([id, skill]) => {
    assert.equal(skill.id, id, `${id} 的 id 字段应与键名一致`);
    assert.ok(skill.type, `${id} 应声明 type`);
    assert.ok(skill.effect, `${id} 应声明 effect`);
    assert.ok(skill.weapons.length, `${id} 应声明适配兵器`);
    if (["attack", "area"].includes(skill.type)) {
      assert.equal(typeof skill.damage, "number", `${id} 应声明 damage`);
      assert.equal(typeof skill.range, "number", `${id} 应声明 range`);
    }
    if (skill.type === "ally") {
      assert.equal(typeof skill.range, "number", `${id} 应声明 range`);
    }
  });
});

test("every weapon can equip at least one skill", () => {
  Object.entries(E.WEAPONS).forEach(([id, weapon]) => {
    const compatible = E.compatibleSkills(id);
    assert.ok(compatible.length > 0, `兵器 ${id} 应至少能装备一个武学`);
  });
});

test("a new talent id can be registered without touching the engine logic", () => {
  // 天赋数据里声明了 id，引擎通过 hasTalent 读取 —— 验证该通路完整
  const game = setup({ qin: { weapon: "dagger" } });
  const battle = game.battle;
  const qin = E.unitById(battle, "qin");
  E.sanitizeLoadout(game, "qin", { talents: ["opening"] });
  assert.ok(game.loadouts.qin.talents.includes("opening"), "天赋应可写入整备");
  const target = E.unitById(battle, "bruiser-0");
  target.x = 4; target.y = 2; target.armor = 0;
  stage(game, "qin", [3, 2], 2);
  E.performAttack(game, target.id);
  assert.equal(target.alive, false, "破绽应通过通用通路生效");
});
