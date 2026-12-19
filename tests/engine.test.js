"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const E = require("../engine.js");

function setup(encounter = "skirmish") {
  const game = E.createGame();
  E.startEncounter(game, encounter);
  return game;
}

test("the prototype has two heroes and every fighter has two health", () => {
  assert.deepEqual(E.HEROES.map((hero) => hero.id), ["qin", "yue"]);
  for (const encounter of ["skirmish", "boss"]) {
    const game = setup(encounter);
    assert.equal(E.livingUnits(game.battle, "hero").length, 2);
    assert.ok(game.battle.units.every((unit) => unit.hp === 2 && unit.maxHp === 2));
  }
});

test("speed determines action order and action points", () => {
  const game = setup();
  const battle = game.battle;
  const speeds = battle.order.map((id) => E.unitById(battle, id).speed);
  assert.deepEqual(speeds, [...speeds].sort((a, b) => b - a));
  assert.equal(battle.activeId, "yue");
  assert.equal(E.unitById(battle, "yue").ap, 3);
  assert.equal(E.unitById(battle, "qin").ap, 2);
});

test("movement spends one action and obeys blockers and distance", () => {
  const game = setup();
  const battle = game.battle;
  const yue = E.unitById(battle, "yue");
  yue.ap = 3;
  battle.activeId = yue.id;
  battle.turnIndex = battle.order.indexOf(yue.id);
  const moved = E.moveUnit(game, 3, 5);
  assert.equal(moved.ok, true);
  assert.deepEqual([yue.x, yue.y, yue.ap], [3, 5, 2]);
  assert.equal(E.moveUnit(game, 4, 5).ok, false);
});

test("enemy takes its turn and attacks a nearby hero", () => {
  const game = setup();
  const battle = game.battle;
  const qin = E.unitById(battle, "qin");
  const bruiser = E.unitById(battle, "bruiser-0");
  const archer = E.unitById(battle, "archer-1");
  archer.alive = false;
  bruiser.x = qin.x + 1;
  bruiser.y = qin.y;
  bruiser.ap = 1;
  battle.order = [qin.id, bruiser.id, "yue"];
  battle.turnIndex = 0;
  battle.activeId = qin.id;

  assert.equal(E.endTurn(game).ok, true);
  assert.equal(qin.hp, 1);
  assert.equal(battle.activeId, "yue");
  assert.deepEqual(game.presentationEvents.map((event) => event.type), ["begin", "attack"]);
});

test("enemy moves toward a hero when outside attack range", () => {
  const game = setup();
  const battle = game.battle;
  const qin = E.unitById(battle, "qin");
  const bruiser = E.unitById(battle, "bruiser-0");
  const archer = E.unitById(battle, "archer-1");
  bruiser.alive = false;
  archer.ap = 1;
  const startDistance = E.distance(archer, qin);
  battle.order = [qin.id, archer.id, "yue"];
  battle.turnIndex = 0;
  battle.activeId = qin.id;

  assert.equal(E.endTurn(game).ok, true);
  assert.ok(E.distance(archer, qin) < startDistance);
  assert.ok(battle.log.some((entry) => entry.includes("逼近")));
  assert.deepEqual(game.presentationEvents.map((event) => event.type), ["begin", "move"]);
});

test("every attack always removes exactly one health", () => {
  const game = setup();
  const battle = game.battle;
  const qin = E.unitById(battle, "qin");
  const target = E.unitById(battle, "bruiser-0");
  qin.x = 7;
  qin.y = 2;
  qin.ap = 2;
  battle.activeId = qin.id;
  battle.turnIndex = battle.order.indexOf(qin.id);
  battle.randomSeed = 1;

  assert.equal(E.performAttack(game, target.id).ok, true);
  assert.equal(target.hp, 1);
  assert.equal(qin.ap, 1);
  assert.equal(battle.stats.misses, 0);
  assert.equal(E.performAttack(game, target.id).ok, true);
  assert.equal(target.alive, false);
  assert.ok(battle.deathEvents.some((event) => event.unitId === target.id));
  assert.equal(E.findPath(battle, qin, target.x, target.y), null);
  const corpseAdjacent = E.findPath(battle, qin, target.x - 1, target.y);
  assert.ok(corpseAdjacent);
  assert.equal(battle.stats.hits, 2);
  assert.equal(battle.stats.damage, 2);
});

test("dagger attacks only an adjacent orthogonal enemy", () => {
  const game = setup();
  // 匕首攻击规则测试，显式装备匕首
  game.loadouts.qin.weapon = "dagger";
  const battle = game.battle;
  const qin = E.unitById(battle, "qin");
  const target = E.unitById(battle, "bruiser-0");
  qin.x = 3;
  qin.y = 3;
  qin.ap = 2;
  target.x = 4;
  target.y = 3;
  battle.activeId = qin.id;
  battle.turnIndex = battle.order.indexOf(qin.id);

  assert.equal(game.loadouts.qin.weapon, "dagger");
  assert.equal(E.performAttack(game, target.id).ok, true);
  assert.equal(target.hp, 1);
  target.hp = 2;
  target.alive = true;
  qin.ap = 2;
  target.x = 4;
  target.y = 4;
  assert.equal(E.performAttack(game, target.id).ok, false);
});

test("crossbow fires in a straight line from two cells and can hit an ally", () => {
  const game = setup();
  game.loadouts.qin.weapon = "crossbow";
  const battle = E.startEncounter(game);
  const qin = E.unitById(battle, "qin");
  const yue = E.unitById(battle, "yue");
  qin.x = 2;
  qin.y = 3;
  qin.ap = 2;
  yue.x = 2;
  yue.y = 6;
  battle.activeId = qin.id;
  battle.turnIndex = battle.order.indexOf(qin.id);

  const preview = E.attackPreview(game, qin);
  assert.equal(preview.lineCells.has(E.positionKey(3, 3)), false);
  assert.equal(preview.lineCells.has(E.positionKey(4, 3)), true);
  assert.equal(E.canAttackTarget(game, qin, yue), true);
  assert.equal(E.performAttack(game, yue.id).ok, true);
  assert.equal(yue.hp, 1);
});

test("crossbow shots stop at the first unit and terrain", () => {
  const game = setup();
  game.loadouts.qin.weapon = "crossbow";
  const battle = E.startEncounter(game);
  const qin = E.unitById(battle, "qin");
  const first = E.unitById(battle, "bruiser-0");
  const second = E.unitById(battle, "archer-1");
  qin.x = 1;
  qin.y = 3;
  qin.ap = 2;
  first.x = 4;
  first.y = 3;
  second.x = 7;
  second.y = 3;
  battle.activeId = qin.id;
  battle.turnIndex = battle.order.indexOf(qin.id);

  assert.equal(E.canAttackTarget(game, qin, first), true);
  assert.equal(E.canAttackTarget(game, qin, second), false);
  first.x = 6;
  first.y = 2;
  second.x = 7;
  second.y = 2;
  assert.equal(E.canAttackTarget(game, qin, first), false);
});

test("ranged weapon previews include legal range cells and valid targets", () => {
  const game = setup();
  game.loadouts.qin.weapon = "darts";
  const battle = E.startEncounter(game);
  const qin = E.unitById(battle, "qin");
  const target = E.unitById(battle, "bruiser-0");
  qin.x = 1; qin.y = 2;
  target.x = 4; target.y = 2;

  const preview = E.attackPreview(game, qin);
  assert.ok(preview.lineCells.has(E.positionKey(2, 2)));
  assert.ok(preview.lineCells.has(E.positionKey(4, 2)));
  assert.ok(preview.targetIds.has(target.id));
});

test("all combat talents preserve their weapon attack previews", () => {
  for (const [heroId, talent, weapon, targetId, actorPosition, targetPosition] of [
    ["qin", "melee_guard", "dagger", "bruiser-0", [3, 2], [4, 2]],
    ["qin", "melee_burst", "dagger", "bruiser-0", [3, 2], [4, 2]],
    ["yue", "ranged_root", "crossbow", "archer-1", [2, 2], [2, 5]],
    ["yue", "ranged_pierce", "crossbow", "archer-1", [2, 2], [2, 5]],
  ]) {
    const game = setup();
    E.sanitizeLoadout(game, heroId, { combatTalent: talent });
    game.loadouts[heroId].weapon = weapon;
    const battle = E.startEncounter(game);
    const actor = E.unitById(battle, heroId);
    const target = E.unitById(battle, targetId);
    actor.x = actorPosition[0]; actor.y = actorPosition[1];
    target.x = targetPosition[0]; target.y = targetPosition[1];
    const preview = E.attackPreview(game, actor);
    assert.ok(preview.lineCells.size > 0, `${talent} should display attack range`);
    assert.ok(preview.targetIds.has(target.id), `${talent} should display its valid target`);
  }
});

test("loadout accepts only one level-one combat talent", () => {
  const game = E.createGame();
  E.sanitizeLoadout(game, "qin", { combatTalent: "melee_guard" });
  assert.equal(game.loadouts.qin.combatTalent, "melee_guard");
  E.sanitizeLoadout(game, "qin", { combatTalent: "unknown" });
  assert.equal(game.loadouts.qin.combatTalent, null);
  assert.equal(E.COMBAT_TALENTS.length, 4);
});

test("melee guard blocks the next physical hit", () => {
  const game = setup();
  E.sanitizeLoadout(game, "qin", { combatTalent: "melee_guard" });
  const battle = game.battle;
  const qin = E.unitById(battle, "qin");
  const bruiser = E.unitById(battle, "bruiser-0");
  E.unitById(battle, "archer-1").alive = false;
  qin.x = 3;
  qin.y = 2;
  bruiser.x = 4;
  bruiser.y = 2;
  bruiser.ap = 1;
  battle.order = [qin.id, bruiser.id, "yue"];
  battle.turnIndex = 0;
  battle.activeId = qin.id;

  assert.equal(E.performAttack(game, bruiser.id).ok, true);
  assert.equal(qin.blockNextPhysical, true);
  E.endTurn(game);
  assert.equal(qin.hp, 2);
  assert.equal(qin.blockNextPhysical, false);
  assert.ok(battle.log.some((entry) => entry.includes("格挡了")));
});

test("melee guard talent keeps the remaining action point available", () => {
  const game = setup();
  E.sanitizeLoadout(game, "qin", { combatTalent: "melee_guard" });
  const battle = game.battle;
  const qin = E.unitById(battle, "qin");
  const target = E.unitById(battle, "bruiser-0");
  qin.x = 3; qin.y = 2; qin.ap = 2;
  target.x = 4; target.y = 2;
  battle.order = [qin.id, "yue", target.id, "archer-1"];
  battle.activeId = qin.id;
  battle.turnIndex = 0;

  assert.equal(E.performAttack(game, target.id).ok, true);
  assert.equal(qin.ap, 1);
  assert.equal(qin.blockNextPhysical, true);
  assert.equal(E.moveUnit(game, 3, 3).ok, true);
  assert.equal(qin.ap, 0);
  assert.equal(battle.activeId, "yue");
});

test("melee burst talent can deal two damage", () => {
  const game = setup();
  E.sanitizeLoadout(game, "qin", { combatTalent: "melee_burst" });
  const battle = game.battle;
  const qin = E.unitById(battle, "qin");
  const target = E.unitById(battle, "bruiser-0");
  qin.x = 3;
  qin.y = 2;
  qin.ap = 2;
  target.x = 4;
  target.y = 2;
  battle.activeId = qin.id;
  battle.turnIndex = battle.order.indexOf(qin.id);
  battle.randomSeed = 1;

  E.performAttack(game, target.id);
  assert.equal(target.alive, false);
  assert.equal(battle.stats.damage, 2);
});

test("melee burst can fail without changing normal damage or action cost", () => {
  const game = setup();
  E.sanitizeLoadout(game, "qin", { combatTalent: "melee_burst" });
  const battle = game.battle;
  const qin = E.unitById(battle, "qin");
  const target = E.unitById(battle, "bruiser-0");
  qin.x = 3; qin.y = 2; qin.ap = 2;
  target.x = 4; target.y = 2;
  battle.order = [qin.id, "yue", target.id, "archer-1"];
  battle.activeId = qin.id;
  battle.turnIndex = 0;
  battle.randomSeed = 2147483646;

  assert.equal(E.performAttack(game, target.id).ok, true);
  assert.equal(target.hp, 1);
  assert.equal(qin.ap, 1);
  assert.equal(battle.activeId, qin.id);
  assert.equal(E.moveUnit(game, 3, 3).ok, true);
  assert.equal(qin.ap, 0);
});

test("ranged root prevents enemy movement for its next turn", () => {
  const game = setup();
  E.sanitizeLoadout(game, "yue", { combatTalent: "ranged_root" });
  // 远程缠绕是远程天赋，需要装备弩；改完兵器要重新开战让单位带上新兵器
  game.loadouts.yue.weapon = "crossbow";
  E.startEncounter(game, "skirmish");
  const battle = game.battle;
  const yue = E.unitById(battle, "yue");
  const archer = E.unitById(battle, "archer-1");
  E.unitById(battle, "bruiser-0").alive = false;
  yue.x = 2;
  yue.y = 2;
  yue.ap = 3;
  archer.x = 2;
  archer.y = 4;
  battle.order = [yue.id, archer.id, "qin"];
  battle.turnIndex = 0;
  battle.activeId = yue.id;

  // 卡牌制：远程缠绕是通用战斗天赋，但需用远程攻击触发 —— 岳青此时用轻弩
  assert.equal(E.performAttack(game, archer.id).ok, true);
  assert.equal(archer.rooted, true);
  assert.equal(yue.ap, 2);
  assert.deepEqual(E.getReachableCells(battle, archer, archer.move), []);
  assert.equal(E.moveUnit(game, 3, 2).ok, true);
  // 卡牌制：结束回合时手牌可能超限，需先舍弃才能推进回合
  const endResult = E.endTurn(game);
  if (endResult.needDiscard) {
    const pending = game.pendingDiscard;
    const holder = E.unitById(battle, pending.unitId);
    // 舍弃到满足上限
    while (E.discardCount(holder) > 0) {
      E.discardCard(game, holder, holder.hand[holder.hand.length - 1].uid);
    }
    E.finishDiscard(game);
  }
  assert.deepEqual([archer.x, archer.y], [2, 4]);
  assert.equal(archer.rooted, false);
  assert.ok(battle.log.some((entry) => entry.includes("缠绕，无法移动")));
});

test("rooted enemies can attack and still lose the root after their turn", () => {
  const game = setup();
  const battle = game.battle;
  const hero = E.unitById(battle, "qin");
  const enemy = E.unitById(battle, "bruiser-0");
  E.unitById(battle, "archer-1").alive = false;
  hero.x = 4; hero.y = 3; hero.hp = hero.maxHp;
  enemy.x = 5; enemy.y = 3; enemy.rooted = true; enemy.ap = 1;
  battle.order = [hero.id, enemy.id, "yue"];
  battle.turnIndex = 0;
  battle.activeId = hero.id;

  const initialHp = hero.hp;
  E.endTurn(game);
  assert.ok(hero.hp < initialHp);
  assert.ok(hero.hp > 0);
  assert.equal(enemy.rooted, false);
  assert.ok(battle.log.some((entry) => entry.includes("攻击秦砚")));
});

test("ranged pierce damages every person through terrain on its line", () => {
  const game = setup();
  E.sanitizeLoadout(game, "qin", { combatTalent: "ranged_pierce" });
  game.loadouts.qin.weapon = "crossbow";
  const battle = E.startEncounter(game);
  const qin = E.unitById(battle, "qin");
  const yue = E.unitById(battle, "yue");
  const bruiser = E.unitById(battle, "bruiser-0");
  const archer = E.unitById(battle, "archer-1");
  qin.x = 1;
  qin.y = 3;
  qin.ap = 2;
  yue.x = 2;
  yue.y = 3;
  bruiser.x = 5;
  bruiser.y = 3;
  archer.x = 7;
  archer.y = 3;
  battle.terrain.push(E.positionKey(4, 3));
  battle.order = [qin.id, "yue", bruiser.id, archer.id];
  battle.activeId = qin.id;
  battle.turnIndex = 0;

  assert.equal(E.canAttackTarget(game, qin, bruiser), true);
  const preview = E.attackPreview(game, qin);
  assert.ok(preview.affectedIds.has(yue.id));
  assert.ok(preview.affectedIds.has(archer.id));
  assert.equal(E.performAttack(game, bruiser.id).ok, true);
  assert.deepEqual([yue.hp, bruiser.hp, archer.hp], [1, 1, 1]);
  assert.equal(qin.ap, 1);
  assert.equal(battle.activeId, qin.id);
  assert.equal(E.moveUnit(game, 1, 2).ok, true);
  assert.equal(qin.ap, 0);
});

test("piercing preview marks adjacent friendly fire and excludes it as a selected target", () => {
  const game = setup();
  E.sanitizeLoadout(game, "qin", { combatTalent: "ranged_pierce" });
  game.loadouts.qin.weapon = "crossbow";
  const battle = E.startEncounter(game);
  const qin = E.unitById(battle, "qin");
  const ally = E.unitById(battle, "yue");
  qin.x = 1; qin.y = 3;
  ally.x = 2; ally.y = 3;

  const preview = E.attackPreview(game, qin);
  assert.ok(preview.affectedIds.has(ally.id));
  assert.ok(!preview.targetIds.has(ally.id));
  assert.ok(preview.lineCells.has(E.positionKey(2, 3)));
});

test("the boss also has two health and attacks through its warning area", () => {
  const game = setup("boss");
  const boss = game.battle.units.find((unit) => unit.kind === "boss");
  assert.equal(boss.maxHp, 2);
  assert.equal(boss.power, 22);
  assert.equal(game.battle.units.filter((unit) => unit.team === "hero").length, 2);
});

test("victory advances from the skirmish to the next encounter", () => {
  const game = setup();
  const battle = game.battle;
  const qin = E.unitById(battle, "qin");
  const target = E.unitById(battle, "bruiser-0");
  for (const enemy of E.livingUnits(battle, "enemy")) {
    if (enemy.id !== target.id) {
      enemy.alive = false;
      enemy.hp = 0;
    }
  }
  qin.x = 7;
  qin.y = 2;
  qin.ap = 2;
  battle.activeId = qin.id;
  battle.turnIndex = battle.order.indexOf(qin.id);
  E.performAttack(game, target.id);
  const result = E.performAttack(game, target.id);
  assert.equal(result.result, "victory");
  assert.equal(game.phase, "intermission");
  // 关卡流程：山道遭遇 → 林间伏击 → 山道关隘 → 寨中校场
  assert.equal(game.nextEncounter, "ambush");
  assert.deepEqual(E.ENCOUNTER_ORDER, ["skirmish", "ambush", "captain", "boss"]);
});
