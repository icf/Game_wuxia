"use strict";
// 整备自由度测试：兵器、饰品、天赋可自由选择；牌库固定不可选。
const test = require("node:test");
const assert = require("node:assert");
const path = require("node:path");
const E = require(path.join(__dirname, "..", "engine.js"));

function setup(encounter = "skirmish") {
  const game = E.createGame();
  E.startEncounter(game, encounter);
  return game;
}

function stage(game, heroId, ap = 3) {
  const battle = game.battle;
  const unit = E.unitById(battle, heroId);
  unit.ap = ap;
  battle.order = [heroId, ...battle.order.filter((id) => id !== heroId)];
  battle.turnIndex = 0;
  battle.activeId = heroId;
  return unit;
}

test("any hero can equip any weapon", () => {
  const game = setup();
  Object.keys(E.WEAPONS).forEach((weaponId) => {
    E.HEROES.forEach((hero) => {
      E.sanitizeLoadout(game, hero.id, { weapon: weaponId });
      assert.equal(game.loadouts[hero.id].weapon, weaponId,
        `${hero.name} 应能装备 ${E.WEAPONS[weaponId].name}`);
    });
  });
});

test("any hero can equip any accessory", () => {
  const game = setup();
  Object.keys(E.ACCESSORIES).forEach((accessoryId) => {
    E.HEROES.forEach((hero) => {
      E.sanitizeLoadout(game, hero.id, { accessory: accessoryId });
      assert.equal(game.loadouts[hero.id].accessory, accessoryId);
    });
  });
});

test("both base cards fit every weapon", () => {
  Object.keys(E.WEAPONS).forEach((weaponId) => {
    E.BASE_CARDS.forEach((skillId) => {
      assert.equal(E.skillFitsWeapon(skillId, weaponId), true,
        `${E.SKILLS[skillId].name} 应当适配 ${E.WEAPONS[weaponId].name}`);
    });
  });
});

test("a base card never reports a fit problem", () => {
  Object.keys(E.WEAPONS).forEach((weaponId) => {
    E.BASE_CARDS.forEach((skillId) => {
      assert.equal(E.skillFitReason(skillId, weaponId), "",
        "基础牌不应有适配问题");
    });
  });
});

test("a hero can equip every talent they own", () => {
  const game = setup();
  E.HEROES.forEach((hero) => {
    hero.talents.forEach((talent) => {
      E.sanitizeLoadout(game, hero.id, { talents: [talent.id] });
      assert.ok(game.loadouts[hero.id].talents.includes(talent.id),
        `${hero.name} 应能装备天赋「${talent.name}」`);
    });
  });
});

test("the deck does not depend on the loadout", () => {
  const game = setup();
  const qin = E.unitById(game.battle, "qin");
  const deckBefore = [...qin.deck, ...qin.hand].map((card) => card.skillId).sort().join(",");

  // 换兵器、换天赋都不应影响牌库
  E.sanitizeLoadout(game, "qin", { weapon: "greatblade", talents: ["opening"] });
  E.startEncounter(game, "skirmish");
  const fresh = E.unitById(game.battle, "qin");
  const deckAfter = [...fresh.deck, ...fresh.hand].map((card) => card.skillId).sort().join(",");
  assert.equal(deckAfter, deckBefore, "牌库不受整备影响");
});

test("the interface lists every weapon", () => {
  const appSource = require("node:fs").readFileSync(
    path.join(__dirname, "..", "app.js"), "utf8");
  assert.ok(appSource.includes("Object.entries(E.WEAPONS)"),
    "整备页应列出全部兵器");
});

test("the setup screen explains the fixed deck instead of offering a picker", () => {
  const appSource = require("node:fs").readFileSync(
    path.join(__dirname, "..", "app.js"), "utf8");
  assert.ok(appSource.includes("deckInfo"), "整备页应展示牌库说明");
  assert.ok(!appSource.includes("data-skill-hero"),
    "整备页不应再有武学选择器");
});

test("a base card can be played regardless of the equipped weapon", () => {
  const game = setup();
  Object.keys(E.WEAPONS).forEach((weaponId) => {
    E.sanitizeLoadout(game, "qin", { weapon: weaponId });
    E.startEncounter(game, "skirmish");
    const qin = stage(game, "qin", 3);
    const target = qin.hand.find((card) => card.skillId === "brace");
    const result = E.playBuffCard(game, "brace", target.uid);
    assert.equal(result.ok, true, `装备 ${E.WEAPONS[weaponId].name} 时应能打出防御`);
  });
});
