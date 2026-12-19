"use strict";
// 不绑定设计的验证：英雄、兵器、武学三者自由搭配，但不适配要明确告知
const test = require("node:test");
const assert = require("node:assert/strict");
const E = require("../engine.js");

test("every hero can equip every weapon", () => {
  const weaponIds = Object.keys(E.WEAPONS);
  E.HEROES.forEach((hero) => {
    weaponIds.forEach((weaponId) => {
      const game = E.createGame();
      E.sanitizeLoadout(game, hero.id, { weapon: weaponId });
      assert.equal(game.loadouts[hero.id].weapon, weaponId,
        `${hero.name} 应能装备 ${E.WEAPONS[weaponId].name}`);
    });
  });
});

test("every skill can be equipped on every hero", () => {
  const skillIds = Object.keys(E.SKILLS);
  E.HEROES.forEach((hero) => {
    skillIds.forEach((skillId) => {
      const game = E.createGame();
      E.sanitizeLoadout(game, hero.id, { skills: [skillId] });
      assert.ok(game.loadouts[hero.id].skills.includes(skillId),
        `${hero.name} 应能装备 ${E.SKILLS[skillId].name}`);
    });
  });
});

test("the skill cap of four still applies", () => {
  const game = E.createGame();
  const skillIds = Object.keys(E.SKILLS).slice(0, 6);
  E.sanitizeLoadout(game, "qin", { skills: skillIds });
  assert.equal(game.loadouts.qin.skills.length, 4, "最多装备 4 招");
});

test("a mismatched weapon and skill can be equipped but not used", () => {
  const game = E.createGame();
  // 断岳是重兵招式，却装在短匕上
  E.sanitizeLoadout(game, "qin", { weapon: "dagger", skills: ["iron_break"] });
  assert.equal(game.loadouts.qin.weapon, "dagger");
  assert.ok(game.loadouts.qin.skills.includes("iron_break"), "应该允许装备");
  // 但适配性判断要说不合
  assert.equal(E.skillFitsWeapon("iron_break", "dagger"), false);
  assert.ok(E.skillFitReason("iron_break", "dagger").includes("不合"), "应说明不合");
});

test("a matching weapon and skill can be used", () => {
  const game = E.createGame();
  E.sanitizeLoadout(game, "qin", { weapon: "greatblade", skills: ["iron_break"] });
  assert.equal(E.skillFitsWeapon("iron_break", "greatblade"), true);
  assert.equal(E.skillFitReason("iron_break", "greatblade"), "", "合手时不应有原因");
});

test("the blocked reason names the skill and the mismatch", () => {
  const game = E.createGame();
  E.sanitizeLoadout(game, "qin", { weapon: "dagger", skills: ["iron_break"] });
  E.startEncounter(game, "skirmish");
  const qin = E.unitById(game.battle, "qin");
  const reason = E.skillBlockedReason(game, qin, "iron_break");
  assert.ok(reason.includes("断岳"), `应指明招式，实际: ${reason}`);
  assert.ok(reason.includes("不合"), `应说明不合手，实际: ${reason}`);
  assert.ok(reason.includes("短匕"), `应指明当前兵器，实际: ${reason}`);
});

test("getSkillOptions returns every skill with a fit flag", () => {
  const game = E.createGame();
  E.sanitizeLoadout(game, "qin", { weapon: "greatblade" });
  const options = E.getSkillOptions(game, "qin");
  assert.equal(options.length, Object.keys(E.SKILLS).length, "应返回全部武学");
  const ironBreak = options.find((o) => o.id === "iron_break");
  assert.equal(ironBreak.fits, true, "重刀配断岳应合手");
  const lunge = options.find((o) => o.id === "lunge");
  assert.equal(lunge.fits, false, "重刀配追风刺应不合");
  assert.ok(lunge.fitReason.includes("不合"), "不合项应给出原因");
});

test("the interface lists all weapons and flags mismatched skills", () => {
  const fs = require("node:fs");
  const path = require("node:path");
  const appSrc = fs.readFileSync(path.join(__dirname, "..", "app.js"), "utf8");
  // 兵器下拉不再用 hero.weapons，而是全部兵器
  assert.ok(appSrc.includes("Object.entries(E.WEAPONS)"), "兵器应列出全部选项");
  assert.ok(!appSrc.includes("hero.weapons.map"), "不应再受英雄武器列表限制");
  // 招式列表不再用 getSkillOptions 的过滤结果
  assert.ok(appSrc.includes("Object.entries(E.SKILLS)"), "招式应列出全部选项");
  // 不合手的招式要有视觉标记
  assert.ok(appSrc.includes("mismatch"), "不合手招式应有样式标记");
  assert.ok(appSrc.includes("fit-warning"), "应有警告提示块");
});

test("the stylesheet has styles for mismatched skills and fit warnings", () => {
  const fs = require("node:fs");
  const path = require("node:path");
  const css = fs.readFileSync(path.join(__dirname, "..", "style.css"), "utf8");
  assert.ok(css.includes(".skill-chip.mismatch"), "缺少不合手样式");
  assert.ok(css.includes(".fit-warning"), "缺少警告块样式");
});
