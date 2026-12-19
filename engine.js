(function (root, factory) {
  const engine = factory();
  if (typeof module === "object" && module.exports) module.exports = engine;
  root.JianghuEngine = engine;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const COLS = 10;
  const ROWS = 8;
  const SPEED_BANDS = [
    { max: 3, ap: 1, label: "缓" },
    { max: 6, ap: 2, label: "常" },
    { max: Infinity, ap: 3, label: "疾" },
  ];

  // ════════════════════════════════════════════════════════════
  //  卡牌规则
  // ════════════════════════════════════════════════════════════
  //  · 开局抽 5 张武学牌
  //  · 每个角色回合开始抽 1 张（不弃，留在手里）
  //  · 手牌上限 5 张（只算武学牌），超出部分由玩家选择舍弃
  //  · 移动卡与普通攻击卡每回合必定在手，当回合有效，不使用自动丢弃，不占上限
  //  · 行动点改为「本回合可打牌数」，由速度决定
  const CARD_RULES = {
    openingHand: 5,        // 开局手牌数
    drawPerTurn: 1,        // 每回合抽牌数
    handLimit: 5,          // 手牌上限（只算武学牌）
    copiesPerBaseCard: 6,  // 每种基础牌（防御/重击）的副本数
  };

  // 所有角色共用的基础牌库：6 张防御 + 6 张重击 = 12 张
  const BASE_CARDS = ["brace", "focus_strike"];

  const WEAPONS = {
    dagger: { name: "短匕", type: "dagger", speed: 0, power: 12, range: 1, move: 3, attackPattern: "adjacent" },
    crossbow: { name: "轻弩", type: "crossbow", speed: 0, power: 12, range: Infinity, move: 3, attackPattern: "line" },
    greatblade: { name: "玄铁重刀", type: "heavy", speed: -2, power: 22, range: 1, move: 3 },
    ironstaff: { name: "熟铁长棍", type: "staff", speed: -1, power: 15, range: 2, move: 3 },
    sword: { name: "青锋剑", type: "blade", speed: 0, power: 16, range: 1, move: 3 },
    twinblades: { name: "雁翎双刀", type: "blade", speed: 1, power: 14, range: 1, move: 3 },
    staff: { name: "乌木长棍", type: "staff", speed: -1, power: 15, range: 2, move: 3 },
    spear: { name: "红缨枪", type: "staff", speed: 0, power: 16, range: 2, move: 3 },
    darts: { name: "飞蝗石", type: "darts", speed: 0, power: 12, range: 4, move: 3 },
    shortblades: { name: "袖中短刃", type: "blade", speed: 0, power: 14, range: 1, move: 3 },
  };

  // 玩具量表：普通攻击固定 1 点伤害；招式按设计伤害值分为轻重两档，
  // 重招造成 2 点、每点护甲抵消 1 点（下限 1），轻招固定 1 点。
  const HEAVY_SKILL_DAMAGE = 20;

  const COMBAT_TALENTS = [
    { id: "melee_guard", tree: "近战", name: "卸力", description: "近战攻击后，获得一次格挡，抵消下一次物理攻击。" },
    { id: "melee_burst", tree: "近战", name: "重创", description: "近战攻击有 50% 概率造成 2 点伤害。" },
    { id: "ranged_root", tree: "远程", name: "缠身", description: "远程攻击命中的敌人缠绕一回合，期间不能移动。" },
    { id: "ranged_pierce", tree: "远程", name: "贯穿", description: "远程攻击贯穿地形与单位，对射线路径上的所有人造成伤害。" },
  ];
  const COMBAT_TALENT_IDS = new Set(COMBAT_TALENTS.map((talent) => talent.id));

  const ACCESSORIES = {
    none: { name: "无", armor: 0, qi: 0, move: 0 },
    feather: { name: "踏风结", armor: 0, qi: 0, move: 1 },
    jade: { name: "护心玉", armor: 1, qi: 0, move: 0 },
    bead: { name: "凝气珠", armor: 0, qi: 1, move: 0 },
  };

  const SKILLS = {
    // ════════════════════════════════════════════════════════════
    //  基础牌库：所有角色的牌库完全相同 —— 6 张防御 + 6 张重击
    // ════════════════════════════════════════════════════════════
    brace: {
      name: "防御", short: "防御", cost: 1, qi: 0, type: "buff",
      weapons: ["any"], description: "凝聚护盾，抵挡 1 点伤害。护盾可叠加，直到被打破。",
      effect: "shield",
    },
    focus_strike: {
      name: "重击", short: "重击", cost: 1, qi: 0, type: "buff",
      weapons: ["any"], description: "蓄力一击，下次攻击伤害基数 +1 点。攻击后消耗。",
      effect: "damageBuff",
    },
  };
  // 让每个招式自带 id，避免调用方依赖对象键名
  Object.entries(SKILLS).forEach(([id, skill]) => { skill.id = id; });

  const HEROES = [
    {
      id: "qin", name: "秦砚", epithet: "重兵器 · 破阵", color: "#d26546",
      baseSpeed: 5, maxHp: 116, armor: 1, maxQi: 2, weapons: ["greatblade", "ironstaff", "dagger", "crossbow"],
      accessory: "jade", skills: [],
      innate: "力大无穷：装备重型兵器时，抵消其速度惩罚。",
      talents: [
        { id: "rooted", name: "沉根", desc: "未移动时抵挡一次攻击。", effect: "rooted" },
        { id: "opening", name: "破绽", desc: "攻击未受伤的敌人时，伤害 +1 点。", effect: "opening" },
      ],
    },
    {
      id: "yue", name: "岳青", epithet: "快剑 · 游击", color: "#77b78e",
      baseSpeed: 7, maxHp: 92, armor: 0, maxQi: 3, weapons: ["sword", "twinblades", "dagger", "crossbow"],
      accessory: "feather", skills: [],
      innate: "剑走轻灵：追风刺命中后可贴近目标。",
      talents: [
        { id: "afterstep", name: "踏后出剑", desc: "移动后本回合第一次攻击伤害 +1 点。", effect: "afterstep" },
        { id: "calm", name: "心定", desc: "每回合开始恢复 1 点内力。", effect: "calm" },
      ],
    },
    {
      id: "lan", name: "兰朔", epithet: "长棍 · 护阵", color: "#d2a34b",
      baseSpeed: 5, maxHp: 124, armor: 2, maxQi: 2, weapons: ["ironstaff", "spear", "staff"],
      accessory: "jade", skills: [],
      innate: "守阵之心：相邻队友受到攻击时，伤害 -2。",
      talents: [
        { id: "anchor", name: "定阵", desc: "本回合未移动时，受到的伤害 -1 点。", effect: "anchor" },
        { id: "intercept", name: "截击", desc: "护同袍生效时，反击攻击者 1 点伤害。", effect: "intercept" },
        { id: "steadfast", name: "不退", desc: "气血低于一半时，受到的伤害 -1 点。", effect: "steadfast" },
      ],
    },
    {
      id: "fei", name: "费临", epithet: "暗器 · 控场", color: "#82a9ca",
      baseSpeed: 8, maxHp: 84, armor: 0, maxQi: 3, weapons: ["darts", "shortblades"],
      accessory: "bead", skills: [],
      innate: "听风辨位：暗器命中率稳定，不受掩体影响。",
      talents: [
        { id: "weakpoint", name: "觅隙", desc: "攻击迟滞目标时伤害 +1 点。", effect: "weakpoint" },
      ],
    },
  ];
  const PLAYABLE_HEROES = HEROES.slice(0, 2);

  const ENEMIES = {
    bruiser: {
      name: "山匪刀手", epithet: "近战", color: "#c66b52", maxHp: 48, armor: 1, speed: 4, ap: 2, move: 3, power: 15, range: 1,
      kind: "melee", weaponId: "dagger",
      ai: { aggression: 0.6, prefersFlank: 0.5, guardsWhenLow: 0, focusLowest: true },
    },
    archer: {
      name: "山匪弩手", epithet: "远程", color: "#ac6b5a", maxHp: 34, armor: 0, speed: 6, ap: 2, move: 3, power: 12, range: Infinity,
      kind: "ranged", weaponId: "crossbow",
      ai: { aggression: 0.2, prefersFlank: 0.2, guardsWhenLow: 0.35, focusLowest: false, keepDistance: 4 },
    },
    guard: {
      name: "寨中护卫", epithet: "重防", color: "#9c665d", maxHp: 58, armor: 2, speed: 3, ap: 1, move: 2, power: 18, range: 1,
      kind: "melee", weaponId: "greatblade",
      ai: { aggression: 0.4, prefersFlank: 0.1, guardsWhenLow: 0.5, focusLowest: false, protector: true },
    },
    hound: {
      name: "猎户", epithet: "游猎", color: "#b57a4e", maxHp: 30, armor: 0, speed: 7, ap: 2, move: 4, power: 11, range: 1,
      kind: "melee", weaponId: "dagger",
      ai: { aggression: 0.95, prefersFlank: 0.8, guardsWhenLow: 0, focusLowest: true },
    },
    captain: {
      name: "刀疤队正", epithet: "悍将", color: "#b8503f", maxHp: 68, armor: 1, speed: 6, ap: 2, move: 3, power: 17, range: 1,
      kind: "melee", weaponId: "dagger",
      ai: { aggression: 0.85, prefersFlank: 0.6, guardsWhenLow: 0.15, focusLowest: true },
    },
    boss: {
      name: "铁面寨主", epithet: "首领", color: "#c2483c", maxHp: 206, armor: 2, speed: 5, ap: 2, move: 3, power: 22, range: 1,
      kind: "boss",
      ai: { aggression: 0.7, prefersFlank: 0.4, guardsWhenLow: 0, focusLowest: true },
    },
  };

  const MAPS = {
    skirmish: {
      title: "山道遭遇",
      terrain: [[4, 2], [5, 2], [4, 5], [5, 5]],
      heroes: [[1, 2], [1, 5]],
      enemies: [
        ["bruiser", 8, 2], ["archer", 8, 5],
      ],
    },
    ambush: {
      title: "林间伏击",
      terrain: [[3, 1], [3, 3], [5, 2], [6, 5], [4, 6]],
      heroes: [[1, 2], [1, 5]],
      enemies: [
        ["hound", 8, 2], ["archer", 9, 4], ["bruiser", 7, 6],
      ],
    },
    captain: {
      title: "山道关隘",
      terrain: [[4, 2], [5, 2], [4, 5], [5, 5]],
      heroes: [[1, 2], [1, 5]],
      enemies: [
        ["captain", 8, 3], ["archer", 9, 2], ["guard", 8, 5],
      ],
    },
    boss: {
      title: "寨中校场",
      terrain: [[4, 1], [5, 1], [4, 6], [5, 6]],
      heroes: [[1, 2], [1, 5]],
      enemies: [["boss", 8, 3]],
    },
  };
  const ENCOUNTER_ORDER = ["skirmish", "ambush", "captain", "boss"];

  function freshBuild() {
    const loadouts = {};
    HEROES.forEach((hero) => {
      // 兵器与武学不再预先绑定：默认兵器取第一件，默认招式取英雄招牌（不论是否合手）
      loadouts[hero.id] = {
        weapon: hero.weapons[0],
        accessory: hero.accessory,
        skills: [...hero.skills].slice(0, 4),
        talents: [],
        combatTalent: null,
      };
    });
    return loadouts;
  }

  function createGame() {
    return {
      phase: "setup",
      loadouts: freshBuild(),
      battle: null,
      encounter: "skirmish",
      nextEncounter: "skirmish",
      encounterIndex: 0,
      outcome: null,
      lastStats: null,
      cleared: [],
    };
  }

  function heroData(id) {
    return HEROES.find((hero) => hero.id === id);
  }

  function getActiveTalents(hero, loadout) {
    return hero.talents.filter((talent) => loadout.talents.includes(talent.id));
  }

  function weaponData(unitOrId, loadouts) {
    const id = typeof unitOrId === "string" ? unitOrId : unitOrId.heroId;
    if (!id) return null;
    return WEAPONS[loadouts[id].weapon];
  }

  function speedForHero(hero, loadout) {
    const weapon = WEAPONS[loadout.weapon];
    let modifier = weapon.speed;
    if (hero.id === "qin" && weapon.type === "heavy") modifier += 2;
    return Math.max(1, hero.baseSpeed + modifier);
  }

  function actionPointsForSpeed(speed) {
    return SPEED_BANDS.find((band) => speed <= band.max).ap;
  }

  // ════════════════════════════════════════════════════════════
  //  扩展钩子表
  // ════════════════════════════════════════════════════════════
  //  所有「某个天赋/招式/英雄会改变规则」的地方都集中在这张表里，
  //  而不是散落在引擎各处。这样新增内容时：
  //    · 天赋 → 在这里加一条 hook
  //    · 武学 → 在这里加一条 hook，并在 applySkillEffect 加效果分支
  //    · 兵器 → 只需在 WEAPONS 加条目（type 决定武学适配）
  //  不再需要在引擎里全局搜索 ID 字符串。
  //
  //  hook 类型：
  //    rangeBonus   修改招式射程
  //    afterSkill  招式命中后触发（可改状态、返还行动点等）
  //    onMove      移动完成后触发
  //    onGuard     进入防御姿态后触发
  //    onProtect   施加援护后触发
  //
  //  每个 hook 声明 apply(game, unit, ctx) 返回 true 表示生效。
  const EXTENSION_HOOKS = [
    // 目前没有需要钩子的天赋。机制保留在此，便于后续添加：
    //   type: "rangeBonus" | "afterSkill" | "onMove" | "onGuard" | "onProtect" | "afterEffect"
    // 每条声明 apply(game, unit, ctx)，返回 true 表示生效。
  ];

  // 判断某条 hook 是否适用于当前单位与事件
  function hookMatches(hook, unit, ctx) {
    if (unit.team !== "hero" || !unit.heroId) return false;
    if (hook.hero && hook.hero !== unit.heroId) return false;
    if (hook.talent && !hasTalent(unit, hook.talent, ctx.battle)) return false;
    if (hook.skill && hook.skill !== ctx.skillId) return false;
    if (hook.skills && !hook.skills.includes(ctx.skillId)) return false;
    return true;
  }

  // 执行指定类型的全部 hook
  function runHooks(type, game, unit, ctx = {}) {
    const battle = ctx.battle || game.battle;
    const context = { ...ctx, battle };
    EXTENSION_HOOKS
      .filter((hook) => hook.type === type && hookMatches(hook, unit, context))
      .forEach((hook) => {
        try {
          hook.apply(game, unit, context);
        } catch (error) {
          // 单个 hook 失败不应中断战斗
          pushLog(battle, `效果 ${hook.talent || hook.type} 执行异常。`);
        }
      });
  }

  function skillRangeFor(game, unit, skillId) {
    const skill = SKILLS[skillId];
    if (!skill) return 0;
    let range = skill.range || 0;
    const battle = game.battle;
    EXTENSION_HOOKS
      .filter((hook) => hook.type === "rangeBonus" && hookMatches(hook, unit, { battle, skillId }))
      .forEach((hook) => {
        range += hook.apply(game, unit, { battle, skillId }) || 0;
      });
    return range;
  }

  // ════════════════════════════════════════════════════════════
  //  适配性检查（不绑定）
  // ════════════════════════════════════════════════════════════
  //  英雄、武器、武学三者不预先绑定：
  //    · 任何英雄都可以装备任何兵器
  //    · 任何武学都可以装在任何人身上
  //  但武学与兵器有「适配性」——例如剑系武学配重刀就不合手。
  //  不适配时允许装备，但会明确告知玩家，并且该武学在战斗中不可释放。
  function weaponTypesFor(weaponId) {
    return WEAPONS[weaponId]?.type ? [WEAPONS[weaponId].type] : [];
  }

  // 该武学是否与该兵器适配
  function skillFitsWeapon(skillId, weaponId) {
    const skill = SKILLS[skillId];
    const weapon = WEAPONS[weaponId];
    if (!skill || !weapon) return false;
    if (skill.weapons.includes("any")) return true;
    return skill.weapons.includes(weapon.type);
  }

  // 适配性说明，用于界面提示玩家为什么这一招不能使
  // 兵器类型的中文名，用于说明招式与兵器为何不合
  function weaponTypeName(type) {
    const names = {
      dagger: "短兵", crossbow: "弩箭", heavy: "重兵",
      staff: "长兵", blade: "利刃", darts: "暗器",
    };
    return names[type] || type;
  }

  function skillFitReason(skillId, weaponId) {
    const skill = SKILLS[skillId];
    const weapon = WEAPONS[weaponId];
    if (!skill || !weapon) return "";
    // 合手（或通用招式）就没有任何限制
    if (skillFitsWeapon(skillId, weaponId)) return "";
    const fits = skill.weapons.map((type) => weaponTypeName(type)).join("、");
    return `「${skill.name}」属${fits}路兵器，与${weapon.name}不合，战斗中无法施展`;
  }

  // 兵器类型的中文名，用于提示文案
  const WEAPON_TYPE_NAMES = {
    dagger: "匕首",
    crossbow: "弩箭",
    heavy: "重兵",
    staff: "长棍",
    blade: "剑",
    darts: "暗器",
  };



  function sanitizeLoadout(game, heroId, patch) {
    const hero = heroData(heroId);
    const current = game.loadouts[heroId];
    if (!hero || !current) return;
    const next = { ...current, ...patch };
    // 兵器不再受英雄限制，只要存在即可
    if (!WEAPONS[next.weapon]) next.weapon = current.weapon || Object.keys(WEAPONS)[0];
    if (!ACCESSORIES[next.accessory]) next.accessory = "none";
    // 武学不再按兵器过滤：允许装备不合手的招式，但界面会明确提示
    const selected = Array.isArray(next.skills) ? next.skills : [];
    const unique = [];
    selected.forEach((id) => {
      if (SKILLS[id] && !unique.includes(id) && unique.length < 4) unique.push(id);
    });
    next.skills = unique;
    const talentIds = new Set(hero.talents.map((talent) => talent.id));
    next.talents = Array.isArray(next.talents) ? next.talents.filter((id) => talentIds.has(id)) : [];
    if (!COMBAT_TALENT_IDS.has(next.combatTalent)) next.combatTalent = null;
    game.loadouts[heroId] = next;
  }

  function positionKey(x, y) {
    return `${x},${y}`;
  }

  function inBounds(x, y) {
    return x >= 0 && x < COLS && y >= 0 && y < ROWS;
  }

  function distance(a, b) {
    return Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
  }

  function weaponAttackPattern(unit, loadouts) {
    const weaponId = unit.team === "hero" ? loadouts[unit.heroId]?.weapon : unit.weaponId;
    return WEAPONS[weaponId]?.attackPattern || "range";
  }

  function unitWeapon(unit, loadouts) {
    const id = unit.team === "hero" ? loadouts[unit.heroId]?.weapon : unit.weaponId;
    return WEAPONS[id];
  }

  function isMeleeWeapon(unit, loadouts) {
    const type = unitWeapon(unit, loadouts)?.type;
    return type !== "crossbow" && type !== "darts";
  }

  function isRangedWeapon(unit, loadouts) {
    const type = unitWeapon(unit, loadouts)?.type;
    return type === "crossbow" || type === "darts";
  }

  function attackLine(battle, actor, target, loadouts) {
    const pattern = weaponAttackPattern(actor, loadouts);
    const dx = target.x - actor.x;
    const dy = target.y - actor.y;
    if (pattern === "adjacent") return Math.abs(dx) + Math.abs(dy) === 1 ? [target] : null;
    if (pattern === "line") {
      if ((dx !== 0 && dy !== 0) || (dx === 0 && dy === 0) || Math.abs(dx) + Math.abs(dy) < 2) return null;
      const pierces = actor.team === "hero" && loadouts[actor.heroId]?.combatTalent === "ranged_pierce";
      if (pierces) return target.alive ? [target] : null;
      const stepX = Math.sign(dx);
      const stepY = Math.sign(dy);
      const cells = [];
      for (let x = actor.x + stepX, y = actor.y + stepY; x !== target.x || y !== target.y; x += stepX, y += stepY) {
        const key = positionKey(x, y);
        if (battle.terrain.includes(key) || battle.units.some((unit) => unit.x === x && unit.y === y)) return null;
        cells.push({ x, y });
      }
      if (battle.terrain.includes(positionKey(target.x, target.y))) return null;
      const firstUnit = battle.units.find((unit) => unit.x === target.x && unit.y === target.y);
      return firstUnit?.alive && firstUnit.id === target.id ? [...cells, target] : null;
    }
    return distance(actor, target) <= actor.range ? [target] : null;
  }

  function attackPreview(game, actor) {
    const battle = game.battle;
    const pattern = weaponAttackPattern(actor, game.loadouts);
    const lineCells = new Set();
    const targetIds = new Set();
    const affectedIds = new Set();
    const directions = [[1, 0], [-1, 0], [0, 1], [0, -1]];
    const pierces = actor.team === "hero" && game.loadouts[actor.heroId]?.combatTalent === "ranged_pierce";
    if (pattern === "adjacent") {
      directions.forEach(([dx, dy]) => {
        const x = actor.x + dx;
        const y = actor.y + dy;
        const occupant = battle.units.find((unit) => unit.x === x && unit.y === y);
        if (!occupant && inBounds(x, y) && !battle.terrain.includes(positionKey(x, y))) lineCells.add(positionKey(x, y));
        if (occupant?.alive && occupant.team !== actor.team) {
          targetIds.add(occupant.id);
          affectedIds.add(occupant.id);
        }
      });
    } else if (pattern === "line") {
      directions.forEach(([dx, dy]) => {
        for (let step = 1; inBounds(actor.x + dx * step, actor.y + dy * step); step += 1) {
          const x = actor.x + dx * step;
          const y = actor.y + dy * step;
          const key = positionKey(x, y);
          if (battle.terrain.includes(key) && !pierces) break;
          const occupant = battle.units.find((unit) => unit.x === x && unit.y === y);
          if (occupant) {
            if (step >= 2 && occupant.alive) targetIds.add(occupant.id);
            if (occupant.alive && (step >= 2 || pierces)) affectedIds.add(occupant.id);
            if (!pierces) break;
          }
          if (step >= 2 || pierces) lineCells.add(key);
        }
      });
    } else {
      for (let y = 0; y < ROWS; y += 1) {
        for (let x = 0; x < COLS; x += 1) {
          if (distance(actor, { x, y }) > actor.range) continue;
          const key = positionKey(x, y);
          lineCells.add(key);
          const occupant = battle.units.find((unit) => unit.x === x && unit.y === y && unit.alive);
          if (!occupant || occupant.id === actor.id) continue;
          affectedIds.add(occupant.id);
          if (occupant.team !== actor.team) targetIds.add(occupant.id);
        }
      }
    }
    return { lineCells, targetIds, affectedIds };
  }

  function canAttackTarget(game, actor, target, skillId = null) {
    if (!game.battle || !target?.alive) return false;
    // 招式按自身射程判定，不受兵器攻击图形限制
    if (skillId) {
      const skill = SKILLS[skillId];
      if (!skill || !skillAllowed(game, actor, skillId)) return false;
      if (target.team === actor.team) return false;
      return distance(actor, target) <= skillRangeFor(game, actor, skillId);
    }
    const pattern = weaponAttackPattern(actor, game.loadouts);
    // 直线兵器可以误伤队友，其余情况不能选自己人
    if (pattern !== "line" && target.team === actor.team) return false;
    return !!attackLine(game.battle, actor, target, game.loadouts);
  }

  function makeUnit(id, team, x, y, data, extra = {}) {
    return {
      id, team, x, y, name: data.name, epithet: data.epithet, color: data.color,
      hp: 2, maxHp: 2, armor: data.armor, baseSpeed: data.speed,
      speed: data.speed, apBase: data.ap, move: data.move, power: data.power, range: data.range,
      kind: data.kind || "hero", qi: data.maxQi || 0, maxQi: data.maxQi || 0,
      alive: true, guarding: false, guardAllyId: null, staggered: false,
      staggerUsed: false, blockNextPhysical: false, rooted: false,
      movedThisTurn: false, thrownWeapon: null, movedThenAttacked: false,
      attacksThisTurn: 0, skillsUsedThisTurn: [],
      // 回合内一次性标记：记录在哪个回合触发过，避免重复生效
      riposteRound: null, rootGuardRound: null,
      // 卡牌系统：抽牌堆 / 手牌 / 弃牌堆
      deck: [], hand: [], discard: [],
      // 本回合是否已经抽过牌（每个英雄每回合只抽一次）
      drewThisTurn: false,
      // 状态层（buff）：护盾吸收伤害、伤害加成提升下一次攻击
      shield: 0,
      nextAttackBonus: 0,
      ...extra,
    };
  }

  function createBattle(game, encounter) {
    const map = MAPS[encounter];
    const heroes = PLAYABLE_HEROES.map((hero, index) => {
      const loadout = game.loadouts[hero.id];
      const weapon = WEAPONS[loadout.weapon];
      const accessory = ACCESSORIES[loadout.accessory];
      const speed = speedForHero(hero, loadout);
      const unit = makeUnit(hero.id, "hero", ...map.heroes[index], {
        name: hero.name, epithet: hero.epithet, color: hero.color,
        maxHp: hero.maxHp, armor: hero.armor + accessory.armor, speed,
        ap: actionPointsForSpeed(speed), move: weapon.move + accessory.move,
        power: weapon.power, range: weapon.range, maxQi: hero.maxQi + accessory.qi,
      }, { heroId: hero.id, weaponId: loadout.weapon, accessoryId: loadout.accessory, originalX: map.heroes[index][0], originalY: map.heroes[index][1] });
      unit.qi = unit.maxQi;
      return unit;
    });
    const enemies = map.enemies.map(([enemyId, x, y], index) => {
      const data = ENEMIES[enemyId];
      const unit = makeUnit(`${enemyId}-${index}`, "enemy", x, y, data);
      unit.speed = data.speed;
      unit.ap = data.ap;
      unit.move = data.move;
      unit.power = data.power;
      unit.range = data.range;
      unit.weaponId = data.weaponId || "dagger";
      unit.armor = data.armor;
      unit.bossState = enemyId === "boss" ? "ready" : null;
      unit.warning = null;
      unit.recovery = 0;
      return unit;
    });
    const units = [...heroes, ...enemies];
    // 每关使用独立随机种子，便于复现 AI 的随机决策
    const seedBase = 719311 + ENCOUNTER_ORDER.indexOf(encounter) * 91793;
    const battle = {
      title: map.title, encounter, round: 1, units, terrain: map.terrain.map(([x, y]) => positionKey(x, y)),
      order: [], turnIndex: 0, activeId: null,
      log: [], result: null, randomSeed: seedBase,
      deathEvents: [],
      stats: { actions: 0, hits: 0, misses: 0, damage: 0, skills: {} },
      firstAttackByHero: {},
      // 战斗事件流：供表现层消费音效与特效。
      // fxSeq 是单调递增的事件序号，表现层靠它判断哪些事件是新增的，
      // 避免深拷贝快照里的历史事件被重复播放。
      fxEvents: [],
      fxSeq: 0,
    };
    buildOrder(battle, true);
    pushLog(battle, `第 1 回合开始。按速度排序，每名角色行动一次。`);
    return battle;
  }

  // 建立牌堆并抽取开局手牌（必须在 attachLoadouts 之后调用）
  function setupDecks(game) {
    const battle = game.battle;
    battle.units.forEach((unit) => {
      if (unit.team !== "hero") return;
      unit.deck = shuffleDeck(battle, buildDeck(battle, unit.heroId));
      unit.hand = [];
      unit.discard = [];
      drawOpeningHand(battle, unit);
    });
  }

  function pushLog(battle, message) {
    battle.log.unshift(message);
    battle.log = battle.log.slice(0, 16);
  }

  // 记录表现事件，供界面层播放音效与特效
  // 每个事件带一个递增的 seq，表现层用它去重，避免深拷贝快照里的历史事件被重播
  function recordFx(battle, event) {
    if (!battle.fxEvents) return;
    battle.fxSeq = (battle.fxSeq || 0) + 1;
    battle.fxEvents.push({ ...event, seq: battle.fxSeq });
  }

  // 取出 seq 大于 given 的新增事件（不清空，便于多次消费）
  function fxEventsSince(battle, seq) {
    if (!battle?.fxEvents) return [];
    return battle.fxEvents.filter((event) => (event.seq || 0) > seq);
  }

  function livingUnits(battle, team) {
    return battle.units.filter((unit) => unit.alive && (!team || unit.team === team));
  }

  function unitById(battle, id) {
    return battle.units.find((unit) => unit.id === id);
  }

  function buildOrder(battle, freshRound) {
    battle.units.forEach((unit) => {
      if (!unit.alive) return;
      if (freshRound) {
        unit.ap = unit.team === "hero" ? actionPointsForSpeed(unit.speed) : unit.apBase;
        unit.movedThisTurn = false;
        unit.movedThenAttacked = false;
        unit.attacksThisTurn = 0;
        unit.skillsUsedThisTurn = [];
        unit.guarding = false;
        unit.guardAllyId = null;
        unit.drewThisTurn = false;
        if (unit.team === "hero") {
          const loadout = battle.gameLoadouts?.[unit.heroId];
          if (loadout) {
            const regen = 1 + (loadout.talents.includes("calm") ? 1 : 0);
            unit.qi = Math.min(unit.maxQi, unit.qi + regen);
          }
        }
      }
    });
    battle.order = livingUnits(battle).sort((a, b) => b.speed - a.speed || (a.team === b.team ? a.id.localeCompare(b.id) : a.team === "hero" ? -1 : 1)).map((unit) => unit.id);
    battle.turnIndex = 0;
    battle.activeId = battle.order[0] || null;
  }

  // ════════════════════════════════════════════════════════════
  //  卡牌系统
  // ════════════════════════════════════════════════════════════

  // 建立角色的牌堆。
  // 所有角色的牌库完全相同：6 张「防御」+ 6 张「重击」，共 12 张。
  // 英雄各自的武学仍保留在 SKILLS 表中，但不再进入牌库，
  // 需要时可在这里按装备情况追加。
  function buildDeck(battle, heroId) {
    const deck = [];
    BASE_CARDS.forEach((skillId, index) => {
      for (let i = 0; i < CARD_RULES.copiesPerBaseCard; i += 1) {
        deck.push({ skillId, uid: `${skillId}#${heroId}#${index}-${i}` });
      }
    });
    return deck;
  }

  // 洗牌（Fisher-Yates）
  function shuffleDeck(battle, deck) {
    const arr = [...deck];
    for (let i = arr.length - 1; i > 0; i -= 1) {
      const j = Math.floor(roll(battle) * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
  }

  // 抽牌：牌库耗尽时把弃牌堆洗回
  function drawCard(battle, unit) {
    if (!unit.deck) return null;
    if (!unit.deck.length && unit.discard.length) {
      unit.deck = shuffleDeck(battle, unit.discard);
      unit.discard = [];
      pushLog(battle, `${unit.name}的牌库见底，弃牌堆洗回。`);
    }
    if (!unit.deck.length) {
      // 牌库与弃牌堆都空了：说明这套牌已被抽干且从未打出。
      // 此时重新生成整套牌，保证每回合总能抽到牌（否则英雄会被永久卡死）。
      const rebuilt = buildDeck(battle, unit.heroId);
      if (!rebuilt.length) return null;
      unit.deck = shuffleDeck(battle, rebuilt);
      pushLog(battle, `${unit.name}的牌已用尽，重新洗了一副新牌。`);
    }
    const card = unit.deck.shift();
    unit.hand.push(card);
    return card;
  }

  // 回合开始：抽 1 张（同一回合只抽一次）
  function drawForTurn(battle, unit) {
    if (unit.drewThisTurn) return null;
    unit.drewThisTurn = true;
    const card = drawCard(battle, unit);
    if (card) {
      const skill = SKILLS[card.skillId];
      pushLog(battle, `${unit.name}抽到「${skill?.name || card.skillId}」。`);
    }
    return card;
  }

  // 开局抽 5 张
  function drawOpeningHand(battle, unit) {
    for (let i = 0; i < CARD_RULES.openingHand; i += 1) {
      const card = drawCard(battle, unit);
      if (!card) break;
    }
    pushLog(battle, `${unit.name}开局抽取 ${unit.hand.length} 张武学牌。`);
  }

  // 手牌是否超限（只算武学牌）
  function handOverLimit(unit) {
    return (unit.hand?.length || 0) > CARD_RULES.handLimit;
  }

  // 需要舍弃的牌数
  function discardCount(unit) {
    return Math.max(0, (unit.hand?.length || 0) - CARD_RULES.handLimit);
  }

  // 玩家舍弃指定的一张手牌
  function discardCard(game, unit, uid) {
    if (!unit?.hand) return { ok: false, message: "没有手牌。" };
    const index = unit.hand.findIndex((card) => card.uid === uid);
    if (index < 0) return { ok: false, message: "找不到这张手牌。" };
    const [card] = unit.hand.splice(index, 1);
    unit.discard.push(card);
    const skill = SKILLS[card.skillId];
    pushLog(game.battle, `${unit.name}舍弃了「${skill?.name || card.skillId}」。`);
    return { ok: true };
  }

  // 打出某张武学牌：从手牌移除，进入弃牌堆
  function playCardFromHand(unit, uid) {
    const index = unit.hand.findIndex((card) => card.uid === uid);
    if (index < 0) return null;
    const [card] = unit.hand.splice(index, 1);
    unit.discard.push(card);
    return card;
  }

  // 手牌里是否有某个武学
  function hasCardInHand(unit, skillId) {
    return !!unit?.hand?.some((card) => card.skillId === skillId);
  }

  function unitLoadout(battle, heroId) {
    const hero = heroData(heroId);
    return hero ? battle.gameLoadouts[heroId] : null;
  }

  function attachLoadouts(battle, game) {
    battle.gameLoadouts = game.loadouts;
  }

  function startEncounter(game, encounter = "skirmish") {
    game.encounter = encounter;
    game.encounterIndex = Math.max(0, ENCOUNTER_ORDER.indexOf(encounter));
    game.outcome = null;
    game.phase = "combat";
    game.battle = createBattle(game, encounter);
    attachLoadouts(game.battle, game);
    setupDecks(game);
    settleToPlayer(game.battle);
    return game.battle;
  }

  function aliveAt(battle, x, y) {
    return battle.units.find((unit) => unit.alive && unit.x === x && unit.y === y);
  }

  function isBlocked(battle, x, y, ignoreId = null) {
    if (!inBounds(x, y) || battle.terrain.includes(positionKey(x, y))) return true;
    return battle.units.some((unit) => unit.id !== ignoreId && unit.x === x && unit.y === y);
  }

  function findPath(battle, unit, tx, ty, limit = Infinity) {
    if (isBlocked(battle, tx, ty, unit.id)) return null;
    const start = positionKey(unit.x, unit.y);
    const target = positionKey(tx, ty);
    const queue = [[unit.x, unit.y]];
    const previous = new Map([[start, null]]);
    while (queue.length) {
      const [x, y] = queue.shift();
      const key = positionKey(x, y);
      if (key === target) break;
      for (const [nx, ny] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]]) {
        const nextKey = positionKey(nx, ny);
        if (!inBounds(nx, ny) || previous.has(nextKey) || isBlocked(battle, nx, ny, unit.id)) continue;
        previous.set(nextKey, key);
        queue.push([nx, ny]);
      }
    }
    if (!previous.has(target)) return null;
    const path = [];
    let key = target;
    while (key && key !== start) {
      const [x, y] = key.split(",").map(Number);
      path.push({ x, y });
      key = previous.get(key);
    }
    path.reverse();
    return path.length <= limit ? path : null;
  }

  function canAct(battle, unit) {
    return !!unit && unit.alive && unit.team === "hero" && battle.activeId === unit.id && !battle.result;
  }

  // 舍弃阶段进行中时，角色不得再执行战斗动作。
  // 否则玩家可以在「选牌舍弃」的同时出招，导致 pendingDiscard.count
  // 与实际需舍弃数量不一致，界面显示的数字也会对不上。
  function isDiscarding(game) {
    return !!game?.pendingDiscard;
  }

  function activeUnit(battle) {
    return battle.activeId ? unitById(battle, battle.activeId) : null;
  }

  function skillFor(heroId, skillId) {
    const hero = heroData(heroId);
    return hero && SKILLS[skillId] && hero.skills && SKILLS[skillId] ? SKILLS[skillId] : SKILLS[skillId];
  }

  function skillAllowed(game, unit, skillId) {
    const skill = SKILLS[skillId];
    if (!skill || !unit || unit.team !== "hero") return false;
    const loadout = game.loadouts[unit.heroId];
    // 基础牌（防御/重击）永远可用，不受兵器与整备配置限制
    if (BASE_CARDS.includes(skillId)) {
      if (unit.team === "hero" && unit.hand && !hasCardInHand(unit, skillId)) return false;
      return true;
    }
    // 必须已装备、且与当前兵器合手
    if (!loadout.skills.includes(skillId) || !skillFitsWeapon(skillId, loadout.weapon)) return false;
    // 卡牌制：还必须在手牌里（敌方可跳过手牌检查）
    if (unit.team === "hero" && unit.hand && !hasCardInHand(unit, skillId)) return false;
    return true;
  }

  // 该招式当前无法施展的原因（空字符串表示可以施展）
  function skillBlockedReason(game, unit, skillId) {
    const skill = SKILLS[skillId];
    if (!skill || !unit || unit.team !== "hero") return "招式无效";
    const loadout = game.loadouts[unit.heroId];
    // 基础牌不受整备限制
    if (!BASE_CARDS.includes(skillId) && !loadout.skills.includes(skillId)) return `「${skill.name}」未装备`;
    if (!skillFitsWeapon(skillId, loadout.weapon)) return skillFitReason(skillId, loadout.weapon);
    if (unit.hand && !hasCardInHand(unit, skillId)) return `「${skill.name}」不在手牌中，需要先抽到这张牌`;
    return "";
  }

  function accuracyFor(battle, attacker, target, skillId = null) {
    let chance = 92;
    const skill = skillId ? SKILLS[skillId] : null;
    if (skill && skill.range >= 4 && distance(attacker, target) > 3) {
      const loadout = attacker.team === "hero" ? unitLoadout(battle, attacker.heroId) : null;
    }
    return Math.max(55, Math.min(100, chance));
  }

  function roll(battle) {
    battle.randomSeed = (battle.randomSeed * 48271) % 2147483647;
    return battle.randomSeed / 2147483647;
  }

  // 统一判定战斗是否结束。返回 "victory" / "defeat" / null。
  // 双方同时全灭时按「防守方存活优先」处理：全部阵亡算失败，
  // 否则会留下 result 为 null 的僵局，界面既不能继续也不能重试。
  function evaluateBattleEnd(battle) {
    if (battle.result) return battle.result;
    const heroesAlive = livingUnits(battle, "hero").length;
    const enemiesAlive = livingUnits(battle, "enemy").length;
    if (!enemiesAlive && !heroesAlive) {
      battle.result = "defeat";
      battle.stats.survivors = 0;
      return battle.result;
    }
    if (!enemiesAlive) {
      battle.result = "victory";
      battle.stats.survivors = heroesAlive;
      return battle.result;
    }
    if (!heroesAlive) {
      battle.result = "defeat";
      return battle.result;
    }
    return null;
  }

  function removeUnitIfDown(battle, unit) {
    if (unit.hp > 0) return false;
    unit.hp = 0;
    unit.alive = false;
    unit.ap = 0;
    battle.deathEvents.push({ unitId: unit.id, x: unit.x, y: unit.y });
    pushLog(battle, `${unit.name}倒下了。`);
    evaluateBattleEnd(battle);
    return true;
  }

  function hasTalent(unit, talentId, battle) {
    if (unit.team !== "hero" || !unit.heroId) return false;
    const loadout = battle?.gameLoadouts?.[unit.heroId];
    return !!loadout?.talents.includes(talentId);
  }

  // —— 伤害加成表 ——
  // 所有「额外伤害」都集中在这里定义。每一项声明它何时生效、加多少点，
  // 预览（previewAttack）与实际结算（applyDamage）共用同一份逻辑，
  // 因此不会出现「界面显示加成、实际没加成」的情况。
  //
  // 条件函数签名：(attacker, target, ctx) => boolean
  const DAMAGE_BONUSES = [
    {
      id: "opening",
      name: "破绽",
      amount: 1,
      when: (attacker, target, ctx) => hasTalent(attacker, "opening", ctx.battle)
        && target.hp === target.maxHp,
    },
    {
      id: "afterstep",
      name: "踏后出剑",
      amount: 1,
      when: (attacker, target, ctx) => hasTalent(attacker, "afterstep", ctx.battle)
        && attacker.movedThisTurn
        && attacker.attacksThisTurn === 0,
    },
    {
      id: "weakpoint",
      name: "觅隙",
      amount: 1,
      when: (attacker, target, ctx) => hasTalent(attacker, "weakpoint", ctx.battle)
        && target.staggered,
    },

  ];

  // 计算攻击者对目标本次攻击的额外伤害
  function damageBonus(battle, attacker, target, ctx = {}) {
    let bonus = 0;
    const applied = [];
    DAMAGE_BONUSES.forEach((entry) => {
      if (!entry.when(attacker, target, ctx)) return;
      bonus += entry.amount;
      applied.push(entry.name);
    });
    return { bonus, applied };
  }

  // 玩具量表下的伤害结算：
  // 普通攻击固定 1 点，暴击为 2 点且无视护甲（属于普通攻击的强化）；
  // 重招造成 2 点，但目标每点护甲抵消 1 点（下限 1）。
  // 因此「断岳」破甲能让后续重击打满 2 点，形成破甲→重击的战术循环。
  function skillDamageAmount(target, amount) {
    if (amount <= 1) return 1;
    return Math.max(1, amount - target.armor);
  }

  // options:
  //   armorApplies  重招才吃护甲；普通攻击与暴击固定命中
  //   consumeExposed 本次命中是否消耗目标的暴露标记
  function applyDamage(battle, attacker, target, base, skillId = null, amount = 1, options = {}) {
    if (!target.alive) return { hit: false, damage: 0 };
    const armorApplies = !!options.armorApplies;
    // 护同袍：被保护者受击时，由护佑者代为承受
    const guardian = battle.units.find((unit) => unit.alive && unit.guardAllyId === target.id);
    if (guardian) {
      guardian.guardAllyId = null;
      pushLog(battle, `${guardian.name}护住${target.name}，替他承受这一击。`);
      const shared = applyDamage(battle, attacker, guardian, base, skillId, amount, options);
      if (shared.hit && hasTalent(guardian, "intercept", battle) && guardian.alive && attacker.alive && guardian.riposteRound !== battle.round) {
        guardian.riposteRound = battle.round;
        pushLog(battle, `${guardian.name}截击反击${attacker.name}。`);
        applyDamage(battle, guardian, attacker, base, skillId, 1, { armorApplies: false });
      }
      return shared;
    }
    if (target.blockNextPhysical) {
      target.blockNextPhysical = false;
      battle.stats.hits += 1;
      pushLog(battle, `${target.name}格挡了${attacker.name}的攻击。`);
      recordFx(battle, { type: "blocked", targetId: target.id, attackerId: attacker.id });
      return { hit: true, damage: 0, blocked: true, chance: 100 };
    }
    // 守中架势：抵消下一次受击，并触发借势反击
    if (target.guarding) {
      target.guarding = false;
      battle.stats.hits += 1;
      pushLog(battle, `${target.name}守中卸开了${attacker.name}的攻击。`);
      recordFx(battle, { type: "blocked", targetId: target.id, attackerId: attacker.id });
      if (distance(target, attacker) === 1 && hasTalent(target, "riposte", battle) && target.riposteRound !== battle.round) {
        target.riposteRound = battle.round;
        pushLog(battle, `${target.name}借势反击${attacker.name}。`);
        applyDamage(battle, target, attacker, base, skillId, 1, { armorApplies: false });
      }
      return { hit: true, damage: 0, blocked: true, chance: 100 };
    }
    // 沉根：未移动时抵消一次攻击
    if (hasTalent(target, "rooted", battle) && !target.movedThisTurn && target.rootGuardRound !== battle.round) {
      target.rootGuardRound = battle.round;
      battle.stats.hits += 1;
      pushLog(battle, `${target.name}沉根站稳，卸去这一击。`);
      recordFx(battle, { type: "blocked", targetId: target.id, attackerId: attacker.id });
      return { hit: true, damage: 0, blocked: true, chance: 100 };
    }
    // 天赋与状态带来的额外伤害（预览与结算共用同一份定义）
    const bonus = damageBonus(battle, attacker, target, { skillId, battle });
    let finalAmount = amount + bonus.bonus;
    // 「重击」buff：加在伤害基数上，因此会被护甲抵消。
    // 只对攻击者自己的下一次攻击生效，打出后即消耗。
    if (attacker.nextAttackBonus > 0) {
      finalAmount += attacker.nextAttackBonus;
      pushLog(battle, `${attacker.name}的重击蓄力生效，伤害基数 +${attacker.nextAttackBonus}。`);
      attacker.nextAttackBonus = 0;
    }
    // 定阵：未移动时受到的伤害减少 1 点
    if (hasTalent(target, "anchor", battle) && !target.movedThisTurn) finalAmount = Math.max(1, finalAmount - 1);
    // 不退：气血低于一半时受到的伤害减少 1 点
    if (hasTalent(target, "steadfast", battle) && target.hp * 2 < target.maxHp) finalAmount = Math.max(1, finalAmount - 1);
    // 护甲抵消：仅重招生效，普通攻击与暴击固定命中
    if (armorApplies) finalAmount = skillDamageAmount(target, finalAmount);
    // 暴露标记在造成伤害后消耗
    // 护盾是最后一道防线：护甲减免之后再由护盾吸收
    let absorbed = 0;
    if (target.shield > 0 && finalAmount > 0) {
      absorbed = Math.min(target.shield, finalAmount);
      target.shield -= absorbed;
      finalAmount -= absorbed;
      battle.stats.hits += 1;
      if (absorbed > 0) {
        pushLog(battle, `${target.name}的护盾吸收了 ${absorbed} 点伤害${target.shield > 0 ? `，还剩 ${target.shield} 点` : "，护盾破碎"}。`);
      }
      if (finalAmount <= 0) {
        recordFx(battle, { type: "blocked", targetId: target.id, attackerId: attacker.id });
        battle.stats.damage += absorbed;
        return { hit: true, damage: 0, blocked: true, absorbed, chance: 100 };
      }
    }
    const incoming = finalAmount;
    target.hp -= incoming;
    battle.stats.hits += 1;
    battle.stats.damage += incoming + absorbed;
    pushLog(battle, `${attacker.name}攻击${target.name}，造成 ${incoming} 点伤害。`);
    if (bonus.applied.length) {
      pushLog(battle, `${bonus.applied.join("、")}加成生效，伤害提升至 ${incoming} 点。`);
    }
    recordFx(battle, {
      type: incoming >= 2 ? "heavy" : "normal",
      targetId: target.id,
      attackerId: attacker.id,
      damage: incoming,
      lethal: target.hp <= 0,
    });
    removeUnitIfDown(battle, target);
    return { hit: true, damage: incoming, chance: 100 };
  }

  function piercingLineTargets(battle, actor, target) {
    const dx = Math.sign(target.x - actor.x);
    const dy = Math.sign(target.y - actor.y);
    const targets = [];
    for (let x = actor.x + dx, y = actor.y + dy; inBounds(x, y); x += dx, y += dy) {
      const unit = battle.units.find((candidate) => candidate.alive && candidate.x === x && candidate.y === y);
      if (unit) targets.push(unit);
    }
    return targets;
  }

  // 普通攻击：消耗 1 点行动点，按兵器攻击图形判定目标。
  // 伤害固定 1 点（无视护甲），暴击 2 点（无视护甲）。
  // 「重击」buff 加在伤害基数上，因此会被护甲抵消。
  function performAttack(game, targetId) {
    const battle = game.battle;
    const actor = activeUnit(battle);
    if (!canAct(battle, actor)) return { ok: false, message: "当前不是该角色的行动。" };
    if (isDiscarding(game)) return { ok: false, message: "请先完成手牌舍弃。" };
    const target = unitById(battle, targetId);
    if (!target || !target.alive) return { ok: false, message: "请选择有效目标。" };
    const attackPattern = weaponAttackPattern(actor, game.loadouts);
    if (attackPattern === "line" || attackPattern === "adjacent") {
      if (!attackLine(battle, actor, target, game.loadouts)) return { ok: false, message: "目标不在兵器可攻击的直线上，或射线被阻挡。" };
      if (target.team === actor.team && attackPattern !== "line") return { ok: false, message: "请选择敌人。" };
    } else {
      if (target.team === actor.team) return { ok: false, message: "请选择敌人。" };
      if (distance(actor, target) > actor.range) return { ok: false, message: `目标超出距离（${actor.range} 格）。` };
    }
    if (actor.ap < 1) return { ok: false, message: "行动点不足。" };
    actor.ap -= 1;
    const combatTalent = actor.team === "hero" ? game.loadouts[actor.heroId].combatTalent : null;
    const pierces = attackPattern === "line" && combatTalent === "ranged_pierce";
    const victims = pierces ? piercingLineTargets(battle, actor, target) : [target];
    const critical = combatTalent === "melee_burst" && isMeleeWeapon(actor, game.loadouts) && roll(battle) < 0.5;
    const result = victims.reduce((lastResult, victim) => {
      const hit = applyDamage(battle, actor, victim, actor.power, null, critical ? 2 : 1, { armorApplies: false });
      if (hit.hit && !hit.blocked && combatTalent === "ranged_root" && isRangedWeapon(actor, game.loadouts) && victim.team === "enemy" && victim.alive) {
        victim.rooted = true;
        pushLog(battle, `${victim.name}被缠绕，下回合无法移动。`);
      }
      return lastResult?.hit ? lastResult : hit;
    }, null);
    if (critical && result?.hit && !result.blocked) pushLog(battle, `${actor.name}的重创天赋触发，造成双倍伤害。`);
    if (combatTalent === "melee_guard" && isMeleeWeapon(actor, game.loadouts)) {
      actor.blockNextPhysical = true;
      pushLog(battle, `${actor.name}卸力蓄势，可格挡下一次物理攻击。`);
    }
    actor.attacksThisTurn += 1;
    battle.stats.actions += 1;
    return finishActionIfNeeded(game);
  }

  function moveUnit(game, x, y, skillId = null, cardUid = null) {
    const battle = game.battle;
    const actor = activeUnit(battle);
    if (!canAct(battle, actor)) return { ok: false, message: "当前不是该角色的行动。" };
    if (isDiscarding(game)) return { ok: false, message: "请先完成手牌舍弃。" };
    if (actor.rooted) return { ok: false, message: "被缠绕，本回合无法移动。" };
    const skill = skillId ? SKILLS[skillId] : null;
    if (skillId && (!skillAllowed(game, actor, skillId) || skill.effect !== "move")) return { ok: false, message: "移动招式无效。" };
    if (actor.thrownWeapon && x === actor.thrownWeapon.x && y === actor.thrownWeapon.y && distance(actor, { x, y }) <= 1) {
      if (actor.ap < 1) return { ok: false, message: "行动点不足。" };
      actor.ap -= 1;
      pickupThrownWeapon(battle, actor);
      return finishActionIfNeeded(game);
    }
    const moveCost = skill ? skill.cost : 1;
    if (actor.ap < moveCost) return { ok: false, message: "行动点不足。" };
    const maxMove = skill ? 4 : actor.move;
    const path = findPath(battle, actor, x, y, maxMove);
    if (!path || !path.length) return { ok: false, message: `无法抵达该格（最多移动 ${maxMove} 格）。` };
    actor.ap -= moveCost;
    if (skill) {
      actor.skillsUsedThisTurn.push(skillId);
      battle.stats.skills[skillId] = (battle.stats.skills[skillId] || 0) + 1;
      // 出牌：从手牌移除并进入弃牌堆（cardUid 精确定位，否则取第一张同名牌）
      if (actor.team === "hero" && actor.hand) {
        const card = cardUid
          ? actor.hand.find((c) => c.uid === cardUid)
          : actor.hand.find((c) => c.skillId === skillId);
        if (card) playCardFromHand(actor, card.uid);
      }
    }
    actor.x = x;
    actor.y = y;
    if (actor.thrownWeapon && actor.x === actor.thrownWeapon.x && actor.y === actor.thrownWeapon.y) pickupThrownWeapon(battle, actor);
    actor.movedThisTurn = true;
    battle.stats.actions += 1;
    runHooks("onMove", game, actor, { battle, skillId });
    pushLog(battle, `${actor.name}${skill ? `施展${skill.name}` : "移动"}至新位置。`);
    return finishActionIfNeeded(game);
  }

  function pickupThrownWeapon(battle, actor) {
    actor.weaponId = actor.thrownWeapon.weaponId;
    actor.thrownWeapon = null;
    actor.power = WEAPONS[actor.weaponId].power;
    actor.range = WEAPONS[actor.weaponId].range;
    pushLog(battle, `${actor.name}拾回了兵器。`);
  }

  // 打出「防御」「重击」这类状态牌：立即施加 buff，不消耗目标。
  function playBuffCard(game, skillId, cardUid = null) {
    const battle = game.battle;
    const actor = activeUnit(battle);
    if (!canAct(battle, actor)) return { ok: false, message: "当前不是该角色的行动。" };
    if (isDiscarding(game)) return { ok: false, message: "请先完成手牌舍弃。" };
    const skill = SKILLS[skillId];
    if (!skill || skill.type !== "buff") return { ok: false, message: "招式无效。" };
    // 必须指定具体那张牌，并且它确实在手牌里 ——
    // 只按 skillId 校验会让同一张牌被反复打出刷 buff
    if (cardUid) {
      const held = (actor.hand || []).find((c) => c.uid === cardUid);
      if (!held) return { ok: false, message: "这张牌已不在手牌中。" };
      if (held.skillId !== skillId) return { ok: false, message: "牌与招式不匹配。" };
    } else if (!hasCardInHand(actor, skillId)) {
      return { ok: false, message: `「${skill.name}」不在手牌中，需要先抽到这张牌` };
    }
    if (!skillAllowed(game, actor, skillId)) {
      return { ok: false, message: skillBlockedReason(game, actor, skillId) || "无法施展。" };
    }
    const cost = skill.cost || 1;
    if (actor.ap < cost) return { ok: false, message: "行动点不足。" };
    actor.ap -= cost;
    battle.stats.actions += 1;
    battle.stats.skills[skillId] = (battle.stats.skills[skillId] || 0) + 1;
    if (skill.effect === "shield") {
      actor.shield += 1;
      pushLog(battle, `${actor.name}凝聚护盾，当前护盾 ${actor.shield} 点。`);
    } else if (skill.effect === "damageBuff") {
      actor.nextAttackBonus += 1;
      pushLog(battle, `${actor.name}蓄力重击，下次攻击伤害基数 +1。`);
    }
    // 出牌：从手牌移除并进入弃牌堆
    if (actor.team === "hero" && actor.hand) {
      const card = cardUid
        ? actor.hand.find((c) => c.uid === cardUid)
        : actor.hand.find((c) => c.skillId === skillId);
      if (card) playCardFromHand(actor, card.uid);
    }
    recordFx(battle, { type: "buff", unitId: actor.id, skillId });
    return finishActionIfNeeded(game);
  }

  // 手牌超限时进入舍弃阶段。返回 true 表示需要玩家先舍弃，回合尚未推进。
  // 结束回合与「行动点耗尽自动推进」两条路径都必须走这里，否则玩家可以
  // 靠打光行动点绕过舍弃界面，让手牌无限累积。
  function beginDiscardIfNeeded(game, actor) {
    if (!actor || actor.team !== "hero" || !actor.hand) return false;
    if (!handOverLimit(actor)) return false;
    game.pendingDiscard = {
      unitId: actor.id,
      // 只记录身份，不缓存数量：舍弃期间数量必须实时计算，
      // 否则界面显示的数字会与实际需要舍弃的张数对不上。
      count: discardCount(actor),
      overflow: actor.hand.length - CARD_RULES.handLimit,
    };
    pushLog(game.battle, `${actor.name}手牌过多（${actor.hand.length} 张），需舍弃 ${discardCount(actor)} 张。`);
    return true;
  }

  function finishActionIfNeeded(game) {
    const battle = game.battle;
    if (!battle.result) {
      const actor = activeUnit(battle);
      if (!actor || actor.ap <= 0) {
        if (actor?.rooted) {
          actor.rooted = false;
          pushLog(battle, `${actor.name}挣脱了缠绕。`);
        }
        // 行动点耗尽时同样要先处理手牌超限，再推进回合
        evaluateBattleEnd(battle);
        if (!beginDiscardIfNeeded(game, actor)) advanceTurn(game);
      }
    }
    if (battle.result) finalizeBattle(game);
    if (battle.result) return { ok: true, result: battle.result };
    return { ok: true };
  }

  function finalizeBattle(game) {
    const battle = game.battle;
    game.outcome = battle.result;
    game.lastStats = { ...battle.stats, rounds: battle.round, survivors: livingUnits(battle, "hero").length };
    if (battle.result === "defeat") {
      game.phase = "defeat";
      game.nextEncounter = battle.encounter;
    } else {
      // 关卡流程：山道遭遇 → 林间伏击 → 山道关隘 → 寨中校场
      const index = ENCOUNTER_ORDER.indexOf(battle.encounter);
      const nextIndex = index + 1;
      if (nextIndex >= ENCOUNTER_ORDER.length) {
        game.phase = "complete";
        game.nextEncounter = battle.encounter;
      } else {
        game.phase = "intermission";
        game.nextEncounter = ENCOUNTER_ORDER[nextIndex];
        game.encounterIndex = nextIndex;
      }
      if (!game.cleared.includes(battle.encounter)) game.cleared.push(battle.encounter);
    }
  }

  function endTurn(game) {
    // 任何路径进入结束回合前，先确认战斗是否已经分出胜负。
    // 否则敌人被清空但没走 removeUnitIfDown 时，会留下 result 为 null 的僵局。
    if (evaluateBattleEnd(game.battle)) {
      finalizeBattle(game);
      return { ok: true, result: game.battle.result };
    }
    const actor = activeUnit(game.battle);
    if (!canAct(game.battle, actor)) {
      return { ok: false, message: "当前没有可结束的行动。" };
    }
    actor.ap = 0;
    if (actor.rooted) {
      actor.rooted = false;
      pushLog(game.battle, `${actor.name}的缠绕效果结束。`);
    }
    // 手牌超限时先进入舍弃阶段，由玩家选择要丢的牌
    if (beginDiscardIfNeeded(game, actor)) {
      return { ok: true, needDiscard: true, discardCount: discardCount(actor) };
    }
    pushLog(game.battle, `${actor.name}结束本回合行动。`);
    advanceTurn(game);
    if (game.battle.result) finalizeBattle(game);
    return { ok: true };
  }

  // 舍弃指定数量的手牌后推进回合
  function finishDiscard(game) {
    const pending = game.pendingDiscard;
    if (!pending) return { ok: false, message: "当前没有待舍弃的手牌。" };
    const actor = unitById(game.battle, pending.unitId);
    if (!actor) { game.pendingDiscard = null; return { ok: false, message: "角色已不在场。" }; }
    if (handOverLimit(actor)) {
      return { ok: false, message: `还需舍弃 ${discardCount(actor)} 张。` };
    }
    game.pendingDiscard = null;
    pushLog(game.battle, `${actor.name}结束本回合行动。`);
    evaluateBattleEnd(game.battle);
    advanceTurn(game);
    if (game.battle.result) finalizeBattle(game);
    return { ok: true };
  }

  function advanceTurn(game) {
    const battle = game.battle;
    // 回合推进前先确认战斗是否已经分出胜负，避免留下 result 为 null 的僵局
    evaluateBattleEnd(battle);
    let guardSteps = 0;
    while (!battle.result && guardSteps < battle.units.length * 3) {
      guardSteps += 1;
      battle.turnIndex += 1;
      if (battle.turnIndex >= battle.order.length) {
        battle.round += 1;
        buildOrder(battle, true);
        battle.turnIndex = -1;
        pushLog(battle, `第 ${battle.round} 回合开始。`);
      }
      const unit = unitById(battle, battle.order[battle.turnIndex]);
      if (!unit || !unit.alive) continue;
      battle.activeId = unit.id;
      if (unit.team === "hero") {
        // 英雄回合开始：抽 1 张牌
        drawForTurn(battle, unit);
        return;
      }
      runEnemyTurn(game, unit);
    }
    if (guardSteps >= battle.units.length * 3 && !battle.result) {
      pushLog(battle, "行动队列异常中止。");
    }
    if (!battle.result) settleToPlayer(battle);
    if (battle.result) finalizeBattle(game);
  }

  function settleToPlayer(battle) {
    let attempts = 0;
    while (battle.activeId && attempts < battle.units.length) {
      attempts += 1;
      const active = unitById(battle, battle.activeId);
      if (active?.team === "hero" && active.alive) {
        // 轮到这个英雄时确保已抽牌
        drawForTurn(battle, active);
        break;
      }
      battle.turnIndex += 1;
      if (battle.turnIndex >= battle.order.length) {
        battle.round += 1;
        buildOrder(battle, true);
        pushLog(battle, `第 ${battle.round} 回合开始。`);
      } else {
        const next = unitById(battle, battle.order[battle.turnIndex]);
        if (!next || !next.alive) continue;
        battle.activeId = next.id;
        if (next.team === "enemy") {
          runEnemyTurn({ battle, loadouts: battle.gameLoadouts }, next);
          continue;
        }
        // 英雄回合开始：抽 1 张牌
        drawForTurn(battle, next);
        break;
      }
    }
  }

  // —— 敌方 AI 决策辅助 ——

  function enemyProfile(enemy) {
    const base = ENEMIES[enemy.id.split("-")[0]]?.ai || {};
    return {
      aggression: base.aggression ?? 0.6,
      prefersFlank: base.prefersFlank ?? 0.3,
      guardsWhenLow: base.guardsWhenLow ?? 0,
      focusLowest: base.focusLowest ?? false,
      keepDistance: base.keepDistance ?? 0,
      protector: base.protector ?? false,
    };
  }

  // 某格是否被地形或队友遮蔽，远程单位躲在后面更安全
  function isCovered(battle, x, y, from) {
    const dx = Math.sign(from.x - x);
    const dy = Math.sign(from.y - y);
    let cx = x + dx;
    let cy = y + dy;
    while (inBounds(cx, cy) && !(cx === from.x && cy === from.y)) {
      if (battle.terrain.includes(positionKey(cx, cy))) return true;
      const blocker = battle.units.find((unit) => unit.alive && unit.x === cx && unit.y === cy);
      if (blocker) return true;
      cx += dx;
      cy += dy;
    }
    return false;
  }

  // 该格到最近英雄的直线是否畅通，用于远程单位判断射击线路
  function hasClearShot(battle, from, target) {
    const dx = Math.sign(target.x - from.x);
    const dy = Math.sign(target.y - from.y);
    if (dx !== 0 && dy !== 0) return false;
    const steps = Math.abs(target.x - from.x) + Math.abs(target.y - from.y);
    if (steps < 2) return false;
    for (let step = 1; step < steps; step += 1) {
      const x = from.x + dx * step;
      const y = from.y + dy * step;
      if (battle.terrain.includes(positionKey(x, y))) return false;
      if (battle.units.some((unit) => unit.alive && unit.x === x && unit.y === y)) return false;
    }
    return true;
  }

  // 选择攻击目标：结合距离、血量、威胁与击杀收益
  function chooseEnemyTarget(battle, enemy, targets) {
    const profile = enemyProfile(enemy);
    const scored = targets.map((hero) => {
      const dist = distance(enemy, hero);
      const canHit = !!attackLine(battle, enemy, hero, battle.gameLoadouts || {});
      let score = 0;
      // 能打到手的优先
      if (canHit) score += 100 - dist * 6;
      // 残血优先收割
      if (profile.focusLowest && hero.hp <= 1) score += 30;
      if (hero.hp * 2 <= hero.maxHp) score += 10;
      // 威胁评估：能打到自己且血量高的英雄更危险
      const heroWeapon = hero.team === "hero" ? WEAPONS[battle.gameLoadouts?.[hero.heroId]?.weapon] : null;
      if (heroWeapon && heroWeapon.range >= 2) score += 8;
      if (hero.guardAllyId) score += 6;
      return { hero, score, canHit, dist };
    });
    scored.sort((a, b) => b.score - a.score || a.dist - b.dist);
    return scored[0] || null;
  }

  // 为敌人挑选最佳落脚点：综合距离、朝向、掩体与侧翼
  // 分数语义：越大越好。排序取最大分。
  function chooseEnemyDestination(battle, enemy, target, options = {}) {
    const profile = enemyProfile(enemy);
    const keepDistance = options.keepDistance ?? profile.keepDistance;
    const desired = keepDistance || (enemy.weaponId === "crossbow" ? 3 : enemy.range);
    const candidates = [];
    for (let y = 0; y < ROWS; y += 1) {
      for (let x = 0; x < COLS; x += 1) {
        if ((x === enemy.x && y === enemy.y) || isBlocked(battle, x, y, enemy.id)) continue;
        const path = findPath(battle, enemy, x, y, enemy.move);
        if (!path?.length) continue;
        const rangeDistance = distance({ x, y }, target);
        let score = 0;
        if (keepDistance) {
          // 远程单位：贴脸要罚，离得远无所谓，但要能打得到
          if (rangeDistance < desired) score -= (desired - rangeDistance) * 14;
          if (hasClearShot(battle, { x, y }, target)) score += 22;
          else score += 8;
        } else {
          // 近战单位：理想是刚好贴在攻击距离上。
          // 太远要罚，而且离目标越近越好 —— 不能用绝对值对称惩罚，
          // 否则当所有可达格都比理想距离更远时，敌人会往反方向跑。
          if (rangeDistance > desired) score -= (rangeDistance - desired) * 12;
          else score += (desired - rangeDistance) * 6;
        }
        // 绕远路的代价：路径比直线距离多出来的步数才罚
        const direct = distance(enemy, target);
        const detour = Math.max(0, path.length - direct);
        score -= detour * 3;
        // 侧翼倾向：允许绕行，但只是轻微加权，不能盖过逼近目标
        score += profile.prefersFlank * detour * 2;
        // 掩体价值：能挡住远程射线时加分，谨慎的敌人更看重
        if (isCovered(battle, x, y, target)) score += profile.aggression < 0.5 ? 14 : 4;
        candidates.push({ x, y, path, score });
      }
    }
    // 分数越大越好
    candidates.sort((a, b) => b.score - a.score || a.path.length - b.path.length);
    return candidates[0] || null;
  }

  // 敌人是否值得在低血量时选择防守
  function shouldGuard(battle, enemy) {
    const profile = enemyProfile(enemy);
    if (!profile.guardsWhenLow) return false;
    if (enemy.guarding) return false;
    const ratio = enemy.hp / enemy.maxHp;
    if (ratio > 0.5) return false;
    // 附近有敌人且自己处于劣势时更倾向自保
    const pressure = livingUnits(battle, "hero")
      .filter((hero) => distance(enemy, hero) <= 2).length;
    // 必须用战斗种子驱动的随机数，否则同一场战斗无法复现
    return roll(battle) < profile.guardsWhenLow * (1 + pressure * 0.3);
  }

  function runEnemyTurn(gameOrBattle, enemy) {
    const battle = gameOrBattle.battle || gameOrBattle;
    const recordPresentation = (type) => {
      if (gameOrBattle.battle) {
        gameOrBattle.presentationEvents ||= [];
        gameOrBattle.presentationEvents.push({ type, unitId: enemy.id, state: JSON.parse(JSON.stringify(battle)) });
      }
    };
    if (!enemy.alive) return;
    recordPresentation("begin");
    if (enemy.staggered) {
      enemy.staggered = false;
      enemy.warning = null;
      enemy.recovery = Math.max(enemy.recovery, 1);
      pushLog(battle, `${enemy.name}被迟滞，行动中断。`);
      recordPresentation("wait");
      enemy.rooted = false;
      return;
    }
    if (enemy.kind === "boss") {
      runBossTurn(gameOrBattle, enemy);
      enemy.rooted = false;
      return;
    }
    let actions = enemy.ap;
    let guardedThisTurn = false;
    while (actions > 0 && enemy.alive && !battle.result) {
      const targets = livingUnits(battle, "hero");
      if (!targets.length) { battle.result = "defeat"; break; }
      // 低血量时按概率选择防守而非进攻
      if (!guardedThisTurn && shouldGuard(battle, enemy)) {
        guardedThisTurn = true;
        enemy.guarding = true;
        pushLog(battle, `${enemy.name}收势护身，等待时机。`);
        recordPresentation("wait");
        actions -= 1;
        continue;
      }
      const decision = chooseEnemyTarget(battle, enemy, targets);
      const attackTarget = decision?.canHit ? decision.hero : null;
      if (attackTarget) {
        applyDamage(battle, enemy, attackTarget, enemy.power, null, 1, { armorApplies: false });
        recordPresentation("attack");
        actions -= 1;
      } else if (enemy.rooted) {
        pushLog(battle, `${enemy.name}被缠绕，无法移动。`);
        recordPresentation("wait");
        break;
      } else {
        const target = decision?.hero || targets[0];
        const destination = chooseEnemyDestination(battle, enemy, target);
        if (destination) {
          // 一次走完整条路径，避免逐格磨蹭
          const step = destination.path[destination.path.length - 1];
          enemy.x = step.x;
          enemy.y = step.y;
          pushLog(battle, `${enemy.name}逼近${target.name}。`);
          recordPresentation("move");
          actions -= 1;
        } else break;
      }
    }
    enemy.rooted = false;
  }

  function nearestHero(battle, from) {
    return livingUnits(battle, "hero").sort((a, b) => distance(from, a) - distance(from, b) || a.hp - b.hp)[0];
  }

  function runBossTurn(gameOrBattle, boss) {
    const battle = gameOrBattle.battle || gameOrBattle;
    const recordPresentation = (type) => {
      if (gameOrBattle.battle) {
        gameOrBattle.presentationEvents ||= [];
        gameOrBattle.presentationEvents.push({ type, unitId: boss.id, state: JSON.parse(JSON.stringify(battle)) });
      }
    };
    // 阶段转换：气血过半后进入狂化，速度提升且招式更凶
    // 玩具量表下气血只有 2 点，因此用「已受伤」作为过半判据
    const enraged = boss.maxHp > 0 && (boss.hp * 2 < boss.maxHp || boss.hp < boss.maxHp);
    if (enraged && !boss.enraged) {
      boss.enraged = true;
      boss.speed += 2;
      boss.power += 3;
      pushLog(battle, `${boss.name}铁面裂开，气势暴涨！`);
      recordPresentation("wait");
      return;
    }
    if (boss.warning) {
      const victims = livingUnits(battle, "hero").filter((hero) => boss.warning.cells.includes(positionKey(hero.x, hero.y)));
      victims.forEach((hero) => applyDamage(battle, boss, hero, boss.power, null, 1, { armorApplies: false }));
      if (!victims.length) pushLog(battle, `${boss.name}的重击落空。`);
      else pushLog(battle, `${boss.name}震击预警区域。`);
      boss.warning = null;
      boss.recovery = boss.enraged ? 0 : 1;
      recordPresentation("attack");
      return;
    }
    if (boss.recovery > 0) {
      boss.recovery -= 1;
      pushLog(battle, `${boss.name}正在收势，露出破绽。`);
      recordPresentation("wait");
      return;
    }
    const decision = chooseEnemyTarget(battle, boss, livingUnits(battle, "hero"));
    const target = decision?.hero;
    if (!target) return;
    // 狂暴期改用大范围重震，覆盖更大的区域
    const spread = boss.enraged ? 2 : 1;
    const cells = [];
    for (let dy = -spread; dy <= spread; dy += 1) {
      for (let dx = -spread; dx <= spread; dx += 1) {
        if (Math.abs(dx) + Math.abs(dy) > spread) continue;
        const x = target.x + dx;
        const y = target.y + dy;
        if (inBounds(x, y) && !battle.terrain.includes(positionKey(x, y))) cells.push([x, y]);
      }
    }
    boss.warning = { cells: cells.map(([x, y]) => positionKey(x, y)), target: target.id, round: battle.round, spread };
    pushLog(battle, boss.enraged
      ? `${boss.name}狂震八方！大片区域将在其下次行动时受击。`
      : `${boss.name}蓄力重震！红色预警格将在其下次行动时受击。`);
    recordPresentation("warning");
  }

  function getReachableCells(battle, unit, maxMove) {
    const result = [];
    if (unit.rooted) return result;
    for (let y = 0; y < ROWS; y += 1) {
      for (let x = 0; x < COLS; x += 1) {
        if ((x === unit.x && y === unit.y) || isBlocked(battle, x, y, unit.id)) continue;
        const path = findPath(battle, unit, x, y, maxMove);
        if (path) result.push({ x, y, cost: path.length });
      }
    }
    return result;
  }

  function unitSummary(game, unit) {
    const hero = unit.team === "hero" ? heroData(unit.heroId) : null;
    const loadout = hero && game.loadouts[hero.id];
    return {
      ...unit,
      speedLabel: unit.team === "hero" ? SPEED_BANDS.find((band) => unit.speed <= band.max).label : "",
      apTotal: unit.team === "hero" ? actionPointsForSpeed(unit.speed) : unit.apBase,
      weaponName: loadout ? WEAPONS[loadout.weapon].name : "",
      accessoryName: loadout ? ACCESSORIES[loadout.accessory].name : "",
      skillNames: loadout ? loadout.skills.map((id) => SKILLS[id].name) : [],
    };
  }

  function previewAttack(game, targetId, skillId = null) {
    const battle = game.battle;
    const actor = activeUnit(battle);
    const target = unitById(battle, targetId);
    if (!actor || !target) return null;
    const skill = skillId ? SKILLS[skillId] : null;
    // 与实际结算保持一致：重招按护甲减免，普通攻击固定 1 点
    const amount = skill ? (skill.damage >= HEAVY_SKILL_DAMAGE ? 2 : 1) : 1;
    const isHeavySkill = !!skill && amount >= 2;
    // 复用结算用的加成表，预览与实际结果必然一致
    const bonus = damageBonus(battle, actor, target, { skillId, battle });
    let estimate = amount + bonus.bonus;
    if (isHeavySkill) estimate = skillDamageAmount(target, estimate);
    estimate = Math.max(1, estimate);
    return {
      chance: accuracyFor(battle, actor, target, skillId),
      damageMin: estimate,
      damageMax: estimate,
      bonusNames: bonus.applied,
      distance: distance(actor, target),
      range: skill ? skillRangeFor(game, actor, skillId) : actor.range,
      cost: skill ? skill.cost : 1,
      qi: skill ? skill.qi : 0,
    };
  }

  function getUnit(game, id) {
    const unit = unitById(game.battle, id);
    return unit ? unitSummary(game, unit) : null;
  }

  return {
    COLS, ROWS, HEROES: PLAYABLE_HEROES, WEAPONS, ACCESSORIES, SKILLS, ENEMIES, MAPS, COMBAT_TALENTS,
    ENCOUNTER_ORDER,
    // 流程
    createGame, startEncounter, sanitizeLoadout, heroData, speedForHero, actionPointsForSpeed,
    endTurn, evaluateBattleEnd,
    // 战斗
    canAct, performAttack, moveUnit, playBuffCard, applyDamage,
    previewAttack, attackPreview, canAttackTarget, skillAllowed, skillBlockedReason,
    skillFitsWeapon, skillFitReason, weaponTypeName,
    // 卡牌
    CARD_RULES, BASE_CARDS, drawCard, drawForTurn, drawOpeningHand, buildDeck,
    discardCard, finishDiscard, handOverLimit, discardCount, hasCardInHand, playCardFromHand,
    // 查询
    getReachableCells, findPath, distance, activeUnit, livingUnits, unitById,
    unitSummary, getUnit, positionKey, inBounds, fxEventsSince, skillRangeFor,
  };
});
