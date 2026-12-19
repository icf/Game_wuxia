"use strict";
// 真实 DOM 模拟：在 Node 中运行 app.js，验证点击「释放招式」的完整链路
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const E = require("../engine.js");

// 解析 HTML → 简易 DOM 树
class Node {
  constructor(tag, attrs = {}) {
    this.tagName = tag.toUpperCase();
    this.attrs = attrs;
    this.children = [];
    this.parent = null;
    this._text = "";
    this._listeners = {};
    this.classList = {
      _set: new Set((attrs.class || "").split(/\s+/).filter(Boolean)),
      add: (c) => this.classList._set.add(c),
      remove: (c) => this.classList._set.delete(c),
      contains: (c) => this.classList._set.has(c),
      toString: () => [...this.classList._set].join(" "),
    };
    this.style = {};
    this.dataset = {};
    // select / input 的当前值（属性是默认值，value 才是用户选择）
    this.value = attrs.value ?? "";
    this.checked = "checked" in attrs;
    for (const [k, v] of Object.entries(attrs)) {
      if (k.startsWith("data-")) {
        this.dataset[k.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase())] = v;
      }
    }
  }
  getContext() {
    // 像素绘制所需的最小 canvas 上下文
    return {
      clearRect() {}, fillRect() {}, set fillStyle(v) {}, set imageSmoothingEnabled(v) {},
      canvas: { width: 64, height: 64 },
    };
  }
  get textContent() {
    if (this.children.length) return this.children.map((c) => c.textContent).join("");
    return this._text;
  }
  set innerHTML(html) {
    this.children = [];
    this._html = html;
    parseInto(this, html);
  }
  get innerHTML() { return this._html || ""; }
  appendChild(child) { child.parent = this; this.children.push(child); return child; }
  addEventListener(type, fn) {
    (this._listeners[type] ||= []).push(fn);
  }
  removeEventListener() {}
  dispatch(type, event = {}) {
    const evt = { type, target: this, preventDefault() {}, stopPropagation() {}, ...event };
    // 先触发目标自身的监听器
    for (const fn of this._listeners[type] || []) fn.call(this, evt);
    // 再沿父链冒泡
    let node = this.parent;
    while (node) {
      for (const fn of node._listeners[type] || []) fn.call(node, evt);
      node = node.parent;
    }
  }
  closest(selector) {
    let node = this;
    while (node) {
      if (matches(node, selector)) return node;
      node = node.parent;
    }
    return null;
  }
  querySelectorAll(selector) {
    const out = [];
    walk(this, (n) => { if (n !== this && matches(n, selector)) out.push(n); });
    return out;
  }
  querySelector(selector) {
    return this.querySelectorAll(selector)[0] || null;
  }
  getBoundingClientRect() { return { left: 0, top: 0, width: 40, height: 40 }; }
  remove() { if (this.parent) this.parent.children = this.parent.children.filter((c) => c !== this); }
  focus() {}
}

function walk(node, fn) {
  for (const child of node.children) {
    fn(child);
    walk(child, fn);
  }
}

function matches(node, selector) {
  // 支持后代选择器：".a .b"
  if (selector.includes(" ")) {
    const parts = selector.split(/\s+/);
    const last = parts[parts.length - 1];
    if (!matches(node, last)) return false;
    const ancestors = parts.slice(0, -1);
    let cur = node.parent;
    for (let i = ancestors.length - 1; i >= 0; i -= 1) {
      let found = false;
      while (cur) {
        if (matches(cur, ancestors[i])) { found = true; cur = cur.parent; break; }
        cur = cur.parent;
      }
      if (!found) return false;
    }
    return true;
  }
  if (selector.startsWith("[data-")) {
    const attr = selector.slice(6, -1);
    const camel = attr.replace(/-([a-z])/g, (_, c) => c.toUpperCase());
    return node.dataset[camel] !== undefined;
  }
  if (selector.startsWith(".")) return node.classList.contains(selector.slice(1));
  if (selector.startsWith("#")) return node.attrs.id === selector.slice(1);
  return node.tagName === selector.toUpperCase();
}

// 迷你 HTML 解析：只处理本项目用到的标签与属性
function parseInto(parent, html) {
  const tagRe = /<(\/?)([a-zA-Z][\w-]*)([^>]*)>/g;
  const stack = [parent];
  let last = 0;
  let match;
  while ((match = tagRe.exec(html))) {
    const text = html.slice(last, match.index);
    if (text.trim()) {
      const t = new Node("span");
      t._text = text.trim();
      stack[stack.length - 1].appendChild(t);
    }
    last = tagRe.lastIndex;
    const [full, closing, tag, attrStr] = match;
    if (closing) {
      if (stack.length > 1) stack.pop();
      continue;
    }
    const attrs = {};
    const attrRe = /([\w:-]+)(?:="([^"]*)")?/g;
    let am;
    while ((am = attrRe.exec(attrStr))) {
      attrs[am[1]] = am[2] ?? "";
    }
    const node = new Node(tag, attrs);
    stack[stack.length - 1].appendChild(node);
    const selfClose = /\/\s*$/.test(attrStr);
    if (!selfClose && !["input", "img", "br", "hr", "meta", "link"].includes(tag.toLowerCase())) {
      stack.push(node);
    }
  }
}

function buildEnvironment() {
  const app = new Node("div", { id: "app" });
  const body = new Node("body");
  body.appendChild(app);
  const document = {
    getElementById: (id) => (id === "app" ? app : body.querySelector(`#${id}`)),
    createElement: (tag) => new Node(tag),
    querySelector: (sel) => body.querySelector(sel),
    querySelectorAll: (sel) => body.querySelectorAll(sel),
    body,
  };
  const window = {
    matchMedia: () => ({ matches: false }),
    setTimeout: (fn, ms) => setTimeout(fn, ms),
    clearTimeout,
    requestAnimationFrame: (fn) => setTimeout(fn, 0),
    Element: Node,
  };
  return { app, body, document, window };
}

function bootGame() {
  const dom = buildEnvironment();
  const source = fs.readFileSync(path.join(__dirname, "..", "app.js"), "utf8");
  const sandbox = {
    window: dom.window,
    document: dom.document,
    console,
    setTimeout,
    clearTimeout,
    requestAnimationFrame: dom.window.requestAnimationFrame,
    Element: Node,
  };
  sandbox.globalThis = dom.window;
  sandbox.window.JianghuEngine = E;
  vm.runInNewContext(source, sandbox);
  return dom;
}

test("the setup screen renders weapon, talent and deck controls", () => {
  const dom = bootGame();
  assert.ok(dom.app.querySelectorAll("[data-weapon-hero]").length > 0, "缺少兵器选择器");
  assert.ok(dom.app.querySelectorAll("[data-accessory-hero]").length > 0, "缺少饰品选择器");
  assert.ok(dom.app.querySelectorAll("[data-talent-hero]").length > 0, "缺少天赋选择器");
  assert.ok(dom.app.querySelectorAll(".deck-info").length > 0, "缺少牌库说明");
  assert.equal(dom.app.querySelectorAll("[data-skill-hero]").length, 0, "不应再有武学选择器");
});

test("the deck panel lists both base cards with their counts", () => {
  const dom = bootGame();
  const deck = dom.app.querySelector(".deck-info");
  assert.ok(deck, "缺少牌库面板");
  const text = deck.textContent;
  assert.ok(text.includes("防御"), "应列出防御牌");
  assert.ok(text.includes("重击"), "应列出重击牌");
  assert.ok(text.includes("12"), "应说明牌库共 12 张");
});

test("selecting a weapon updates the loadout", () => {
  const dom = bootGame();
  const select = dom.app.querySelectorAll("[data-weapon-hero]")[0];
  assert.ok(select, "缺少兵器选择器");
  // DOM 模拟无法读取 select.value，改用整备摘要里的兵器名验证
  const summary = dom.app.querySelector(".roster-summary");
  assert.ok(summary, "缺少编队摘要");
  const before = summary.textContent;
  const alternative = select.value === "dagger" ? "greatblade" : "dagger";
  select.value = alternative;
  select.dispatch("change");
  const after = dom.app.querySelector(".roster-summary").textContent;
  assert.notEqual(after, before, "切换兵器后摘要应更新");
});

test("the battle screen shows a hand of cards", () => {
  const dom = bootGame();
  dom.app.querySelector("#start-battle").dispatch("click");
  const skillButtons = dom.app.querySelectorAll(".hand-row .skill-card");
  assert.ok(skillButtons.length > 0, "战斗界面应显示手牌");
  const actions = skillButtons.map((b) => b.attrs["data-action"] || "");
  assert.ok(actions.some((a) => a.includes("brace")), `手牌应包含防御，实际: ${actions.join(",")}`);
  assert.ok(actions.some((a) => a.includes("focus_strike")), `手牌应包含重击，实际: ${actions.join(",")}`);
});

test("the hand shows the active hero's cards", () => {
  const dom = bootGame();
  dom.app.querySelector("#start-battle").dispatch("click");
  const before = dom.app.querySelectorAll(".hand-row .skill-card").map((b) => b.attrs["data-action"] || "");
  dom.app.querySelector("#end-turn").dispatch("click");
  dom.app.querySelector("#confirm-end-turn").dispatch("click");
  const discardCards = dom.app.querySelectorAll(".discard-card");
  if (discardCards.length) {
    discardCards[0].dispatch("click");
    dom.app.querySelector("#confirm-discard").dispatch("click");
  }
  return new Promise((resolve) => setTimeout(resolve, 3000)).then(() => {
    const after = dom.app.querySelectorAll(".hand-row .skill-card").map((b) => b.attrs["data-action"] || "");
    assert.notDeepEqual(after, before, "换人后手牌应切换");
  });
});

test("clicking a card plays it immediately", () => {
  const dom = bootGame();
  dom.app.querySelector("#start-battle").dispatch("click");
  const card = dom.app.querySelectorAll(".hand-row .skill-card")[0];
  assert.ok(card, "应显示手牌");
  const before = dom.app.querySelectorAll(".hand-row .skill-card").length;
  card.dispatch("click");
  const after = dom.app.querySelectorAll(".hand-row .skill-card").length;
  assert.equal(after, before - 1, "打出后手牌应减少一张");
});

test("the basic cards are always available", () => {
  const dom = bootGame();
  dom.app.querySelector("#start-battle").dispatch("click");
  const basics = dom.app.querySelectorAll(".card-row .basic-card");
  assert.equal(basics.length, 2, "应有移动与普通攻击两张基础牌");
});
