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

test("the boss also has two health and attacks through its warning area", () => {
  const game = setup("boss");
  const boss = game.battle.units.find((unit) => unit.kind === "boss");
  assert.equal(boss.maxHp, 2);
  assert.equal(boss.power, 22);
  assert.equal(game.battle.units.filter((unit) => unit.team === "hero").length, 2);
});

test("victory advances from the skirmish to the boss setup", () => {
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
  assert.equal(game.nextEncounter, "boss");
});
