"use strict";
// 表现层回归测试：动画去重与技能范围提示
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const E = require("../engine.js");

test("battle events carry a sequence number for deduplication", () => {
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
  const events = battle.fxEvents;
  assert.ok(events.length > 0, "应记录表现事件");
  assert.ok(events.every((e) => typeof e.seq === "number"), "每个事件都应带 seq");
  assert.ok(events[0].seq > 0, "seq 应为正数");
});

test("reading events since a sequence returns only the new ones", () => {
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

  const first = E.fxEventsSince(battle, 0);
  assert.equal(first.length, 1, "首次应取到一个事件");
  const seq = first[0].seq;

  // 模拟表现层：读完一次后用 seq 继续读，不应重复
  const again = E.fxEventsSince(battle, seq);
  assert.equal(again.length, 0, "同一 seq 之后不应重复取到事件");
});

test("deep copied snapshots only yield new events when read by sequence", () => {
  // 这是回合结束时动画重复播放的根因：快照带累积的历史事件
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

  let lastSeq = 0;
  const playerEvents = E.fxEventsSince(battle, lastSeq);
  playerEvents.forEach((e) => { lastSeq = Math.max(lastSeq, e.seq); });

  // 敌方行动产生的快照
  battle.order = ["qin", "bruiser-0", "yue", "archer-1"];
  battle.turnIndex = 0;
  battle.activeId = "qin";
  E.endTurn(game);
  const presentation = game.presentationEvents || [];
  assert.ok(presentation.length > 0, "应产生敌方表现事件");

  let playedTotal = 0;
  presentation.forEach((event) => {
    const step = E.fxEventsSince(event.state, lastSeq);
    step.forEach((e) => { lastSeq = Math.max(lastSeq, e.seq); });
    playedTotal += step.length;
    // 每一步都不应重复播放已经播过的事件
    assert.ok(step.every((e) => e.seq > 0), "事件应带 seq");
  });
  // 两次敌方攻击各产生一个伤害事件，不应因快照累积而重复
  assert.equal(playedTotal, 2, `应只播放 2 个新增事件，实际 ${playedTotal}`);
});

test("the app reads battle events by sequence instead of draining the array", () => {
  const appSrc = fs.readFileSync(path.join(__dirname, "..", "app.js"), "utf8");
  assert.ok(appSrc.includes("fxEventsSince"), "应使用按序号读取事件");
  assert.ok(!appSrc.includes("fxEvents?.splice(0)"), "不应再整体清空事件数组");
});

test("the app renders a skill area and reports skill availability", () => {
  const appSrc = fs.readFileSync(path.join(__dirname, "..", "app.js"), "utf8");
  assert.ok(appSrc.includes("skill-area"), "应为招式射程范围添加样式类");
  assert.ok(appSrc.includes("skillAvailability"), "应提供招式可用性说明");
  assert.ok(appSrc.includes("射程 ${range} 格内暂无敌人"), "应提示射程内没有敌人");
});

test("clicking an unreachable target explains that the attack line is blocked", () => {
  const appSrc = fs.readFileSync(path.join(__dirname, "..", "app.js"), "utf8");
  assert.ok(appSrc.includes("攻击线"), "不可达目标应给出攻击线被阻挡的提示");
});

test("clicking a disabled skill button explains why it is unavailable", () => {
  const appSrc = fs.readFileSync(path.join(__dirname, "..", "app.js"), "utf8");
  assert.ok(appSrc.includes("button.disabled"), "禁用按钮应给出原因");
  assert.ok(appSrc.includes("skillAvailability"), "禁用原因应来自统一的可用性判断");
});

test("the skill area style exists in the stylesheet", () => {
  const css = fs.readFileSync(path.join(__dirname, "..", "style.css"), "utf8");
  assert.ok(css.includes(".tile.skill-area"), "缺少招式范围格样式");
});
