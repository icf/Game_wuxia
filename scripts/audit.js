"use strict";
// 审计脚本：检查引擎中每个技能/天赋的效果是否真的被实现
// 运行：node scripts/audit.js
const E = require("../engine.js");
const fs = require("node:fs");
const src = fs.readFileSync(require.resolve("../engine.js"), "utf8");

console.log("=== 招式效果处理 ===");
const missingEffects = [];
for (const [id, skill] of Object.entries(E.SKILLS)) {
  const effect = skill.effect;
  // 招式效果有两条实现路径：performAttack 内的 applySkillEffect 分支，
  // 或由独立引擎函数处理（守中/轻功/护援走各自的入口）
  const inEffectBranch = src.includes(`effect === "${effect}"`);
  const dedicatedHandlers = {
    guard: "function guard(",
    move: "function moveUnit(",
    protect: "function protectAlly(",
    volley: "dart_barrage",
  };
  const handler = dedicatedHandlers[effect];
  const hasHandler = handler ? src.includes(handler) : false;
  const ok = inEffectBranch || hasHandler;
  if (!ok) missingEffects.push(`${id}(${effect})`);
  console.log(`  ${id.padEnd(15)} effect=${String(effect).padEnd(10)} ${ok ? "✅ 已实现" : "❌ 无处理"}`);
}
console.log(missingEffects.length ? `\n未实现的招式: ${missingEffects.join(", ")}` : "\n所有招式都有实现 ✅");

console.log("\n=== 英雄天赋实现 ===");
const heroesBlock = src.match(/const HEROES = \[([\s\S]*?)\n  \];/)[1];
const talentIds = [];
for (const match of heroesBlock.matchAll(/\{ id: "(\w+)", name: "([^"]+)", desc: "([^"]+)", effect: "(\w+)" \}/g)) {
  talentIds.push({ id: match[1], name: match[2] });
}
const missingTalents = [];
for (const talent of talentIds) {
  // 天赋可能通过 includes("id") 直接引用，也可能经 hasTalent(unit,"id") 间接引用
  const direct = (src.match(new RegExp(`includes\\("${talent.id}"\\)`, "g")) || []).length;
  const indirect = (src.match(new RegExp(`hasTalent\\([^)]*"${talent.id}"`, "g")) || []).length;
  const total = direct + indirect;
  if (total === 0) missingTalents.push(`${talent.name}(${talent.id})`);
  console.log(`  ${talent.id.padEnd(14)} ${talent.name.padEnd(6)} 直接 ${direct} 次 / 间接 ${indirect} 次  ${total > 0 ? "✅" : "❌ 未实现"}`);
}
console.log(missingTalents.length ? `\n未实现的天赋: ${missingTalents.join(", ")}` : "\n所有天赋均已接线 ✅");

console.log("\n=== UI 接线 ===");
const appSrc = fs.readFileSync(require.resolve("../app.js"), "utf8");
const uiChecks = [
  ["兵器选择器", "data-weapon-hero"],
  ["饰品选择器", "data-accessory-hero"],
  ["招式选择器", "data-skill-hero"],
  ["英雄天赋选择器", "data-talent-hero"],
  ["战斗天赋选择器", "data-combat-talent"],
  ["招式按钮渲染", "loadout.skills.map"],
  ["招式图标表", "SKILL_ICONS"],
];
for (const [label, needle] of uiChecks) {
  console.log(`  ${label.padEnd(16)} ${appSrc.includes(needle) ? "✅ 已接线" : "❌ 缺失"}`);
}

console.log("\n=== 死代码检查 ===");
for (const fn of ["targetDamage", "pickupOrAction", "accuracyPreview"]) {
  const calls = (src.match(new RegExp(`${fn}\\(`, "g")) || []).length;
  const uses = calls - 1;
  console.log(`  ${fn.padEnd(18)} 调用 ${uses} 次  ${uses === 0 ? "⚠️ 仅定义未使用" : "✅"}`);
}

console.log("\n=== 数值模型（当前为玩具量表）===");
const game = E.createGame();
E.startEncounter(game, "skirmish");
game.battle.units.forEach((u) => {
  console.log(`  ${u.name.padEnd(6)} hp=${u.hp}/${u.maxHp} 护甲=${u.armor} 攻击=${u.power}`);
});
console.log("  普通攻击=1 点（无视护甲）· 重招=2 点（每点护甲抵消 1 点）· 暴击=2 点（无视护甲）");
