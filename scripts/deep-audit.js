"use strict";
// 深度审计：检查引擎的设计一致性、数值自洽性与潜在 bug
// 运行：node scripts/deep-audit.js
const E = require("../engine.js");
const fs = require("node:fs");
const src = fs.readFileSync(require.resolve("../engine.js"), "utf8");

const issues = [];
function report(level, area, message) {
  issues.push({ level, area, message });
  const mark = level === "BUG" ? "[BUG]" : level === "WARN" ? "[WARN]" : "[INFO]";
  console.log(`  ${mark} ${area}: ${message}`);
}

console.log("═══════════ 一、数据表完整性 ═══════════");
Object.entries(E.SKILLS).forEach(([id, skill]) => {
  if (!skill.name) report("BUG", "SKILLS", `${id} 缺少 name`);
  if (!skill.description) report("WARN", "SKILLS", `${id} 缺少 description`);
  if (typeof skill.cost !== "number") report("BUG", "SKILLS", `${id} 缺少 cost`);
  if (!skill.type) report("BUG", "SKILLS", `${id} 缺少 type`);
  if (!skill.effect) report("BUG", "SKILLS", `${id} 缺少 effect`);
  if (!skill.weapons?.length) report("BUG", "SKILLS", `${id} 缺少 weapons 适配列表`);
  if (skill.type === "attack" && typeof skill.damage !== "number") report("BUG", "SKILLS", `${id} 是攻击但没有 damage`);
  if (skill.type === "area" && typeof skill.damage !== "number") report("BUG", "SKILLS", `${id} 是群攻但没有 damage`);
  if ((skill.type === "attack" || skill.type === "area") && typeof skill.range !== "number") report("BUG", "SKILLS", `${id} 缺少 range`);
});
console.log(`  共 ${Object.keys(E.SKILLS).length} 个招式`);

Object.entries(E.WEAPONS).forEach(([id, weapon]) => {
  if (!weapon.name) report("BUG", "WEAPONS", `${id} 缺少 name`);
  if (typeof weapon.power !== "number") report("BUG", "WEAPONS", `${id} 缺少 power`);
  if (typeof weapon.move !== "number") report("BUG", "WEAPONS", `${id} 缺少 move`);
  if (!weapon.type) report("BUG", "WEAPONS", `${id} 缺少 type（武学适配依赖它）`);
});
console.log(`  共 ${Object.keys(E.WEAPONS).length} 种兵器`);

Object.entries(E.ENEMIES).forEach(([id, enemy]) => {
  if (!enemy.ai) report("WARN", "ENEMIES", `${id} 缺少 ai 性格档案`);
  if (!enemy.weaponId && enemy.kind !== "boss") report("WARN", "ENEMIES", `${id} 缺少 weaponId`);
});
console.log(`  共 ${Object.keys(E.ENEMIES).length} 种敌人`);

console.log("\n═══════════ 二、招式与兵器适配矩阵 ═══════════");
const weaponTypes = [...new Set(Object.values(E.WEAPONS).map((w) => w.type))];
console.log(`  兵器类型: ${weaponTypes.join(", ")}`);
Object.entries(E.SKILLS).forEach(([id, skill]) => {
  skill.weapons.forEach((type) => {
    if (type !== "any" && !weaponTypes.includes(type)) {
      report("BUG", "适配", `招式 ${id} 适配了不存在的兵器类型 "${type}"`);
    }
  });
});
// 基础牌必须适配所有兵器（不绑定设计）
E.BASE_CARDS.forEach((skillId) => {
  const skill = E.SKILLS[skillId];
  if (!skill) { report("BUG", "适配", `基础牌 ${skillId} 不存在`); return; }
  if (!skill.weapons.includes("any")) {
    report("BUG", "适配", `基础牌 ${skillId} 必须适配所有兵器`);
  }
});
Object.entries(E.WEAPONS).forEach(([id, weapon]) => {
  const dedicated = Object.entries(E.SKILLS).filter(([, s]) => s.weapons.includes(weapon.type));

});

console.log("\n═══════════ 三、天赋实现一致性 ═══════════");
// 天赋描述里的数值 vs 实际实现
const talentDescNumbers = {
  quake: null, flying_iron: null, rooted: "3", opening: "4", recover: null,
  afterstep: "4", flow: null, riposte: "8", sidestep: null, finisher: "5", calm: null,
  anchor: "2", intercept: "8", reach: "1", rally: null, steadfast: "4", sweep: null,
  steady_hand: null, cripple: "3", weakpoint: "5", retreat: null, setup: "3", qi_dart: null,
};
const heroesBlock = src.match(/const HEROES = \[([\s\S]*?)\n  \];/)[1];
const talents = [...heroesBlock.matchAll(/\{ id: "(\w+)", name: "([^"]+)", desc: "([^"]+)", effect: "(\w+)" \}/g)]
  .map((m) => ({ id: m[1], name: m[2], desc: m[3] }));
console.log(`  共 ${talents.length} 个英雄天赋`);
talents.forEach((talent) => {
  const descNum = talent.desc.match(/([+-]\d+)/);
  const implNum = (src.match(new RegExp(`includes\\("${talent.id}"\\)[^\\n]*?([+-]\\d+)`, "g")) || []);
  // 实现方式有三处：直接 includes、hasTalent 间接调用、扩展钩子表
  const inHookTable = new RegExp(`talent: "${talent.id}"`).test(src);
  const directImpl = (src.match(new RegExp(`includes\\("${talent.id}"\\)`, "g")) || []).length > 0;
  const indirectImpl = (src.match(new RegExp(`hasTalent\\([^)]*"${talent.id}"`, "g")) || []).length > 0;
  const hasImpl = directImpl || indirectImpl || inHookTable;
  if (!hasImpl) {
    report("BUG", "天赋", `${talent.name}(${talent.id}) 完全未实现`);
  } else {
    const where = inHookTable ? "钩子表" : directImpl ? "直接判断" : "间接调用";
    console.log(`      ↳ ${talent.name}(${talent.id}) 实现位置：${where}`);
  }
  // 描述里的数值必须能在实现里找到对应常量
  if (descNum) {
    const hasAmount = new RegExp(`amount: ${Math.abs(Number(descNum[1]))}\\b`).test(src)
      || new RegExp(`\+ ${Math.abs(Number(descNum[1]))}\\b`).test(src)
      || new RegExp(`- ${Math.abs(Number(descNum[1]))}\\b`).test(src);
    if (!hasAmount) {
      report("WARN", "天赋", `${talent.name}(${talent.id}) 描述含数值 ${descNum[1]}，但实现里找不到对应常量`);
    }
  }
});

console.log("\n═══════════ 四、战斗数值自洽性 ═══════════");
// 伤害模型：普通攻击固定 1 点，重招 2 点且吃护甲
const g = E.createGame();
E.startEncounter(g, "skirmish");
const battle = g.battle;
console.log("  单位实际数值:");
battle.units.forEach((u) => {
  const declared = u.team === "hero" ? E.heroData(u.heroId) : E.ENEMIES[u.id.split("-")[0]];
  const hpMismatch = u.maxHp !== declared.maxHp;
  console.log(`    ${u.name.padEnd(6)} hp=${u.hp}/${u.maxHp}${hpMismatch ? ` (声明 ${declared.maxHp})` : ""} 护甲=${u.armor}(声明 ${declared.armor}) 攻击=${u.power}(声明 ${declared.power})`);
  if (hpMismatch) report("INFO", "数值", `${u.name} 实际气血 ${u.maxHp} 与声明 ${declared.maxHp} 不符（玩具量表）`);
});
// 护甲数据在 makeUnit 里被覆盖了吗
const bruiser = battle.units.find((u) => u.id.startsWith("bruiser"));
if (bruiser && bruiser.armor !== E.ENEMIES.bruiser.armor) report("BUG", "数值", "敌人护甲被覆盖");

console.log("\n═══════════ 五、扩展接缝检查 ═══════════");
const extensionChecks = [
  ["武学扩展点", /SKILLS\s*=\s*\{/, "新增武学只需在 SKILLS 加条目 + 在 applySkillEffect 加分支"],
  ["武器扩展点", /WEAPONS\s*=\s*\{/, "新增武器只需在 WEAPONS 加条目（type 决定武学适配）"],
  ["天赋扩展点", /HEROES\s*=\s*\[/, "新增天赋需在 HEROES.talents 加条目 + 在引擎逻辑里判断"],
  ["效果分发", /applySkillEffect/, "招式效果集中在一个函数，便于扩展"],
  ["伤害入口", /function applyDamage/, "伤害统一入口，天赋/武学挂钩点"],
  ["目标判定", /function canAttackTarget/, "目标合法性统一判定"],
  ["范围查询", /function skillRangeFor/, "射程统一查询，支持天赋改射程"],
  ["棋盘查询", /function getReachableCells/, "可达格统一查询"],
];
extensionChecks.forEach(([label, re, hint]) => {
  const ok = re.test(src);
  console.log(`  ${label.padEnd(12)} ${ok ? "✅" : "❌"} ${hint}`);
  if (!ok) report("BUG", "扩展", `缺少 ${label}`);
});

console.log("\n═══════════ 五之二、不绑定设计检查 ═══════════");
// 英雄、兵器、武学三者不预先绑定：任何英雄可配任何兵器，任何武学可装任何人
const heroIds = E.HEROES.map((h) => h.id);
const weaponIds = Object.keys(E.WEAPONS);
const skillIds = Object.keys(E.SKILLS);
let bindViolation = 0;
heroIds.forEach((heroId) => {
  const game = E.createGame();
  weaponIds.forEach((weaponId) => {
    E.sanitizeLoadout(game, heroId, { weapon: weaponId });
    if (game.loadouts[heroId].weapon !== weaponId) {
      bindViolation += 1;
      report("BUG", "不绑定", `${heroId} 无法装备 ${weaponId}`);
    }
  });
  skillIds.forEach((skillId) => {
    const g2 = E.createGame();
    E.sanitizeLoadout(g2, heroId, { skills: [skillId] });
    if (!g2.loadouts[heroId].skills.includes(skillId)) {
      bindViolation += 1;
      report("BUG", "不绑定", `${heroId} 无法装备 ${skillId}`);
    }
  });
});
console.log(`  绑定违规 ${bindViolation} 处 ${bindViolation === 0 ? "✅ 完全自由搭配" : ""}`);
// 不适配的武学必须能明确说明原因
let noReason = 0;
skillIds.forEach((skillId) => {
  weaponIds.forEach((weaponId) => {
    if (E.skillFitsWeapon(skillId, weaponId)) return;
    const reason = E.skillFitReason(skillId, weaponId);
    if (!reason || !reason.includes("不合")) noReason += 1;
  });
});
console.log(`  不适配说明 ${noReason === 0 ? "✅ 全部有明确原因" : `❌ ${noReason} 处缺少说明`}`);
if (noReason) report("BUG", "不绑定", `${noReason} 处不适配缺少说明`);

console.log("\n═══════════ 六、硬编码耦合扫描 ═══════════");
const hardcoded = {
  "英雄 ID 直接判断": (src.match(/heroId === "(qin|yue|lan|fei)"/g) || []).length,
  "天赋 ID 直接判断": (src.match(/talents\.includes\("/g) || []).length,
  "招式 ID 直接判断": (src.match(/skillId === "/g) || []).length,
};
Object.entries(hardcoded).forEach(([label, count]) => {
  console.log(`  ${label.padEnd(18)} ${count} 处`);
});
if (hardcoded["招式 ID 直接判断"] > 6) {
  report("WARN", "耦合", "招式 ID 判断较多，新增武学时容易漏改");
}
if (hardcoded["英雄 ID 直接判断"] > 3) {
  report("WARN", "耦合", "英雄 ID 判断较多，新增英雄时需全局搜索");
}

console.log("\n═══════════ 七、状态字段一致性 ═══════════");
const unitFields = ["guarding", "guardAllyId", "staggered", "rooted", "shield", "blockNextPhysical",
  "movedThisTurn", "thrownWeapon", "attacksThisTurn", "skillsUsedThisTurn", "nextAttackBonus"];
const unitBlock = src.match(/function makeUnit[\s\S]*?\n  \}/)[0];
unitFields.forEach((field) => {
  const declared = unitBlock.includes(field);
  const used = (src.match(new RegExp(`\\.${field}\\b`, "g")) || []).length;
  if (!declared) report("WARN", "状态", `单位字段 ${field} 未在 makeUnit 中声明`);
  if (declared && used <= 1) report("WARN", "状态", `单位字段 ${field} 只写不读（声明后无实际作用）`);
  console.log(`  ${field.padEnd(20)} 声明 ${declared ? "✅" : "❌"} 引用 ${used} 次`);
});

console.log("\n═══════════ 八、回合与行动点流转 ═══════════");
// 每个英雄每回合的行动点是否正确重置
const g2 = E.createGame();
E.startEncounter(g2, "skirmish");
const qin = E.unitById(g2.battle, "qin");
console.log(`  秦砚 速度 ${qin.speed} 行动点 ${qin.ap}（速度 ${qin.speed} 对应 ${E.actionPointsForSpeed(qin.speed)}）`);
if (qin.ap !== E.actionPointsForSpeed(qin.speed)) report("BUG", "行动点", "初始行动点与速度不匹配");
// 行动点是否会为负
const g3 = E.createGame();
E.startEncounter(g3, "skirmish");
const b3 = g3.battle;
const q3 = E.unitById(b3, "qin");
q3.ap = 0;
q3.x = 1; q3.y = 2;
b3.activeId = "qin";
const r3 = E.moveUnit(g3, 3, 2);
if (r3.ok) report("BUG", "行动点", "行动点为 0 时仍能移动");

console.log("\n═══════════ 九、结束条件检查 ═══════════");
// 双方全灭的判定顺序
const g4 = E.createGame();
E.startEncounter(g4, "skirmish");
const b4 = g4.battle;
E.livingUnits(b4, "hero").forEach((h) => { h.hp = 0; h.alive = false; });
E.livingUnits(b4, "enemy").forEach((e) => { e.hp = 0; e.alive = false; });
E.endTurn(g4);   // 触发结束判定
console.log(`  双方全灭时 battle.result = ${b4.result}`);
if (!b4.result) report("BUG", "结束条件", "双方全灭时战斗没有结果，界面会僵死");

console.log("\n═══════════ 十、牌库与状态层 ═══════════");
// 牌库构成
const g10 = E.createGame();
E.startEncounter(g10, "skirmish");
g10.battle.units.filter((u) => u.team === "hero").forEach((unit) => {
  const total = unit.deck.length + unit.hand.length + unit.discard.length;
  const expected = E.BASE_CARDS.length * E.CARD_RULES.copiesPerBaseCard;
  if (total !== expected) report("BUG", "牌库", `${unit.name} 牌库 ${total} 张，应为 ${expected} 张`);
  const brace = [...unit.deck, ...unit.hand, ...unit.discard].filter((c) => c.skillId === "brace").length;
  const focus = [...unit.deck, ...unit.hand, ...unit.discard].filter((c) => c.skillId === "focus_strike").length;
  if (brace !== E.CARD_RULES.copiesPerBaseCard) report("BUG", "牌库", `${unit.name} 防御牌 ${brace} 张`);
  if (focus !== E.CARD_RULES.copiesPerBaseCard) report("BUG", "牌库", `${unit.name} 重击牌 ${focus} 张`);
});
console.log(`  牌库构成 ✅ 每张基础牌 ${E.CARD_RULES.copiesPerBaseCard} 张，共 ${E.BASE_CARDS.length * E.CARD_RULES.copiesPerBaseCard} 张`);

// 基础牌属性
E.BASE_CARDS.forEach((id) => {
  const skill = E.SKILLS[id];
  if (!skill) { report("BUG", "基础牌", `${id} 未定义`); return; }
  if (skill.cost !== 1) report("BUG", "基础牌", `${id} 消耗应为 1 点行动点`);
  if (!["shield", "damageBuff"].includes(skill.effect)) report("BUG", "基础牌", `${id} 效果应为 shield 或 damageBuff`);
});
console.log(`  基础牌效果 ✅ 防御=护盾+1，重击=伤害基数+1`);

// 状态字段
const g11 = E.createGame();
E.startEncounter(g11, "skirmish");
const u11 = g11.battle.units.find((u) => u.team === "hero");
if (u11.shield !== 0) report("BUG", "状态", "护盾初始值应为 0");
if (u11.nextAttackBonus !== 0) report("BUG", "状态", "重击加成初始值应为 0");
console.log(`  状态字段 ✅ 护盾与重击加成均已声明且初始为 0`);

console.log("\n═══════════ 汇总 ═══════════");
const bugs = issues.filter((i) => i.level === "BUG");
const warns = issues.filter((i) => i.level === "WARN");
console.log(`  BUG ${bugs.length} 个 · WARN ${warns.length} 个 · INFO ${issues.length - bugs.length - warns.length} 个`);
if (bugs.length) {
  console.log("\n  BUG 明细:");
  bugs.forEach((b) => console.log(`    - [${b.area}] ${b.message}`));
}
