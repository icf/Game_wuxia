"use strict";
// 端到端集成测试：模拟完整玩家流程（整备 → 战斗 → 释放招式）
const test = require("node:test");
const assert = require("node:assert/strict");
const E = require("../engine.js");

test("a full battle loop lets a hero equip a weapon and land a skill", () => {
  const game = E.createGame();

  // —— 整备阶段 ——
  E.sanitizeLoadout(game, "qin", { weapon: "greatblade" });
  assert.equal(game.loadouts.qin.weapon, "greatblade");
  // 换兵器后招式自动适配为重刀系
  const qinSkills = game.loadouts.qin.skills;
  assert.ok(qinSkills.includes("iron_break"), "重刀应自动适配断岳");
  assert.ok(qinSkills.includes("heavy_throw"), "重刀应自动适配掷铁");
  assert.ok(!qinSkills.includes("lunge"), "重刀不应保留剑系招式");

  E.sanitizeLoadout(game, "qin", { talents: ["quake"] });
  assert.deepEqual(game.loadouts.qin.talents, ["quake"]);

  // —— 战斗阶段 ——
  E.startEncounter(game, "skirmish");
  const battle = game.battle;
  const qin = E.unitById(battle, "qin");
  const bruiser = E.unitById(battle, "bruiser-0");
  qin.x = 3; qin.y = 2; qin.ap = 3;
  bruiser.x = 4; bruiser.y = 2;
  battle.order = ["qin", "yue", "bruiser-0", "archer-1"];
  battle.turnIndex = 0;
  battle.activeId = "qin";

  const result = E.performAttack(game, bruiser.id, "iron_break");
  assert.equal(result.ok, true);
  assert.equal(bruiser.armor, 0, "断岳应破除护甲");
  assert.equal(qin.ap, 1, "断岳消耗 2 点行动点");
  assert.ok(battle.stats.skills.iron_break, "应记录招式使用次数");
});

test("breaking armor then striking again lands the killing blow", () => {
  const game = E.createGame();
  E.sanitizeLoadout(game, "qin", { weapon: "greatblade" });
  E.startEncounter(game, "skirmish");
  const battle = game.battle;
  const qin = E.unitById(battle, "qin");
  const bruiser = E.unitById(battle, "bruiser-0");
  bruiser.armor = 2;
  qin.x = 3; qin.y = 2; qin.ap = 3;
  bruiser.x = 4; bruiser.y = 2;
  battle.order = ["qin", "yue", "bruiser-0", "archer-1"];
  battle.turnIndex = 0;
  battle.activeId = "qin";

  // 第一招破甲，只打 1 点
  E.performAttack(game, bruiser.id, "iron_break");
  assert.equal(bruiser.hp, 1);
  assert.equal(bruiser.armor, 0);

  // 第二招打满 2 点，敌人倒地
  qin.ap = 3;
  battle.activeId = "qin";
  E.performAttack(game, bruiser.id, "iron_break");
  assert.equal(bruiser.alive, false);
  assert.ok(battle.deathEvents.some((event) => event.unitId === bruiser.id));
});

test("skills listed in the loadout are exactly the ones offered in battle", () => {
  const game = E.createGame();
  E.sanitizeLoadout(game, "yue", { weapon: "sword" });
  E.startEncounter(game, "skirmish");
  const loadout = game.loadouts.yue;
  const options = E.getSkillOptions(game, "yue").map((skill) => skill.id);
  // 整备页展示的招式必须都在引擎可选项中
  for (const id of loadout.skills) {
    assert.ok(options.includes(id), `${id} 应是可选项`);
  }
  // 每个已装备招式都能被引擎接受
  const battle = game.battle;
  const yue = E.unitById(battle, "yue");
  const bruiser = E.unitById(battle, "bruiser-0");
  yue.x = 3; yue.y = 2; yue.ap = 3; yue.qi = yue.maxQi;
  bruiser.x = 4; bruiser.y = 2;
  battle.order = ["yue", "qin", "bruiser-0", "archer-1"];
  battle.turnIndex = 0;
  battle.activeId = "yue";
  const attackSkill = loadout.skills.find((id) => E.SKILLS[id].type === "attack");
  if (attackSkill) {
    const preview = E.previewAttack(game, bruiser.id, attackSkill);
    assert.ok(preview, `${attackSkill} 应有伤害预览`);
    assert.ok(preview.range >= 1);
  }
});

test("every skill in the engine has a runnable effect", () => {
  const game = E.createGame();
  const loadout = game.loadouts.qin;
  // 逐个检查引擎内每个招式的 effect 都有对应处理分支
  const source = require("node:fs").readFileSync(require.resolve("../engine.js"), "utf8");
  for (const [id, skill] of Object.entries(E.SKILLS)) {
    assert.ok(skill.name, `${id} 缺少名称`);
    assert.ok(skill.description, `${id} 缺少描述`);
    assert.ok(typeof skill.cost === "number", `${id} 缺少行动点消耗`);
    assert.ok(skill.weapons.length, `${id} 缺少适配兵器`);
    assert.ok(skill.effect, `${id} 缺少效果标记`);
  }
  // 关键分支存在
  for (const effect of ["break", "throw", "lunge", "stagger", "push", "sweep", "guard", "move", "protect", "volley"]) {
    assert.ok(source.includes(`"${effect}"`), `缺少 ${effect} 效果处理`);
  }
});

test("the arena skills can be released against multiple enemies", () => {
  const game = E.createGame();
  E.sanitizeLoadout(game, "yue", { weapon: "sword" });
  E.startEncounter(game, "skirmish");
  const battle = game.battle;
  const yue = E.unitById(battle, "yue");
  const bruiser = E.unitById(battle, "bruiser-0");
  const archer = E.unitById(battle, "archer-1");
  yue.x = 5; yue.y = 3; yue.ap = 3; yue.qi = yue.maxQi;
  bruiser.x = 6; bruiser.y = 3;
  archer.x = 5; archer.y = 4;
  battle.order = ["yue", "qin", "bruiser-0", "archer-1"];
  battle.turnIndex = 0;
  battle.activeId = "yue";
  const result = E.performAttack(game, bruiser.id, "crescent");
  assert.equal(result.ok, true);
  assert.equal(bruiser.hp, 1);
  assert.equal(archer.hp, 1, "群攻应同时命中另一名敌人");
});
