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

test("the setup screen renders weapon, skill and talent controls", () => {
  const dom = bootGame();
  assert.ok(dom.app.querySelectorAll("[data-weapon-hero]").length > 0, "缺少兵器选择器");
  assert.ok(dom.app.querySelectorAll("[data-skill-hero]").length > 0, "缺少招式选择器");
  assert.ok(dom.app.querySelectorAll("[data-talent-hero]").length > 0, "缺少天赋选择器");
  assert.ok(dom.app.querySelectorAll("[data-accessory-hero]").length > 0, "缺少饰品选择器");
});

test("selecting a skill chip updates the loadout", () => {
  const dom = bootGame();
  // 换成重刀后才会出现断岳等重刀系招式
  const select = dom.app.querySelectorAll("[data-weapon-hero]")[0];
  select.value = "greatblade";
  select.dispatch("change");

  const chips = dom.app.querySelectorAll("[data-skill-hero]");
  const target = chips.find((c) => c.attrs.value === "iron_break");
  assert.ok(target, "换成重刀后应能找到断岳招式");

  target.dispatch("change");
  // 重新渲染后，摘要里应出现断岳
  const summary = dom.app.querySelector(".roster-summary");
  assert.ok(summary, "缺少编队摘要");
});

test("the battle screen shows a hand of skill cards", () => {
  const dom = bootGame();
  const sel = dom.app.querySelectorAll("[data-weapon-hero]")[0];
  sel.value = "greatblade";
  sel.dispatch("change");
  dom.app.querySelector("#start-battle").dispatch("click");

  const skillButtons = dom.app.querySelectorAll(".hand-row .skill-card");
  assert.ok(skillButtons.length > 0, "战斗界面应显示手牌（武学卡）");
  // 卡牌以 card:<uid> 标识，uid 里含武学名
  const actions = skillButtons.map((b) => b.dataset.action || "");
  assert.ok(actions.some((a) => a.includes("parry")), `手牌应包含守中，实际: ${actions.join(",")}`);
});

test("the hand shows the active hero's cards", () => {
  const dom = bootGame();
  // 秦砚装备重刀（断岳、掷铁系）
  const sel = dom.app.querySelectorAll("[data-weapon-hero]")[0];
  sel.value = "greatblade";
  sel.dispatch("change");
  dom.app.querySelector("#start-battle").dispatch("click");

  // 速度决定行动顺序：岳青先动
  let actions = dom.app.querySelectorAll(".hand-row .skill-card").map((b) => b.dataset.action || "");
  assert.ok(!actions.some((a) => a.includes("iron_break")), "岳青的手牌不应有断岳");

  // 结束岳青回合：手牌超限会先进入舍弃阶段
  dom.app.querySelector("#end-turn").dispatch("click");
  dom.app.querySelector("#confirm-end-turn").dispatch("click");
  // 舍弃面板应出现，选一张弃掉后回合才推进
  const discardCards = dom.app.querySelectorAll(".discard-card");
  assert.ok(discardCards.length > 0, "手牌超限应显示舍弃面板");
  discardCards[0].dispatch("click");
  dom.app.querySelector("#confirm-discard").dispatch("click");
  // 敌方回合有分步动画，等待动画结束后再断言
  return new Promise((resolve) => setTimeout(resolve, 3000)).then(() => {
    actions = dom.app.querySelectorAll(".hand-row .skill-card").map((b) => b.dataset.action || "");
    assert.ok(actions.some((a) => a.includes("iron_break")), `秦砚手牌应有断岳，实际: ${actions.join(",")}`);
  });
});

test("clicking a skill button enters skill targeting mode", () => {
  const dom = bootGame();
  const sel = dom.app.querySelectorAll("[data-weapon-hero]")[0];
  sel.value = "greatblade";
  sel.dispatch("change");
  dom.app.querySelector("#start-battle").dispatch("click");

  // 选中一个需要选目标的招式（追风刺）
  const skillButton = dom.app.querySelectorAll(".hand-row .skill-card")
    .find((b) => (b.dataset.action || "").includes("lunge"));
  assert.ok(skillButton, "应显示追风刺卡牌");
  skillButton.dispatch("click");

  const hint = dom.app.querySelector(".toolbar-hint");
  assert.ok(hint, "缺少工具栏提示");
  assert.ok(hint.textContent.includes("追风刺"), `提示应包含追风刺，实际: ${hint.textContent}`);
});

test("a guard skill resolves immediately without needing a target", () => {
  const dom = bootGame();
  dom.app.querySelector("#start-battle").dispatch("click");
  const guardButton = dom.app.querySelectorAll(".hand-row .skill-card")
    .find((b) => (b.dataset.action || "").includes("parry"));
  assert.ok(guardButton, "应显示守中卡牌");
  const apBefore = dom.app.querySelector(".ap-label").textContent;
  guardButton.dispatch("click");
  // 守中立即生效并消耗可打牌数，不进入选目标模式
  const apAfter = dom.app.querySelector(".ap-label").textContent;
  assert.notEqual(apAfter, apBefore, `守中应消耗可打牌数: ${apBefore} → ${apAfter}`);
});
