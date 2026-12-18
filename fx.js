/* 江湖试剑 · 战斗特效
 * 负责伤害飘字、受击闪白、屏幕震动、招式特效与命中反馈。
 * 纯 DOM + CSS 实现，不依赖任何库。
 */
(function (root) {
  "use strict";

  const FX = {
    shakeTimer: null,
    reducedMotion: false,
  };

  function prefersReducedMotion() {
    if (typeof root.matchMedia !== "function") return false;
    try {
      return root.matchMedia("(prefers-reduced-motion: reduce)").matches;
    } catch (error) {
      return false;
    }
  }

  function board() {
    return root.document.querySelector(".battle-wrap");
  }

  // 屏幕震动：轻微位移整个战场
  function shake(intensity = 1) {
    if (prefersReducedMotion()) return;
    const target = board();
    if (!target) return;
    clearTimeout(FX.shakeTimer);
    target.style.setProperty("--shake-x", "0px");
    target.style.setProperty("--shake-y", "0px");
    target.classList.add("board-shake");
    // 用动画帧驱动，避免依赖 CSS 变量回写造成闪烁
    const frames = 8;
    let step = 0;
    const tick = () => {
      step += 1;
      if (step > frames) {
        target.classList.remove("board-shake");
        target.style.transform = "";
        return;
      }
      const decay = 1 - step / frames;
      const dx = (Math.random() * 2 - 1) * 4 * intensity * decay;
      const dy = (Math.random() * 2 - 1) * 4 * intensity * decay;
      target.style.transform = `translate(${dx.toFixed(1)}px, ${dy.toFixed(1)}px)`;
      FX.shakeTimer = root.setTimeout(tick, 32);
    };
    tick();
  }

  // 伤害飘字：从被击中单位的头顶浮起
  function damageNumber(unitId, amount, kind = "normal") {
    if (prefersReducedMotion()) return;
    const doc = root.document;
    const canvas = doc.querySelector(`.sprite[data-unit="${unitId}"]`);
    const anchor = canvas?.closest(".unit") || canvas;
    const tile = anchor?.closest(".tile");
    if (!tile) return;
    const rect = tile.getBoundingClientRect();
    const node = doc.createElement("span");
    node.className = `damage-pop damage-${kind}`;
    node.textContent = kind === "blocked" ? "挡" : `-${amount}`;
    node.style.left = `${rect.left + rect.width / 2}px`;
    node.style.top = `${rect.top + rect.height * 0.3}px`;
    doc.body.appendChild(node);
    root.setTimeout(() => node.remove(), 900);
  }

  // 受击闪白
  function flash(unitId) {
    const canvas = root.document.querySelector(`.sprite[data-unit="${unitId}"]`);
    const unit = canvas?.closest(".unit");
    if (!unit) return;
    unit.classList.remove("hit-flash");
    // 强制重排以重启动画
    void unit.offsetWidth;
    unit.classList.add("hit-flash");
    root.setTimeout(() => unit.classList.remove("hit-flash"), 320);
  }

  // 招式命中特效：在目标位置炸开一圈
  function impact(unitId, kind = "normal") {
    if (prefersReducedMotion()) return;
    const doc = root.document;
    const canvas = doc.querySelector(`.sprite[data-unit="${unitId}"]`);
    const anchor = canvas?.closest(".unit") || canvas;
    const tile = anchor?.closest(".tile");
    if (!tile) return;
    const rect = tile.getBoundingClientRect();
    const node = doc.createElement("span");
    node.className = `impact-fx impact-${kind}`;
    node.style.left = `${rect.left + rect.width / 2}px`;
    node.style.top = `${rect.top + rect.height / 2}px`;
    doc.body.appendChild(node);
    root.setTimeout(() => node.remove(), 520);
  }

  // 治疗/增益类的正向飘字
  function gainText(unitId, text) {
    if (prefersReducedMotion()) return;
    const doc = root.document;
    const canvas = doc.querySelector(`.sprite[data-unit="${unitId}"]`);
    const tile = canvas?.closest(".unit")?.closest(".tile");
    if (!tile) return;
    const rect = tile.getBoundingClientRect();
    const node = doc.createElement("span");
    node.className = "damage-pop damage-gain";
    node.textContent = text;
    node.style.left = `${rect.left + rect.width / 2}px`;
    node.style.top = `${rect.top + rect.height * 0.25}px`;
    doc.body.appendChild(node);
    root.setTimeout(() => node.remove(), 900);
  }

  root.JianghuFX = {
    shake,
    damageNumber,
    flash,
    impact,
    gainText,
    prefersReducedMotion,
  };
})(typeof globalThis !== "undefined" ? globalThis : this);
