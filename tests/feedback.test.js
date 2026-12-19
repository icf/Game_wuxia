"use strict";
// 视听表现层测试：音效模块、特效模块与战斗事件流
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const E = require("../engine.js");

const AUDIO_SRC = fs.readFileSync(path.join(__dirname, "..", "audio.js"), "utf8");
const FX_SRC = fs.readFileSync(path.join(__dirname, "..", "fx.js"), "utf8");

function loadModule(source, name) {
  const sandbox = {
    console,
    setTimeout,
    clearTimeout,
    Math,
    Date,
  };
  sandbox.globalThis = sandbox;
  sandbox.window = sandbox;
  sandbox.document = {
    addEventListener() {},
    querySelector: () => null,
    createElement: () => ({ style: {}, classList: { add() {}, remove() {} }, remove() {} }),
    body: { appendChild() {} },
  };
  vm.runInNewContext(source, sandbox);
  return sandbox[name];
}

test("the audio module exposes a named effect for every battle sound", () => {
  const JianghuAudio = loadModule(AUDIO_SRC, "JianghuAudio");
  assert.ok(JianghuAudio, "音频模块应导出全局对象");
  const expected = [
    "move", "slash", "heavy", "skill", "hit", "critical",
    "guard", "pickup", "defeat", "warning", "enrage", "victory",
  ];
  expected.forEach((name) => {
    assert.equal(typeof JianghuAudio.sfx[name], "function", `缺少音效 ${name}`);
  });
});

test("the audio module can be enabled and disabled without throwing", () => {
  const JianghuAudio = loadModule(AUDIO_SRC, "JianghuAudio");
  JianghuAudio.setEnabled(false);
  assert.equal(JianghuAudio.isEnabled(), false);
  // 关闭状态下播放不应抛错
  JianghuAudio.play("slash");
  JianghuAudio.setEnabled(true);
  assert.equal(JianghuAudio.isEnabled(), true);
});

test("the fx module exposes the expected battle effects", () => {
  const JianghuFX = loadModule(FX_SRC, "JianghuFX");
  assert.ok(JianghuFX, "特效模块应导出全局对象");
  ["shake", "damageNumber", "flash", "impact", "gainText"].forEach((name) => {
    assert.equal(typeof JianghuFX[name], "function", `缺少特效 ${name}`);
  });
});

test("the fx module never throws when the board is missing", () => {
  const JianghuFX = loadModule(FX_SRC, "JianghuFX");
  // 没有棋盘节点时调用也不应抛错
  JianghuFX.shake(1);
  JianghuFX.damageNumber("nobody", 2);
  JianghuFX.flash("nobody");
  JianghuFX.impact("nobody", "heavy");
});

test("the engine records a battle event for every damage dealt", () => {
  const game = E.createGame();
  E.startEncounter(game, "skirmish");
  const battle = game.battle;
  const qin = E.unitById(battle, "qin");
  const bruiser = E.unitById(battle, "bruiser-0");
  qin.x = 7; qin.y = 2; qin.ap = 2;
  bruiser.x = 8; bruiser.y = 2;
  battle.activeId = qin.id;
  battle.turnIndex = battle.order.indexOf(qin.id);
  E.performAttack(game, bruiser.id);
  assert.ok(battle.fxEvents.length > 0, "攻击应记录表现事件");
  const event = battle.fxEvents[0];
  assert.equal(event.targetId, bruiser.id);
  assert.equal(event.damage, 1);
  assert.equal(event.type, "normal");
});

test("a blocked attack records a blocked event", () => {
  const game = E.createGame();
  E.startEncounter(game, "skirmish");
  const battle = game.battle;
  const qin = E.unitById(battle, "qin");
  const bruiser = E.unitById(battle, "bruiser-0");
  qin.x = 7; qin.y = 2; qin.ap = 2;
  bruiser.x = 8; bruiser.y = 2;
  // 卸力蓄势在目标身上，攻击应被格挡
  bruiser.blockNextPhysical = true;
  battle.activeId = qin.id;
  battle.turnIndex = battle.order.indexOf(qin.id);
  E.performAttack(game, bruiser.id);
  assert.ok(battle.fxEvents.some((event) => event.type === "blocked"), "格挡应记录 blocked 事件");
});

test("a heavy hit records a heavy event", () => {
  const game = E.createGame();
  E.startEncounter(game, "skirmish");
  const battle = game.battle;
  const qin = E.unitById(battle, "qin");
  const bruiser = E.unitById(battle, "bruiser-0");
  qin.x = 7; qin.y = 2; qin.ap = 2;
  bruiser.x = 8; bruiser.y = 2; bruiser.armor = 0; bruiser.hp = 2; bruiser.alive = true;
  battle.order = ["qin", "yue", "bruiser-0", "archer-1"];
  battle.turnIndex = 0;
  battle.activeId = "qin";
  // 重击加成让伤害达到 2 点
  qin.nextAttackBonus = 1;
  E.performAttack(game, bruiser.id);
  const events = E.fxEventsSince(battle, 0);
  assert.ok(events.some((event) => event.type === "heavy"), "2 点伤害应记录 heavy 事件");
});

test("the combat screen renders the sound toggle", () => {
  const appSrc = fs.readFileSync(path.join(__dirname, "..", "app.js"), "utf8");
  assert.ok(appSrc.includes("toggle-sound"), "应渲染音效开关");
  assert.ok(appSrc.includes("JianghuAudio"), "应调用音频模块");
  assert.ok(appSrc.includes("JianghuFX"), "应调用特效模块");
});

test("the html loads the audio and fx modules before the app", () => {
  const html = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8");
  const audioIndex = html.indexOf("audio.js");
  const fxIndex = html.indexOf("fx.js");
  const appIndex = html.indexOf("app.js");
  assert.ok(audioIndex > 0, "应引入 audio.js");
  assert.ok(fxIndex > 0, "应引入 fx.js");
  assert.ok(audioIndex < appIndex, "audio.js 必须在 app.js 之前加载");
  assert.ok(fxIndex < appIndex, "fx.js 必须在 app.js 之前加载");
});
