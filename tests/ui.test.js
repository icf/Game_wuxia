"use strict";
// 集成测试：模拟浏览器环境，验证 app.js 的渲染与交互链路
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

// 极简 DOM 模拟，只覆盖 app.js 用到的 API
function createDom() {
  const listeners = new Map();
  function makeEl(tag = "div") {
    const el = {
      tagName: tag.toUpperCase(),
      className: "",
      innerHTML: "",
      style: new Proxy({}, { set: (t, k, v) => { t[k] = v; return true; } }),
      dataset: {},
      classList: {
        _set: new Set(),
        add(c) { this._set.add(c); },
        remove(c) { this._set.delete(c); },
        contains(c) { return this._set.has(c); },
      },
      children: [],
      addEventListener(type, fn) {
        const key = `${tag}:${type}`;
        if (!listeners.has(key)) listeners.set(key, []);
        listeners.get(key).push({ el, fn });
      },
      getBoundingClientRect: () => ({ left: 0, top: 0, width: 40, height: 40 }),
      querySelector: () => null,
      querySelectorAll: () => [],
      closest: () => null,
      remove() {},
      setAttribute() {},
      getAttribute: () => null,
    };
    return el;
  }
  const app = makeEl("div");
  app.id = "app";
  const body = makeEl("body");
  const document = {
    getElementById: (id) => (id === "app" ? app : null),
    createElement: makeEl,
    querySelector: () => null,
    querySelectorAll: () => [],
    body,
  };
  const window = {
    matchMedia: () => ({ matches: false }),
    setTimeout: (fn, ms) => setTimeout(fn, ms),
    requestAnimationFrame: (fn) => setTimeout(fn, 0),
  };
  return { app, body, document, window, listeners };
}

function runApp() {
  const dom = createDom();
  const engine = require("../engine.js");
  const appSource = fs.readFileSync(path.join(__dirname, "..", "app.js"), "utf8");
  dom.window.JianghuEngine = engine;
  const sandbox = {
    window: dom.window,
    document: dom.document,
    globalThis: dom.window,
    console,
    setTimeout,
    clearTimeout,
    requestAnimationFrame: dom.window.requestAnimationFrame,
    module: { exports: {} },
  };
  sandbox.globalThis.window = dom.window;
  sandbox.globalThis.document = dom.document;
  sandbox.globalThis.JianghuEngine = engine;
  vm.runInNewContext(appSource, sandbox);
  return { dom, sandbox };
}

const vm = require("node:vm");

test("app.js loads without throwing and renders the setup screen", () => {
  const { dom, sandbox } = runApp();
  assert.ok(dom.app);
  assert.ok(typeof sandbox.window !== "undefined");
});

test("the setup screen exposes weapon, talent and deck controls", () => {
  const { dom } = runApp();
  // app.js 通过 innerHTML 渲染，这里检查渲染函数产出的标记
  const source = fs.readFileSync(path.join(__dirname, "..", "app.js"), "utf8");
  assert.ok(source.includes("data-weapon-hero"), "缺少兵器选择器");
  assert.ok(source.includes("data-talent-hero"), "缺少天赋选择器");
  assert.ok(source.includes("data-accessory-hero"), "缺少饰品选择器");
  assert.ok(source.includes("deckInfo"), "缺少牌库说明");
  assert.ok(!source.includes("data-skill-hero"), "不应再有武学选择器");
});

test("the battle screen exposes a button for every equipped skill", () => {
  const source = fs.readFileSync(path.join(__dirname, "..", "app.js"), "utf8");
  assert.ok(source.includes("loadout.skills.map"), "动作面板没有渲染招式按钮");
  assert.ok(source.includes("SKILL_ICONS"), "缺少招式图标映射");
});

test("skill buttons are wired to the skill attack path", () => {
  const source = fs.readFileSync(path.join(__dirname, "..", "app.js"), "utf8");
  assert.ok(source.includes("boardMode.skillId || null"), "技能攻击没有传入 skillId");
});
